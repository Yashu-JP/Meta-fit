// Realistic anatomy figures from the 20-page anatomy reference atlas (male & female).
// All atlas plates are rendered as transparent 420x900 WebP layers.
// Supports:
//   - 8 layers: muscles, composition (body fat), build (somatotypes), age, core, tendons, surface, skeleton
//   - 8-angle 360° turnaround (0, 45, 90, 135, 180, 225, 270, 315) for muscles & surface
//   - Aligned SVG muscle overlay on front (0°) & back (180°) muscle views for heat/hover/selection

export const FIGURE_W = 420;
export const FIGURE_H = 900;
export const FIGURE_CX = 210;
export const ASSET_BASE = 'assets/anatomy';

export const LAYER_KEYS = ['muscles', 'composition', 'build', 'age', 'core', 'tendons', 'surface', 'skeleton'];

export const TURNAROUND_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];
export const ANGLE_LABELS = {
  0: 'Front (0°)',
  45: 'Front-right (45°)',
  90: 'Right side (90°)',
  135: 'Back-right (135°)',
  180: 'Back (180°)',
  225: 'Back-left (225°)',
  270: 'Left side (270°)',
  315: 'Front-left (315°)',
};

export const BODYFAT_BANDS = {
  male: [8, 12, 18, 25, 32],
  female: [15, 20, 25, 32, 38],
};

export const BUILD_OPTIONS = [
  { key: 'skinny', label: 'Skinny', sub: 'Ectomorph' },
  { key: 'slim', label: 'Slim', sub: 'Lean build' },
  { key: 'athletic', label: 'Athletic', sub: 'Athletic build' },
  { key: 'bodybuilder', label: 'Bodybuilder', sub: 'Mesomorph' },
  { key: 'heavier', label: 'Heavier', sub: 'Endomorph' },
];

export const AGE_MUSCLE_BANDS = [20, 30, 40, 50, 60];
export const AGE_SURFACE_BANDS = [10, 20, 30, 40, 50, 60];

export function bodyFatBand(gender, pct) {
  const bands = BODYFAT_BANDS[gender === 'female' ? 'female' : 'male'];
  const value = Number(pct);
  if (!Number.isFinite(value)) return bands[2];
  let best = bands[0];
  let bestDiff = Infinity;
  for (const b of bands) {
    const diff = Math.abs(b - value);
    if (diff < bestDiff) { bestDiff = diff; best = b; }
  }
  return best;
}

export function ageDecadeBand(age, style = 'muscles') {
  const bands = style === 'surface' ? AGE_SURFACE_BANDS : AGE_MUSCLE_BANDS;
  const value = Number(age);
  if (!Number.isFinite(value) || value <= 0) return 20;
  let best = bands[0];
  let bestDiff = Infinity;
  for (const b of bands) {
    const diff = Math.abs((b + 4) - value);
    if (diff < bestDiff) { bestDiff = diff; best = b; }
  }
  return best;
}

export function normalizeAngle(angle, fallbackView = 'front') {
  const n = Number(angle);
  if (Number.isFinite(n) && TURNAROUND_ANGLES.includes(((n % 360) + 360) % 360)) {
    return ((n % 360) + 360) % 360;
  }
  return fallbackView === 'back' ? 180 : 0;
}

