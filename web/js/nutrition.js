// Nutrition tracker: daily log, meal analysis, water, scan and history.
import { api, state, escapeHtml, num, todayISO, addDaysISO, fmtDate, formatVolume, openModal, confirmDialog, toast, setBusy, setFieldError, clearFormErrors, rerender } from './app.js';
import { icon } from './icons.js';
import { C, ring, lineChart, barChart, donutChart, horizontalBars, mountChart, compact } from './charts.js';
import { loadingHtml, errorHtml, demoBannerHtml, bindRetry, emptyState, debounce } from './ui.js';

const MEAL_TYPES = [
  { key: 'breakfast', label: 'Breakfast', iconName: 'sun' },
  { key: 'morning_snack', label: 'Morning snack', iconName: 'apple' },
  { key: 'lunch', label: 'Lunch', iconName: 'utensils' },
  { key: 'evening_snack', label: 'Evening snack', iconName: 'leaf' },
  { key: 'dinner', label: 'Dinner', iconName: 'moon' },
];
const MEAL_LABEL = Object.fromEntries(MEAL_TYPES.map((m) => [m.key, m.label]));

function pct(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

export async function render(page, ctx) {
  const startDate = ctx?.query?.date && /^\d{4}-\d{2}-\d{2}$/.test(ctx.query.date) ? ctx.query.date : todayISO();
  const s = {
    date: startDate,
    day: null,
    history: null,
    foods: null,
    loading: true,
    error: '',
    tab: 'log',
  };

  page.innerHTML = `<div id="nutrition-root">${loadingHtml('Loading nutrition\u2026')}</div>`;
  const root = page.querySelector('#nutrition-root');

  async function load(showLoading = false) {
    if (showLoading) { s.loading = true; paint(); }
    try {
      const [day, history, foods] = await Promise.all([
        api(`/nutrition/day?date=${encodeURIComponent(s.date)}`),
        api('/nutrition/history?days=14'),
        s.foods ? Promise.resolve(s.foods) : api('/nutrition/foods'),
      ]);
      s.day = day; s.history = history; s.foods = foods; s.error = '';
    } catch (err) {
      s.error = err.message || 'Unable to load nutrition data.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  async function reloadDayAndHistory() {
    const [day, history] = await Promise.all([
      api(`/nutrition/day?date=${encodeURIComponent(s.date)}`),
      api('/nutrition/history?days=14'),
    ]);
    s.day = day; s.history = history;
  }

  function dateTitle() {
    const today = todayISO();
    if (s.date === today) return 'Today';
    if (s.date === addDaysISO(today, -1)) return 'Yesterday';
    return fmtDate(s.date, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function dailySection() {
    const day = s.day;
    if (!day) return '';
    const t = day.totals || {};
    const tg = day.targets || {};
    const p = day.percent || {};
    const remaining = day.remaining || {};
    const macroSegs = (day.macro_distribution || []).map((m) => ({
      label: m.label, value: Number(m.grams) || 0, display: `${num(m.grams, 0)} g`,
      color: m.key === 'protein' ? C.evergreen : m.key === 'carbs' ? C.plum : C.apricotDeep,
    }));
    const calPct = pct(p.calories != null ? p.calories : p.calorie_percent);
    const ringCenter = `<strong>${compact(t.calories || 0)}</strong><span>of ${compact(tg.calorie_target || 0)} kcal</span>`;

    const mealCards = (day.meals || []).map((meal) => {
      const meta = MEAL_TYPES.find((m) => m.key === meal.key) || { iconName: 'utensils', label: meal.label };
      const items = meal.items || [];
      return `<section class="meal-section">
        <div class="meal-head">
          <h3>${icon(meta.iconName, 17)} ${escapeHtml(meal.label)}</h3>
          <div class="row gap-sm">
            <span>${num(meal.calories || 0)} kcal</span>
            <button class="btn btn-ghost btn-xs" type="button" data-add-meal="${escapeHtml(meal.key)}">${icon('plus', 13)} Add</button>
          </div>
        </div>
        ${items.length ? `<div class="meal-items">${items.map((it) => `<div class="meal-item">
          <span class="meal-item-thumb">${it.image_url ? `<img src="${escapeHtml(it.image_url)}" alt="" loading="lazy">` : icon('utensils', 18)}</span>
          <div class="meal-item-body">
            <strong>${escapeHtml(it.name)}</strong>
            <small>${num(it.weight_g)} g \u00b7 ${num(it.servings, 1)} serving${Number(it.servings) === 1 ? '' : 's'} \u00b7 P ${num(it.protein_g, 1)} g \u00b7 C ${num(it.carbs_g, 1)} g \u00b7 F ${num(it.fat_g, 1)} g</small>
          </div>
          <div class="meal-item-end">
            <strong>${num(it.calories)} kcal</strong>
            <button class="icon-btn sm danger" type="button" data-delete-meal="${it.id}" aria-label="Remove ${escapeHtml(it.name)}" title="Remove">${icon('trash', 15)}</button>
          </div>
        </div>`).join('')}</div>` : `<div class="meal-empty">Nothing logged for ${escapeHtml(meal.label.toLowerCase())} yet.</div>`}
      </section>`;
    }).join('');

    return `<div class="nutrition-layout">
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Daily summary</span>
              <h3>${num(t.calories || 0)} kcal logged</h3>
              <p class="card-sub">${num(t.calories_print || t.calories || 0)} kcal food intake \u00b7 ${num(t.water_ml || 0)} ml water \u00b7 ${num(day.log_count || 0)} item${Number(day.log_count) === 1 ? '' : 's'} logged.</p>
            </div>
            <button class="btn btn-primary btn-sm" type="button" data-add-meal="lunch">${icon('plus', 15)} Add food</button>
          </div>
          <div class="nutrition-summary">
            <div class="nutrition-ring">${ring({
              percent: calPct, size: 190, stroke: 15, from: C.lilac, to: C.plum, ticks: true,
              center: ringCenter,
            })}</div>
            <div class="stack-sm">
              <div class="nutrition-macros">
                <div class="macro-tile">
                  <small>Protein</small>
                  <strong>${num(t.protein_g || 0)}<small> g / ${num(tg.protein_target_g || 0)} g</small></strong>
                  <div class="progress"><i style="width:${pct(p.protein_g != null ? p.protein_g : p.protein_percent)}%"></i></div>
                </div>
                <div class="macro-tile">
                  <small>Carbs</small>
                  <strong>${num(t.carbs_g || 0)}<small> g / ${num(tg.carb_target_g || 0)} g</small></strong>
                  <div class="progress plum"><i style="width:${pct(p.carbs_g != null ? p.carbs_g : p.carbs_percent)}%"></i></div>
                </div>
                <div class="macro-tile">
                  <small>Fat</small>
                  <strong>${num(t.fat_g || 0)}<small> g / ${num(tg.fat_target_g || 0)} g</small></strong>
                  <div class="progress apricot"><i style="width:${pct(p.fat_g != null ? p.fat_g : p.fat_percent)}%"></i></div>
                </div>
              </div>
              <div class="metric-strip">
                <div><small>Remaining</small><strong>${remaining.calories != null ? `${num(remaining.calories)} kcal` : '\u2014'}</strong></div>
                <div><small>Fibre</small><strong>${num(t.fiber_g || 0)} / ${num(tg.fiber_target_g || 0)} g</strong></div>
                <div><small>Sugar</small><strong>${num(t.sugar_g || 0)} g</strong></div>
                <div><small>Sodium</small><strong>${num(t.sodium_mg || 0)} mg</strong></div>
              </div>
              ${(day.observations || []).map((o) => `<div class="obs-pill">${icon('sparkles', 16)}<div><strong>${escapeHtml(o.title || 'Observation')}</strong>${escapeHtml(o.text || '')}</div></div>`).join('')}
            </div>
          </div>
        </section>

        <div class="stack" id="nutrition-meals">${mealCards || emptyState('No meals logged', 'Use Add food to search the reference table or enter a custom item.', 'apple')}</div>
      </div>

      <div class="nutrition-side">
        <section class="card water-card">
          <div class="water-head">
            <div>
              <span class="eyebrow">Hydration</span>
              <div class="water-value">${formatVolume(t.water_ml || 0)} <small>of ${formatVolume(tg.water_goal_ml || 0)}</small></div>
            </div>
            <span class="chip ${pct(p.water_ml != null ? p.water_ml : p.water_percent) >= 100 ? 'chip-sage' : 'chip-plum'}">${Math.round(pct(p.water_ml != null ? p.water_ml : p.water_percent))}%</span>
          </div>
          <div class="progress"><i style="width:${pct(p.water_ml != null ? p.water_ml : p.water_percent)}%"></i></div>
          <div class="water-actions">
            ${[250, 500, 750].map((ml) => `<button class="btn btn-soft btn-sm" type="button" data-water="${ml}">${icon('droplet', 14)} +${ml} ml</button>`).join('')}
            <button class="btn btn-ghost btn-sm" type="button" data-water-undo ${(day.water_logs || []).length ? '' : 'disabled'}>${icon('minus', 14)} Undo last</button>
          </div>
          ${(day.water_logs || []).length ? `<div class="chips-wrap">${day.water_logs.map((w) => `<span class="chip chip-ghost">${num(w.amount_ml)} ml</span>`).join('')}</div>` : ''}
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Photo / label</span>
              <h3>Scan a meal</h3>
              <p class="card-sub">Upload a food photo. If vision is not configured you can confirm the item manually.</p>
            </div>
          </div>
          <button class="btn btn-plum btn-block" type="button" data-scan>${icon('camera', 16)} Scan food photo</button>
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Insights</span>
              <h3>Recent nutrition</h3>
            </div>
            <span class="chip chip-ghost">14 days</span>
          </div>
          ${renderHistoryHighlights()}
        </section>
      </div>
    </div>
    ${renderHistorySection()}`;
  }

  function renderHistoryHighlights() {
    const h = s.history;
    if (!h) return '';
    const protein = h.protein || {};
    const hydration = h.hydration || {};
    const top = (h.top_foods || []).slice(0, 5);
    const obs = h.ai_observation;
    return `<div class="stack-sm">
      <div class="metric-row"><span>Protein target hit</span><strong>${num(protein.target_days || 0)} / ${num(protein.total_days || 0)} days</strong></div>
      <div class="metric-row"><span>Average protein</span><strong>${num(protein.avg_g || 0, 1)} g</strong></div>
      <div class="metric-row"><span>Hydration goal met</span><strong>${num(hydration.days_on_target || 0)} / ${num(hydration.days_tracked || 0)} days</strong></div>
      ${obs ? `<div class="obs-pill">${icon('sparkles', 16)}<div><strong>AI observation</strong>${escapeHtml(obs.observation || '')}</div></div>` : ''}
      ${top.length ? `<div class="stack-sm"><span class="eyebrow">Most logged foods</span>${horizontalBars(top.map((f) => ({ label: f.name, value: f.count, meta: `${num(f.count)}x \u00b7 ${num(f.calories)} kcal` })), { format: (v) => `${num(v)}x` })}</div>` : ''}
    </div>`;
  }

  function renderHistorySection() {
    const h = s.history;
    const series = h?.series || [];
    if (!series.length) return '';
    return `<section class="card nutrition-history chart-card">
      <div class="card-head">
        <div>
          <span class="eyebrow">History</span>
          <h3>Last 14 days</h3>
          <p class="card-sub">Logged calorie intake and protein against your current targets.</p>
        </div>
        <div class="segmented" role="tablist" aria-label="History views">
          <button class="seg-btn ${s.tab === 'log' ? 'active' : ''}" type="button" data-tab="log">Calories</button>
          <button class="seg-btn ${s.tab === 'protein' ? 'active' : ''}" type="button" data-tab="protein">Protein</button>
        </div>
      </div>
      <div class="chart-wrap" id="nutrition-history-chart"></div>
    </section>`;
  }

  function paint() {
    if (!root.isConnected) return;
    if (s.loading && !s.day) {
      root.innerHTML = loadingHtml('Loading nutrition\u2026');
      return;
    }
    if (s.error && !s.day) {
      root.innerHTML = errorHtml(s.error);
      bindRetry(root, () => load(true));
      return;
    }
    const day = s.day || {};
    root.innerHTML = `<div class="stack">
      ${demoBannerHtml()}
      <div class="nutrition-top">
        <div>
          <span class="eyebrow">Nutrition</span>
          <h2>${escapeHtml(dateTitle())}</h2>
        </div>
        <div class="row wrap gap-sm">
          <div class="date-nav">
            <button class="icon-btn sm" type="button" data-shift="-1" aria-label="Previous day">${icon('chevronLeft', 17)}</button>
            <strong>${escapeHtml(fmtDate(s.date, { day: 'numeric', month: 'short', year: 'numeric' }))}</strong>
            <button class="icon-btn sm" type="button" data-shift="1" aria-label="Next day" ${s.date >= todayISO() ? 'disabled' : ''}>${icon('chevronRight', 17)}</button>
          </div>
          <button class="btn btn-ghost btn-sm" type="button" data-today ${s.date === todayISO() ? 'disabled' : ''}>Today</button>
          <button class="btn btn-primary btn-sm" type="button" data-add-meal="lunch">${icon('plus', 15)} Add food</button>
        </div>
      </div>
      ${s.error ? `<div class="inline-note danger">${icon('alert', 16)}<div>${escapeHtml(s.error)}</div></div>` : ''}
      ${dailySection()}
    </div>`;
    bind();
    mountHistoryChart();
  }

  function mountHistoryChart() {
    const el = root.querySelector('#nutrition-history-chart');
    const series = s.history?.series || [];
    if (!el || !series.length) return;
    const labels = series.map((d) => d.label || d.date);
    if (s.tab === 'protein') {
      mountChart(el, (w) => barChart({
        width: w, height: 226, labels, showValues: false,
        series: [{ name: 'Protein (g)', color: C.evergreen, data: series.map((d) => d.protein_g) }],
        target: s.history?.protein?.target_g || s.day?.targets?.protein_target_g || null,
        targetLabel: `Target ${num(s.history?.protein?.target_g || s.day?.targets?.protein_target_g || 0)} g`,
        valueFormat: (v) => `${num(v)} g`, legend: false,
      }));
    } else {
      mountChart(el, (w) => lineChart({
        width: w, height: 226, labels,
        series: [{ name: 'Calories', color: C.plum, data: series.map((d) => d.logged ? d.calories : null) }],
        target: s.history?.targets?.calorie_target || s.day?.targets?.calorie_target || null,
        targetLabel: `Target ${num(s.history?.targets?.calorie_target || s.day?.targets?.calorie_target || 0)} kcal`,
        valueFormat: (v) => compact(v), zeroFloor: true, legend: false,
      }));
    }
  }

  function bind() {
    root.querySelectorAll('[data-shift]').forEach((btn) => btn.addEventListener('click', () => {
      const next = addDaysISO(s.date, Number(btn.dataset.shift));
      if (next > todayISO()) return;
      s.date = next; load(true);
    }));
    root.querySelector('[data-today]')?.addEventListener('click', () => { s.date = todayISO(); load(true); });
    root.querySelectorAll('[data-add-meal]').forEach((btn) => btn.addEventListener('click', () => openAddFoodModal(btn.dataset.addMeal)));
    root.querySelectorAll('[data-delete-meal]').forEach((btn) => btn.addEventListener('click', () => deleteMeal(Number(btn.dataset.deleteMeal), btn)));
    root.querySelectorAll('[data-water]').forEach((btn) => btn.addEventListener('click', () => addWater(Number(btn.dataset.water), btn)));
    root.querySelector('[data-water-undo]')?.addEventListener('click', (e) => undoWater(e.currentTarget));
    root.querySelector('[data-scan]')?.addEventListener('click', openScanModal);
    root.querySelectorAll('[data-tab]').forEach((btn) => btn.addEventListener('click', () => {
      s.tab = btn.dataset.tab;
      root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      mountHistoryChart();
    }));
  }

  async function deleteMeal(id, btn) {
    const item = (s.day?.meals || []).flatMap((m) => m.items || []).find((x) => x.id === id);
    const ok = await confirmDialog({
      title: 'Remove meal item?',
      message: `Remove ${item?.name || 'this item'} (${num(item?.calories || 0)} kcal) from ${dateTitle().toLowerCase()}?`,
      confirmLabel: 'Remove', tone: 'danger', iconName: 'trash',
    });
    if (!ok) return;
    setBusy(btn, true);
    try {
      const res = await api(`/nutrition/meals/${id}?date=${encodeURIComponent(s.date)}`, { method: 'DELETE' });
      s.day = res.day;
      s.history = await api('/nutrition/history?days=14');
      toast('Meal item removed.');
      paint();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(btn, false);
    }
  }

  async function addWater(amount, btn) {
    setBusy(btn, true);
    try {
      const day = await api('/nutrition/water', { method: 'POST', body: { amount_ml: amount, date: s.date } });
      s.day = day;
      s.history = await api('/nutrition/history?days=14');
      toast(`${num(amount)} ml water logged.`);
      paint();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(btn, false);
    }
  }

  async function undoWater(btn) {
    setBusy(btn, true);
    try {
      const res = await api(`/nutrition/water/last?date=${encodeURIComponent(s.date)}`, { method: 'DELETE' });
      s.day = res.day;
      s.history = await api('/nutrition/history?days=14');
      toast(res.removed ? 'Last water entry removed.' : 'No water entry to remove.', res.removed ? 'success' : 'info');
      paint();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(btn, false);
    }
  }

  function mealTypeOptions(selected) {
    return MEAL_TYPES.map((m) => `<option value="${m.key}" ${m.key === selected ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('');
  }

  function foodOptions(list) {
    return list.map((f) => `<button class="suggestion-item" type="button" data-food-id="${escapeHtml(f.id)}" data-food-name="${escapeHtml(f.name)}" data-food-weight="${num(f.default_serving_g || 100)}">
      <span>${escapeHtml(f.name)} <small>\u00b7 ${escapeHtml(f.category || '')}</small></span>
      <small>${num(f.per100?.calories || 0)} kcal / 100 g</small>
    </button>`).join('');
  }

  function openAddFoodModal(preselect = 'lunch') {
    const foods = s.foods || { items: [], popular: [] };
    const modal = openModal({
      title: 'Add food',
      subtitle: `Logging to ${dateTitle()} \u00b7 ${fmtDate(s.date, { day: 'numeric', month: 'short', year: 'numeric' })}`,
      size: 'modal-lg',
      body: `<div class="stack-sm">
        <div class="form-grid two">
          <label class="field span-2">
            <span class="field-label">Food name</span>
            <input class="input" name="name" type="text" placeholder="e.g. Greek yogurt, banana, grilled salmon" autocomplete="off" maxlength="160" autofocus>
            <span class="field-hint">Search the reference table below or type any food. Estimates are transparent and editable.</span>
          </label>
          <label class="field">
            <span class="field-label">Weight per serving (g)</span>
            <input class="input" name="weight_g" type="number" min="1" max="5000" step="1" value="100" required>
          </label>
          <label class="field">
            <span class="field-label">Servings</span>
            <input class="input" name="servings" type="number" min="0.1" max="30" step="0.1" value="1" required>
          </label>
          <label class="field">
            <span class="field-label">Meal</span>
            <select class="select" name="meal_type">${mealTypeOptions(preselect)}</select>
          </label>
        </div>
        <div class="modal-section">
          <h4>Reference foods</h4>
          <input class="input" name="food_search" type="search" placeholder="Filter reference foods\u2026" autocomplete="off">
          <div class="suggestion-list" data-food-list>${foodOptions(foods.popular?.length ? foods.popular : foods.items || [])}</div>
        </div>
        <div data-analysis-preview></div>
      </div>`,
      footer: `<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
        <button class="btn btn-soft" type="button" data-analyze>${icon('sparkles', 15)} Analyze</button>
        <button class="btn btn-primary" type="button" data-log-meal disabled>${icon('check', 15)} Log meal</button>`,
    });

    const form = modal.body;
    const nameInput = form.querySelector('[name="name"]');
    const weightInput = form.querySelector('[name="weight_g"]');
    const servingsInput = form.querySelector('[name="servings"]');
    const mealSelect = form.querySelector('[name="meal_type"]');
    const searchInput = form.querySelector('[name="food_search"]');
    const listEl = form.querySelector('[data-food-list]');
    const previewEl = form.querySelector('[data-analysis-preview]');
    const analyzeBtn = modal.footer.querySelector('[data-analyze]');
    const logBtn = modal.footer.querySelector('[data-log-meal]');
    let analysis = null;

    function renderList(items) {
      listEl.innerHTML = items.length ? foodOptions(items) : `<div class="meal-empty">No reference foods match that search.</div>`;
      listEl.querySelectorAll('[data-food-id]').forEach((b) => b.addEventListener('click', () => {
        nameInput.value = b.dataset.foodName;
        weightInput.value = b.dataset.foodWeight;
        analysis = null;
        logBtn.disabled = true;
        previewEl.innerHTML = '';
        nameInput.focus();
      }));
    }
    renderList(foods.popular?.length ? foods.popular : foods.items || []);
    const filterFoods = debounce((term) => {
      const needle = term.trim().toLowerCase();
      const all = foods.items || [];
      renderList(needle ? all.filter((f) => f.name.toLowerCase().includes(needle) || String(f.category || '').toLowerCase().includes(needle)) : (foods.popular?.length ? foods.popular : all));
    }, 160);
    searchInput.addEventListener('input', () => filterFoods(searchInput.value));

    [nameInput, weightInput, servingsInput, mealSelect].forEach((el) => el.addEventListener('input', () => {
      if (el !== mealSelect) { analysis = null; logBtn.disabled = true; previewEl.innerHTML = ''; }
    }));

    function renderAnalysis(a) {
      const rows = [
        ['Calories', `${num(a.calories)} kcal`],
        ['Protein', `${num(a.protein_g, 1)} g`],
        ['Carbs', `${num(a.carbs_g, 1)} g`],
        ['Fat', `${num(a.fat_g, 1)} g`],
        ['Fibre', `${num(a.fiber_g, 1)} g`],
        ['Sodium', `${num(a.sodium_mg, 1)} mg`],
      ];
      previewEl.innerHTML = `<div class="modal-section">
        <h4>${escapeHtml(a.recognized_name || a.display_name || nameInput.value)} \u00b7 ${escapeHtml(a.confidence_label || '')} confidence</h4>
        <div class="food-preview-grid">
          ${rows.map(([k, v]) => `<div><small>${escapeHtml(k)}</small><strong>${escapeHtml(v)}</strong></div>`).join('')}
        </div>
        <p class="tiny muted">${escapeHtml(a.estimate_note || 'Estimated from the Meta-fit reference table.')}</p>
        ${a.matched === false ? `<div class="inline-note warm">${icon('info', 15)}<div>No close match in the reference table, so this is a generic estimate. You can adjust the name and weight and analyze again.</div></div>` : ''}
      </div>`;
    }

    function buildMealPayload(a) {
      return {
        date: s.date,
        meal_type: mealSelect.value,
        name: (a?.recognized_name || nameInput.value || '').trim(),
        weight_g: Number(weightInput.value),
        servings: Number(servingsInput.value),
        calories: Number(a?.calories ?? 0),
        protein_g: Number(a?.protein_g ?? 0),
        carbs_g: Number(a?.carbs_g ?? 0),
        fat_g: Number(a?.fat_g ?? 0),
        fiber_g: Number(a?.fiber_g ?? 0),
        sugar_g: Number(a?.sugar_g ?? 0),
        sodium_mg: Number(a?.sodium_mg ?? 0),
        potassium_mg: Number(a?.potassium_mg ?? 0),
        calcium_mg: Number(a?.calcium_mg ?? 0),
        iron_mg: Number(a?.iron_mg ?? 0),
        vitamins: a?.vitamins || [],
        micronutrients: a?.micronutrients || [],
        ingredients: a?.ingredients || [],
        confidence: Number(a?.confidence ?? 0.6),
        source: a?.source || 'database_estimate',
        image_url: a?.image_url || null,
        notes: a?.notes || null,
      };
    }

    analyzeBtn.addEventListener('click', async () => {
      clearFormErrors(form);
      const name = nameInput.value.trim();
      const weight = Number(weightInput.value);
      const servings = Number(servingsInput.value);
      if (name.length < 1) { setFieldError(form, 'name', 'Enter a food name.'); nameInput.focus(); return; }
      if (!Number.isFinite(weight) || weight <= 0 || weight > 5000) { setFieldError(form, 'weight_g', 'Enter a weight between 1 and 5000 g.'); weightInput.focus(); return; }
      if (!Number.isFinite(servings) || servings <= 0 || servings > 30) { setFieldError(form, 'servings', 'Enter between 0.1 and 30 servings.'); servingsInput.focus(); return; }
      setBusy(analyzeBtn, true, 'Analyzing\u2026');
      try {
        analysis = await api('/nutrition/analyze', { method: 'POST', body: { name, weight_g: weight, servings, meal_type: mealSelect.value } });
        renderAnalysis(analysis);
        logBtn.disabled = false;
        previewEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        setBusy(analyzeBtn, false);
      }
    });

    async function saveAnalysis(a, btn) {
      setBusy(btn, true, 'Logging\u2026');
      try {
        const payload = buildMealPayload(a);
        if (!payload.name) throw new Error('Food name is required.');
        await api('/nutrition/meals', { method: 'POST', body: payload });
        modal.close(true);
        toast(`${payload.name} logged.`);
        await reloadDayAndHistory();
        paint();
      } catch (err) {
        toast(err.message, 'error');
        setBusy(btn, false);
      }
    }

    logBtn.addEventListener('click', () => {
      if (!analysis) return;
      saveAnalysis(analysis, logBtn);
    });
  }

  function openScanModal() {
    const modal = openModal({
      title: 'Scan a meal',
      subtitle: 'Upload a clear photo of your plate. The image is stored with the logged meal.',
      body: `<div class="stack-sm">
        <label class="field">
          <span class="field-label">Meal photo</span>
          <input class="input" name="file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" required>
        </label>
        <label class="field">
          <span class="field-label">Optional hint <span class="optional">what is on the plate?</span></span>
          <input class="input" name="hint" type="text" maxlength="160" placeholder="e.g. grilled salmon with rice and salad">
        </label>
        <div class="inline-note">${icon('info', 15)}<div>If the server has no vision provider configured, enter the food name and weight manually after upload and run a transparent reference estimate.</div></div>
        <div data-scan-result></div>
      </div>`,
      footer: `<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button>
        <button class="btn btn-plum" type="button" data-run-scan>${icon('scan', 15)} Scan photo</button>`,
    });
    const runBtn = modal.footer.querySelector('[data-run-scan]');
    const resultEl = modal.body.querySelector('[data-scan-result]');

    runBtn.addEventListener('click', async () => {
      const file = modal.body.querySelector('[name="file"]')?.files?.[0];
      if (!file) { toast('Choose an image first.', 'warning'); return; }
      const hint = modal.body.querySelector('[name="hint"]')?.value.trim() || '';
      const fd = new FormData();
      fd.append('file', file);
      if (hint) fd.append('hint', hint);
      setBusy(runBtn, true, 'Scanning\u2026');
      try {
        const res = await api('/nutrition/scan', { method: 'POST', form: fd });
        if (res.status === 'analyzed' && res.analysis) {
          const a = res.analysis;
          resultEl.innerHTML = `<div class="modal-section">
            <h4>Photo estimate \u00b7 ${escapeHtml(a.recognized_name || '')}</h4>
            <div class="food-preview-grid">
              <div><small>Calories</small><strong>${num(a.calories)} kcal</strong></div>
              <div><small>Protein</small><strong>${num(a.protein_g, 1)} g</strong></div>
              <div><small>Carbs</small><strong>${num(a.carbs_g, 1)} g</strong></div>
              <div><small>Fat</small><strong>${num(a.fat_g, 1)} g</strong></div>
            </div>
            <p class="tiny muted">${escapeHtml(a.estimate_note || '')}</p>
            <div class="row wrap gap-sm">
              <select class="select" name="scan_meal_type" style="max-width:200px">${mealTypeOptions('lunch')}</select>
              <button class="btn btn-primary btn-sm" type="button" data-log-scan>${icon('check', 15)} Log this meal</button>
            </div>
          </div>`;
          resultEl.querySelector('[data-log-scan]')?.addEventListener('click', async (e) => {
            const mt = resultEl.querySelector('[name="scan_meal_type"]')?.value || 'lunch';
            const btn = e.currentTarget;
            setBusy(btn, true, 'Logging\u2026');
            try {
              await api('/nutrition/meals', {
                method: 'POST',
                body: {
                  date: s.date, meal_type: mt, name: a.recognized_name || a.display_name || 'Scanned meal',
                  weight_g: Number(a.weight_g || a.total_weight_g || 100), servings: Number(a.servings || 1),
                  calories: Number(a.calories || 0), protein_g: Number(a.protein_g || 0), carbs_g: Number(a.carbs_g || 0), fat_g: Number(a.fat_g || 0),
                  fiber_g: Number(a.fiber_g || 0), sugar_g: Number(a.sugar_g || 0), sodium_mg: Number(a.sodium_mg || 0), potassium_mg: Number(a.potassium_mg || 0),
                  calcium_mg: Number(a.calcium_mg || 0), iron_mg: Number(a.iron_mg || 0), vitamins: a.vitamins || [], micronutrients: a.micronutrients || [],
                  ingredients: a.ingredients || [], confidence: Number(a.confidence || 0.6), source: a.source || 'vision_estimate', image_url: a.image_url || res.image_url || null, notes: a.notes || null,
                },
              });
              modal.close(true);
              toast('Scanned meal logged.');
              await reloadDayAndHistory();
              paint();
            } catch (err) {
              toast(err.message, 'error');
              setBusy(btn, false);
            }
          });
        } else {
          const suggestions = res.suggestions || [];
          resultEl.innerHTML = `<div class="modal-section">
            <h4>Vision not available</h4>
            <p class="small muted">${escapeHtml(res.message || 'Enter the food name and weight to analyze manually.')}</p>
            <div class="chips-wrap">${suggestions.map((f) => `<button class="chip chip-plum" type="button" data-scan-suggest="${escapeHtml(f.name)}" data-scan-weight="${num(f.default_serving_g || 100)}">${icon('plus', 12)} ${escapeHtml(f.name)}</button>`).join('')}</div>
            <button class="btn btn-soft btn-sm" type="button" data-open-manual>${icon('apple', 15)} Enter food manually</button>
          </div>`;
          resultEl.querySelectorAll('[data-scan-suggest]').forEach((b) => b.addEventListener('click', () => {
            modal.close(true);
            openAddFoodModal('lunch');
            const m = document.querySelector('.modal-layer:last-child');
            const nameEl = m?.querySelector('[name="name"]');
            const weightEl = m?.querySelector('[name="weight_g"]');
            if (nameEl) nameEl.value = b.dataset.scanSuggest;
            if (weightEl) weightEl.value = b.dataset.scanWeight;
          }));
          resultEl.querySelector('[data-open-manual]')?.addEventListener('click', () => { modal.close(true); openAddFoodModal('lunch'); });
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        setBusy(runBtn, false);
      }
    });
  }

  await load(true);

  return () => {};
}
