// Home dashboard: today's rings, weekly trends, AI brief and quick actions.
import { api, state, escapeHtml, num, formatWeight, formatVolume, formatDistance, greeting } from './app.js';
import { icon } from './icons.js';
import { C, ring, lineChart, barChart, donutChart, mountChart, compact } from './charts.js';
import { loadingHtml, errorHtml, demoBannerHtml, bindRetry, emptyState } from './ui.js';

function pct(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

function miniRing({ percent, center, title, note, from, to }) {
  return `<div class="mini-ring-card">
    <div class="mini-ring-svg">${ring({ percent: pct(percent), size: 112, stroke: 10, from, to, center })}</div>
    <strong>${escapeHtml(title)}</strong>
    <small>${escapeHtml(note)}</small>
  </div>`;
}

export async function render(page, ctx) {
  page.innerHTML = `<div class="stack">${loadingHtml('Loading your dashboard\u2026')}</div>`;
  let data;
  try {
    data = await api('/dashboard');
  } catch (err) {
    page.innerHTML = errorHtml(err.message);
    bindRetry(page, () => { render(page, ctx); });
    return;
  }

  const today = data.today || {};
  const nut = today.nutrition || {};
  const act = today.activity || {};
  const wkt = today.workouts || {};
  const wgt = today.weight || {};
  const targets = data.targets || {};
  const weekly = data.weekly || {};
  const days = weekly.days || [];
  const progress = data.fitness_progress || {};
  const components = progress.components || [];
  const overview = data.ai_overview || {};
  const macros = data.macro_distribution || [];
  const notifications = data.notifications || [];
  const overall = Number(progress.overall) || 0;

  state.notifications = notifications;
  window.dispatchEvent(new CustomEvent('mf:notifications', { detail: notifications }));

  const info = data.user || state.user || {};
  const name = String(state.profile?.full_name || info.name || '').trim();
  const first = name ? name.split(/\s+/)[0] : '';

  const heroRing = ring({
    percent: pct(overall), size: 172, stroke: 13, ticks: true,
    from: '#E8C9B8', to: '#CFE0C7', track: 'rgba(255,255,255,.16)',
    center: `<strong>${Math.round(overall)}</strong><span>of 100</span>`,
  });

  const macroColors = { protein: C.evergreen, carbs: C.plum, fat: C.apricotDeep };
  const macroSegments = macros.map((m) => ({
    label: m.label,
    value: Number(m.grams) || 0,
    display: `${num(m.grams, 0)} g`,
    color: macroColors[m.key] || C.lilac,
  }));

  const goalLabel = data.profile?.goal_label || targets.goal_label || 'Your plan';
  const calorieRemaining = Number(nut.calorie_remaining);
  const remainingText = Number.isFinite(calorieRemaining)
    ? (calorieRemaining >= 0 ? `${num(calorieRemaining)} kcal left today` : `${num(Math.abs(calorieRemaining))} kcal over target`)
    : 'No intake logged yet';

  const notifCards = notifications.length
    ? notifications.map((n) => `<a class="notif-card" href="${escapeHtml(n.route || '#/app/home')}">
        <span class="notif-dot tone-${escapeHtml(n.tone || 'info')}"></span>
        <div><strong>${escapeHtml(n.title || 'Update')}</strong><p>${escapeHtml(n.text || '')}</p></div>
        ${icon('chevronRight', 15)}
      </a>`).join('')
    : emptyState('All clear', 'No new notifications right now.', 'bell');

  const quickActions = [
    { href: '#/app/nutrition', iconName: 'apple', label: 'Log a meal' },
    { href: '#/app/nutrition', iconName: 'droplet', label: 'Log water' },
    { href: '#/app/activity', iconName: 'footsteps', label: 'Log steps' },
    { href: '#/app/workouts', iconName: 'dumbbell', label: 'Plan a workout' },
    { href: '#/app/insights', iconName: 'sparkles', label: 'Ask Meta-fit AI' },
    { href: '#/app/analytics', iconName: 'chart', label: 'Open analytics' },
  ];

  const focusItems = [
    { iconName: 'apple', label: 'Nutrition', value: nut.has_data ? `${num(nut.calories)} / ${num(nut.calorie_target)} kcal` : 'No meals logged', href: '#/app/nutrition' },
    { iconName: 'footsteps', label: 'Movement', value: act.has_data ? `${num(act.steps)} steps \u00b7 ${formatDistance(act.distance_km)}` : 'No activity logged', href: '#/app/activity' },
    { iconName: 'dumbbell', label: 'Training', value: wkt.items?.length ? `${wkt.completed || 0} of ${wkt.planned || 0} done` : (wkt.rest_day ? 'Rest day' : 'Nothing scheduled'), href: '#/app/workouts' },
    { iconName: 'scale', label: 'Body weight', value: wgt.current_kg != null ? `${formatWeight(wgt.current_kg)}${wgt.change_7d != null ? ` (${wgt.change_7d > 0 ? '+' : ''}${num(wgt.change_7d, 1)} kg 7d)` : ''}` : 'No weigh-in yet', href: '#/app/settings' },
  ];

  page.innerHTML = `<div class="stack">
    ${demoBannerHtml()}

    <section class="home-hero">
      <div class="home-hero-copy">
        <span class="eyebrow">${escapeHtml(data.date_label || greeting(first))}</span>
        <h2>${escapeHtml(overview.headline || greeting(first) + ' \u2014 here is today at a glance')}</h2>
        <p>${escapeHtml(remainingText)}. ${escapeHtml(data.profile?.goal_label ? `Current focus: ${data.profile.goal_label}.` : '')}</p>
        <div class="home-hero-chips">
          <span class="chip plum">${icon('target', 13)} ${escapeHtml(goalLabel)}</span>
          <span class="chip">${icon('flame', 13)} ${num(nut.calories)} kcal in</span>
          <span class="chip">${icon('footsteps', 13)} ${num(act.steps)} steps</span>
          <span class="chip">${icon('sparkles', 13)} Confidence: ${escapeHtml(overview.confidence_label || '\u2014')}</span>
        </div>
      </div>
      <div class="home-ring">
        ${heroRing}
        <small>Fitness progress index${progress.label ? ` \u00b7 ${escapeHtml(progress.label)}` : ''}</small>
      </div>
    </section>

    <div class="home-grid">
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Today</span>
              <h3>Daily rings</h3>
              <p class="card-sub">Progress against the targets from your profile.</p>
            </div>
            <a class="btn btn-soft btn-sm" href="#/app/analytics">${icon('chart', 15)} Full report</a>
          </div>
          <div class="home-ring-grid">
            ${miniRing({
              percent: nut.calorie_percent, from: C.lilac, to: C.plum,
              center: `<strong>${compact(nut.calories || 0)}</strong><span>of ${num(nut.calorie_target || 0)}</span>`,
              title: 'Calories', note: `${num(nut.calories, 0)} kcal \u00b7 ${num(nut.protein_g, 0)} g protein`,
            })}
            ${miniRing({
              percent: nut.protein_percent, from: C.sage, to: C.evergreen,
              center: `<strong>${num(nut.protein_g || 0)}g</strong><span>of ${num(nut.protein_target_g || 0)}g</span>`,
              title: 'Protein', note: `${num(nut.carbs_g, 0)} g carbs \u00b7 ${num(nut.fat_g, 0)} g fat`,
            })}
            ${miniRing({
              percent: act.step_percent, from: C.apricot, to: C.apricotDeep,
              center: `<strong>${compact(act.steps || 0)}</strong><span>of ${compact(act.step_goal || 0)}</span>`,
              title: 'Steps', note: `${num(act.active_minutes || 0)} active min \u00b7 ${formatDistance(act.distance_km)}`,
            })}
            ${miniRing({
              percent: nut.water_percent, from: C.sage, to: C.plum,
              center: `<strong>${num(nut.water_ml || 0)}</strong><span>ml</span>`,
              title: 'Water', note: `Goal ${num(nut.water_goal_ml || 0)} ml`,
            })}
          </div>
        </section>

        <section class="card chart-card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Last 7 days</span>
              <h3>Energy balance</h3>
              <p class="card-sub">Daily intake vs burn against your ${num(weekly.calorie_target || targets.calorie_target || 0)} kcal target. Average intake ${num(weekly.avg_calories || 0)} kcal.</p>
            </div>
          </div>
          <div class="chart-wrap" id="dash-energy-chart"></div>
        </section>

        <section class="card chart-card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Movement</span>
              <h3>Daily steps</h3>
              <p class="card-sub">7-day average ${num(weekly.avg_steps || 0)} steps against a ${num(weekly.step_goal || targets.step_goal || 0)} step goal.</p>
            </div>
          </div>
          <div class="chart-wrap" id="dash-steps-chart"></div>
        </section>
      </div>

      <div class="stack">
        <section class="card today-card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Snapshot</span>
              <h3>Today at a glance</h3>
            </div>
          </div>
          <div class="today-list">
            ${focusItems.map((it) => `<a class="today-item" href="${it.href}">
              <span class="stat-icon">${icon(it.iconName, 16)}</span>
              <div class="grow"><strong>${escapeHtml(it.label)}</strong><br><span>${escapeHtml(it.value)}</span></div>
              ${icon('chevronRight', 15)}
            </a>`).join('')}
          </div>
          ${wkt.items?.length ? `<div class="today-list">
            ${wkt.items.slice(0, 2).map((w) => `<a class="today-item" href="#/app/workouts">
              <span class="stat-icon">${icon('dumbbell', 16)}</span>
              <div class="grow"><strong>${escapeHtml(w.name)}</strong><br><span>${escapeHtml(w.focus || '')} \u00b7 ${num(w.duration_min)} min \u00b7 ${escapeHtml(w.status_label || w.status || '')}</span></div>
              <span class="badge ${w.status === 'completed' ? 'ok' : ''}">${escapeHtml(w.status_label || w.status || '')}</span>
            </a>`).join('')}
          </div>` : ''}
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Shortcuts</span>
              <h3>Quick actions</h3>
            </div>
          </div>
          <div class="quick-actions">
            ${quickActions.map((a) => `<a class="quick-action" href="${a.href}"><span class="stat-icon">${icon(a.iconName, 15)}</span>${escapeHtml(a.label)}</a>`).join('')}
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Signals</span>
              <h3>Notifications</h3>
            </div>
            <a class="btn btn-ghost btn-xs" href="#/app/insights">${icon('sparkles', 14)} Insights</a>
          </div>
          <div class="notif-list-home">${notifCards}</div>
        </section>
      </div>
    </div>

    <div class="content-grid two-col">
      <section class="card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Nutrition</span>
            <h3>Macro distribution today</h3>
            <p class="card-sub">Share of logged energy from protein, carbohydrate and fat.</p>
          </div>
          <a class="btn btn-soft btn-sm" href="#/app/nutrition">${icon('apple', 15)} Open nutrition</a>
        </div>
        ${macros.length
          ? donutChart({
              size: 178, thickness: 22, segments: macroSegments, legend: true,
              centerValue: num(nut.calories || 0), centerLabel: 'kcal today', emptyText: 'No meals yet',
            })
          : emptyState('No meals logged today', 'Add a meal to see your macro split.', 'apple', `<a class="btn btn-primary btn-sm" href="#/app/nutrition">Log food</a>`)}
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Adherence</span>
            <h3>Fitness progress</h3>
            <p class="card-sub">${escapeHtml(progress.disclaimer || 'Coaching index based on adherence signals.')}</p>
          </div>
          <span class="chip ${overall >= 70 ? 'chip-sage' : 'chip-apricot'}">${Math.round(overall)} / 100 \u00b7 ${escapeHtml(progress.label || '')}</span>
        </div>
        ${components.length
          ? `<div class="comp-list">${components.map((c) => `<div class="comp-row">
              <div class="comp-head"><strong>${escapeHtml(c.label)}</strong><span>${num(c.score)}/100 \u00b7 ${escapeHtml(c.value || '')}</span></div>
              <div class="comp-track"><i style="width:${pct(c.score)}%"></i></div>
              <span class="comp-detail">${escapeHtml(c.detail || '')}</span>
            </div>`).join('')}</div>`
          : emptyState('Not enough signals yet', 'Log meals, activity and workouts to build your progress index.', 'chart')}
      </section>
    </div>

    <section class="card">
      <div class="card-head">
        <div>
          <span class="eyebrow">${escapeHtml(overview.engine || 'Meta-fit intelligence')}</span>
          <h3>Intelligence overview</h3>
          <p class="card-sub">${escapeHtml(overview.headline || '')}</p>
        </div>
        <button class="btn btn-ai btn-sm" type="button" data-open-ai>${icon('sparkles', 15)} Ask a question</button>
      </div>
      <div class="today-split">
        <div class="today-list">
          ${(overview.items || []).map((it) => `<div class="today-item">
            <div class="grow"><strong>${escapeHtml(it.label)}</strong><br><span>${escapeHtml(it.text)}</span></div>
            <span class="badge ${it.tone === 'positive' ? 'ok' : it.tone === 'attention' ? 'warn' : 'neutral'}">${escapeHtml(it.tone || 'info')}</span>
          </div>`).join('') || emptyState('No overview yet', 'Once you log a few days of data, Meta-fit will summarise it here.', 'sparkles')}
        </div>
        <div class="stack-sm">
          ${(overview.attention || []).length ? `<div class="inline-note warm">${icon('alert', 16)}<div><strong>Needs attention</strong><br>${overview.attention.map((a) => escapeHtml(a)).join('<br>')}</div></div>` : `<div class="inline-note sage">${icon('checkCircle', 16)}<div>Nothing needs urgent attention today.</div></div>`}
          <div class="inline-note">${icon('info', 16)}<div>${escapeHtml(progress.disclaimer || 'Coaching insights are estimates based on your logged records, not medical advice.')}</div></div>
        </div>
      </div>
    </section>
  </div>`;

  page.querySelector('[data-open-ai]')?.addEventListener('click', () => ctx.openAi('How am I doing today?'));

  if (days.length) {
    mountChart(page.querySelector('#dash-energy-chart'), (w) => barChart({
      width: w, height: 236,
      labels: days.map((d) => d.label || ''),
      series: [
        { name: 'Intake', color: C.plum, data: days.map((d) => d.calories_in) },
        { name: 'Burned', color: C.sageDeep, data: days.map((d) => d.calories_burned) },
      ],
      target: weekly.calorie_target || targets.calorie_target || null,
      targetLabel: `Target ${num(weekly.calorie_target || targets.calorie_target || 0)}`,
      valueFormat: (v) => `${num(v)} kcal`, legend: true,
    }));
    mountChart(page.querySelector('#dash-steps-chart'), (w) => lineChart({
      width: w, height: 220,
      labels: days.map((d) => d.label || ''),
      series: [{ name: 'Steps', color: C.apricotDeep, data: days.map((d) => d.steps) }],
      target: weekly.step_goal || targets.step_goal || null,
      targetLabel: `Goal ${num(weekly.step_goal || targets.step_goal || 0)}`,
      valueFormat: (v) => compact(v), zeroFloor: true, legend: false,
    }));
  } else {
    page.querySelector('#dash-energy-chart').innerHTML = emptyState('No weekly data yet', 'Log nutrition and activity to see your trend.', 'chart');
    page.querySelector('#dash-steps-chart').innerHTML = emptyState('No movement data yet', 'Log steps to see your weekly trend.', 'footsteps');
  }

  return () => {};
}