export function anatomyAssetUrl(gender, view, layer, fatPct, fatBand, opts = {}) {
  const g = gender === 'female' ? 'female' : 'male';
  const angle = normalizeAngle(opts.angle, view);
  const v = angle === 180 || (opts.angle == null && view === 'back') ? 'back' : 'front';

  if (layer === 'composition') {
    const band = fatBand != null && BODYFAT_BANDS[g].includes(Number(fatBand))
      ? Number(fatBand)
      : bodyFatBand(g, fatPct);
    return `${ASSET_BASE}/bodyfat-${g}-${v}-${band}.webp`;
  }
  if (layer === 'build') {
    const valid = BUILD_OPTIONS.some((b) => b.key === opts.build) ? opts.build : 'athletic';
    return `${ASSET_BASE}/build-${g}-${valid}.webp`;
  }
  if (layer === 'age') {
    const style = opts.ageStyle === 'surface' ? 'surface' : 'muscles';
    if (style === 'surface') {
      const band = opts.ageBand != null && AGE_SURFACE_BANDS.includes(Number(opts.ageBand))
        ? Number(opts.ageBand)
        : ageDecadeBand(opts.profileAge, 'surface');
      return `${ASSET_BASE}/age-${g}-surface-${band}.webp`;
    }
    const band = opts.ageBand != null && AGE_MUSCLE_BANDS.includes(Number(opts.ageBand))
      ? Number(opts.ageBand)
      : ageDecadeBand(opts.profileAge, 'muscles');
    return `${ASSET_BASE}/age-${g}-muscles-${v}-${band}.webp`;
  }
  if (layer === 'muscles') {
    if (angle !== 0 && angle !== 180) {
      return `${ASSET_BASE}/turn-${g}-muscles-${angle}.webp`;
    }
    if (v === 'back') return `${ASSET_BASE}/layer-${g}-back-muscles.webp`;
    return `${ASSET_BASE}/layer-${g}-muscles.webp`;
  }
  if (layer === 'surface') {
    if (angle !== 0) {
      return `${ASSET_BASE}/turn-${g}-surface-${angle}.webp`;
    }
    return `${ASSET_BASE}/layer-${g}-shell.webp`;
  }
  const key = ['core', 'tendons', 'skeleton'].includes(layer) ? layer : 'muscles';
  return `${ASSET_BASE}/layer-${g}-${key}.webp`;
}

