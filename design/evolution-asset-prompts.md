# Meta-fit Evolution — 3D model render prompt pack

Generated from `scripts/generate_evolution_assets.py` (do not edit by hand; re-run
`python scripts/generate_evolution_assets.py --dry-run` to refresh).

Use these prompts with Nano Banana (Gemini app or Gemini API with a billing-enabled
key). Attach the matching reference sheets from `design/reference/model-sheets/`:

- Male assets: `hero-reference.jpg` (top row), `model-age-30.jpg` (top row), `model-athletic-unaged.jpg` (top row)
- Female assets: `hero-reference.jpg` (bottom row), `model-age-30.jpg` (bottom row), `model-athletic-unaged.jpg` (bottom row)

Save the finished renders as `web/assets/evolution/<id>.webp` (3:4 portrait,
ideally 1024x1536 or larger; PNG/JPG are accepted too — any file matching `<id>.*`).
Then re-run `python scripts/generate_evolution_assets.py --dry-run` to see what is
still missing.

## Tier stages (10)

### `tier-bronze-male` — `web/assets/evolution/tier-bronze-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Transform this character into the BRONZE tier of the Meta-Fitness evolution game. Body of a complete fitness beginner — untrained and visibly out of shape: higher body fat around the waist and belly under the tank top, narrow rounded shoulders, thin arms with no visible muscle definition, soft chest, slightly slumped casual posture. Still a healthy everyday adult, not obese. Clearly the starting point of a fitness journey. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Add a faint warm copper-bronze aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-bronze-female` — `web/assets/evolution/tier-bronze-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Transform this character into the BRONZE tier of the Meta-Fitness evolution game. Body of a complete fitness beginner — untrained and visibly out of shape: higher body fat around the waist and belly under the tank top, narrow rounded shoulders, thin arms with no visible muscle definition, soft chest, slightly slumped casual posture. Still a healthy everyday adult, not obese. Clearly the starting point of a fitness journey. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Add a faint warm copper-bronze aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-silver-male` — `web/assets/evolution/tier-silver-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Transform this character into the SILVER tier of the Meta-Fitness evolution game. Body of a novice trainee a few months into training — still a little soft around the waist and lower belly, shoulders slightly broader than a beginner, arms and chest beginning to show the first hints of muscle tone, more upright posture, slightly firmer jawline. Wardrobe: plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Add a faint cool silver-white aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-silver-female` — `web/assets/evolution/tier-silver-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Transform this character into the SILVER tier of the Meta-Fitness evolution game. Body of a novice trainee a few months into training — still a little soft around the waist and lower belly, shoulders slightly broader than a beginner, arms and chest beginning to show the first hints of muscle tone, more upright posture, slightly firmer jawline. Wardrobe: plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Add a faint cool silver-white aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-gold-male` — `web/assets/evolution/tier-gold-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Transform this character into the GOLD tier of the Meta-Fitness evolution game. Body of an intermediate athlete — clearly athletic: broader shoulders, defined chest and arms, trimmer waist with a flat stomach, visible muscle tone in the arms and legs, leaner face and neck, confident upright posture. Wardrobe: fitted plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Add a faint rich gold aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-gold-female` — `web/assets/evolution/tier-gold-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Transform this character into the GOLD tier of the Meta-Fitness evolution game. Body of an intermediate athlete — clearly athletic: broader shoulders, defined chest and arms, trimmer waist with a flat stomach, visible muscle tone in the arms and legs, leaner face and neck, confident upright posture. Wardrobe: fitted plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Add a faint rich gold aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-platinum-male` — `web/assets/evolution/tier-platinum-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Transform this character into the PLATINUM tier of the Meta-Fitness evolution game. Body of an advanced athlete — strong, lean and muscular: wide shoulders, chiselled chest, clear six-pack abs, powerful defined arms and legs, low body fat, sharp jawline, confident posture. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers, midriff and upper abs subtly visible with clean white athletic sneakers. Add a faint icy cyan-platinum aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-platinum-female` — `web/assets/evolution/tier-platinum-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Transform this character into the PLATINUM tier of the Meta-Fitness evolution game. Body of an advanced athlete — strong, lean and muscular: wide shoulders, chiselled chest, clear six-pack abs, powerful defined arms and legs, low body fat, sharp jawline, confident posture. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers, midriff and upper abs subtly visible with clean white athletic sneakers. Add a faint icy cyan-platinum aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-diamond-male` — `web/assets/evolution/tier-diamond-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Transform this character into the DIAMOND tier of the Meta-Fitness evolution game. Peak goal physique — elite lean athlete-bodybuilder: very broad shoulders, full chiselled chest, razor-sharp six-pack abs, powerful defined arms and legs, extremely low body fat, heroic confident stance, subtle golden rim light. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers, defined abs visible with clean white athletic sneakers. Add a faint violet-diamond aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `tier-diamond-female` — `web/assets/evolution/tier-diamond-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Transform this character into the DIAMOND tier of the Meta-Fitness evolution game. Peak goal physique — elite lean athlete-bodybuilder: very broad shoulders, full chiselled chest, razor-sharp six-pack abs, powerful defined arms and legs, extremely low body fat, heroic confident stance, subtle golden rim light. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers, defined abs visible with clean white athletic sneakers. Add a faint violet-diamond aura glow behind the character and a thin matching aura ring on the studio floor.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

