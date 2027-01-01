// Real-time 360° parametric 3D virtual anatomy engine (Three.js).
// Builds sculpted male & female virtual avatars entirely procedurally (zero static photos)
// with live morphing for height, weight, body fat %, muscle mass %, age and somatotype build,
// 8 anatomical layers, side-by-side Male vs Female & Current vs Goal comparison modes,
// interactive 3D muscle picking, tape-measure guides, pedestal turntable, breathing idle animation
// and reactive workout completion pulse/pump effects.

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Evolution tier palette shared by the pedestal aura and the frontend badges.
export const TIER_COLORS = {
  bronze: '#C98A5B',
  silver: '#C7D0DB',
  gold: '#E6C15A',
  platinum: '#9ADDE3',
  diamond: '#B7A6FF',
};

export function tierColor(value) {
  const key = typeof value === 'string' ? value.toLowerCase() : '';
  if (TIER_COLORS[key]) return TIER_COLORS[key];
  if (/^#[0-9a-f]{6}$/i.test(String(value || ''))) return value;
  return TIER_COLORS.bronze;
}

// Decorative body-structure glyph used across onboarding and evolution cards.
// Pure CSS-coloured SVG silhouette (currentColor) so tiers/paths can theme it.
export function bodyGlyph(kind = 'average', opts = {}) {
  const key = ['lean', 'average', 'soft', 'muscular', 'athletic'].includes(kind) ? kind : 'average';
  const map = {
    lean: { sw: 7.0, ww: 5.3, hw: 6.1, arm: 3.0, leg: 4.6 },
    average: { sw: 9.2, ww: 7.6, hw: 8.3, arm: 3.8, leg: 5.6 },
    soft: { sw: 10.4, ww: 11.2, hw: 10.8, arm: 4.8, leg: 6.6 },
    athletic: { sw: 11.2, ww: 6.9, hw: 8.0, arm: 4.4, leg: 6.0 },
    muscular: { sw: 13.2, ww: 7.0, hw: 8.6, arm: 5.4, leg: 6.8 },
  };
  const p = map[key];
  const cx = 32;
  const armX = p.sw + p.arm * 0.62;
  const torso = `M ${cx - p.sw} 22 C ${cx - p.sw * 0.55} 17 ${cx + p.sw * 0.55} 17 ${cx + p.sw} 22 `
    + `C ${cx + p.ww * 0.95} 33 ${cx + p.ww} 41 ${cx + p.ww} 48 `
    + `C ${cx + p.hw * 0.96} 55 ${cx + p.hw} 58 ${cx + p.hw - 0.4} 62 `
    + `L ${cx + p.hw * 0.24} 64.5 L ${cx - p.hw * 0.24} 64.5 L ${cx - p.hw + 0.4} 62 `
    + `C ${cx - p.hw} 58 ${cx - p.hw * 0.96} 55 ${cx - p.ww} 48 `
    + `C ${cx - p.ww} 41 ${cx - p.ww * 0.95} 33 ${cx - p.sw} 22 Z`;
  const colorStyle = opts.color ? ` style="color:${opts.color}"` : '';
  return `<svg class="body-glyph ${escapeAttr(opts.className || '')}" viewBox="0 0 64 104" aria-hidden="true" focusable="false"${colorStyle}>`
    + `<circle cx="${cx}" cy="11" r="6.1" fill="currentColor"/>`
    + `<rect x="${cx - 3}" y="15" width="6" height="7" rx="2.4" fill="currentColor"/>`
    + `<path d="${torso}" fill="currentColor"/>`
    + `<g fill="none" stroke="currentColor" stroke-linecap="round">`
    + `<path d="M ${cx - p.sw + 1.2} 24.5 Q ${cx - armX} 38 ${cx - armX - 0.8} 57" stroke-width="${p.arm}"/>`
    + `<path d="M ${cx + p.sw - 1.2} 24.5 Q ${cx + armX} 38 ${cx + armX + 0.8} 57" stroke-width="${p.arm}"/>`
    + `<path d="M ${cx - p.hw * 0.46} 62 Q ${cx - p.hw * 0.5} 79 ${cx - p.hw * 0.5} 98" stroke-width="${p.leg}"/>`
    + `<path d="M ${cx + p.hw * 0.46} 62 Q ${cx + p.hw * 0.5} 79 ${cx + p.hw * 0.5} 98" stroke-width="${p.leg}"/>`
    + `</g></svg>`;
}

function escapeAttr(value) {
  return String(value || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function glyphKindFor({ bodyFatPct = 18, muscleMassPct = 40, build = '' } = {}) {
  const bf = Number(bodyFatPct) || 18;
  const mm = Number(muscleMassPct) || 40;
  if (build === 'bodybuilder' || mm >= 46) return 'muscular';
  if (build === 'heavier' || bf >= 28) return 'soft';
  if (build === 'skinny' || (bf <= 13.5 && mm < 40)) return 'lean';
  if (build === 'athletic' || mm >= 42) return 'athletic';
  return 'average';
}

export const BUILD_PRESETS = {
  skinny: { muscleMult: 0.78, fatOffset: -3.5, frameMult: 0.90, shoulderMult: 0.92, waistMult: 0.90, label: 'Skinny', sub: 'Ectomorph' },
  slim: { muscleMult: 0.90, fatOffset: -1.5, frameMult: 0.95, shoulderMult: 0.96, waistMult: 0.94, label: 'Slim', sub: 'Lean build' },
  athletic: { muscleMult: 1.06, fatOffset: 0, frameMult: 1.0, shoulderMult: 1.04, waistMult: 0.97, label: 'Athletic', sub: 'Athletic build' },
  bodybuilder: { muscleMult: 1.34, fatOffset: -4.0, frameMult: 1.08, shoulderMult: 1.14, waistMult: 0.95, label: 'Muscular', sub: 'Mesomorph' },
  heavier: { muscleMult: 1.04, fatOffset: 9.0, frameMult: 1.10, shoulderMult: 1.04, waistMult: 1.18, label: 'Heavier', sub: 'Endomorph' },
};

// Starting body structure modifiers (mirrors app/anatomy/evolution.py START_MODS)
export const START_MODS = {
  lean: { bf: -2.5, mm: -3.5, build: 'skinny' },
  average: { bf: 0.5, mm: -1.0, build: null },
  soft: { bf: 4.5, mm: -2.0, build: 'heavier' },
  muscular: { bf: -2.0, mm: 4.5, build: 'bodybuilder' },
};

export const PATH_LABELS = {
  lean_bulk: 'Muscular bulk',
  cut_muscular: 'Lean and defined',
  recomp: 'Toned and balanced',
  stay_fit: 'Healthy and athletic',
};

// Shared deterministic composition estimator (mirrors app/profiles/service.py + evolution.py)
export function estimateComposition({ gender = 'male', heightCm = 175, weightKg = 74, age = 28, bodyFatPct = null, musclePctOverride = null, goal = 'healthy_tracking', targetWeightKg = null, bodyStart = null, bodyPath = null } = {}) {
  const rawGender = String(gender || 'male').toLowerCase();
  const neutralGender = ['non_binary', 'nonbinary', 'prefer_not_to_say', 'neutral', 'other', 'any'].includes(rawGender);
  const sex = rawGender === 'female' ? 'female' : (neutralGender ? 'neutral' : 'male');
  const isNeutral = sex === 'neutral';
  const h = clamp(Number(heightCm) || (sex === 'female' ? 165 : isNeutral ? 171 : 178), 120, 230);
  const w = clamp(Number(weightKg) || (sex === 'female' ? 60 : isNeutral ? 68 : 75), 35, 250);
  const a = clamp(Number(age) || 28, 13, 100);
  const bmi = w / ((h / 100) ** 2);
  const sexVal = sex === 'male' ? 1 : (isNeutral ? 0.5 : 0);
  const deurenberg = clamp(1.2 * bmi + 0.23 * a - 10.8 * sexVal - 5.4, 3.5, 58);
  const rawBf = bodyFatPct != null && Number.isFinite(Number(bodyFatPct))
    ? clamp(Number(bodyFatPct), 3, 65)
    : Math.round(deurenberg * 10) / 10;
  const startMod = START_MODS[bodyStart] || null;
  const bf = Math.round(clamp(rawBf + (startMod ? startMod.bf : 0), 5, 55) * 10) / 10;
  const fatMass = w * (bf / 100);
  const leanMass = Math.max(20, w - fatMass);
  const baseRatio = sex === 'male' ? 0.56 : (isNeutral ? 0.53 : 0.50);
  const ageAdj = clamp((30 - a) * 0.0014, -0.06, 0.02);
  const autoMuscleKg = leanMass * (baseRatio + ageAdj);
  const autoMusclePct = (autoMuscleKg / w) * 100;
  const rawMmPct = musclePctOverride != null && Number.isFinite(Number(musclePctOverride))
    ? clamp(Number(musclePctOverride), 18, 60)
    : Math.round(autoMusclePct * 10) / 10;
  const mmPct = Math.round(clamp(rawMmPct + (startMod ? startMod.mm : 0), 18, 60) * 10) / 10;
  const muscleKg = w * (mmPct / 100);
  const boneKg = leanMass * 0.15;
  const waterPct = clamp(((leanMass * 0.73) / w) * 100, 38, 70);
  const ffmi = leanMass / ((h / 100) ** 2);
  const bmr = Math.round(370 + 21.6 * leanMass);

  // Anthropometric tape estimates (neutral blends the female & male models)
  const isF = sex === 'female';
  const r1 = (x) => Math.round(Math.max(10, x) * 10) / 10;
  const rd1 = (x) => Math.round(x * 10) / 10;
  const tapeFor = (asFemale) => {
    const hScale = h / (asFemale ? 165 : 177);
    const fatDelta = bf - (asFemale ? 24 : 17);
    const musDelta = mmPct - (asFemale ? 33 : 42);
    const mScale = clamp((bmi / (asFemale ? 22 : 23.5)) ** 0.42, 0.84, 1.32);
    return asFemale ? {
      neck: r1((31.5 + fatDelta * 0.14 + musDelta * 0.08) * (hScale ** 0.35)),
      shoulders: r1((98 + musDelta * 0.55 + fatDelta * 0.25) * hScale * (mScale ** 0.45)),
      chest: r1((88 + fatDelta * 0.58 + musDelta * 0.42) * hScale * (mScale ** 0.4)),
      waist: r1((70 + fatDelta * 0.95 - musDelta * 0.15) * hScale * (mScale ** 0.45)),
      hips: r1((96 + fatDelta * 0.85 + musDelta * 0.35) * hScale * (mScale ** 0.42)),
      bicep: r1((27.5 + musDelta * 0.42 + fatDelta * 0.22) * (hScale ** 0.45)),
      thigh: r1((55.5 + fatDelta * 0.52 + musDelta * 0.48) * hScale * (mScale ** 0.4)),
      calf: r1((35 + musDelta * 0.24 + fatDelta * 0.16) * (hScale ** 0.45)),
    } : {
      neck: r1((37.5 + fatDelta * 0.18 + musDelta * 0.14) * (hScale ** 0.35)),
      shoulders: r1((114 + musDelta * 0.82 + fatDelta * 0.28) * hScale * (mScale ** 0.45)),
      chest: r1((98 + musDelta * 0.72 + fatDelta * 0.52) * hScale * (mScale ** 0.42)),
      waist: r1((82 + fatDelta * 1.12 - musDelta * 0.16) * hScale * (mScale ** 0.45)),
      hips: r1((95.5 + fatDelta * 0.68 + musDelta * 0.32) * hScale * (mScale ** 0.38)),
      bicep: r1((33.5 + musDelta * 0.62 + fatDelta * 0.20) * (hScale ** 0.45)),
      thigh: r1((56.5 + musDelta * 0.56 + fatDelta * 0.44) * hScale * (mScale ** 0.42)),
      calf: r1((36.8 + musDelta * 0.28 + fatDelta * 0.16) * (hScale ** 0.45)),
    };
  };
  let meas = tapeFor(isF);
  if (isNeutral) {
    const m = tapeFor(false);
    const f = tapeFor(true);
    meas = Object.fromEntries(Object.keys(m).map((k) => [k, rd1((m[k] + f[k]) / 2)]));
  }
  meas.waist_to_hip = Math.round((meas.waist / meas.hips) * 100) / 100;

  let build = 'athletic';
  if (startMod && startMod.build) build = startMod.build;
  else if (bmi < 18.8) build = 'skinny';
  else if ((sex === 'male' && ffmi >= 22) || (sex === 'female' && ffmi >= 17.5) || (isNeutral && ffmi >= 19.75)) build = 'bodybuilder';
  else if ((sex === 'male' && bf >= 26 && bmi >= 27) || (sex === 'female' && bf >= 34 && bmi >= 27) || (isNeutral && bf >= 30 && bmi >= 27) || bmi >= 28.5) build = 'heavier';
  else if ((sex === 'male' && bf <= 15 && bmi < 22) || (sex === 'female' && bf <= 22 && bmi < 20.5) || bmi < 21.5) build = 'slim';

  // Goal projection: path-based (Diamond reference) or fallback to the primary goal.
  const ranges = {
    male: { bfLow: 10, bfMid: 14, bfHigh: 20, mmCeiling: 53 },
    female: { bfLow: 18, bfMid: 23, bfHigh: 28, mmCeiling: 44 },
    neutral: { bfLow: 14, bfMid: 18.5, bfHigh: 24, mmCeiling: 48 },
  }[sex];
  const validPath = bodyPath && PATH_LABELS[bodyPath] ? bodyPath : null;
  let goalW = Number(targetWeightKg) || w;
  let goalBf = bf;
  let goalMm = mmPct;
  let goalLabel = 'Athletic balance';
  let goalBuild = 'athletic';
  if (validPath === 'lean_bulk') {
    goalBf = clamp(bf + 1.5, ranges.bfLow + 1, ranges.bfHigh);
    goalMm = Math.min(ranges.mmCeiling, Math.max(mmPct + 9, mmPct * 1.16));
    goalW = Math.max(w * 1.08, targetWeightKg && targetWeightKg > w ? Number(targetWeightKg) : 0);
    goalLabel = PATH_LABELS[validPath];
    goalBuild = 'bodybuilder';
  } else if (validPath === 'cut_muscular') {
    goalBf = clamp(Math.min(bf - 7, ranges.bfHigh - 3), ranges.bfLow, ranges.bfHigh);
    goalMm = Math.min(ranges.mmCeiling - 2, mmPct + 5);
    goalW = targetWeightKg && targetWeightKg < w ? Number(targetWeightKg) : w * 0.94;
    goalLabel = PATH_LABELS[validPath];
    goalBuild = goalMm >= ranges.mmCeiling - 8 ? 'bodybuilder' : 'athletic';
  } else if (validPath === 'recomp') {
    goalBf = clamp(Math.min(bf - 4.5, ranges.bfHigh - 2), ranges.bfLow + 1, ranges.bfHigh);
    goalMm = Math.min(ranges.mmCeiling - 3, mmPct + 5.5);
    goalW = targetWeightKg ? Number(targetWeightKg) : w;
    goalLabel = PATH_LABELS[validPath];
  } else if (validPath === 'stay_fit') {
    goalBf = clamp(Math.min(bf - 2.5, ranges.bfMid + 1), ranges.bfLow + 1, ranges.bfHigh);
    goalMm = Math.min(ranges.mmCeiling - 4, mmPct + 3);
    goalW = targetWeightKg ? Number(targetWeightKg) : w;
    goalLabel = PATH_LABELS[validPath];
  } else if (goal === 'fat_loss') {
    goalW = targetWeightKg && targetWeightKg < w ? Number(targetWeightKg) : Math.max(45, w * 0.9);
    goalBf = Math.max(ranges.bfLow, bf - (sex === 'male' ? 5.5 : 5));
    goalMm = Math.min(ranges.mmCeiling - 2, mmPct + 2.2);
    goalLabel = 'Leaner target';
  } else if (goal === 'muscle_gain') {
    goalW = targetWeightKg && targetWeightKg > w ? Number(targetWeightKg) : w * 1.06;
    goalBf = clamp(bf, ranges.bfLow + 2, ranges.bfHigh);
    goalMm = Math.min(ranges.mmCeiling, mmPct + 4);
    goalLabel = 'Muscular target';
    goalBuild = 'bodybuilder';
  } else {
    goalBf = Math.abs(bf - ranges.bfMid) > 3 ? ranges.bfMid : bf;
    goalMm = Math.min(ranges.mmCeiling - 4, mmPct + 2);
  }
  if (validPath) {
    goalMm = Math.min(ranges.mmCeiling, Math.max(goalMm, mmPct + 2.5));
    if (validPath !== 'lean_bulk') goalBf = Math.min(goalBf, Math.max(ranges.bfLow, bf - 2));
    goalBf = round1(goalBf); goalMm = round1(goalMm); goalW = round1(goalW);
  }

  function round1(x) { return Math.round(x * 10) / 10; }

  return {
    sex, height_cm: rd1(h), weight_kg: rd1(w), age: a,
    bmi: rd1(bmi),
    body_fat_pct: rd1(bf),
    estimated_body_fat_pct: rd1(deurenberg),
    body_fat_source: bodyFatPct != null ? 'measured' : 'estimated',
    fat_mass_kg: rd1(fatMass),
    lean_mass_kg: rd1(leanMass),
    muscle_mass_pct: rd1(mmPct),
    muscle_mass_kg: rd1(muscleKg),
    bone_mass_kg: rd1(boneKg),
    body_water_pct: rd1(waterPct),
    ffmi: rd1(ffmi),
    bmr_estimate: bmr,
    build,
    body_start: startMod ? bodyStart : null,
    estimated_measurements_cm: meas,
    goal_projection: {
      goal, path: validPath, label: goalLabel, build: goalBuild,
      weight_kg: rd1(goalW), body_fat_pct: rd1(goalBf), muscle_mass_pct: rd1(goalMm),
      fat_mass_kg: rd1(goalW * goalBf / 100), muscle_mass_kg: rd1(goalW * goalMm / 100),
      delta_weight_kg: rd1(goalW - w), delta_bf_pct: rd1(goalBf - bf), delta_muscle_pct: rd1(goalMm - mmPct),
    },
  };
}

// US Navy circumference body-fat % formula (Hodgdon & Beckett metric SI formula, cm)
export function estimateUsNavyBodyFat({ gender = 'male', heightCm, neckCm, waistCm, hipCm = 0 }) {
  const h = Number(heightCm);
  const n = Number(neckCm);
  const w = Number(waistCm);
  const hip = Number(hipCm);
  if (!Number.isFinite(h) || !Number.isFinite(n) || !Number.isFinite(w) || h <= 0) return null;
  if (gender === 'female') {
    if (!Number.isFinite(hip) || w + hip - n <= 0) return null;
    const denom = 1.29579 - 0.35004 * Math.log10(w + hip - n) + 0.22100 * Math.log10(h);
    const bf = denom > 0 ? 495 / denom - 450 : NaN;
    return Number.isFinite(bf) ? Math.round(clamp(bf, 8, 60) * 10) / 10 : null;
  }
  if (w - n <= 0) return null;
  const denom = 1.0324 - 0.19077 * Math.log10(w - n) + 0.15456 * Math.log10(h);
  const bf = denom > 0 ? 495 / denom - 450 : NaN;
  return Number.isFinite(bf) ? Math.round(clamp(bf, 4, 55) * 10) / 10 : null;
}

// ------------------------------------------------------------------ procedural textures
function makeStriationTextures(THREE) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#B86255';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 3) {
    const tone = Math.sin(x * 0.42) * 0.5 + 0.5;
    const alpha = 0.08 + tone * 0.16;
    ctx.fillStyle = x % 6 === 0 ? `rgba(255, 224, 210, ${alpha})` : `rgba(88, 28, 26, ${alpha})`;
    ctx.fillRect(x, 0, 2, 256);
  }
  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = `rgba(245, 218, 206, ${Math.random() * 0.09})`;
    ctx.fillRect(Math.random() * 256, 0, 1 + Math.random() * 1.4, 256);
  }
  const colorTex = new THREE.CanvasTexture(c);
  colorTex.wrapS = colorTex.wrapT = THREE.RepeatWrapping;
  colorTex.repeat.set(2, 2);
  if (THREE.SRGBColorSpace) colorTex.colorSpace = THREE.SRGBColorSpace;

  const b = document.createElement('canvas');
  b.width = 256; b.height = 256;
  const bctx = b.getContext('2d');
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 3) {
    const v = Math.round(105 + Math.sin(x * 0.55) * 42 + (Math.random() - 0.5) * 18);
    bctx.fillStyle = `rgb(${v},${v},${v})`;
    bctx.fillRect(x, 0, 2, 256);
  }
  const bumpTex = new THREE.CanvasTexture(b);
  bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.repeat.set(2, 2);
  return { colorTex, bumpTex };
}

function makeSurfaceGridTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#EAE4DD';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(116, 134, 150, 0.22)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 256; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 5);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePedestalTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  const cx = 256; const cy = 256;
  const g = ctx.createRadialGradient(cx, cy, 18, cx, cy, 250);
  g.addColorStop(0, '#FDF9F4');
  g.addColorStop(0.65, '#ECE3D9');
  g.addColorStop(0.95, '#DDD1C5');
  g.addColorStop(1, '#CFC1B5');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, 254, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = 'rgba(116, 94, 120, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, 224, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 165, 0, Math.PI * 2); ctx.stroke();

  // 360 degree tick marks
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg - 90) * DEG;
    const major = deg % 45 === 0;
    const r0 = major ? 202 : 213;
    const r1 = 224;
    ctx.strokeStyle = major ? 'rgba(94, 74, 101, 0.55)' : 'rgba(94, 74, 101, 0.24)';
    ctx.lineWidth = major ? 2.6 : 1.3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();
    if (deg % 90 === 0) {
      ctx.save();
      ctx.translate(cx + Math.cos(rad) * 184, cy + Math.sin(rad) * 184);
      ctx.fillStyle = 'rgba(75, 61, 84, 0.72)';
      ctx.font = '700 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(deg === 0 ? 'F' : deg === 90 ? 'R' : deg === 180 ? 'B' : 'L', 0, 0);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ------------------------------------------------------------------ procedural sculpted avatar builder
function makeProfileGeo(THREE, pts, segs = 32, scaleX = 1, scaleZ = 1) {
  const vecs = pts.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y));
  const geo = new THREE.LatheGeometry(vecs, segs);
  if (scaleX !== 1 || scaleZ !== 1) geo.scale(scaleX, 1, scaleZ);
  geo.computeVertexNormals();
  return geo;
}

