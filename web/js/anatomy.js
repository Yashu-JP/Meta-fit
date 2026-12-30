// Body anatomy: interactive 3D / SVG body map, training & recovery heat overlay,
// hotspot callouts, muscle library and training notes. All data is API driven.
import { api, escapeHtml, num, fmtDate } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry, emptyState, debounce } from './ui.js';
import { mixColor, heatPalette, detailPanelHtml } from './anatomyui.js';
import { createAnatomyViewer } from './anatomyviewer.js';

export async function render(page, ctx) {
  const s = {
    anat: null, analytics: null, loading: true, error: '',
    region: 'all', query: '', selectedId: null, detailTab: 'overview',
    view: 'front', layer: 'muscles', heatMode: 'load', auto: false, hoverId: null,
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
    if (s.heatMode === 'recovery') {
      const r = s.recMap.get(id);
      return r && r.recovery_pct != null ? mixColor('recovery', r.recovery_pct) : mixColor('load', 0);
    }
    const l = s.loadMap.get(id);
    return mixColor('load', l ? l.percent : 0);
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
    return `<span>${s.heatMode === 'recovery' ? 'Needs rest' : 'Untrained'}</span><i style="background:linear-gradient(90deg, ${heatPalette(s.heatMode).join(', ')})"></i><span>${s.heatMode === 'recovery' ? 'Recovered' : 'Peak volume'}</span>`;
  }

  function stageHtml(stats, hasData) {
    return `<section class="card anatomy-stage-card">
      <div class="anatomy-stage-top">
        <div class="ast-title">
          <span class="eyebrow">3D anatomy explorer</span>
          <h3 id="anatomy-view-title">${s.view === 'back' ? 'Posterior view' : 'Anterior view'}<span class="ast-dot">\u00b7</span><span class="muted">${s.layer === 'skeleton' ? 'Skeleton layer' : 'Muscle layer'}</span></h3>
        </div>
        <div class="anatomy-toolbar">
          <div class="segmented anatomy-seg" role="tablist" aria-label="Body view">
            <button class="seg-btn ${s.view === 'front' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.view === 'front'}" data-view="front">${icon('user', 14)} Front</button>
            <button class="seg-btn ${s.view === 'back' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.view === 'back'}" data-view="back">${icon('rotate', 14)} Back</button>
          </div>
          <button class="tool-btn ${s.layer === 'skeleton' ? 'active' : ''}" type="button" data-layer-toggle aria-pressed="${s.layer === 'skeleton'}" title="Toggle skeleton layer">${icon('layers', 15)} <span>Skeleton</span></button>
          <button class="tool-btn ${s.auto ? 'active' : ''}" type="button" data-auto aria-pressed="${s.auto}" title="Toggle slow rotation">${icon('rotate', 15)} <span>Spin</span></button>
          <button class="tool-btn" type="button" data-reset title="Reset view and filters">${icon('refresh', 15)} <span>Reset</span></button>
        </div>
      </div>
      <div class="anatomy-stage">
        <div class="anatomy-callouts anatomy-callouts-left">${stats.slice(0, 2).map(calloutCard).join('')}</div>
        <div class="anatomy-canvas-wrap">
          <div class="anatomy-stage-halo" aria-hidden="true"></div>
          <canvas id="anatomy-canvas" aria-label="Interactive 3D muscular figure. Drag to rotate, scroll to zoom, click a muscle."></canvas>
          <div class="anatomy-fallback" id="anatomy-fallback"></div>
          <div class="anatomy-hotspots" id="anatomy-hotspots"></div>
          <div class="anatomy-zoom">
            <button type="button" data-zoom="in" aria-label="Zoom in">${icon('plus', 16)}</button>
            <button type="button" data-zoom="out" aria-label="Zoom out">${icon('minus', 16)}</button>
          </div>
          ${hasData ? '' : `<div class="anatomy-empty-hint">${icon('info', 14)} <span>No workouts logged in this window \u2014 log a session to light up trained muscles.</span></div>`}
        </div>
        <div class="anatomy-callouts anatomy-callouts-right">${stats.slice(2).map(calloutCard).join('')}</div>
      </div>
      <div class="anatomy-mobile-stats">${stats.map(calloutCard).join('')}</div>
      <div class="anatomy-stage-foot">
        <div class="row wrap gap-sm">
          <div class="segmented anatomy-heat-seg" role="tablist" aria-label="Map overlay">
            <button class="seg-btn ${s.heatMode === 'load' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.heatMode === 'load'}" data-heat="load">${icon('flame', 14)} Training load</button>
            <button class="seg-btn ${s.heatMode === 'recovery' ? 'active' : ''}" type="button" role="tab" aria-selected="${s.heatMode === 'recovery'}" data-heat="recovery">${icon('pulse', 14)} Recovery</button>
          </div>
          <div class="anatomy-legend" aria-hidden="true">${legendHtml()}</div>
        </div>
        <span class="anatomy-hint" id="anatomy-hint">Drag to rotate \u00b7 scroll to zoom \u00b7 click a muscle</span>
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
    const layerBtn = root.querySelector('[data-layer-toggle]');
    if (layerBtn) { layerBtn.classList.toggle('active', s.layer === 'skeleton'); layerBtn.setAttribute('aria-pressed', String(s.layer === 'skeleton')); }
    const autoBtn = root.querySelector('[data-auto]');
    if (autoBtn) { autoBtn.classList.toggle('active', s.auto); autoBtn.setAttribute('aria-pressed', String(s.auto)); }
    const title = root.querySelector('#anatomy-view-title');
    if (title) title.innerHTML = `${s.view === 'back' ? 'Posterior view' : 'Anterior view'}<span class="ast-dot">\u00b7</span><span class="muted">${s.layer === 'skeleton' ? 'Skeleton layer' : 'Muscle layer'}</span>`;
    root.querySelectorAll('[data-heat]').forEach((b) => {
      const on = b.dataset.heat === s.heatMode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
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

  function setView(view) {
    if ((view !== 'front' && view !== 'back') || s.view === view) return;
    s.view = view;
    s.auto = false;
    syncStageButtons();
    viewer?.viewChanged();
  }

  function setLayer(layer) {
    s.layer = layer === 'skeleton' ? 'skeleton' : 'muscles';
    syncStageButtons();
    viewer?.refresh();
  }

  function setHeat(mode) {
    if ((mode !== 'load' && mode !== 'recovery') || s.heatMode === mode) return;
    s.heatMode = mode;
    syncStageButtons();
    viewer?.refresh();
    paintList();
    paintDetail();
  }

  function resetStage() {
    s.view = 'front'; s.layer = 'muscles'; s.auto = false; s.region = 'all'; s.query = '';
    const search = root.querySelector('[data-search]');
    if (search) search.value = '';
    syncStageButtons();
    syncRegionChips();
    if (viewer) viewer.reset();
    viewer?.refresh();
    paintList();
  }

  function onClick(e) {
    const t = e.target.closest?.('button, [data-muscle]');
    if (!t || !root.contains(t)) return;
    if (t.dataset.dtab) {
      if (s.detailTab !== t.dataset.dtab) { s.detailTab = t.dataset.dtab; paintDetail(); }
      return;
    }
    if (t.dataset.view) { setView(t.dataset.view); return; }
    if (t.matches('[data-layer-toggle]')) { setLayer(s.layer === 'skeleton' ? 'muscles' : 'skeleton'); return; }
    if (t.matches('[data-auto]')) { s.auto = !s.auto; viewer?.setAuto(s.auto); syncStageButtons(); return; }
    if (t.matches('[data-reset]')) { resetStage(); return; }
    if (t.dataset.heat) { setHeat(t.dataset.heat); return; }
    if (t.dataset.zoom) { viewer?.zoom(t.dataset.zoom === 'in' ? 0.86 : 1.16); return; }
    if (t.dataset.regionChip) { setRegion(t.dataset.regionChip); return; }
    if (t.dataset.muscle) { selectMuscle(t.dataset.muscle); return; }
    if (t.matches('[data-plan]')) { ctx.navigate('#/app/workouts'); return; }
    if (t.matches('[data-ask]')) {
      const item = itemOf(s.selectedId);
      const q = `How should I train ${item?.name || 'this muscle'} based on my recent workouts and recovery?`;
      if (ctx.openAi) ctx.openAi(q);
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
          <h2>Interactive body map</h2>
          <p class="muted small">Rotate a 3D muscular figure, tap any muscle for training notes and watch your logged volume light up each region.</p>
        </div>
        <div class="row wrap gap-sm">
          <span class="chip chip-plum">${icon('layers', 13)} 3D body map</span>
          <span class="chip chip-ghost">${icon('body', 13)} ${num(s.anat?.total || 0)} muscles</span>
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
      root, s, heatColor, regionView, itemOf,
      onSelectMuscle: (id) => selectMuscle(id),
      onHotspotRegion: (regionId) => hotspotRegion(regionId),
      onReady: (is3d) => {
        const hint = root.querySelector('#anatomy-hint');
        if (hint) hint.textContent = is3d ? 'Drag to rotate \u00b7 scroll to zoom \u00b7 click a muscle' : 'Tap a muscle on the map \u00b7 use Front / Back to flip the view';
      },
    });
    viewer.build();
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
  }

  async function load() {
    s.loading = true;
    s.error = '';
    if (!s.anat) root.innerHTML = loadingHtml('Loading anatomy library\u2026');
    try {
      const [anat, analytics] = await Promise.all([
        api('/anatomy/muscles'),
        api('/workouts/analytics?days=90').catch(() => null),
      ]);
      if (s.disposed) return;
      s.anat = anat;
      s.analytics = analytics;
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
    root.removeEventListener('input', onInput);
    if (viewer) { viewer.dispose(); viewer = null; }
  };
}