## Starting body types (8)

### `start-lean-male` — `web/assets/evolution/start-lean-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Show this character at the very start of their fitness journey. Starting body type LEAN — naturally slim adult: low muscle mass, narrow shoulders and narrow frame, thin arms and legs, flat chest, very little body fat, slender waist. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `start-lean-female` — `web/assets/evolution/start-lean-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Show this character at the very start of their fitness journey. Starting body type LEAN — naturally slim adult: low muscle mass, narrow shoulders and narrow frame, thin arms and legs, flat chest, very little body fat, slender waist. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `start-average-male` — `web/assets/evolution/start-average-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Show this character at the very start of their fitness journey. Starting body type AVERAGE — ordinary untrained build: neutral posture, moderate softness around the waist, ordinary shoulders and arms with no visible muscle definition, average weight. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `start-average-female` — `web/assets/evolution/start-average-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Show this character at the very start of their fitness journey. Starting body type AVERAGE — ordinary untrained build: neutral posture, moderate softness around the waist, ordinary shoulders and arms with no visible muscle definition, average weight. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `start-soft-male` — `web/assets/evolution/start-soft-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Show this character at the very start of their fitness journey. Starting body type SOFT — carrying excess body weight and higher body fat: rounder belly, softer chest, fuller face and thicker waist, low muscle tone, untrained. Still healthy and mobile, not extremely obese. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `start-soft-female` — `web/assets/evolution/start-soft-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Show this character at the very start of their fitness journey. Starting body type SOFT — carrying excess body weight and higher body fat: rounder belly, softer chest, fuller face and thicker waist, low muscle tone, untrained. Still healthy and mobile, not extremely obese. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `start-muscular-male` — `web/assets/evolution/start-muscular-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Show this character at the very start of their fitness journey. Starting body type MUSCULAR — already a consistent gym-goer: broad shoulders, well-developed chest and arms, strong legs, flat trim waist, athletic V-taper, confident posture; only light finishing polish is needed to reach the goal physique. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `start-muscular-female` — `web/assets/evolution/start-muscular-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Show this character at the very start of their fitness journey. Starting body type MUSCULAR — already a consistent gym-goer: broad shoulders, well-developed chest and arms, strong legs, flat trim waist, athletic V-taper, confident posture; only light finishing polish is needed to reach the goal physique. Wardrobe: loose plain black athletic tank top and black cargo joggers with clean white athletic sneakers. Faint warm bronze aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