// ------------------------------------------------------------------- muscles
// Paths use right-side coordinates for a 420x900 canvas. mirror: true renders a
// mirrored twin on the left. The overlay group is calibrated onto the atlas
// plates via OVERLAY_CALIB below.
const FRONT = [
  // deep / accessory groups first so superficial muscles cover them
  { id: 'transverse_abdominis', d: 'M 248 382 C 238 398 224 408 212 412 L 212 430 C 230 426 246 416 254 402 Z' },
  { id: 'pec_minor', d: 'M 228 174 C 244 174 258 179 268 189 L 263 195 C 252 186 240 181 226 181 Z' },
  { id: 'obliques', d: 'M 250 276 C 262 284 268 302 264 332 C 262 356 262 374 270 398 C 256 398 242 390 236 376 C 230 350 232 310 238 284 Z' },
  { id: 'trapezius', d: 'M 236 142 C 258 148 278 162 296 180 L 282 190 C 266 174 250 162 230 156 Z' },
  { id: 'neck', d: 'M 232 126 C 235 144 228 164 214 186 L 221 192 C 239 170 247 148 245 124 Z' },
  { id: 'neck', d: 'M 240 150 C 250 160 255 172 254 184 L 247 183 C 248 172 244 162 236 155 Z' },
  { id: 'serratus_anterior', d: 'M 256 254 L 272 266 L 266 272 L 250 260 Z' },
  { id: 'serratus_anterior', d: 'M 252 266 L 270 278 L 264 284 L 246 272 Z' },
  { id: 'serratus_anterior', d: 'M 249 279 L 265 291 L 259 297 L 243 285 Z' },
  { id: 'rectus_abdominis', d: 'M 212 276 C 226 276 240 280 248 286 L 246 304 C 236 309 223 309 212 307 Z' },
  { id: 'rectus_abdominis', d: 'M 212 311 C 224 313 238 313 246 309 L 244 336 C 234 341 223 341 212 339 Z' },
  { id: 'rectus_abdominis', d: 'M 212 343 C 223 345 235 345 244 341 L 241 372 C 231 378 221 380 212 380 Z' },
  { id: 'rectus_abdominis', d: 'M 212 384 C 221 384 231 382 239 378 L 233 402 C 226 409 218 412 212 412 Z' },
  { id: 'adductors', d: 'M 214 444 C 224 454 228 476 230 514 C 230 542 227 566 223 584 C 216 562 212 522 212 480 Z' },
  { id: 'quads', d: 'M 222 436 C 236 434 248 444 252 466 C 258 500 256 552 247 606 C 238 611 228 606 224 596 C 216 548 214 488 222 436 Z' },
  { id: 'quads', d: 'M 250 444 C 264 440 274 454 276 478 C 277 514 270 562 260 606 C 252 612 246 608 244 598 C 250 548 252 492 250 444 Z' },
  { id: 'quads', d: 'M 218 520 C 226 530 232 552 234 584 C 234 604 230 616 224 620 C 218 604 214 568 214 540 Z' },
  { id: 'soleus', d: 'M 236 726 C 250 720 262 722 270 730 C 266 752 262 770 260 786 C 250 792 238 790 234 784 Z' },
  { id: 'gastrocnemius', d: 'M 234 646 C 244 644 251 662 251 686 C 250 712 243 730 234 734 C 229 712 229 676 234 646 Z' },
  { id: 'gastrocnemius', d: 'M 258 648 C 268 652 274 668 274 692 C 272 716 264 730 256 730 C 254 706 254 676 258 648 Z' },
  { id: 'tibialis', d: 'M 244 650 C 254 656 258 680 256 710 C 254 746 250 768 244 784 C 238 760 237 720 240 682 Z' },
  { id: 'forearms', d: 'M 284 350 C 300 352 314 358 322 368 C 330 394 334 432 332 470 C 320 478 306 474 300 466 C 292 430 286 388 284 350 Z' },
  { id: 'biceps', d: 'M 274 240 C 292 246 306 260 312 286 C 316 310 318 330 316 344 C 300 350 286 344 280 328 C 272 304 266 268 274 240 Z' },
  { id: 'ant_deltoid', d: 'M 268 182 C 286 184 302 200 304 230 C 294 240 274 234 262 216 C 258 202 262 190 268 182 Z' },
  { id: 'lat_deltoid', d: 'M 292 194 C 306 204 313 222 313 248 C 305 256 294 248 291 234 C 288 216 288 204 292 194 Z' },
  { id: 'post_deltoid', d: 'M 272 222 C 284 226 292 238 294 252 L 284 256 C 280 244 274 236 264 232 Z' },
  { id: 'pec_major', d: 'M 212 180 C 238 180 262 187 276 197 C 278 205 275 213 268 218 C 248 208 230 204 212 206 Z' },
  { id: 'pec_major', d: 'M 212 210 C 232 208 252 213 270 222 C 278 230 274 244 264 252 C 250 262 231 265 212 266 Z' },
];

