// 360° turning Spotify-style Athlete Profile Card overlay.
// Triggered by clicking the top purple hero bar on the Home dashboard.
import { state, escapeHtml, num, formatWeight, initialsOf, toast, navigate } from './app.js';
import { icon } from './icons.js';

function spotifyCodeBars(seedText) {
  const s = String(seedText || 'meta-fit');
  const bars = [];
  const count = 24;
  for (let i = 0; i < count; i++) {
    const ch = s.charCodeAt(i % s.length) || 65;
    const h = i === 0 || i === count - 1 ? 8 : 8 + ((ch * (i + 7) * 13) % 24);
    const x = i * 7;
    const y = (34 - h) / 2;
    bars.push(`<rect x="${x}" y="${y.toFixed(1)}" width="4" height="${h}" rx="2" fill="currentColor" opacity="${i % 5 === 0 ? '0.96' : '0.78'}"/>`);
  }
  return `<svg class="ac-code-bars" viewBox="0 0 ${count * 7} 34" aria-hidden="true">${bars.join('')}</svg>`;
}

export function openAthleteCard({ data = {}, profile = null } = {}) {
  document.querySelector('.ac-overlay')?.remove();

  const p = profile || state.profile || {};
  const u = data.user || state.user || {};
  const comp = data.composition || p.composition || {};
  const nut = data.today?.nutrition || {};
  const act = data.today?.activity || {};
  const wgt = data.today?.weight || {};
  const targets = data.targets || p.targets || {};
  const progress = data.fitness_progress || {};
  const meas = comp.estimated_measurements_cm || {};

  const fullName = String(p.full_name || u.name || 'Athlete').trim();
  const email = String(p.email || u.email || '').trim();
  const avatarUrl = u.avatar_url || p.body_photo_url || null;
  const goalLabel = data.profile?.goal_label || targets.goal_label || 'Fitness Tracking';
  const occupation = String(p.occupation || '').trim();
  const score = Math.round(Number(progress.overall) || 0);
  const scoreLabel = progress.label || 'Building baseline';
  const memberYear = u.member_since ? String(u.member_since).slice(0, 4) : String(new Date().getFullYear());
  const weightVal = wgt.current_kg ?? comp.weight_kg ?? p.current_weight_kg;
  const bfVal = comp.body_fat_pct ?? p.body_fat_pct;
  const mmVal = comp.muscle_mass_pct ?? p.muscle_mass_pct;
  const buildLabel = comp.build ? comp.build.charAt(0).toUpperCase() + comp.build.slice(1) : 'Athletic';

  const overlay = document.createElement('div');
  overlay.className = 'ac-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `${fullName} 360 degree athlete card`);

  overlay.innerHTML = `<div class="ac-backdrop" data-ac-close></div>
    <div class="ac-dialog">
      <div class="ac-topbar">
        <span class="ac-topbar-tag">${icon('rotate', 13)} Drag anywhere to spin 360°</span>
        <button type="button" class="ac-close-btn" data-ac-close aria-label="Close card">${icon('x', 18)}</button>
      </div>

      <div class="ac-stage" data-ac-stage>
        <div class="ac-card" data-ac-card>
          <!-- FRONT FACE (Spotify-inspired collectible pass) -->
          <div class="ac-face ac-front">
            <div class="ac-foil" data-ac-foil></div>
            <div class="ac-face-inner">
              <div class="ac-brand-row">
                <div class="ac-brand-left">
                  <img src="/assets/icons/icon-192.png" width="28" height="28" alt="" class="app-logo">
                  <span><strong>Meta-fit</strong><small>360° Athlete Card</small></span>
                </div>
                <span class="ac-year-pill">${escapeHtml(memberYear)}</span>
              </div>

              <div class="ac-hero">
                <div class="ac-avatar-wrap">
                  ${avatarUrl
                    ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(fullName)}">`
                    : `<span class="ac-initials">${escapeHtml(initialsOf(fullName))}</span>`}
                  <span class="ac-live-ring"></span>
                </div>
                <h2 class="ac-name">${escapeHtml(fullName)}</h2>
                <p class="ac-role">${escapeHtml(occupation ? `${occupation} · ${goalLabel}` : goalLabel)}</p>
                <div class="ac-score-pill">
                  <span>Progress Index</span>
                  <strong>${score}</strong>
                  <em>${escapeHtml(scoreLabel)}</em>
                </div>
              </div>

              <div class="ac-quick-grid">
                <div><small>Weight</small><strong>${weightVal != null ? formatWeight(weightVal) : '—'}</strong></div>
                <div><small>Body Fat</small><strong>${bfVal != null ? `${num(bfVal, 1)}%` : '—'}</strong></div>
                <div><small>Muscle</small><strong>${mmVal != null ? `${num(mmVal, 1)}%` : '—'}</strong></div>
                <div><small>Steps</small><strong>${num(act.steps || 0)}</strong></div>
              </div>

              <div class="ac-code-strip">
                <div class="ac-code-meta">
                  <span class="ac-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
                  <span>${escapeHtml(buildLabel)} build · ${escapeHtml(targets.calorie_target ? `${num(targets.calorie_target)} kcal` : 'Active plan')}</span>
                </div>
                ${spotifyCodeBars(`${fullName}:${score}:${bfVal ?? 0}:${mmVal ?? 0}`)}
              </div>
            </div>
          </div>

          <!-- BACK FACE (Detailed 360° composition & usable controls) -->
          <div class="ac-face ac-back">
            <div class="ac-foil" data-ac-foil></div>
            <div class="ac-face-inner">
              <div class="ac-brand-row">
                <div class="ac-brand-left">
                  <img src="/assets/icons/icon-192.png" width="24" height="24" alt="" class="app-logo">
                  <span><strong>Body Blueprint</strong><small>${escapeHtml(email || fullName)}</small></span>
                </div>
                <span class="ac-year-pill">${escapeHtml(buildLabel)}</span>
              </div>

              <div class="ac-back-grid">
                <div><small>BMI</small><strong>${comp.bmi != null ? num(comp.bmi, 1) : '—'}</strong><span>${escapeHtml(comp.bmi_category || '')}</span></div>
                <div><small>FFMI</small><strong>${comp.ffmi != null ? num(comp.ffmi, 1) : '—'}</strong><span>lean index</span></div>
                <div><small>Lean Mass</small><strong>${comp.lean_mass_kg != null ? `${num(comp.lean_mass_kg, 1)} kg` : '—'}</strong><span>fat-free</span></div>
                <div><small>Fat Mass</small><strong>${comp.fat_mass_kg != null ? `${num(comp.fat_mass_kg, 1)} kg` : '—'}</strong><span>${escapeHtml(comp.body_fat_category || '')}</span></div>
                <div><small>Body Water</small><strong>${comp.body_water_pct != null ? `${num(comp.body_water_pct, 1)}%` : '—'}</strong><span>est. share</span></div>
                <div><small>BMR</small><strong>${comp.bmr_estimate != null ? `${num(comp.bmr_estimate)}` : '—'}</strong><span>kcal / day</span></div>
              </div>

              <div class="ac-targets-bar">
                <div><small>Target kcal</small><strong>${num(targets.calorie_target || 0)}</strong></div>
                <div><small>Protein</small><strong>${num(targets.protein_target_g || 0)} g</strong></div>
                <div><small>Water</small><strong>${num(targets.water_goal_ml || 0)} ml</strong></div>
                <div><small>Workouts</small><strong>${num(targets.weekly_workout_target || 0)}/wk</strong></div>
              </div>

              ${meas.chest || meas.waist ? `<div class="ac-meas-strip">
                <span>Chest <b>${num(meas.chest, 0)}</b></span>
                <span>Waist <b>${num(meas.waist, 0)}</b></span>
                <span>Hips <b>${num(meas.hips, 0)}</b></span>
                <span>Shoulders <b>${num(meas.shoulders, 0)}</b></span>
                <span>Bicep <b>${num(meas.bicep, 0)}</b></span>
                <span>Thigh <b>${num(meas.thigh, 0)}</b></span>
              </div>` : ''}

              <div class="ac-back-meta">
                <span>Today: <strong>${num(nut.calories || 0)} kcal</strong> · <strong>${num(act.steps || 0)} steps</strong> · <strong>${num(nut.water_ml || 0)} ml</strong></span>
              </div>

              <div class="ac-back-actions">
                <button type="button" class="btn btn-soft btn-xs" data-ac-go="#/onboarding?edit=1">${icon('edit', 13)} Edit Profile</button>
                <button type="button" class="btn btn-soft btn-xs" data-ac-go="#/app/anatomy">${icon('body', 13)} 3D Evolution</button>
                <button type="button" class="btn btn-primary btn-xs" data-ac-copy>${icon('check', 13)} Copy Stats</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="ac-controls">
        <button type="button" class="ac-ctrl-btn" data-ac-ctrl="front">Front</button>
        <button type="button" class="ac-ctrl-btn" data-ac-ctrl="flip">${icon('refresh', 13)} Flip 180°</button>
        <button type="button" class="ac-ctrl-btn" data-ac-ctrl="spin">${icon('rotate', 13)} 360° Spin</button>
        <button type="button" class="ac-ctrl-btn" data-ac-ctrl="reset">Reset</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  const stage = overlay.querySelector('[data-ac-stage]');
  const card = overlay.querySelector('[data-ac-card]');
  const foils = overlay.querySelectorAll('[data-ac-foil]');

  let rotY = 0;
  let rotX = 4;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startRotY = 0;
  let startRotX = 0;
  let autoSpin = false;
  let raf = 0;
  let lastT = 0;

  const paint = (smooth = false) => {
    card.style.transition = smooth ? 'transform .68s cubic-bezier(.22, 1, .36, 1)' : 'none';
    card.style.transform = `perspective(1400px) rotateY(${rotY.toFixed(2)}deg) rotateX(${rotX.toFixed(2)}deg)`;
    const gx = 50 + Math.sin((rotY * Math.PI) / 180) * 42;
    const gy = 50 - (rotX / 28) * 38;
    foils.forEach((f) => {
      f.style.background = `radial-gradient(circle at ${gx.toFixed(1)}% ${gy.toFixed(1)}%, rgba(255,255,255,.32), rgba(206,174,159,.18) 28%, transparent 62%)`;
    });
  };

  const loop = (t) => {
    if (!overlay.isConnected) return;
    if (autoSpin && !dragging) {
      const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;
      rotY += dt * 42;
      paint(false);
    }
    lastT = t;
    raf = requestAnimationFrame(loop);
  };

  const onDown = (e) => {
    if (e.target.closest('button, a')) return;
    dragging = true;
    autoSpin = false;
    overlay.querySelector('[data-ac-ctrl="spin"]')?.classList.remove('active');
    startX = e.clientX;
    startY = e.clientY;
    startRotY = rotY;
    startRotX = rotX;
    stage.setPointerCapture?.(e.pointerId);
    stage.classList.add('is-dragging');
  };
  const onMove = (e) => {
    if (!dragging) return;
    rotY = startRotY + (e.clientX - startX) * 0.62;
    rotX = Math.max(-22, Math.min(22, startRotX - (e.clientY - startY) * 0.28));
    paint(false);
  };
  const onUp = () => {
    dragging = false;
    stage.classList.remove('is-dragging');
  };

  stage.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);

  const close = () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('keydown', onKey);
    overlay.classList.add('is-leaving');
    setTimeout(() => overlay.remove(), 220);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  window.addEventListener('keydown', onKey);

  overlay.querySelectorAll('[data-ac-close]').forEach((el) => el.addEventListener('click', close));
  overlay.querySelectorAll('[data-ac-go]').forEach((btn) => btn.addEventListener('click', () => {
    const dest = btn.dataset.acGo;
    close();
    navigate(dest);
  }));
  overlay.querySelector('[data-ac-copy]')?.addEventListener('click', async () => {
    const summary = [
      `Meta-fit 360° Athlete Card — ${fullName}`,
      `Goal: ${goalLabel} | Progress Index: ${score}/100 (${scoreLabel})`,
      `Weight: ${weightVal != null ? formatWeight(weightVal) : '—'} | Body Fat: ${bfVal != null ? `${bfVal}%` : '—'} | Muscle: ${mmVal != null ? `${mmVal}%` : '—'} | Build: ${buildLabel}`,
      `Daily Targets: ${num(targets.calorie_target || 0)} kcal · ${num(targets.protein_target_g || 0)} g protein · ${num(targets.step_goal || 0)} steps`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      toast('Athlete card stats copied!', 'success');
    } catch {
      toast('Copy unavailable in this browser.', 'info');
    }
  });

  overlay.querySelectorAll('[data-ac-ctrl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.acCtrl;
      if (action === 'front') {
        autoSpin = false;
        overlay.querySelector('[data-ac-ctrl="spin"]')?.classList.remove('active');
        rotY = Math.round(rotY / 360) * 360;
        rotX = 4;
        paint(true);
      } else if (action === 'flip') {
        autoSpin = false;
        overlay.querySelector('[data-ac-ctrl="spin"]')?.classList.remove('active');
        rotY += 180;
        paint(true);
      } else if (action === 'spin') {
        autoSpin = !autoSpin;
        btn.classList.toggle('active', autoSpin);
      } else if (action === 'reset') {
        autoSpin = false;
        overlay.querySelector('[data-ac-ctrl="spin"]')?.classList.remove('active');
        rotY = 0; rotX = 4;
        paint(true);
      }
    });
  });

  requestAnimationFrame(() => {
    overlay.classList.add('is-open');
    paint(true);
    raf = requestAnimationFrame(loop);
  });
}
