// Constants and pure markup helpers for the anatomy body map.
import { escapeHtml, num, fmtDate } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, emptyState } from './ui.js';

// 3D anchor coordinates in metres (x: left/right, y: height, z: front/back).
export const HOTSPOTS = {
  front: [
    { region: 'head_neck', anchor: [0.1, 1.84, 0.12], label: false },
    { region: 'shoulders', anchor: [-0.34, 1.58, 0.06], label: false },
    { region: 'chest', anchor: [0.12, 1.4, 0.18], label: true },
    { region: 'arms', anchor: [-0.36, 1.22, 0.06], label: false },
    { region: 'core', anchor: [0.13, 1.12, 0.16], label: false },
    { region: 'legs', anchor: [-0.15, 0.74, 0.12], label: true },
    { region: 'lower_legs', anchor: [0.15, 0.34, 0.08], label: true },
  ],
  back: [
    { region: 'head_neck', anchor: [-0.1, 1.84, -0.12], label: false },
    { region: 'shoulders', anchor: [0.34, 1.66, -0.06], label: true },
    { region: 'back', anchor: [-0.12, 1.34, -0.17], label: true },
    { region: 'arms', anchor: [0.36, 1.22, -0.08], label: false },
    { region: 'glutes', anchor: [0.1, 0.96, -0.16], label: true },
    { region: 'legs', anchor: [-0.15, 0.74, -0.12], label: false },
    { region: 'lower_legs', anchor: [0.15, 0.34, -0.08], label: true },
  ],
};

// Static percentages matching the SVG fallback viewBox (0 0 260 520).
export const SVG_X = (x) => ((130 + x * 236) / 260) * 100;
export const SVG_Y = (y) => ((506 - y * 236) / 520) * 100;

const LOAD_STOPS = [
  [0, [199, 160, 145]],
  [35, [214, 156, 124]],
  [70, [198, 112, 93]],
  [100, [138, 62, 82]],
];
const RECOVERY_STOPS = [
  [0, [176, 82, 92]],
  [45, [214, 164, 106]],
  [100, [124, 145, 117]],
];

export const PALETTES = {
  load: ['#C7A091', '#D69C7C', '#C6705D', '#8A3E52'],
  recovery: ['#B0525C', '#D6A46A', '#7C9175'],
};

export function heatPalette(mode) {
  return mode === 'recovery' ? PALETTES.recovery : PALETTES.load;
}

const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

export function mixColor(mode, pct) {
  const stops = mode === 'recovery' ? RECOVERY_STOPS : LOAD_STOPS;
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  let a = stops[0]; let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (p >= stops[i][0] && p <= stops[i + 1][0]) { a = stops[i]; b = stops[i + 1]; break; }
  }
  const span = b[0] - a[0] || 1; const t = Math.max(0, Math.min(1, (p - a[0]) / span));
  const c = a[1].map((v, i) => v + (b[1][i] - v) * t);
  return `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`;
}

function fact(label, value) {
  return `<div class="ad-fact"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value || '\u2014')}</strong></div>`;
}

