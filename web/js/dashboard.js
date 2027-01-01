// MetaFitness home command center: 3D twin stage, rank journey, daily overview,
// workout plan, nutrition tracker and dream-physique comparison in one screen.
import { api, state, escapeHtml, num, fmtDate, todayISO } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry } from './ui.js';
import { mountMiniAvatar3D } from './anatomy3d.js';

const clampPct = (v) => Math.max(0, Math.min(100, Number(v) || 0));
const r0 = (v) => Math.round(Number(v) || 0);
const kfmt = (v) => r0(v).toLocaleString();
const titleCase = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

const VIEWS = [
  { deg: 0, label: 'Front', hint: 'Front view' },
  { deg: 90, label: 'Side', hint: 'Side view' },
  { deg: 180, label: 'Back', hint: 'Back view' },
  { deg: 315, label: '3/4', hint: 'Three-quarter view' },
];

const GOAL_ASSET = {
  fat_to_lean: 'cut_muscular',
  lean_to_muscular: 'lean_bulk',
  lean_defined: 'cut_muscular',
  athletic: 'recomp',
  muscle_development: 'lean_bulk',
  body_recomposition: 'recomp',
  strength_oriented: 'recomp',
  custom: 'recomp',
};

const PALETTE = [
  ['Plum Haze', '#6E5874'], ['Lilac Echo', '#A492AD'], ['Apricot', '#CEAE9F'],
  ['Chiffon', '#E7DED3'], ['Sage', '#A4B09C'], ['Evergreen', '#4E5F4B'],
];

function ringStyle(pct) {
  return `--pct:${Math.round(clampPct(pct))}`;
}

function macroRow(label, value, target, tone) {
  const p = target > 0 ? clampPct((Number(value) / Number(target)) * 100) : 0;
  return `<div class="mf-macro">
    <div class="mf-macro-head"><span>${escapeHtml(label)}</span><strong>${r0(value)}<small> / ${r0(target)} g</small></strong></div>
    <div class="mf-bar ${tone}"><i style="width:${p.toFixed(1)}%"></i></div>
  </div>`;
}