const BACK = [
  { id: 'transverse_abdominis', d: 'M 236 382 C 230 398 222 412 214 422 L 214 436 C 228 430 242 414 248 396 Z' },
  { id: 'rhomboids', d: 'M 214 190 C 230 191 245 199 256 211 C 252 222 242 228 227 228 C 221 216 216 203 214 190 Z' },
  { id: 'rhomboids', d: 'M 214 232 C 227 232 240 237 248 245 C 242 255 229 260 216 260 Z' },
  { id: 'lats', d: 'M 256 254 C 272 262 282 282 280 312 C 278 346 268 376 256 398 C 246 390 236 366 232 336 C 230 300 240 268 256 254 Z' },
  { id: 'obliques', d: 'M 254 330 C 262 334 264 356 262 376 C 262 392 264 402 268 412 C 256 406 246 394 244 376 C 242 356 246 338 254 330 Z' },
  { id: 'neck', d: 'M 226 126 C 236 138 242 152 244 168 L 230 172 C 228 154 222 140 214 132 Z' },
  { id: 'adductors', d: 'M 212 452 C 218 462 221 492 221 530 C 219 554 217 568 214 578 C 211 540 209 490 212 452 Z' },
  { id: 'glute_min', d: 'M 242 398 C 252 396 260 402 262 412 C 256 420 246 422 238 416 Z' },
  { id: 'glute_med', d: 'M 256 394 C 270 392 280 402 282 418 C 280 430 270 436 258 432 C 254 418 254 404 256 394 Z' },
  { id: 'glute_max', d: 'M 214 404 C 232 398 258 402 272 418 C 280 440 278 468 264 486 C 250 498 232 494 220 480 C 212 462 210 430 214 404 Z' },
  { id: 'hamstrings', d: 'M 214 470 C 228 472 240 482 242 502 C 244 540 240 582 232 606 C 224 616 216 608 214 594 C 210 552 210 506 214 470 Z' },
  { id: 'hamstrings', d: 'M 242 484 C 256 486 270 496 274 520 C 274 552 268 590 260 612 C 250 616 242 608 240 594 C 240 556 238 516 242 484 Z' },
  { id: 'soleus', d: 'M 232 720 C 246 716 260 718 270 726 C 268 750 264 770 260 786 C 250 792 238 790 232 784 C 230 762 230 740 232 720 Z' },
  { id: 'gastrocnemius', d: 'M 234 644 C 246 642 252 660 252 686 C 250 712 242 730 232 732 C 228 710 228 674 234 644 Z' },
  { id: 'gastrocnemius', d: 'M 256 646 C 268 650 276 668 276 692 C 274 718 264 732 254 730 C 254 706 254 676 256 646 Z' },
  { id: 'tibialis', d: 'M 242 652 C 250 660 252 686 250 716 C 248 750 244 770 238 784 C 234 758 234 712 242 652 Z' },
  { id: 'forearms', d: 'M 284 350 C 300 352 314 358 322 368 C 328 396 332 432 330 470 C 318 478 304 474 298 466 C 290 430 286 388 284 350 Z' },
  { id: 'triceps', d: 'M 274 236 C 292 240 306 254 312 280 C 316 304 318 328 316 346 C 300 352 286 346 278 332 C 270 306 266 268 274 236 Z' },
  { id: 'post_deltoid', d: 'M 266 184 C 284 186 300 200 306 228 C 298 244 278 244 264 230 C 260 214 260 198 266 184 Z' },
  { id: 'lat_deltoid', d: 'M 292 196 C 306 206 313 224 313 250 C 305 258 292 250 290 234 C 288 218 288 204 292 196 Z' },
  { id: 'trapezius', d: 'M 212 146 L 246 154 C 270 162 290 176 300 192 C 288 208 268 218 252 234 C 242 254 236 284 232 314 C 224 294 216 262 212 228 Z' },
];

// Calibration of the overlay paths onto the atlas plates: x' = sx*(x-cx)+cx+dx, y' = sy*y+dy
const OVERLAY_CALIB = {
  male: {
    front: { sx: 1.08, sy: 1.03, dx: 0, dy: 8 },
    back: { sx: 1.03, sy: 1.03, dx: 0, dy: 8 },
  },
  female: {
    front: { sx: 1.07, sy: 1.03, dx: 0, dy: 8 },
    back: { sx: 1.05, sy: 1.03, dx: 0, dy: 8 },
  },
};

function calibTransform(gender, view) {
  const c = (OVERLAY_CALIB[gender] || OVERLAY_CALIB.male)[view] || OVERLAY_CALIB.male.front;
  const tx = FIGURE_CX * (1 - c.sx) + c.dx;
  return `matrix(${c.sx} 0 0 ${c.sy} ${tx} ${c.dy})`;
}

