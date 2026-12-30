// Activity tracker: daily steps, GPS-style sessions, analytics and tabular reports.
import { api, state, escapeHtml, num, todayISO, addDaysISO, fmtDate, formatDistance, formatPace, formatSpeed, formatClock, openModal, confirmDialog, toast, setBusy, setFieldError, clearFormErrors } from './app.js';
import { icon } from './icons.js';
import { miniRouteSvg, compact, fmtPace } from './charts.js';
import { getStepTracker, computeStrideM } from './steptracker.js';
import { loadingHtml, errorHtml, bindRetry, emptyState } from './ui.js';

function pct(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

function numOrDash(v, d = 0) {
  return v === null || v === undefined || Number.isNaN(Number(v)) ? '\u2014' : num(v, d);
}

export async function render(page, ctx) {
  const s = {
    tab: ['overview', 'sessions', 'reports'].includes(ctx?.query?.tab) ? ctx.query.tab : 'overview',
    days: 30,
    analytics: null,
    sessions: null,
    profile: null,
    report: null,
    reportPeriod: 'weekly',
    loading: true,
    loadingTab: false,
    error: '',
  };
  page.innerHTML = `<div id="activity-root">${loadingHtml('Loading activity data\u2026')}</div>`;
  const root = page.querySelector('#activity-root');

  async function load() {
    s.loading = true; paint();
    try {
      const [analytics, sessions, profile] = await Promise.all([
        api(`/activity/analytics?days=${s.days}`),
        api('/activity/sessions?days=90'),
        api('/profile').catch(() => null),
      ]);
      s.analytics = analytics; s.sessions = sessions; s.profile = profile; s.error = '';
      if (s.tab === 'reports') s.report = await api(`/activity/reports?period=${s.reportPeriod}&days=${s.days}`);
    } catch (err) { s.error = err.message || 'Unable to load activity data.'; }
    finally { s.loading = false; paint(); }
  }

  async function refresh() {
    try {
      const [analytics, sessions] = await Promise.all([
        api(`/activity/analytics?days=${s.days}`),
        api('/activity/sessions?days=90'),
      ]);
      s.analytics = analytics; s.sessions = sessions;
      if (s.tab === 'reports') s.report = await api(`/activity/reports?period=${s.reportPeriod}&days=${s.days}`);
      paint();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function switchTab(tab) {
    s.tab = tab;
    if (tab === 'reports' && !s.report) {
      s.loadingTab = true; paint();
      try { s.report = await api(`/activity/reports?period=${s.reportPeriod}&days=${s.days}`); }
      catch (err) { toast(err.message, 'error'); }
      s.loadingTab = false;
    }
    paint();
  }

  function heroMarkup() {
    const a = s.analytics;
    const t = a?.today || {};
    const totals = a?.totals || {};
    const ringPercent = pct(t.step_percent);
    return `<div class="activity-hero-grid">
      <section class="card activity-today-card">
        <div class="activity-today-stat" role="group" aria-label="Today's step progress">
          <small>Today's steps</small>
          <strong>${num(t.steps || 0)}</strong>
          <span>of ${num(t.step_goal || 0)} goal</span>
          <b>${num(ringPercent, 0)}% complete</b>
        </div>
        <div class="stack-sm grow">
          <span class="eyebrow">Today \u00b7 ${escapeHtml(fmtDate(t.date || todayISO(), { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
          <h3>${t.has_data ? `${num(t.steps || 0)} steps` : 'No steps logged yet'}</h3>
          <p class="small muted">${t.has_data ? `${formatDistance(t.distance_km)} \u00b7 ${num(t.active_minutes || 0)} active min \u00b7 ${num(t.calories_burned || 0)} kcal burned` : 'Log your steps to start tracking daily movement.'}</p>
          <div class="chips-wrap">
            ${t.has_data ? `<span class="chip chip-sage">${icon('footsteps', 13)} ${num(t.remaining_steps || 0)} steps to goal</span>` : ''}
            ${t.resting_hr != null ? `<span class="chip chip-ghost">${icon('heart', 13)} Resting HR ${num(t.resting_hr, 1)} bpm</span>` : ''}
            ${t.vo2max != null ? `<span class="chip chip-ghost">${icon('pulse', 13)} VO\u2082 max ${num(t.vo2max, 1)}</span>` : ''}
            ${t.sedentary_minutes ? `<span class="chip chip-ghost">${icon('clock', 13)} ${num(t.sedentary_minutes)} sedentary min</span>` : ''}
          </div>
          <div class="row wrap gap-sm">
            ${t.has_data && a?.step_change_pct != null ? `<span class="chip ${a.step_change_pct >= 0 ? 'chip-sage' : 'chip-apricot'}">${icon(a.step_change_pct >= 0 ? 'trendingUp' : 'trendingDown', 13)} ${num(Math.abs(a.step_change_pct), 1)}% vs prior days</span>` : ''}
          </div>
          <div class="row wrap gap-sm">
            <button class="btn btn-primary btn-sm" type="button" data-log-steps>${icon('footsteps', 15)} Log steps</button>
            <button class="btn btn-soft btn-sm" type="button" data-log-session>${icon('route', 15)} Log session</button>
          </div>
        </div>
      </section>

      <div class="stat-grid activity-stats">
        <div class="stat-card"><div class="stat-top"><span class="stat-label">Daily average</span><span class="stat-icon">${icon('footsteps', 16)}</span></div><div class="stat-value">${num(totals.avg_daily_steps || 0)}<small>steps</small></div><div class="stat-note">${num(totals.goal_days || 0)} of ${num(totals.active_days || 0)} tracked days on goal</div></div>
        <div class="stat-card tint-sage"><div class="stat-top"><span class="stat-label">Distance</span><span class="stat-icon">${icon('route', 16)}</span></div><div class="stat-value">${num(totals.distance_km || 0, 1)}<small>km</small></div><div class="stat-note">${num(a?.athletic?.session_count || 0)} GPS sessions</div></div>
        <div class="stat-card tint-apricot"><div class="stat-top"><span class="stat-label">Active time</span><span class="stat-icon">${icon('timer', 16)}</span></div><div class="stat-value">${num(totals.active_minutes || 0)}<small>min</small></div><div class="stat-note">${num(totals.active_days || 0)} active days \u00b7 ${num(totals.avg_sedentary_minutes || 0)} sedentary min avg</div></div>
        <div class="stat-card tint-plum"><div class="stat-top"><span class="stat-label">Calories burned</span><span class="stat-icon">${icon('flame', 16)}</span></div><div class="stat-value">${compact(totals.calories_burned || 0)}<small>kcal</small></div><div class="stat-note">Goal adherence ${num(totals.goal_adherence_pct || 0)}% \u00b7 streak ${num(totals.current_step_streak || 0)} days</div></div>
      </div>
    </div>`;
  }

  function stepsTableHtml(series) {
    const rows = series.slice(-14).reverse();
    if (!rows.length) return emptyState('No daily movement yet', 'Start the live walk tracker or log steps to build your daily table.', 'footsteps');
    return `<div class="table-wrap"><table class="data-table numeric-table">
      <thead><tr><th>Day</th><th>Steps</th><th>Goal met</th><th>Distance</th><th>Active time</th><th>Calories</th></tr></thead>
      <tbody>${rows.map((d) => {
        const goal = d.step_goal || series[0]?.step_goal || 0;
        const p = goal > 0 ? Math.round(((d.steps || 0) / goal) * 100) : 0;
        return `<tr${d.date === todayISO() ? ' class="is-today"' : ''}>
          <td>${escapeHtml(d.label || fmtDate(d.date, { day: 'numeric', month: 'short' }))}</td>
          <td><strong>${num(d.steps || 0)}</strong></td>
          <td>${d.steps ? `${num(p)}%` : '\u2014'}</td>
          <td>${d.distance_km ? formatDistance(d.distance_km, 2) : '\u2014'}</td>
          <td>${d.active_minutes ? `${num(d.active_minutes)} min` : '\u2014'}</td>
          <td>${d.calories_burned ? `${num(d.calories_burned)} kcal` : '\u2014'}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
  }

  function weeklyTableHtml(weekly) {
    if (!weekly.length) return emptyState('No weekly history', 'Weekly totals appear once you log steps or sessions.', 'calendar');
    const rows = weekly.slice().reverse();
    return `<div class="table-wrap"><table class="data-table numeric-table">
      <thead><tr><th>Week of</th><th>Steps</th><th>Distance</th><th>Active time</th><th>Sessions</th><th>Load</th></tr></thead>
      <tbody>${rows.map((w) => `<tr>
        <td>${escapeHtml(w.label || fmtDate(w.week_start, { day: 'numeric', month: 'short' }))}</td>
        <td><strong>${num(w.steps || 0)}</strong></td>
        <td>${num(w.distance_km || 0, 2)} km</td>
        <td>${num(w.active_minutes || 0)} min</td>
        <td>${num(w.sessions || 0)}</td>
        <td>${num(w.load || 0)}</td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  function overviewMarkup() {
    const a = s.analytics;
    if (!a) return '';
    const series = a.series || [];
    const athletic = a.athletic || {};
    const heart = a.heart || {};
    const vo2 = a.vo2max || {};
    const endurance = a.endurance || {};
    const wvr = a.walk_vs_run || {};
    const load = a.training_load || {};
    const recovery = a.recovery || {};
    const pbs = a.pb_list || [];
    const monthly = a.monthly || [];
    const weekly = load.weekly || [];
    const walk = wvr.walking || {}; const run = wvr.running || {};
    const weekSteps = series.slice(-7).reduce((sum, d) => sum + (Number(d.steps) || 0), 0);
    const weekDistance = series.slice(-7).reduce((sum, d) => sum + (Number(d.distance_km) || 0), 0);
    const bestDay = series.reduce((best, d) => ((d.steps || 0) > (best?.steps || 0) ? d : best), null);
    const walkKm = Number(walk.distance_km) || 0; const runKm = Number(run.distance_km) || 0;
    const totalSessionKm = walkKm + runKm;

    return `<div class="stack">
      <section class="card">
        <div class="card-head"><div><span class="eyebrow">Daily movement</span><h3>Last 14 days in numbers</h3><p class="card-sub">Every day's steps, goal adherence, distance, active time and calories. Goal ${num(series[0]?.step_goal || a.today?.step_goal || 0)} steps per day.</p></div></div>
        <div class="metric-strip" style="margin-bottom:.85rem">
          <div><small>Steps this week</small><strong>${num(weekSteps)}</strong></div>
          <div><small>Distance this week</small><strong>${formatDistance(weekDistance, 1)}</strong></div>
          <div><small>Best day</small><strong>${bestDay ? `${num(bestDay.steps || 0)} steps` : '\u2014'}</strong></div>
          <div><small>Best day date</small><strong>${bestDay ? escapeHtml(bestDay.label || fmtDate(bestDay.date, { day: 'numeric', month: 'short' })) : '\u2014'}</strong></div>
        </div>
        ${stepsTableHtml(series)}
      </section>

      <div class="content-grid two-col">
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Athletic profile</span><h3>Speed, pace &amp; stride</h3></div><span class="chip chip-plum">${escapeHtml(endurance.trend || 'No trend yet')}</span></div>
          <div class="metric-strip" style="margin-bottom:.8rem">
            <div><small>Average speed</small><strong>${formatSpeed(athletic.avg_speed_kmh)}</strong></div>
            <div><small>Max speed</small><strong>${formatSpeed(athletic.max_speed_kmh)}</strong></div>
            <div><small>Average pace</small><strong>${athletic.avg_pace ? escapeHtml(athletic.avg_pace) + ' /km' : '\u2014'}</strong></div>
            <div><small>Steps / minute</small><strong>${numOrDash(athletic.steps_per_minute, 1)}</strong></div>
            <div><small>Stride length</small><strong>${numOrDash(athletic.stride_length_m, 2)} m</strong></div>
            <div><small>Elevation gain</small><strong>${numOrDash(athletic.elevation_gain_m, 0)} m</strong></div>
            <div><small>Session distance</small><strong>${numOrDash(athletic.session_distance_km, 2)} km</strong></div>
            <div><small>Walking / running</small><strong>${num(athletic.walking_minutes || 0)} / ${num(athletic.running_minutes || 0)} min</strong></div>
          </div>
          ${endurance.trend ? `<div class="inline-note sage">${icon('trendingUp', 15)}<div><strong>Endurance: ${escapeHtml(endurance.trend)}</strong><br>${escapeHtml(endurance.detail || '')}${endurance.confidence ? ` (${escapeHtml(endurance.confidence)} confidence)` : ''}</div></div>` : `<div class="inline-note">${icon('info', 15)}<div>Log walking or running sessions to see an endurance trend.</div></div>`}
        </section>

        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Heart &amp; recovery</span><h3>Cardio signals</h3></div></div>
          <div class="metric-strip" style="margin-bottom:.8rem">
            <div><small>Resting HR avg</small><strong>${numOrDash(heart.resting_hr_avg, 1)} bpm</strong></div>
            <div><small>Baseline</small><strong>${numOrDash(heart.resting_hr_baseline, 1)} bpm</strong></div>
            <div><small>Latest resting</small><strong>${numOrDash(heart.latest_resting_hr, 1)} bpm</strong></div>
            <div><small>Exercise HR avg</small><strong>${numOrDash(heart.exercise_hr_avg, 1)} bpm</strong></div>
            <div><small>VO\u2082 max</small><strong>${vo2.available && vo2.value != null ? num(vo2.value, 1) : '\u2014'}</strong></div>
            <div><small>Recovery</small><strong>${escapeHtml(recovery.status || '\u2014')}</strong></div>
          </div>
          ${heart.resting_hr_delta != null ? `<div class="inline-note ${heart.resting_hr_delta <= 0 ? 'sage' : 'warm'}">${icon('heart', 15)}<div>Resting heart rate is ${heart.resting_hr_delta > 0 ? '+' : ''}${num(heart.resting_hr_delta, 1)} bpm versus your earlier baseline.</div></div>` : ''}
          ${recovery.sedentary_observation ? `<div class="inline-note" style="margin-top:.5rem">${icon('clock', 15)}<div>${escapeHtml(recovery.sedentary_observation)}</div></div>` : ''}
          <p class="tiny muted" style="margin-top:.6rem">${escapeHtml(heart.source_note || '')} ${vo2.note ? escapeHtml(vo2.note) + '.' : ''}</p>
        </section>
      </div>

      <div class="content-grid two-col">
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Endurance load</span><h3>Weekly training load by week</h3><p class="card-sub">${escapeHtml(load.status || '')}${load.ratio != null ? ` \u00b7 ratio ${num(load.ratio, 2)}` : ''}</p></div></div>
          ${weeklyTableHtml(weekly)}
          ${load.detail ? `<p class="tiny muted" style="margin-top:.5rem">${escapeHtml(load.detail)}</p>` : ''}
        </section>
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Walk vs run</span><h3>Session mix</h3><p class="card-sub">${num(walk.sessions || 0)} walking \u00b7 ${num(run.sessions || 0)} running sessions.</p></div></div>
          ${(walk.sessions || run.sessions) ? `<div class="metric-strip" style="margin-bottom:.8rem">
              <div><small>Walking distance</small><strong>${num(walkKm, 1)} km</strong></div>
              <div><small>Running distance</small><strong>${num(runKm, 1)} km</strong></div>
              <div><small>Total distance</small><strong>${num(totalSessionKm, 1)} km</strong></div>
              <div><small>Walking share</small><strong>${totalSessionKm > 0 ? num((walkKm / totalSessionKm) * 100, 0) : '0'}%</strong></div>
            </div>
            <div class="metric-row"><span>Walking sessions</span><strong>${num(walk.sessions || 0)} \u00b7 ${num(walk.avg_distance_km || 0, 2)} km avg</strong></div>
            <div class="metric-row"><span>Walking pace</span><strong>${walk.avg_pace ? escapeHtml(walk.avg_pace) + ' /km' : '\u2014'}</strong></div>
            <div class="metric-row"><span>Running sessions</span><strong>${num(run.sessions || 0)} \u00b7 ${num(run.avg_distance_km || 0, 2)} km avg</strong></div>
            <div class="metric-row"><span>Running pace</span><strong>${run.avg_pace ? escapeHtml(run.avg_pace) + ' /km' : '\u2014'}</strong></div>` : emptyState('No GPS sessions yet', 'Log a walking or running session to compare distance and pace.', 'route')}
        </section>
      </div>

      <div class="content-grid two-col">
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Monthly totals</span><h3>By month</h3></div></div>
          ${monthly.length ? `<div class="list-rows">${monthly.map((m) => `<div class="list-row"><span class="list-row-icon">${icon('calendar', 17)}</span><div class="list-row-body"><strong>${escapeHtml(m.label)}</strong><small>${num(m.days || 0)} tracked days</small></div><div class="list-row-end">${compact(m.steps || 0)} steps<small>${num(m.distance_km || 0, 1)} km \u00b7 ${num(m.active_minutes || 0)} min</small></div></div>`).join('')}</div>` : emptyState('No monthly history', 'Tracked days will roll up here.', 'calendar')}
        </section>
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Achievements</span><h3>Personal bests</h3></div></div>
          ${pbs.length ? `<div class="list-rows">${pbs.map((pb) => `<div class="list-row"><span class="list-row-icon">${icon('trophy', 17)}</span><div class="list-row-body"><strong>${escapeHtml(pb.label)}</strong><small>${escapeHtml(pb.detail || '')}${pb.date ? ` \u00b7 ${escapeHtml(fmtDate(pb.date, { day: 'numeric', month: 'short' }))}` : ''}</small></div><div class="list-row-end">${escapeHtml(pb.value || '')}</div></div>`).join('')}</div>` : emptyState('No personal bests yet', 'Complete GPS sessions to unlock distance and speed records.', 'trophy')}
        </section>
      </div>
    </div>`;
  }

  function sessionsMarkup() {
    const items = s.sessions?.items || [];
    if (!items.length) return `<section class="card">${emptyState('No sessions yet', 'Log a walk or run with distance, time and optional GPS points.', 'route', `<button class="btn btn-primary btn-sm" type="button" data-log-session>${icon('plus', 15)} Log session</button>`)}</section>`;
    return `<div class="content-grid two-col">
      ${items.map((sess) => `<article class="card activity-session-card">
        <div class="activity-route">${miniRouteSvg(sess.route || [], { width: 360, height: 130 })}</div>
        <div class="card-head" style="margin:.85rem 0 .5rem">
          <div>
            <span class="eyebrow">${escapeHtml(sess.mode_label || sess.mode)} \u00b7 ${escapeHtml(fmtDate(sess.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</span>
            <h3>${num(sess.distance_km, 2)} km \u00b7 ${formatClock(sess.duration_sec || 0)}</h3>
          </div>
          <span class="chip ${sess.source === 'manual' ? 'chip-ghost' : 'chip-sage'}">${escapeHtml(sess.source || 'gps')}</span>
        </div>
        <div class="metric-strip">
          <div><small>Avg speed</small><strong>${formatSpeed(sess.avg_speed_kmh)}</strong></div>
          <div><small>Avg pace</small><strong>${sess.avg_pace_sec_km ? `${fmtPace(sess.avg_pace_sec_km)} /km` : '\u2014'}</strong></div>
          <div><small>Steps</small><strong>${num(sess.steps || 0)}</strong></div>
          <div><small>Calories</small><strong>${num(sess.calories || 0)}</strong></div>
          ${sess.elevation_gain_m ? `<div><small>Elevation</small><strong>${num(sess.elevation_gain_m, 0)} m</strong></div>` : ''}
          ${sess.avg_hr ? `<div><small>Avg / max HR</small><strong>${num(sess.avg_hr, 0)} / ${num(sess.max_hr || 0, 0)}</strong></div>` : ''}
        </div>
        <div class="row end gap-sm" style="margin-top:.75rem">
          <button class="btn btn-ghost btn-xs danger" type="button" data-delete-session="${sess.id}">${icon('trash', 13)} Delete</button>
        </div>
      </article>`).join('')}
    </div>`;
  }

  const REPORT_COLS = {
    date: 'Date', week_start: 'Week of', key: 'Month', steps: 'Steps', distance_km: 'Distance (km)',
    active_minutes: 'Active min', calories_burned: 'Calories', resting_hr: 'Resting HR', sessions: 'Sessions', load: 'Load', days: 'Days tracked',
  };

  function reportMarkup() {
    if (s.loadingTab) return `<section class="card">${loadingHtml('Building report\u2026')}</section>`;
    const r = s.report;
    if (!r) return `<section class="card">${emptyState('Report unavailable', 'Choose a period to generate a report.', 'chart')}</section>`;
    const cols = r.columns || [];
    const rows = (r.rows || []).slice().reverse();
    const totals = r.totals || {};
    return `<div class="stack">
      <section class="card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Report</span>
            <h3>${escapeHtml(r.period.charAt(0).toUpperCase() + r.period.slice(1))} activity report</h3>
            <p class="card-sub">${escapeHtml(r.endurance?.detail || 'Rolled-up activity records from your logged data.')}</p>
          </div>
          <div class="segmented" role="tablist" aria-label="Report period">
            ${['daily', 'weekly', 'monthly'].map((p) => `<button class="seg-btn ${s.reportPeriod === p ? 'active' : ''}" type="button" data-report-period="${p}">${p.charAt(0).toUpperCase() + p.slice(1)}</button>`).join('')}
          </div>
        </div>
        <div class="stat-grid" style="margin-bottom:1rem">
          <div class="stat-card"><span class="stat-label">Total steps</span><div class="stat-value">${compact(totals.steps || 0)}</div></div>
          <div class="stat-card"><span class="stat-label">Total distance</span><div class="stat-value">${num(totals.distance_km || 0, 1)}<small>km</small></div></div>
          <div class="stat-card"><span class="stat-label">Active minutes</span><div class="stat-value">${num(totals.active_minutes || 0)}</div></div>
          <div class="stat-card"><span class="stat-label">Calories burned</span><div class="stat-value">${compact(totals.calories_burned || 0)}</div></div>
        </div>
        ${rows.length ? `<div class="table-wrap"><table class="data-table">
          <thead><tr>${cols.map((c) => `<th>${escapeHtml(REPORT_COLS[c] || c)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${cols.map((c) => `<td>${formatReportCell(c, row[c])}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>` : emptyState('No rows for this period', 'Log steps or sessions to populate the report.', 'chart')}
      </section>
    </div>`;
  }

  function formatReportCell(col, val) {
    if (val === null || val === undefined) return '\u2014';
    if (col === 'distance_km') return num(val, 2);
    if (col === 'resting_hr') return Number(val) > 200 ? '\u2014' : num(val, 1);
    if (col === 'date') return escapeHtml(fmtDate(String(val), { day: 'numeric', month: 'short' }));
    if (col === 'week_start') return escapeHtml(fmtDate(String(val), { day: 'numeric', month: 'short', year: 'numeric' }));
    if (col === 'key') return escapeHtml(String(val));
    return num(val);
  }

  function paint() {
    if (!root.isConnected) return;
    if (s.loading && !s.analytics) { root.innerHTML = loadingHtml('Loading activity data\u2026'); return; }
    if (s.error && !s.analytics) { root.innerHTML = errorHtml(s.error); bindRetry(root, load); return; }
    root.innerHTML = `<div class="stack">
      <div class="section-head">
        <div>
          <span class="eyebrow">Activity Tracker</span>
          <h2>Movement, endurance &amp; recovery</h2>
          <p class="muted small">Steps, walks and runs in one place. Heart-rate fields appear only from your own records.</p>
        </div>
        <div class="row wrap gap-sm">
          <div class="segmented" role="tablist" aria-label="Activity views">
            <button class="seg-btn ${s.tab === 'overview' ? 'active' : ''}" type="button" data-tab="overview">${icon('chart', 14)} Overview</button>
            <button class="seg-btn ${s.tab === 'sessions' ? 'active' : ''}" type="button" data-tab="sessions">${icon('route', 14)} Sessions</button>
            <button class="seg-btn ${s.tab === 'reports' ? 'active' : ''}" type="button" data-tab="reports">${icon('list', 14)} Reports</button>
          </div>
          <button class="btn btn-primary btn-sm" type="button" data-log-steps>${icon('footsteps', 15)} Log steps</button>
          <button class="btn btn-soft btn-sm" type="button" data-log-session>${icon('route', 15)} Log session</button>
        </div>
      </div>
      ${s.error ? `<div class="inline-note danger">${icon('alert', 16)}<div>${escapeHtml(s.error)}</div></div>` : ''}
      ${heroMarkup()}
      ${s.tab === 'overview' ? `<div id="live-step-mount"></div>${overviewMarkup()}` : s.tab === 'sessions' ? sessionsMarkup() : reportMarkup()}
    </div>`;
    bind();
    if (s.tab === 'overview') mountLiveTracker();
  }

  function mountLiveTracker() {
    const mount = root.querySelector('#live-step-mount');
    if (!mount) return;
    const tracker = getStepTracker();
    const t = s.analytics?.today || {};
    tracker.configure({
      apiKey: state.config?.maps?.api_key || null,
      weightKg: Number(s.profile?.current_weight_kg) || 70,
      strideM: computeStrideM(s.profile),
      dayGoal: Number(t.step_goal) || 8000,
      onSaved: () => { refresh(); },
    });
    tracker.mount(mount);
  }

  function bind() {
    root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    root.querySelectorAll('[data-log-steps]').forEach((b) => b.addEventListener('click', openStepsModal));
    root.querySelectorAll('[data-log-session]').forEach((b) => b.addEventListener('click', openSessionModal));
    root.querySelectorAll('[data-report-period]').forEach((b) => b.addEventListener('click', async () => {
      s.reportPeriod = b.dataset.reportPeriod; s.loadingTab = true; paint();
      try { s.report = await api(`/activity/reports?period=${s.reportPeriod}&days=${s.days}`); }
      catch (err) { toast(err.message, 'error'); }
      s.loadingTab = false; paint();
    }));
    root.querySelectorAll('[data-delete-session]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete this session?', message: 'The session, its route and its contribution to totals will be removed.', confirmLabel: 'Delete session', tone: 'danger', iconName: 'trash' });
      if (!ok) return;
      setBusy(b, true);
      try { await api(`/activity/sessions/${b.dataset.deleteSession}`, { method: 'DELETE' }); toast('Session deleted.'); await refresh(); }
      catch (err) { toast(err.message, 'error'); setBusy(b, false); }
    }));
  }

  function openStepsModal() {
    const today = s.analytics?.today || {};
    const modal = openModal({
      title: 'Log steps',
      subtitle: 'Set or add to your step count for a day.',
      body: `<form class="form-grid two" id="steps-form" novalidate>
        <label class="field span-2"><span class="field-label">Date</span><input class="input" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></label>
        <label class="field"><span class="field-label">Steps</span><input class="input" name="steps" type="number" min="0" max="200000" step="1" value="${num(today.steps || 0)}" required autofocus></label>
        <label class="field"><span class="field-label">Mode</span><select class="select" name="mode"><option value="set">Set value</option><option value="add">Add to existing</option></select></label>
        <label class="field"><span class="field-label">Distance (km) <span class="optional">optional</span></span><input class="input" name="distance_km" type="number" min="0" max="500" step="0.01" placeholder="auto if blank"></label>
        <label class="field"><span class="field-label">Active minutes <span class="optional">optional</span></span><input class="input" name="active_minutes" type="number" min="0" max="1440" step="1" placeholder="e.g. 45"></label>
        <label class="field span-2"><span class="field-label">Walking minutes <span class="optional">optional</span></span><input class="input" name="walking_minutes" type="number" min="0" max="1440" step="1" placeholder="e.g. 30"></label>
      </form>`,
      footer: `<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button><button class="btn btn-primary" type="submit" form="steps-form" data-save>${icon('check', 15)} Save steps</button>`,
    });
    const form = modal.body.querySelector('#steps-form');
    const save = modal.footer.querySelector('[data-save]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); clearFormErrors(form);
      const fd = new FormData(form);
      const date = String(fd.get('date') || '');
      const steps = Number(fd.get('steps'));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setFieldError(form, 'date', 'Choose a date.'); return; }
      if (date > todayISO()) { setFieldError(form, 'date', 'Future dates cannot be logged.'); return; }
      if (!Number.isFinite(steps) || steps < 0 || steps > 200000) { setFieldError(form, 'steps', 'Enter 0 to 200,000 steps.'); return; }
      const payload = { date, steps: Math.round(steps), mode: String(fd.get('mode') || 'set') };
      const dist = fd.get('distance_km'); if (dist !== '' && dist != null) payload.distance_km = Number(dist);
      const am = fd.get('active_minutes'); if (am !== '' && am != null) payload.active_minutes = Number(am);
      const wm = fd.get('walking_minutes'); if (wm !== '' && wm != null) payload.walking_minutes = Number(wm);
      setBusy(save, true, 'Saving\u2026');
      try {
        await api('/activity/steps', { method: 'POST', body: payload });
        modal.close(true); toast('Steps logged.'); await refresh();
      } catch (err) { toast(err.message, 'error'); if (err.fields) Object.entries(err.fields).forEach(([k, v]) => setFieldError(form, k, String(v))); setBusy(save, false); }
    });
  }

  function toLocalInput(date) {
    const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 16);
  }

  function openSessionModal() {
    const now = new Date(); const start = new Date(now.getTime() - 30 * 60000);
    const modal = openModal({
      title: 'Log activity session',
      subtitle: 'Record a walk or run manually, with optional GPS points.',
      size: 'modal-lg',
      body: `<form class="form-grid two" id="session-form" novalidate>
        <label class="field"><span class="field-label">Activity</span><select class="select" name="mode"><option value="walking">Walking</option><option value="running">Running</option></select></label>
        <label class="field"><span class="field-label">Distance (km) <span class="optional">optional if route given</span></span><input class="input" name="distance_km" type="number" min="0" max="500" step="0.01" placeholder="e.g. 3.2"></label>
        <label class="field"><span class="field-label">Started</span><input class="input" name="started_at" type="datetime-local" value="${toLocalInput(start)}" max="${toLocalInput(now)}" required></label>
        <label class="field"><span class="field-label">Ended</span><input class="input" name="ended_at" type="datetime-local" value="${toLocalInput(now)}" max="${toLocalInput(now)}" required></label>
        <label class="field"><span class="field-label">Steps <span class="optional">optional</span></span><input class="input" name="steps" type="number" min="0" max="200000" step="1" placeholder="e.g. 4000"></label>
        <label class="field"><span class="field-label">Calories <span class="optional">optional</span></span><input class="input" name="calories" type="number" min="0" max="10000" step="1" placeholder="e.g. 180"></label>
        <label class="field"><span class="field-label">Elevation gain (m) <span class="optional">optional</span></span><input class="input" name="elevation_gain_m" type="number" min="0" max="5000" step="1" placeholder="e.g. 25"></label>
        <label class="field"><span class="field-label">Max speed (km/h) <span class="optional">optional</span></span><input class="input" name="max_speed_kmh" type="number" min="0" max="80" step="0.1" placeholder="e.g. 9.5"></label>
        <label class="field"><span class="field-label">Average HR <span class="optional">optional</span></span><input class="input" name="avg_hr" type="number" min="30" max="250" step="1" placeholder="e.g. 118"></label>
        <label class="field"><span class="field-label">Max HR <span class="optional">optional</span></span><input class="input" name="max_hr" type="number" min="30" max="250" step="1" placeholder="e.g. 142"></label>
        <label class="field span-2"><span class="field-label">GPS route points <span class="optional">optional \u2014 one per line: lat,lng,t</span></span><textarea class="textarea" name="route" placeholder="12.9763,77.6029,0&#10;12.9788,77.6039,60&#10;12.9812,77.6051,120"></textarea></label>
      </form>`,
      footer: `<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button><button class="btn btn-primary" type="submit" form="session-form" data-save>${icon('check', 15)} Save session</button>`,
    });
    const form = modal.body.querySelector('#session-form');
    const save = modal.footer.querySelector('[data-save]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); clearFormErrors(form);
      const fd = new FormData(form);
      const startVal = String(fd.get('started_at') || '');
      const endVal = String(fd.get('ended_at') || '');
      if (!startVal) { setFieldError(form, 'started_at', 'Enter a start time.'); return; }
      if (!endVal) { setFieldError(form, 'ended_at', 'Enter an end time.'); return; }
      const startD = new Date(startVal); const endD = new Date(endVal);
      if (Number.isNaN(startD.getTime()) || Number.isNaN(endD.getTime())) { setFieldError(form, 'started_at', 'Enter valid times.'); return; }
      if (endD <= startD) { setFieldError(form, 'ended_at', 'End time must be after the start time.'); return; }
      if (endD.getTime() > Date.now() + 60000) { setFieldError(form, 'ended_at', 'Sessions cannot end in the future.'); return; }
      const routeLines = String(fd.get('route') || '').split('\n').map((l) => l.trim()).filter(Boolean);
      const route = [];
      for (const line of routeLines) {
        const [latS, lngS, tS] = line.split(',').map((x) => x.trim());
        const lat = Number(latS); const lng = Number(lngS);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { setFieldError(form, 'route', `Invalid route point: ${line}`); return; }
        const point = { lat, lng };
        if (tS !== undefined && tS !== '' && Number.isFinite(Number(tS))) point.t = Math.round(Number(tS));
        route.push(point);
      }
      const numField = (name) => { const v = fd.get(name); return v === '' || v == null ? undefined : Number(v); };
      const dist = numField('distance_km');
      if (dist == null && route.length < 2) { setFieldError(form, 'distance_km', 'Enter a distance or provide at least two route points.'); return; }
      const payload = {
        mode: String(fd.get('mode') || 'walking'),
        started_at: `${startVal}:00`,
        ended_at: `${endVal}:00`,
        duration_sec: Math.max(1, Math.round((endD - startD) / 1000)),
        route,
      };
      const opt = { distance_km: dist, steps: numField('steps'), calories: numField('calories'), elevation_gain_m: numField('elevation_gain_m'), max_speed_kmh: numField('max_speed_kmh'), avg_hr: numField('avg_hr'), max_hr: numField('max_hr') };
      Object.entries(opt).forEach(([k, v]) => { if (v !== undefined && Number.isFinite(v)) payload[k] = v; });
      if (payload.avg_hr != null && payload.max_hr != null && payload.max_hr < payload.avg_hr) { setFieldError(form, 'max_hr', 'Max HR cannot be below average HR.'); return; }
      setBusy(save, true, 'Saving\u2026');
      try {
        await api('/activity/sessions', { method: 'POST', body: payload });
        modal.close(true); toast('Session logged.'); await refresh();
      } catch (err) { toast(err.message, 'error'); if (err.fields) Object.entries(err.fields).forEach(([k, v]) => setFieldError(form, k, String(v))); setBusy(save, false); }
    });
  }

  await load();
  return () => {
    getStepTracker().detach();
  };
}