function makeLoftTube(THREE, a, b, rA, rB, segs = 20, sx = 1, sz = 1) {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A);
  const len = Math.max(0.01, dir.length());
  const mid = A.clone().add(B).multiplyScalar(0.5);
  const pts = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bell = Math.sin(t * Math.PI) * 0.14;
    const r = lerp(rA, rB, t) * (1 + bell);
    pts.push(new THREE.Vector2(Math.max(0.003, r), (t - 0.5) * len));
  }
  const geo = new THREE.LatheGeometry(pts, segs);
  if (sx !== 1 || sz !== 1) geo.scale(sx, 1, sz);
  geo.computeVertexNormals();
  return { geo, mid, dir };
}

function createAvatar(THREE, shared, initialSex = 'male') {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const byId = new Map();
  const muscleMats = new Map();
  const muscleMeshes = [];
  const morphableFatMeshes = [];
  const morphableMuscleParts = [];
  const fatShellParts = [];
  const surfaceParts = [];
  const clothingParts = [];
  const tendonParts = [];
  const bustParts = [];
  const chestCoreParts = [];

  const up = new THREE.Vector3(0, 1, 0);
  const sphereGeo = new THREE.SphereGeometry(1, 28, 20);
  const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 20);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xD2A181, roughness: 0.58, metalness: 0.04, clearcoat: 0.14, clearcoatRoughness: 0.5,
    map: shared.surfaceGridTex, transparent: true, opacity: 1,
  });
  const mannequinBaseMat = new THREE.MeshPhysicalMaterial({
    color: 0xD2A181, roughness: 0.64, metalness: 0.03, transparent: true, opacity: 1,
  });
  const clothMat = new THREE.MeshStandardMaterial({
    color: 0x45505E, roughness: 0.78, metalness: 0.06, transparent: true, opacity: 1,
  });
  // Outfit kit: tee / top uses its own material so shorts keep the base colour,
  // and trimMat provides a subtle accent on sleeves + hem.
  const topMat = new THREE.MeshStandardMaterial({
    color: 0x45505E, roughness: 0.74, metalness: 0.06, transparent: true, opacity: 1,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xC7B8FF, roughness: 0.6, metalness: 0.1, transparent: true, opacity: 1,
  });
  const topParts = [];
  const fatShellMat = new THREE.MeshPhysicalMaterial({
    color: 0xE8B982, roughness: 0.45, metalness: 0.02, transparent: true, opacity: 0.0,
    depthWrite: false, clearcoat: 0.2,
  });
  const tendonMat = new THREE.MeshStandardMaterial({
    color: 0xEFE7DB, roughness: 0.55, metalness: 0.04, transparent: true, opacity: 1,
  });
  const boneMat = new THREE.MeshStandardMaterial({
    color: 0xF0E6D2, roughness: 0.62, metalness: 0.06, emissive: 0x564631, emissiveIntensity: 0.08,
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x3E3430, roughness: 0.32, metalness: 0.08 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xF3EFE8, roughness: 0.38 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x221B17, roughness: 0.6, metalness: 0.05, transparent: true, opacity: 1 });
  const browMat = new THREE.MeshStandardMaterial({ color: 0x2B211B, roughness: 0.72 });
  const lipMat = new THREE.MeshStandardMaterial({ color: 0xB07467, roughness: 0.55 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xF1EFE9, roughness: 0.52, metalness: 0.02 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xD6D1C8, roughness: 0.82 });
  const cargoLegRefs = [];
  const skinFootParts = [];
  let hairRoot = null;
  let maleHairGroup = null;
  let femaleHairGroup = null;

  const matOf = (id) => {
    if (!muscleMats.has(id)) {
      muscleMats.set(id, new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#BE695B'),
        map: shared.muscleColorTex,
        bumpMap: shared.muscleBumpTex,
        bumpScale: 0.014,
        roughness: 0.46,
        metalness: 0.06,
        clearcoat: 0.18,
        clearcoatRoughness: 0.48,
        transparent: true,
        opacity: 1,
      }));
    }
    return muscleMats.get(id);
  };

  const trackPart = (mesh, group, baseScale, role = 'muscle') => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (role === 'muscle') morphableMuscleParts.push({ mesh, basePos: mesh.position.clone(), baseScale: baseScale.clone(), group });
    else if (role === 'fat') morphableFatMeshes.push({ mesh, basePos: mesh.position.clone(), baseScale: baseScale.clone(), group });
  };

  const addMuscle = (id, mesh, group = 'core', opt = {}) => {
    mesh.userData.muscleId = id;
    mesh.material = matOf(id);
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push(mesh);
    muscleMeshes.push(mesh);
    trackPart(mesh, group, mesh.scale.clone(), 'muscle');
    body.add(mesh);
    if (opt.storeIn) opt.storeIn.push(mesh);
    return mesh;
  };

  const mEll = (id, x, y, z, sx, sy, sz, rot = {}, group = 'core', opt = {}) => {
    const m = new THREE.Mesh(sphereGeo, matOf(id));
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    if (rot.x) m.rotation.x = rot.x;
    if (rot.y) m.rotation.y = rot.y;
    if (rot.z) m.rotation.z = rot.z;
    return addMuscle(id, m, group, opt);
  };

  const mTube = (id, a, b, rA, rB, sx = 1, sz = 1, group = 'limb', opt = {}) => {
    const { geo, mid, dir } = makeLoftTube(THREE, a, b, rA, rB, 22, sx, sz);
    const m = new THREE.Mesh(geo, matOf(id));
    m.position.copy(mid);
    m.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    return addMuscle(id, m, group, opt);
  };

  const tTube = (a, b, rA, rB, sx = 1, sz = 1) => {
    const { geo, mid, dir } = makeLoftTube(THREE, a, b, rA, rB, 14, sx, sz);
    const m = new THREE.Mesh(geo, tendonMat);
    m.position.copy(mid);
    m.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    tendonParts.push(m);
    body.add(m);
    return m;
  };

  const both = (fn) => { fn(1); fn(-1); };

  // ---------------------------------------------------------------- Head & Neck (sculpted)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.79, 0);
  const skullGeo = makeProfileGeo(THREE, [
    [0.012, -0.105], [0.056, -0.095], [0.078, -0.055], [0.088, -0.005],
    [0.092, 0.048], [0.084, 0.098], [0.056, 0.128], [0.006, 0.138],
  ], 32, 0.94, 1.07);
  const headMesh = new THREE.Mesh(skullGeo, mannequinBaseMat);
  headMesh.castShadow = true;
  headGroup.add(headMesh);
  surfaceParts.push(headMesh);

  // Nose bridge, ears, eyes, brows and lips tuned to the reference model sheet.
  const nose = new THREE.Mesh(sphereGeo, mannequinBaseMat);
  nose.position.set(0, -0.016, 0.09); nose.scale.set(0.013, 0.025, 0.018); nose.rotation.x = 0.2;
  headGroup.add(nose);
  both((s) => {
    const ear = new THREE.Mesh(sphereGeo, mannequinBaseMat);
    ear.position.set(s * 0.084, 0.004, -0.008); ear.scale.set(0.011, 0.024, 0.016);
    headGroup.add(ear);
    const sclera = new THREE.Mesh(sphereGeo, eyeWhiteMat);
    sclera.position.set(s * 0.031, 0.021, 0.081); sclera.scale.set(0.0165, 0.0085, 0.008);
    headGroup.add(sclera);
    const iris = new THREE.Mesh(sphereGeo, eyeMat);
    iris.position.set(s * 0.031, 0.021, 0.0865); iris.scale.set(0.0065, 0.0065, 0.0045);
    headGroup.add(iris);
    const brow = new THREE.Mesh(sphereGeo, browMat);
    brow.position.set(s * 0.033, 0.041, 0.085); brow.scale.set(0.019, 0.0038, 0.0045);
    brow.rotation.z = s * 0.1;
    headGroup.add(brow);
    // Facial muscle plates visible in muscle layer
    const cheek = new THREE.Mesh(sphereGeo, matOf('neck'));
    cheek.position.set(s * 0.045, -0.028, 0.068); cheek.scale.set(0.028, 0.022, 0.02);
    cheek.userData.muscleId = 'neck';
    headGroup.add(cheek);
  });
  const lips = new THREE.Mesh(sphereGeo, lipMat);
  lips.position.set(0, -0.052, 0.085); lips.scale.set(0.021, 0.0065, 0.010);
  headGroup.add(lips);

  // Hair: thick dark curls for the male model, dark high ponytail for the female model.
  hairRoot = new THREE.Group();
  const addCurl = (parent, x, y, z, sx, sy, sz, rot = {}) => {
    const c = new THREE.Mesh(sphereGeo, hairMat);
    c.position.set(x, y, z); c.scale.set(sx, sy, sz);
    if (rot.x) c.rotation.x = rot.x;
    if (rot.y) c.rotation.y = rot.y;
    if (rot.z) c.rotation.z = rot.z;
    c.castShadow = true;
    parent.add(c);
    return c;
  };
  maleHairGroup = new THREE.Group();
  addCurl(maleHairGroup, 0, 0.064, -0.012, 0.098, 0.082, 0.102);          // crown volume
  addCurl(maleHairGroup, 0, 0.086, -0.036, 0.086, 0.058, 0.078);          // back fullness
  addCurl(maleHairGroup, 0, 0.068, 0.048, 0.084, 0.048, 0.06);            // front quiff
  // Curl clusters around the hairline and sides
  const maleCurls = [
    [-0.062, 0.086, 0.052, 0.032, 0.03, 0.032], [0.062, 0.086, 0.052, 0.032, 0.03, 0.032],
    [-0.03, 0.102, 0.04, 0.034, 0.032, 0.032], [0.032, 0.104, 0.04, 0.034, 0.032, 0.032],
    [0, 0.084, 0.074, 0.036, 0.028, 0.028],
    [-0.088, 0.038, 0.006, 0.026, 0.05, 0.046], [0.088, 0.038, 0.006, 0.026, 0.05, 0.046],
    [-0.082, 0.01, -0.036, 0.028, 0.044, 0.04], [0.082, 0.01, -0.036, 0.028, 0.044, 0.04],
    [-0.05, 0.09, -0.06, 0.036, 0.04, 0.036], [0.05, 0.09, -0.06, 0.036, 0.04, 0.036],
    [0, 0.062, -0.094, 0.06, 0.05, 0.036],
    [-0.078, 0.094, -0.006, 0.03, 0.034, 0.036], [0.078, 0.094, -0.006, 0.03, 0.034, 0.036],
  ];
  maleCurls.forEach(([x, y, z, sx, sy, sz]) => addCurl(maleHairGroup, x, y, z, sx, sy, sz));
  hairRoot.add(maleHairGroup);

  femaleHairGroup = new THREE.Group();
  addCurl(femaleHairGroup, 0, 0.062, -0.014, 0.098, 0.082, 0.102);
  addCurl(femaleHairGroup, 0, 0.082, -0.04, 0.084, 0.058, 0.076);
  addCurl(femaleHairGroup, 0, 0.07, 0.046, 0.082, 0.04, 0.05);
  // Side-swept strands framing the face
  addCurl(femaleHairGroup, -0.078, 0.03, 0.02, 0.022, 0.06, 0.038);
  addCurl(femaleHairGroup, 0.078, 0.03, 0.02, 0.022, 0.06, 0.038);
  // High ponytail: tie + flowing tail down the back
  const tie = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.009, 8, 16), hairMat);
  tie.position.set(0, 0.094, -0.086); tie.rotation.x = Math.PI / 2.4;
  femaleHairGroup.add(tie);
  addCurl(femaleHairGroup, 0, 0.086, -0.118, 0.03, 0.03, 0.032);
  addCurl(femaleHairGroup, 0, 0.046, -0.134, 0.034, 0.062, 0.034, { x: 0.22 });
  addCurl(femaleHairGroup, 0, -0.025, -0.142, 0.03, 0.07, 0.03, { x: 0.1 });
  addCurl(femaleHairGroup, 0, -0.096, -0.136, 0.022, 0.06, 0.024, { x: -0.16 });
  hairRoot.add(femaleHairGroup);
  hairRoot.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  headGroup.add(hairRoot);
  clothingParts.push(hairRoot);
  body.add(headGroup);

  // ---------------------------------------------------------------- Underlay Torso (sculpted mannequin core)
  const ribCore = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.09, 1.14], [0.132, 1.24], [0.165, 1.38], [0.172, 1.49], [0.145, 1.56], [0.068, 1.61],
  ], 32, 1.22, 0.78), mannequinBaseMat);
  ribCore.castShadow = true; ribCore.receiveShadow = true;
  body.add(ribCore); chestCoreParts.push(ribCore);

  const pelvisCore = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.075, 0.88], [0.142, 0.94], [0.166, 1.03], [0.15, 1.11], [0.125, 1.17],
  ], 32, 1.16, 0.80), mannequinBaseMat);
  pelvisCore.castShadow = true; pelvisCore.receiveShadow = true;
  body.add(pelvisCore);

  // ---------------------------------------------------------------- Sculpted Neck & Traps
  mTube('neck', [0, 1.585, -0.005], [0, 1.72, 0], 0.060, 0.054, 0.96, 0.92, 'neck');
  both((s) => {
    mTube('neck', [s * 0.02, 1.59, 0.042], [s * 0.046, 1.72, 0.002], 0.02, 0.017, 0.9, 0.9, 'neck');
    mTube('trapezius', [s * 0.035, 1.665, -0.04], [s * 0.19, 1.555, -0.035], 0.044, 0.034, 1.1, 0.78, 'trap');
    mEll('trapezius', s * 0.078, 1.49, -0.095, 0.088, 0.11, 0.038, { z: s * 0.32 }, 'trap');
    mEll('trapezius', s * 0.038, 1.32, -0.095, 0.05, 0.13, 0.028, { z: s * 0.16 }, 'trap');
  });

  // ---------------------------------------------------------------- Chest (Pecs + Serratus)
  both((s) => {
    mEll('pec_major', s * 0.098, 1.425, 0.092, 0.112, 0.088, 0.066, { x: -0.14, y: s * -0.18, z: s * 0.08 }, 'chest');
    mEll('pec_major', s * 0.082, 1.485, 0.082, 0.094, 0.052, 0.048, { x: -0.32, y: s * -0.14, z: s * 0.14 }, 'chest');
    mTube('pec_minor', [s * 0.06, 1.46, 0.095], [s * 0.175, 1.495, 0.055], 0.024, 0.020, 1, 0.75, 'chest');
    for (let i = 0; i < 4; i++) {
      mTube('serratus_anterior',
        [s * (0.162 - i * 0.008), 1.335 - i * 0.042, 0.068 - i * 0.008],
        [s * (0.205 - i * 0.006), 1.318 - i * 0.044, 0.015],
        0.016, 0.014, 1, 0.65, 'core');
    }
    // Female bust subtle sculptural form (shown only when female sex active on surface/comp/muscles)
    const bust = new THREE.Mesh(sphereGeo, mannequinBaseMat);
    bust.position.set(s * 0.088, 1.395, 0.12);
    bust.scale.set(0.088, 0.078, 0.072);
    bust.castShadow = true;
    bust.visible = false;
    bustParts.push(bust);
    body.add(bust);
  });

  // ---------------------------------------------------------------- Shoulders (3 heads)
  both((s) => {
    mEll('ant_deltoid', s * 0.242, 1.505, 0.042, 0.068, 0.078, 0.062, { z: s * -0.15 }, 'shoulder');
    mEll('lat_deltoid', s * 0.268, 1.495, -0.004, 0.058, 0.084, 0.068, { z: s * -0.18 }, 'shoulder');
    mEll('post_deltoid', s * 0.244, 1.505, -0.046, 0.066, 0.074, 0.058, { z: s * -0.12 }, 'shoulder');
  });

  // ---------------------------------------------------------------- Arms & Hands (relaxed athletic pose)
  both((s) => {
    mTube('biceps', [s * 0.258, 1.43, 0.022], [s * 0.296, 1.215, 0.032], 0.052, 0.040, 0.94, 1.0, 'arm');
    mTube('triceps', [s * 0.264, 1.43, -0.024], [s * 0.30, 1.215, -0.022], 0.050, 0.038, 0.92, 1.04, 'arm');
    mEll('triceps', s * 0.278, 1.36, -0.036, 0.038, 0.068, 0.040, {}, 'arm');
    // Elbow joint
    const elbow = new THREE.Mesh(sphereGeo, mannequinBaseMat);
    elbow.position.set(s * 0.299, 1.205, 0.005); elbow.scale.set(0.038, 0.036, 0.038);
    body.add(elbow);
    // Forearm
    mTube('forearms', [s * 0.30, 1.195, 0.015], [s * 0.335, 0.945, 0.042], 0.046, 0.027, 0.96, 0.94, 'forearm');
    // Wrist tendon cuff
    tTube([s * 0.332, 0.985, 0.038], [s * 0.338, 0.92, 0.046], 0.028, 0.026, 1, 0.78);
    // Hand + thumb + fingers
    const hand = new THREE.Group();
    hand.position.set(s * 0.342, 0.895, 0.048);
    hand.rotation.z = s * 0.14;
    const palm = new THREE.Mesh(boxGeo, mannequinBaseMat);
    palm.scale.set(0.044, 0.062, 0.022); palm.castShadow = true;
    hand.add(palm);
    const thumb = new THREE.Mesh(sphereGeo, mannequinBaseMat);
    thumb.position.set(s * -0.026, 0.005, 0.016); thumb.scale.set(0.010, 0.028, 0.010); thumb.rotation.z = s * 0.55;
    hand.add(thumb);
    for (let f = 0; f < 4; f++) {
      const fx = s * (-0.016 + f * 0.011);
      const flen = f === 1 ? 0.036 : f === 2 ? 0.033 : f === 0 ? 0.031 : 0.025;
      const fin = new THREE.Mesh(sphereGeo, mannequinBaseMat);
      fin.position.set(fx, -0.038 - flen * 0.45, 0.003);
      fin.scale.set(0.007, flen, 0.007);
      hand.add(fin);
    }
    body.add(hand);
  });

  // ---------------------------------------------------------------- Back (Lats + Rhomboids)
  both((s) => {
    mEll('lats', s * 0.146, 1.305, -0.068, 0.092, 0.175, 0.056, { z: s * -0.28 }, 'back');
    mEll('rhomboids', s * 0.064, 1.44, -0.104, 0.055, 0.088, 0.028, { z: s * 0.25 }, 'back');
    // Erector spinae / lumbar contour
    mTube('obliques', [s * 0.044, 1.07, -0.09], [s * 0.044, 1.36, -0.09], 0.032, 0.028, 0.9, 0.85, 'back');
  });

  // ---------------------------------------------------------------- Core (Abs + Obliques + Deep Core)
  const absY = [[1.285, 0.118, 0.042], [1.212, 0.119, 0.039], [1.142, 0.118, 0.037], [1.066, 0.112, 0.044]];
  both((s) => {
    absY.forEach(([y, z, sy], idx) => {
      mEll('rectus_abdominis', s * (0.040 - idx * 0.002), y, z, 0.040, sy, 0.028, { x: idx === 3 ? 0.14 : 0 }, 'abs');
    });
    mTube('obliques', [s * 0.125, 1.29, 0.058], [s * 0.142, 1.05, 0.052], 0.048, 0.044, 0.88, 0.92, 'waist');
  });
  mEll('transverse_abdominis', 0, 1.155, 0.086, 0.122, 0.118, 0.042, {}, 'waist');

  // Linea alba & aponeurosis tendons
  tTube([0, 1.01, 0.122], [0, 1.50, 0.116], 0.008, 0.009, 1.1, 0.55);
  tTube([0, 0.99, -0.105], [0, 1.54, -0.102], 0.011, 0.012, 1.2, 0.6); // thoracolumbar fascia
  both((s) => {
    tTube([s * 0.03, 1.565, 0.072], [s * 0.22, 1.54, 0.038], 0.012, 0.010); // clavicle line
    tTube([s * 0.205, 0.86, 0.002], [s * 0.175, 0.52, 0.018], 0.016, 0.012, 0.6, 1.1); // IT band
  });

  // ---------------------------------------------------------------- Glutes
  both((s) => {
    mEll('glute_max', s * 0.094, 0.955, -0.094, 0.102, 0.108, 0.092, { x: 0.08 }, 'glutes');
    mEll('glute_med', s * 0.144, 1.028, -0.046, 0.058, 0.072, 0.058, {}, 'glutes');
    mEll('glute_min', s * 0.098, 1.01, -0.072, 0.048, 0.052, 0.042, {}, 'glutes');
  });

  // ---------------------------------------------------------------- Legs, Knees, Calves & Feet
  both((s) => {
    // Quads (3 bellies for anatomical richness)
    mTube('quads', [s * 0.104, 0.90, 0.026], [s * 0.118, 0.545, 0.032], 0.078, 0.050, 0.92, 1.02, 'thigh');
    mEll('quads', s * 0.144, 0.725, 0.012, 0.046, 0.145, 0.058, { z: s * 0.06 }, 'thigh');
    mEll('quads', s * 0.082, 0.615, 0.048, 0.036, 0.075, 0.040, {}, 'thigh'); // vastus medialis teardrop
    // Hamstrings
    mTube('hamstrings', [s * 0.098, 0.895, -0.034], [s * 0.116, 0.55, -0.032], 0.072, 0.046, 0.92, 1.02, 'thigh');
    // Adductors
    mTube('adductors', [s * 0.044, 0.875, 0.008], [s * 0.076, 0.60, 0.014], 0.046, 0.028, 0.95, 0.95, 'thigh');
    // Knee + patellar tendon
    const knee = new THREE.Mesh(sphereGeo, tendonMat);
    knee.position.set(s * 0.118, 0.512, 0.028); knee.scale.set(0.044, 0.046, 0.040);
    tendonParts.push(knee); body.add(knee);
    tTube([s * 0.118, 0.505, 0.054], [s * 0.120, 0.435, 0.050], 0.014, 0.012);
    // Calves (dual gastrocnemius + soleus + Achilles tendon + tibialis)
    mEll('gastrocnemius', s * 0.106, 0.398, -0.036, 0.034, 0.086, 0.044, {}, 'calf');
    mEll('gastrocnemius', s * 0.136, 0.392, -0.032, 0.034, 0.082, 0.042, {}, 'calf');
    mTube('soleus', [s * 0.120, 0.34, -0.024], [s * 0.122, 0.165, -0.016], 0.046, 0.024, 0.94, 0.98, 'calf');
    mTube('tibialis', [s * 0.112, 0.44, 0.036], [s * 0.116, 0.17, 0.028], 0.030, 0.018, 0.85, 0.92, 'calf');
    tTube([s * 0.122, 0.25, -0.034], [s * 0.122, 0.075, -0.030], 0.015, 0.012); // Achilles tendon
    // Ankle & sculpted foot
    const ankle = new THREE.Mesh(sphereGeo, mannequinBaseMat);
    ankle.position.set(s * 0.122, 0.112, 0.002); ankle.scale.set(0.035, 0.036, 0.038);
    body.add(ankle);
    const foot = new THREE.Mesh(makeProfileGeo(THREE, [
      [0.01, -0.10], [0.044, -0.085], [0.052, -0.02], [0.048, 0.06], [0.032, 0.115], [0.008, 0.125],
    ], 18, 1.0, 0.56), mannequinBaseMat);
    foot.rotation.x = Math.PI / 2;
    foot.position.set(s * 0.124, 0.036, 0.048);
    foot.castShadow = true;
    body.add(foot);
  });

  // ---------------------------------------------------------------- Surface / Mannequin Outer Shell + Athletic Wear
  const surfTorso = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.095, 0.90], [0.165, 0.98], [0.168, 1.07], [0.145, 1.18],
    [0.156, 1.29], [0.178, 1.41], [0.184, 1.50], [0.155, 1.56], [0.072, 1.61],
  ], 36, 1.22, 0.80), skinMat);
  surfTorso.castShadow = true; surfTorso.receiveShadow = true;
  surfaceParts.push(surfTorso);
  body.add(surfTorso);

  // Athletic shorts (both genders)
  const shorts = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.152, 0.80], [0.166, 0.90], [0.172, 0.98], [0.164, 1.06], [0.150, 1.10],
  ], 32, 1.20, 0.84), clothMat);
  clothingParts.push(shorts); body.add(shorts);
  both((s) => {
    const legShort = new THREE.Mesh(makeProfileGeo(THREE, [
      [0.074, 0.72], [0.088, 0.84], [0.094, 0.92],
    ], 22, 1.0, 1.04), clothMat);
    legShort.position.set(s * 0.10, 0, 0.0);
    clothingParts.push(legShort); body.add(legShort);
  });
  // Female sports bra top
  const braBand = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.164, 1.30], [0.182, 1.38], [0.178, 1.46], [0.160, 1.50],
  ], 32, 1.20, 0.86), clothMat);
  braBand.visible = false;
  clothingParts.push(braBand); bustParts.push(braBand); body.add(braBand);

  // Interchangeable training tee (appearance only — never changes the body model)
  const teeShell = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.150, 1.09], [0.168, 1.18], [0.176, 1.30], [0.190, 1.42], [0.192, 1.49], [0.160, 1.55], [0.086, 1.585],
  ], 36, 1.26, 0.86), topMat);
  teeShell.castShadow = true; teeShell.receiveShadow = true;
  topParts.push(teeShell); body.add(teeShell);
  const teeHem = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.147, 1.075], [0.153, 1.115],
  ], 36, 1.275, 0.875), trimMat);
  topParts.push(teeHem); body.add(teeHem);
  both((s) => {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.070, 0.062, 0.20, 18, 1, true), topMat);
    sleeve.position.set(s * 0.262, 1.425, 0.026);
    sleeve.rotation.z = s * -0.14;
    sleeve.rotation.x = 0.05;
    sleeve.castShadow = true;
    topParts.push(sleeve); body.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.008, 8, 20), trimMat);
    cuff.position.set(s * 0.272, 1.335, 0.030);
    cuff.rotation.x = Math.PI / 2;
    cuff.rotation.z = s * -0.14;
    topParts.push(cuff); body.add(cuff);
  });

  // ---------------------------------------------------------------- Subcutaneous Adipose Fat Shell (composition layer)
  const fatTorso = new THREE.Mesh(makeProfileGeo(THREE, [
    [0.095, 0.91], [0.178, 1.00], [0.180, 1.10], [0.165, 1.19],
    [0.172, 1.30], [0.188, 1.42], [0.186, 1.50], [0.156, 1.57], [0.076, 1.62],
  ], 32, 1.24, 0.88), fatShellMat);
  fatShellParts.push(fatTorso); body.add(fatTorso);
  both((s) => {
    const fThigh = new THREE.Mesh(makeProfileGeo(THREE, [
      [0.058, 0.54], [0.082, 0.70], [0.096, 0.88], [0.088, 0.94],
    ], 20, 1.0, 1.06), fatShellMat);
    fThigh.position.set(s * 0.108, 0, 0.0);
    fatShellParts.push(fThigh); body.add(fThigh);
    const fArm = new THREE.Mesh(sphereGeo, fatShellMat);
    fArm.position.set(s * 0.278, 1.33, 0.0); fArm.scale.set(0.064, 0.14, 0.066); fArm.rotation.z = s * 0.16;
    fatShellParts.push(fArm); body.add(fArm);
  });

  // ---------------------------------------------------------------- Articulated 3D Skeleton (skeleton & deep core layers)
  const skel = new THREE.Group();
  skel.visible = false;
  const skAdd = (m) => { m.castShadow = true; skel.add(m); return m; };
  const skTube = (a, b, r) => {
    const { geo, mid, dir } = makeLoftTube(THREE, a, b, r, r * 0.92, 12);
    const m = new THREE.Mesh(geo, boneMat); m.position.copy(mid); m.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    return skAdd(m);
  };
  const skSkull = new THREE.Mesh(sphereGeo, boneMat); skSkull.position.set(0, 1.815, -0.008); skSkull.scale.set(0.090, 0.108, 0.102); skAdd(skSkull);
  const skJaw = new THREE.Mesh(boxGeo, boneMat); skJaw.position.set(0, 1.72, 0.036); skJaw.scale.set(0.095, 0.06, 0.078); skAdd(skJaw);
  for (let i = 0; i < 18; i++) {
    const t = i / 17; const y = 0.96 + t * 0.72;
    const z = -0.055 + Math.sin(t * Math.PI) * 0.02;
    const v = new THREE.Mesh(boxGeo, boneMat);
    v.position.set(0, y, z); v.scale.set(0.044 - t * 0.008, 0.026, 0.038 - t * 0.005); skAdd(v);
  }
  for (let i = 0; i < 9; i++) {
    const r = 0.155 - Math.abs(i - 3) * 0.008;
    const y = 1.54 - i * 0.042;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0085, 8, 28, Math.PI * 1.62), boneMat);
    rib.rotation.x = Math.PI / 2 + 0.12; rib.rotation.z = -Math.PI * 0.31;
    const rg = new THREE.Group(); rg.add(rib); rg.position.set(0, y, 0.004); rg.scale.set(1.16, 1, 0.78);
    skAdd(rg);
  }
  const sternum = new THREE.Mesh(boxGeo, boneMat); sternum.position.set(0, 1.40, 0.118); sternum.scale.set(0.028, 0.19, 0.015); skAdd(sternum);
  const pelvisBone = new THREE.Mesh(sphereGeo, boneMat); pelvisBone.position.set(0, 0.975, -0.005); pelvisBone.scale.set(0.158, 0.088, 0.095); skAdd(pelvisBone);
  both((s) => {
    skTube([s * 0.02, 1.565, 0.072], [s * 0.225, 1.535, 0.03], 0.011); // clavicle
    skTube([s * 0.238, 1.515, 0.01], [s * 0.298, 1.21, 0.006], 0.019); // humerus
    skTube([s * 0.295, 1.195, 0.016], [s * 0.332, 0.935, 0.042], 0.012); // radius
    skTube([s * 0.304, 1.195, -0.004], [s * 0.34, 0.935, 0.024], 0.010); // ulna
    skTube([s * 0.105, 0.955, 0], [s * 0.118, 0.525, 0.022], 0.023); // femur
    const pat = new THREE.Mesh(sphereGeo, boneMat); pat.position.set(s * 0.118, 0.515, 0.042); pat.scale.set(0.028, 0.030, 0.020); skAdd(pat);
    skTube([s * 0.118, 0.505, 0.016], [s * 0.122, 0.118, 0.005], 0.019); // tibia
    skTube([s * 0.138, 0.47, -0.008], [s * 0.136, 0.125, -0.008], 0.009); // fibula
    const skFoot = new THREE.Mesh(boxGeo, boneMat); skFoot.position.set(s * 0.124, 0.03, 0.048); skFoot.scale.set(0.068, 0.024, 0.155); skAdd(skFoot);
  });
  body.add(skel);

  // ---------------------------------------------------------------- Virtual Tape Measurement Guides
  const guides = new THREE.Group();
  guides.visible = false;
  const guideMat = new THREE.MeshBasicMaterial({ color: 0x745E78, transparent: true, opacity: 0.85 });
  const guideRing = (y, rx, rz, x = 0, z = 0) => {
    const t = new THREE.Mesh(new THREE.TorusGeometry(1, 0.008, 8, 48), guideMat);
    t.rotation.x = Math.PI / 2;
    t.position.set(x, y, z);
    t.scale.set(rx, rz, 1);
    guides.add(t);
    return t;
  };
  const gRings = {
    shoulders: guideRing(1.50, 0.30, 0.14, 0, 0.00),
    chest: guideRing(1.41, 0.225, 0.155, 0, 0.015),
    waist: guideRing(1.16, 0.175, 0.130, 0, 0.012),
    hips: guideRing(0.97, 0.205, 0.155, 0, -0.005),
    thigh: guideRing(0.75, 0.095, 0.095, 0.11, 0.005),
    bicep: guideRing(1.33, 0.062, 0.062, 0.275, 0.005),
    calf: guideRing(0.39, 0.062, 0.062, 0.12, -0.015),
  };
  // Height vertical bar beside figure
  const hBar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.92, 8), guideMat);
  hBar.position.set(-0.46, 0.96, 0);
  guides.add(hBar);
  const hCapTop = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.006, 0.006), guideMat);
  hCapTop.position.set(-0.44, 1.92, 0);
  guides.add(hCapTop);
  const hCapBot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.006, 0.006), guideMat);
  hCapBot.position.set(-0.44, 0.005, 0);
  guides.add(hCapBot);
  body.add(guides);

  // ---------------------------------------------------------------- Live Parametric Morphing
  const tmpColor = new THREE.Color();
  const dimColor = new THREE.Color('#D5C4B9');
  const black = new THREE.Color('#000000');
  const selEm = new THREE.Color('#FFE0AA');
  const hovEm = new THREE.Color('#FFF0D8');
  const pulseEm = new THREE.Color('#9ED48A');
  const tendonTint = new THREE.Color('#9A8B84');

  const pulseState = new Map(); // id -> remaining sec

  let currentSex = initialSex;
  let baseRibScaleZ = 1;
  let lastMorphArgs = null;
  let lastLayerCfg = null;
  function updateMorph({ sex = 'male', heightCm = 178, weightKg = 75, bodyFatPct = 18, muscleMassPct = null, age = 28, build = 'athletic' }) {
    lastMorphArgs = { sex, heightCm, weightKg, bodyFatPct, muscleMassPct, age, build };
    const rawSex = String(sex || 'male').toLowerCase();
    const isNeutral = ['non_binary', 'nonbinary', 'prefer_not_to_say', 'neutral', 'other', 'any'].includes(rawSex);
    currentSex = rawSex === 'female' ? 'female' : (isNeutral ? 'neutral' : 'male');
    const isF = currentSex === 'female';
    const isN = currentSex === 'neutral';
    const preset = BUILD_PRESETS[build] || BUILD_PRESETS.athletic;
    const refH = isF ? 165 : (isN ? 171 : 178);
    const hScale = clamp((Number(heightCm) || refH) / refH, 0.80, 1.24);
    const refW = isF ? 60 : (isN ? 68 : 75);
    const w = Number(weightKg) || refW;
    const refBf = isF ? 24 : (isN ? 20 : 16);
    const bf = clamp((Number(bodyFatPct) ?? refBf) + (preset.fatOffset || 0) * 0.25, 6, 48);
    const fatFactor = clamp((bf - refBf) / 18, -0.55, 1.35);

    const refMm = isF ? 33 : (isN ? 38 : 42);
    const mm = Number(muscleMassPct) || refMm;
    const musFactor = clamp((mm / refMm) * preset.muscleMult, 0.72, 1.48);

    const ageFactor = clamp((Number(age || 28) - 25) / 50, -0.15, 0.85);
    const bmiFactor = clamp((w / refW) ** 0.32, 0.82, 1.32);

    // Height & overall silhouette scaling
    const frameBase = isF ? 0.94 : (isN ? 0.97 : 1.0);
    root.scale.set(
      frameBase * hScale * lerp(1, preset.frameMult, 0.45),
      frameBase * hScale,
      frameBase * hScale * lerp(1, preset.frameMult, 0.45),
    );

    // Male / female / neutral (non-binary & prefer-not-to-say) silhouette multipliers
    const shoulderBase = isF ? 0.86 : (isN ? 0.97 : 1.06);
    const waistBase = isF ? 0.82 : (isN ? 0.91 : 0.98);
    const hipBase = isF ? 1.14 : (isN ? 1.05 : 0.95);
    const gluteBase = isF ? 1.18 : (isN ? 1.07 : 0.96);
    const shoulderW = shoulderBase * preset.shoulderMult * lerp(1, musFactor, 0.35);
    const waistW = waistBase * preset.waistMult * (1 + fatFactor * 0.24 + ageFactor * 0.08);
    const hipW = hipBase * (1 + fatFactor * 0.16);
    const gluteDepth = gluteBase * (1 + fatFactor * 0.14) * lerp(1, musFactor, 0.25);

    // Morph each muscle group smoothly without recreating geometries
    for (const p of morphableMuscleParts) {
      const { mesh, basePos, baseScale, group } = p;
      const pulse = pulseState.get(mesh.userData.muscleId) || 0;
      const pump = pulse > 0 ? 1 + Math.sin(Math.min(1, pulse) * Math.PI) * 0.09 : 1;

      if (group === 'shoulder') {
        mesh.position.set(basePos.x * shoulderW, basePos.y, basePos.z);
        mesh.scale.set(baseScale.x * musFactor * pump, baseScale.y * lerp(1, musFactor, 0.45) * pump, baseScale.z * musFactor * pump);
      } else if (group === 'chest') {
        mesh.scale.set(baseScale.x * lerp(1, shoulderW, 0.6) * pump, baseScale.y * lerp(1, musFactor, 0.5) * pump, baseScale.z * (1 + fatFactor * 0.18) * lerp(1, musFactor, 0.5) * pump);
      } else if (group === 'arm' || group === 'forearm') {
        mesh.position.set(basePos.x * lerp(1, shoulderW, 0.72), basePos.y, basePos.z);
        const armBase = isF ? 0.86 : (isN ? 0.95 : 1.04);
        const armScale = armBase * lerp(0.95, musFactor, 0.65) * (1 + Math.max(0, fatFactor) * 0.16) * pump;
        mesh.scale.set(baseScale.x * armScale, baseScale.y, baseScale.z * armScale);
      } else if (group === 'abs') {
        const abDepth = clamp(1 - Math.max(0, fatFactor) * 0.45, 0.4, 1.15) * lerp(1, musFactor, 0.3);
        mesh.position.set(basePos.x * lerp(1, waistW, 0.55), basePos.y, basePos.z * (1 + Math.max(0, fatFactor) * 0.42 + ageFactor * 0.08));
        mesh.scale.set(baseScale.x * lerp(1, waistW, 0.35) * pump, baseScale.y, baseScale.z * abDepth * pump);
      } else if (group === 'waist') {
        mesh.position.set(basePos.x * waistW, basePos.y, basePos.z * (1 + Math.max(0, fatFactor) * 0.3));
        mesh.scale.set(baseScale.x * waistW * pump, baseScale.y, baseScale.z * (1 + fatFactor * 0.30 + ageFactor * 0.10) * pump);
      } else if (group === 'glutes') {
        mesh.position.set(basePos.x * hipW, basePos.y, basePos.z * lerp(1, gluteDepth, 0.4));
        mesh.scale.set(baseScale.x * hipW * pump, baseScale.y * lerp(1, gluteDepth, 0.3), baseScale.z * gluteDepth * pump);
      } else if (group === 'thigh') {
        const thBase = isF ? 1.08 : (isN ? 1.04 : 1.0);
        const thS = thBase * lerp(0.95, musFactor, 0.55) * (1 + fatFactor * 0.18) * pump;
        mesh.position.set(basePos.x * lerp(1, hipW, 0.4), basePos.y, basePos.z);
        mesh.scale.set(baseScale.x * thS, baseScale.y, baseScale.z * thS);
      } else if (group === 'calf') {
        const cS = lerp(0.95, musFactor, 0.45) * (1 + Math.max(0, fatFactor) * 0.1) * pump;
        mesh.scale.set(baseScale.x * cS, baseScale.y, baseScale.z * cS);
      } else if (group === 'back' || group === 'trap') {
        const bkBase = isF ? 0.88 : (isN ? 0.96 : 1.05);
        const bkS = bkBase * lerp(0.92, musFactor, 0.6) * pump;
        mesh.position.set(basePos.x * lerp(1, shoulderW, 0.45), basePos.y, basePos.z);
        mesh.scale.set(baseScale.x * bkS, baseScale.y, baseScale.z * (1 + fatFactor * 0.1));
      } else {
        mesh.scale.set(baseScale.x * lerp(1, bmiFactor, 0.25) * pump, baseScale.y, baseScale.z * lerp(1, bmiFactor, 0.25) * pump);
      }
    }

    // Core & surface shell morph
    baseRibScaleZ = 1 + fatFactor * 0.18;
    ribCore.scale.set(lerp(1, shoulderW, 0.52), 1, baseRibScaleZ);
    pelvisCore.scale.set(hipW, 1, 1 + fatFactor * 0.18);
    surfTorso.scale.set(lerp(waistW, shoulderW, 0.42), 1, 1 + fatFactor * 0.28 + ageFactor * 0.08);
    // Keep the shirt shell slightly outside the morphed torso so skin never pokes through the fabric.
    const teeScaleX = lerp(waistW, shoulderW, 0.42) * 1.03;
    const teeScaleZ = (1 + fatFactor * 0.28 + ageFactor * 0.08) * 1.03;
    teeShell.scale.set(teeScaleX, 1, teeScaleZ);
    teeHem.scale.set(teeScaleX, 1, teeScaleZ);
    shorts.scale.set(hipW * 1.02, 1, 1 + fatFactor * 0.22);
    headGroup.scale.set(isF ? 0.94 : (isN ? 0.97 : 1.0), isF ? 0.95 : (isN ? 0.975 : 1.0), isF ? 0.94 : (isN ? 0.97 : 1.0));

    // Fat shell expansion scales visibly with body fat %
    const fatShellScale = 1 + clamp((bf - 8) / 28, 0.01, 0.34);
    fatTorso.scale.set(lerp(waistW, hipW, 0.5) * fatShellScale, 1, (1 + fatFactor * 0.38) * fatShellScale);
    fatShellParts.forEach((fm, idx) => {
      if (idx === 0) return;
      fm.scale.set(fatShellScale * 1.05, 1, fatShellScale * 1.08);
    });

    // Update tape measurement guide rings to hug live morph
    gRings.shoulders.scale.set(0.285 * shoulderW, 0.135 * (1 + fatFactor * 0.18), 1);
    gRings.chest.scale.set(0.218 * lerp(1, shoulderW, 0.65), 0.145 * (1 + fatFactor * 0.25), 1);
    gRings.waist.scale.set(0.165 * waistW, 0.125 * (1 + fatFactor * 0.34), 1);
    gRings.hips.scale.set(0.195 * hipW, 0.145 * (1 + fatFactor * 0.24), 1);
    gRings.thigh.scale.set(0.09 * (1 + fatFactor * 0.2) * lerp(1, musFactor, 0.4), 0.09 * (1 + fatFactor * 0.2), 1);
    gRings.bicep.position.x = 0.275 * lerp(1, shoulderW, 0.72);
    const armG = 0.056 * lerp(1, musFactor, 0.5);
    gRings.bicep.scale.set(armG, armG, 1);

    // Subtle female vs male features
    bustParts.forEach((bp) => { bp.visible = isF; });
  }

  function applyLayerAndHeat(cfg) {
    lastLayerCfg = cfg;
    const layer = cfg.layer || 'muscles';
    const isSkel = layer === 'skeleton';
    const isCore = layer === 'core';
    const isSurf = layer === 'surface' || layer === 'build' || layer === 'age';
    const isComp = layer === 'composition';
    const isTendon = layer === 'tendons';

    skel.visible = isSkel || isCore;
    guides.visible = Boolean(cfg.showGuides);

    // Surface shell visibility
    surfTorso.visible = isSurf || isCore || isComp;
    skinMat.opacity = isCore ? 0.24 : isComp ? 0.18 : 1.0;
    skinMat.transparent = skinMat.opacity < 1;
    skinMat.depthWrite = skinMat.opacity >= 0.99;

    // Outfit kit colours (appearance only; user-selected, never affects morph)
    const outfitColor = cfg.outfitColor || '#45505E';
    const outfitAccent = cfg.outfitAccent || '#C7B8FF';
    const hasTop = cfg.outfitTop !== false;
    clothMat.color.set(outfitColor);
    topMat.color.set(outfitColor);
    trimMat.color.set(outfitAccent);

    // Clothing only on surface/build/age/composition.
    // The tee replaces the bra band when an outfit includes a top.
    clothingParts.forEach((p) => {
      const isBra = bustParts.includes(p);
      if (isBra) {
        p.visible = (isSurf || isComp) && currentSex === 'female' && !hasTop;
      } else {
        p.visible = (isSurf || isComp);
      }
    });
    topParts.forEach((p) => { p.visible = (isSurf || isComp) && hasTop; });
    bustParts.forEach((p) => {
      if (p.isMesh && !clothingParts.includes(p)) p.visible = currentSex === 'female' && (isSurf || isComp);
    });
    const clothOp = isComp ? 0.55 : 1.0;
    clothMat.opacity = clothOp;
    clothMat.transparent = clothOp < 1;
    topMat.opacity = clothOp;
    topMat.transparent = clothOp < 1;
    trimMat.opacity = clothOp;
    trimMat.transparent = clothOp < 1;

    // Adipose fat shell visible on composition layer (or toggled)
    const showFat = isComp || Boolean(cfg.showFatShell);
    const bf = clamp(Number(cfg.bodyFatPct) || (currentSex === 'female' ? 24 : 18), 5, 50);
    const fatOp = showFat ? clamp((bf - 5) / 48, 0.14, 0.58) : 0;
    fatShellMat.opacity = fatOp;
    fatShellParts.forEach((p) => { p.visible = showFat && fatOp > 0.01; });

    // Tendon highlighting
    tendonMat.emissive.set(isTendon ? '#CFC4B0' : '#000000');
    tendonMat.emissiveIntensity = isTendon ? 0.35 : 0;
    tendonParts.forEach((t) => { t.visible = !isSkel && !isSurf; });

    // Base mannequin underlay opacity
    mannequinBaseMat.opacity = isSkel ? 0.14 : isCore ? 0.28 : 1.0;
    mannequinBaseMat.transparent = mannequinBaseMat.opacity < 1;
    mannequinBaseMat.depthWrite = mannequinBaseMat.opacity >= 0.99;

    // Muscle materials + heat + selection + workout pulse
    for (const [id, mat] of muscleMats) {
      const isDeepCore = ['rectus_abdominis', 'obliques', 'transverse_abdominis', 'serratus_anterior'].includes(id);
      const inRegion = !cfg.region || cfg.region === 'all' || !cfg.regionOf || cfg.regionOf(id) === cfg.region;
      const isSel = id === cfg.selectedId;
      const isHov = id === cfg.hoverId;
      const pulse = pulseState.get(id) || 0;

      if (cfg.heatColor) tmpColor.set(cfg.heatColor(id));
      else tmpColor.set('#BE695B');

      if (isSkel) {
        mat.color.copy(tmpColor); mat.opacity = 0.06; mat.depthWrite = false;
      } else if (isSurf) {
        // A shirt covers the torso: hide torso muscle geometry so pecs/abs never poke through cloth.
        const coveredByTop = hasTop
          && ['pec_major', 'pec_minor', 'serratus_anterior', 'rectus_abdominis', 'obliques', 'transverse_abdominis', 'lats', 'rhomboids'].includes(id);
        if (coveredByTop) {
          mat.opacity = 0; mat.depthWrite = false;
        } else {
          mat.color.set('#C9B4A7'); mat.opacity = 0.95; mat.depthWrite = true;
        }
      } else if (isCore) {
        mat.color.copy(isDeepCore ? tmpColor : dimColor);
        mat.opacity = isDeepCore ? 0.96 : 0.12;
        mat.depthWrite = isDeepCore;
      } else if (isTendon) {
        mat.color.copy(tendonTint); mat.opacity = 0.85; mat.depthWrite = true;
      } else if (isComp) {
        mat.color.set('#B45248'); mat.opacity = 0.92; mat.depthWrite = true;
      } else if (!inRegion) {
        mat.color.copy(tmpColor).lerp(dimColor, 0.65); mat.opacity = 0.28; mat.depthWrite = false;
      } else {
        mat.color.copy(tmpColor); mat.opacity = 1.0; mat.depthWrite = true;
      }
      mat.transparent = mat.opacity < 0.99;
      mat.map = isSurf ? null : shared.muscleColorTex;
      mat.bumpScale = isSurf ? 0 : (isComp ? 0.01 : 0.016);

      if (pulse > 0) {
        mat.emissive.copy(pulseEm);
        mat.emissiveIntensity = 0.35 + Math.sin(Math.min(1, pulse) * Math.PI) * 0.55;
      } else if (isSel) {
        mat.emissive.copy(selEm); mat.emissiveIntensity = 0.42;
      } else if (isHov) {
        mat.emissive.copy(hovEm); mat.emissiveIntensity = 0.25;
      } else {
        mat.emissive.copy(black); mat.emissiveIntensity = 0;
      }
      mat.needsUpdate = true;
    }
  }

  function triggerPulse(ids = []) {
    for (const id of ids) pulseState.set(id, 1.0);
  }

  function tick(dt, t) {
    // Subtle living breathing motion (relative to base scale, zero drift)
    const breath = Math.sin(t * 1.45) * 0.012;
    ribCore.scale.z = baseRibScaleZ * (1 + breath);
    headGroup.position.y = 1.79 + breath * 0.25;
    if (pulseState.size > 0) {
      for (const [id, rem] of pulseState) {
        const next = rem - dt * 0.45;
        if (next <= 0) pulseState.delete(id);
        else pulseState.set(id, next);
      }
      if (lastMorphArgs) updateMorph(lastMorphArgs);
      if (lastLayerCfg) applyLayerAndHeat(lastLayerCfg);
      return true;
    }
    return false;
  }

  return { root, byId, muscleMeshes, updateMorph, applyLayerAndHeat, triggerPulse, tick };
}

