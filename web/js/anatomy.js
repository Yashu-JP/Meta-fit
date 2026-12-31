// 3D Evolution: game-style automatic physique progression driven by tracked records.
// No manual body controls and no muscle library — every value is calculated on the server
// from completed workouts, nutrition logs, hydration, steps and weigh-ins.
import { api, state, escapeHtml, num, fmtDate, toast } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry } from './ui.js';
import { mountMiniAvatar3D, tierColor } from './anatomy3d.js';

function statChip(iconName, label, value) {
  return `<span class="evo-chip">${icon(iconName, 14)}<span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></span>`;
}

function xpRow(item) {
  const pct = Math.max(0, Math.min(100, item.max ? (item.xp / item.max) * 100 : 0));
  const done = pct >= 99.5;
  return `<div class="evo-xp-row ${done ? 'complete' : ''}">
    <span class="evo-xp-icon">${icon(item.icon || 'sparkles', 17)}</span>
    <div class="evo-xp-main">
      <div class="evo-xp-top"><strong>${escapeHtml(item.label)}</strong><span>${num(item.xp)} / ${num(item.max)} XP</span></div>
      <div class="evo-xp-track"><i style="width:${pct.toFixed(1)}%"></i></div>
      <small>${escapeHtml(item.detail)}</small>
    </div>
    <span class="evo-xp-check">${icon(done ? 'checkCircle' : 'plus', 16)}</span>
  </div>`;
}

function tierLadder(data) {
  return `<div class="evo-tier-track" role="list" aria-label="Evolution tiers">
    ${data.tiers.map((t) => `<div class="evo-tier-step ${t.current ? 'current' : ''} ${t.reached ? 'reached' : ''}" role="listitem" style="--step-color:${tierColor(t.id)}">
      <span class="evo-tier-node">${icon(t.reached ? (t.current ? 'sparkles' : 'check') : 'lock', 14)}</span>
      <div class="evo-tier-copy">
        <strong>${escapeHtml(t.label)}</strong>
        <small>${num(t.min_xp)} XP</small>
        <em>${escapeHtml(t.motto)}</em>
      </div>
    </div>`).join('')}
  </div>`;
}

function physiqueCard(data) {
  const a = data.avatar;
  const base = a.base || {};
  const up = a.upgrades || {};
  const bfDelta = up.fat_loss_pct ?? 0;
  const mmDelta = up.muscle_gain_pct ?? 0;
  return `<section class="card evo-physique-card">
    <div class="card-head">
      <div>
        <span class="eyebrow">Physique upgrades</span>
        <h3>How your 3D model evolved</h3>
        <p class="card-sub">Starting estimates from your profile, upgraded automatically by your ${escapeHtml(data.tier.label)} tier.</p>
      </div>
      <span class="chip evo-tier-chip" style="--tier-color:${tierColor(data.tier.id)}">${icon('body', 13)} ${escapeHtml(data.tier.label)} tier</span>
    </div>
    <div class="evo-upgrade-grid">
      <div class="evo-upgrade-tile">
        <small>Body fat</small>
        <div class="evo-upgrade-values"><span>${base.body_fat_pct ?? '—'}%</span>${icon('arrowRight', 14)}<strong>${a.body_fat_pct}%</strong></div>
        <em class="${bfDelta > 0 ? 'good' : ''}">${icon(bfDelta > 0 ? 'trendingDown' : 'minus', 13)} ${bfDelta > 0 ? `${bfDelta}% lower` : 'No change yet'}</em>
      </div>
      <div class="evo-upgrade-tile">
        <small>Muscle mass</small>
        <div class="evo-upgrade-values"><span>${base.muscle_mass_pct ?? '—'}%</span>${icon('arrowRight', 14)}<strong>${a.muscle_mass_pct}%</strong></div>
        <em class="${mmDelta > 0 ? 'good' : ''}">${icon(mmDelta > 0 ? 'trendingUp' : 'minus', 13)} ${mmDelta > 0 ? `+${mmDelta}% lean mass` : 'No change yet'}</em>
      </div>
      <div class="evo-upgrade-tile">
        <small>Body build</small>
        <div class="evo-upgrade-values"><span>${escapeHtml(String(base.build || 'athletic'))}</span>${icon('arrowRight', 14)}<strong>${escapeHtml(String(a.build || 'athletic'))}</strong></div>
        <em>${icon('layers', 13)} Automatic from tier</em>
      </div>
      <div class="evo-upgrade-tile">
        <small>Composition</small>
        <div class="evo-upgrade-values"><span>${num(a.fat_mass_kg, 1)} kg fat</span><strong>${num(a.muscle_mass_kg, 1)} kg muscle</strong></div>
        <em>${icon('scale', 13)} ${num(a.weight_kg, 1)} kg · ${num(a.height_cm, 0)} cm</em>
      </div>
    </div>
    <p class="evo-note">${icon('info', 14)} <span>Model: ${escapeHtml(String(a.gender || 'neutral').replace(/_/g, ' '))} · ${num(a.age, 0)} years · updates every time your logs change.</span></p>
  </section>`;
}