// ---------------------------------------------------------------------- main
export function figureSvg(ctx) {
  const gender = ctx.gender === 'female' ? 'female' : 'male';
  const angle = normalizeAngle(ctx.angle, ctx.view);
  const view = angle === 180 || (ctx.angle == null && ctx.view === 'back') ? 'back' : 'front';
  const layer = LAYER_KEYS.includes(ctx.layer) ? ctx.layer : 'muscles';
  const set = view === 'back' ? BACK : FRONT;
  const hasOrthogonalMuscleOverlay = layer === 'muscles' && (angle === 0 || angle === 180);
  const mirrorPlate = view === 'back' && (layer === 'core' || layer === 'tendons' || layer === 'skeleton');
  const src = anatomyAssetUrl(gender, view, layer, ctx.fatPct, ctx.fatBand, {
    angle,
    build: ctx.build,
    ageBand: ctx.ageBand,
    ageStyle: ctx.ageStyle,
    profileAge: ctx.profileAge,
  });
  const calib = calibTransform(gender, view);

  const hit = [];
  const heat = [];
  const mirrorPath = (path) => `<g transform="translate(${FIGURE_W} 0) scale(-1 1)">${path}</g>`;
  if (hasOrthogonalMuscleOverlay) {
    for (const m of set) {
      let dim = '';
      if (ctx.region && ctx.region !== 'all' && ctx.regionOf) {
        const r = ctx.regionOf(m.id);
        if (r && r !== ctx.region) dim = ' is-dim';
      }
      const selected = ctx.selectedId === m.id;
      const hovered = ctx.hoverId === m.id;
      const extra = `${selected ? ' is-selected' : ''}${hovered ? ' is-hover' : ''}${dim}`;
      const hitPath = `<path data-muscle="${m.id}" class="m-hit${extra}" d="${m.d}" fill="transparent" stroke="none"/>`;
      hit.push(hitPath, mirrorPath(hitPath));
      const fill = ctx.heatColor ? ctx.heatColor(m.id) : '#C6705D';
      let op = ctx.heatOpacity ? Number(ctx.heatOpacity(m.id)) || 0 : 0.5;
      if (selected && op < 0.6) op = 0.6;
      if (hovered && op < 0.35) op = 0.35;
      const heatPath = `<path data-muscle="${m.id}" class="m-shape${extra}" d="${m.d}" fill="${fill}" fill-opacity="${op.toFixed(2)}" stroke-linejoin="round"/>`;
      heat.push(heatPath, mirrorPath(heatPath));
    }
  }

  const plate = `<image class="af-plate${layer === 'surface' && angle !== 0 ? ' is-multiply' : ''}" href="${src}" x="0" y="0" width="${FIGURE_W}" height="${FIGURE_H}" preserveAspectRatio="xMidYMid meet"${mirrorPlate ? ` transform="translate(${FIGURE_W} 0) scale(-1 1)"` : ''} draggable="false"/>`;
  const useShadow = !(layer === 'surface' && angle !== 0);
  const aria = `${gender === 'female' ? 'Female' : 'Male'} anatomical figure, ${ANGLE_LABELS[angle] || `${view} view`}, ${layer === 'composition' ? 'body-fat reference' : layer === 'build' ? `${ctx.build || 'athletic'} build` : layer === 'age' ? `${ctx.ageBand || 20}s age reference` : `${layer} layer`}`;
  return `<svg class="anatomy-svg-figure is-${gender} is-${view} is-${layer}" viewBox="0 0 ${FIGURE_W} ${FIGURE_H}" role="img" aria-label="${aria}">
    <defs>
      <filter id="afPlateShadow" x="-20%" y="-10%" width="140%" height="125%">
        <feDropShadow dx="0" dy="8" stdDeviation="9" flood-color="#3A2622" flood-opacity="0.14"/>
      </filter>
      <radialGradient id="afGround" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#3D2B2B" stop-opacity=".3"/><stop offset="1" stop-color="#3D2B2B" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="${FIGURE_CX}" cy="${BODY_FOOT_Y - 2}" rx="108" ry="16" fill="url(#afGround)" aria-hidden="true"/>
    <g class="af-figure"${useShadow ? ' filter="url(#afPlateShadow)"' : ''}>
      ${plate}
    </g>
    ${hasOrthogonalMuscleOverlay ? `<g class="af-muscles-heat" transform="${calib}" pointer-events="none">${heat.join('')}</g>` : ''}
    ${hasOrthogonalMuscleOverlay ? `<g class="af-muscles-hit" transform="${calib}">${hit.join('')}</g>` : ''}
  </svg>`;
}

const BODY_FOOT_Y = 872;
