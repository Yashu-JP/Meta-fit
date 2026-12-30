// Workout planner: monthly calendar, upcoming sessions, analytics and workout editor.
import { api, state, escapeHtml, num, todayISO, addDaysISO, fmtDate, openModal, confirmDialog, toast, setBusy, setFieldError, clearFormErrors } from './app.js';
import { icon } from './icons.js';
import { compact } from './charts.js';
import { loadingHtml, errorHtml, bindRetry, emptyState } from './ui.js';

const FOCUS_OPTIONS = ['Upper Body', 'Lower Body', 'Full Body', 'Push', 'Pull', 'Legs', 'Cardio', 'Core', 'Mobility', 'Rest'];
const STATUS_LABEL = { planned: 'Planned', completed: 'Completed', missed: 'Missed', rest: 'Rest day', partial: 'Partial' };

function statusClass(status) {
  if (status === 'completed') return 'ok';
  if (status === 'missed') return 'bad';
  if (status === 'rest') return 'neutral';
  if (status === 'planned') return 'info';
  return 'neutral';
}

export async function render(page, ctx) {
  const now = new Date();
  const s = {
    view: ['calendar', 'list', 'analytics'].includes(ctx?.query?.view) ? ctx.query.view : 'calendar',
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    cal: null,
    list: null,
    analytics: null,
    library: [],
    loading: true,
    error: '',
    rangeStart: addDaysISO(todayISO(), -14),
    rangeEnd: addDaysISO(todayISO(), 14),
  };
  page.innerHTML = `<div id="workout-root">${loadingHtml('Loading workout planner\u2026')}</div>`;
  const root = page.querySelector('#workout-root');

  async function loadAll(showLoading = true) {
    if (showLoading) { s.loading = true; paint(); }
    try {
      const [cal, analytics, library] = await Promise.all([
        api(`/workouts/calendar?year=${s.year}&month=${s.month}`),
        api('/workouts/analytics?days=90'),
        s.library.length ? Promise.resolve({ items: s.library }) : api('/exercises'),
      ]);
      s.cal = cal; s.analytics = analytics; s.library = library.items || [];
      if (s.view === 'list') {
        s.list = await api(`/workouts?start=${s.rangeStart}&end=${s.rangeEnd}`);
      }
      s.error = '';
    } catch (err) {
      s.error = err.message || 'Unable to load workouts.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  async function refresh() {
    try {
      const [cal, analytics] = await Promise.all([
        api(`/workouts/calendar?year=${s.year}&month=${s.month}`),
        api('/workouts/analytics?days=90'),
      ]);
      s.cal = cal; s.analytics = analytics;
      if (s.view === 'list') s.list = await api(`/workouts?start=${s.rangeStart}&end=${s.rangeEnd}`);
      paint();
    } catch (err) { toast(err.message, 'error'); }
  }

  async function switchView(view) {
    s.view = view;
    if (view === 'list' && !s.list) {
      try { s.list = await api(`/workouts?start=${s.rangeStart}&end=${s.rangeEnd}`); } catch (err) { toast(err.message, 'error'); }
    }
    paint();
  }

  function monthLabel(y, m) {
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function calendarMarkup() {
    const cal = s.cal;
    if (!cal) return '';
    const today = todayISO();
    const summary = cal.summary || {};
    const firstWeekday = Number(cal.first_weekday) || 0; // Monday = 0
    const blanks = Array.from({ length: firstWeekday }, () => `<div class="cal-cell blank" aria-hidden="true"></div>`).join('');
    const cells = (cal.days || []).map((d) => {
      const isToday = d.date === today;
      const items = d.workouts || [];
      const primary = items[0];
      const title = items.map((w) => `${w.name} (${w.status_label || w.status})`).join(', ');
      return `<button class="cal-cell status-${escapeHtml(d.day_status || 'none')} ${isToday ? 'today' : ''}" type="button" data-day="${escapeHtml(d.date)}" title="${escapeHtml(title || 'No workout planned')}">
        <span class="cal-daynum">${d.day}</span>
        ${items.length ? `<span class="cal-dot-row">${items.map((w) => `<span class="cal-dot dot-${escapeHtml(w.status)}"></span>`).join('')}</span>
          <span class="cal-entry">${escapeHtml(primary.name)}</span>
          <small>${escapeHtml(d.day_status === 'rest' ? 'Rest' : `${items.length} session${items.length === 1 ? '' : 's'}`)}</small>` : `<span class="cal-empty">\u2014</span>`}
      </button>`;
    }).join('');
    return `<section class="card calendar-card">
      <div class="calendar-head">
        <div class="row gap-sm">
          <button class="icon-btn sm" type="button" data-month="-1" aria-label="Previous month">${icon('chevronLeft', 18)}</button>
          <h3>${escapeHtml(monthLabel(s.year, s.month))}</h3>
          <button class="icon-btn sm" type="button" data-month="1" aria-label="Next month">${icon('chevronRight', 18)}</button>
        </div>
        <div class="chips-wrap">
          <span class="chip chip-sage">${icon('checkCircle', 13)} ${num(summary.completed || 0)} completed</span>
          <span class="chip chip-plum">${icon('calendar', 13)} ${num(summary.planned || 0)} planned</span>
          <span class="chip chip-rose">${icon('alert', 13)} ${num(summary.missed || 0)} missed</span>
          <span class="chip chip-ghost">${num(summary.rest || 0)} rest</span>
        </div>
      </div>
      <div class="calendar-weekdays">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="calendar-grid">${blanks}${cells}</div>
      <div class="calendar-legend">
        <span><i class="cal-dot dot-completed"></i> Completed</span>
        <span><i class="cal-dot dot-planned"></i> Planned</span>
        <span><i class="cal-dot dot-missed"></i> Missed</span>
        <span><i class="cal-dot dot-rest"></i> Rest</span>
      </div>
    </section>`;
  }

  function listMarkup() {
    const items = s.list?.items || [];
    if (!items.length) return `<section class="card">${emptyState('No workouts in this window', 'Create a workout to start building your routine.', 'dumbbell', `<button class="btn btn-primary btn-sm" type="button" data-new>${icon('plus', 15)} New workout</button>`)}</section>`;
    const grouped = {};
    items.forEach((w) => { (grouped[w.date] = grouped[w.date] || []).push(w); });
    return `<div class="stack">${Object.keys(grouped).sort().map((date) => `<section class="card workout-day-card">
      <div class="card-head">
        <div>
          <span class="eyebrow">${date === todayISO() ? 'Today' : escapeHtml(fmtDate(date, { weekday: 'long' }))}</span>
          <h3>${escapeHtml(fmtDate(date, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }))}</h3>
        </div>
        <button class="btn btn-soft btn-sm" type="button" data-add-date="${escapeHtml(date)}">${icon('plus', 14)} Add</button>
      </div>
      <div class="list-rows">${grouped[date].map((w) => `<div class="list-row workout-row">
        <span class="list-row-icon">${icon(w.focus === 'Rest' ? 'leaf' : 'dumbbell', 18)}</span>
        <button class="list-row-body workout-open" type="button" data-open="${w.id}">
          <strong>${escapeHtml(w.name)}</strong>
          <small>${escapeHtml(w.focus || '')} \u00b7 ${num(w.duration_min)} min \u00b7 ${num(w.exercise_count || 0)} exercises${w.volume_kg ? ` \u00b7 ${num(w.volume_kg)} kg volume` : ''}</small>
        </button>
        <span class="badge ${statusClass(w.status)}">${escapeHtml(w.status_label || STATUS_LABEL[w.status] || w.status)}</span>
        <div class="row gap-xs">
          ${w.status === 'planned' ? `<button class="btn btn-primary btn-xs" type="button" data-complete="${w.id}">${icon('check', 13)} Done</button>` : ''}
          <button class="icon-btn sm" type="button" data-edit="${w.id}" aria-label="Edit ${escapeHtml(w.name)}" title="Edit">${icon('edit', 15)}</button>
          <button class="icon-btn sm danger" type="button" data-delete="${w.id}" aria-label="Delete ${escapeHtml(w.name)}" title="Delete">${icon('trash', 15)}</button>
        </div>
      </div>`).join('')}</div>
    </section>`).join('')}</div>`;
  }

  function analyticsMarkup() {
    const a = s.analytics;
    if (!a) return '';
    const sum = a.summary || {};
    const week = a.weekly_volume || [];
    const muscles = a.muscle_frequency || [];
    const prs = a.personal_records || [];
    const strength = a.strength_progression || [];
    const duration = a.duration_trend || [];
    const recovery = a.recovery || {};
    const weekRows = week.slice().reverse().filter((w) => (w.sessions || 0) > 0 || (w.volume_kg || 0) > 0 || (w.duration_min || 0) > 0);
    return `<div class="stack">
      <div class="stat-grid">
        <div class="stat-card"><div class="stat-top"><span class="stat-label">This week</span><span class="stat-icon">${icon('calendar', 16)}</span></div><div class="stat-value">${num(sum.week_sessions || 0)}<small>/ ${num(sum.week_target || 0)} sessions</small></div><div class="stat-note">${num(sum.week_planned || 0)} planned this week</div></div>
        <div class="stat-card tint-sage"><div class="stat-top"><span class="stat-label">30-day consistency</span><span class="stat-icon">${icon('target', 16)}</span></div><div class="stat-value">${num(sum.monthly_consistency_pct || 0)}<small>%</small></div><div class="stat-note">${num(sum.last_30_completed || 0)} of ${num(sum.last_30_scheduled || 0)} sessions completed</div></div>
        <div class="stat-card tint-plum"><div class="stat-top"><span class="stat-label">Training volume</span><span class="stat-icon">${icon('dumbbell', 16)}</span></div><div class="stat-value">${num(sum.total_volume_kg || 0)}<small>kg</small></div><div class="stat-note">${num(sum.total_reps || 0)} reps across ${num(sum.total_sessions || 0)} sessions</div></div>
        <div class="stat-card tint-apricot"><div class="stat-top"><span class="stat-label">Average session</span><span class="stat-icon">${icon('timer', 16)}</span></div><div class="stat-value">${num(sum.avg_duration_min || 0)}<small>min</small></div><div class="stat-note">${num(sum.total_duration_min || 0)} min total \u00b7 ${num(sum.pr_count || 0)} PRs</div></div>
      </div>

      <div class="content-grid two-col">
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Volume</span><h3>Weekly training numbers</h3><p class="card-sub">Completed sessions, logged volume and minutes for each week.</p></div></div>
          ${weekRows.length ? `<div class="table-wrap"><table class="data-table numeric-table">
            <thead><tr><th>Week of</th><th>Sessions</th><th>Volume</th><th>Duration</th></tr></thead>
            <tbody>${weekRows.map((w) => `<tr><td>${escapeHtml(w.label || '')}</td><td><strong>${num(w.sessions || 0)}</strong></td><td>${num(w.volume_kg || 0)} kg</td><td>${num(w.duration_min || 0)} min</td></tr>`).join('')}</tbody>
          </table></div>` : emptyState('No volume yet', 'Complete a workout with weights to see weekly volume numbers.', 'dumbbell')}
        </section>
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Duration</span><h3>Recent session lengths</h3><p class="card-sub">Duration of your last ${num(duration.length)} completed workouts.</p></div></div>
          ${duration.length ? `<div class="list-rows">${duration.slice().reverse().map((d) => `<div class="list-row"><span class="list-row-icon">${icon('timer', 17)}</span><div class="list-row-body"><strong>${escapeHtml(d.name || 'Workout')}</strong><small>${escapeHtml(fmtDate(d.date, { day: 'numeric', month: 'short' }))}</small></div><div class="list-row-end">${num(d.duration_min || 0)} min</div></div>`).join('')}</div>` : emptyState('No sessions yet', 'Complete a workout to see your session lengths.', 'timer')}
        </section>
      </div>

      <div class="content-grid two-col">
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Balance</span><h3>Muscle group frequency</h3><p class="card-sub">Sets and share of completed work by muscle group in the last 30 days.</p></div></div>
          ${muscles.length ? `<div class="table-wrap"><table class="data-table numeric-table">
            <thead><tr><th>Muscle group</th><th>Sets</th><th>Share of peak</th><th>Last trained</th></tr></thead>
            <tbody>${muscles.map((m) => `<tr><td>${escapeHtml(m.group)}</td><td><strong>${num(m.sets)}</strong></td><td>${num(m.percent, 0)}%</td><td>${m.last_trained ? escapeHtml(fmtDate(m.last_trained, { day: 'numeric', month: 'short' })) : '\u2014'}</td></tr>`).join('')}</tbody>
          </table></div>` : emptyState('No completed sets yet', 'Complete a workout to see your muscle balance.', 'dumbbell')}
        </section>
        <section class="card">
          <div class="card-head"><div><span class="eyebrow">Recovery</span><h3>Recovery status</h3><p class="card-sub">${escapeHtml(recovery.observation || 'Recovery notes appear from your logged training.')}</p></div><span class="chip ${recovery.status === 'Good' || recovery.status === 'Stable' ? 'chip-sage' : 'chip-apricot'}">${escapeHtml(recovery.status || 'Unknown')}</span></div>
          <div class="stack-sm">
            <div class="metric-strip">
              <div><small>Scheduled rest days</small><strong>${num(recovery.rest_days_scheduled || 0)}</strong></div>
              <div><small>Sleep</small><strong>${escapeHtml(recovery.sleep || 'Not tracked')}</strong></div>
            </div>
            ${(recovery.muscles || []).length ? `<div class="chips-wrap">${recovery.muscles.map((m) => `<span class="chip chip-ghost">${escapeHtml(typeof m === 'string' ? m : (m.muscle_group || m.muscle || ''))}</span>`).join('')}</div>` : ''}
            ${prs.length ? `<div class="stack-sm"><span class="eyebrow">Personal records</span><div class="list-rows">${prs.slice(0, 5).map((pr) => `<div class="list-row"><span class="list-row-icon">${icon('trophy', 17)}</span><div class="list-row-body"><strong>${escapeHtml(pr.exercise)}</strong><small>${escapeHtml(pr.muscle_group || '')} \u00b7 ${escapeHtml(pr.date || '')}</small></div><div class="list-row-end">${num(pr.weight_kg, 1)} kg<small>est. 1RM ${num(pr.estimated_1rm, 1)} kg</small></div></div>`).join('')}</div></div>` : ''}
          </div>
        </section>
      </div>

      ${strength.length ? `<section class="card">
        <div class="card-head"><div><span class="eyebrow">Strength</span><h3>Strength progression</h3><p class="card-sub">Best estimated 1RM per week for your most-loaded lifts, with weight and reps used.</p></div></div>
        <div class="strength-grid">${strength.slice(0, 6).map((it) => {
          const pts = it.points || [];
          const latest = pts[pts.length - 1];
          const first = pts[0];
          const delta = latest && first && latest.one_rm != null && first.one_rm != null ? Number(latest.one_rm) - Number(first.one_rm) : null;
          return `<div class="strength-item">
            <div class="row between"><strong>${escapeHtml(it.exercise)}</strong><span class="badge">${pts.length} week${pts.length === 1 ? '' : 's'}</span></div>
            <div class="metric-strip" style="margin:.5rem 0">
              <div><small>Latest est. 1RM</small><strong>${latest?.one_rm != null ? `${num(latest.one_rm, 1)} kg` : '\u2014'}</strong></div>
              <div><small>Change</small><strong>${delta != null ? `${delta > 0 ? '+' : ''}${num(delta, 1)} kg` : '\u2014'}</strong></div>
            </div>
            <div class="table-wrap"><table class="data-table numeric-table">
              <thead><tr><th>Week</th><th>Est. 1RM</th><th>Top set</th></tr></thead>
              <tbody>${pts.map((p) => `<tr><td>${escapeHtml(p.label || p.week || '')}</td><td>${p.one_rm != null ? `${num(p.one_rm, 1)} kg` : '\u2014'}</td><td>${p.weight_kg != null ? `${num(p.weight_kg, 1)} kg \u00d7 ${num(p.reps || 0)}` : '\u2014'}</td></tr>`).join('')}</tbody>
            </table></div>
          </div>`;
        }).join('')}</div>
      </section>` : ''}
    </div>`;
  }

  function paint() {
    if (!root.isConnected) return;
    if (s.loading && !s.cal) { root.innerHTML = loadingHtml('Loading workout planner\u2026'); return; }
    if (s.error && !s.cal) { root.innerHTML = errorHtml(s.error); bindRetry(root, () => loadAll(true)); return; }
    const cal = s.cal || { year: s.year, month: s.month, days: [], summary: {} };
    root.innerHTML = `<div class="stack">
      <div class="section-head">
        <div>
          <span class="eyebrow">Workout Planner</span>
          <h2>Train with a plan</h2>
          <p class="muted small">Plan sessions, tick off sets and review training volume across the last 90 days.</p>
        </div>
        <div class="row wrap gap-sm">
          <div class="segmented" role="tablist" aria-label="Workout views">
            <button class="seg-btn ${s.view === 'calendar' ? 'active' : ''}" type="button" data-view="calendar">${icon('calendar', 14)} Calendar</button>
            <button class="seg-btn ${s.view === 'list' ? 'active' : ''}" type="button" data-view="list">${icon('list', 14)} Upcoming</button>
            <button class="seg-btn ${s.view === 'analytics' ? 'active' : ''}" type="button" data-view="analytics">${icon('chart', 14)} Analytics</button>
          </div>
          <button class="btn btn-primary" type="button" data-new>${icon('plus', 16)} New workout</button>
        </div>
      </div>
      ${s.error ? `<div class="inline-note danger">${icon('alert', 16)}<div>${escapeHtml(s.error)}</div></div>` : ''}
      ${s.view === 'calendar' ? calendarMarkup() : s.view === 'list' ? listMarkup() : analyticsMarkup()}
    </div>`;
    bind();
  }

  function bind() {
    root.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
    root.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', () => openWorkoutForm(null, todayISO())));
    root.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
      let m = s.month + Number(b.dataset.month); let y = s.year;
      if (m < 1) { m = 12; y -= 1; } else if (m > 12) { m = 1; y += 1; }
      s.month = m; s.year = y; s.cal = null; loadAll(true);
    }));
    root.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => openDayModal(b.dataset.day)));
    root.querySelectorAll('[data-add-date]').forEach((b) => b.addEventListener('click', () => openWorkoutForm(null, b.dataset.addDate)));
    root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openWorkoutDetail(Number(b.dataset.open))));
    root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openWorkoutForm(Number(b.dataset.edit))));
    root.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => deleteWorkout(Number(b.dataset.delete), b)));
    root.querySelectorAll('[data-complete]').forEach((b) => b.addEventListener('click', () => completeWorkout(Number(b.dataset.complete), b)));
  }

  async function fetchWorkout(id) {
    if (s.cal) {
      for (const d of s.cal.days || []) for (const w of d.workouts || []) if (w.id === id) {
        try { return await api(`/workouts/${id}`); } catch { /* fall through */ }
      }
    }
    return api(`/workouts/${id}`);
  }

  async function completeWorkout(id, btn) {
    setBusy(btn, true);
    try {
      const done = await api(`/workouts/${id}/complete`, { method: 'POST', body: {} });
      toast('Workout marked as completed.');
      window.dispatchEvent(new CustomEvent('mf:workout-completed', { detail: done }));
      await refresh();
    } catch (err) { toast(err.message, 'error'); setBusy(btn, false); }
  }

  async function deleteWorkout(id, btn) {
    const ok = await confirmDialog({ title: 'Delete workout?', message: 'This removes the workout and its logged sets. This cannot be undone.', confirmLabel: 'Delete workout', tone: 'danger', iconName: 'trash' });
    if (!ok) return;
    setBusy(btn, true);
    try {
      await api(`/workouts/${id}`, { method: 'DELETE' });
      toast('Workout deleted.');
      await refresh();
    } catch (err) { toast(err.message, 'error'); setBusy(btn, false); }
  }

  function exerciseRowsHtml(exercises = []) {
    return exercises.map((ex) => exerciseRowHtml(ex)).join('') || exerciseRowHtml(null);
  }

  function exerciseRowHtml(ex) {
    const lib = s.library || [];
    const categories = Array.from(new Set(lib.map((e) => e.target_muscle).filter(Boolean)));
    const muscles = categories.length ? categories : ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Core', 'Full Body', 'Cardio'];
    const mg = ex?.muscle_group || 'Full Body';
    return `<div class="exercise-row" data-ex-row>
      <label class="field ex-name"><span class="field-label">Exercise</span><input class="input" name="ex_name" list="exercise-library" value="${escapeHtml(ex?.name || '')}" placeholder="e.g. Barbell bench press" maxlength="160" required></label>
      <label class="field"><span class="field-label">Muscle group</span><select class="select" name="ex_muscle">${muscles.map((m) => `<option ${m === mg ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}</select></label>
      <label class="field ex-num"><span class="field-label">Sets</span><input class="input" name="ex_sets" type="number" min="1" max="20" value="${num(ex?.sets ?? 3)}" required></label>
      <label class="field ex-num"><span class="field-label">Reps</span><input class="input" name="ex_reps" type="number" min="1" max="200" value="${num(ex?.reps ?? 10)}" required></label>
      <label class="field ex-num"><span class="field-label">Weight (kg)</span><input class="input" name="ex_weight" type="number" min="0" max="1000" step="0.5" value="${num(ex?.weight_kg ?? 0, 1)}" required></label>
      <label class="field ex-num"><span class="field-label">Rest (s)</span><input class="input" name="ex_rest" type="number" min="0" max="900" step="5" value="${num(ex?.rest_sec ?? 60)}" required></label>
      <button class="icon-btn sm danger ex-remove" type="button" data-remove-ex aria-label="Remove exercise">${icon('x', 16)}</button>
    </div>`;
  }

  function openDayModal(date) {
    const cell = (s.cal?.days || []).find((d) => d.date === date);
    const items = cell?.workouts || [];
    const modal = openModal({
      title: fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' }),
      subtitle: items.length ? `${items.length} workout${items.length === 1 ? '' : 's'} scheduled` : 'Nothing scheduled yet',
      body: items.length ? `<div class="list-rows">${items.map((w) => `<div class="list-row workout-row">
          <span class="list-row-icon">${icon(w.focus === 'Rest' ? 'leaf' : 'dumbbell', 18)}</span>
          <button class="list-row-body workout-open" type="button" data-open="${w.id}"><strong>${escapeHtml(w.name)}</strong><small>${escapeHtml(w.focus || '')} \u00b7 ${num(w.duration_min)} min \u00b7 ${escapeHtml(w.status_label || '')} \u00b7 ${num(w.completed_exercises || 0)}/${num(w.exercise_count || 0)} exercises</small></button>
          <span class="badge ${statusClass(w.status)}">${escapeHtml(w.status_label || '')}</span>
        </div>`).join('')}</div>` : emptyState('Rest day', 'Add a workout to plan this day.', 'calendar'),
      footer: `<button class="btn btn-ghost" type="button" data-modal-close>Close</button><button class="btn btn-primary" type="button" data-add-here>${icon('plus', 15)} Add workout</button>`,
    });
    modal.footer.querySelector('[data-add-here]').addEventListener('click', () => { modal.close(); openWorkoutForm(null, date); });
    modal.body.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', async () => { modal.close(); await openWorkoutDetail(Number(b.dataset.open)); }));
  }

  async function openWorkoutDetail(id) {
    let w;
    try { w = await api(`/workouts/${id}`); } catch (err) { toast(err.message, 'error'); return; }
    const modal = openModal({
      title: w.name,
      subtitle: `${fmtDate(w.date, { weekday: 'short', day: 'numeric', month: 'long' })} \u00b7 ${w.focus || ''} \u00b7 ${num(w.duration_min)} min`,
      size: 'modal-lg',
      body: `<div class="stack-sm" data-detail-body>
        <div class="row wrap gap-sm">
          <span class="badge ${statusClass(w.status)}">${escapeHtml(w.status_label || w.status)}</span>
          <span class="chip chip-ghost">${icon('dumbbell', 13)} ${num(w.exercise_count || 0)} exercises</span>
          ${w.volume_kg ? `<span class="chip chip-plum">${icon('chart', 13)} ${num(w.volume_kg)} kg volume</span>` : ''}
          ${w.completed_at ? `<span class="chip chip-sage">${icon('checkCircle', 13)} ${escapeHtml(fmtDate(w.completed_at, { day: 'numeric', month: 'short' }))}</span>` : ''}
        </div>
        ${w.notes ? `<div class="inline-note">${icon('info', 15)}<div>${escapeHtml(w.notes)}</div></div>` : ''}
        ${w.focus === 'Rest' ? emptyState('Rest and recovery', 'Rest days let your muscles adapt to training load.', 'leaf') : `<div class="list-rows">${(w.exercises || []).map((ex) => `<label class="list-row exercise-check ${ex.completed ? 'is-done' : ''}">
          <input type="checkbox" data-ex-toggle="${ex.id}" ${ex.completed ? 'checked' : ''} ${w.status === 'rest' ? 'disabled' : ''}>
          <div class="list-row-body"><strong>${escapeHtml(ex.name)}</strong><small>${escapeHtml(ex.muscle_group || '')} \u00b7 ${num(ex.sets)} sets \u00d7 ${num(ex.reps)} reps \u00b7 ${num(ex.weight_kg, 1)} kg \u00b7 rest ${num(ex.rest_sec)} s</small></div>
          <span class="badge ${ex.completed ? 'ok' : 'neutral'}">${ex.completed ? 'Done' : 'Open'}</span>
        </label>`).join('')}</div>`}
      </div>`,
      footer: `${w.focus !== 'Rest' && w.status !== 'completed' ? `<button class="btn btn-primary" type="button" data-complete-detail>${icon('check', 15)} Complete workout</button>` : ''}
        <button class="btn btn-soft" type="button" data-edit-detail>${icon('edit', 15)} Edit</button>
        <button class="btn btn-ghost danger" type="button" data-delete-detail>${icon('trash', 15)} Delete</button>`,
    });
    modal.body.querySelectorAll('[data-ex-toggle]').forEach((cb) => cb.addEventListener('change', async () => {
      cb.disabled = true;
      try {
        const updated = await api(`/workouts/${w.id}/exercises/${cb.dataset.exToggle}`, { method: 'PATCH', body: { completed: cb.checked } });
        w = updated;
        toast(cb.checked ? 'Exercise completed.' : 'Exercise reopened.', 'success');
        window.dispatchEvent(new CustomEvent('mf:workout-completed', { detail: { id: w.id } }));
        await refresh();
        modal.body.querySelector('[data-detail-body]').outerHTML = `<div class="stack-sm" data-detail-body>
          <div class="row wrap gap-sm"><span class="badge ${statusClass(w.status)}">${escapeHtml(w.status_label || w.status)}</span><span class="chip chip-ghost">${icon('dumbbell', 13)} ${num(w.exercise_count || 0)} exercises</span>${w.volume_kg ? `<span class="chip chip-plum">${icon('chart', 13)} ${num(w.volume_kg)} kg volume</span>` : ''}</div>
          <div class="list-rows">${(w.exercises || []).map((ex) => `<label class="list-row exercise-check ${ex.completed ? 'is-done' : ''}"><input type="checkbox" data-ex-toggle="${ex.id}" ${ex.completed ? 'checked' : ''}><div class="list-row-body"><strong>${escapeHtml(ex.name)}</strong><small>${escapeHtml(ex.muscle_group || '')} \u00b7 ${num(ex.sets)} sets \u00d7 ${num(ex.reps)} reps \u00b7 ${num(ex.weight_kg, 1)} kg</small></div><span class="badge ${ex.completed ? 'ok' : 'neutral'}">${ex.completed ? 'Done' : 'Open'}</span></label>`).join('')}</div>
        </div>`;
        modal.close();
        await openWorkoutDetail(w.id);
      } catch (err) { toast(err.message, 'error'); cb.disabled = false; cb.checked = !cb.checked; }
    }));
    modal.footer.querySelector('[data-complete-detail]')?.addEventListener('click', async (e) => {
      setBusy(e.currentTarget, true);
      try {
        const done = await api(`/workouts/${w.id}/complete`, { method: 'POST', body: {} });
        modal.close(); toast('Workout marked as completed.');
        window.dispatchEvent(new CustomEvent('mf:workout-completed', { detail: done }));
        await refresh();
      } catch (err) { toast(err.message, 'error'); setBusy(e.currentTarget, false); }
    });
    modal.footer.querySelector('[data-edit-detail]')?.addEventListener('click', () => { modal.close(); openWorkoutForm(w); });
    modal.footer.querySelector('[data-delete-detail]')?.addEventListener('click', async () => {
      modal.close(); await deleteWorkout(w.id, null);
    });
  }

  async function openWorkoutForm(workoutOrId, presetDate = todayISO()) {
    let workout = null;
    if (workoutOrId) {
      try { workout = typeof workoutOrId === 'object' ? workoutOrId : await api(`/workouts/${workoutOrId}`); }
      catch (err) { toast(err.message, 'error'); return; }
    }
    const isEdit = Boolean(workout);
    const lib = s.library || [];
    const defaultDate = workout?.date || presetDate || todayISO();
    const focus = workout?.focus || 'Full Body';
    const status = workout?.status || 'planned';
    const datalist = `<datalist id="exercise-library">${lib.map((e) => `<option value="${escapeHtml(e.name)}" data-muscle="${escapeHtml(e.target_muscle || '')}" data-sets="${escapeHtml(String(e.sets || 3))}" data-reps="${escapeHtml(String(e.reps || '10').split(/[^0-9]/)[0] || '10')}"></option>`).join('')}</datalist>`;

    const modal = openModal({
      title: isEdit ? 'Edit workout' : 'New workout',
      subtitle: isEdit ? `${workout.name} \u00b7 ${fmtDate(workout.date, { day: 'numeric', month: 'short' })}` : 'Plan a session or log one you have completed.',
      size: 'modal-lg',
      body: `<form class="stack-sm" id="workout-form" novalidate>${datalist}
        <div class="form-grid two">
          <label class="field"><span class="field-label">Date</span><input class="input" name="date" type="date" value="${escapeHtml(defaultDate)}" required></label>
          <label class="field"><span class="field-label">Name</span><input class="input" name="name" type="text" value="${escapeHtml(workout?.name || '')}" placeholder="e.g. Upper Body Strength" maxlength="160" required></label>
          <label class="field"><span class="field-label">Focus</span><select class="select" name="focus">${FOCUS_OPTIONS.map((f) => `<option ${f === focus ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}</select></label>
          <label class="field"><span class="field-label">Duration (min)</span><input class="input" name="duration_min" type="number" min="5" max="600" value="${num(workout?.duration_min ?? 45)}" required></label>
          <label class="field"><span class="field-label">Status</span><select class="select" name="status"><option value="planned" ${status === 'planned' ? 'selected' : ''}>Planned</option><option value="completed" ${status === 'completed' ? 'selected' : ''}>Completed</option><option value="rest" ${status === 'rest' ? 'selected' : ''}>Rest day</option></select></label>
          <label class="field span-all"><span class="field-label">Notes <span class="optional">optional</span></span><textarea class="textarea" name="notes" placeholder="Warm-up, focus cues or how the session felt\u2026">${escapeHtml(workout?.notes || '')}</textarea></label>
        </div>
        <div class="modal-section" data-exercises-section>
          <div class="row between wrap gap-sm">
            <h4>Exercises</h4>
            <button class="btn btn-soft btn-xs" type="button" data-add-ex>${icon('plus', 13)} Add exercise</button>
          </div>
          <div class="stack-sm" data-ex-list>${exerciseRowsHtml(workout?.exercises || [])}</div>
          <p class="tiny muted">Rest days do not need exercises. Other workouts need at least one.</p>
        </div>
      </form>`,
      footer: `<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button><button class="btn btn-primary" type="submit" form="workout-form" data-save>${icon('check', 15)} ${isEdit ? 'Save changes' : 'Create workout'}</button>`,
    });

    const form = modal.body.querySelector('#workout-form');
    const saveBtn = modal.footer.querySelector('[data-save]');
    const listEl = form.querySelector('[data-ex-list]');
    const focusSel = form.querySelector('[name="focus"]');
    const statusSel = form.querySelector('[name="status"]');
    const exSection = form.querySelector('[data-exercises-section]');

    function syncRest() {
      const rest = focusSel.value.trim().toLowerCase() === 'rest';
      exSection.classList.toggle('hide', rest);
      if (rest) statusSel.value = 'rest';
      statusSel.disabled = rest;
    }
    focusSel.addEventListener('change', syncRest);
    syncRest();

    function bindRow(row) {
      row.querySelector('[data-remove-ex]')?.addEventListener('click', () => {
        if (listEl.querySelectorAll('[data-ex-row]').length <= 1) { toast('Keep at least one exercise row.', 'info'); return; }
        row.remove();
      });
      const nameInput = row.querySelector('[name="ex_name"]');
      nameInput?.addEventListener('change', () => {
        const match = lib.find((e) => e.name.toLowerCase() === nameInput.value.trim().toLowerCase());
        if (!match) return;
        const mgSel = row.querySelector('[name="ex_muscle"]');
        const target = match.target_muscle || '';
        if (mgSel && target && Array.from(mgSel.options).some((o) => o.value === target)) mgSel.value = target;
        row.querySelector('[name="ex_sets"]').value = num(match.sets || 3);
        const reps = String(match.reps || '10').match(/\d+/);
        row.querySelector('[name="ex_reps"]').value = reps ? reps[0] : 10;
      });
    }
    listEl.querySelectorAll('[data-ex-row]').forEach(bindRow);
    form.querySelector('[data-add-ex]').addEventListener('click', () => {
      listEl.insertAdjacentHTML('beforeend', exerciseRowHtml(null));
      bindRow(listEl.lastElementChild);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFormErrors(form);
      const fd = new FormData(form);
      const date = String(fd.get('date') || '').trim();
      const name = String(fd.get('name') || '').trim();
      const focusVal = String(fd.get('focus') || 'Full Body').trim();
      const duration = Number(fd.get('duration_min'));
      const notes = String(fd.get('notes') || '').trim();
      const isRest = focusVal.toLowerCase() === 'rest';
      let statusVal = isRest ? 'rest' : String(fd.get('status') || 'planned');
      if (statusVal === 'rest' && !isRest) statusVal = 'planned';
      let bad = false;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setFieldError(form, 'date', 'Choose a date.'); bad = true; }
      if (name.length < 2) { setFieldError(form, 'name', 'Enter a workout name (at least 2 characters).'); bad = true; }
      if (!Number.isFinite(duration) || duration < 5 || duration > 600) { setFieldError(form, 'duration_min', 'Duration must be between 5 and 600 minutes.'); bad = true; }
      const exercises = [];
      if (!isRest) {
        listEl.querySelectorAll('[data-ex-row]').forEach((row, idx) => {
          const exName = row.querySelector('[name="ex_name"]').value.trim();
          if (!exName) return;
          const sets = Number(row.querySelector('[name="ex_sets"]').value);
          const reps = Number(row.querySelector('[name="ex_reps"]').value);
          const weight = Number(row.querySelector('[name="ex_weight"]').value);
          const rest = Number(row.querySelector('[name="ex_rest"]').value);
          exercises.push({
            name: exName, muscle_group: row.querySelector('[name="ex_muscle"]').value || 'Full Body',
            sets: Number.isFinite(sets) ? Math.max(1, Math.min(20, sets)) : 3,
            reps: Number.isFinite(reps) ? Math.max(1, Math.min(200, reps)) : 10,
            weight_kg: Number.isFinite(weight) ? Math.max(0, Math.min(1000, weight)) : 0,
            rest_sec: Number.isFinite(rest) ? Math.max(0, Math.min(900, rest)) : 60,
            duration_min: 0,
            completed: statusVal === 'completed' || Boolean(workout?.exercises?.[idx]?.completed),
          });
        });
        if (!exercises.length) { toast('Add at least one exercise, or choose the Rest focus.', 'warning'); bad = true; }
      }
      if (bad) return;
      const payload = { date, name, focus: focusVal, duration_min: Math.round(duration), status: statusVal, notes: notes || null, exercises: isRest ? [] : exercises };
      setBusy(saveBtn, true, isEdit ? 'Saving\u2026' : 'Creating\u2026');
      try {
        if (isEdit) await api(`/workouts/${workout.id}`, { method: 'PUT', body: payload });
        else await api('/workouts', { method: 'POST', body: payload });
        modal.close(true);
        toast(isEdit ? 'Workout updated.' : 'Workout created.');
        const [y, m] = date.split('-').map(Number);
        if (!isEdit && y && m) { s.year = y; s.month = m; }
        if (s.view === 'list') s.list = null;
        await loadAll(false);
      } catch (err) {
        toast(err.message, 'error');
        if (err.fields) Object.entries(err.fields).forEach(([k, v]) => setFieldError(form, k, String(v)));
        setBusy(saveBtn, false);
      }
    });
  }

  await loadAll(true);
  return () => {};
}
