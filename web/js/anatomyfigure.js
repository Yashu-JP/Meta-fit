// Fallback anatomical body map (SVG) used when WebGL is unavailable or still loading.
// Shape colours are driven by the same heat palette as the 3D viewer.

const RIGHT_MIRROR = 'translate(260 0) scale(-1 1)';

function attrStr(attrs) {
  return Object.entries(attrs).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== '').map(([k, v]) => `${k}="${v}"`).join(' ');
}

function shaper(ctx) {
  const make = (tag, id, attrs) => {
    const cls = ['m-shape'];
    if (ctx.isDim && ctx.isDim(id)) cls.push('is-dim');
    if (ctx.isSelected && ctx.isSelected(id)) cls.push('is-selected');
    if (ctx.isHover && ctx.isHover(id)) cls.push('is-hover');
    return `<${tag} data-muscle="${id}" class="${cls.join(' ')}" fill="${ctx.heatColor(id)}" ${attrStr(attrs)}/>`;
  };
  return {
    E: (id, cx, cy, rx, ry, rot = 0, extra = {}) => make('ellipse', id, { cx, cy, rx, ry, ...(rot ? { transform: `rotate(${rot} ${cx} ${cy})` } : {}), ...extra }),
    P: (id, d, extra = {}) => make('path', id, { d, ...extra }),
    R: (id, x, y, width, height, rx, extra = {}) => make('rect', id, { x, y, width, height, rx, ...extra }),
  };
}

function skinBase() {
  return `
    <g class="af-skin">
      <ellipse cx="130" cy="62" rx="30" ry="37"/>
      <rect x="116" y="86" width="28" height="46" rx="12"/>
      <path d="M104 126 Q130 118 156 126 L178 140 Q190 160 188 185 Q184 230 168 262 Q160 286 162 306 L98 306 Q100 286 92 262 Q76 230 72 185 Q70 160 82 140 Z"/>
      <g transform="${RIGHT_MIRROR}">
        <path d="M184 130 Q204 134 210 158 Q222 186 224 218 Q232 256 234 286 Q240 302 232 314 Q222 318 218 302 Q212 276 204 240 Q194 204 182 168 Z"/>
        <path d="M136 296 Q164 288 178 312 Q180 350 174 388 Q178 430 172 466 Q170 494 162 504 L144 504 Q136 484 140 456 Q146 420 140 388 Q132 350 136 296 Z"/>
      </g>
    </g>`;
}

function frontMuscles(ctx) {
  const { E, P, R } = shaper(ctx);
  const right = `
    ${P('neck', 'M143 94 Q137 108 147 123 L155 119 Q147 106 152 90 Z')}
    ${P('trapezius', 'M150 122 Q166 118 184 134 L176 142 Q162 130 148 130 Z')}
    ${E('ant_deltoid', 198, 146, 15, 17, -8)}
    ${E('lat_deltoid', 211, 150, 9, 14, -14)}
    ${E('post_deltoid', 205, 138, 8, 7, -20)}
    ${E('pec_major', 160, 178, 23, 19, -5)}
    ${P('pec_minor', 'M145 160 Q160 150 178 154 L177 161 Q160 158 146 168 Z')}
    ${E('serratus_anterior', 183, 195, 7, 2.6, 24)}
    ${E('serratus_anterior', 186, 204, 7.4, 2.6, 24)}
    ${E('serratus_anterior', 188, 213, 7.4, 2.6, 24)}
    ${E('biceps', 208, 190, 9.5, 26, -10)}
    ${E('forearms', 221, 254, 8, 26, -8)}
    ${E('obliques', 163, 236, 8, 24, 16)}
    ${E('quads', 157, 344, 18, 51, -2)}
    ${E('quads', 171, 336, 9, 37, -5)}
    ${E('adductors', 138, 350, 7, 35, 2)}
    ${E('gastrocnemius', 172, 438, 5.5, 21, -3)}
    ${E('soleus', 168, 464, 5, 12, -2)}
    ${E('tibialis', 155, 444, 7, 34, -1)}`;
  const center = `
    ${E('rectus_abdominis', 118, 207, 8, 8.6)}
    ${E('rectus_abdominis', 141, 207, 8, 8.6)}
    ${E('rectus_abdominis', 118, 229, 8, 8.6)}
    ${E('rectus_abdominis', 141, 229, 8, 8.6)}
    ${E('rectus_abdominis', 118, 250, 8, 8.2)}
    ${E('rectus_abdominis', 141, 250, 8, 8.2)}
    ${P('transverse_abdominis', 'M113 263 Q130 271 147 263 L145 284 Q130 292 115 284 Z')}`;
  return `<g class="af-side">${right}</g>${center}<g class="af-side" transform="${RIGHT_MIRROR}">${right}</g>`;
}

