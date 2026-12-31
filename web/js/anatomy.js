// 3D Evolution: game-style automatic physique progression driven by tracked records.
// No manual body controls and no muscle library — every value is calculated on the server
// from completed workouts, nutrition logs, hydration, steps and weigh-ins.
import { api, state, escapeHtml, num, fmtDate, toast } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry } from './ui.js';
import { mountMiniAvatar3D, tierColor, bodyGlyph, glyphKindFor } from './anatomy3d.js';

function statChip(iconName, label, value) {
  return `<span class="evo-chip">${icon(iconName, 14)}<span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></span>`;
}

function xpRow(item) {
  const pct = Math.max(0, Math.min(100, item.max ? (item.xp / item.max) * 100 : 0));
  const done = pct >= 99.5;
  return `<div class="evo-xp-row ${done ? 'complete' : ''} ${item.key === 'head_start' ? 'head-start' : ''}">
    <span class="evo-xp-icon">${icon(item.icon || 'sparkles', 17)}</span>
    <div class="evo-xp-main">
      <div class="evo-xp-top"><strong>${escapeHtml(item.label)}</strong><span>${num(item.xp)} / ${num(item.max)} XP</span></div>
      <div class="evo-xp-track"><i style="width:${pct.toFixed(1)}%"></i></div>
      <small>${escapeHtml(item.detail)}</small>
    </div>
    <span class="evo-xp-check">${icon(done ? 'checkCircle' : 'plus', 16)}</span>
  </div>`;
}

function tierGlyph(t) {
  const av = t.avatar || {};
  const kind = glyphKindFor({ bodyFatPct: av.body_fat_pct, muscleMassPct: av.muscle_mass_pct, build: av.build });
  return bodyGlyph(kind, { color: tierColor(t.id) });
}

function tierLadder(data) {
  return `<div class="evo-tier-track" role="list" aria-label="Evolution tiers">
    ${data.tiers.map((t) => `<button type="button" class="evo-tier-step ${t.current ? 'current' : ''} ${t.reached ? 'reached' : ''}" role="listitem" data-tier-preview="${t.id}" style="--step-color:${tierColor(t.id)}" aria-label="Preview ${t.label} form">
      <span class="evo-tier-art">
        <span class="evo-tier-node">${icon(t.reached ? (t.current ? 'sparkles' : 'check') : 'lock', 12)}</span>
        <span class="evo-tier-glyph">${tierGlyph(t)}</span>
      </span>
      <span class="evo-tier-copy">
        <strong>${escapeHtml(t.label)}</strong>
        <small>${num(t.min_xp)} XP</small>
        <em>${escapeHtml(t.motto)}</em>
        ${t.avatar ? `<span class="evo-tier-metrics">${t.avatar.body_fat_pct}% fat · ${t.avatar.muscle_mass_pct}% muscle</span>` : ''}
      </span>
      <span class="evo-tier-eye">${icon('eye', 13)} <span>Preview</span></span>
    </button>`).join('')}
  </div>`;
}

