// Analytics: weekly / monthly / daily reports, trends, adherence matrix and daily snapshot.
import { api, state, escapeHtml, num, fmtDate, formatWeight, formatDistance, toast } from './app.js';
import { icon } from './icons.js';
import { C, ring, barChart, lineChart, mountChart, compact } from './charts.js';
import { loadingHtml, errorHtml, demoBannerHtml, bindRetry, emptyState, fmtDateTime } from './ui.js';

const PERIODS = [
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'daily', label: 'Daily' },
];

function pct(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

export async function render(page, ctx) {
  const startPeriod = ['weekly', 'monthly', 'daily'].includes(ctx?.query?.period) ? ctx.query.period : 'weekly';
  const s = { period: startPeriod, data: null, daily: null, loading: true, error: '', refreshing: false };
  page.innerHTML = `<div id="analytics-root">${loadingHtml('Crunching your analytics\u2026')}</div>`;
  const root = page.querySelector('#analytics-root');

  async function load(showLoading = true) {
    if (showLoading) { s.loading = true; paint(); }
    else { s.refreshing = true; }
    try {
      const [data, daily] = await Promise.all([
        api(`/analytics/overview?period=${s.period}`),
        api('/analytics/daily-report').catch(() => null),
      ]);
      s.data = data; s.daily = daily; s.error = '';
    } catch (err) {
      s.error = err?.message || 'Unable to load analytics.';
    } finally {
      s.loading = false; s.refreshing = false;
      paint();
    }
  }

  async function switchPeriod(period) {
    if (s.period === period) return;
    s.period = period;
    try {
      s.data = await api(`/analytics/overview?period=${period}`);
      s.error = '';
      paint();
      window.history.replaceState(null, '', `#/app/analytics?period=${period}`);
    } catch (err) { toast(err.message, 'error'); }
  }

  function heroRing(overall) {
    return ring({
      percent: pct(overall), size: 152, stroke: 13, ticks: true,
      from: '#E8C9B8', to: '#CFE0C7', track: 'rgba(255,255,255,.16)',
      center: `<strong>${num(overall)}</strong><span>/ 100 index</span>`,
    });
  }

  function tile({ iconName, label, value, unit = '', note = '' }) {
    return `<div class="sm-tile">
      <div class="sm-top"><small>${escapeHtml(label)}</small><span class="sm-icon">${icon(iconName, 16)}</span></div>
      <strong>${value}${unit ? `<small>${escapeHtml(unit)}</small>` : ''}</strong>
      <span class="sm-note">${escapeHtml(note || '')}</span>
    </div>`;
  }

  function heroMarkup() {
    const d = s.data;
    const sum = d.summary || {};
    const w = sum.weight || {}; const cal = sum.calories || {}; const macro = sum.macros || {};
    const wk = sum.workouts || {}; const st = sum.steps || {}; const en = sum.endurance || {};
    const fp = d.fitness_progress || {};
    const goal = d.goal || {};
    const dq = d.data_quality || {};
    const rep = d.report || {};
    const highlights = rep.highlights || [];

    return `<section class="analytics-hero">
      <div class="ah-copy">
        <span class="eyebrow">${escapeHtml(d.period_label || 'Report')} \u00b7 ${escapeHtml(d.window_label || '')}</span>
        <h2>${escapeHtml(d.period_label || 'Your report')} for ${escapeHtml(goal.label || 'your goal')}</h2>
        <p>${escapeHtml(highlights[0] || fp.disclaimer || 'Trends are computed only from records stored in your workspace.')}${highlights[1] ? ` ${escapeHtml(highlights[1])}` : ''}</p>
        <div class="ah-chips">
          <span class="chip">${icon('target', 13)} ${escapeHtml(goal.label || 'Goal')}</span>
          <span class="chip">${icon('calendar', 13)} ${escapeHtml(fmtDate(d.start, { day: 'numeric', month: 'short' }))} \u2013 ${escapeHtml(fmtDate(d.end, { day: 'numeric', month: 'short', year: 'numeric' }))}</span>
          <span class="chip">${icon('shield', 13)} Data quality: ${escapeHtml(dq.level || 'n/a')}${dq.note ? ` \u00b7 ${escapeHtml(dq.note)}` : ''}</span>
          <span class="chip">${icon('layers', 13)} ${num(d.range_days)}-day window</span>
        </div>
      </div>
      <div class="analytics-ring">${heroRing(fp.overall || 0)}</div>
      <div class="ah-stats">
        <div><span>Fitness progress</span><strong>${escapeHtml(fp.label || '\u2014')}</strong></div>
        <div><span>Current weight</span><strong>${w.current != null ? formatWeight(w.current) : '\u2014'}</strong></div>
        <div><span>Target weight</span><strong>${w.target != null ? formatWeight(w.target) : '\u2014'}</strong></div>
        <div><span>Avg intake / target</span><strong>${num(cal.avg_intake ?? 0)} / ${num(cal.target ?? 0)} kcal</strong></div>
        <div><span>Avg protein / target</span><strong>${num(macro.protein_g ?? 0, 1)} / ${num(macro.protein_target_g ?? 0)} g</strong></div>
        <div><span>Avg steps / goal</span><strong>${compact(st.avg || 0)} / ${compact(st.goal || 0)}</strong></div>
      </div>
    </section>`;
  }

  function matrixMarkup() {
    const d = s.data;
    const sum = d.summary || {};
    const w = sum.weight || {}; const cal = sum.calories || {}; const macro = sum.macros || {};
    const wk = sum.workouts || {}; const st = sum.steps || {}; const dist = sum.distance || {};
    const act = sum.active_minutes || {}; const en = sum.endurance || {};
    const weightProgress = w.progress_pct != null ? `${num(w.progress_pct)}% to target` : 'No target set';
    const weightDelta = w.period_change != null ? `${w.period_change > 0 ? '+' : ''}${num(w.period_change, 1)} kg this window` : '';
    return `<div class="summary-matrix">
      ${tile({ iconName: 'flame', label: 'Calories', value: num(cal.avg_intake ?? 0), unit: 'kcal / day',
        note: `${cal.delta != null ? `${cal.delta > 0 ? '+' : ''}${num(cal.delta)} kcal vs target` : 'No target'} \u00b7 ${num(cal.logged_days ?? 0)} logged days \u00b7 ${num(cal.adherence_pct ?? 0)}% adherence` })}
      ${tile({ iconName: 'apple', label: 'Protein', value: num(macro.protein_g ?? 0, 1), unit: 'g / day',
        note: `Target ${num(macro.protein_target_g ?? 0)} g \u00b7 hit on ${num(macro.protein_hit_days ?? 0)} of ${num(macro.logged_days ?? 0)} logged days` })}
      ${tile({ iconName: 'footsteps', label: 'Steps', value: compact(st.avg || 0), unit: '/ day',
        note: `Goal ${compact(st.goal || 0)} \u00b7 met on ${num(st.goal_days ?? 0)} of ${num(st.tracked_days ?? 0)} tracked days` })}
      ${tile({ iconName: 'dumbbell', label: 'Training', value: num(wk.consistency_pct ?? 0), unit: '% consistency',
        note: `${num(wk.completed ?? 0)} of ${num(wk.scheduled ?? 0)} completed \u00b7 ${compact(wk.volume_kg || 0)} kg volume \u00b7 ${num(wk.week_completed ?? 0)}/${num(wk.week_target ?? 0)} this week` })}
      ${tile({ iconName: 'scale', label: 'Body weight', value: w.current != null ? `${num(w.current, 1)}` : '\u2014', unit: 'kg',
        note: `${weightProgress}${weightDelta ? ` \u00b7 ${weightDelta}` : ''} \u00b7 ${num(w.weigh_ins_period ?? 0)} weigh-ins` })}
      ${tile({ iconName: 'route', label: 'Distance', value: num(dist.total_km ?? 0, 1), unit: 'km',
        note: `${num(dist.sessions ?? 0)} GPS sessions \u00b7 ${num(dist.session_distance_km ?? 0, 1)} km in sessions` })}
      ${tile({ iconName: 'timer', label: 'Active time', value: compact(act.total || 0), unit: 'min',
        note: `${num(act.avg_per_tracked_day ?? 0)} min per tracked day` })}
      ${tile({ iconName: 'heart', label: 'Endurance', value: escapeHtml(en.trend || '\u2014'), unit: '',
        note: `${en.avg_pace ? `Pace ${escapeHtml(en.avg_pace)} /km` : 'No pace yet'} \u00b7 ${en.avg_speed_kmh != null ? `${num(en.avg_speed_kmh, 1)} km/h` : 'no speed'} \u00b7 ${escapeHtml(en.confidence || 'n/a')} confidence` })}
    </div>`;
  }

  function progressMarkup() {
    const fp = s.data.fitness_progress || {};
    const comps = fp.components || [];
    return `<section class="card">
      <div class="card-head">
        <div>
          <span class="eyebrow">Adherence</span>
          <h3>Fitness progress breakdown</h3>
          <p class="card-sub">${escapeHtml(fp.disclaimer || 'Coaching index based on adherence signals.')}</p>
        </div>
        <span class="chip ${(fp.overall || 0) >= 70 ? 'chip-sage' : 'chip-apricot'}">${num(fp.overall ?? 0)} / 100 \u00b7 ${escapeHtml(fp.label || '')}</span>
      </div>
      ${comps.length ? `<div class="comp-list">${comps.map((c) => `<div class="comp-row">
        <div class="comp-head"><strong>${escapeHtml(c.label)}</strong><span>${num(c.score)}/100${c.value ? ` \u00b7 ${escapeHtml(c.value)}` : ''}</span></div>
        <div class="comp-track"><i style="width:${pct(c.score)}%;${Number(c.score) >= 80 ? '' : Number(c.score) < 50 ? 'background:linear-gradient(90deg,var(--apricot),var(--warn));' : ''}"></i></div>
        <span class="comp-detail">${escapeHtml(c.detail || '')}${c.weight != null ? ` \u00b7 weight ${Math.round(Number(c.weight) * 100)}%` : ''}</span>
      </div>`).join('')}</div>` : emptyState('No signals yet', 'Log nutrition, activity and workouts to build this index.', 'chart')}
    </section>`;
  }

  function reportMarkup() {
    const d = s.data;
    const rep = d.report || {};
    const highlights = rep.highlights || [];
    const dq = rep.data_quality || d.data_quality || {};
    return `<section class="card">
      <div class="card-head">
        <div>
          <span class="eyebrow">Report</span>
          <h3>${escapeHtml(rep.title || d.period_label || 'Report')}</h3>
          <p class="card-sub">${escapeHtml(rep.window_label || d.window_label || '')} \u00b7 generated ${escapeHtml(fmtDateTime(rep.generated_at || d.generated_at))}</p>
        </div>
        <button class="icon-btn sm" type="button" data-refresh aria-label="Refresh report" title="Refresh report">${icon('refresh', 16)}</button>
      </div>
      <div class="report-meta">
        <span class="chip chip-ghost">${icon('calendar', 12)} ${escapeHtml(fmtDate(rep.start || d.start, { day: 'numeric', month: 'short' }))} \u2013 ${escapeHtml(fmtDate(rep.end || d.end, { day: 'numeric', month: 'short' }))}</span>
        <span class="chip ${dq.level === 'good' ? 'chip-sage' : 'chip-apricot'}">${icon('shield', 12)} ${escapeHtml(dq.level || 'n/a')}${dq.note ? ` \u00b7 ${escapeHtml(dq.note)}` : ''}</span>
        ${dq.tracked_days != null ? `<span class="chip chip-ghost">${icon('layers', 12)} ${num(dq.tracked_days)} tracked days</span>` : ''}
      </div>
      ${highlights.length ? `<ul class="highlight-list">${highlights.map((h) => `<li>${icon('checkCircle', 15)}<span>${escapeHtml(h)}</span></li>`).join('')}</ul>` : emptyState('No report highlights yet', 'Once there are records in this window, key findings will be written here.', 'chart')}
      <p class="tiny muted" style="margin-top:.8rem">${escapeHtml(rep.disclaimer || 'Analytics use stored records and clearly labelled estimates. They are coaching insights, not medical measurements.')}</p>
    </section>`;
  }

  function chartsMarkup() {
    const d = s.data;
    const series = d.series || [];
    return `<div class="chart-grid">
      <section class="card chart-card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Body weight</span>
            <h3>Weight trend</h3>
            <p class="card-sub">${(d.summary?.weight?.current != null) ? `Currently ${formatWeight(d.summary.weight.current)}${d.summary?.weight?.target != null ? ` toward ${formatWeight(d.summary.weight.target)}` : ''}.` : 'Log weigh-ins to build a trend.'}</p>
          </div>
        </div>
        <div class="chart-wrap" id="an-weight-chart"></div>
      </section>
      <section class="card chart-card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Energy</span>
            <h3>Intake vs burn</h3>
            <p class="card-sub">Average daily intake and active burn per ${s.period === 'daily' ? 'day' : s.period === 'monthly' ? 'month' : 'week'} against your target.</p>
          </div>
        </div>
        <div class="chart-wrap" id="an-energy-chart"></div>
      </section>
      <section class="card chart-card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Movement</span>
            <h3>Steps &amp; distance</h3>
            <p class="card-sub">Step average per bucket with your daily step goal.</p>
          </div>
        </div>
        <div class="chart-wrap" id="an-steps-chart"></div>
      </section>
      <section class="card chart-card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Training</span>
            <h3>Strength volume</h3>
            <p class="card-sub">Logged volume (kg) from completed workouts in each bucket.</p>
          </div>
        </div>
        <div class="chart-wrap" id="an-volume-chart"></div>
      </section>
    </div>
    ${series.length === 0 ? '' : ''}`;
  }

  function dailyReportMarkup() {
    const r = s.daily;
    if (!r) return '';
    const lines = r.lines || [];
    return `<section class="card">
      <div class="card-head">
        <div>
          <span class="eyebrow">Today \u00b7 ${escapeHtml(fmtDate(r.date, { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
          <h3>${escapeHtml(r.title || 'Daily report')}</h3>
          <p class="card-sub">A plain-language snapshot generated from today's stored records${r.generated_at ? ` \u00b7 updated ${escapeHtml(fmtDateTime(r.generated_at))}` : ''}.</p>
        </div>
        <span class="chip chip-plum">${icon('sun', 13)} Daily snapshot</span>
      </div>
      ${lines.length ? `<ul class="highlight-list">${lines.map((l) => `<li>${icon('info', 15)}<span>${escapeHtml(l)}</span></li>`).join('')}</ul>` : emptyState('Nothing to report yet', 'Log meals, movement or a workout and this snapshot fills in.', 'sun')}
    </section>`;
  }

  function paint() {
    if (!root.isConnected) return;
    if (s.loading && !s.data) { root.innerHTML = loadingHtml('Crunching your analytics\u2026'); return; }
    if (s.error && !s.data) { root.innerHTML = errorHtml(s.error); bindRetry(root, () => load(true)); return; }
    const d = s.data;
    root.innerHTML = `<div class="stack">
      ${demoBannerHtml()}
      <div class="section-head">
        <div>
          <span class="eyebrow">Analytics</span>
          <h2>Progress you can explain</h2>
          <p class="muted small">Every figure below is rolled up from your logged records. Choose a reporting window to change the lens.</p>
        </div>
        <div class="row wrap gap-sm">
          <div class="segmented" role="tablist" aria-label="Report period">
            ${PERIODS.map((p) => `<button class="seg-btn ${s.period === p.key ? 'active' : ''}" type="button" role="tab" aria-selected="${s.period === p.key}" data-period="${p.key}">${p.label}</button>`).join('')}
          </div>
          <button class="btn btn-soft btn-sm" type="button" data-refresh ${s.refreshing ? 'disabled' : ''}>${icon('refresh', 15)} Refresh</button>
        </div>
      </div>
      ${s.error ? `<div class="inline-note danger">${icon('alert', 16)}<div>${escapeHtml(s.error)}</div></div>` : ''}
      ${heroMarkup()}
      ${matrixMarkup()}
      ${chartsMarkup()}
      <div class="content-grid two-col">
        ${progressMarkup()}
        ${reportMarkup()}
      </div>
      ${dailyReportMarkup()}
    </div>`;
    bind();
    mountCharts();
  }

  function bind() {
    root.querySelectorAll('[data-period]').forEach((b) => b.addEventListener('click', () => switchPeriod(b.dataset.period)));
    root.querySelectorAll('[data-refresh]').forEach((b) => b.addEventListener('click', async () => {
      if (s.refreshing) return;
      s.refreshing = true; paint();
      await load(false);
      toast('Report refreshed.', 'success');
    }));
  }

  function mountCharts() {
    const d = s.data;
    if (!d) return;
    const series = d.series || [];
    const labels = series.map((p) => p.short_label || p.label || p.key);
    const weightPts = d.weight_points || [];

    const wEl = root.querySelector('#an-weight-chart');
    if (wEl) {
      if (weightPts.length >= 1) {
        mountChart(wEl, (w) => lineChart({
          width: w, height: 232, labels: weightPts.map((p) => p.label || p.date),
          series: [{ name: 'Weight (kg)', color: C.plum, data: weightPts.map((p) => p.weight_kg) }],
          target: d.summary?.weight?.target ?? null, targetLabel: `Target ${num(d.summary?.weight?.target ?? 0, 1)} kg`,
          valueFormat: (v) => `${num(v, 1)}`, legend: false, dots: weightPts.length <= 40,
        }));
      } else wEl.innerHTML = emptyState('No weigh-ins yet', 'Log your weight from Profile & Settings to see the trend.', 'scale');
    }

    const eEl = root.querySelector('#an-energy-chart');
    if (eEl && series.length) {
      mountChart(eEl, (w) => barChart({
        width: w, height: 232, labels,
        series: [
          { name: 'Intake', color: C.plum, data: series.map((p) => p.calories_in) },
          { name: 'Burned', color: C.sageDeep, data: series.map((p) => p.calories_burned) },
        ],
        target: d.targets?.calorie_target ?? null,
        targetLabel: `Target ${num(d.targets?.calorie_target ?? 0)}`,
        valueFormat: (v) => compact(v), legend: true,
      }));
    } else if (eEl) eEl.innerHTML = emptyState('No energy data yet', 'Log meals and activity to see intake versus burn.', 'flame');

    const stEl = root.querySelector('#an-steps-chart');
    if (stEl && series.length) {
      mountChart(stEl, (w) => barChart({
        width: w, height: 232, labels,
        series: [{ name: 'Steps', color: C.apricotDeep, data: series.map((p) => p.steps) }],
        target: d.targets?.step_goal ?? null,
        targetLabel: `Goal ${compact(d.targets?.step_goal ?? 0)}`,
        valueFormat: (v) => compact(v), legend: false,
      }));
    } else if (stEl) stEl.innerHTML = emptyState('No movement data yet', 'Log steps or a session to see this chart.', 'footsteps');

    const vEl = root.querySelector('#an-volume-chart');
    if (vEl && series.length) {
      mountChart(vEl, (w) => barChart({
        width: w, height: 232, labels,
        series: [{ name: 'Volume (kg)', color: C.evergreen, data: series.map((p) => p.workout_volume_kg ?? 0) }],
        valueFormat: (v) => `${compact(v)} kg`, legend: false,
      }));
    } else if (vEl) vEl.innerHTML = emptyState('No workout volume yet', 'Complete a strength session to see training volume.', 'dumbbell');
  }

  await load(true);
  return () => {};
}