export function detailPanelHtml({ item, detail, exercises, tab, loading, loadInfo, recInfo, exercisesLoading }) {
  const d = detail && !detail.error ? detail : null;
  const name = d?.name || item?.name || 'Muscle';
  const regionLabel = d?.region_label || item?.region_label || '';
  const exList = exercises || [];
  const tabs = [
    ['overview', 'Overview', 'info'],
    ['training', 'Training & recovery', 'dumbbell'],
    ['exercises', 'Exercises', 'list'],
  ];
  let body = '';
  if (detail?.error) {
    body = `<div class="inline-note danger">${icon('alert', 16)}<div>${escapeHtml(detail.error)}</div></div>`;
  } else if (tab === 'overview') {
    if (!d) body = loadingHtml('Loading muscle details\u2026');
    else body = `<div class="ad-overview">
      <p class="ad-lead">${escapeHtml(d.overview || '')}</p>
      <div class="ad-info-grid">
        <div class="ad-info"><span class="ad-info-icon">${icon('locate', 16)}</span><div><small>Location</small><p>${escapeHtml(d.location || '\u2014')}</p></div></div>
        <div class="ad-info"><span class="ad-info-icon">${icon('zap', 16)}</span><div><small>Primary function</small><p>${escapeHtml(d.primary_function || '\u2014')}</p></div></div>
      </div>
      ${(d.supporting_muscles || []).length ? `<div class="ad-block"><span class="eyebrow">Supporting muscles</span><div class="chips-wrap">${d.supporting_muscles.map((m) => `<span class="chip chip-ghost">${escapeHtml(m)}</span>`).join('')}</div></div>` : ''}
    </div>`;
  } else if (tab === 'training') {
    if (!d) body = loadingHtml('Loading training notes\u2026');
    else body = `<div class="ad-training">
      <div class="ad-fact-grid">
        ${fact('Sets & reps', d.sets_reps)}
        ${fact('Frequency', d.training_frequency)}
        ${fact('Difficulty', d.difficulty)}
        ${fact('Last trained', loadInfo?.last_trained ? fmtDate(loadInfo.last_trained, { day: 'numeric', month: 'short' }) : 'Not in recent logs')}
      </div>
      <div class="ad-block"><span class="eyebrow">Recovery guidance</span><p class="ad-text">${escapeHtml(d.recovery || '\u2014')}</p></div>
      <div class="ad-block"><span class="eyebrow">Equipment</span><div class="chips-wrap">${(d.equipment || []).map((e) => `<span class="chip chip-ghost">${icon('dumbbell', 12)} ${escapeHtml(e)}</span>`).join('') || '<span class="muted small">Bodyweight</span>'}</div></div>
      ${(d.common_mistakes || []).length ? `<div class="ad-block"><span class="eyebrow">Common mistakes to avoid</span><ul class="anatomy-bullets mistake-list">${d.common_mistakes.map((m) => `<li>${icon('alert', 13)} <span>${escapeHtml(m)}</span></li>`).join('')}</ul></div>` : ''}
      <div class="ad-cta">
        <button class="btn btn-primary btn-sm" type="button" data-plan>${icon('dumbbell', 15)} Plan a session</button>
        <button class="btn btn-soft btn-sm" type="button" data-ask>${icon('sparkles', 15)} Ask AI about this muscle</button>
      </div>
    </div>`;
  } else {
    const recs = d?.recommended_exercises || item?.recommended_exercises || [];
    body = `<div class="ad-exercises">
      ${recs.length ? `<div class="ad-block"><span class="eyebrow">Recommended exercises</span><div class="chips-wrap">${recs.map((r) => `<span class="chip chip-plum">${escapeHtml(r)}</span>`).join('')}</div></div>` : ''}
      ${loading || exercisesLoading ? loadingHtml('Matching exercises from the library\u2026') : (exList.length ? `<div class="ad-block"><span class="eyebrow">Library matches \u00b7 ${exList.length}</span><div class="anatomy-exercise-list">${exList.map((ex) => `<article class="anatomy-exercise">
          <div class="ae-head"><strong>${escapeHtml(ex.name)}</strong><span class="badge">${escapeHtml(ex.difficulty || '')}</span></div>
          <small>${escapeHtml(ex.target_muscle || '')} \u00b7 ${escapeHtml(ex.equipment || '')}${ex.sets ? ` \u00b7 ${escapeHtml(String(ex.sets))} \u00d7 ${escapeHtml(String(ex.reps || ''))}` : ''}</small>
          <p>${escapeHtml(ex.description || '')}</p>
          ${ex.cue ? `<p class="anatomy-cue">${icon('info', 13)} ${escapeHtml(ex.cue)}</p>` : ''}
        </article>`).join('')}</div></div>` : emptyState('No library matches yet', 'Exercise demonstrations appear here when the library has entries for this muscle.', 'dumbbell'))}
    </div>`;
  }

  const loadPct = loadInfo?.percent ?? 0;
  const recPct = recInfo?.recovery_pct;
  return `<section class="card anatomy-detail-card">
    <div class="ad-head">
      <span class="ad-icon">${icon('body', 24)}</span>
      <div class="ad-title">
        <span class="eyebrow">${escapeHtml(regionLabel)}${d?.difficulty ? ` \u00b7 ${escapeHtml(d.difficulty)}` : ''}</span>
        <h3>${escapeHtml(name)}</h3>
        <p>${escapeHtml(d?.location || item?.primary_function || '')}</p>
      </div>
      <span class="chip ${recPct != null && recPct < 60 ? 'chip-rose' : 'chip-sage'}">${icon('shield', 13)} ${escapeHtml(recInfo?.status || d?.difficulty || 'Reference')}</span>
    </div>
    <div class="ad-quick">
      <div class="ad-metric"><small>Training load</small><strong>${num(loadPct)}%</strong><span class="ad-bar"><i style="width:${Math.max(0, Math.min(100, loadPct))}%"></i></span></div>
      <div class="ad-metric"><small>Sets logged</small><strong>${loadInfo?.sets ? `${num(loadInfo.sets)} sets` : '\u2014'}</strong><span class="ad-bar"><i style="width:${Math.max(0, Math.min(100, loadPct))}%"></i></span></div>
      <div class="ad-metric"><small>Recovery</small><strong>${recPct != null ? `${num(recPct)}%` : '\u2014'}</strong><span class="ad-bar ${recPct != null && recPct < 60 ? 'is-warn' : 'is-sage'}"><i style="width:${recPct != null ? Math.max(0, Math.min(100, recPct)) : 0}%"></i></span></div>
    </div>
    <div class="ad-tabs" role="tablist" aria-label="Muscle details">
      ${tabs.map(([key, label, ic]) => `<button class="ad-tab ${tab === key ? 'active' : ''}" type="button" role="tab" aria-selected="${tab === key}" data-dtab="${key}">${icon(ic, 15)} ${label}${key === 'exercises' && exList.length ? ` <span class="ad-tab-count">${exList.length}</span>` : ''}</button>`).join('')}
    </div>
    <div class="ad-body">${body}</div>
  </section>`;
}
