// Body anatomy explorer: regions, muscle list, detail panel and exercise links.
import { api, escapeHtml } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry, emptyState, debounce } from './ui.js';

export async function render(page, ctx) {
  const s = { data: null, loading: true, error: '', region: 'all', query: '', selectedId: null, detail: null, exercises: [], detailLoading: false };
  let root = null;

  async function load() {
    s.loading = true; paint();
    try {
      s.data = await api('/anatomy/muscles');
      s.error = '';
      const first = s.data.items?.[0];
      if (first && !s.selectedId) s.selectedId = first.id;
      s.loading = false;
      paint();
      if (s.selectedId) await selectMuscle(s.selectedId);
    } catch (err) {
      s.loading = false; s.error = err.message || 'Unable to load anatomy data.'; paint();
    }
  }

  async function selectMuscle(id) {
    s.selectedId = id; s.detailLoading = true; s.detail = null; s.exercises = [];
    paintDetail();
    try {
      const [detail, exercises] = await Promise.all([
        api(`/anatomy/muscles/${encodeURIComponent(id)}`),
        api(`/exercises?muscle=${encodeURIComponent(id)}`).catch(() => ({ items: [] })),
      ]);
      if (s.selectedId !== id) return;
      s.detail = detail;
      s.exercises = exercises.items || [];
    } catch (err) {
      s.detail = { error: err.message || 'Could not load this muscle.' };
    } finally {
      if (s.selectedId === id) { s.detailLoading = false; paintDetail(); }
    }
  }

  function filteredItems() {
    const items = s.data?.items || [];
    const q = s.query.trim().toLowerCase();
    return items.filter((m) => {
      if (s.region !== 'all' && m.region !== s.region) return false;
      if (q && !`${m.name} ${m.short_name || ''} ${m.region_label || ''} ${m.primary_function || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function bodyMapSvg(region) {
    const regions = s.data?.regions || [];
    const active = new Set((s.data?.items || []).filter((m) => region === 'all' || m.region === region).map((m) => m.region));
    const highlight = (id) => (region === 'all' || region === id ? (region === id ? 'rgba(206,174,159,.9)' : 'rgba(164,146,173,.55)') : 'rgba(164,176,156,.28)');
    return `<svg class="anatomy-figure" viewBox="0 0 220 360" role="img" aria-label="Body region map">
      <defs><linearGradient id="anatBody" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3EDE5"/><stop offset="1" stop-color="#E5DCEF"/></linearGradient></defs>
      <ellipse cx="110" cy="180" rx="88" ry="160" fill="rgba(164,176,156,.14)"/>
      <circle cx="110" cy="36" r="23" fill="${highlight('head_neck')}" stroke="#FDFAF6" stroke-width="3"/>
      <rect x="104" y="56" width="12" height="16" rx="6" fill="${highlight('head_neck')}"/>
      <path d="M78 78 Q110 68 142 78 L158 106 Q166 142 158 170 L142 168 Q146 132 136 108 L134 150 Q156 156 160 186 L158 216 Q146 222 136 214 L134 262 Q140 300 134 322 L118 324 Q112 288 110 262 Q108 288 102 324 L86 322 Q80 300 86 262 L84 214 Q74 222 62 216 L60 186 Q64 156 86 150 L84 108 Q74 132 78 168 L62 170 Q54 142 62 106 Z" fill="url(#anatBody)" stroke="rgba(78,95,75,.22)" stroke-width="2"/>
      <ellipse cx="92" cy="112" rx="17" ry="20" fill="${highlight('chest')}" opacity=".9"/>
      <ellipse cx="128" cy="112" rx="17" ry="20" fill="${highlight('chest')}" opacity=".9"/>
      <ellipse cx="70" cy="104" rx="11" ry="16" fill="${highlight('shoulders')}" opacity=".9"/>
      <ellipse cx="150" cy="104" rx="11" ry="16" fill="${highlight('shoulders')}" opacity=".9"/>
      <rect x="56" y="122" width="12" height="48" rx="6" fill="${highlight('arms')}" opacity=".9"/>
      <rect x="152" y="122" width="12" height="48" rx="6" fill="${highlight('arms')}" opacity=".9"/>
      <rect x="90" y="148" width="40" height="58" rx="14" fill="${highlight('core')}" opacity=".9"/>
      <rect x="92" y="140" width="36" height="10" rx="5" fill="${highlight('back')}" opacity=".9"/>
      <rect x="84" y="212" width="22" height="56" rx="10" fill="${highlight('legs')}" opacity=".9"/>
      <rect x="114" y="212" width="22" height="56" rx="10" fill="${highlight('legs')}" opacity=".9"/>
      <ellipse cx="96" cy="222" rx="14" ry="12" fill="${highlight('glutes')}" opacity=".85"/>
      <ellipse cx="124" cy="222" rx="14" ry="12" fill="${highlight('glutes')}" opacity=".85"/>
      <rect x="90" y="270" width="14" height="52" rx="7" fill="${highlight('lower_legs')}" opacity=".9"/>
      <rect x="116" y="270" width="14" height="52" rx="7" fill="${highlight('lower_legs')}" opacity=".9"/>
      ${regions.length ? `<text x="110" y="350" text-anchor="middle" font-size="9" fill="#7D7671">${active.size} active region${active.size === 1 ? '' : 's'}</text>` : ''}
    </svg>`;
  }

  function paint() {
    if (!root) {
      page.innerHTML = `<div id="anatomy-root"></div>`;
      root = page.querySelector('#anatomy-root');
    }
    if (s.loading && !s.data) { root.innerHTML = loadingHtml('Loading anatomy library\u2026'); return; }
    if (s.error && !s.data) { root.innerHTML = errorHtml(s.error); bindRetry(root, load); return; }
    const regions = s.data?.regions || [];
    const items = filteredItems();
    root.innerHTML = `<div class="stack">
      <div class="section-head">
        <div>
          <span class="eyebrow">Body Anatomy</span>
          <h2>Explore muscles &amp; movement</h2>
          <p class="muted small">Browse ${num(s.data?.total || 0)} muscles by region, review their primary function and find matching exercises.</p>
        </div>
        <span class="chip chip-plum">${icon('body', 14)} Educational reference</span>
      </div>

      <div class="anatomy-layout">
        <div class="stack">
          <section class="card anatomy-map-card">
            <div class="anatomy-map-copy">
              <span class="eyebrow">Region map</span>
              <h3>${s.region === 'all' ? 'Full body' : escapeHtml(regions.find((r) => r.id === s.region)?.label || s.region)}</h3>
              <p class="small muted">Select a region to filter the muscle list, or choose a muscle to open its training notes.</p>
              <div class="chips-wrap">
                <button class="chip ${s.region === 'all' ? 'chip-plum' : 'chip-ghost'}" type="button" data-region="all">All <span class="muted">${num(s.data?.total || 0)}</span></button>
                ${regions.map((r) => `<button class="chip ${s.region === r.id ? 'chip-plum' : 'chip-ghost'}" type="button" data-region="${escapeHtml(r.id)}">${escapeHtml(r.label)} <span class="muted">${num(r.count || 0)}</span></button>`).join('')}
              </div>
            </div>
            <div class="anatomy-map-art">${bodyMapSvg(s.region)}</div>
          </section>

          <section class="card">
            <div class="card-head">
              <div>
                <span class="eyebrow">Muscle library</span>
                <h3>${items.length} muscle${items.length === 1 ? '' : 's'}</h3>
              </div>
              <label class="field anatomy-search">
                <span class="sr-only">Search muscles</span>
                <input class="input" type="search" placeholder="Search muscles or function\u2026" value="${escapeHtml(s.query)}" data-search>
              </label>
            </div>
            ${items.length ? `<div class="anatomy-muscle-grid">${items.map((m) => `<button class="muscle-tile ${m.id === s.selectedId ? 'active' : ''}" type="button" data-muscle="${escapeHtml(m.id)}">
              <span class="muscle-tile-top"><span class="muscle-tile-icon">${icon('body', 18)}</span><span class="badge">${escapeHtml(m.difficulty || 'General')}</span></span>
              <strong>${escapeHtml(m.name)}</strong>
              <small>${escapeHtml(m.region_label || '')}</small>
              <p>${escapeHtml(m.primary_function || '')}</p>
            </button>`).join('')}</div>` : emptyState('No muscles match', 'Try a different region or search term.', 'search')}
          </section>
        </div>

        <aside class="anatomy-detail" id="anatomy-detail"></aside>
      </div>
      ${s.data?.disclaimer ? `<div class="inline-note">${icon('info', 16)}<div>${escapeHtml(s.data.disclaimer)}</div></div>` : ''}
    </div>`;
    bind();
    paintDetail();
  }

  function num(v) { return Number(v || 0).toLocaleString(); }

  function paintDetail() {
    const el = root?.querySelector('#anatomy-detail');
    if (!el) return;
    if (s.detailLoading) { el.innerHTML = `<div class="card">${loadingHtml('Loading muscle details\u2026')}</div>`; return; }
    if (!s.detail) { el.innerHTML = `<div class="card">${emptyState('Choose a muscle', 'Select any muscle from the list to see its function, training volume and recovery notes.', 'body')}</div>`; return; }
    if (s.detail.error) { el.innerHTML = `<div class="card">${errorHtml(s.detail.error, false)}</div>`; return; }
    const d = s.detail;
    const lib = s.exercises || [];
    const recs = d.recommended_exercises || [];
    el.innerHTML = `<section class="card anatomy-detail-card">
      <div class="card-head">
        <div>
          <span class="eyebrow">${escapeHtml(d.region_label || '')}</span>
          <h3>${escapeHtml(d.name)}</h3>
          <p class="card-sub">${escapeHtml(d.location || '')}</p>
        </div>
        <span class="chip chip-sage">${escapeHtml(d.difficulty || 'General')}</span>
      </div>
      <div class="stack-sm">
        <div class="anatomy-fact"><span class="eyebrow">Overview</span><p>${escapeHtml(d.overview || '')}</p></div>
        <div class="anatomy-fact"><span class="eyebrow">Primary function</span><p>${escapeHtml(d.primary_function || '')}</p></div>
        ${(d.supporting_muscles || []).length ? `<div class="anatomy-fact"><span class="eyebrow">Supporting muscles</span><div class="chips-wrap">${d.supporting_muscles.map((m) => `<span class="chip chip-ghost">${escapeHtml(m)}</span>`).join('')}</div></div>` : ''}
        <div class="metric-strip">
          <div><small>Sets &amp; reps</small><strong>${escapeHtml(d.sets_reps || '\u2014')}</strong></div>
          <div><small>Frequency</small><strong>${escapeHtml(d.training_frequency || '\u2014')}</strong></div>
        </div>
        <div class="anatomy-fact"><span class="eyebrow">Equipment</span><div class="chips-wrap">${(d.equipment || []).map((e) => `<span class="chip chip-ghost">${escapeHtml(e)}</span>`).join('') || '<span class="muted small">Bodyweight</span>'}</div></div>
        <div class="anatomy-fact"><span class="eyebrow">Recovery</span><p>${escapeHtml(d.recovery || '')}</p></div>
        <div class="anatomy-fact">
          <span class="eyebrow">Recommended exercises</span>
          <ul class="anatomy-list">${recs.map((r) => `<li>${icon('dumbbell', 14)} ${escapeHtml(r)}</li>`).join('')}</ul>
        </div>
        ${lib.length ? `<div class="anatomy-fact">
          <span class="eyebrow">Exercise library matches</span>
          <div class="anatomy-exercise-list">${lib.map((ex) => `<div class="anatomy-exercise">
            <div class="row between gap-sm"><strong>${escapeHtml(ex.name)}</strong><span class="badge">${escapeHtml(ex.difficulty || '')}</span></div>
            <small>${escapeHtml(ex.target_muscle || '')} \u00b7 ${escapeHtml(ex.equipment || '')}</small>
            <p>${escapeHtml(ex.description || '')}</p>
            ${ex.cue ? `<p class="anatomy-cue">${icon('info', 13)} ${escapeHtml(ex.cue)}</p>` : ''}
          </div>`).join('')}</div>
        </div>` : ''}
        ${(d.common_mistakes || []).length ? `<div class="anatomy-fact">
          <span class="eyebrow">Common mistakes</span>
          <ul class="anatomy-list mistake-list">${d.common_mistakes.map((m) => `<li>${icon('alert', 14)} ${escapeHtml(m)}</li>`).join('')}</ul>
        </div>` : ''}
      </div>
    </section>`;
  }

  function bind() {
    root.querySelectorAll('[data-region]').forEach((btn) => btn.addEventListener('click', () => {
      s.region = btn.dataset.region; paint();
    }));
    const search = root.querySelector('[data-search]');
    if (search) {
      const apply = debounce((v) => { s.query = v; paint(); const el = root.querySelector('[data-search]'); if (el) { el.focus(); el.setSelectionRange(v.length, v.length); } }, 180);
      search.addEventListener('input', () => apply(search.value));
    }
    root.querySelectorAll('[data-muscle]').forEach((btn) => btn.addEventListener('click', () => {
      if (s.selectedId === btn.dataset.muscle) return;
      selectMuscle(btn.dataset.muscle);
      root.querySelectorAll('[data-muscle]').forEach((b) => b.classList.toggle('active', b.dataset.muscle === s.selectedId));
    }));
  }

  await load();
  return () => {};
}