export async function render(page, ctx) {
  page.innerHTML = `<div class="mf-home-loading">${loadingHtml('Assembling your MetaFitness dashboard…')}</div>`;
  let data;
  let twin;
  try {
    [data, twin] = await Promise.all([api('/dashboard'), api('/twin/overview')]);
  } catch (err) {
    page.innerHTML = errorHtml(err?.message || 'Could not load your dashboard right now.');
    bindRetry(page, () => render(page, ctx));
    return;
  }

  const tomorrow = data.today || {};
  const nut = tomorrow.nutrition || {};
  const wkt = tomorrow.workouts || {};
  const progress = data.fitness_progress || {};
  const comps = {};
  (progress.components || []).forEach((c) => { comps[c.key] = c; });
  state.notifications = data.notifications || [];
  window.dispatchEvent(new CustomEvent('mf:notifications', { detail: state.notifications }));

  const a = twin.actual_body_state || {};
  const comp = twin.comparison || {};
  const target = twin.target_physique || {};
  const g = twin.game_evolution_state || {};
  const rank = g.rank || { id: 'bronze', label: 'BRONZE', title: 'Foundation', color: '#C98A5B', index: 0, progress_pct: 0, xp_into_rank: 0, xp_span: 1, ceiling: 250 };
  const ranks = (g.ranks && g.ranks.length ? g.ranks : [
    { id: 'bronze', label: 'BRONZE', title: 'Foundation', min_xp: 0, color: '#C98A5B' },
    { id: 'silver', label: 'SILVER', title: 'Consistency', min_xp: 250, color: '#BFC8D4' },
    { id: 'gold', label: 'GOLD', title: 'Development', min_xp: 600, color: '#E3BB4F' },
    { id: 'platinum', label: 'PLATINUM', title: 'Advanced', min_xp: 1050, color: '#9ADDE3' },
    { id: 'diamond', label: 'DIAMOND', title: 'Major achievement', min_xp: 1550, color: '#B7A6FF' },
  ]);
  const next = g.next_rank || null;
  const xp = r0(g.xp);
  const rankPct = clampPct(rank.progress_pct);
  const ceiling = r0(rank.ceiling || next?.min_xp || xp);
  const streak = r0(g.streak_days);
  const closer = clampPct(Math.round((Number(g.simulated_progress) || 0) * 100));
  const outfit = g.outfit || {};
  const outfits = g.outfits || [];

  const fig = comp.simulated?.figure || a.figure || {};
  const rawSex = String(fig.gender || fig.sex || state.profile?.gender || 'male').toLowerCase();
  const sex = rawSex === 'female' ? 'female' : 'male';
  const bodyFat = Number(a.figure?.body_fat_pct ?? 20);

  const workoutPct = clampPct(comps.training?.score ?? (wkt.planned ? ((wkt.completed || 0) / wkt.planned) * 100 : 0));
  const nutrition = twin.nutrition || {};
  const nToday = nutrition.today || {};
  const adherenceToday = clampPct(nToday.adherence_pct);
  const nutritionPct = clampPct(nutrition.week?.adherence_pct ?? adherenceToday);

  const calNow = r0(nToday.calories ?? nut.calories);
  const calTarget = r0(nToday.calorie_target || nut.calorie_target || 0);
  const waterMl = r0(nToday.water_ml ?? nut.water_ml);
  const waterGoal = r0(nToday.water_goal_ml || nut.water_goal_ml || 2500);
  const protein = Number(nToday.protein_g ?? nut.protein_g ?? 0);
  const carbs = Number(nToday.carbs_g ?? nut.carbs_g ?? 0);
  const fat = Number(nToday.fat_g ?? nut.fat_g ?? 0);
  const proteinTarget = Number(nToday.protein_target_g || nut.protein_target_g || 0);
  const carbTarget = Number(nut.carb_target_g || 0);
  const fatTarget = Number(nut.fat_target_g || 0);
  const loggedToday = Boolean(nToday.logged || nut.has_data);
  const onTrack = loggedToday && calNow <= calTarget * 1.1 && calNow >= calTarget * 0.6;
  const waterOk = waterGoal > 0 && waterMl >= waterGoal * 0.8;
  const nutritionStatus = !loggedToday ? 'Not logged yet' : (calNow > calTarget * 1.1 ? 'Above target' : (onTrack ? 'On Track!' : 'Keep logging'));
  const nutritionPctRing = adherenceToday || (calTarget ? clampPct((calNow / calTarget) * 100) : 0);

  const goalType = target.goal_type || 'body_recomposition';
  const goalLabel = target.selected ? (target.label || titleCase(goalType)) : 'Choose your dream physique';
  const goalImg = `/assets/evolution/goal-${GOAL_ASSET[goalType] || 'recomp'}-${sex}.webp`;
  const startKey = bodyFat >= (sex === 'female' ? 34 : 24) ? 'soft' : (bodyFat <= (sex === 'female' ? 25 : 15) ? 'lean' : 'average');
  const currentImg = `/assets/evolution/start-${startKey}-${sex}.webp`;
  const tierFallback = `/assets/evolution/tier-${rank.id}-${sex}.webp`;

  const dailyWorkout = twin.daily?.workout || twin.daily_workout || null;
  const upcoming = twin.daily?.upcoming || [];
  const exercises = dailyWorkout?.exercises || [];
  const workoutDone = Boolean(twin.daily?.workout_completed_today);

  const rankTitle = titleCase(rank.label);
  const rankSub = rank.title || '';
  const level = (Number(rank.index) || 0) + 1;
  const isDiamond = rank.id === 'diamond';

  const journey = ranks.map((r, i) => {
    const reached = xp >= (Number(r.min_xp) || 0);
    const current = r.id === rank.id;
    return `<li class="mf-rank-step ${current ? 'current' : ''} ${reached ? 'reached' : ''}" style="--medal:${escapeHtml(r.color || '#BFC8D4')}">
      <span class="mf-medal sm" aria-hidden="true">${icon(current ? 'award' : 'check', 16)}</span>
      <strong>${escapeHtml(titleCase(r.label))}</strong>
      <small>${escapeHtml(r.title || '')}</small>
      ${i < ranks.length - 1 ? `<i class="mf-rank-arrow" aria-hidden="true">›</i>` : ''}
    </li>`;
  }).join('');

  function exerciseRows(list, limit = 4) {
    if (!list.length) return '';
    return list.slice(0, limit).map((ex) => {
      const detail = [
        ex.sets && ex.reps ? `${ex.sets} × ${ex.reps}` : (ex.duration_min ? `${ex.duration_min} min` : ''),
        ex.weight_kg ? `${ex.weight_kg} kg` : '',
        ex.rest_sec ? `${ex.rest_sec}s rest` : '',
      ].filter(Boolean).join(' · ');
      return `<li class="mf-ex-row">
        <span class="mf-ex-icon">${icon('dumbbell', 17)}</span>
        <div><strong>${escapeHtml(ex.name || 'Exercise')}</strong><small>${escapeHtml(detail || 'Log sets in your workout')}</small></div>
        <span class="mf-ex-check" aria-hidden="true">${icon('check', 12)}</span>
      </li>`;
    }).join('');
  }

  function weekRows() {
    const rows = [];
    if (dailyWorkout) rows.push(dailyWorkout);
    upcoming.forEach((w) => { if (w && w.id !== dailyWorkout?.id) rows.push(w); });
    if (!rows.length) return '';
    return rows.slice(0, 3).map((w) => {
      const d = w.date ? fmtDate(w.date) : '';
      return `<li class="mf-week-row">
        <span class="mf-week-date">${escapeHtml(d)}</span>
        <div><strong>${escapeHtml(w.name || 'Workout')}</strong><small>${escapeHtml(w.focus || '')}${w.duration_min ? ` · ${r0(w.duration_min)} min` : ''}</small></div>
        <span class="mf-tag ${w.status === 'completed' ? 'done' : ''}">${escapeHtml(w.status_label || titleCase(w.status || 'Planned'))}</span>
      </li>`;
    }).join('');
  }

  page.innerHTML = `<div class="mf-home">
    <section class="mf-hero-card" aria-label="Your 3D digital twin">
      <header class="mf-hero-head">
        <div class="mf-rank-id">
          <span class="mf-medal lg" style="--medal:${escapeHtml(rank.color || '#C98A5B')}" aria-hidden="true">${icon('award', 30)}</span>
          <div><strong>${escapeHtml(rankTitle)}</strong><small>Lv. ${level} · ${escapeHtml(rankSub)}</small></div>
        </div>
        <div class="mf-xp-block">
          <div class="mf-xp-label"><span>XP</span><strong>${kfmt(xp)} / ${kfmt(ceiling)}</strong></div>
          <div class="mf-xp-bar"><i style="width:${rankPct.toFixed(1)}%"></i></div>
        </div>
        <a class="mf-round-btn" href="#/app/twin" aria-label="Open Twin Studio">${icon('trendingUp', 18)}</a>
      </header>

      <div class="mf-hero-body">
        <div class="mf-thumb-rail" role="group" aria-label="Camera views">
          ${VIEWS.map((v, i) => `<button type="button" class="mf-thumb ${i === 0 ? 'active' : ''}" data-thumb="${i}" data-deg="${v.deg}" aria-label="${v.hint}" title="${v.hint}">
            <img alt="" src="${tierFallback}" data-fallback="${tierFallback}">
            <span>${v.label}</span>
          </button>`).join('')}
        </div>

        <div class="mf-stage-wrap">
          <div id="mf-stage" class="mf-stage"></div>
          <div class="mf-stage-tools" role="group" aria-label="Camera controls">
            <button type="button" data-stage-action="zoom-in" aria-label="Zoom in">${icon('plus', 15)}</button>
            <button type="button" data-stage-action="zoom-out" aria-label="Zoom out">${icon('minus', 15)}</button>
            <button type="button" data-stage-action="reset" aria-label="Reset camera">${icon('maximize', 14)}</button>
          </div>
          <p class="mf-stage-disclaimer">${icon('shield', 12)} Simulated twin · game projection. Actual body changes only with a new assessment.</p>
        </div>

        <div class="mf-hero-stats">
          <div class="mf-stat-card">
            <span class="mf-stat-icon lilac">${icon('dumbbell', 19)}</span>
            <div><small>Workout</small><strong>${Math.round(workoutPct)}%</strong></div>
          </div>
          <div class="mf-stat-card">
            <span class="mf-stat-icon rose">${icon('apple', 19)}</span>
            <div><small>Nutrition</small><strong>${Math.round(nutritionPct)}%</strong></div>
          </div>
          <div class="mf-stat-card">
            <span class="mf-stat-icon amber">${icon('flame', 19)}</span>
            <div><small>Streak</small><strong>${streak} ${streak === 1 ? 'Day' : 'Days'}</strong></div>
          </div>
          <div class="mf-nudge">
            <span class="mf-nudge-icon">${icon('trendingUp', 18)}</span>
            <div><strong>Keep Going!</strong><p>You're ${closer}% closer to your dream physique!</p></div>
          </div>
        </div>
      </div>

      <footer class="mf-hero-foot">
        <button type="button" class="mf-pill-btn" data-stage-action="auto" aria-pressed="true">${icon('rotate', 15)} <span>360° View</span></button>
        <span class="mf-drag-hint">${icon('rotate', 13)} Drag to rotate · pinch or scroll to zoom</span>
        <span class="mf-spacer"></span>
        <a class="mf-outfit-chip" href="#/app/twin" title="Change outfit in Twin Studio">
          <span class="mf-outfit-dot" style="background:${escapeHtml(outfit.color || '#3F4A5A')}"></span>
          ${escapeHtml(outfit.label || 'Studio Onyx')}
        </a>
        <a class="mf-round-btn light" href="#/app/twin" aria-label="Change outfit in Twin Studio">${icon('body', 17)}</a>
      </footer>
    </section>

    <aside class="mf-side-col">
      <section class="mf-card mf-journey-card">
        <div class="mf-card-head"><h3>${icon('sparkles', 17)} Your Transformation Journey</h3></div>
        <ol class="mf-rank-journey">${journey}</ol>
        <div class="mf-progress-grid">
          <div class="mf-current-progress">
            <span class="mf-mini-label">Current Progress</span>
            <div class="mf-current-rank">
              <span class="mf-medal sm" style="--medal:${escapeHtml(rank.color || '#C98A5B')}" aria-hidden="true">${icon('award', 17)}</span>
              <div><strong>${escapeHtml(rankTitle)}</strong><small>${escapeHtml(rankSub)} in progress</small></div>
            </div>
            <div class="mf-xp-bar dark"><i style="width:${rankPct.toFixed(1)}%"></i></div>
            <div class="mf-xp-foot"><span>${kfmt(rank.xp_into_rank)} / ${kfmt(rank.xp_span)} XP in rank</span><span>${next ? `${kfmt(next.xp_needed)} XP to ${escapeHtml(titleCase(next.label))}` : 'Diamond reached'}</span></div>
          </div>
          <div class="mf-aim-card">
            <span class="mf-aim-icon">${icon('trophy', 21)}</span>
            <strong>${isDiamond ? 'Diamond Rank achieved!' : 'Aim for the Diamond Rank!'}</strong>
            <small>${isDiamond ? 'Sustain the habits that earned it.' : 'Consistency unlocks every tier.'}</small>
          </div>
        </div>
      </section>

      <section class="mf-card mf-overview-card">
        <div class="mf-card-head">
          <h3>${icon('calendar', 16)} Today's Overview</h3>
          <a href="#/app/analytics" class="mf-link">View Details ${icon('arrowRight', 13)}</a>
        </div>
        <div class="mf-overview-body">
          <div class="mf-rings">
            <div class="mf-ring-wrap">
              <div class="mf-ring" style="${ringStyle(workoutPct)}"><span><strong>${Math.round(workoutPct)}%</strong><small>Workout</small></span></div>
            </div>
            <div class="mf-ring-wrap">
              <div class="mf-ring green" style="${ringStyle(nutritionPctRing)}"><span><strong>${Math.round(nutritionPctRing)}%</strong><small>Nutrition</small></span></div>
            </div>
          </div>
          <ul class="mf-checklist">
            <li class="${workoutDone ? 'done' : ''}"><span class="mf-check">${icon(workoutDone ? 'check' : 'dumbbell', 12)}</span><div><strong>Workout ${workoutDone ? 'Completed' : 'Not logged'}</strong><small>${dailyWorkout ? escapeHtml(dailyWorkout.name || 'Today\'s session') : 'No session scheduled'}</small></div></li>
            <li class="${onTrack ? 'done' : ''}"><span class="mf-check">${icon(onTrack ? 'check' : 'apple', 12)}</span><div><strong>Nutrition ${onTrack ? 'On Track' : 'Not on track yet'}</strong><small>${calNow} / ${calTarget || '—'} kcal</small></div></li>
            <li class="${waterOk ? 'done' : ''}"><span class="mf-check hollow">${icon('droplet', 12)}</span><div><strong>Water Intake</strong><small>${(waterMl / 1000).toFixed(1)} / ${(waterGoal / 1000).toFixed(1)} L</small></div></li>
          </ul>
        </div>
      </section>
    </aside>

    <div class="mf-bottom-row">
    <section class="mf-card mf-echo-card" aria-label="Refined Echo colour palette">
      <div class="mf-card-head"><div><h3>Refined Echo</h3><small class="mf-echo-sub">Color Palette</small></div></div>
      <div class="mf-swatches">
        ${PALETTE.map(([name, hex]) => `<span class="mf-swatch" style="background:${hex}" title="${escapeHtml(name)} ${hex}"><small>${escapeHtml(name)}</small></span>`).join('')}
      </div>
      <p class="mf-echo-note">Your studio palette keeps the interface calm while your progress does the talking.</p>
    </section>

    <section class="mf-card mf-dream-card" aria-label="Your dream physique">
      <div class="mf-card-head"><h3>${icon('target', 16)} Your Dream Physique</h3></div>
      <div class="mf-dream-pair">
        <figure class="mf-dream-fig">
          <div class="mf-dream-img" style="background-image:url('${currentImg}')" role="img" aria-label="Current physique estimate"></div>
          <figcaption><span>Current</span><strong>${a.status === 'assessed' ? 'Actual estimate' : 'Profile baseline'}</strong></figcaption>
        </figure>
        <span class="mf-dream-arrow" aria-hidden="true">»</span>
        <figure class="mf-dream-fig goal">
          <div class="mf-dream-img" style="background-image:url('${goalImg}')" role="img" aria-label="Dream physique simulation"></div>
          <figcaption><span>Goal</span><strong>${escapeHtml(goalLabel)}</strong></figcaption>
        </figure>
      </div>
      <a class="mf-card-link" href="#/app/twin">${icon('layers', 13)} Compare actual vs simulated ${icon('arrowRight', 12)}</a>
    </section>

    <section class="mf-card mf-plan-card" aria-label="Workout plan">
      <div class="mf-card-head">
        <h3>${icon('dumbbell', 16)} Workout Plan</h3>
        <a href="#/app/workouts" class="mf-link">View Plan ${icon('arrowRight', 13)}</a>
      </div>
      <div class="mf-tabs" role="tablist" aria-label="Workout plan views">
        <button type="button" role="tab" class="active" data-plan-tab="today" aria-selected="true">Today</button>
        <button type="button" role="tab" data-plan-tab="week" aria-selected="false">This Week</button>
        <button type="button" role="tab" data-plan-tab="ai" aria-selected="false">AI Plan</button>
      </div>
      <div class="mf-plan-pane" data-plan-pane="today">
        ${dailyWorkout ? `<div class="mf-plan-title"><strong>${escapeHtml(dailyWorkout.name || 'Today\'s workout')}</strong><small>${escapeHtml(dailyWorkout.focus || '')}${dailyWorkout.duration_min ? ` · ${r0(dailyWorkout.duration_min)} min` : ''}</small></div>
          <ul class="mf-ex-list">${exerciseRows(exercises, 3)}</ul>
          ${exercises.length > 3 ? `<a class="mf-more-link" href="#/app/workouts">+${exercises.length - 3} more exercises · Open plan</a>` : ''}`
        : `<div class="mf-empty"><span class="mf-empty-icon">${icon('dumbbell', 20)}</span><div><strong>No workout scheduled today</strong><small>Build your own routine or let AI draft one in seconds.</small></div></div>
          <div class="mf-empty-actions"><a class="mf-btn primary" href="#/app/workouts">${icon('plus', 14)} Build a workout</a><a class="mf-btn ghost" href="#/app/twin">${icon('sparkles', 14)} AI generator</a></div>`}
      </div>
      <div class="mf-plan-pane" data-plan-pane="week" hidden>
        ${weekRows() ? `<ul class="mf-week-list">${weekRows()}</ul>` : `<div class="mf-empty"><span class="mf-empty-icon">${icon('calendar', 20)}</span><div><strong>Nothing planned this week yet</strong><small>Your saved sessions and upcoming workouts land here.</small></div></div>`}
      </div>
      <div class="mf-plan-pane" data-plan-pane="ai" hidden>
        <div class="mf-ai-pane">
          <span class="mf-ai-icon">${icon('sparkles', 20)}</span>
          <div><strong>Personalised AI plan</strong><small>Uses your assessment, dream physique, equipment, schedule and recovery. Save only what fits you — nothing is applied automatically.</small></div>
        </div>
        <div class="mf-empty-actions"><a class="mf-btn primary" href="#/app/twin">${icon('sparkles', 14)} Open AI planner</a><a class="mf-btn ghost" href="#/app/workouts">${icon('edit', 14)} Manual builder</a></div>
      </div>
    </section>

    <section class="mf-card mf-nutrition-card" aria-label="Nutrition tracker">
      <div class="mf-card-head">
        <h3>${icon('apple', 16)} Nutrition Tracker</h3>
        <a href="#/app/nutrition" class="mf-link">View Diet ${icon('arrowRight', 13)}</a>
      </div>
      <div class="mf-nutrition-top">
        <div class="mf-ring-wrap">
          <div class="mf-ring green" style="${ringStyle(nutritionPctRing)}"><span><strong>${Math.round(nutritionPctRing)}%</strong><small>Today</small></span></div>
        </div>
        <div class="mf-kcal">
          <strong>${kfmt(calNow)} <small>/ ${kfmt(calTarget)} kcal</small></strong>
          <span class="mf-status ${onTrack ? 'ok' : ''}">${icon(onTrack ? 'checkCircle' : 'info', 13)} ${escapeHtml(nutritionStatus)}</span>
        </div>
      </div>
      <div class="mf-macros">
        ${macroRow('Protein', protein, proteinTarget, 'lilac')}
        ${macroRow('Carbs', carbs, carbTarget, 'green')}
        ${macroRow('Fats', fat, fatTarget, 'apricot')}
      </div>
      <div class="mf-water-row">
        <span class="mf-water-label">${icon('droplet', 14)} Water</span>
        <div class="mf-bar blue"><i style="width:${waterGoal ? clampPct((waterMl / waterGoal) * 100) : 0}%"></i></div>
        <span class="mf-water-value">${(waterMl / 1000).toFixed(1)} / ${(waterGoal / 1000).toFixed(1)} L</span>
      </div>
      <div class="mf-nutrition-actions">
        <a class="mf-btn primary" href="#/app/nutrition">${icon('plus', 14)} Log meal or water</a>
        <a class="mf-btn ghost" href="#/app/insights">${icon('sparkles', 14)} AI insights</a>
      </div>
    </section>

    <section class="mf-quote-card" aria-label="Your fitness your journey">
      <span class="mf-leaf leaf-a" aria-hidden="true"></span>
      <span class="mf-leaf leaf-b" aria-hidden="true"></span>
      <p>Your Fitness<br><em>Your Journey</em></p>
      <span class="mf-quote-rule" aria-hidden="true"></span>
      <a class="mf-quote-link" href="#/app/twin">Open your full Twin Studio ${icon('arrowRight', 13)}</a>
      <span class="mf-quote-dots" aria-hidden="true"><i></i><i></i><i class="on"></i><i></i></span>
    </section>
    </div>
  </div>
  <p class="mf-footnote">${icon('shield', 13)} Rank and XP are validated on the server from real logged activity. The simulated twin is a motivational projection — your actual body state only changes when you add a new photo/measurement assessment.</p>`;

  // ------------------------------------------------------------ interactions
  let disposed = false;
  let avatar = null;
  let token = 0;
  let autoRotate = true;
  const root = page.querySelector('.mf-home');
  const stageHost = page.querySelector('#mf-stage');

  function stageParams() {
    return {
      gender: rawSex, heightCm: fig.height_cm, weightKg: fig.weight_kg,
      bodyFatPct: fig.body_fat_pct, muscleMassPct: fig.muscle_mass_pct, age: fig.age, build: fig.build,
      layer: 'surface', tier: rank.id || 'bronze', aura: true,
      outfitColor: outfit.color, outfitAccent: outfit.accent, outfitTop: outfit.top !== false,
      autoRotate, badge: false,
    };
  }

  function setAutoChip() {
    const btn = root?.querySelector('[data-stage-action="auto"]');
    if (btn) { btn.classList.toggle('active', autoRotate); btn.setAttribute('aria-pressed', String(autoRotate)); }
  }

  function mountStage() {
    token += 1;
    const myToken = token;
    avatar?.dispose?.();
    avatar = null;
    if (!stageHost) return;
    mountMiniAvatar3D(stageHost, stageParams()).then((handle) => {
      if (disposed || myToken !== token || !stageHost.isConnected) { handle?.dispose?.(); return; }
      avatar = handle;
      setAutoChip();
      // Capture live stills from the same twin for the camera rail.
      const timer = setTimeout(() => {
        if (disposed || myToken !== token) return;
        root?.querySelectorAll('[data-thumb]').forEach((btn) => {
          const img = btn.querySelector('img');
          if (!img) return;
          try {
            const url = handle.snapshot?.(Number(btn.dataset.deg) || 0);
            if (url) img.src = url;
          } catch { /* keep fallback render */ }
        });
      }, 380);
      handle._thumbTimer = timer;
    }).catch(() => {});
  }

  function onRootClick(e) {
    const thumb = e.target.closest('[data-thumb]');
    if (thumb) {
      root.querySelectorAll('[data-thumb]').forEach((b) => b.classList.toggle('active', b === thumb));
      autoRotate = false;
      avatar?.setAuto?.(false);
      avatar?.flyToAngle?.(Number(thumb.dataset.deg) || 0, true);
      setAutoChip();
      return;
    }
    const action = e.target.closest('[data-stage-action]');
    if (action) {
      const kind = action.dataset.stageAction;
      if (kind === 'auto') {
        autoRotate = !autoRotate;
        avatar?.setAuto?.(autoRotate);
        setAutoChip();
      } else if (kind === 'zoom-in') avatar?.zoom?.(0.88);
      else if (kind === 'zoom-out') avatar?.zoom?.(1.14);
      else if (kind === 'reset') { autoRotate = true; avatar?.setAuto?.(true); avatar?.resetView?.(); setAutoChip(); }
      return;
    }
    const tab = e.target.closest('[data-plan-tab]');
    if (tab) {
      const key = tab.dataset.planTab;
      root.querySelectorAll('[data-plan-tab]').forEach((b) => {
        const active = b === tab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      root.querySelectorAll('[data-plan-pane]').forEach((pane) => { pane.hidden = pane.dataset.planPane !== key; });
    }
  }

  root.addEventListener('click', onRootClick);
  mountStage();

  // If any thumbnail fallback image fails to load, collapse it to a neutral tile.
  root.querySelectorAll('[data-thumb] img').forEach((img) => {
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
  });

  return () => {
    disposed = true;
    root.removeEventListener('click', onRootClick);
    avatar?.dispose?.();
    avatar = null;
  };
}