// ------------------------------------------------------------------ main mounted scene controller
export function mountAnatomy3D({ THREE, OrbitControls, canvas, onSelect, onHover, onAngleChange, initialMode = 'single' }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
  if ('toneMapping' in renderer && THREE.ACESFilmicToneMapping) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 40);
  camera.position.set(0.28, 1.24, 4.35);

  // Studio 3-point warm lighting matching Meta-fit aesthetic
  scene.add(new THREE.HemisphereLight(0xFFF6EC, 0x7A665C, 1.15));
  const key = new THREE.DirectionalLight(0xFFF3E4, 2.2);
  key.position.set(2.4, 4.5, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0005;
  scene.add(key);

  const rim = new THREE.DirectionalLight(0xDECBF0, 1.35);
  rim.position.set(-3.2, 2.8, -3.5);
  scene.add(rim);

  const fill = new THREE.DirectionalLight(0xFFDCC6, 0.85);
  fill.position.set(-2.5, 1.4, 3.0);
  scene.add(fill);

  // Shared procedural textures
  const { colorTex: muscleColorTex, bumpTex: muscleBumpTex } = makeStriationTextures(THREE);
  const surfaceGridTex = makeSurfaceGridTexture(THREE);
  const pedestalTex = makePedestalTexture(THREE);
  const shared = { muscleColorTex, muscleBumpTex, surfaceGridTex };

  // Turntable pedestals
  const pedestalMat = new THREE.MeshStandardMaterial({ map: pedestalTex, roughness: 0.72, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x745E78, roughness: 0.45, metalness: 0.25 });
  const makePedestal = (radius = 0.62) => {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius + 0.05, 0.048, 56), pedestalMat);
    disc.position.y = -0.024;
    disc.receiveShadow = true;
    g.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.008, 0.012, 10, 56), rimMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.002;
    g.add(ring);
    return g;
  };

  const pedCenter = makePedestal(0.64);
  const pedLeft = makePedestal(0.56); pedLeft.position.x = -0.62;
  const pedRight = makePedestal(0.56); pedRight.position.x = 0.62;
  scene.add(pedCenter, pedLeft, pedRight);

  // Evolution tier aura (ring + soft halo + coloured glow light around the pedestal)
  const auraColor = new THREE.Color(TIER_COLORS.bronze);
  const auraMat = new THREE.MeshBasicMaterial({ color: auraColor, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const auraRing = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.94, 72), auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.014;
  scene.add(auraRing);
  const auraHaloMat = new THREE.MeshBasicMaterial({ color: auraColor, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const auraHalo = new THREE.Mesh(new THREE.RingGeometry(0.28, 1.18, 72), auraHaloMat);
  auraHalo.rotation.x = -Math.PI / 2;
  auraHalo.position.y = 0.007;
  scene.add(auraHalo);
  const auraLight = new THREE.PointLight(auraColor, 0.85, 4.5, 2);
  auraLight.position.set(0, 0.45, 0.7);
  scene.add(auraLight);
  const rimBase = new THREE.Color(0x745E78);

  // Avatars: primary + secondary (used in Male vs Female & Current vs Goal comparison)
  const avatarA = createAvatar(THREE, shared, 'male');
  const avatarB = createAvatar(THREE, shared, 'female');
  scene.add(avatarA.root, avatarB.root);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.98, 0);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 1.9; controls.maxDistance = 7.2;
  controls.minPolarAngle = 0.45; controls.maxPolarAngle = Math.PI * 0.56;
  controls.rotateSpeed = 0.78; controls.zoomSpeed = 0.85;
  controls.autoRotateSpeed = 1.3;
  controls.update();

  let state = {
    mode: initialMode, // 'single' | 'compare_sex' | 'compare_goal'
    gender: 'male',
    heightCm: 178,
    weightKg: 75,
    bodyFatPct: 18,
    muscleMassPct: 42,
    age: 28,
    build: 'athletic',
    goal: 'healthy_tracking',
    targetWeightKg: 72,
    layer: 'surface',
    heatMode: 'load',
    heatColor: () => '#BE695B',
    region: 'all',
    outfitColor: '#45505E',
    outfitAccent: '#C7B8FF',
    outfitTop: true,
    regionOf: () => null,
    selectedId: null,
    hoverId: null,
    showGuides: false,
    showFatShell: false,
    tier: 'bronze',
    aura: true,
  };

  let autoRotate = false;
  let tween = null;
  let celebration = 0;
  let raf = 0;
  let disposed = false;
  let hovered = null;
  let lastReportedDeg = 0;
  const down = { x: 0, y: 0, active: false };
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function apply(next) {
    if (next) state = { ...state, ...next };
    const isCompare = state.mode === 'compare_sex' || state.mode === 'compare_goal';

    pedCenter.visible = !isCompare;
    pedLeft.visible = isCompare;
    pedRight.visible = isCompare;
    avatarB.root.visible = isCompare;

    // Tier aura & pedestal ring reflect the current evolution rank
    auraColor.set(tierColor(state.tier));
    auraMat.color.copy(auraColor);
    auraHaloMat.color.copy(auraColor);
    auraLight.color.copy(auraColor);
    rimMat.color.copy(rimBase).lerp(auraColor, 0.72);
    const auraOn = state.aura !== false && !isCompare;
    auraRing.visible = auraOn;
    auraHalo.visible = auraOn;
    auraLight.visible = auraOn;

    if (state.mode === 'single') {
      avatarA.root.position.set(0, 0, 0);
      avatarA.updateMorph({
        sex: state.gender, heightCm: state.heightCm, weightKg: state.weightKg,
        bodyFatPct: state.bodyFatPct, muscleMassPct: state.muscleMassPct, age: state.age, build: state.build,
      });
      avatarA.applyLayerAndHeat(state);
    } else if (state.mode === 'compare_sex') {
      avatarA.root.position.set(-0.62, 0, 0);
      avatarB.root.position.set(0.62, 0, 0);
      avatarA.updateMorph({
        sex: 'male', heightCm: state.gender === 'male' ? state.heightCm : 178,
        weightKg: state.gender === 'male' ? state.weightKg : 76,
        bodyFatPct: state.gender === 'male' ? state.bodyFatPct : 16,
        muscleMassPct: state.gender === 'male' ? state.muscleMassPct : 43,
        age: state.age, build: state.build,
      });
      avatarB.updateMorph({
        sex: 'female', heightCm: state.gender === 'female' ? state.heightCm : 165,
        weightKg: state.gender === 'female' ? state.weightKg : 60,
        bodyFatPct: state.gender === 'female' ? state.bodyFatPct : 24,
        muscleMassPct: state.gender === 'female' ? state.muscleMassPct : 34,
        age: state.age, build: state.build,
      });
      avatarA.applyLayerAndHeat(state);
      avatarB.applyLayerAndHeat(state);
    } else if (state.mode === 'compare_goal') {
      const comp = estimateComposition({
        gender: state.gender, heightCm: state.heightCm, weightKg: state.weightKg,
        age: state.age, bodyFatPct: state.bodyFatPct, musclePctOverride: state.muscleMassPct,
        goal: state.goal, targetWeightKg: state.targetWeightKg,
      });
      const proj = comp.goal_projection;
      avatarA.root.position.set(-0.62, 0, 0);
      avatarB.root.position.set(0.62, 0, 0);
      avatarA.updateMorph({
        sex: state.gender, heightCm: state.heightCm, weightKg: state.weightKg,
        bodyFatPct: comp.body_fat_pct, muscleMassPct: comp.muscle_mass_pct, age: state.age, build: state.build,
      });
      avatarB.updateMorph({
        sex: state.gender, heightCm: state.heightCm, weightKg: proj.weight_kg,
        bodyFatPct: proj.body_fat_pct, muscleMassPct: proj.muscle_mass_pct, age: state.age,
        build: state.goal === 'muscle_gain' ? 'bodybuilder' : (state.goal === 'fat_loss' ? 'athletic' : 'athletic'),
      });
      avatarA.applyLayerAndHeat(state);
      avatarB.applyLayerAndHeat({ ...state, layer: state.layer === 'composition' ? 'composition' : state.layer });
    }
  }

  function resize() {
    const host = canvas.parentElement;
    if (!host) return;
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function flyToAngle(deg = 0, animate = true) {
    const isCompare = state.mode === 'compare_sex' || state.mode === 'compare_goal';
    const dist = isCompare ? 5.15 : 4.25;
    const rad = deg * DEG;
    const dest = new THREE.Vector3(Math.sin(rad) * dist, 1.22, Math.cos(rad) * dist);
    if (!animate) {
      camera.position.copy(dest);
      camera.lookAt(controls.target);
      controls.update();
      tween = null;
      controls.enabled = true;
      return;
    }
    const fromOff = camera.position.clone().sub(controls.target);
    const toOff = dest.clone().sub(controls.target);
    const from = new THREE.Spherical().setFromVector3(fromOff);
    const to = new THREE.Spherical().setFromVector3(toOff);
    let dTheta = to.theta - from.theta;
    while (dTheta > Math.PI) dTheta -= Math.PI * 2;
    while (dTheta < -Math.PI) dTheta += Math.PI * 2;
    tween = { from, to, dTheta, t: 0, dur: 0.55 };
    controls.enabled = false;
  }

  function zoom(factor) {
    const off = camera.position.clone().sub(controls.target);
    const len = clamp(off.length() * factor, controls.minDistance, controls.maxDistance);
    off.setLength(len);
    camera.position.copy(controls.target).add(off);
    controls.update();
  }

  function resetView() {
    controls.target.set(0, 0.98, 0);
    flyToAngle(0, true);
  }

  function pick(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const pool = avatarB.root.visible ? [...avatarA.muscleMeshes, ...avatarB.muscleMeshes] : avatarA.muscleMeshes;
    const hits = raycaster.intersectObjects(pool, false);
    for (const h of hits) {
      if (h.object.material?.opacity < 0.25) continue;
      return h.object.userData.muscleId || null;
    }
    return null;
  }

  function setHover(id, pt = null) {
    if (hovered !== id) {
      hovered = id;
      state.hoverId = id;
      avatarA.applyLayerAndHeat(state);
      if (avatarB.root.visible) avatarB.applyLayerAndHeat(state);
    }
    canvas.style.cursor = id ? 'pointer' : 'grab';
    if (onHover) onHover(id, pt);
  }

  const onDown = (e) => { if (e.button != null && e.button !== 0) return; down.x = e.clientX; down.y = e.clientY; down.active = true; };
  const onUp = (e) => {
    if (!down.active) return; down.active = false;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const id = pick(e.clientX, e.clientY);
    if (id && onSelect) onSelect(id);
  };
  const onMove = (e) => {
    if (e.pointerType === 'touch' || down.active) return;
    const rect = canvas.getBoundingClientRect();
    const id = pick(e.clientX, e.clientY);
    setHover(id, { left: e.clientX - rect.left, top: e.clientY - rect.top });
  };
  const onLeave = () => setHover(null, null);
  const onDbl = () => resetView();

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('dblclick', onDbl);

  let ro = null;
  if (window.ResizeObserver && canvas.parentElement) {
    ro = new ResizeObserver(() => resize());
    ro.observe(canvas.parentElement);
  }

  const clock = new THREE.Clock();
  let elapsed = 0;
  function frame() {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, clock.getDelta());
    elapsed += dt;
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const k = tween.t < 0.5 ? 2 * tween.t * tween.t : 1 - Math.pow(-2 * tween.t + 2, 2) / 2;
      const sp = new THREE.Spherical(
        tween.from.radius + (tween.to.radius - tween.from.radius) * k,
        tween.from.phi + (tween.to.phi - tween.from.phi) * k,
        tween.from.theta + tween.dTheta * k,
      );
      camera.position.setFromSpherical(sp).add(controls.target);
      camera.lookAt(controls.target);
      if (tween.t >= 1) { tween = null; controls.enabled = true; controls.update(); }
    } else {
      controls.update();
    }

    avatarA.tick(dt, elapsed);
    if (avatarB.root.visible) avatarB.tick(dt, elapsed + 0.7);

    // Living tier aura + level-up burst animation
    const auraPulse = 0.5 + 0.5 * Math.sin(elapsed * 2.1);
    auraMat.opacity = 0.3 + auraPulse * 0.22 + (celebration > 0 ? celebration * 0.14 : 0);
    auraHaloMat.opacity = 0.09 + auraPulse * 0.09 + (celebration > 0 ? celebration * 0.16 : 0);
    auraLight.intensity = 0.7 + auraPulse * 0.35 + (celebration > 0 ? celebration * 1.8 : 0);
    auraRing.rotation.z += dt * 0.2;
    auraHalo.rotation.z -= dt * 0.12;
    if (celebration > 0) {
      celebration = Math.max(0, celebration - dt);
      const kick = 1.4 - celebration;
      auraRing.scale.setScalar(1 + kick * 0.85);
      auraHalo.scale.setScalar(1 + kick * 1.25);
    } else {
      auraRing.scale.setScalar(1);
      auraHalo.scale.setScalar(1);
    }

    if (onAngleChange) {
      const off = camera.position.clone().sub(controls.target);
      const deg = ((Math.round((Math.atan2(off.x, off.z) * 180) / Math.PI) % 360) + 360) % 360;
      if (Math.abs(deg - lastReportedDeg) >= 3) {
        lastReportedDeg = deg;
        onAngleChange(deg);
      }
    }

    renderer.render(scene, camera);
  }

  resize();
  apply();
  flyToAngle(0, false);
  raf = requestAnimationFrame(frame);

  function snapshot(deg = 0) {
    // Render one still from a chosen angle for the overview thumbnail rail.
    const prevPos = camera.position.clone();
    const prevTarget = controls.target.clone();
    const prevAuto = autoRotate;
    autoRotate = false;
    controls.autoRotate = false;
    const rad = deg * DEG;
    const dist = 4.15;
    camera.position.set(Math.sin(rad) * dist, 1.18, Math.cos(rad) * dist);
    camera.lookAt(0, 0.96, 0);
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    let dataUrl = '';
    try { dataUrl = renderer.domElement.toDataURL('image/jpeg', 0.85); } catch { /* ignore */ }
    camera.position.copy(prevPos);
    controls.target.copy(prevTarget);
    camera.lookAt(prevTarget);
    autoRotate = prevAuto;
    controls.autoRotate = autoRotate;
    renderer.render(scene, camera);
    return dataUrl;
  }

  return {
    apply,
    resize,
    flyToAngle,
    snapshot,
    flyTo: (side, animate = true) => flyToAngle(side === 'back' ? 180 : 0, animate),
    zoom,
    resetView,
    setAuto(on) { autoRotate = Boolean(on); controls.autoRotate = autoRotate; },
    get autoRotate() { return autoRotate; },
    triggerPulse(ids) {
      avatarA.triggerPulse(ids);
      if (avatarB.root.visible) avatarB.triggerPulse(ids);
      avatarA.applyLayerAndHeat(state);
    },
    setTier(tier) {
      state = { ...state, tier: tier || 'bronze' };
      apply();
    },
    celebrate() {
      celebration = 1.4;
      const ids = [...new Set(avatarA.muscleMeshes.map((m) => m.userData.muscleId).filter(Boolean))];
      avatarA.triggerPulse(ids);
      if (avatarB.root.visible) avatarB.triggerPulse(ids);
      avatarA.applyLayerAndHeat(state);
    },
    getCurrentAngle() {
      const off = camera.position.clone().sub(controls.target);
      return ((Math.round((Math.atan2(off.x, off.z) * 180) / Math.PI) % 360) + 360) % 360;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('dblclick', onDbl);
      try { controls.dispose(); } catch { /* ignore */ }
      muscleColorTex.dispose(); muscleBumpTex.dispose(); surfaceGridTex.dispose(); pedestalTex.dispose();
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) { (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose?.()); }
      });
      try { renderer.dispose(); renderer.forceContextLoss?.(); } catch { /* ignore */ }
    },
  };
}

