from __future__ import annotations

import json
import re
from typing import Any

import httpx

FOOD_VISION_PROMPT = """You are a nutrition computer-vision assistant. Identify the food in this photo.
Return ONLY a compact JSON object with keys:
- food_name (short English name of the dominant dish)
- weight_g (realistic edible portion estimate in grams, number)
- meal_type (breakfast, lunch, dinner, morning_snack or evening_snack)
- confidence (0 to 1)
- notes (one short sentence about uncertainty or visible ingredients)
Do not return markdown. If the image does not contain food, return {"food_name": "", "weight_g": 0, "meal_type": "snack", "confidence": 0, "notes": "No food detected"}."""

BODY_VISION_PROMPT = """You are a fitness body-composition estimation assistant analyzing one or more user body photos (e.g. front, side, back 360° views) to configure a parametric 3D virtual anatomy model.
These are visual approximations for fitness visualization, NOT medical diagnoses.
Return ONLY a compact JSON object with these exact keys (no markdown fences):
- person_detected (boolean)
- sex_estimate ("male" or "female" or null)
- estimated_age (number 15..85 or null)
- estimated_height_cm (number 135..220 or null, only rough estimate if full body visible)
- estimated_weight_kg (number 35..200 or null, rough estimate if full body visible)
- body_fat_pct (number 4..55, realistic visual estimate)
- muscle_mass_pct (number 20..56, skeletal muscle % of body weight)
- build (one of: "skinny", "slim", "athletic", "bodybuilder", "heavier")
- measurements_cm (object with optional rough estimates for neck, shoulders, chest, waist, hips, bicep, thigh, calf — numbers or null)
- confidence (number 0..1)
- notes (one or two concise sentences noting visible physique traits and reminding the user they can adjust any number manually)
If no human body is clearly visible, return {"person_detected": false, "confidence": 0, "notes": "No full or partial body clearly visible. Please upload a clear photo or enter measurements manually."}."""


def parse_json_object(text: str) -> dict[str, Any] | None:
    if not text:
        return None
    cleaned = text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE | re.DOTALL).strip()
    try:
        value = json.loads(cleaned)
        return value if isinstance(value, dict) else None
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if not match:
            return None
        try:
            value = json.loads(match.group(0))
            return value if isinstance(value, dict) else None
        except json.JSONDecodeError:
            return None


class TextProvider:
    name = "base"

    async def generate(self, prompt: str, system: str | None = None, max_tokens: int = 500) -> str | None:  # pragma: no cover - abstract
        raise NotImplementedError


class VisionProvider:
    name = "base"

    async def analyze_image(self, raw: bytes, content_type: str, hint: str | None = None) -> dict | None:  # pragma: no cover - abstract
        raise NotImplementedError


