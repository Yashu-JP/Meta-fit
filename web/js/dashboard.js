// Home dashboard: numeric today snapshot, weekly numbers, AI brief and quick actions.
import { api, state, escapeHtml, num, formatWeight, formatDistance, greeting } from './app.js';
import { icon } from './icons.js';
import { compact } from './charts.js';
import { loadingHtml, errorHtml, bindRetry, emptyState } from './ui.js';
import { mountMiniAvatar3D } from './anatomy3d.js';
import { mountHomeMapWidget } from './steptracker.js';
import { openAthleteCard } from './athletecard.js';

function pct(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

function metricTile({ percent, value, target, unit = '', title, note = '' }) {
  const p = Math.round(pct(percent));
  return `<div class="mini-metric-card">
    <div class="mm-top"><small>${escapeHtml(title)}</small><span class="mm-pct">${p}%</span></div>
    <strong>${value}</strong>
    <span class="mm-target">of ${escapeHtml(String(target))}${unit ? ` ${escapeHtml(unit)}` : ''}</span>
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
  const comp = data.composition || state.profile?.composition || {};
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

  const goalLabel = data.profile?.goal_label || targets.goal_label || 'Your plan';
  const calorieTarget = weekly.calorie_target || targets.calorie_target || 0;
  const stepGoal = weekly.step_goal || targets.step_goal || 0;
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

  const weeklyRows = days.slice().reverse().map((d) => {
    const net = Math.round(Number(d.calories_in || 0) - Number(d.calories_burned || 0));
    const goalPct = stepGoal > 0 ? Math.round(((Number(d.steps) || 0) / stepGoal) * 100) : 0;
    return `<tr>
      <td>${escapeHtml(d.label || '')}</td>
      <td><strong>${num(d.steps || 0)}</strong></td>
      <td>${d.steps ? `${num(goalPct)}%` : '\u2014'}</td>
      <td>${d.calories_in ? `${num(d.calories_in)} kcal` : '\u2014'}</td>
      <td>${d.calories_burned ? `${num(d.calories_burned)} kcal` : '\u2014'}</td>
      <td>${d.calories_in || d.calories_burned ? `${net > 0 ? '+' : ''}${num(net)} kcal` : '\u2014'}</td>
    </tr>`;
  }).join('');

  page.innerHTML = `<div class="stack">
    <section class="home-hero home-hero-clickable" id="home-hero-card-trigger" role="button" tabindex="0" aria-label="Open your 360 degree athlete profile card">
      <div class="home-hero-copy">
        <span class="eyebrow">${escapeHtml(data.date_label || greeting(first))}</span>
        <h2>${escapeHtml(overview.headline || greeting(first) + ' \u2014 here is today at a glance')}</h2>
        <p>${escapeHtml(remainingText)}. ${escapeHtml(data.profile?.goal_label ? `Current focus: ${data.profile.goal_label}.` : '')}</p>
        <div class="home-hero-chips">
          <span class="chip plum">${icon('target', 13)} ${escapeHtml(goalLabel)}</span>
          <span class="chip">${icon('flame', 13)} ${num(nut.calories)} kcal in</span>
          <span class="chip">${icon('footsteps', 13)} ${num(act.steps)} steps</span>
          <span class="chip">${icon('sparkles', 13)} Confidence: ${escapeHtml(overview.confidence_label || '\u2014')}</span>
          <span class="chip home-hero-card-hint">${icon('rotate', 13)} Tap for 360° Athlete Card</span>
        </div>
      </div>
      <div class="home-score" role="group" aria-label="Fitness progress index">
        <small>Fitness progress index</small>
        <strong>${Math.round(overall)}<span>/100</span></strong>
        <b>${escapeHtml(progress.label || 'Building baseline')}</b>
        <p>Click this bar to open your turning 360° card.</p>
      </div>
    </section>

    <div class="home-grid">
      <div class="stack">
        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Today</span>
              <h3>Today against your targets</h3>
              <p class="card-sub">Exact progress numbers against the targets from your profile.</p>
            </div>
            <a class="btn btn-soft btn-sm" href="#/app/analytics">${icon('chart', 15)} Full report</a>
          </div>
          <div class="home-ring-grid">
            ${metricTile({ percent: nut.calorie_percent, value: `${num(nut.calories || 0)} kcal`, target: `${num(nut.calorie_target || 0)} kcal`, title: 'Calories', note: `${num(nut.protein_g, 0)} g protein \u00b7 ${num(nut.carbs_g, 0)} g carbs \u00b7 ${num(nut.fat_g, 0)} g fat` })}
            ${metricTile({ percent: nut.protein_percent, value: `${num(nut.protein_g || 0)} g`, target: `${num(nut.protein_target_g || 0)} g`, title: 'Protein', note: `${num(nut.protein_remaining_g ?? Math.max(0, (Number(nut.protein_target_g) || 0) - (Number(nut.protein_g) || 0)), 0)} g remaining` })}
            ${metricTile({ percent: act.step_percent, value: `${num(act.steps || 0)}`, target: `${num(act.step_goal || 0)}`, unit: 'steps', title: 'Steps', note: `${num(act.active_minutes || 0)} active min \u00b7 ${formatDistance(act.distance_km)}` })}
            ${metricTile({ percent: nut.water_percent, value: `${num(nut.water_ml || 0)} ml`, target: `${num(nut.water_goal_ml || 0)} ml`, title: 'Water', note: `${num(Math.max(0, (Number(nut.water_goal_ml) || 0) - (Number(nut.water_ml) || 0)), 0)} ml to goal` })}
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Live 3D Avatar &amp; Google Maps</span>
              <h3>Your evolving body &amp; live route map</h3>
              <p class="card-sub">Your 3D model upgrades automatically from your workouts, meals and movement alongside the real-time GPS tracker.</p>
            </div>
          </div>
          <div class="home-connected-grid">
            <div class="home-avatar-box">
              <div id="home-avatar-3d" class="home-avatar-canvas"></div>
              <div class="home-avatar-meta">
                <div><small>Body fat</small><strong>${comp.body_fat_pct != null ? `${num(comp.body_fat_pct, 1)}%` : '—'}</strong><span>${escapeHtml(comp.body_fat_source === 'measured' ? 'measured' : 'auto-est.')}</span></div>
                <div><small>Muscle</small><strong>${comp.muscle_mass_pct != null ? `${num(comp.muscle_mass_pct, 1)}%` : '—'}</strong><span>${comp.muscle_mass_kg != null ? `${num(comp.muscle_mass_kg, 1)} kg` : ''}</span></div>
                <div><small>Weight</small><strong>${wgt.current_kg != null ? formatWeight(wgt.current_kg) : '—'}</strong><span>${escapeHtml(comp.build || '')}</span></div>
              </div>
              <a class="btn btn-primary btn-sm" href="#/app/anatomy">${icon('body', 14)} Open 3D Evolution</a>
            </div>
            <div id="home-map-widget" class="home-map-box"></div>
          </div>
        </section>

        <section class="card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Last 7 days</span>
              <h3>Energy balance &amp; steps in numbers</h3>
              <p class="card-sub">Daily intake, active burn, net balance and steps against your ${num(calorieTarget)} kcal target and ${num(stepGoal)} step goal. Average intake ${num(weekly.avg_calories || 0)} kcal \u00b7 7-day average ${num(weekly.avg_steps || 0)} steps.</p>
            </div>
          </div>
          ${days.length ? `<div class="table-wrap"><table class="data-table numeric-table">
            <thead><tr><th>Day</th><th>Steps</th><th>Step goal</th><th>Intake</th><th>Active burn</th><th>Net balance</th></tr></thead>
            <tbody>${weeklyRows}</tbody>
          </table></div>` : emptyState('No weekly data yet', 'Log nutrition and activity to see your daily numbers here.', 'chart')}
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
            <h3>Macros today</h3>
            <p class="card-sub">Grams and share of logged energy from protein, carbohydrate and fat.</p>
          </div>
          <a class="btn btn-soft btn-sm" href="#/app/nutrition">${icon('apple', 15)} Open nutrition</a>
        </div>
        ${macros.length
          ? `<div class="table-wrap"><table class="data-table numeric-table">
              <thead><tr><th>Macro</th><th>Grams</th><th>Calories</th><th>Share of energy</th></tr></thead>
              <tbody>
                <tr><td>Total logged</td><td><strong>${num((Number(nut.protein_g) || 0) + (Number(nut.carbs_g) || 0) + (Number(nut.fat_g) || 0), 1)} g</strong></td><td><strong>${num(nut.calories || 0)} kcal</strong></td><td>100%</td></tr>
                ${macros.map((m) => `<tr><td>${escapeHtml(m.label)}</td><td>${num(m.grams, 1)} g</td><td>${num(m.calories)} kcal</td><td>${num(m.percent, 1)}%</td></tr>`).join('')}
              </tbody>
            </table></div>`
          : emptyState('No meals logged today', 'Add a meal to see your macro numbers.', 'apple', `<a class="btn btn-primary btn-sm" href="#/app/nutrition">Log food</a>`)}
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
          ? `<div class="table-wrap"><table class="data-table numeric-table">
              <thead><tr><th>Component</th><th>Score</th><th>Your value</th></tr></thead>
              <tbody>${components.map((c) => `<tr><td>${escapeHtml(c.label)}<br><small class="muted">${escapeHtml(c.detail || '')}</small></td><td><strong>${num(c.score)} / 100</strong></td><td>${escapeHtml(c.value || '\u2014')}</td></tr>`).join('')}</tbody>
            </table></div>`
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

  const heroTrigger = page.querySelector('#home-hero-card-trigger');
  const launchCard = () => openAthleteCard({ data, profile: state.profile });
  heroTrigger?.addEventListener('click', launchCard);
  heroTrigger?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launchCard(); }
  });

  const avatarHost = page.querySelector('#home-avatar-3d');
  const mapHost = page.querySelector('#home-map-widget');
  let miniAvatar = null;
  let unmountMap = null;
  let disposed = false;

  if (avatarHost) {
    (async () => {
      let evo = null;
      try { evo = await api('/anatomy/evolution'); } catch (e) { console.warn('evolution preload', e); }
      if (disposed || !avatarHost.isConnected) return;
      const a = evo?.avatar || {};
      const handle = await mountMiniAvatar3D(avatarHost, {
        gender: a.gender || (comp.sex_basis === 'female' ? 'female' : state.profile?.gender || 'male'),
        heightCm: a.height_cm || comp.height_cm || state.profile?.height_cm || 175,
        weightKg: a.weight_kg || comp.weight_kg || wgt.current_kg || 74,
        bodyFatPct: a.body_fat_pct ?? comp.body_fat_pct ?? 18,
        muscleMassPct: a.muscle_mass_pct ?? comp.muscle_mass_pct ?? 42,
        age: a.age || state.profile?.age || 28,
        build: a.build || comp.build || 'athletic',
        goal: a.goal || state.profile?.primary_goal || 'healthy_tracking',
        tier: evo?.tier?.id || 'bronze',
        layer: 'surface',
        autoRotate: true,
      });
      if (disposed) handle?.dispose?.();
      else miniAvatar = handle;
    })();
  }

  if (mapHost) {
    unmountMap = mountHomeMapWidget(mapHost, { onOpenActivity: true });
  }

  const onWorkoutPulse = () => { miniAvatar?.pulse?.(['pec_major', 'lats', 'quads', 'glute_max', 'ant_deltoid']); };
  window.addEventListener('mf:workout-completed', onWorkoutPulse);

  return () => {
    disposed = true;
    window.removeEventListener('mf:workout-completed', onWorkoutPulse);
    miniAvatar?.dispose?.();
    unmountMap?.();
  };
}