## Goal references (8)

### `goal-lean_bulk-male` — `web/assets/evolution/goal-lean_bulk-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Final GOAL physique for the LEAN TO BULK path — noticeably bigger and more muscular: thick broad shoulders, full chest and back, powerful arms and legs, a fuller solid frame with a thicker waist from muscle mass, smooth strong bulking look with moderate definition rather than shredded abs, confident stance. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `goal-lean_bulk-female` — `web/assets/evolution/goal-lean_bulk-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Final GOAL physique for the LEAN TO BULK path — noticeably bigger and more muscular: thick broad shoulders, full chest and back, powerful arms and legs, a fuller solid frame with a thicker waist from muscle mass, smooth strong bulking look with moderate definition rather than shredded abs, confident stance. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `goal-cut_muscular-male` — `web/assets/evolution/goal-cut_muscular-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Final GOAL physique for the BULK TO MUSCULAR path — very lean and highly defined: wide shoulders, chiselled chest, sharp visible six-pack abs, powerful defined arms and legs, low body fat, cut athletic V-taper, confident stance. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `goal-cut_muscular-female` — `web/assets/evolution/goal-cut_muscular-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Final GOAL physique for the BULK TO MUSCULAR path — very lean and highly defined: wide shoulders, chiselled chest, sharp visible six-pack abs, powerful defined arms and legs, low body fat, cut athletic V-taper, confident stance. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `goal-recomp-male` — `web/assets/evolution/goal-recomp-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Final GOAL physique for the RECOMPOSITION path — balanced, athletic and healthy: broad shoulders, defined chest, visible abs, trim waist, strong toned arms and legs, lean but natural (not extreme bodybuilder), energetic posture. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `goal-recomp-female` — `web/assets/evolution/goal-recomp-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Final GOAL physique for the RECOMPOSITION path — balanced, athletic and healthy: broad shoulders, defined chest, visible abs, trim waist, strong toned arms and legs, lean but natural (not extreme bodybuilder), energetic posture. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `goal-stay_fit-male` — `web/assets/evolution/goal-stay_fit-male.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the MALE character shown in the TOP row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the male character.

Final GOAL physique for the FITNESS TRACKING / STAY FIT path — fit, active and healthy: lean toned athletic body, flat stomach, gently defined shoulders, arms and legs, good posture, natural sustainable athletic look, not a bodybuilder. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```

### `goal-stay_fit-female` — `web/assets/evolution/goal-stay_fit-female.webp`

References: `hero-reference.jpg`, `model-age-30.jpg`, `model-athletic-unaged.jpg`

```text
The attached reference sheets are official Meta-Fitness 3D model sheets. Use them as the exact identity, outfit, lighting and rendering-style reference for the FEMALE character shown in the BOTTOM row of each reference sheet. Keep the same face, hairstyle, skin tone, athletic clothing style and dark studio look for the female character.

Final GOAL physique for the FITNESS TRACKING / STAY FIT path — fit, active and healthy: lean toned athletic body, flat stomach, gently defined shoulders, arms and legs, good posture, natural sustainable athletic look, not a bodybuilder. Wardrobe: fitted plain black athletic tank top (female: fitted black sports crop top) and black cargo joggers with clean white athletic sneakers. Faint violet-diamond aura glow and floor ring.

OUTPUT FORMAT: one single full-body 3D render of this one character, FRONT view only, centered, standing in a relaxed neutral pose facing the camera, arms relaxed and slightly away from the sides, full figure visible from head to toe with comfortable empty margin above the head and below the sneakers. Vertical 3:4 portrait composition. Cinematic soft studio lighting, smooth polished PBR 3D character render with realistic anatomy and fabric detail, seamless dark slate-grey studio backdrop with a gentle floor reflection and soft contact shadow. STRICT: no text, no captions, no logos, no watermarks, no UI, no extra people, no collage, no multiple views, no side/back views, no split screen, no frame.
```
