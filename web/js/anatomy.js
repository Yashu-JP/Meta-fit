// Body anatomy: detailed anatomical figures (male & female, front & back),
// training load / recovery heat overlay, body-composition layer, muscle library
// and training notes. Everything shown comes from the API and your own profile.
import { api, escapeHtml, num, fmtDate, formatWeight, toast, setBusy } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry, emptyState, debounce } from './ui.js';
import { mixColor, heatPalette, detailPanelHtml } from './anatomyui.js';
import { createAnatomyViewer } from './anatomyviewer.js';
import { BODYFAT_BANDS, bodyFatBand } from './anatomyfigure.js';

const LAYERS = [
  { key: 'muscles', label: 'Muscles', iconName: 'body' },
  { key: 'composition', label: 'Body fat', iconName: 'scale' },
  { key: 'core', label: 'Deep core', iconName: 'layers' },
  { key: 'tendons', label: 'Tendons', iconName: 'pulse' },
  { key: 'surface', label: 'Surface', iconName: 'user' },
  { key: 'skeleton', label: 'Skeleton', iconName: 'grid' },
];

const LAYER_LABELS = {
  muscles: 'Muscle layer',
  composition: 'Body-fat layer',
  core: 'Deep core layer',
  tendons: 'Tendons layer',
  surface: 'Surface layer',
  skeleton: 'Skeleton layer',
};

const LAYER_NOTES = {
  composition: 'Atlas body-fat reference plate matched to your body-fat percentage',
  core: 'Deep core plate \u2014 ribs, spine and deep stabilisers',
  tendons: 'Tendons and aponeuroses plate over the superficial muscles',
  surface: 'Full surface shell plate from the anatomy atlas',
  skeleton: 'Skeletal reference plate from the anatomy atlas',
};

