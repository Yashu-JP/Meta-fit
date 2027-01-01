"""Guided photo intake and local-estimate body assessment.

Photos are analysed locally for image quality, silhouette proportions and
left/right symmetry. Body-fat and muscle values are explicitly labelled
estimates: photographs alone cannot accurately measure internal composition.
"""

from __future__ import annotations

from io import BytesIO

from app.profiles.models import Profile
from app.profiles.service import (
    calculate_composition,
    estimate_measurements_cm,
    resolve_age,
)

try:  # Pillow + numpy are listed in requirements.txt
    from PIL import Image, ImageFilter, ImageOps, UnidentifiedImageError
    import numpy as np

    PIL_AVAILABLE = True
except Exception:  # pragma: no cover - minimal deployment fallback
    PIL_AVAILABLE = False
    np = None

PHOTO_SLOTS = ("front", "side", "back", "face")
PHOTO_LABELS = {"front": "Front view", "side": "Side view", "back": "Back view", "face": "Face photo"}
ALLOWED_IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
MAX_PHOTO_BYTES = 8 * 1024 * 1024

MEASUREMENT_RANGES = {
    "neck": (24.0, 60.0),
    "shoulders": (75.0, 165.0),
    "chest": (60.0, 165.0),
    "waist": (45.0, 180.0),
    "hips": (65.0, 180.0),
    "bicep": (18.0, 70.0),
    "thigh": (30.0, 100.0),
    "calf": (20.0, 65.0),
}

DISCLAIMER = (
    "Photos and visual estimates cannot accurately determine body-fat percentage, muscle mass or "
    "internal body composition. Every value here is a coaching estimate, not a medical measurement."
)


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def validate_image(raw: bytes, content_type: str) -> tuple[int, int]:
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise ValueError("Upload JPG, PNG or WEBP photos.")
    if not raw:
        raise ValueError("The uploaded photo is empty.")
    if len(raw) > MAX_PHOTO_BYTES:
        raise ValueError("Each photo must be smaller than 8 MB.")
    if not PIL_AVAILABLE:
        return 0, 0
    try:
        with Image.open(BytesIO(raw)) as img:
            img.verify()
        with Image.open(BytesIO(raw)) as img:
            width, height = img.size
    except (UnidentifiedImageError, OSError, ValueError):
        raise ValueError("One of the photos could not be read. Upload a clear JPG, PNG or WEBP image.")
    if width < 240 or height < 240:
        raise ValueError("Photos are too small to analyse. Use images at least 240 x 240 pixels.")
    return int(width), int(height)


