// Twin Studio: central interactive 3D digital twin dashboard.
// Actual body state, dream physique and simulated game evolution stay separate layers.
import { api, state, escapeHtml, num, fmtDate, toast, openModal, confirmDialog, setBusy, getToken, todayISO } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry, emptyState } from './ui.js';
import { mountMiniAvatar3D } from './anatomy3d.js';

const esc = escapeHtml;
const EQUIPMENT = [
  { id: 'bodyweight', label: 'Bodyweight' }, { id: 'dumbbells', label: 'Dumbbells' }, { id: 'barbell', label: 'Barbell & rack' },
  { id: 'cable', label: 'Cable / rope' }, { id: 'machines', label: 'Machines' }, { id: 'bands', label: 'Bands' },
  { id: 'kettlebell', label: 'Kettlebell' }, { id: 'pullup_bar', label: 'Pull-up bar' }, { id: 'cardio', label: 'Cardio' },
];
const PHOTO_HINTS = {
  front: 'Face the camera, arms slightly away, full body in frame.',
  side: 'Stand side-on, natural posture, full body in frame.',
  back: 'Face away, relaxed shoulders, full body in frame.',
  face: 'Neutral expression, good light, hair off the face.',
};
const PHOTO_LABELS = { front: 'Front view', side: 'Side view', back: 'Back view', face: 'Face photo' };
const VIEWS = [
  { id: 'actual', label: 'Actual body', badge: 'Actual body · estimate' },
  { id: 'twin', label: 'Simulated twin', badge: 'Simulated twin · game projection' },
  { id: 'goal', label: 'Dream target', badge: 'Dream target · simulation' },
];

function n(v, d = 0) { return num(v, d); }
function signed(v, d = 1) { if (v == null) return '—'; const x = Number(v); return `${x > 0 ? '+' : ''}${n(x, d)}`; }
function safe(call, fallback = '') { try { return call(); } catch { return fallback; } }
function blobUrl(path) {
  return fetch(path, { headers: { Authorization: `Bearer ${getToken()}` }, credentials: 'include' })
    .then((res) => { if (!res.ok) throw new Error('Photo unavailable'); return res.blob(); })
    .then((b) => URL.createObjectURL(b));
}
function fmtMacro(v) { return v == null ? '—' : n(v, 0); }