function nextStepsCard(data) {
  return `<section class="card evo-next-card">
    <div class="card-head">
      <div>
        <span class="eyebrow">Next upgrade</span>
        <h3>${data.next_tier ? `Path to ${escapeHtml(data.next_tier.label)}` : 'Peak form maintenance'}</h3>
        <p class="card-sub">${data.next_tier ? escapeHtml(data.next_tier.summary) : escapeHtml(data.tier.summary)}</p>
      </div>
    </div>
    <div class="evo-task-list">
      ${(data.next_steps || []).map((s) => `<a class="evo-task" href="${escapeHtml(s.href)}">
        <span class="evo-task-icon">${icon(s.icon || 'target', 17)}</span>
        <span class="evo-task-copy"><strong>${escapeHtml(s.title)}</strong><small>${escapeHtml(s.detail)}</small></span>
        <span class="evo-task-cta">${escapeHtml(s.cta || 'Open')} ${icon('arrowRight', 13)}</span>
      </a>`).join('')}
    </div>
  </section>`;
}

function milestonesCard(data) {
  const earned = (data.milestones || []).filter((m) => m.earned).length;
  return `<section class="card evo-milestones-card">
    <div class="card-head">
      <div>
        <span class="eyebrow">Legacy milestones</span>
        <h3>Badges earned along the way</h3>
        <p class="card-sub">${earned} of ${data.milestones?.length || 0} unlocked.</p>
      </div>
      <span class="chip chip-sage">${icon('award', 13)} ${earned} unlocked</span>
    </div>
    <div class="evo-badge-grid">
      ${(data.milestones || []).map((m) => `<div class="evo-badge ${m.earned ? 'earned' : 'locked'}">
        <span class="evo-badge-icon">${icon(m.earned ? m.icon : 'lock', 18)}</span>
        <strong>${escapeHtml(m.label)}</strong>
        <small>${escapeHtml(m.description)}</small>
      </div>`).join('')}
    </div>
  </section>`;
}

function recentCard(data) {
  const items = data.recent_workouts || [];
  return `<section class="card evo-recent-card">
    <div class="card-head">
      <div>
        <span class="eyebrow">Quest history</span>
        <h3>Recent completed workouts</h3>
        <p class="card-sub">Every completed session feeds your evolution XP.</p>
      </div>
      <a class="btn btn-soft btn-sm" href="#/app/workouts">${icon('dumbbell', 14)} Open planner</a>
    </div>
    ${items.length ? `<div class="evo-recent-list">
      ${items.map((w) => `<div class="evo-recent-item">
        <span class="evo-recent-icon">${icon('dumbbell', 16)}</span>
        <div class="evo-recent-copy"><strong>${escapeHtml(w.name || 'Workout')}</strong><small>${escapeHtml(w.focus || 'Full Body')} · ${num(w.duration_min)} min</small></div>
        <span class="evo-recent-date">${escapeHtml(fmtDate(w.date, { day: 'numeric', month: 'short' }))}</span>
      </div>`).join('')}
    </div>` : `<div class="evo-empty">${icon('calendar', 22)}<strong>No completed workouts yet</strong><span>Complete a planned session to earn your first XP and start evolving your 3D model.</span><a class="btn btn-primary btn-sm" href="#/app/workouts">${icon('dumbbell', 14)} Plan a workout</a></div>`}
  </section>`;
}