function backMuscles(ctx) {
  const { E, P } = shaper(ctx);
  const right = `
    ${P('neck', 'M143 94 Q137 108 147 123 L155 119 Q147 106 152 90 Z')}
    ${E('post_deltoid', 199, 148, 16, 18, -8)}
    ${E('lat_deltoid', 212, 152, 8, 13, -14)}
    ${P('lats', 'M152 170 Q176 168 184 194 Q184 232 164 262 Q156 230 152 202 Z')}
    ${E('triceps', 209, 190, 10, 27, -10)}
    ${E('forearms', 222, 254, 8, 27, -8)}
    ${E('glute_med', 174, 274, 13, 13, -10)}
    ${E('glute_min', 143, 297, 8, 9)}
    ${E('glute_max', 155, 290, 21, 23, 6)}
    ${E('hamstrings', 158, 348, 17, 50, -3)}
    ${E('adductors', 138, 350, 7, 34, 2)}
    ${E('gastrocnemius', 152, 434, 9, 23, -2)}
    ${E('gastrocnemius', 167, 436, 8, 22, -4)}
    ${E('soleus', 159, 463, 8, 15)}`;
  const center = `
    ${P('trapezius', 'M130 106 L170 132 Q160 158 146 180 L130 162 L114 180 Q100 158 90 132 Z')}
    ${E('rhomboids', 119, 166, 8, 15, 16)}
    ${E('rhomboids', 141, 166, 8, 15, -16)}`;
  return `<g class="af-side">${right}</g>${center}<g class="af-side" transform="${RIGHT_MIRROR}">${right}</g>`;
}

function skeletonOverlay() {
  let ribs = '';
  for (let i = 0; i < 6; i++) {
    const y = 152 + i * 13;
    const r = 38 - i * 2.4;
    ribs += `<path d="M130 ${y} Q${(130 + r).toFixed(1)} ${y - 7} ${(130 + r + 4).toFixed(1)} ${y + 9} Q${(130 + r - 6).toFixed(1)} ${y + 19} 130 ${y + 16}"/>`;
  }
  return `<g class="af-skel" fill="none" stroke="#FFF4E2" stroke-linecap="round" stroke-linejoin="round">
    <ellipse cx="130" cy="62" rx="23" ry="29" stroke-width="3"/>
    <path d="M130 96 L130 304" stroke-width="4"/>
    ${ribs}
    <g transform="${RIGHT_MIRROR}">${ribs}</g>
    <path d="M130 140 L130 228" stroke-width="2.6" opacity=".7"/>
    <path d="M104 280 Q130 268 156 280 Q164 298 148 306 Q130 312 112 306 Q96 298 104 280 Z" stroke-width="3.4"/>
    <g>
      <path d="M146 302 L158 384 L160 486" stroke-width="5"/>
      <path d="M114 302 L102 384 L100 486" stroke-width="5"/>
      <path d="M98 344 L102 384 L92 398" stroke-width="2.6" opacity=".8"/>
      <path d="M162 344 L158 384 L168 398" stroke-width="2.6" opacity=".8"/>
      <path d="M188 148 L210 220 L224 288" stroke-width="4"/>
      <path d="M72 148 L50 220 L36 288" stroke-width="4"/>
      <path d="M222 288 L206 292 M38 288 L54 292" stroke-width="3"/>
      <path d="M93 150 L110 150 M150 150 L167 150" stroke-width="3" opacity=".85"/>
    </g>
  </g>`;
}

export function figureSvg(ctx) {
  const view = ctx.view === 'back' ? 'back' : 'front';
  const skeleton = ctx.layer === 'skeleton';
  const muscles = view === 'back' ? backMuscles(ctx) : frontMuscles(ctx);
  return `<svg class="anatomy-svg-figure${skeleton ? ' is-skeleton' : ''}" viewBox="0 0 260 520" role="img" aria-label="Interactive ${view} body map showing muscle regions and training load">
    <defs>
      <linearGradient id="afSkin" x1="0" y1="0" x2="0.6" y2="1">
        <stop offset="0" stop-color="#EFDCCF"/><stop offset="1" stop-color="#D9BBA9"/>
      </linearGradient>
      <radialGradient id="afGlow" cx="50%" cy="42%" r="55%">
        <stop offset="0" stop-color="#FFF8F0" stop-opacity=".85"/><stop offset="1" stop-color="#FFF8F0" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="130" cy="250" rx="104" ry="230" fill="url(#afGlow)"/>
    ${skinBase()}
    <g class="af-muscles">${muscles}</g>
    ${skeletonOverlay()}
  </svg>`;
}
