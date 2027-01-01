"""Generate the Evolution game's 3D model renders with Nano Banana (Gemini image API).

Every render is conditioned on the Meta-Fitness adult character sheets in
``design/reference/model-sheets`` so the character identity, outfit and studio
look stay consistent with the in-app 3D model sheets.

Usage (from the project root)::

    python scripts/generate_evolution_assets.py --dry-run
    python scripts/generate_evolution_assets.py --only tier-bronze-male
    python scripts/generate_evolution_assets.py --model gemini-3-pro-image-preview --size 2K
    python scripts/generate_evolution_assets.py --category tiers --sex female --force
    python scripts/generate_evolution_assets.py --provider higgsfield --force

Providers:
  gemini       Google AI Studio image API (GEMINI_API_KEY; paid project required)
  pollinations Keyless text-to-image fallback (cannot condition on the reference sheets)
  higgsfield   Higgsfield CLI (`npm i -g @higgsfield/cli`, then `higgsfield auth login`).
               Uses Seedream 5.0 Pro with cropped reference views so the face, hair and
               outfit stay faithful to the official model sheets. Needs Basic plan/credits.

The API key is read from ``GEMINI_API_KEY`` (environment or ``.env``).
Generated renders are written to ``web/assets/evolution/<id>.webp`` (768x1024,
3:4). A paid / billing-enabled Google AI Studio project is required: free-tier
projects currently report quota ``limit: 0`` for every image model.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REFERENCE_DIR = ROOT / "design" / "reference" / "model-sheets"
OUT_DIR = ROOT / "web" / "assets" / "evolution"
PROMPT_PACK = ROOT / "design" / "evolution-asset-prompts.md"
API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models"

DEFAULT_MODEL = "gemini-3.1-flash-image"
KNOWN_MODELS = [
    "gemini-3.1-flash-image",          # Nano Banana 2 (fast)
    "gemini-3-pro-image-preview",      # Nano Banana Pro
    "gemini-3-pro-image",              # Nano Banana Pro (GA alias)
    "gemini-3.1-flash-lite-image",     # cheapest
    "gemini-2.5-flash-image",          # legacy Nano Banana
]

# Output geometry — 3:4 portrait, resized for crisp retina cards without bloat.
OUT_W, OUT_H = 768, 1024
WEBP_QUALITY = 88

SEX_LABEL = {"male": "male", "female": "female"}
SEX_REF_POSITION = {
    "male": "the MALE character shown in the TOP row of each reference sheet",
    "female": "the FEMALE character shown in the BOTTOM row of each reference sheet",
}

# Split lines used to crop the single-sex half out of each reference sheet.
REFERENCE_SPLITS = {
    "hero-reference.jpg": 568,
    "model-age-30.jpg": 512,
    "model-athletic-unaged.jpg": 627,
}

# ---------------------------------------------------------------------------
# The asset catalogue (26 renders)
# ---------------------------------------------------------------------------

TIER_PROMPTS = {
    "bronze": (
        "Body of a complete fitness beginner — untrained and visibly out of shape: "
        "higher body fat around the waist and belly under the tank top, narrow rounded "
        "shoulders, thin arms with no visible muscle definition, soft chest, slightly "
        "slumped casual posture. Still a healthy everyday adult, not obese. Clearly "
        "the starting point of a fitness journey."
    ),
    "silver": (
        "Body of a novice trainee a few months into training — still a little soft "
        "around the waist and lower belly, shoulders slightly broader than a beginner, "
        "arms and chest beginning to show the first hints of muscle tone, more upright "
        "posture, slightly firmer jawline."
    ),
    "gold": (
        "Body of an intermediate athlete — clearly athletic: broader shoulders, defined "
        "chest and arms, trimmer waist with a flat stomach, visible muscle tone in the "
        "arms and legs, leaner face and neck, confident upright posture."
    ),
    "platinum": (
        "Body of an advanced athlete — strong, lean and muscular: wide shoulders, "
        "chiselled chest, clear six-pack abs, powerful defined arms and legs, low body "
        "fat, sharp jawline, confident posture."
    ),
    "diamond": (
        "Peak goal physique — elite lean athlete-bodybuilder: very broad shoulders, full "
        "chiselled chest, razor-sharp six-pack abs, powerful defined arms and legs, "
        "extremely low body fat, heroic confident stance, subtle golden rim light."
    ),
}
TIER_AURA = {
    "bronze": "warm copper-bronze",
    "silver": "cool silver-white",
    "gold": "rich gold",
    "platinum": "icy cyan-platinum",
    "diamond": "violet-diamond",
}
TIER_OUTFIT = {
    "bronze": "loose plain black athletic tank top and black cargo joggers",
    "silver": "plain black athletic tank top and black cargo joggers",
    "gold": "fitted plain black athletic tank top and black cargo joggers",
    "platinum": "fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers, midriff and upper abs subtly visible",
    "diamond": "fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers, defined abs visible",
}

START_PROMPTS = {
    "lean": (
        "Starting body type LEAN — naturally slim adult: low muscle mass, narrow shoulders "
        "and narrow frame, thin arms and legs, flat chest, very little body fat, slender waist."
    ),
    "average": (
        "Starting body type AVERAGE — ordinary untrained build: neutral posture, moderate "
        "softness around the waist, ordinary shoulders and arms with no visible muscle "
        "definition, average weight."
    ),
    "soft": (
        "Starting body type SOFT — carrying excess body weight and higher body fat: rounder "
        "belly, softer chest, fuller face and thicker waist, low muscle tone, untrained. "
        "Still healthy and mobile, not extremely obese."
    ),
    "muscular": (
        "Starting body type MUSCULAR — already a consistent gym-goer: broad shoulders, "
        "well-developed chest and arms, strong legs, flat trim waist, athletic V-taper, "
        "confident posture; only light finishing polish is needed to reach the goal physique."
    ),
}

GOAL_PROMPTS = {
    "lean_bulk": (
        "Final GOAL physique for the LEAN TO BULK path — noticeably bigger and more muscular: "
        "thick broad shoulders, full chest and back, powerful arms and legs, a fuller solid "
        "frame with a thicker waist from muscle mass, smooth strong bulking look with moderate "
        "definition rather than shredded abs, confident stance."
    ),
    "cut_muscular": (
        "Final GOAL physique for the BULK TO MUSCULAR path — very lean and highly defined: wide "
        "shoulders, chiselled chest, sharp visible six-pack abs, powerful defined arms and legs, "
        "low body fat, cut athletic V-taper, confident stance."
    ),
    "recomp": (
        "Final GOAL physique for the RECOMPOSITION path — balanced, athletic and healthy: broad "
        "shoulders, defined chest, visible abs, trim waist, strong toned arms and legs, lean but "
        "natural (not extreme bodybuilder), energetic posture."
    ),
    "stay_fit": (
        "Final GOAL physique for the FITNESS TRACKING / STAY FIT path — fit, active and healthy: "
        "lean toned athletic body, flat stomach, gently defined shoulders, arms and legs, good "
        "posture, natural sustainable athletic look, not a bodybuilder."
    ),
}

CATALOG: list[dict] = []

for _tier in ("bronze", "silver", "gold", "platinum", "diamond"):
    for _sex in ("male", "female"):
        CATALOG.append({
            "id": f"tier-{_tier}-{_sex}",
            "category": "tiers",
            "sex": _sex,
            "subject": (
                f"Transform this character into the {_tier.upper()} tier of the Meta-Fitness "
                f"evolution game. {TIER_PROMPTS[_tier]} Wardrobe: {TIER_OUTFIT[_tier]} with clean "
                "white athletic sneakers. Add a faint " + TIER_AURA[_tier] + " aura glow behind the "
                "character and a thin matching aura ring on the studio floor."
            ),
        })

for _start in ("lean", "average", "soft", "muscular"):
    for _sex in ("male", "female"):
        CATALOG.append({
            "id": f"start-{_start}-{_sex}",
            "category": "starts",
            "sex": _sex,
            "subject": (
                "Show this character at the very start of their fitness journey. "
                f"{START_PROMPTS[_start]} Wardrobe: " + TIER_OUTFIT["bronze"] +
                " with clean white athletic sneakers. Faint warm bronze aura glow and floor ring."
            ),
        })

for _goal in ("lean_bulk", "cut_muscular", "recomp", "stay_fit"):
    for _sex in ("male", "female"):
        CATALOG.append({
            "id": f"goal-{_goal}-{_sex}",
            "category": "goals",
            "sex": _sex,
            "subject": (
                f"{GOAL_PROMPTS[_goal]} Wardrobe: " + TIER_OUTFIT["diamond"].replace("black cargo joggers, defined abs visible", "black cargo joggers") +
                " with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring."
            ),
        })

STYLE_BLOCK = (
    "OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, "
    "centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly "
    "away from the sides, full figure visible from head to toe with comfortable empty margin "
    "above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft "
    "studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric "
    "detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft "
    "contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra "
    "people, no collage, no multiple views, no side/back views, no split screen, no frame."
)


def build_prompt(asset: dict) -> str:
    sex = SEX_LABEL[asset["sex"]]
    position = SEX_REF_POSITION[asset["sex"]]
    return (
        f"The attached reference sheets are official Meta-Fitness 3D model sheets. "
        f"Use them as the exact identity, outfit, lighting and rendering-style reference for "
        f"{position}. Keep the same face, hairstyle, skin tone, athletic clothing style and "
        f"dark studio look for the {sex} character.\n\n"
        f"{asset['subject']}\n\n{STYLE_BLOCK}"
    )


def reference_files(sex: str) -> list[Path]:
    """Single-sex reference sheets: hero lockup + age-30 (shot 2) + athletic unaged (shot 3)."""
    return [
        REFERENCE_DIR / "hero-reference.jpg",
        REFERENCE_DIR / "model-age-30.jpg",
        REFERENCE_DIR / "model-athletic-unaged.jpg",
    ]


def load_reference_parts(sex: str) -> list[dict]:
    """Crop each reference sheet to the half containing the requested sex and inline it."""
    from PIL import Image

    parts = []
    for path in reference_files(sex):
        im = Image.open(path).convert("RGB")
        split = REFERENCE_SPLITS.get(path.name, im.height // 2)
        if sex == "male":
            im = im.crop((0, 0, im.width, split))
        else:
            im = im.crop((0, split, im.width, im.height))
        buf = io.BytesIO()
        im.save(buf, format="JPEG", quality=90, optimize=True)
        parts.append({
            "inline_data": {
                "mime_type": "image/jpeg",
                "data": base64.b64encode(buf.getvalue()).decode("ascii"),
            }
        })
    return parts


# ---------------------------------------------------------------------------
# API plumbing
# ---------------------------------------------------------------------------

def read_env_key() -> str:
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if key:
        return key
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.strip().startswith("GEMINI_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


class FatalAPIError(RuntimeError):
    pass


POLLINATIONS_URL = "https://image.pollinations.ai/prompt/"
POLLINATION_SEEDS = {"male": 6006, "female": 1717}

# Prompt recipe distilled from the project skills (higgsfield-generate /
# higgsfield-soul-id, .opencode/skills): a concise concrete subject, positive
# phrasing, outfit + hair identity lock from the official model sheets, camera
# and studio look, under ~120 tokens. Text-to-image keeps drifting if the
# prompt grows long, so each asset only swaps the physique phrase.
POLLINATION_CHARACTER = {
    "male": "a young adult man with thick dark curly hair, olive skin and a strong jawline",
    "female": "a young adult woman with dark hair in a high ponytail, olive skin and a defined jawline",
}
POLLINATION_WARDROBE = "a black sleeveless tank top, black cargo joggers and white sneakers"
# Physique-only descriptors per asset id, tuned so the model actually changes
# the body instead of defaulting to a gym-athletic build for every card.
POLLINATION_PHYSIQUE = {
    "tier-bronze": "a chubby out-of-shape beginner body with a round belly, narrow shoulders and thin arms",
    "tier-silver": "a slightly soft early-training body with a small belly, soft arms and gently broader shoulders",
    "tier-gold": "an athletic body with broad shoulders, defined chest, toned arms and a flat stomach",
    "tier-platinum": "a lean muscular body with wide shoulders, chiselled chest, six-pack abs and strong arms and legs",
    "tier-diamond": "a shredded elite bodybuilder body with very broad shoulders, huge chest, razor-sharp six-pack abs and powerful arms and legs",
    "start-lean": "a skinny slim body with narrow shoulders, thin arms and legs and a slender waist",
    "start-average": "an ordinary average untrained body with soft shoulders, a small belly and untoned arms",
    "start-soft": "a chubby heavier body with a round belly, soft chest and fuller face",
    "start-muscular": "a muscular well-trained body with broad shoulders, full chest, strong arms and legs and an athletic V-taper",
    "goal-lean_bulk": "a big muscular bulking body with thick broad shoulders, full chest, powerful arms and legs and a solid frame",
    "goal-cut_muscular": "a lean shredded body with wide shoulders, chiselled chest, sharp six-pack abs and powerful defined arms and legs",
    "goal-recomp": "a balanced athletic body with broad shoulders, defined chest, visible abs, trim waist and strong toned arms and legs",
    "goal-stay_fit": "a lean toned fit body with a flat stomach and lightly defined shoulders, arms and legs",
}


def _pollinations_key(asset: dict) -> str:
    if asset["category"] == "tiers":
        return f"tier-{asset['id'].split('-')[1]}"
    if asset["category"] == "starts":
        return f"start-{asset['id'].split('-')[1]}"
    return f"goal-{asset['id'].split('-')[1]}"


def build_pollinations_prompt(asset: dict) -> str:
    """Compact positive prompt for Pollinations' sana model (text-only conditioning)."""
    key = _pollinations_key(asset)
    physique = POLLINATION_PHYSIQUE[key]
    if asset["category"] == "tiers":
        rim = {
            "bronze": "warm copper",
            "silver": "cool silver",
            "gold": "rich gold",
            "platinum": "icy cyan",
            "diamond": "violet",
        }[asset["id"].split("-")[1]]
    elif asset["category"] == "starts":
        rim = "warm copper"
    else:
        rim = "violet"
    return (
        f"3D character model of {POLLINATION_CHARACTER[asset['sex']]} with {physique}, "
        f"wearing {POLLINATION_WARDROBE}, standing front view full length head to toe, "
        f"plain dark grey studio background, soft {rim} rim light, photorealistic 3D render"
    )