def _image_metrics(raw: bytes) -> dict:
    """Return quality + silhouette measurements from a single image."""
    if not PIL_AVAILABLE:
        return {"width": 0, "height": 0, "quality": 0.5, "symmetry": 70.0, "silhouette": {}}
    with Image.open(BytesIO(raw)) as img:
        img = img.convert("RGB")
        width, height = img.size
        work = img.copy()
        work.thumbnail((420, 420))
        gray = ImageOps.grayscale(work)
        arr = np.asarray(gray, dtype=np.float32)
        edge = gray.filter(ImageFilter.FIND_EDGES)
        edge_arr = np.asarray(edge, dtype=np.float32)
        sharpness_var = float(edge_arr.var())
        brightness = float(arr.mean())
        contrast = float(arr.std())

        h, w = arr.shape
        border = max(2, min(h, w) // 24)
        border_px = np.concatenate([
            arr[:border, :].reshape(-1),
            arr[-border:, :].reshape(-1),
            arr[:, :border].reshape(-1),
            arr[:, -border:].reshape(-1),
        ])
        bg = float(np.median(border_px))
        diff = np.abs(arr - bg)
        mask = diff > max(16.0, float(diff.std()) * 0.85)
        mask_frac = float(mask.mean())
        silhouette: dict = {}
        bbox = (0.12, 0.06, 0.88, 0.94)
        if 0.06 <= mask_frac <= 0.82:
            rows = mask.sum(axis=1)
            cols = mask.sum(axis=0)
            r_thresh = max(2.0, float(rows.max()) * 0.12)
            c_thresh = max(2.0, float(cols.max()) * 0.10)
            ys = np.where(rows >= r_thresh)[0]
            xs = np.where(cols >= c_thresh)[0]
            if len(ys) > 4 and len(xs) > 4:
                y0, y1 = int(ys.min()), int(ys.max()) + 1
                x0, x1 = int(xs.min()), int(xs.max()) + 1
                if (y1 - y0) > h * 0.30 and (x1 - x0) > w * 0.12:
                    bbox = (x0 / w, y0 / h, x1 / w, y1 / h)
                    bh = max(1, y1 - y0)
                    bw = max(1, x1 - x0)

                    def width_at(frac: float) -> float:
                        row = int(y0 + bh * frac)
                        row = max(y0, min(y1 - 1, row))
                        seg = np.where(mask[row, x0:x1])[0]
                        return float(len(seg)) / bw if len(seg) else 0.0

                    shoulder_w = max(width_at(0.22), width_at(0.27))
                    chest_w = width_at(0.34)
                    waist_w = min(width_at(0.46), width_at(0.50))
                    hip_w = max(width_at(0.54), width_at(0.59))
                    silhouette = {
                        "height_px_ratio": round(bh / max(1, h), 3),
                        "width_to_height": round(bw / max(1, bh), 3),
                        "shoulder_width": round(shoulder_w, 3),
                        "chest_width": round(chest_w, 3),
                        "waist_width": round(waist_w, 3),
                        "hip_width": round(hip_w, 3),
                        "shoulder_to_waist": round(max(shoulder_w, 0.05) / max(waist_w, 0.05), 2),
                        "waist_to_hip": round(max(waist_w, 0.05) / max(hip_w, 0.05), 2),
                        "detected": True,
                    }

        # Left/right symmetry on the cropped body region.
        x0 = int(bbox[0] * w); x1 = int(bbox[2] * w)
        x1 = max(x0 + 2, min(w, x1))
        crop = arr[:, x0:x1]
        half = crop.shape[1] // 2
        left = crop[:, :half]
        right = crop[:, crop.shape[1] - half:][:, ::-1]
        if left.size and right.size and left.shape == right.shape:
            sym_delta = float(np.mean(np.abs(left - right))) / 255.0
            symmetry = _clamp(100.0 - sym_delta * 170.0, 42.0, 99.0)
        else:
            symmetry = 70.0

        resolution_score = _clamp(min(width, height) / 720.0, 0.0, 1.0)
        sharp_score = _clamp(sharpness_var / 620.0, 0.0, 1.0)
        exposure_score = _clamp(1.0 - abs(brightness - 132.0) / 150.0, 0.0, 1.0)
        quality = round(_clamp(resolution_score * 0.34 + sharp_score * 0.36 + exposure_score * 0.30, 0.05, 1.0), 2)
        return {
            "width": width,
            "height": height,
            "quality": quality,
            "sharpness": round(sharpness_var, 1),
            "brightness": round(brightness, 1),
            "contrast": round(contrast, 1),
            "symmetry": round(symmetry, 1),
            "silhouette": silhouette,
            "bbox": [round(v, 3) for v in bbox],
        }


def analyse_assessment(
    profile: Profile,
    slots: dict[str, tuple[bytes, str, str]],
    measured_input: dict[str, float] | None = None,
    weight_override_kg: float | None = None,
    kind: str = "initial",
) -> dict:
    """Build the complete estimate payload from a guided photo set.

    `slots` maps slot -> (raw bytes, content_type, filename).
    """
    metrics: dict[str, dict] = {}
    for slot, (raw, content_type, _filename) in slots.items():
        metrics[slot] = _image_metrics(raw)

    body_slots = [s for s in ("front", "side", "back") if s in metrics]
    qualities = [metrics[s]["quality"] for s in metrics]
    avg_quality = round(sum(qualities) / len(qualities), 2) if qualities else 0.5
    front = metrics.get("front") or metrics.get("back") or {}
    silhouette = front.get("silhouette") or {}
    side_sil = (metrics.get("side") or {}).get("silhouette") or {}

    comp = calculate_composition(profile)
    height = float(profile.height_cm or 172.0)
    weight = float(weight_override_kg or profile.current_weight_kg or comp.get("weight_kg") or 72.0)
    age = resolve_age(profile) or 28
    sex = comp.get("sex_basis") or "neutral"
    gender = profile.gender or "prefer_not_to_say"

    # Recompute composition against any measured weight override without mutating profile here.
    bmi = round(weight / ((height / 100.0) ** 2), 1) if height else comp.get("bmi")
    bf_measured = profile.body_fat_pct
    if bf_measured is None:
        if bmi and age and sex in ("male", "female"):
            sex_val = 1 if sex == "male" else 0
            bf_est = round(_clamp(1.20 * bmi + 0.23 * age - 10.8 * sex_val - 5.4, 4.0, 60.0), 1)
        elif bmi:
            bf_est = round(_clamp(1.20 * bmi + 0.23 * age - 10.8 * 0.5 - 5.4, 6.0, 55.0), 1)
        else:
            bf_est = 19.0 if sex == "male" else 25.0 if sex == "female" else 22.0
        bf_source = "bmi_based_population_estimate"
    else:
        bf_est = round(float(bf_measured), 1)
        bf_source = "user_supplied_measurement"

    # Muscle mass stays an estimate; it blends profile-based lean-mass math with the
    # silhouette shoulder-to-waist shape (bounded to ±2.5 points so it never invents precision).
    mm_base = comp.get("muscle_mass_pct") or (42.0 if sex == "male" else 34.0 if sex == "female" else 38.0)
    mm_est = round(_clamp(float(mm_base), 18.0, 60.0), 1)
    if silhouette.get("shoulder_to_waist"):
        sw = float(silhouette["shoulder_to_waist"])
        shape_adj = _clamp((sw - 1.28) * 3.2, -2.2, 2.5)
        if sex == "female":
            shape_adj *= 0.8
        mm_est = round(_clamp(float(mm_base) + shape_adj, 18.0, 60.0), 1)
    mm_source = "profile_lean_mass_estimate_with_silhouette_adjustment"

    measurements = estimate_measurements_cm(height, weight, bf_est, mm_est, sex) or {}
    raw_measurements = estimate_measurements_cm(height, weight, bf_est, mm_est, sex) or {}
    measured_basis: dict[str, str] = {}
    if measured_input:
        for key, (lo, hi) in MEASUREMENT_RANGES.items():
            try:
                val = measured_input.get(key)
                if val is None or val == "":
                    continue
                fval = float(val)
            except (TypeError, ValueError):
                continue
            if lo <= fval <= hi:
                basis = (measured_input.get("basis") or {}).get(key) if isinstance(measured_input.get("basis"), dict) else None
                # A field is only "measured" when explicitly flagged by the client; otherwise it is an estimate.
                if basis == "measured":
                    measurements[key] = round(fval, 1)
                    measured_basis[key] = "measured"
                else:
                    measurements[key] = round(fval, 1)
                    measured_basis[key] = "self_reported_estimate"
    if measurements.get("waist") and measurements.get("hips"):
        measurements["waist_to_hip"] = round(float(measurements["waist"]) / float(measurements["hips"]), 2)
    if measurements.get("shoulders") and measurements.get("waist"):
        measurements["shoulder_to_waist_circumference"] = round(float(measurements["shoulders"]) / float(measurements["waist"]), 2)

    # Ratios: blend silhouette with circumference estimates where available.
    shoulder_to_waist = None
    if measurements.get("shoulders") and measurements.get("waist"):
        shoulder_to_waist = round(float(measurements["shoulders"]) / float(measurements["waist"]), 2)
    elif silhouette.get("shoulder_to_waist"):
        shoulder_to_waist = round(float(silhouette["shoulder_to_waist"]) * 2.55, 2)
    waist_to_hip = measurements.get("waist_to_hip") or (round(float(silhouette["waist_to_hip"]), 2) if silhouette.get("waist_to_hip") else None)

    avg_symmetry = round(sum(metrics[s].get("symmetry", 70.0) for s in metrics) / max(1, len(metrics)), 1)
    posture = {
        "symmetry_score": avg_symmetry,
        "shoulder_balance": "Balanced" if avg_symmetry >= 82 else "Slight difference" if avg_symmetry >= 66 else "Noticeable difference",
        "hip_balance": "Balanced" if avg_symmetry >= 80 else "Slight difference" if avg_symmetry >= 64 else "Noticeable difference",
        "head_alignment": "Midline" if metrics.get("face", {}).get("symmetry", avg_symmetry) >= 78 else "Slight tilt",
        "estimate": True,
        "method": "Front/back silhouette symmetry from submitted photos",
        "note": "Posture observations are visual estimates from photos, not a clinical posture assessment.",
    }

    sw_for_level = float(shoulder_to_waist or 1.35)
    mm_for_level = mm_est
    high_level = mm_for_level >= (44 if sex == "male" else 37) or sw_for_level >= (1.62 if sex == "male" else 1.48)
    mid_level = mm_for_level >= (38 if sex == "male" else 32) or sw_for_level >= (1.44 if sex == "male" else 1.34)
    level = "Prominent" if high_level else "Moderate" if mid_level else "Developing"
    arm_level = "Prominent" if mm_for_level >= (43 if sex == "male" else 36) else "Moderate" if mm_for_level >= (37 if sex == "male" else 31) else "Developing"
    leg_level = "Prominent" if mm_for_level >= (45 if sex == "male" else 38) else "Moderate" if mm_for_level >= (39 if sex == "male" else 33) else "Developing"
    visible_muscle = {
        "shoulders": level,
        "chest": "Upper-body" if sex == "female" else level,
        "back": level,
        "arms": arm_level,
        "core": "Moderate" if mm_for_level >= (35 if sex == "male" else 30) else "Developing",
        "legs": leg_level,
        "estimate": True,
        "note": "Visible development is a qualitative estimate from your silhouette and profile, not a tissue measurement.",
    }

    if silhouette.get("detected"):
        build = "heavier" if sw_for_level < 1.36 and (bf_est >= 25 if sex == "male" else 32) else "athletic" if sw_for_level >= 1.52 else "slim" if bmi < 21.5 else "average"
        if mm_est >= (45 if sex == "male" else 38) and sw_for_level >= 1.58:
            build = "bodybuilder"
    else:
        build = comp.get("build") or "athletic"
    if build not in {"skinny", "slim", "athletic", "bodybuilder", "heavier"}:
        build = "athletic"

    measurement_fields = [k for k in MEASUREMENT_RANGES if k in (measured_input or {}) and (measured_input or {}).get(k) not in (None, "")]
    confidence = _clamp(
        0.18
        + len(body_slots) * 0.075
        + (0.08 if "face" in metrics else 0.0)
        + avg_quality * 0.34
        + min(len(measurement_fields), 5) * 0.035,
        0.2,
        0.92,
    )
    confidence = round(confidence, 2)
    confidence_label = "High" if confidence >= 0.78 else "Moderate" if confidence >= 0.55 else "Low"

    bmi_category = "Below healthy range" if bmi and bmi < 18.5 else "Healthy range" if bmi and bmi < 25 else "Above healthy range" if bmi else None
    composition = {
        "bmi": bmi,
        "bmi_category": bmi_category,
        "body_fat_pct": bf_est,
        "body_fat_range": [round(max(3.0, bf_est - 3.5), 1), round(min(65.0, bf_est + 3.5), 1)],
        "body_fat_source": bf_source,
        "muscle_mass_pct": mm_est,
        "muscle_mass_range": [round(max(18.0, mm_est - 3.0), 1), round(min(60.0, mm_est + 3.0), 1)],
        "muscle_mass_source": mm_source,
        "lean_mass_kg_estimate": round(weight * (1 - bf_est / 100.0), 1),
        "fat_mass_kg_estimate": round(weight * (bf_est / 100.0), 1),
        "estimate": True,
        "disclaimer": DISCLAIMER,
    }

    proportions = {
        "height_cm": round(height, 1),
        "weight_kg": round(weight, 1),
        "shoulder_to_waist": shoulder_to_waist,
        "waist_to_hip": waist_to_hip,
        "silhouette": {
            "front": silhouette or None,
            "side": side_sil or None,
            "views_detected": len([s for s in body_slots if (metrics[s].get("silhouette") or {}).get("detected")]),
        },
        "estimate": True,
    }

    twin_state = {
        "gender": gender,
        "sex": sex,
        "height_cm": round(height, 1),
        "weight_kg": round(weight, 1),
        "age": int(age),
        "body_fat_pct": bf_est,
        "muscle_mass_pct": mm_est,
        "muscle_mass_kg": round(weight * mm_est / 100.0, 1),
        "fat_mass_kg": round(weight * bf_est / 100.0, 1),
        "build": build,
        "facial_photo_present": "face" in metrics,
        "body_start": profile.body_start or "average",
        "estimate": True,
    }

    photo_quality = {
        slot: {
            "label": PHOTO_LABELS[slot],
            "width": metrics[slot].get("width"),
            "height": metrics[slot].get("height"),
            "quality": metrics[slot].get("quality"),
            "symmetry": metrics[slot].get("symmetry"),
            "silhouette_detected": bool((metrics[slot].get("silhouette") or {}).get("detected")),
        }
        for slot in metrics
    }

    notes = (
        f"Analysed {len(metrics)} guided view{'s' if len(metrics) != 1 else ''} "
        f"(average photo quality {int(round(avg_quality * 100))}%). "
        "Body proportions and symmetry are visual estimates; composition values use profile and "
        "self-reported data as described. This is not a medical scan."
    )
    summary = (
        "Your starting digital twin is ready. We captured your proportions and symmetry as estimates "
        "and built a baseline you can compare against future reassessments."
        if kind == "initial"
        else "Reassessment saved. Your actual body state now reflects this newer evidence, and your earlier baseline is kept for comparison."
    )

    return {
        "kind": kind,
        "measurements": {**measurements, "basis": measured_basis, "estimate": True},
        "composition": composition,
        "posture": posture,
        "visible_muscle": visible_muscle,
        "proportions": proportions,
        "twin_state": twin_state,
        "confidence": confidence,
        "confidence_label": confidence_label,
        "analysis_notes": notes,
        "summary": summary,
        "ai_source": "local_visual_estimator",
        "photo_quality": photo_quality,
        "raw_measurements_estimate": raw_measurements,
    }