function transformationCard(data) {
  const t = data.transformation || {};
  const start = t.start_avatar || {};
  const goal = t.goal_avatar || {};
  const bs = data.body_start || {};
  const bp = data.body_path || {};
  const startKind = glyphKindFor({ bodyFatPct: start.body_fat_pct, muscleMassPct: start.muscle_mass_pct, build: start.build });
  const dW = Number(t.delta_weight_kg) || 0;
  const progress = Math.max(0, Math.min(100, Number(t.progress_pct) || 0));
  return `<section class="evo-transform card">
    <div class="evo-transform-head">
      <div>
        <span class="eyebrow">Transformation path</span>
        <h3>${escapeHtml(bp.label || 'Your path')} <span class="evo-transform-arrow">${icon('arrowRight', 18)}</span> ${escapeHtml(t.goal_label || 'Diamond goal')}</h3>
        <p class="card-sub">${escapeHtml(t.summary || 'Your starting structure evolves toward this Diamond-tier reference as you train and log consistently.')}</p>
      </div>
      <div class="evo-transform-chips">
        <span class="chip evo-path-chip" style="--start-color:${tierColor(data.start_tier?.id || 'bronze')}">${icon(bs.icon || 'body', 13)} Start: ${escapeHtml(bs.label || 'Average')}</span>
        <span class="chip evo-path-chip diamond">${icon('sparkles', 13)} Goal: Diamond</span>
      </div>
    </div>
    <div class="evo-transform-grid">
      <div class="evo-form-panel start">
        <div class="evo-form-tag"><span class="evo-form-dot"></span> Starting form</div>
        <div class="evo-form-glyph">${bodyGlyph(startKind)}</div>
        <div class="evo-form-stats">
          <div><small>Body fat</small><strong>${start.body_fat_pct ?? '—'}%</strong></div>
          <div><small>Muscle</small><strong>${start.muscle_mass_pct ?? '—'}%</strong></div>
          <div><small>Weight</small><strong>${num(start.weight_kg, 1)} kg</strong></div>
        </div>
        <p class="evo-form-note">${escapeHtml(bs.summary || '')}</p>
      </div>

      <div class="evo-transform-rail">
        <div class="evo-rail-line" aria-hidden="true"><span></span>${icon('arrowRight', 16)}</div>
        <div class="evo-rail-copy">
          <small>Evolving toward</small>
          <strong>${escapeHtml(bp.label || 'Diamond form')}</strong>
          <span>${escapeHtml(bp.tagline || '')}</span>
        </div>
        <div class="evo-rail-progress">
          <div class="evo-rail-top"><span>Path progress</span><strong>${progress}%</strong></div>
          <div class="evo-rail-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}" aria-label="Progress toward Diamond goal"><i style="width:${Math.max(3, progress)}%"></i></div>
        </div>
        <div class="evo-rail-chips">
          <span class="evo-delta muscle">${icon('trendingUp', 13)} +${t.delta_muscle_pct ?? 0}% muscle</span>
          <span class="evo-delta fat">${icon('trendingDown', 13)} ${t.delta_bf_pct ?? 0}% body fat</span>
          <span class="evo-delta weight">${icon('scale', 13)} ${dW > 0 ? '+' : ''}${num(dW, 1)} kg at goal</span>
        </div>
        <div class="evo-rail-outcomes">
          ${(bp.outcomes || []).map((o) => `<span>${icon('check', 12)} ${escapeHtml(o)}</span>`).join('')}
        </div>
      </div>

      <div class="evo-form-panel goal">
        <div class="evo-form-tag">${icon('sparkles', 13)} Goal reference · Diamond</div>
        <div class="evo-stage evo-goal-stage" id="evo-goal-3d-host"></div>
        <div class="evo-form-stats">
          <div><small>Body fat</small><strong>${goal.body_fat_pct ?? '—'}%</strong></div>
          <div><small>Muscle</small><strong>${goal.muscle_mass_pct ?? '—'}%</strong></div>
          <div><small>Weight</small><strong>${num(goal.weight_kg, 1)} kg</strong></div>
        </div>
        <p class="evo-form-note"><span class="evo-goal-tag">${icon('sparkles', 12)} ${escapeHtml(t.goal_label || 'Peak form')}</span> Your model reaches this form at Diamond tier.</p>
      </div>
    </div>
  </section>`;
}