def generate_pollinations(asset: dict, *, timeout: int, retries: int, seed_offset: int = 0) -> tuple[bytes, str]:
    import urllib.parse

    prompt = build_pollinations_prompt(asset)
    seed = POLLINATION_SEEDS[asset["sex"]] + int(seed_offset or 0)
    url = (
        f"{POLLINATIONS_URL}{urllib.parse.quote(prompt)}"
        f"?width={OUT_W}&height={OUT_H + 72}&model=sana&nologo=true&seed={seed}"
    )
    last_err = "unknown error"
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Meta-fit-asset-pipeline/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
                mime = (resp.headers.get("Content-Type") or "image/jpeg").split(";")[0]
            if not raw or len(raw) < 2000:
                raise FatalAPIError(f"{asset['id']}: pollinations returned an empty/tiny image")
            return raw, mime
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            if exc.code == 402 or exc.code == 429:
                wait = 48.0
                retry_after = exc.headers.get("Retry-After") if exc.headers else None
                if retry_after and str(retry_after).strip().isdigit():
                    wait = float(retry_after) + 4.0
                else:
                    m = re.search(r"Retry after\s+([\d.]+)s", body)
                    if m:
                        wait = float(m.group(1)) + 4.0
                last_err = f"HTTP {exc.code} free-tier throttle: {body[:160]}"
                if attempt < retries:
                    print(f"    pollinations throttle - waiting {wait:.0f}s then retrying...", flush=True)
                    time.sleep(wait)
                    continue
                raise FatalAPIError(f"{asset['id']}: {last_err}") from exc
            last_err = f"HTTP {exc.code}: {body[:220]}"
            if exc.code >= 500 and attempt < retries:
                time.sleep(10 * (attempt + 1))
                continue
            raise FatalAPIError(f"{asset['id']}: {last_err}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = f"network error: {exc}"
            if attempt < retries:
                time.sleep(8 * (attempt + 1))
                continue
            raise FatalAPIError(f"{asset['id']}: {last_err}") from exc
    raise FatalAPIError(f"{asset['id']}: {last_err}")


# ---------------------------------------------------------------------------
# Higgsfield provider (skill: higgsfield-generate)
#   higgsfield generate create seedream_v5_pro --image <reference> ... --wait
# Reference-conditioned image generation keeps the exact character identity
# from the official model sheets (face, hair, skin, outfit, studio).
# Requires an authenticated CLI (`higgsfield auth login`) and credits.
# ---------------------------------------------------------------------------

HIGGSFIELD_CROPS_DIR = REFERENCE_DIR / "crops"
HIGGSFIELD_SHEET_CROPS = {
    # name: (sheet filename, (left, top, right, bottom))
    "male-front-full": ("model-athletic-unaged.jpg", (195, 0, 430, 630)),
    "male-side-full": ("model-athletic-unaged.jpg", (450, 0, 650, 630)),
    "male-back-full": ("model-athletic-unaged.jpg", (680, 0, 930, 630)),
    "male-34-full": ("model-athletic-unaged.jpg", (980, 0, 1240, 630)),
    "male-face": ("hero-reference.jpg", (950, 0, 1312, 575)),
    "female-front-full": ("model-athletic-unaged.jpg", (195, 630, 430, 1254)),
    "female-side-full": ("model-athletic-unaged.jpg", (450, 630, 650, 1254)),
    "female-back-full": ("model-athletic-unaged.jpg", (680, 630, 930, 1254)),
    "female-34-full": ("model-athletic-unaged.jpg", (980, 630, 1240, 1254)),
    "female-face": ("hero-reference.jpg", (950, 585, 1312, 1199)),
}
HIGGSFIELD_REFS = {
    "male": ["male-front-full", "male-side-full", "male-back-full", "male-34-full", "male-face"],
    "female": ["female-front-full", "female-side-full", "female-back-full", "female-34-full", "female-face"],
}
HIGGSFIELD_MODELS = ["seedream_v5_pro", "seedream_v5_lite", "nano_banana_pro", "gpt_image_2_6"]


def ensure_higgsfield_crops() -> dict[str, Path]:
    """Crop the official model sheets into clean single-figure references."""
    from PIL import Image

    HIGGSFIELD_CROPS_DIR.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    cache: dict[str, Image.Image] = {}
    for name, (sheet_name, box) in HIGGSFIELD_SHEET_CROPS.items():
        target = HIGGSFIELD_CROPS_DIR / f"{name}.jpg"
        if sheet_name not in cache:
            cache[sheet_name] = Image.open(REFERENCE_DIR / sheet_name).convert("RGB")
        if not target.exists():
            cache[sheet_name].crop(box).save(target, quality=92)
        paths[name] = target
    return paths


def build_higgsfield_prompt(asset: dict) -> str:
    """Short image-to-image prompt: describe the change, not the person."""
    sex = "man" if asset["sex"] == "male" else "woman"
    return (
        f"Same {sex} character as the reference images - keep the exact face, hairstyle, "
        f"skin tone, build and dark studio look. {asset['subject']} "
        "Full-body front view, single figure standing relaxed facing the camera, centered, "
        "head to toe visible. Polished photorealistic 3D character render, vertical 3:4, "
        "seamless dark slate-grey backdrop, soft floor shadow. One person only, no text, "
        "no collage, no extra views."
    )


def _collect_image_urls(node) -> list[str]:
    urls: list[str] = []
    if isinstance(node, dict):
        for key, value in node.items():
            if isinstance(value, str) and value.startswith(("http://", "https://")):
                lower = value.lower().split("?")[0]
                if lower.endswith((".png", ".jpg", ".jpeg", ".webp")) or "url" in key.lower():
                    urls.append(value)
            else:
                urls.extend(_collect_image_urls(value))
    elif isinstance(node, list):
        for item in node:
            urls.extend(_collect_image_urls(item))
    return urls


def generate_higgsfield(asset: dict, *, model: str, aspect: str, timeout: int) -> tuple[bytes, str]:
    import shutil
    import subprocess

    exe = shutil.which("higgsfield") or shutil.which("higgsfield.cmd") or shutil.which("higgsfield.exe")
    if not exe:
        raise FatalAPIError(
            "higgsfield CLI not found on PATH. Install with `npm install -g @higgsfield/cli` "
            "(or the curl installer), then run `higgsfield auth login`."
        )
    crops = ensure_higgsfield_crops()
    cmd = [exe, "generate", "create", model, "--prompt", build_higgsfield_prompt(asset)]
    for ref_name in HIGGSFIELD_REFS[asset["sex"]]:
        cmd += ["--image", str(crops[ref_name])]
    cmd += ["--aspect_ratio", aspect, "--wait", "--wait-timeout", "15m", "--json"]

    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                              timeout=max(timeout, 900))
    except subprocess.TimeoutExpired as exc:
        raise FatalAPIError(f"{asset['id']}: higgsfield timed out after {timeout}s") from exc

    stdout = (proc.stdout or "").strip()
    stderr = (proc.stderr or "").strip()
    combined = f"{stdout}\n{stderr}"
    if proc.returncode != 0:
        low = combined.lower()
        if ("not_enough_credits" in low or "insufficient" in low or "job_minimum_basic_plan_required" in low
                or "minimum basic plan" in low or "not authenticated" in low):
            raise FatalAPIError(f"{asset['id']}: higgsfield: {combined.strip()[:300]}")
        raise FatalAPIError(f"{asset['id']}: higgsfield exit {proc.returncode}: {combined.strip()[:300]}")

    urls: list[str] = []
    try:
        urls = _collect_image_urls(json.loads(stdout))
    except Exception:
        pass
    if not urls:
        urls = re.findall(r"https?://[^\s\"'<>]+", stdout)
    if not urls:
        raise FatalAPIError(f"{asset['id']}: higgsfield returned no media URL: {combined.strip()[:260]}")

    last_err = "unknown error"
    for url in reversed(urls):
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Meta-fit-asset-pipeline/1.0"})
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read()
                    mime = (resp.headers.get("Content-Type") or "image/png").split(";")[0]
                if raw and len(raw) > 2000:
                    return raw, mime
                last_err = "tiny download"
            except (urllib.error.URLError, TimeoutError, OSError) as exc:
                last_err = str(exc)
                time.sleep(4 * (attempt + 1))
    raise FatalAPIError(f"{asset['id']}: could not download higgsfield result: {last_err}")