export async function render(page, ctx) {
  let cleanup = () => {};
  let data = null;
  let avatar = null;
  let disposed = false;
  let spinning = true;

  page.innerHTML = `<div class="stack evo-page"><div class="card">${loadingHtml('Calculating your evolution from tracked records.')}</div></div>`;

  async function load(showLoader = true) {
    if (showLoader && !data) {
      page.innerHTML = `<div class="stack evo-page"><div class="card">${loadingHtml('Calculating your evolution from tracked records.')}</div></div>`;
    }
    try {
      data = await api('/anatomy/evolution');
      if (disposed) return;
      draw();
    } catch (err) {
      if (disposed) return;
      const wrap = document.createElement('div');
      wrap.className = 'stack evo-page';
      wrap.innerHTML = `<div class="card">${errorHtml(err?.message || 'Could not load your evolution right now.')}</div>`;
      page.replaceChildren(wrap);
      bindRetry(wrap, () => load(true));
    }
  }

  function draw() {
    if (!data) return;
    const tier = data.tier;
    const a = data.avatar;
    const stats = data.stats || {};
    const color = tierColor(tier.id);
    const heroTitle = data.next_tier
      ? `You are a ${tier.label} <em>${tier.motto}</em>`
      : `You reached <em>Diamond Legacy</em>`;

    page.innerHTML = `<div class="stack evo-page" style="--tier-color:${color}">
      <section class="evo-hero">
        <div class="evo-hero-glow" aria-hidden="true"></div>
        <div class="evo-hero-copy">
          <span class="eyebrow">3D Evolution · Live Game Simulation</span>
          <h2>${heroTitle}</h2>
          <p>${escapeHtml(tier.summary)} Your 3D model upgrades itself from your training, nutrition and movement records — no manual tuning.</p>
          <div class="evo-hero-chips">
            ${statChip('award', 'Tier', `${tier.label} · Stage ${tier.stage}`)}
            ${statChip('zap', 'Streak', `${stats.current_streak || 0} day${stats.current_streak === 1 ? '' : 's'}`)}
            ${statChip('dumbbell', '30-day workouts', `${stats.workouts_30d || 0}`)}
            ${statChip('target', 'Goal', data.goal_label)}
          </div>
          <div class="evo-progress-block">
            <div class="evo-progress-top">
              <strong>${num(tier.xp_into_tier)} / ${num(tier.xp_span)} XP</strong>
              <span>${data.next_tier ? `${num(data.next_tier.xp_needed)} XP to ${escapeHtml(data.next_tier.label)}` : 'Peak tier reached'}</span>
            </div>
            <div class="evo-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${tier.progress_pct}" aria-label="Tier progress"><i style="width:${tier.progress_pct}%"></i></div>
            <div class="evo-progress-ends"><span>${escapeHtml(tier.label)}</span><span>${data.next_tier ? escapeHtml(data.next_tier.label) : 'Legacy'}</span></div>
          </div>
          <div class="evo-hero-actions">
            <a class="btn btn-primary" href="#/app/workouts">${icon('dumbbell', 16)} Complete a workout</a>
            <a class="btn btn-ghost" href="#/app/nutrition">${icon('apple', 16)} Log a meal</a>
            <button class="btn btn-ghost" type="button" id="evo-refresh">${icon('refresh', 15)} Refresh</button>
          </div>
        </div>

        <div class="evo-stage-panel">
          <div class="evo-stage-head">
            <span class="evo-tier-badge" style="--tier-color:${color}">${icon('sparkles', 14)} ${escapeHtml(tier.label)} · Stage ${tier.stage}</span>
            <span class="evo-live-chip"><i></i> Auto-evolving</span>
          </div>
          <div class="evo-stage" id="evo-3d-host"></div>
          <div class="evo-stage-stats">
            <div><small>Body fat</small><strong>${a.body_fat_pct}%</strong></div>
            <div><small>Muscle</small><strong>${a.muscle_mass_pct}%</strong></div>
            <div><small>Weight</small><strong>${num(a.weight_kg, 1)} kg</strong></div>
          </div>
          <div class="evo-stage-controls" role="group" aria-label="3D model controls">
            <button type="button" class="evo-ctl" data-evo-view="front">${icon('rotate', 14)} Front</button>
            <button type="button" class="evo-ctl active" data-evo-view="spin" aria-pressed="true">${icon('refresh', 14)} 360° Spin</button>
            <button type="button" class="evo-ctl" data-evo-view="back">${icon('rotate', 14)} Back</button>
            <button type="button" class="evo-ctl" data-evo-view="burst">${icon('sparkles', 14)} Level Pulse</button>
          </div>
        </div>
      </section>

      <section class="card evo-ladder-card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Evolution ladder</span>
            <h3>Bronze to Diamond legacy</h3>
            <p class="card-sub">Tiers are earned from your rolling ${num(data.window_days)}-day records. Higher tiers unlock stronger, leaner 3D physique upgrades.</p>
          </div>
          <span class="chip evo-tier-chip" style="--tier-color:${color}">${icon('trophy', 13)} ${num(data.xp)} XP total</span>
        </div>
        ${tierLadder(data)}
      </section>

      <div class="evo-grid">
        <section class="card evo-xp-card">
          <div class="card-head">
            <div>
              <span class="eyebrow">Quest log</span>
              <h3>How your XP is earned</h3>
              <p class="card-sub">Rolling ${num(data.window_days)}-day performance across training, nutrition, movement and consistency.</p>
            </div>
            <span class="chip chip-apricot">${icon('zap', 13)} ${num(data.xp)} XP</span>
          </div>
          <div class="evo-xp-list">${(data.xp_breakdown || []).map(xpRow).join('')}</div>
        </section>

        <div class="stack">
          ${nextStepsCard(data)}
          ${physiqueCard(data)}
        </div>
      </div>

      <div class="evo-grid">
        ${milestonesCard(data)}
        ${recentCard(data)}
      </div>

      <p class="evo-disclaimer">${icon('info', 14)} ${escapeHtml(data.disclaimer || 'Evolution is a gamified estimate based on your logs, not medical advice.')}</p>
    </div>`;

    bindControls();
    mountStage();
  }

  function bindControls() {
    page.querySelector('#evo-refresh')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      await load(false);
      if (!disposed) toast('Evolution refreshed from your latest records.', 'success');
    });

    page.querySelectorAll('[data-evo-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.evoView;
        if (view === 'front') { avatar?.flyTo?.('front'); spinning = false; syncSpin(); }
        else if (view === 'back') { avatar?.flyTo?.('back'); spinning = false; syncSpin(); }
        else if (view === 'spin') { spinning = !spinning; avatar?.setAuto?.(spinning); syncSpin(); }
        else if (view === 'burst') { avatar?.celebrate?.(); }
      });
    });
  }

  function syncSpin() {
    const btn = page.querySelector('[data-evo-view="spin"]');
    if (!btn) return;
    btn.classList.toggle('active', spinning);
    btn.setAttribute('aria-pressed', spinning ? 'true' : 'false');
  }

  async function mountStage() {
    const host = page.querySelector('#evo-3d-host');
    if (!host || !data) return;
    avatar?.dispose?.();
    avatar = null;
    const a = data.avatar;
    const pending = mountMiniAvatar3D(host, {
      gender: a.gender,
      heightCm: a.height_cm,
      weightKg: a.weight_kg,
      bodyFatPct: a.body_fat_pct,
      muscleMassPct: a.muscle_mass_pct,
      age: a.age,
      build: a.build,
      goal: a.goal,
      tier: data.tier.id,
      layer: 'surface',
      autoRotate: true,
      badge: false,
    });
    const handle = await pending;
    if (disposed || !host.isConnected) { handle?.dispose?.(); return; }
    avatar = handle;
    spinning = true;
    syncSpin();

    // Celebrate if the user's tier increased since their last visit.
    try {
      const key = `mf_evo_tier_${state.user?.id || 'me'}`;
      const prevRaw = localStorage.getItem(key);
      const prev = prevRaw == null ? null : Number(prevRaw);
      const idx = Number(data.tier.index ?? 0);
      if (prev != null && Number.isFinite(prev) && prev >= 0 && idx > prev) {
        avatar?.celebrate?.();
        toast(`Tier up! Your 3D model evolved to ${data.tier.label}.`, 'success', 'Evolution');
      }
      localStorage.setItem(key, String(idx));
    } catch { /* storage unavailable */ }
  }

  cleanup = () => { disposed = true; avatar?.dispose?.(); avatar = null; };
  await load(true);

  return () => cleanup();
}