class GeminiProvider(TextProvider, VisionProvider):
    name = "gemini"

    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    @property
    def endpoint(self) -> str:
        return f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"

    async def _call(self, parts: list[dict], system: str | None, max_tokens: int, timeout: float = 20.0) -> str | None:
        body: dict[str, Any] = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": {"temperature": 0.35, "maxOutputTokens": max_tokens, "topP": 0.9},
        }
        if system:
            body["system_instruction"] = {"parts": [{"text": system}]}
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                # Send the key as a header so it never appears in request URLs or access logs.
                response = await client.post(self.endpoint, headers={"x-goog-api-key": self.api_key}, json=body)
                response.raise_for_status()
                data = response.json()
            candidates = data.get("candidates") or []
            if not candidates:
                return None
            chunks = candidates[0].get("content", {}).get("parts", [])
            text = "".join(chunk.get("text", "") for chunk in chunks).strip()
            return text or None
        except (httpx.HTTPError, ValueError, KeyError):
            return None

    async def generate(self, prompt: str, system: str | None = None, max_tokens: int = 500) -> str | None:
        return await self._call([{"text": prompt}], system, max_tokens)

    async def analyze_image(self, raw: bytes, content_type: str, hint: str | None = None) -> dict | None:
        import base64

        prompt = FOOD_VISION_PROMPT
        if hint:
            prompt += f"\nUser hint (may be incomplete): {hint[:120]}"
        parts = [
            {"inline_data": {"mime_type": content_type or "image/jpeg", "data": base64.b64encode(raw).decode("ascii")}},
            {"text": prompt},
        ]
        text = await self._call(parts, None, 260, timeout=35.0)
        parsed = parse_json_object(text or "")
        if not parsed:
            return None
        return {
            "food_name": str(parsed.get("food_name") or "").strip(),
            "weight_g": float(parsed.get("weight_g") or 0) or 150.0,
            "meal_type": str(parsed.get("meal_type") or "lunch"),
            "confidence": float(parsed.get("confidence") or 0.6),
            "notes": str(parsed.get("notes") or "").strip() or None,
            "provider": "Gemini vision",
        }

    async def analyze_body_images(self, images: list[tuple[bytes, str, str]], hints: dict | None = None) -> dict | None:
        import base64

        parts: list[dict] = []
        for raw, content_type, label in images[:4]:
            parts.append({"text": f"Photo view: {label}"})
            parts.append({"inline_data": {"mime_type": content_type or "image/jpeg", "data": base64.b64encode(raw).decode("ascii")}})
        prompt = BODY_VISION_PROMPT
        if hints:
            clean_hints = {k: v for k, v in hints.items() if v not in (None, "", 0)}
            if clean_hints:
                prompt += f"\nOptional user-provided context (trust these over visual guesses when supplied): {json.dumps(clean_hints)}"
        parts.append({"text": prompt})
        text = await self._call(parts, None, 550, timeout=45.0)
        parsed = parse_json_object(text or "")
        if not parsed:
            return None
        parsed["provider"] = "Gemini Vision"
        return parsed


class GrokProvider(TextProvider, VisionProvider):
    name = "grok"

    def __init__(self, api_key: str, model: str, vision_model: str = "grok-2-vision-1212"):
        self.api_key = api_key
        self.model = model
        self.vision_model = vision_model

    async def _call(self, messages: list[dict], max_tokens: int, timeout: float = 20.0, model: str | None = None) -> str | None:
        body = {"model": model or self.model, "messages": messages, "temperature": 0.35, "max_tokens": max_tokens}
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                response = await client.post(
                    "https://api.x.ai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
                    json=body,
                )
                response.raise_for_status()
                data = response.json()
            choices = data.get("choices") or []
            if not choices:
                return None
            return (choices[0].get("message", {}).get("content") or "").strip() or None
        except (httpx.HTTPError, ValueError, KeyError):
            return None

    async def generate(self, prompt: str, system: str | None = None, max_tokens: int = 500) -> str | None:
        messages = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})
        return await self._call(messages, max_tokens)

    async def analyze_image(self, raw: bytes, content_type: str, hint: str | None = None) -> dict | None:
        import base64

        prompt = FOOD_VISION_PROMPT + (f"\nUser hint: {hint[:120]}" if hint else "")
        data_url = f"data:{content_type or 'image/jpeg'};base64,{base64.b64encode(raw).decode('ascii')}"
        messages = [{
            "role": "user",
            "content": [
                {"type": "image_url", "image_url": {"url": data_url, "detail": "low"}},
                {"type": "text", "text": prompt},
            ],
        }]
        text = await self._call(messages, 260, timeout=35.0, model=self.vision_model)
        parsed = parse_json_object(text or "")
        if not parsed:
            return None
        return {
            "food_name": str(parsed.get("food_name") or "").strip(),
            "weight_g": float(parsed.get("weight_g") or 0) or 150.0,
            "meal_type": str(parsed.get("meal_type") or "lunch"),
            "confidence": float(parsed.get("confidence") or 0.6),
            "notes": str(parsed.get("notes") or "").strip() or None,
            "provider": "Grok vision",
        }