// Compact auto-rotating 3D virtual avatar preview (Home dashboard, Onboarding & Evolution page)
export async function mountMiniAvatar3D(host, params = {}) {
  if (!host) return () => {};
  host.innerHTML = `<div class="mini-3d-wrap"><canvas class="mini-3d-canvas" aria-label="3D virtual body preview"></canvas>${params.badge === false ? '' : `<div class="mini-3d-badge">${params.badge || '360° Live'}</div>`}</div>`;
  const canvas = host.querySelector('canvas');
  let ctrl = null;
  let disposed = false;
  const gender = params.gender || 'male';
  const fallbackFemale = gender === 'female';
  try {
    const THREE = await import('three');
    const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
    if (disposed || !canvas.isConnected) return { update() {}, pulse() {}, dispose() {} };
    ctrl = mountAnatomy3D({
      THREE, OrbitControls, canvas,
      onSelect: params.onSelect || null,
      initialMode: params.mode || 'single',
    });
    ctrl.apply({
      gender,
      heightCm: params.heightCm || (fallbackFemale ? 165 : 178),
      weightKg: params.weightKg || (fallbackFemale ? 60 : 75),
      bodyFatPct: params.bodyFatPct ?? (fallbackFemale ? 24 : 18),
      muscleMassPct: params.muscleMassPct ?? (fallbackFemale ? 34 : 42),
      age: params.age || 28,
      build: params.build || 'athletic',
      layer: params.layer || 'surface',
      goal: params.goal || 'healthy_tracking',
      targetWeightKg: params.targetWeightKg || null,
      heatColor: params.heatColor || (() => '#C46F5C'),
      tier: params.tier || 'bronze',
      aura: params.aura !== false,
      outfitColor: params.outfitColor || '#45505E',
      outfitAccent: params.outfitAccent || '#C7B8FF',
      outfitTop: params.outfitTop !== false,
    });
    ctrl.setAuto(params.autoRotate !== false);
    if (params.pulseIds?.length) ctrl.triggerPulse(params.pulseIds);
  } catch (err) {
    console.warn('Mini 3D avatar unavailable:', err);
    host.innerHTML = `<div class="mini-3d-fallback">WebGL 3D view unavailable in this browser.</div>`;
  }
  return {
    update(next) { ctrl?.apply(next); },
    pulse(ids) { ctrl?.triggerPulse(ids); },
    setTier(tier) { ctrl?.setTier?.(tier); },
    celebrate() { ctrl?.celebrate?.(); },
    flyTo(side, animate = true) { ctrl?.flyTo?.(side, animate); },
    flyToAngle(deg, animate = true) { ctrl?.flyToAngle?.(deg, animate); },
    snapshot(deg = 0) { return ctrl?.snapshot?.(deg) || ''; },
    setAuto(on) { ctrl?.setAuto?.(on); },
    zoom(factor) { ctrl?.zoom?.(factor); },
    resetView() { ctrl?.resetView?.(); },
    dispose() { disposed = true; ctrl?.dispose(); ctrl = null; },
  };
}