def _post(url: str, payload: dict, key: str, timeout: int) -> dict:
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def generate(asset: dict, *, key: str, model: str, size: str, aspect: str,
             retries: int, timeout: int) -> tuple[bytes, str]:
    prompt = build_prompt(asset)
    parts = [{"text": prompt}] + load_reference_parts(asset["sex"])
    gen_cfg: dict = {"responseModalities": ["IMAGE"]}
    image_cfg: dict = {"aspectRatio": aspect}
    if size and size.lower() != "auto" and "2.5-flash-image" not in model:
        image_cfg["imageSize"] = size.upper()
    gen_cfg["imageConfig"] = image_cfg
    payload = {"contents": [{"role": "user", "parts": parts}], "generationConfig": gen_cfg}
    url = f"{API_ROOT}/{model}:generateContent"

    last_err = "unknown error"
    for attempt in range(retries + 1):
        try:
            data = _post(url, payload, key, timeout)
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace")
            message = raw
            try:
                message = json.loads(raw).get("error", {}).get("message", raw)
            except Exception:
                pass
            if exc.code in (401, 403):
                raise FatalAPIError(f"HTTP {exc.code} — API key rejected: {message[:300]}") from exc
            if exc.code == 429:
                if re.search(r"limit:\s*0\b", message):
                    raise FatalAPIError(
                        "HTTP 429 — this Google Cloud project has ZERO free-tier quota for "
                        f"image model '{model}' (limit: 0). Enable billing on the project or "
                        "use an API key from a billing-enabled project.\n"
                        f"API message: {message[:400]}"
                    ) from exc
                m = re.search(r"retry in\s+([\d.]+)s", message)
                delay = float(m.group(1)) if m else 20.0 * (attempt + 1)
                last_err = f"HTTP 429 rate limited: {message[:220]}"
                if attempt < retries:
                    wait = min(delay + 2.0, 95.0)
                    print(f"    rate limited - waiting {wait:.0f}s then retrying...", flush=True)
                    time.sleep(wait)
                    continue
                raise FatalAPIError(last_err) from exc
            if exc.code >= 500:
                last_err = f"HTTP {exc.code}: {message[:220]}"
                if attempt < retries:
                    time.sleep(8 * (attempt + 1))
                    continue
                raise FatalAPIError(last_err) from exc
            raise FatalAPIError(f"HTTP {exc.code} for {asset['id']}: {message[:400]}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = f"network error: {exc}"
            if attempt < retries:
                time.sleep(6 * (attempt + 1))
                continue
            raise FatalAPIError(f"{asset['id']}: {last_err}") from exc

        cands = data.get("candidates") or []
        if not cands:
            block = (data.get("promptFeedback") or {}).get("blockReason")
            raise FatalAPIError(f"{asset['id']}: no candidates returned (blockReason={block})")
        cand = cands[0]
        out_parts = (cand.get("content") or {}).get("parts") or []
        texts = [p.get("text", "") for p in out_parts if "text" in p]
        for p in out_parts:
            inline = p.get("inlineData") or p.get("inline_data")
            if inline and inline.get("data"):
                mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                return base64.b64decode(inline["data"]), mime
        reason = cand.get("finishReason", "NO_IMAGE")
        raise FatalAPIError(
            f"{asset['id']}: response contained no image (finishReason={reason}"
            + (f", text={' '.join(texts)[:200]!r}" if texts else "") + ")"
        )
    raise FatalAPIError(f"{asset['id']}: {last_err}")


# ---------------------------------------------------------------------------
# Output processing
# ---------------------------------------------------------------------------

def save_render(raw: bytes, out_path: Path, keep_raw: Path | None = None, crop_bottom: int = 0) -> tuple[int, int]:
    from PIL import Image, ImageOps

    im = Image.open(io.BytesIO(raw))
    im = ImageOps.exif_transpose(im)
    if crop_bottom > 0 and im.height > crop_bottom + 100:
        # Pollinations stamps a small wordmark in the bottom strip; crop it before framing.
        im = im.crop((0, 0, im.width, im.height - crop_bottom))
    if keep_raw is not None:
        keep_raw.parent.mkdir(parents=True, exist_ok=True)
        ext = ".png" if im.format == "PNG" else ".jpg"
        keep_raw.with_suffix(ext).write_bytes(raw)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, (236, 233, 224))
        bg.paste(im, mask=im.split()[-1])
        im = bg
    else:
        im = im.convert("RGB")

    # Center-crop to 3:4 then resize to our web size.
    target_ratio = OUT_W / OUT_H
    ratio = im.width / im.height
    if ratio > target_ratio:
        new_w = round(im.height * target_ratio)
        left = (im.width - new_w) // 2
        im = im.crop((left, 0, left + new_w, im.height))
    elif ratio < target_ratio:
        new_h = round(im.width / target_ratio)
        top = (im.height - new_h) // 2
        im = im.crop((0, top, im.width, top + new_h))
    im = im.resize((OUT_W, OUT_H), Image.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    im.save(out_path, format="WEBP", quality=WEBP_QUALITY, method=6)
    return im.size


def export_prompt_pack(path: Path) -> None:
    lines = [
        "# Meta-fit Evolution — 3D model render prompt pack",
        "",
        "Generated from `scripts/generate_evolution_assets.py` (do not edit by hand; re-run",
        "`python scripts/generate_evolution_assets.py --dry-run` to refresh).",
        "",
        "Use these prompts with Nano Banana (Gemini app or Gemini API with a billing-enabled",
        "key). Attach the matching reference sheets from `design/reference/model-sheets/`:",
        "",
        "- Male assets: `hero-reference.jpg` (top row), `model-age-30.jpg` (top row), `model-athletic-unaged.jpg` (top row)",
        "- Female assets: `hero-reference.jpg` (bottom row), `model-age-30.jpg` (bottom row), `model-athletic-unaged.jpg` (bottom row)",
        "",
        "Save the finished renders as `web/assets/evolution/<id>.webp` (3:4 portrait,",
        "ideally 1024x1536 or larger; PNG/JPG are accepted too — any file matching `<id>.*`).",
        "Then re-run `python scripts/generate_evolution_assets.py --dry-run` to see what is",
        "still missing.",
        "",
    ]
    by_cat: dict[str, list[dict]] = {}
    for asset in CATALOG:
        by_cat.setdefault(asset["category"], []).append(asset)
    titles = {"starts": "Starting body types (8)", "goals": "Goal references (8)", "tiers": "Tier stages (10)"}
    for cat in ("tiers", "starts", "goals"):
        lines += [f"## {titles[cat]}", ""]
        for asset in by_cat.get(cat, []):
            lines += [
                f"### `{asset['id']}` — `web/assets/evolution/{asset['id']}.webp`",
                "",
                f"References: {', '.join('`' + p.name + '`' for p in reference_files(asset['sex']))}",
                "",
                "```text",
                build_prompt(asset),
                "```",
                "",
            ]
    path.write_text("\n".join(lines), encoding="utf-8")


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def select_assets(args) -> list[dict]:
    items = CATALOG
    if args.only:
        wanted = {x.strip() for x in args.only.split(",") if x.strip()}
        items = [a for a in items if a["id"] in wanted or any(w.endswith("-") and a["id"].startswith(w) for w in wanted)]
        missing = [w for w in wanted if not any(a["id"] == w or (w.endswith("-") and a["id"].startswith(w)) for a in items)]
        if missing:
            raise SystemExit(f"Unknown --only ids: {', '.join(missing)}")
    if args.category:
        cats = {c.strip() for c in args.category.split(",") if c.strip()}
        items = [a for a in items if a["category"] in cats]
    if args.sex:
        items = [a for a in items if a["sex"] == args.sex]
    return items


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--only", help="Comma separated asset ids or prefixes (e.g. tier-bronze-male, goal-, start-soft-)")
    parser.add_argument("--category", help="tiers | starts | goals (comma separated)")
    parser.add_argument("--sex", choices=["male", "female"])
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"Image model (default {DEFAULT_MODEL}); known: {', '.join(KNOWN_MODELS)}")
    parser.add_argument("--size", default="2K", help="Requested image size: 1K | 2K | 4K (default 2K)")
    parser.add_argument("--aspect", default="3:4")
    parser.add_argument("--out", default=str(OUT_DIR))
    parser.add_argument("--sleep", type=float, default=None, help="Delay between requests in seconds (auto: 48s for pollinations, 4s for gemini)")
    parser.add_argument("--seed-offset", type=int, default=0, help="Offset added to the Pollinations seed to reroll a render")
    parser.add_argument("--retries", type=int, default=2)
    parser.add_argument("--timeout", type=int, default=180)
    parser.add_argument("--force", action="store_true", help="Regenerate even if the output file exists")
    parser.add_argument("--provider", choices=["gemini", "pollinations", "higgsfield"], default="gemini",
                        help="Image generation backend (default gemini / Nano Banana; pollinations is keyless; "
                             "higgsfield uses the reference-conditioned CLI with seedream_v5_pro by default)")
    parser.add_argument("--keep-raw", action="store_true", help="Keep the untouched API image in design/generated-raw/")
    parser.add_argument("--dry-run", action="store_true", help="Only write the prompt pack and print the plan")
    parser.add_argument("--export-prompts", metavar="PATH", help="Write the markdown prompt pack to PATH (default design/evolution-asset-prompts.md)")
    args = parser.parse_args(argv)

    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = ROOT / out_dir

    if args.export_prompts or args.dry_run:
        pack_path = ROOT / args.export_prompts if args.export_prompts and not Path(args.export_prompts).is_absolute() else (Path(args.export_prompts) if args.export_prompts else PROMPT_PACK)
        export_prompt_pack(pack_path)
        print(f"Prompt pack written: {pack_path}")

    if args.provider == "higgsfield" and args.model == DEFAULT_MODEL:
        args.model = "seedream_v5_pro"

    assets = select_assets(args)
    todo = [a for a in assets if args.force or not (out_dir / f"{a['id']}.webp").exists()]
    print(f"Model: {args.model} | size: {args.size} | selected: {len(assets)} | to generate: {len(todo)}")
    for a in assets:
        status = "generate" if a in todo else "skip (exists)"
        print(f"  - {a['id']:<28} [{a['category']}, {a['sex']}] {status}")

    if args.dry_run:
        print("\nDry run complete — no API calls were made.")
        return 0
    if not todo:
        print("Nothing to generate.")
        return 0

    key = ""
    if args.provider == "gemini":
        key = read_env_key()
        if not key:
            print("ERROR: GEMINI_API_KEY is not set (environment or .env).", file=sys.stderr)
            return 2
    if args.sleep is None:
        args.sleep = 4.0 if args.provider in ("gemini", "higgsfield") else 48.0

    started = time.time()
    failures: list[tuple[str, str]] = []
    for index, asset in enumerate(todo, 1):
        target = out_dir / f"{asset['id']}.webp"
        print(f"[{index}/{len(todo)}] {asset['id']} ({args.provider}) ...", flush=True)
        t0 = time.time()
        try:
            if args.provider == "pollinations":
                raw, mime = generate_pollinations(asset, timeout=args.timeout, retries=max(args.retries, 4), seed_offset=args.seed_offset)
            elif args.provider == "higgsfield":
                raw, mime = generate_higgsfield(asset, model=args.model, aspect=args.aspect, timeout=args.timeout)
            else:
                raw, mime = generate(asset, key=key, model=args.model, size=args.size, aspect=args.aspect,
                                     retries=args.retries, timeout=args.timeout)
            raw_path = (ROOT / "design" / "generated-raw" / asset["id"]) if args.keep_raw else None
            size = save_render(raw, target, raw_path, crop_bottom=72 if args.provider == "pollinations" else 0)
            kb = target.stat().st_size // 1024
            print(f"    saved {target.relative_to(ROOT) if target.is_relative_to(ROOT) else target} "
                  f"({size[0]}x{size[1]}, {kb} KB, {time.time() - t0:.1f}s, source {mime})", flush=True)
        except FatalAPIError as exc:
            msg = str(exc)
            print(f"    FAILED: {msg}", flush=True)
            failures.append((asset["id"], msg))
            if ("ZERO free-tier quota" in msg or "API key rejected" in msg
                    or "not_enough_credits" in msg or "job_minimum_basic_plan_required" in msg
                    or "not authenticated" in msg or "CLI not found" in msg):
                print("\nStopping: fix the API key / billing / Higgsfield login and re-run. "
                      "Already-generated files are kept.", file=sys.stderr)
                break
        if index < len(todo) and args.sleep > 0:
            time.sleep(args.sleep)

    elapsed = time.time() - started
    print(f"\nDone in {elapsed:.0f}s — generated {len(todo) - len(failures)}/{len(todo)}")
    if failures:
        print("Failures:")
        for aid, msg in failures:
            print(f"  - {aid}: {msg[:200]}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