function physiqueCard(data) {
  const a = data.avatar;
  const base = a.base || {};
  const up = a.upgrades || {};
  const goal = a.goal_avatar || {};
  const bfDelta = up.fat_loss_pct ?? 0;
  const mmDelta = up.muscle_gain_pct ?? 0;
  return `<section class="card evo-physique-card">
    <div class="card-head">
      <div>
        <span class="eyebrow">Physique upgrades</span>
        <h3>How your 3D model evolved</h3>
        <p class="card-sub">Starting structure upgraded automatically by your ${escapeHtml(data.tier.label)} tier — with the Diamond goal as the target reference.</p>
      </div>
      <span class="chip evo-tier-chip" style="--tier-color:${tierColor(data.tier.id)}">${icon('body', 13)} ${escapeHtml(data.tier.label)} tier</span>
    </div>
    <div class="evo-upgrade-grid">
      <div class="evo-upgrade-tile">
        <small>Body fat</small>
        <div class="evo-upgrade-values"><span>${base.body_fat_pct ?? '—'}%</span>${icon('arrowRight', 14)}<strong>${a.body_fat_pct}%</strong></div>
        <em class="${bfDelta > 0 ? 'good' : ''}">${icon(bfDelta > 0 ? 'trendingDown' : 'minus', 13)} ${bfDelta > 0 ? `${bfDelta}% lower` : 'No change yet'}</em>
        <span class="evo-goal-ref">${icon('sparkles', 11)} Diamond goal ${goal.body_fat_pct ?? '—'}%</span>
      </div>
      <div class="evo-upgrade-tile">
        <small>Muscle mass</small>
        <div class="evo-upgrade-values"><span>${base.muscle_mass_pct ?? '—'}%</span>${icon('arrowRight', 14)}<strong>${a.muscle_mass_pct}%</strong></div>
        <em class="${mmDelta > 0 ? 'good' : ''}">${icon(mmDelta > 0 ? 'trendingUp' : 'minus', 13)} ${mmDelta > 0 ? `+${mmDelta}% lean mass` : 'No change yet'}</em>
        <span class="evo-goal-ref">${icon('sparkles', 11)} Diamond goal ${goal.muscle_mass_pct ?? '—'}%</span>
      </div>
      <div class="evo-upgrade-tile">
        <small>Body build</small>
        <div class="evo-upgrade-values"><span>${escapeHtml(String(base.build || 'athletic'))}</span>${icon('arrowRight', 14)}<strong>${escapeHtml(String(a.build || 'athletic'))}</strong></div>
        <em>${icon('layers', 13)} Automatic from tier</em>
        <span class="evo-goal-ref">${icon('sparkles', 11)} Diamond goal ${escapeHtml(String(goal.build || 'athletic'))}</span>
      </div>
      <div class="evo-upgrade-tile">
        <small>Composition</small>
        <div class="evo-upgrade-values"><span>${num(a.fat_mass_kg, 1)} kg fat</span><strong>${num(a.muscle_mass_kg, 1)} kg muscle</strong></div>
        <em>${icon('scale', 13)} ${num(a.weight_kg, 1)} kg · ${num(a.height_cm, 0)} cm</em>
        <span class="evo-goal-ref">${icon('sparkles', 11)} Diamond goal ${num(goal.weight_kg, 1)} kg</span>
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
  let goalAvatar = null;
  let disposed = false;
  let spinning = true;
  let previewingTier = null;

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

  function disposeAvatars() {
    avatar?.dispose?.();
    goalAvatar?.dispose?.();
    avatar = null;
    goalAvatar = null;
  }

  function draw() {
    if (!data) return;
    disposeAvatars();
    const tier = data.tier;
    const a = data.avatar;
    const stats = data.stats || {};
    const color = tierColor(tier.id);
    const heroTitle = data.next_tier
      ? `You are a ${tier.label} <em>${tier.motto}</em>`
      : `You reached <em>Diamond Legacy</em>`;
    previewingTier = tier.id;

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
            ${statChip('body', 'Start form', `${data.body_start?.label || '—'}`)}
            ${statChip('target', 'Goal path', `${data.body_path?.label || '—'}`)}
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
            <span class="evo-tier-badge" id="evo-stage-badge" style="--tier-color:${color}">${icon('sparkles', 14)} ${escapeHtml(tier.label)} · Stage ${tier.stage}</span>
            <span class="evo-live-chip" id="evo-live-chip"><i></i> Auto-evolving</span>
          </div>
          <div class="evo-stage" id="evo-3d-host"></div>
          <div class="evo-preview-banner" id="evo-preview-banner" hidden>
            <span id="evo-preview-text"></span>
            <button type="button" class="evo-live-btn" id="evo-live-btn">${icon('refresh', 12)} Back to live form</button>
          </div>
          <div class="evo-stage-stats">
            <div><small>Body fat</small><strong id="evo-stat-bf">${a.body_fat_pct}%</strong></div>
            <div><small>Muscle</small><strong id="evo-stat-mm">${a.muscle_mass_pct}%</strong></div>
            <div><small>Weight</small><strong id="evo-stat-wt">${num(a.weight_kg, 1)} kg</strong></div>
          </div>
          <div class="evo-stage-controls" role="group" aria-label="3D model controls">
            <button type="button" class="evo-ctl" data-evo-view="front">${icon('rotate', 14)} Front</button>
            <button type="button" class="evo-ctl active" data-evo-view="spin" aria-pressed="true">${icon('refresh', 14)} 360° Spin</button>
            <button type="button" class="evo-ctl" data-evo-view="back">${icon('rotate', 14)} Back</button>
            <button type="button" class="evo-ctl" data-evo-view="burst">${icon('sparkles', 14)} Level Pulse</button>
          </div>
        </div>
      </section>

      ${transformationCard(data)}

      <section class="card evo-ladder-card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Evolution ladder</span>
            <h3>Bronze to Diamond legacy</h3>
            <p class="card-sub">Tiers are earned from your rolling ${num(data.window_days)}-day records. Tap any stage to preview its 3D form on the live stage above.</p>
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
    mountGoalStage();
  }

  function updateStageDisplay(tierId) {
    if (!data) return;
    const t = (data.tiers || []).find((x) => x.id === tierId) || data.tiers.find((x) => x.id === data.tier.id);
    const live = tierId === data.tier.id;
    const av = live ? data.avatar : (t?.avatar || {});
    const color = tierColor(tierId);
    const badge = page.querySelector('#evo-stage-badge');
    if (badge) {
      badge.style.setProperty('--tier-color', color);
      badge.innerHTML = `${icon(live ? 'sparkles' : 'eye', 14)} ${escapeHtml(t?.label || '')} · ${live ? `Stage ${data.tier.stage}` : 'Preview'}`;
    }
    const bf = page.querySelector('#evo-stat-bf');
    const mm = page.querySelector('#evo-stat-mm');
    const wt = page.querySelector('#evo-stat-wt');
    if (bf) bf.textContent = `${av.body_fat_pct}%`;
    if (mm) mm.textContent = `${av.muscle_mass_pct}%`;
    if (wt) wt.textContent = `${num(av.weight_kg, 1)} kg`;
    const banner = page.querySelector('#evo-preview-banner');
    const bannerText = page.querySelector('#evo-preview-text');
    if (banner && bannerText) {
      banner.hidden = live;
      if (!live) {
        const need = Math.max(0, (t?.min_xp || 0) - (data.xp || 0));
        bannerText.innerHTML = need > 0
          ? `${icon('eye', 13)} Previewing ${escapeHtml(t?.label || '')} form · <strong>${num(need)} XP</strong> to unlock`
          : `${icon('eye', 13)} Previewing ${escapeHtml(t?.label || '')} form`;
      }
    }
    const chip = page.querySelector('#evo-live-chip');
    if (chip) chip.innerHTML = live ? '<i></i> Auto-evolving' : '<i></i> Preview mode';
    page.querySelectorAll('[data-tier-preview]').forEach((btn) => {
      const on = btn.dataset.tierPreview === tierId;
      btn.classList.toggle('previewing', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function previewTier(tierId) {
    if (!data) return;
    const t = (data.tiers || []).find((x) => x.id === tierId);
    if (!t) return;
    previewingTier = tierId;
    updateStageDisplay(tierId);
    if (!avatar) return;
    if (tierId === data.tier.id) {
      avatar.update({
        bodyFatPct: data.avatar.body_fat_pct, muscleMassPct: data.avatar.muscle_mass_pct,
        weightKg: data.avatar.weight_kg, build: data.avatar.build, tier: data.tier.id, layer: 'surface',
      });
      avatar.setTier?.(data.tier.id);
    } else {
      const av = t.avatar || {};
      avatar.update({
        bodyFatPct: av.body_fat_pct, muscleMassPct: av.muscle_mass_pct,
        weightKg: av.weight_kg, build: av.build, tier: t.id, layer: 'surface',
      });
      avatar.setTier?.(t.id);
    }
  }

  function bindControls() {
    page.querySelector('#evo-refresh')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      await load(false);
      if (!disposed) toast('Evolution refreshed from your latest records.', 'success');
    });

    page.querySelectorAll('[data-tier-preview]').forEach((btn) => {
      btn.addEventListener('click', () => previewTier(btn.dataset.tierPreview));
    });
    page.querySelector('#evo-live-btn')?.addEventListener('click', () => {
      if (data) previewTier(data.tier.id);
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

    if (previewingTier && previewingTier !== data.tier.id) previewTier(previewingTier);
  }

  async function mountGoalStage() {
    const host = page.querySelector('#evo-goal-3d-host');
    if (!host || !data) return;
    goalAvatar?.dispose?.();
    goalAvatar = null;
    const a = data.avatar;
    const g = a.goal_avatar || {};
    const pending = mountMiniAvatar3D(host, {
      gender: a.gender,
      heightCm: a.height_cm,
      weightKg: g.weight_kg,
      bodyFatPct: g.body_fat_pct,
      muscleMassPct: g.muscle_mass_pct,
      age: a.age,
      build: g.build || 'athletic',
      goal: a.goal,
      tier: 'diamond',
      layer: 'surface',
      autoRotate: true,
      badge: false,
    });
    const handle = await pending;
    if (disposed || !host.isConnected) { handle?.dispose?.(); return; }
    goalAvatar = handle;
  }

  cleanup = () => { disposed = true; disposeAvatars(); };
  await load(true);

  return () => cleanup();
}