export async function render(page, ctx) {
  let data = null;
  let avatar = null;
  let disposed = false;
  let viewMode = 'twin';
  let layerMode = 'surface';
  let autoRotate = true;
  let pendingCelebrate = false;
  let lastXp = null;
  let busyAction = null;
  const root = document.createElement('div');
  root.className = 'twin-page';
  page.replaceChildren(root);
  root.innerHTML = `<div class="card">${loadingHtml('Waking your Twin Studio…')}</div>`;

  function figureFor(mode) {
    if (!data) return {};
    if (mode === 'actual') return data.actual_body_state.figure || {};
    if (mode === 'goal') return data.comparison.goal.figure || {};
    return data.comparison.simulated.figure || {};
  }

  function stageParams(fig) {
    const g = data.game_evolution_state || {};
    const outfit = g.outfit || {};
    return {
      gender: fig.gender || fig.sex || 'neutral', heightCm: fig.height_cm, weightKg: fig.weight_kg,
      bodyFatPct: fig.body_fat_pct, muscleMassPct: fig.muscle_mass_pct, age: fig.age, build: fig.build,
      layer: layerMode, tier: g.rank?.id || 'bronze', aura: true,
      outfitColor: outfit.color, outfitAccent: outfit.accent, outfitTop: outfit.top !== false,
    };
  }

  let stageToken = 0;
  function mountStage() {
    stageToken += 1;
    const token = stageToken;
    avatar?.dispose?.();
    avatar = null;
    const host = root.querySelector('#twin-stage');
    if (!host) return;
    const fig = figureFor(viewMode);
    const view = VIEWS.find((v) => v.id === viewMode) || VIEWS[1];
    mountMiniAvatar3D(host, { ...stageParams(fig), autoRotate, badge: view.badge }).then((handle) => {
      if (disposed || token !== stageToken || !host.isConnected) { handle?.dispose?.(); return; }
      avatar = handle;
      if (pendingCelebrate) {
        pendingCelebrate = false;
        setTimeout(() => { if (!disposed && token === stageToken) avatar?.celebrate?.(); }, 650);
      }
    }).catch(() => {});
  }

  function syncStage() {
    const fig = figureFor(viewMode);
    const g = data.game_evolution_state || {};
    avatar?.update(stageParams(fig));
    root.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === viewMode));
    const badge = root.querySelector('#twin-stage .mini-3d-badge');
    if (badge) badge.textContent = (VIEWS.find((v) => v.id === viewMode) || VIEWS[1]).badge;
    const layerBtn = root.querySelector('[data-action="layer"]');
    if (layerBtn) layerBtn.classList.toggle('active', layerMode === 'composition');
    const autoBtn = root.querySelector('[data-action="auto"]');
    if (autoBtn) autoBtn.classList.toggle('active', autoRotate);
    root.querySelectorAll('[data-outfit]').forEach((b) => b.classList.toggle('active', b.dataset.outfit === g.outfit?.id));
  }

  async function load(initial = false) {
    if (initial) root.innerHTML = `<div class="card">${loadingHtml('Waking your Twin Studio…')}</div>`;
    try {
      const next = await api('/twin/overview');
      if (disposed) return;
      if (lastXp != null && next.game_evolution_state.xp > lastXp) {
        pendingCelebrate = true;
        toast('XP earned from real activity. Your simulated twin moved forward — your actual body state only changes with a new assessment.', 'success', 'Twin progress');
      }
      lastXp = next.game_evolution_state.xp;
      data = next;
      paint();
    } catch (err) {
      if (disposed) return;
      root.innerHTML = `<div class="card">${errorHtml(err?.message || 'Could not load Twin Studio right now.')}</div>`;
      bindRetry(root, () => { data = null; load(true); });
    }
  }

  function paint() {
    root.innerHTML = markup();
    mountStage();
  }

  // ------------------------------------------------------------------ markup
  function heroMarkup() {
    const a = data.actual_body_state, t = data.target_physique, g = data.game_evolution_state, comp = data.comparison;
    const rank = g.rank || { label: 'BRONZE', title: 'Foundation', color: '#C98A5B' };
    const assessed = a.status === 'assessed';
    const chips = [
      `<span class="twin-chip">${icon('camera', 14)} <strong>${assessed ? 'Actual baseline' : 'Profile baseline'}</strong> ${assessed ? fmtDate(a.captured_at) : 'no photos yet'}</span>`,
      `<span class="twin-chip">${icon('target', 14)} <strong>${t.selected ? esc(t.label) : 'Dream physique'}</strong> ${t.selected ? 'selected' : 'not chosen'}</span>`,
      `<span class="twin-chip">${icon('award', 14)} <strong>${esc(rank.label)}</strong> ${esc(rank.title)}</span>`,
      data.reassessment_due ? `<span class="twin-chip warn">${icon('refresh', 14)} <strong>Reassessment due</strong></span>` : `<span class="twin-chip">${icon('shield', 14)} <strong>Private photos</strong> encrypted access</span>`,
    ].join('');
    const cells = [
      { label: 'Actual', fig: comp.actual.figure, cls: 'actual' },
      { label: 'Simulated twin', fig: comp.simulated.figure, cls: 'sim' },
      { label: 'Dream target', fig: comp.goal.figure, cls: 'goal' },
    ].map((c) => `<div class="twin-cmp-cell ${c.cls}">
        <span>${c.label}</span>
        <strong>${n(c.fig?.weight_kg, 1)} kg</strong>
        <small>${n(c.fig?.body_fat_pct, 1)}% fat · ${n(c.fig?.muscle_mass_pct, 1)}% muscle</small>
      </div>`).join('');
    const g2 = data.game_evolution_state;
    const outfits = (g2.outfits || []).map((o) => `<button type="button" class="twin-swatch ${o.id === g2.outfit?.id ? 'active' : ''}" data-action="outfit" data-outfit="${esc(o.id)}" style="--sw:${esc(o.color)};--sw2:${esc(o.accent)}" title="${esc(o.label)} — ${esc(o.description)}" aria-label="Outfit: ${esc(o.label)}"><i></i></button>`).join('');
    return `<section class="twin-hero" style="--tier-color:${esc(rank.color)}">
      <div class="twin-hero-glow"></div>
      <div class="twin-hero-copy">
        <span class="eyebrow">Meta-fit Twin Studio</span>
        <h2>Your digital twin, <em>evolving with every real rep.</em></h2>
        <p>One interactive view for your actual body evidence, your dream physique and the simulated game layer. Ranks are earned through validated consistency — never assigned to a body type.</p>
        <div class="twin-hero-chips">${chips}</div>
        <div class="twin-hero-actions">
          <button type="button" class="btn btn-primary" data-action="assessment">${icon('camera', 16)} ${assessed ? 'New reassessment' : 'Start body assessment'}</button>
          <button type="button" class="btn btn-ghost" data-action="goal">${icon('target', 16)} ${t.selected ? 'Change dream physique' : 'Choose dream physique'}</button>
          <button type="button" class="btn btn-ghost" data-action="generator">${icon('sparkles', 16)} AI workout plan</button>
        </div>
        <div class="twin-comparison-strip">
          ${cells}
          <div class="twin-cmp-delta"><span>Sim Δ</span><strong>${signed(comp.delta?.weight_kg)} kg</strong><small>${signed(comp.delta?.body_fat_pct)}% fat · ${signed(comp.delta?.muscle_mass_pct)}% muscle</small></div>
        </div>
      </div>
      <div class="twin-stage-panel">
        <div class="twin-stage-head">
          <span class="twin-rank-badge">${icon('award', 15)} ${esc(rank.label)} · ${esc(rank.title)}</span>
          <span class="twin-live"><i></i> Interactive 3D twin</span>
        </div>
        <div class="twin-stage" id="twin-stage"></div>
        <div class="twin-view-tabs" role="tablist" aria-label="Twin layers">
          ${VIEWS.map((v) => `<button type="button" role="tab" class="${v.id === viewMode ? 'active' : ''}" data-action="view" data-view="${v.id}">${v.label}</button>`).join('')}
        </div>
        <div class="twin-stage-controls">
          <button type="button" class="twin-ctl" data-action="rotate" data-dir="-1" aria-label="Rotate left">${icon('rotate', 15)}</button>
          <button type="button" class="twin-ctl ${autoRotate ? 'active' : ''}" data-action="auto">${icon('play', 14)} Auto</button>
          <button type="button" class="twin-ctl" data-action="rotate" data-dir="1" aria-label="Rotate right">${icon('rotate', 15)}</button>
          <button type="button" class="twin-ctl" data-action="zoom" data-zoom="in" aria-label="Zoom in">${icon('plus', 15)}</button>
          <button type="button" class="twin-ctl" data-action="zoom" data-zoom="out" aria-label="Zoom out">${icon('minus', 15)}</button>
          <button type="button" class="twin-ctl ${layerMode === 'composition' ? 'active' : ''}" data-action="layer">${icon('layers', 15)} Layers</button>
          <button type="button" class="twin-ctl" data-action="reset">${icon('maximize', 15)} Reset</button>
        </div>
        <div class="twin-outfit-row">
          <div class="twin-outfit-current">${icon('body', 14)} <span>${esc(g2.outfit?.label || 'Studio Onyx')}</span><small>${esc(g2.outfit?.style || '')}</small></div>
          <div class="twin-outfits" role="group" aria-label="Clothing">${outfits}</div>
        </div>
        <p class="twin-stage-note">${icon('info', 13)} Clothes and camera are appearance-only. Body proportions are generated from assessment estimates and the game simulation — they are never manually editable.</p>
      </div>
    </section>`;
  }

  function rankMarkup() {
    const g = data.game_evolution_state;
    const rank = g.rank, next = g.next_rank;
    const pct = Math.max(0, Math.min(100, Number(rank.progress_pct) || 0));
    const ladder = (g.ranks || []).map((r) => {
      const reached = g.xp >= r.min_xp;
      const current = r.id === rank.id;
      return `<li class="twin-rank-step ${reached ? 'reached' : ''} ${current ? 'current' : ''}" style="--step:${esc(r.color)}">
        <span class="twin-rank-dot">${icon(reached ? (current ? 'sparkles' : 'check') : 'lock', 13)}</span>
        <div><strong>${esc(r.label)}</strong><small>${esc(r.title)} · ${n(r.min_xp)} XP</small></div>
      </li>`;
    }).join('');
    const maxCat = Math.max(1, ...(g.breakdown || []).map((b) => Number(b.xp) || 0));
    const breakdown = (g.breakdown || []).map((b) => `<div class="twin-bar-row">
        <span>${esc(b.label)}</span>
        <div class="twin-bar"><i style="width:${Math.max(2, Math.round((Number(b.xp) || 0) / maxCat * 100))}%"></i></div>
        <strong>${n(b.xp)}</strong>
      </div>`).join('');
    const events = (g.recent_events || []).slice(0, 5).map((e) => `<li><span class="twin-event-dot"></span><div><strong>${esc(e.reason || e.label || e.key)}</strong><small>${esc(e.label || e.category)} · ${fmtDate(e.date)}</small></div><em>+${n(e.xp)} XP</em></li>`).join('');
    return `<section class="card twin-card twin-rank-card">
      <div class="card-head"><div><span class="eyebrow">Server-validated progression</span><h3>${icon('award', 19)} Rank & XP</h3></div><span class="chip chip-plum">${n(g.xp)} XP</span></div>
      <div class="twin-rank-hero">
        <div class="twin-rank-medal" style="--tier-color:${esc(rank.color)}">${icon('award', 26)}</div>
        <div class="twin-rank-copy">
          <strong>${esc(rank.label)} <em>${esc(rank.title)}</em></strong>
          <p>${esc(rank.summary || '')}</p>
          <div class="twin-progress"><i style="width:${pct}%"></i></div>
          <div class="twin-progress-meta"><span>${n(rank.xp_into_rank)} / ${n(rank.xp_span)} XP in rank</span><span>${next ? `${n(next.xp_needed)} XP to ${esc(next.label)}` : 'Diamond reached'}</span></div>
        </div>
      </div>
      <ul class="twin-rank-ladder">${ladder}</ul>
      <details class="twin-breakdown" open><summary>Where your XP came from</summary><div class="twin-bars">${breakdown || '<p class="small muted">Log a workout, meal or assessment to start earning XP.</p>'}</div></details>
      ${events ? `<div class="twin-subhead">Recent XP activity</div><ul class="twin-events">${events}</ul>` : ''}
      <p class="twin-safety">${icon('shield', 14)} ${esc(g.safety_note || '')}</p>
      <p class="twin-tiny">${esc(g.ranked_note || '')}</p>
    </section>`;
  }

  function todayMarkup() {
    const d = data.daily, w = d.workout;
    let body;
    if (w) {
      const exercises = (w.exercises || []).slice(0, 5).map((e) => `<li><span>${esc(e.name)}</span><small>${n(e.sets)} × ${esc(String(e.reps))} · ${n(e.weight_kg, 1)} kg</small></li>`).join('');
      const more = (w.exercises || []).length > 5 ? `<li class="twin-more">+${w.exercises.length - 5} more exercises</li>` : '';
      body = `<div class="twin-today-head"><div><span class="eyebrow">${esc(w.date === todayISO() ? 'Today' : fmtDate(w.date))}</span><strong>${esc(w.name)}</strong><small>${esc(w.focus)} · ${n(w.duration_min)} min · ${esc(w.status_label || w.status)}</small></div><span class="twin-orb small">${icon('dumbbell', 20)}</span></div>
        <ul class="twin-ex-list">${exercises}${more}</ul>`;
    } else if (d.rest_day_today) {
      body = emptyState('Rest day', 'Recovery is part of the plan. Log a recovery check-in below to keep your streak honest.', 'moon');
    } else {
      body = emptyState('No session scheduled', 'Generate a personalised plan from your assessment, goal, equipment, time and recovery signals.', 'calendar', `<button type="button" class="btn btn-primary btn-sm" data-action="generator">${icon('sparkles', 15)} Generate plan</button>`);
    }
    const upcoming = (d.upcoming || []).filter((x) => x.date > todayISO() && x.status === 'planned').slice(0, 3).map((u) => `<li><span>${fmtDate(u.date)}</span><strong>${esc(u.name)}</strong><small>${n(u.duration_min)} min</small></li>`).join('');
    return `<section class="card twin-card twin-today-card">
      <div class="card-head"><div><span class="eyebrow">Today’s training</span><h3>${icon('dumbbell', 19)} Daily workout</h3></div><span class="chip ${w?.status === 'completed' ? 'chip-sage' : 'chip-ghost'}">${esc(w ? (w.status_label || w.status) : 'Open')}</span></div>
      ${body}
      ${upcoming ? `<div class="twin-subhead">Coming up</div><ul class="twin-upcoming">${upcoming}</ul>` : ''}
      <div class="twin-card-actions">
        <a class="btn btn-primary btn-sm" href="#/app/workouts">${icon('dumbbell', 15)} Open planner</a>
        <button type="button" class="btn btn-ghost btn-sm" data-action="generator">${icon('sparkles', 15)} Generate</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="review">${icon('eye', 15)} Review routine</button>
      </div>
    </section>`;
  }

  function nutritionMarkup() {
    const nt = data.nutrition; const today = nt.today || {}; const week = nt.week || {};
    const adh = Math.max(0, Math.min(100, Number(week.adherence_pct) || 0));
    const bars = [
      { label: 'Calories', val: today.calories, target: today.calorie_target, unit: 'kcal' },
      { label: 'Protein', val: today.protein_g, target: today.protein_target_g, unit: 'g' },
      { label: 'Water', val: today.water_ml, target: today.water_goal_ml, unit: 'ml' },
    ].map((m) => {
      const pct = m.target ? Math.min(100, Math.round((Number(m.val) || 0) / m.target * 100)) : 0;
      return `<div class="twin-macro"><div class="twin-macro-top"><span>${m.label}</span><strong>${n(m.val)} <small>/ ${n(m.target)} ${m.unit}</small></strong></div><div class="twin-bar"><i style="width:${pct}%"></i></div></div>`;
    }).join('');
    const rec = nt.recommended || { meals: [] };
    const meals = (rec.meals || []).map((m, i) => `<li class="twin-meal">
        <div><strong>${esc(m.name)}</strong><small>${esc(m.slot_label)} · ${n(m.calories)} kcal · ${fmtMacro(m.protein_g)}g protein</small></div>
        <button type="button" class="btn btn-ghost btn-xs" data-action="log-meal" data-index="${i}">${icon('plus', 13)} Log</button>
      </li>`).join('');
    return `<section class="card twin-card twin-nutrition-card">
      <div class="card-head"><div><span class="eyebrow">Coupled with training · ${esc(nt.today_day_type)} day</span><h3>${icon('apple', 19)} Nutrition & adherence</h3></div><button type="button" class="btn btn-ghost btn-sm" data-action="nutrition-prefs">${icon('sliders', 15)} Preferences</button></div>
      <div class="twin-adherence">
        <div class="twin-orb-ring" style="--pct:${adh}"><span><strong>${adh}%</strong><small>7-day adherence</small></span></div>
        <div class="twin-adherence-copy">
          <strong>${esc(week.label || 'Not enough logs yet')}</strong>
          <p>${esc(rec.goal_label || '')} · Suggested ${n(nt.suggested?.calorie_target)} kcal, ${n(nt.suggested?.protein_target_g)}g protein. Estimates only, never medical advice.</p>
          <small>${icon('info', 12)} Based on ${n(week.logged_days)} logged day${week.logged_days === 1 ? '' : 's'} in the last 7. Unlogged days are never treated as failure.</small>
        </div>
      </div>
      <div class="twin-macros">${bars}</div>
      <div class="twin-subhead">Recommended for today ${rec.note ? `<small>${esc(rec.note)}</small>` : ''}</div>
      ${meals ? `<ul class="twin-meals">${meals}</ul>` : '<p class="small muted">No meals available for these preferences yet.</p>'}
      <div class="twin-card-actions"><a class="btn btn-ghost btn-sm" href="#/app/nutrition">${icon('utensils', 15)} Open nutrition diary</a></div>
    </section>`;
  }

  function milestonesMarkup() {
    const m = data.milestones;
    const earned = (m.earned || []).map((a) => `<li class="twin-badge earned"><span class="twin-badge-icon">${icon(a.icon || 'award', 17)}</span><div><strong>${esc(a.label)}</strong><small>${esc(a.description)}${a.earned_at ? ` · ${fmtDate(a.earned_at)}` : ''}</small></div></li>`).join('');
    const upcoming = (m.upcoming || []).map((a) => `<li class="twin-badge"><span class="twin-badge-icon">${icon(a.icon || 'lock', 17)}</span><div><strong>${esc(a.label)}</strong><small>${esc(a.description)}</small></div></li>`).join('');
    const pct = Math.round((Number(m.earned_count) || 0) / Math.max(1, Number(m.total) || 1) * 100);
    return `<section class="card twin-card twin-miles-card">
      <div class="card-head"><div><span class="eyebrow">Milestones</span><h3>${icon('trophy', 19)} Achievements</h3></div><span class="chip chip-apricot">${n(m.earned_count)} / ${n(m.total)}</span></div>
      <div class="twin-progress"><i style="width:${pct}%"></i></div>
      <div class="twin-subhead">Earned</div>
      ${earned ? `<ul class="twin-badges">${earned}</ul>` : '<p class="small muted">Your first assessment, target and logged workout start filling this shelf.</p>'}
      ${upcoming ? `<div class="twin-subhead">Next up</div><ul class="twin-badges">${upcoming}</ul>` : ''}
    </section>`;
  }

  function compareMarkup() {
    const comp = data.comparison; const a = data.actual_body_state; const t = data.target_physique;
    const rows = [
      { label: 'Weight', key: 'weight_kg', unit: 'kg', d: 1 },
      { label: 'Body fat (estimate)', key: 'body_fat_pct', unit: '%', d: 1 },
      { label: 'Muscle mass (estimate)', key: 'muscle_mass_pct', unit: '%', d: 1 },
    ].map((r) => `<tr><th>${r.label}</th><td><strong>${n(comp.actual.figure?.[r.key], r.d)} ${r.unit}</strong></td><td>${n(comp.simulated.figure?.[r.key], r.d)} ${r.unit}</td><td>${n(comp.goal.figure?.[r.key], r.d)} ${r.unit}</td></tr>`).join('');
    const diff = (a.changes_since_baseline || []).filter((c) => Math.abs(Number(c.delta) || 0) >= 0.05).slice(0, 8).map((c) => `<li><span>${esc(c.label)}</span><strong class="${Number(c.delta) < 0 ? 'down' : Number(c.delta) > 0 ? 'up' : ''}">${signed(c.delta, 1)} ${esc(c.unit)}</strong><small>from ${n(c.previous, 1)} to ${n(c.current, 1)}</small></li>`).join('');
    const prev = (a.changes_since_previous || []).filter((c) => Math.abs(Number(c.delta) || 0) >= 0.05 && c.key === 'weight_kg');
    return `<section class="card twin-card twin-compare-card">
      <div class="card-head"><div><span class="eyebrow">Evidence, never illusion</span><h3>${icon('layers', 19)} Actual vs simulated</h3></div><button type="button" class="btn btn-ghost btn-sm" data-action="assessment">${icon('camera', 15)} ${a.status === 'assessed' ? 'Reassess' : 'Add baseline'}</button></div>
      <div class="twin-table-wrap"><table class="twin-table"><thead><tr><th>Metric</th><th>Actual</th><th>Simulated</th><th>Dream target</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="twin-evidence-notes">
        <p>${icon('shield', 14)} ${esc(comp.note || '')}</p>
        <p class="warn">${icon('info', 14)} ${esc(comp.simulation_disclaimer || '')}</p>
        <p class="muted">${icon('ruler', 14)} ${esc(a.evidence_note || '')}</p>
      </div>
      ${diff ? `<div class="twin-subhead">Since your baseline ${a.baseline?.date ? `(${fmtDate(a.baseline.date)})` : ''}</div><ul class="twin-diff">${diff}</ul>` : (a.status === 'assessed' ? '<p class="twin-tiny">Complete a later reassessment to see real change since baseline. A single assessment is a starting point, not proof of progress.</p>' : '')}
      ${prev.length ? `<p class="twin-tiny">Change since previous assessment: ${prev.map((c) => `${signed(c.delta, 1)} ${c.unit}`).join(', ')}.</p>` : ''}
      <div class="twin-card-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-action="goal">${icon('target', 15)} ${t.selected ? 'Change target' : 'Choose target'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="reference">${icon('image', 15)} Reference photo</button>
      </div>
    </section>`;
  }

  function recoveryMarkup() {
    const rec = data.recovery || {}; const today = rec.today; const ctx = rec.context || {};
    return `<section class="card twin-card twin-recovery-card">
      <div class="card-head"><div><span class="eyebrow">Recovery check-in</span><h3>${icon('moon', 19)} Sleep, rest & mobility</h3></div><span class="chip ${ctx.needs_extra_recovery ? 'chip-rose' : 'chip-ghost'}">${ctx.needs_extra_recovery ? 'Recover more' : 'Recovery OK'}</span></div>
      <p class="twin-card-lead">${esc(ctx.note || 'Sleep hours, rest days and mobility minutes shape your recovery XP and help the AI generator keep volume safe.')}</p>
      ${today ? `<div class="twin-recovery-today">${icon('checkCircle', 15)} <div><strong>Logged today</strong><small>${today.sleep_hours != null ? `${today.sleep_hours}h sleep · ` : ''}${today.mobility_min || 0} min mobility${today.rest_day ? ' · rest day' : ''}</small></div></div>` : ''}
      <form class="twin-recovery-form" data-form="recovery">
        <label class="field"><span class="field-label">Sleep hours</span><input class="input" type="number" name="sleep_hours" min="0" max="24" step="0.1" placeholder="e.g. 7.5" value="${today?.sleep_hours ?? ''}"></label>
        <label class="field"><span class="field-label">Mobility minutes</span><input class="input" type="number" name="mobility_min" min="0" max="300" step="5" placeholder="0" value="${today?.mobility_min ?? 0}"></label>
        <label class="twin-rest-toggle"><input type="checkbox" name="rest_day" ${today?.rest_day ? 'checked' : ''}><span>Rest day today</span></label>
        <label class="field twin-field-wide"><span class="field-label">Note (optional)</span><input class="input" type="text" name="note" maxlength="300" placeholder="Soreness, energy, anything useful" value="${esc(today?.note || '')}"></label>
        <button type="submit" class="btn btn-primary btn-sm">${icon('check', 15)} Save check-in</button>
      </form>
      <div class="twin-coach-tools">
        <button type="button" class="btn btn-ghost btn-sm" data-action="generator">${icon('sparkles', 15)} AI workout plan</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="review">${icon('eye', 15)} Review a routine</button>
      </div>
    </section>`;
  }

  function historyMarkup() {
    const a = data.actual_body_state; const items = data.assessments || [];
    const list = items.map((it) => `<li class="twin-history-item">
        <div class="twin-history-date"><strong>${fmtDate(it.date, { day: 'numeric', month: 'short', year: 'numeric' })}</strong><span class="chip ${it.kind === 'initial' ? 'chip-plum' : 'chip-sage'}">${it.kind === 'initial' ? 'Baseline' : 'Reassessment'}</span></div>
        <div class="twin-history-body">
          <p>${esc(it.summary || 'Stored body assessment')}</p>
          <small>${it.weight_kg != null ? `${n(it.weight_kg, 1)} kg · ` : ''}${it.body_fat_pct != null ? `${n(it.body_fat_pct, 1)}% fat (est.) · ` : ''}${n(it.photo_count)} private photo${it.photo_count === 1 ? '' : 's'} · confidence ${esc(it.confidence_label || 'Low')}</small>
        </div>
        <div class="twin-history-actions">
          ${it.photo_count ? `<button type="button" class="btn btn-ghost btn-xs" data-action="photos" data-id="${it.id}">${icon('eye', 13)} Photos</button>` : ''}
          <button type="button" class="btn btn-ghost btn-xs danger" data-action="delete-assessment" data-id="${it.id}">${icon('trash', 13)}</button>
        </div>
      </li>`).join('');
    return `<section class="card twin-card twin-history-card">
      <div class="card-head"><div><span class="eyebrow">Body evidence timeline</span><h3>${icon('camera', 19)} Assessments</h3></div><span class="chip chip-ghost">${n(items.length)} total</span></div>
      ${items.length ? `<ul class="twin-history">${list}</ul>` : emptyState('No photo baseline yet', 'A guided front, side, back and optional face photo set lets your twin start from real evidence — labelled as estimates, stored privately, deletable any time.', 'camera', `<button type="button" class="btn btn-primary btn-sm" data-action="assessment">${icon('camera', 15)} Start assessment</button>`)}
      ${a.baseline ? `<div class="twin-baseline-note">${icon('ruler', 14)} Baseline locked on ${fmtDate(a.baseline.date)}. Reassessment is suggested every ${n(a.reassessment_interval_days)} days — early reassessments are allowed but flagged as estimates.</div>` : ''}
      <p class="twin-tiny">${icon('lock', 13)} Assessment photos are stored privately outside public uploads and served only to your signed-in account. Deleting an assessment removes its files. Deleting your account removes everything.</p>
    </section>`;
  }

  function markup() {
    return `${heroMarkup()}
      <div class="twin-bento">
        ${rankMarkup()}
        ${todayMarkup()}
        ${nutritionMarkup()}
        ${compareMarkup()}
        ${milestonesMarkup()}
        ${recoveryMarkup()}
        ${historyMarkup()}
      </div>
      <p class="twin-footnote">${icon('info', 14)} ${esc(data.disclaimers?.not_medical || '')} Photos and the 3D twin cannot precisely measure body-fat percentage, muscle mass or internal composition — treat every number as an estimate.</p>`;
  }

  // ------------------------------------------------------------------ actions
  async function act(name, el) {
    if (name === 'assessment') return openAssessmentModal();
    if (name === 'goal') return openGoalModal();
    if (name === 'reference') return openReferenceModal();
    if (name === 'generator') return openGeneratorModal();
    if (name === 'review') return openReviewModal();
    if (name === 'nutrition-prefs') return openNutritionPrefsModal();
    if (name === 'photos') return openPhotosModal(Number(el.dataset.id));
    if (name === 'delete-assessment') {
      const ok = await confirmDialog({ title: 'Delete this assessment?', message: 'The assessment and its private photos will be permanently removed. Your previous assessment (if any) becomes the current actual body state.', confirmLabel: 'Delete assessment', tone: 'danger', iconName: 'trash' });
      if (!ok) return;
      try { await api(`/twin/assessments/${Number(el.dataset.id)}`, { method: 'DELETE' }); toast('Assessment and private photos deleted.', 'success'); await load(); }
      catch (err) { toast(err.message || 'Could not delete the assessment.', 'error'); }
      return;
    }
    if (name === 'log-meal') {
      if (busyAction) return; busyAction = 'meal';
      const meal = data.nutrition.recommended?.meals?.[Number(el.dataset.index)]; if (!meal) { busyAction = null; return; }
      setBusy(el, true, 'Logging');
      try {
        await api('/nutrition/meals', { method: 'POST', body: {
          date: todayISO(), meal_type: meal.slot === 'bedtime_snack' ? 'evening_snack' : meal.slot, name: meal.name,
          weight_g: 300, servings: 1, calories: meal.calories, protein_g: meal.protein_g, carbs_g: meal.carbs_g, fat_g: meal.fat_g,
          fiber_g: 0, ingredients: meal.ingredients || [], notes: 'Logged from Twin Studio suggestion', source: 'twin_suggestion', confidence: 0.6,
        } });
        toast(`${meal.name} logged to today’s diary.`, 'success');
        await load();
      } catch (err) { toast(err.message || 'Could not log that meal.', 'error'); setBusy(el, false); }
      busyAction = null; return;
    }
    if (name === 'view') { viewMode = el.dataset.view; if (avatar) syncStage(); else mountStage(); return; }
    if (name === 'layer') { layerMode = layerMode === 'composition' ? 'surface' : 'composition'; syncStage(); return; }
    if (name === 'auto') { autoRotate = !autoRotate; avatar?.setAuto?.(autoRotate); syncStage(); return; }
    if (name === 'reset') { avatar?.resetView?.(); return; }
    if (name === 'rotate') {
      // Fly between front and back views for quick full turn-arounds.
      const dir = Number(el.dataset.dir) || 1;
      const front = root.dataset.side !== 'back';
      const nextSide = dir > 0 ? (front ? 'back' : 'front') : (front ? 'back' : 'front');
      root.dataset.side = nextSide;
      avatar?.flyTo?.(nextSide, true);
      return;
    }
    if (name === 'zoom') { avatar?.zoom?.(el.dataset.zoom === 'in' ? 0.86 : 1.16); return; }
    if (name === 'outfit') {
      const id = el.dataset.outfit; if (!id || id === data.game_evolution_state.outfit?.id) return;
      const prev = data.game_evolution_state.outfit;
      const found = (data.game_evolution_state.outfits || []).find((o) => o.id === id);
      if (found) { data.game_evolution_state.outfit = found; syncStage(); }
      const row = root.querySelector('.twin-outfit-current');
      if (row && found) row.innerHTML = `${icon('body', 14)} <span>${esc(found.label)}</span><small>${esc(found.style || '')}</small>`;
      try { const res = await api('/twin/outfit', { method: 'PUT', body: { outfit: id } }); data.game_evolution_state.outfit = res.outfit; data.game_evolution_state.outfits = res.outfits; syncStage(); }
      catch (err) { if (prev) data.game_evolution_state.outfit = prev; syncStage(); toast(err.message || 'Could not save that outfit.', 'error'); }
    }
  }

  // ------------------------------------------------------------------ modals
  function openAssessmentModal() {
    const hasBaseline = data.onboarding?.has_assessment;
    const prof = state.profile || {};
    const last = data.actual_body_state || {};
    const kind = hasBaseline ? 'reassessment' : 'initial';
    const slotTile = (slot) => `<label class="twin-upload" data-slot="${slot}">
      <input type="file" accept="image/jpeg,image/png,image/webp" data-photo="${slot}" ${slot === 'face' ? '' : (slot === 'front' ? '' : '')}>
      <span class="twin-upload-preview" data-preview="${slot}">${icon('camera', 22)}</span>
      <strong>${PHOTO_LABELS[slot]}${slot === 'face' ? ' <em>optional</em>' : ''}</strong>
      <small>${PHOTO_HINTS[slot]}</small>
      <span class="twin-upload-cta">${icon('upload', 13)} Choose image</span>
    </label>`;
    const body = `<form class="twin-form" id="twin-assessment-form" novalidate>
      <div class="twin-modal-note">${icon('shield', 16)} <div><strong>${hasBaseline ? 'Reassessment' : 'Initial baseline'} · visual estimates only</strong><p>Photos and measurements cannot precisely determine body-fat percentage, muscle mass or internal composition. Everything is labelled as an estimate; nothing here is medical advice.</p></div></div>
      <div class="twin-upload-grid">${slotTile('front')}${slotTile('side')}${slotTile('back')}${slotTile('face')}</div>
      <div class="twin-form-grid">
        <label class="field"><span class="field-label">Height (cm)</span><input class="input" type="number" name="height_cm" min="120" max="230" step="0.1" value="${last.inputs?.height_cm ?? prof.height_cm ?? 175}"></label>
        <label class="field"><span class="field-label">Weight (kg) *</span><input class="input" type="number" name="weight_kg" min="30" max="350" step="0.1" value="${last.inputs?.weight_kg ?? prof.current_weight_kg ?? ''}" placeholder="e.g. 82.5"></label>
        <label class="field"><span class="field-label">Age</span><input class="input" type="number" name="age" min="13" max="110" value="${last.inputs?.age ?? prof.age ?? ''}"></label>
        <label class="field"><span class="field-label">Gender</span><select class="input" name="gender">${['male', 'female', 'non_binary', 'other', 'prefer_not_to_say'].map((g) => `<option value="${g}" ${((last.inputs?.gender || prof.gender) === g) ? 'selected' : ''}>${{ male: 'Male', female: 'Female', non_binary: 'Non-binary', other: 'Other', prefer_not_to_say: 'Prefer not to say' }[g]}</option>`).join('')}</select></label>
      </div>
      <div class="twin-subhead">Tape measurements (cm, optional)</div>
      <div class="twin-form-grid three">
        ${[['waist', 'Waist'], ['chest', 'Chest'], ['hips', 'Hips'], ['shoulders', 'Shoulders'], ['neck', 'Neck'], ['arms', 'Arm'], ['thighs', 'Thigh']].map(([k, l]) => `<label class="field"><span class="field-label">${l}</span><input class="input" type="number" name="${k}" min="10" max="250" step="0.1" value="${last.measurements?.[k] ?? ''}" placeholder="—"></label>`).join('')}
      </div>
      <label class="field"><span class="field-label">Note (optional)</span><input class="input" type="text" name="note" maxlength="400" placeholder="Context for future you — lighting, time of day, anything"></label>
      <label class="twin-consent"><input type="checkbox" name="consent" id="twin-consent"><span>I explicitly consent to Meta-fit analysing these photos on its server to estimate my body proportions and storing them privately for my account. I understand I can delete this assessment or my account at any time.</span></label>
      <p class="twin-form-error" id="twin-assessment-error" hidden></p>
    </form>`;
    const m = openModal({
      title: hasBaseline ? 'New body reassessment' : 'Guided body assessment', subtitle: 'Front, side and back are recommended; face is optional. Photos stay private.',
      size: 'modal-lg', body,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" id="twin-assessment-submit">${icon('shield', 16)} Analyse & save</button>`,
    });
    const previews = [];
    m.body.querySelectorAll('[data-photo]').forEach((input) => {
      input.addEventListener('change', () => {
        const file = input.files?.[0]; const slot = input.dataset.photo; const prev = m.body.querySelector(`[data-preview="${slot}"]`); const tile = input.closest('.twin-upload');
        if (!file) return;
        const url = URL.createObjectURL(file); previews.push(url);
        prev.innerHTML = `<img src="${url}" alt="${PHOTO_LABELS[slot]} preview">`; tile.classList.add('has-image');
      });
    });
    const errEl = m.body.querySelector('#twin-assessment-error');
    const submit = m.footer.querySelector('#twin-assessment-submit');
    submit.addEventListener('click', async () => {
      const form = m.body.querySelector('#twin-assessment-form');
      const fail = (msg) => { errEl.textContent = msg; errEl.hidden = false; errEl.scrollIntoView({ block: 'nearest' }); };
      if (!form.querySelector('#twin-consent').checked) return fail('Explicit consent is required before photos can be analysed or stored.');
      const files = {}; form.querySelectorAll('[data-photo]').forEach((i) => { if (i.files?.[0]) files[i.dataset.photo] = i.files[0]; });
      if (!Object.keys(files).length) return fail('Choose at least a front, side or back photo.');
      if (!files.front && !files.side && !files.back) return fail('A body photo (front, side or back) is required — a face photo alone is not enough.');
      const fd = new FormData();
      fd.append('kind', kind); fd.append('consent', 'true');
      ['height_cm', 'weight_kg', 'age', 'gender'].forEach((k) => { const v = form.elements[k]?.value?.trim(); if (v) fd.append(k, v); });
      const note = form.elements.note?.value?.trim(); if (note) fd.append('note', note);
      const measured = {};
      ['waist', 'chest', 'hips', 'shoulders', 'neck', 'arms', 'thighs'].forEach((k) => { const v = form.elements[k]?.value?.trim(); if (v) measured[k] = Number(v); });
      if (Object.keys(measured).length) fd.append('measured', JSON.stringify(measured));
      Object.entries(files).forEach(([slot, file]) => fd.append(slot, file, file.name || `${slot}.jpg`));
      setBusy(submit, true, 'Analysing…'); errEl.hidden = true;
      try {
        await api('/twin/assessments', { method: 'POST', form: fd });
        previews.forEach((u) => URL.revokeObjectURL(u));
        m.close(true);
        toast(hasBaseline ? 'Reassessment saved. Your actual body state updated from this new evidence.' : 'Baseline saved. Your twin now starts from your real assessment.', 'success');
        await load();
      } catch (err) { setBusy(submit, false); fail(err.message || 'Could not save the assessment.'); }
    });
    m.layer.addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]') || e.target.matches('[data-modal-backdrop]')) previews.forEach((u) => URL.revokeObjectURL(u)); });
  }

  function openGoalModal() {
    const options = data.target_physique.options || [];
    const current = data.target_physique.goal_type;
    let selected = current || 'athletic';
    const cards = options.map((o) => {
      const ts = o.target_state || {};
      return `<button type="button" class="twin-goal-option ${o.id === selected ? 'active' : ''}" data-goal="${esc(o.id)}">
        <span class="twin-goal-head"><strong>${esc(o.label)}</strong><em>${esc(o.tagline || '')}</em></span>
        <p>${esc(o.summary)}</p>
        <span class="twin-goal-meta">${esc(o.plan?.focus || '')} · ~${n(ts.weight_kg, 1)} kg · ${n(ts.body_fat_pct, 1)}% fat · ${n(ts.muscle_mass_pct, 1)}% muscle (estimate)</span>
        <span class="twin-goal-check">${icon('check', 14)}</span>
      </button>`;
    }).join('');
    const body = `<p class="twin-modal-lead">Pick the direction you are working toward. This sets your simulated dream target and shapes workout/nutrition suggestions — it never edits your actual body state. All targets are coaching estimates.</p>
      <div class="twin-goal-grid" id="twin-goal-grid">${cards}</div>
      <label class="field twin-custom-goal" id="twin-custom-wrap" hidden><span class="field-label">Describe your custom direction</span><textarea class="input" id="twin-custom-desc" rows="3" maxlength="600" placeholder="e.g. Strong and lean for climbing, visible definition without extreme bulk…">${esc(current === 'custom' ? (data.target_physique.description || '') : '')}</textarea></label>
      <p class="twin-form-error" id="twin-goal-error" hidden></p>
      <p class="twin-tiny">${icon('info', 13)} ${esc(data.target_physique.simulation_disclaimer || '')}</p>`;
    const m = openModal({
      title: 'Choose your dream physique', subtitle: 'Simulation target — not a guarantee or medical prescription.',
      size: 'modal-lg', body,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" id="twin-goal-save">${icon('target', 16)} Set dream physique</button>`,
    });
    const grid = m.body.querySelector('#twin-goal-grid'); const customWrap = m.body.querySelector('#twin-custom-wrap'); const desc = m.body.querySelector('#twin-custom-desc');
    const reflect = () => { grid.querySelectorAll('[data-goal]').forEach((b) => b.classList.toggle('active', b.dataset.goal === selected)); customWrap.hidden = selected !== 'custom'; };
    grid.addEventListener('click', (e) => { const btn = e.target.closest('[data-goal]'); if (!btn) return; selected = btn.dataset.goal; reflect(); });
    reflect();
    const errEl = m.body.querySelector('#twin-goal-error'); const save = m.footer.querySelector('#twin-goal-save');
    save.addEventListener('click', async () => {
      const err = (msg) => { errEl.textContent = msg; errEl.hidden = false; };
      if (selected === 'custom' && desc.value.trim().length < 3) return err('Describe your custom goal in a few words.');
      setBusy(save, true, 'Saving…'); errEl.hidden = true;
      try {
        await api('/twin/target', { method: 'PUT', body: { goal_type: selected, description: selected === 'custom' ? desc.value.trim() : null } });
        m.close(true); toast('Dream physique updated. Your simulated target and coaching suggestions now follow it.', 'success');
        await load();
      } catch (e) { setBusy(save, false); err(e.message || 'Could not save that choice.'); }
    });
  }

  function openReferenceModal() {
    const hp = data.target_physique.hasOwnProperty('reference_photo') ? data.target_physique.reference_photo : { present: false };
    let previewUrl = null; let newFile = null;
    const body = `<p class="twin-modal-lead">Optionally attach a reference photo of the physique direction you like. It is stored privately, used only for your own motivation, and is never analysed as medical data.</p>
      <div class="twin-ref-preview" id="twin-ref-preview">${hp.present ? loadingHtml('Loading private reference…') : emptyState('No reference photo', 'Add an image below or skip — your selected dream physique already drives the simulation.', 'image')}</div>
      <label class="field"><span class="field-label">Upload reference photo (JPG, PNG, WEBP · max 8 MB)</span><input class="input" type="file" id="twin-ref-file" accept="image/jpeg,image/png,image/webp"></label>
      <p class="twin-form-error" id="twin-ref-error" hidden></p>`;
    const m = openModal({
      title: 'Dream reference photo', subtitle: 'Private to your account. Deletable any time.', size: '', body,
      footer: `<button type="button" class="btn btn-danger-ghost" id="twin-ref-remove" ${hp.present ? '' : 'hidden'}>${icon('trash', 15)} Remove photo</button><span class="grow"></span><button type="button" class="btn btn-ghost" data-modal-close>Close</button><button type="button" class="btn btn-primary" id="twin-ref-save">${icon('upload', 15)} Upload</button>`,
    });
    const preview = m.body.querySelector('#twin-ref-preview'); const fileInput = m.body.querySelector('#twin-ref-file'); const errEl = m.body.querySelector('#twin-ref-error');
    const save = m.footer.querySelector('#twin-ref-save'); const remove = m.footer.querySelector('#twin-ref-remove');
    let existingUrl = null;
    if (hp.present) {
      blobUrl('/api/v1/twin/target/reference').then((u) => { existingUrl = u; if (preview.isConnected && !previewUrl) preview.innerHTML = `<img src="${u}" alt="Your reference photo">`; }).catch(() => { if (preview.isConnected) preview.innerHTML = emptyState('Reference unavailable', 'Try uploading it again.', 'image'); });
    }
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0]; if (!file) return; newFile = file;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(file); preview.innerHTML = `<img src="${previewUrl}" alt="Reference preview">`;
    });
    save.addEventListener('click', async () => {
      if (!newFile) { errEl.textContent = 'Choose an image to upload first.'; errEl.hidden = false; return; }
      const fd = new FormData(); fd.append('file', newFile, newFile.name || 'reference.jpg');
      setBusy(save, true, 'Uploading…'); errEl.hidden = true;
      try { await api('/twin/target/reference', { method: 'POST', form: fd }); m.close(true); toast('Reference photo saved privately.', 'success'); await load(); }
      catch (e) { setBusy(save, false); errEl.textContent = e.message || 'Could not upload that image.'; errEl.hidden = false; }
    });
    remove.addEventListener('click', async () => {
      setBusy(remove, true, 'Removing…');
      try { await api('/twin/target/reference', { method: 'DELETE' }); m.close(true); toast('Reference photo removed.', 'success'); await load(); }
      catch (e) { setBusy(remove, false); errEl.textContent = e.message || 'Could not remove the photo.'; errEl.hidden = false; }
    });
    m.layer.addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]') || e.target.matches('[data-modal-backdrop]')) { if (previewUrl) URL.revokeObjectURL(previewUrl); if (existingUrl) URL.revokeObjectURL(existingUrl); } });
  }

  function openGeneratorModal() {
    const prof = state.profile || {};
    const goalOptions = (data.target_physique.options || []).map((o) => `<option value="${esc(o.id)}" ${o.id === (data.target_physique.goal_type || 'athletic') ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    const equip = EQUIPMENT.map((e) => `<label class="twin-equip-chip"><input type="checkbox" name="equipment" value="${e.id}" checked><span>${esc(e.label)}</span></label>`).join('');
    const body = `<p class="twin-modal-lead">Your plan uses your assessment, dream goal, experience, equipment, session time, availability and recovery signals. Sessions are capped at 22 working sets with at least one rest day protected — nothing is marked complete until you actually finish it.</p>
      <div class="twin-form-grid three">
        <label class="field"><span class="field-label">Days per week</span><select class="input" name="days_per_week">${[2, 3, 4, 5, 6].map((d) => `<option value="${d}" ${d === (prof.training_frequency || 4) ? 'selected' : ''}>${d} days</option>`).join('')}</select></label>
        <label class="field"><span class="field-label">Session minutes</span><select class="input" name="session_minutes">${[30, 45, 60, 75].map((m) => `<option value="${m}" ${m === 45 ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>
        <label class="field"><span class="field-label">Experience</span><select class="input" name="experience">${['beginner', 'intermediate', 'advanced'].map((x) => `<option value="${x}" ${x === (prof.workout_experience || 'beginner') ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span class="field-label">Focus direction</span><select class="input" name="goal">${goalOptions}</select></label>
      <div class="field"><span class="field-label">Available equipment</span><div class="twin-equip-grid" id="twin-equip-grid">${equip}</div></div>
      <p class="twin-form-error" id="twin-gen-error" hidden></p>
      <div id="twin-gen-result"></div>`;
    const m = openModal({
      title: 'AI workout plan', subtitle: 'Personalised preview · you stay in control before saving',
      size: 'modal-lg', body,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Close</button><button type="button" class="btn btn-primary" id="twin-gen-run">${icon('sparkles', 16)} Generate preview</button>`,
    });
    const errEl = m.body.querySelector('#twin-gen-error'); const resultEl = m.body.querySelector('#twin-gen-result');
    const run = m.footer.querySelector('#twin-gen-run');
    const collect = () => ({
      days_per_week: Number(m.body.querySelector('[name="days_per_week"]').value),
      session_minutes: Number(m.body.querySelector('[name="session_minutes"]').value),
      experience: m.body.querySelector('[name="experience"]').value,
      goal: m.body.querySelector('[name="goal"]').value,
      equipment: [...m.body.querySelectorAll('[name="equipment"]:checked')].map((i) => i.value),
    });
    function renderResult(res) {
      const ctx = res.context || {}; const plan = res.plan || {};
      const days = (plan.days || []).map((d) => `<details class="twin-gen-day" ${d === plan.days[0] ? 'open' : ''}>
          <summary><span class="twin-gen-day-name"><strong>${esc(d.weekday)} · ${esc(d.name)}</strong><small>${n(d.duration_min)} min · ${n(d.estimated_sets)} sets · ${d.exercises.length} exercises</small></span><span class="chip chip-ghost">${esc(d.focus)}</span></summary>
          <ul class="twin-gen-ex">${d.exercises.map((e) => `<li><span>${esc(e.name)}<small>${esc(e.muscle_group || '')}${e.equipment ? ` · ${esc(e.equipment)}` : ''}</small></span><strong>${n(e.sets)} × ${esc(String(e.reps))}</strong><em>${n(e.rest_sec)}s rest</em></li>`).join('')}</ul>
          <p class="twin-tiny">${esc(d.notes || '')}</p>
        </details>`).join('');
      resultEl.innerHTML = `<div class="twin-gen-summary">
          <div class="twin-modal-note">${icon('sparkles', 16)} <div><strong>${esc(ctx.goal_summary || 'Your plan')} · ${n(ctx.days_per_week)} days/week · ${n(ctx.session_minutes)} min</strong><p>${esc(ctx.recovery?.note || '')} ${esc(plan.goal?.note || '')}</p></div></div>
          <div class="twin-gen-chips"><span class="chip chip-plum">${esc(ctx.experience)}</span><span class="chip chip-ghost">${esc((ctx.equipment || []).join(', '))}</span><span class="chip chip-ghost">${n(ctx.history?.completed_last_28_days)} sessions logged (28d)</span></div>
        </div>
        <div class="twin-gen-days">${days}</div>
        <p class="twin-safety">${icon('shield', 14)} ${esc(ctx.safety_note || '')}</p>
        <p class="twin-tiny">${esc(res.unverified_note || '')}</p>
        <div class="twin-gen-actions"><button type="button" class="btn btn-primary" id="twin-gen-save">${icon('calendar', 16)} Save ${plan.days?.length || 0} sessions to planner</button></div>`;
    }
    run.addEventListener('click', async () => {
      setBusy(run, true, 'Generating…'); errEl.hidden = true;
      try {
        const res = await api('/twin/workouts/generate', { method: 'POST', body: { ...collect(), save: false } });
        renderResult(res); resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        resultEl.querySelector('#twin-gen-save')?.addEventListener('click', async (ev) => {
          const btn = ev.currentTarget; setBusy(btn, true, 'Saving…');
          try { const saved = await api('/twin/workouts/generate', { method: 'POST', body: { ...collect(), save: true } });
            m.close(true); toast(`${saved.saved_count} planned sessions added. Complete them when you actually train to earn XP.`, 'success'); await load();
          } catch (e) { setBusy(btn, false); errEl.textContent = e.message || 'Could not save the plan.'; errEl.hidden = false; }
        });
      } catch (e) { errEl.textContent = e.message || 'Could not generate a plan.'; errEl.hidden = false; }
      setBusy(run, false);
    });
  }

  async function openReviewModal() {
    const body = `<p class="twin-modal-lead">Pick one of your saved workouts. Meta-fit reviews volume, balance, rest and safety — advisory only. Your routine stays exactly as you wrote it until you choose to edit it.</p>
      <div id="twin-review-body">${loadingHtml('Loading your saved workouts…')}</div>`;
    const m = openModal({ title: 'Review my routine', subtitle: 'Advisory coaching review — you keep full control', size: 'modal-lg', body, footer: `<button type="button" class="btn btn-ghost" data-modal-close>Close</button>` });
    const host = m.body.querySelector('#twin-review-body');
    try {
      const res = await api(`/workouts?start=${todayISO()}&end=${todayISO()}`);
      const day = res.items || [];
      let list = day;
      if (!list.length) {
        const wide = await api(`/workouts?start=${new Date(Date.now() - 28 * 864e5).toISOString().slice(0, 10)}&end=${new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10)}`);
        list = (wide.items || []).filter((w) => (w.exercises || []).length);
      }
      if (!list.length) { host.innerHTML = emptyState('No saved routines yet', 'Build a workout in the planner (or generate one here) and come back to review it.', 'dumbbell') + `<div class="twin-card-actions"><a class="btn btn-primary btn-sm" href="#/app/workouts">${icon('dumbbell', 15)} Open planner</a></div>`; return; }
      host.innerHTML = `<label class="field"><span class="field-label">Choose a workout</span><select class="input" id="twin-review-select">${list.map((w) => `<option value="${w.id}">${fmtDate(w.date)} · ${esc(w.name)} · ${n(w.exercises?.length)} exercises</option>`).join('')}</select></label>
        <div id="twin-review-result"></div>`;
      const sel = host.querySelector('#twin-review-select'); const out = host.querySelector('#twin-review-result');
      const runReview = async () => {
        const w = list.find((x) => String(x.id) === sel.value); if (!w) return;
        out.innerHTML = loadingHtml('Reviewing volume, balance and safety…');
        try {
          const r = await api('/twin/workouts/review', { method: 'POST', body: { name: w.name, focus: w.focus, duration_min: w.duration_min, exercises: w.exercises || [] } });
          const tone = r.score >= 74 ? 'good' : r.score >= 55 ? 'warn' : 'bad';
          out.innerHTML = `<div class="twin-review-score ${tone}"><div class="twin-review-num"><strong>${r.score}</strong><small>/ 100</small></div><div><strong>${esc(r.grade)}</strong><p>${esc(r.summary)}</p></div></div>
            <div class="twin-review-stats"><span>${n(r.estimated?.total_sets)} working sets</span><span>~${n(r.estimated?.est_minutes)} min</span><span>Push ${n(r.estimated?.push_sets)} · Pull ${n(r.estimated?.pull_sets)} · Legs ${n(r.estimated?.leg_sets)}</span></div>
            ${(r.warnings || []).length ? `<div class="twin-subhead">Safety & balance flags</div><ul class="twin-review-list warn">${r.warnings.map((x) => `<li><strong>${esc(x.title)}</strong><small>${esc(x.detail)}</small></li>`).join('')}</ul>` : ''}
            ${(r.strengths || []).length ? `<div class="twin-subhead">What works well</div><ul class="twin-review-list good">${r.strengths.map((x) => `<li><strong>${esc(x.title)}</strong><small>${esc(x.detail)}</small></li>`).join('')}</ul>` : ''}
            ${(r.suggestions || []).length ? `<div class="twin-subhead">Suggestions (optional)</div><ul class="twin-review-list">${r.suggestions.map((x) => `<li><strong>${esc(x.title)}</strong><small>${esc(x.detail)}</small></li>`).join('')}</ul>` : ''}
            <p class="twin-safety">${icon('shield', 14)} ${esc(r.notice || '')}</p>`;
        } catch (e) { out.innerHTML = `<p class="twin-form-error">${esc(e.message || 'Could not review that workout.')}</p>`; }
      };
      sel.addEventListener('change', runReview); runReview();
    } catch (e) { host.innerHTML = `<p class="twin-form-error">${esc(e.message || 'Could not load workouts.')}</p>`; }
  }

  function openNutritionPrefsModal() {
    const p = data.nutrition.preference || {}; const styles = data.nutrition.diet_styles || [];
    const body = `<p class="twin-modal-lead">Preferences shape meal suggestions and your recommended calorie/protein targets. Targets stay safely floored and are coaching estimates — not medical prescriptions.</p>
      <div class="twin-form-grid">
        <label class="field"><span class="field-label">Diet style</span><select class="input" name="diet_style">${styles.map((s) => `<option value="${esc(s.id)}" ${s.id === (p.diet_style || 'balanced') ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</select></label>
        <label class="field"><span class="field-label">Meals per day</span><select class="input" name="meals_per_day">${[2, 3, 4, 5, 6].map((x) => `<option value="${x}" ${x === (p.meals_per_day || 3) ? 'selected' : ''}>${x} meals</option>`).join('')}</select></label>
      </div>
      <label class="field"><span class="field-label">Allergies / avoid (comma separated)</span><input class="input" type="text" name="allergies" value="${esc(p.allergies || '')}" placeholder="e.g. dairy, nuts, shellfish"></label>
      <label class="field"><span class="field-label">Disliked foods (comma separated)</span><input class="input" type="text" name="disliked_foods" value="${esc(p.disliked_foods || '')}" placeholder="e.g. mushrooms, tofu"></label>
      <label class="field"><span class="field-label">Notes</span><input class="input" type="text" name="notes" maxlength="400" value="${esc(p.notes || '')}" placeholder="Anything else your meal suggestions should respect"></label>
      <p class="twin-form-error" id="twin-nut-err" hidden></p>`;
    const m = openModal({
      title: 'Nutrition preferences', subtitle: 'Coupled with your training days and recovery', size: '', body,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" id="twin-nut-save">${icon('check', 16)} Save preferences</button>`,
    });
    const save = m.footer.querySelector('#twin-nut-save'); const errEl = m.body.querySelector('#twin-nut-err');
    save.addEventListener('click', async () => {
      const val = (name) => m.body.querySelector(`[name="${name}"]`).value.trim();
      setBusy(save, true, 'Saving…'); errEl.hidden = true;
      try {
        await api('/twin/nutrition/preferences', { method: 'PUT', body: { diet_style: val('diet_style'), meals_per_day: Number(val('meals_per_day')), allergies: val('allergies'), disliked_foods: val('disliked_foods'), notes: val('notes') } });
        m.close(true); toast('Nutrition preferences saved and meal suggestions refreshed.', 'success'); await load();
      } catch (e) { setBusy(save, false); errEl.textContent = e.message || 'Could not save preferences.'; errEl.hidden = false; }
    });
  }

  async function openPhotosModal(id) {
    const body = `<p class="twin-modal-lead">Private assessment photos for this entry. They load only for your signed-in account and are never placed in public uploads.</p><div class="twin-photo-grid" id="twin-photo-grid">${loadingHtml('Loading private photos…')}</div>`;
    const m = openModal({ title: 'Assessment photos', subtitle: fmtDate(new Date().toISOString()), size: 'modal-lg', body, footer: `<button type="button" class="btn btn-ghost" data-modal-close>Close</button>` });
    const grid = m.body.querySelector('#twin-photo-grid'); const urls = [];
    const item = (data.assessments || []).find((x) => x.id === id);
    try {
      const detail = await api(`/twin/assessments/${id}`);
      const slots = Object.entries(detail.photo_slots || {});
      if (!slots.length) { grid.innerHTML = emptyState('No photos stored', 'This assessment was saved from measurements without photos.', 'image'); return; }
      grid.innerHTML = '';
      await Promise.all(slots.map(async ([slot, photo]) => {
        const tile = document.createElement('figure'); tile.className = 'twin-photo-tile';
        tile.innerHTML = `<div class="twin-photo-load">${loadingHtml('Loading…')}</div><figcaption>${esc(photo.label || PHOTO_LABELS[slot] || slot)}</figcaption>`;
        grid.appendChild(tile);
        try { const u = await blobUrl(`/api/v1/twin/assessments/${id}/photos/${slot}`); urls.push(u); tile.querySelector('.twin-photo-load').innerHTML = `<img src="${u}" alt="${esc(photo.label || slot)}">`; }
        catch { tile.querySelector('.twin-photo-load').innerHTML = '<small class="muted">Photo unavailable</small>'; }
      }));
    } catch (e) { grid.innerHTML = `<p class="twin-form-error">${esc(e.message || 'Could not load assessment photos.')}</p>`; }
    m.layer.addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]') || e.target.matches('[data-modal-backdrop]')) urls.forEach((u) => URL.revokeObjectURL(u)); });
    void item;
  }

  // ------------------------------------------------------------------ events
  const onClick = (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || !root.contains(btn)) return;
    act(btn.dataset.action, btn).catch((err) => toast(err.message || 'Action failed.', 'error'));
  };
  const onSubmit = async (e) => {
    const form = e.target.closest('[data-form="recovery"]');
    if (!form) return;
    e.preventDefault();
    const btn = form.querySelector('button[type="submit"]');
    setBusy(btn, true, 'Saving…');
    try {
      const dataObj = {
        sleep_hours: form.elements.sleep_hours.value === '' ? null : Number(form.elements.sleep_hours.value),
        mobility_min: form.elements.mobility_min.value === '' ? 0 : Number(form.elements.mobility_min.value),
        rest_day: form.elements.rest_day.checked,
        note: form.elements.note.value.trim() || null,
      };
      await api('/twin/recovery', { method: 'POST', body: dataObj });
      toast('Recovery check-in saved.', 'success');
      await load();
    } catch (err) { setBusy(btn, false); toast(err.message || 'Could not save recovery.', 'error'); }
  };
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);

  await load(true);

  return () => {
    disposed = true;
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
    avatar?.dispose?.();
    avatar = null;
  };
}