export async function render(page, ctx) {
  const s = {
    anat: null, analytics: null, profile: null, composition: null, loading: true, error: '',
    gender: 'male', region: 'all', query: '', selectedId: null, detailTab: 'overview',
    view: 'front', layer: 'muscles', heatMode: 'load', hoverId: null, fatBand: null,
    detail: null, exercises: [], detailLoading: false, exercisesLoading: false,
    detailCache: new Map(), exerciseCache: new Map(),
    loadMap: new Map(), recMap: new Map(),
    itemsById: new Map(), regionsById: new Map(),
    disposed: false,
  };
  let viewer = null;
  page.innerHTML = `<div id="anatomy-root"></div>`;
  const root = page.querySelector('#anatomy-root');

  const itemOf = (id) => s.itemsById.get(id) || null;
  const regionName = (id) => s.regionsById.get(id)?.label || id;

  function buildMaps() {
    const a = s.analytics || {};
    s.loadMap = new Map();
    s.recMap = new Map();
    for (const g of a.muscle_frequency || []) {
      for (const id of g.anatomy_ids || []) {
        const cur = s.loadMap.get(id);
        if (!cur || (g.sets || 0) > (cur.sets || 0)) {
          s.loadMap.set(id, { sets: g.sets || 0, percent: g.percent || 0, last_trained: g.last_trained || null, group: g.group });
        }
      }
    }
    for (const m of a.recovery?.muscles || []) {
      for (const id of m.anatomy_ids || []) {
        const cur = s.recMap.get(id);
        if (!cur || (m.recovery_pct ?? 101) < (cur.recovery_pct ?? 101)) {
          s.recMap.set(id, { recovery_pct: m.recovery_pct ?? null, status: m.status || null, last_trained: m.last_trained || null });
        }
      }
    }
  }

  function heatColor(id) {
    if (s.layer !== 'muscles') return '#E3B49C';
    if (s.heatMode === 'recovery') {
      const r = s.recMap.get(id);
      return r && r.recovery_pct != null ? mixColor('recovery', r.recovery_pct) : mixColor('load', 0);
    }
    const l = s.loadMap.get(id);
    return mixColor('load', l ? l.percent : 0);
  }

  function heatOpacity(id) {
    if (s.layer !== 'muscles') return 0;
    if (s.heatMode === 'recovery') {
      const r = s.recMap.get(id);
      return r && r.recovery_pct != null ? 0.52 : 0;
    }
    const l = s.loadMap.get(id);
    return l && (l.sets || l.percent) ? 0.56 : 0;
  }

  function currentFatBand() {
    const pct = s.composition?.body_fat_pct;
    return s.fatBand != null ? s.fatBand : bodyFatBand(s.gender, pct);
  }

  function regionView(regionId) {
    const members = (s.anat?.items || []).filter((m) => m.region === regionId);
    let sets = 0; let percent = 0; let last = null; let recPct = null; let recStatus = null;
    for (const m of members) {
      const l = s.loadMap.get(m.id);
      if (l) {
        if ((l.sets || 0) > sets) sets = l.sets;
        if ((l.percent || 0) > percent) percent = l.percent;
        if (l.last_trained && (!last || l.last_trained > last)) last = l.last_trained;
      }
      const r = s.recMap.get(m.id);
      if (r && r.recovery_pct != null && (recPct == null || r.recovery_pct < recPct)) { recPct = r.recovery_pct; recStatus = r.status; }
    }
    const full = regionName(regionId);
    const short = full.replace('Lower Legs', 'Calves').replace('Head & Neck', 'Neck');
    if (s.heatMode === 'recovery') {
      return {
        label: short, regionName: full, hasData: recPct != null,
        sub: recPct != null ? `${Math.round(recPct)}% recovered${recStatus ? ` \u00b7 ${recStatus}` : ''}` : 'No recent training',
        color: recPct != null ? mixColor('recovery', recPct) : mixColor('load', 0),
      };
    }
    return {
      label: short, regionName: full, hasData: sets > 0,
      sub: sets > 0 ? `${num(sets)} sets${last ? ` \u00b7 ${fmtDate(last, { day: 'numeric', month: 'short' })}` : ''}` : 'No sets logged',
      color: sets > 0 ? mixColor('load', percent) : mixColor('load', 0),
    };
  }

  function filteredItems() {
    const items = s.anat?.items || [];
    const q = s.query.trim().toLowerCase();
    return items.filter((m) => {
      if (s.region !== 'all' && m.region !== s.region) return false;
      if (!q) return true;
      return `${m.name} ${m.short_name || ''} ${m.region_label || ''} ${m.primary_function || ''} ${(m.recommended_exercises || []).join(' ')}`.toLowerCase().includes(q);
    });
  }

  function stageStats() {
    const a = s.analytics || {};
    const groups = a.muscle_frequency || [];
    const hasData = Boolean(a.has_data);
    const hit = groups.filter((g) => (g.sets || 0) > 0).length;
    const top = [...groups].sort((x, y) => (y.sets || 0) - (x.sets || 0))[0];
    const summary = a.summary || {};
    const rec = a.recovery || {};
    const recMuscles = rec.muscles || [];
    const recovering = recMuscles.filter((m) => m.status === 'Recovering');
    const recVals = recMuscles.map((m) => m.recovery_pct).filter((v) => v != null);
    const avgRec = recVals.length ? Math.round(recVals.reduce((x, y) => x + y, 0) / recVals.length) : null;
    const untrained = (s.anat?.regions || []).filter((r) => !(s.anat?.items || []).some((m) => m.region === r.id && (s.loadMap.get(m.id)?.sets || 0) > 0));
    return [
      { icon: 'dumbbell', tone: 'plum', label: 'Groups trained', value: hasData ? String(hit) : '\u2014', unit: hasData ? `of ${groups.length}` : '', note: hasData ? `${num(summary.total_sessions || 0)} sessions \u00b7 ${a.range_days || 90}-day window` : 'No completed workouts in this window yet.' },
      { icon: 'flame', tone: 'apricot', label: 'Top loaded', value: hasData && top ? top.group : '\u2014', note: hasData && top ? `${num(top.sets)} sets \u00b7 ${num(top.percent)}% of peak volume` : 'Complete a workout to see where your volume sits.' },
      { icon: 'pulse', tone: 'sage', label: 'Recovery', value: hasData ? (rec.status || '\u2014') : '\u2014', note: hasData ? (recovering.length ? `${recovering.length} group${recovering.length === 1 ? '' : 's'} recovering${avgRec != null ? ` \u00b7 avg ${avgRec}%` : ''}` : 'No groups flagged as recovering.') : 'Recovery signals appear after training.' },
      { icon: 'target', tone: 'rose', label: 'Coverage gap', value: hasData ? (untrained.length ? untrained.slice(0, 2).map((r) => r.short).join(', ') : 'Full coverage') : '\u2014', note: hasData ? (untrained.length ? `${untrained.length} region${untrained.length === 1 ? '' : 's'} with no logged sets` : 'Every region has logged sets.') : 'Muscles with no recent sets will be highlighted here.' },
    ];
  }

  function calloutCard(t) {
    return `<div class="anatomy-callout tone-${t.tone}">
      <div class="ac-top"><small>${escapeHtml(t.label)}</small><span class="ac-icon">${icon(t.icon, 15)}</span></div>
      <strong>${escapeHtml(String(t.value))}${t.unit ? `<span>${escapeHtml(t.unit)}</span>` : ''}</strong>
      <p>${escapeHtml(t.note)}</p>
    </div>`;
  }

  function legendHtml() {
    if (s.layer === 'composition') {
      const band = currentFatBand();
      return `<span class="muted small">Reference silhouette \u00b7 ${s.gender === 'female' ? 'female' : 'male'} \u00b7 ~${band}% body fat${s.fatBand == null && s.composition?.body_fat_pct != null ? ` (matched to your ${num(s.composition.body_fat_pct, 1)}%)` : ''}</span>`;
    }
    if (s.layer !== 'muscles') return `<span class="muted small">${escapeHtml(LAYER_NOTES[s.layer] || '')}</span>`;
    return `<span>${s.heatMode === 'recovery' ? 'Needs rest' : 'Untrained'}</span><i style="background:linear-gradient(90deg, ${heatPalette(s.heatMode).join(', ')})"></i><span>${s.heatMode === 'recovery' ? 'Recovered' : 'Peak volume'}</span>`;
  }

  function fatBandsHtml(c) {
    const g = s.gender === 'female' ? 'female' : 'male';
    const view = s.view === 'back' ? 'back' : 'front';
    const bands = BODYFAT_BANDS[g];
    const auto = bodyFatBand(g, c.body_fat_pct);
    const active = currentFatBand();
    return `<div class="anatomy-fat-bands">
      <div class="afb-head">
        <span class="eyebrow">Body-fat reference silhouettes \u00b7 ${view === 'back' ? 'posterior' : 'anterior'} ${g} atlas</span>
        ${s.fatBand != null ? `<button class="chip chip-ghost afb-auto" type="button" data-fat-band="auto">${icon('target', 12)} Match my body fat</button>` : `<span class="chip chip-sage">${icon('check', 12)} Matched to you${c.body_fat_pct != null ? ` (${num(c.body_fat_pct, 1)}%)` : ''}</span>`}
      </div>
      <div class="afb-strip" role="group" aria-label="Preview body-fat reference silhouettes">
        ${bands.map((b) => `<button class="afb-card ${Number(active) === b ? 'active' : ''}" type="button" data-fat-band="${b}" aria-pressed="${Number(active) === b}" title="Preview ${b}% body-fat reference">
          <img src="assets/anatomy/bodyfat-${g}-${view}-${b}.webp" alt="" loading="lazy" draggable="false">
          <span>${b}%${auto === b ? '<em>you</em>' : ''}</span>
        </button>`).join('')}
      </div>
    </div>`;
  }

  function compositionPanelHtml() {
    const c = s.composition;
    const p = s.profile || {};
    const imperial = p.units === 'imperial';
    const fatUnit = imperial ? 'lb' : 'kg';
    const toMass = (kg) => (kg == null ? '\u2014' : imperial ? `${num(kg * 2.2046226218, 1)} lb` : `${num(kg, 1)} kg`);
    if (!c) {
      return `<div class="anatomy-comp-empty">${icon('info', 16)}<span>Add your height, weight, age and sex in Profile &amp; Settings to see body composition on the figure.</span><a class="btn btn-soft btn-sm" href="#/app/settings">Open settings</a></div>`;
    }
    const srcLabel = c.body_fat_source === 'measured' ? 'Measured' : c.body_fat_source === 'estimated' ? 'Estimated from BMI, age & sex' : 'Not available';
    const range = c.body_fat_ideal_range ? `${c.body_fat_ideal_range[0]}\u2013${c.body_fat_ideal_range[1]}%` : '\u2014';
    return `${fatBandsHtml(c)}
    <div class="anatomy-comp-grid">
      <div class="comp-metric comp-primary"><small>Body fat</small><strong>${c.body_fat_pct != null ? `${num(c.body_fat_pct, 1)}%` : '\u2014'}</strong><span>${escapeHtml(srcLabel)}${c.body_fat_category ? ` \u00b7 ${escapeHtml(c.body_fat_category)}` : ''}</span></div>
      <div class="comp-metric"><small>Fat mass</small><strong>${toMass(c.fat_mass_kg)}</strong><span>${fatUnit} stored as fat</span></div>
      <div class="comp-metric"><small>Lean mass</small><strong>${toMass(c.lean_mass_kg)}</strong><span>muscle, bone, water</span></div>
      <div class="comp-metric"><small>BMI</small><strong>${num(c.bmi, 1)}</strong><span>${escapeHtml(c.bmi_category || '\u2014')}</span></div>
      <div class="comp-metric"><small>BMR estimate</small><strong>${num(c.bmr_estimate)} kcal</strong><span>at rest per day</span></div>
      <div class="comp-metric"><small>Reference range</small><strong>${range}</strong><span>common fitness range</span></div>
    </div>
    <div class="anatomy-comp-foot">
      <form class="anatomy-fat-form" id="anatomy-fat-form" novalidate>
        <label class="field"><span class="field-label">Measured body fat % <em class="optional">optional</em></span><input class="input" id="anatomy-fat-input" name="body_fat_pct" type="number" min="3" max="70" step="0.1" placeholder="e.g. 18.5" value="${p.body_fat_pct ?? ''}"></label>
        <button class="btn btn-primary btn-sm" type="submit" data-save-fat>${icon('check', 14)} Update figure</button>
        ${p.body_fat_pct != null ? `<button class="btn btn-ghost btn-sm" type="button" data-clear-fat>Use estimate</button>` : ''}
      </form>
      <p class="anatomy-comp-note">${icon('info', 13)} ${escapeHtml(c.note || '')}</p>
    </div>`;
  }

  function stageHtml(stats, hasData) {
    return `<section class="card anatomy-stage-card">
      <div class="anatomy-stage-top">
        <div class="ast-title">
          <span class="eyebrow">Anatomical body map</span>
          <h3 id="anatomy-view-title">${s.gender === 'female' ? 'Female' : 'Male'} \u00b7 ${s.view === 'back' ? 'posterior' : 'anterior'} view<span class="ast-dot">\u00b7</span><span class="muted">${LAYER_LABELS[s.layer] || 'Muscle layer'}</span></h3>
        </div>
        <div class="anatomy-toolbar">
          <div class="segmented anatomy-seg" role="tablist" aria-label="Body model">
            <button class="seg-btn ${s.gender === 'male' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.gender === 'male'}" data-gender="male">${icon('user', 14)} Male</button>
            <button class="seg-btn ${s.gender === 'female' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.gender === 'female'}" data-gender="female">${icon('user', 14)} Female</button>
          </div>
          <div class="segmented anatomy-seg" role="tablist" aria-label="Body view">
            <button class="seg-btn ${s.view === 'front' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.view === 'front'}" data-view="front">${icon('body', 14)} Front</button>
            <button class="seg-btn ${s.view === 'back' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.view === 'back'}" data-view="back">${icon('rotate', 14)} Back</button>
          </div>
          <button class="tool-btn" type="button" data-reset title="Reset view and filters">${icon('refresh', 15)} <span>Reset</span></button>
        </div>
      </div>
      <div class="anatomy-stage">
        <div class="anatomy-callouts anatomy-callouts-left">${stats.slice(0, 2).map(calloutCard).join('')}</div>
        <div class="anatomy-canvas-wrap">
          <div class="anatomy-stage-halo" aria-hidden="true"></div>
          <div class="anatomy-zoom-layer" id="anatomy-zoom-layer">
            <div class="anatomy-figure-host" id="anatomy-figure-host"></div>
            <div class="anatomy-hotspots" id="anatomy-hotspots"></div>
          </div>
          <div class="anatomy-zoom">
            <button type="button" data-zoom="in" aria-label="Zoom in">${icon('plus', 16)}</button>
            <button type="button" data-zoom="out" aria-label="Zoom out">${icon('minus', 16)}</button>
            <button type="button" data-zoom="reset" aria-label="Reset zoom">${icon('maximize', 15)}</button>
          </div>
          ${hasData ? '' : `<div class="anatomy-empty-hint">${icon('info', 14)} <span>No workouts logged in this window \u2014 log a session to light up trained muscles.</span></div>`}
        </div>
        <div class="anatomy-callouts anatomy-callouts-right">${stats.slice(2).map(calloutCard).join('')}</div>
      </div>
      <div class="anatomy-mobile-stats">${stats.map(calloutCard).join('')}</div>
      <div class="anatomy-layer-bar">
        <div class="segmented anatomy-layer-seg" role="tablist" aria-label="Figure layer">
          ${LAYERS.map((l) => `<button class="seg-btn ${s.layer === l.key ? 'active' : ''}" type="button" role="tab" aria-selected="${s.layer === l.key}" data-layer="${l.key}">${icon(l.iconName, 14)} ${l.label}</button>`).join('')}
        </div>
        <div class="segmented anatomy-heat-seg" role="tablist" aria-label="Muscle overlay" ${s.layer !== 'muscles' ? 'hidden' : ''}>
          <button class="seg-btn ${s.heatMode === 'load' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.heatMode === 'load'}" data-heat="load">${icon('flame', 14)} Training load</button>
          <button class="seg-btn ${s.heatMode === 'recovery' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.heatMode === 'recovery'}" data-heat="recovery">${icon('pulse', 14)} Recovery</button>
        </div>
        <div class="anatomy-legend" aria-hidden="true">${legendHtml()}</div>
      </div>
      <div class="anatomy-comp-panel" id="anatomy-comp-panel">${compositionPanelHtml()}</div>
      <div class="anatomy-stage-foot">
        <span class="anatomy-hint" id="anatomy-hint">Drag to pan \u00b7 scroll or pinch to zoom \u00b7 click a muscle for details</span>
        <span class="anatomy-credit">Educational anatomy reference \u00b7 not a medical image</span>
      </div>
    </section>`;
  }

  function libraryHtml(items) {
    const regions = s.anat?.regions || [];
    const total = s.anat?.total || 0;
    return `<aside class="card anatomy-library">
      <div class="al-head">
        <div><span class="eyebrow">Muscle library</span><h3>Muscles <span class="muted" id="anatomy-count">${items.length}</span></h3></div>
        <span class="stat-icon">${icon('body', 17)}</span>
      </div>
      <label class="field anatomy-search">
        <span class="sr-only">Search muscles</span>
        <input class="input" type="search" placeholder="Search muscles or function\u2026" value="${escapeHtml(s.query)}" data-search autocomplete="off">
      </label>
      <div class="anatomy-region-chips" role="group" aria-label="Filter by region">
        <button class="chip chip-filter ${s.region === 'all' ? 'chip-plum' : 'chip-ghost'}" type="button" data-region-chip="all" aria-pressed="${s.region === 'all'}">All <span>${num(total)}</span></button>
        ${regions.map((r) => `<button class="chip chip-filter ${s.region === r.id ? 'chip-plum' : 'chip-ghost'}" type="button" data-region-chip="${escapeHtml(r.id)}" aria-pressed="${s.region === r.id}">${escapeHtml(r.label)} <span>${num(r.count || 0)}</span></button>`).join('')}
      </div>
      <div class="anatomy-list" id="anatomy-list" role="list" aria-label="Muscle library"></div>
    </aside>`;
  }

  function paintList() {
    const list = root.querySelector('#anatomy-list');
    if (!list) return;
    const items = filteredItems();
    const countEl = root.querySelector('#anatomy-count');
    if (countEl) countEl.textContent = String(items.length);
    if (!items.length) { list.innerHTML = emptyState('No muscles match', 'Try a different region or search term.', 'search'); return; }
    list.innerHTML = items.map((m) => {
      const l = s.loadMap.get(m.id);
      const r = s.recMap.get(m.id);
      const tag = s.heatMode === 'recovery' ? (r?.recovery_pct != null ? `${num(r.recovery_pct)}%` : '\u2014') : (l?.sets ? `${num(l.sets)} sets` : '\u2014');
      return `<button class="muscle-row ${m.id === s.selectedId ? 'active' : ''}" type="button" role="listitem" data-muscle="${escapeHtml(m.id)}">
        <span class="muscle-row-dot" style="background:${heatColor(m.id)}"></span>
        <span class="muscle-row-body"><strong>${escapeHtml(m.name)}</strong><small>${escapeHtml(m.region_label || '')} \u00b7 ${escapeHtml(m.difficulty || 'Reference')}</small></span>
        <span class="muscle-row-tag">${escapeHtml(tag)}</span>
      </button>`;
    }).join('');
  }

  function paintDetail() {
    const el = root.querySelector('#anatomy-detail');
    if (!el) return;
    el.innerHTML = detailPanelHtml({
      item: itemOf(s.selectedId), detail: s.detail, exercises: s.exercises, tab: s.detailTab,
      loading: s.detailLoading, exercisesLoading: s.exercisesLoading,
      loadInfo: s.loadMap.get(s.selectedId), recInfo: s.recMap.get(s.selectedId),
    });
  }

  function paintComposition() {
    const el = root.querySelector('#anatomy-comp-panel');
    if (!el) return;
    el.innerHTML = compositionPanelHtml();
  }

  function syncRegionChips() {
    root.querySelectorAll('[data-region-chip]').forEach((b) => {
      const on = (b.dataset.regionChip || 'all') === s.region;
      b.classList.toggle('chip-plum', on);
      b.classList.toggle('chip-ghost', !on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function syncStageButtons() {
    root.querySelectorAll('[data-view]').forEach((b) => {
      const on = b.dataset.view === s.view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    root.querySelectorAll('[data-gender]').forEach((b) => {
      const on = b.dataset.gender === s.gender;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    root.querySelectorAll('[data-layer]').forEach((b) => {
      const on = b.dataset.layer === s.layer;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    root.querySelectorAll('[data-heat]').forEach((b) => {
      const on = b.dataset.heat === s.heatMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    const genderChip = root.querySelector('#anatomy-gender-chip');
    if (genderChip) genderChip.innerHTML = `${icon('body', 13)} ${s.gender === 'female' ? 'Female figure' : 'Male figure'}`;
    const heatSeg = root.querySelector('.anatomy-heat-seg');
    if (heatSeg) heatSeg.hidden = s.layer !== 'muscles';
    const title = root.querySelector('#anatomy-view-title');
    if (title) title.innerHTML = `${s.gender === 'female' ? 'Female' : 'Male'} \u00b7 ${s.view === 'back' ? 'posterior' : 'anterior'} view<span class="ast-dot">\u00b7</span><span class="muted">${LAYER_LABELS[s.layer] || 'Muscle layer'}</span>`;
    const legend = root.querySelector('.anatomy-legend');
    if (legend) legend.innerHTML = legendHtml();
  }

  async function selectMuscle(id) {
    const item = itemOf(id);
    if (!item) return;
    if (s.selectedId !== id) s.detailTab = 'overview';
    s.selectedId = id;
    if (s.region !== 'all' && item.region !== s.region) { s.region = item.region; syncRegionChips(); }
    s.detail = s.detailCache.get(id) || null;
    s.exercises = s.exerciseCache.get(id) || [];
    s.detailLoading = !s.detailCache.has(id);
    s.exercisesLoading = !s.exerciseCache.has(id);
    paintList();
    paintDetail();
    viewer?.refresh();
    if (!s.detailLoading && !s.exercisesLoading) return;
    try {
      const [detail, ex] = await Promise.all([
        s.detailCache.has(id) ? Promise.resolve(s.detailCache.get(id)) : api(`/anatomy/muscles/${encodeURIComponent(id)}`),
        s.exerciseCache.has(id) ? Promise.resolve(s.exerciseCache.get(id)) : api(`/exercises?muscle=${encodeURIComponent(id)}`).then((r) => r.items || []).catch(() => []),
      ]);
      s.detailCache.set(id, detail);
      s.exerciseCache.set(id, ex);
    } catch (err) {
      s.detailCache.set(id, { error: err?.message || 'Could not load this muscle.' });
      s.exerciseCache.set(id, []);
    }
    if (s.disposed || s.selectedId !== id) return;
    s.detail = s.detailCache.get(id);
    s.exercises = s.exerciseCache.get(id) || [];
    s.detailLoading = false;
    s.exercisesLoading = false;
    paintDetail();
  }

  function setRegion(regionId) {
    s.region = regionId === 'all' || s.regionsById.has(regionId) ? regionId : 'all';
    syncRegionChips();
    const items = filteredItems();
    if (items.length && !items.some((m) => m.id === s.selectedId)) {
      selectMuscle(items[0].id);
    } else {
      paintList();
      viewer?.refresh();
    }
  }

  function hotspotRegion(regionId) {
    const members = (s.anat?.items || []).filter((m) => m.region === regionId);
    if (!members.length) return;
    members.sort((a, b) => (s.loadMap.get(b.id)?.sets || 0) - (s.loadMap.get(a.id)?.sets || 0));
    s.region = regionId;
    syncRegionChips();
    selectMuscle(members[0].id);
    const detail = root.querySelector('#anatomy-detail');
    if (detail && window.matchMedia('(max-width: 960px)').matches) detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setView(next) {
    if ((next !== 'front' && next !== 'back') || s.view === next) return;
    s.view = next;
    syncStageButtons();
    viewer?.viewChanged();
    paintComposition();
  }

  function setGender(next) {
    if ((next !== 'male' && next !== 'female') || s.gender === next) return;
    s.gender = next;
    if (s.fatBand != null && !BODYFAT_BANDS[s.gender].includes(Number(s.fatBand))) s.fatBand = null;
    syncStageButtons();
    viewer?.viewChanged();
    paintComposition();
  }

  function setFatBand(raw) {
    if (raw === 'auto') {
      if (s.fatBand == null) return;
      s.fatBand = null;
    } else {
      const value = Number(raw);
      if (!BODYFAT_BANDS[s.gender].includes(value) || s.fatBand === value) return;
      s.fatBand = value;
    }
    paintComposition();
    viewer?.refresh();
  }

  function setLayer(next) {
    const layer = LAYERS.some((l) => l.key === next) ? next : 'muscles';
    if (s.layer === layer) return;
    s.layer = layer;
    syncStageButtons();
    viewer?.refresh();
    paintList();
  }

  function setHeat(mode) {
    if ((mode !== 'load' && mode !== 'recovery') || s.heatMode === mode) return;
    s.heatMode = mode;
    if (s.layer !== 'muscles') s.layer = 'muscles';
    syncStageButtons();
    viewer?.refresh();
    paintList();
  }

  function resetStage() {
    s.view = 'front'; s.layer = 'muscles'; s.region = 'all'; s.query = ''; s.fatBand = null;
    const search = root.querySelector('[data-search]');
    if (search) search.value = '';
    syncStageButtons();
    syncRegionChips();
    viewer?.reset();
    paintList();
    paintComposition();
  }

  async function saveBodyFat(rawValue, clear = false) {
    const form = root.querySelector('#anatomy-fat-form');
    const btn = form?.querySelector('[data-save-fat]');
    let value = null;
    if (!clear) {
      if (rawValue === '' || rawValue == null) value = null;
      else {
        const parsed = Number(rawValue);
        if (!Number.isFinite(parsed) || parsed < 3 || parsed > 70) {
          toast('Body fat percentage must be between 3 and 70.', 'error');
          root.querySelector('#anatomy-fat-input')?.focus();
          return;
        }
        value = Math.round(parsed * 10) / 10;
      }
    }
    setBusy(btn, true, 'Updating\u2026');
    try {
      const updated = await api('/profile', { method: 'PATCH', body: { body_fat_pct: value } });
      s.profile = updated;
      s.composition = updated.composition || s.composition;
      viewer?.refresh();
      paintComposition();
      toast(value == null ? 'Figure now uses the BMI-based body-fat estimate.' : 'Body composition updated.', 'success');
    } catch (err) {
      toast(err?.message || 'Could not update body composition.', 'error');
      if (btn) setBusy(btn, false);
    }
  }

  function onClick(e) {
    const t = e.target.closest?.('button, [data-muscle], [data-save-fat]');
    if (!t || !root.contains(t)) return;
    if (t.dataset.dtab) {
      if (s.detailTab !== t.dataset.dtab) { s.detailTab = t.dataset.dtab; paintDetail(); }
      return;
    }
    if (t.dataset.view) { setView(t.dataset.view); return; }
    if (t.dataset.gender) { setGender(t.dataset.gender); return; }
    if (t.dataset.layer) { setLayer(t.dataset.layer); return; }
    if (t.matches('[data-reset]')) { resetStage(); return; }
    if (t.dataset.heat) { setHeat(t.dataset.heat); return; }
    if (t.dataset.fatBand) { setFatBand(t.dataset.fatBand); return; }
    if (t.dataset.zoom) {
      if (t.dataset.zoom === 'reset') viewer?.reset(); else viewer?.zoom(t.dataset.zoom === 'in' ? 0.82 : 1.22);
      return;
    }
    if (t.matches('[data-clear-fat]')) { saveBodyFat(null, true); return; }
    if (t.dataset.regionChip) { setRegion(t.dataset.regionChip); return; }
    if (t.dataset.muscle) { selectMuscle(t.dataset.muscle); return; }
    if (t.matches('[data-plan]')) { ctx.navigate('#/app/workouts'); return; }
    if (t.matches('[data-ask]')) {
      const item = itemOf(s.selectedId);
      const q = `How should I train ${item?.name || 'this muscle'} based on my recent workouts and recovery?`;
      if (ctx.openAi) ctx.openAi(q);
    }
  }

  function onSubmit(e) {
    if (e.target?.id === 'anatomy-fat-form') {
      e.preventDefault();
      const input = root.querySelector('#anatomy-fat-input');
      saveBodyFat(input ? input.value : '');
    }
  }

  const applySearch = debounce((value) => { s.query = value; paintList(); }, 150);
  function onInput(e) {
    if (e.target.matches?.('[data-search]')) applySearch(e.target.value);
  }

  function paint() {
    if (s.disposed) return;
    if (s.loading && !s.anat) { root.innerHTML = loadingHtml('Loading anatomy library\u2026'); return; }
    if (s.error && !s.anat) { root.innerHTML = errorHtml(s.error); bindRetry(root, () => load()); return; }
    if (viewer) { viewer.dispose(); viewer = null; }
    const hasData = Boolean(s.analytics?.has_data);
    root.innerHTML = `<div class="stack anatomy-page">
      <div class="section-head">
        <div>
          <span class="eyebrow">Body Anatomy</span>
          <h2>Anatomical body map</h2>
          <p class="muted small">Explore realistic male and female muscular figures, tap any muscle for training notes and watch your logged volume light up each region.</p>
        </div>
        <div class="row wrap gap-sm">
          <span class="chip chip-plum" id="anatomy-gender-chip">${icon('body', 13)} ${s.gender === 'female' ? 'Female figure' : 'Male figure'}</span>
          <span class="chip chip-ghost">${icon('layers', 13)} ${num(s.anat?.total || 0)} muscles</span>
          <span class="chip chip-ghost">${icon('target', 13)} ${(s.anat?.regions || []).length} regions</span>
        </div>
      </div>
      ${stageHtml(stageStats(), hasData)}
      <div class="anatomy-workspace">
        ${libraryHtml(filteredItems())}
        <div class="anatomy-detail" id="anatomy-detail"></div>
      </div>
      ${s.anat?.disclaimer ? `<div class="inline-note">${icon('info', 16)}<div>${escapeHtml(s.anat.disclaimer)}</div></div>` : ''}
    </div>`;
    paintList();
    paintDetail();
    viewer = createAnatomyViewer({
      root, s, heatColor, heatOpacity, regionView, itemOf,
      onSelectMuscle: (id) => selectMuscle(id),
      onHotspotRegion: (regionId) => hotspotRegion(regionId),
    });
    viewer.build();
    root.addEventListener('click', onClick);
    root.addEventListener('submit', onSubmit);
    root.addEventListener('input', onInput);
  }

  async function load() {
    s.loading = true;
    s.error = '';
    if (!s.anat) root.innerHTML = loadingHtml('Loading anatomy library\u2026');
    try {
      const [anat, analytics, profile] = await Promise.all([
        api('/anatomy/muscles'),
        api('/workouts/analytics?days=90').catch(() => null),
        api('/profile').catch(() => null),
      ]);
      if (s.disposed) return;
      s.anat = anat;
      s.analytics = analytics;
      s.profile = profile;
      s.composition = profile?.composition || null;
      s.gender = profile?.gender === 'female' ? 'female' : 'male';
      s.itemsById = new Map((anat.items || []).map((m) => [m.id, m]));
      s.regionsById = new Map((anat.regions || []).map((r) => [r.id, r]));
      buildMaps();
      if (!s.selectedId || !itemOf(s.selectedId)) s.selectedId = itemOf('pec_major') ? 'pec_major' : ((anat.items || [])[0]?.id || null);
      s.detail = s.detailCache.get(s.selectedId) || null;
      s.detailLoading = Boolean(s.selectedId) && !s.detailCache.has(s.selectedId);
      s.exercisesLoading = Boolean(s.selectedId) && !s.exerciseCache.has(s.selectedId);
      s.loading = false;
      paint();
      if (s.selectedId) selectMuscle(s.selectedId);
    } catch (err) {
      s.loading = false;
      s.error = err?.message || 'Unable to load anatomy data.';
      paint();
    }
  }

  await load();
  return () => {
    s.disposed = true;
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
    root.removeEventListener('input', onInput);
    if (viewer) { viewer.dispose(); viewer = null; }
  };
}
