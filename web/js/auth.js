// Login + 3-step onboarding flows.
import {
  state, api, loadConfig, applySession, navigate, toast, openModal, setBusy, setFieldError, clearFormErrors, escapeHtml,
  avatarHtml, initialsOf, todayISO, clamp, fromDisplayWeight, toDisplayWeight, weightUnit, refreshProfile, getToken, setToken, rerender,
} from './app.js';
import { icon, logoSvg } from './icons.js';

// ---------------------------------------------------------------------------
// Legal content
// ---------------------------------------------------------------------------
const LEGAL = {
  privacy: {
    title: 'Privacy Policy',
    html: `<div class="legal-copy">
      <p><strong>Last updated:</strong> December 2026</p>
      <p>Meta-fit is a fitness coaching workspace. This policy explains what the app stores and how it is used in this deployment.</p>
      <h4>What we store</h4><ul><li>Account details (name, email, avatar) from Google sign-in or your onboarding form.</li><li>Profile details you enter: age, height, weight, goal, targets and preferences.</li><li>Records you create: meals, water, weigh-ins, workouts and activity sessions/routes.</li><li>A session cookie or local token to keep you signed in.</li></ul>
      <h4>How it is used</h4><ul><li>To calculate your dashboard, targets, charts and coaching observations.</li><li>If a server-side AI provider key is configured, de-identified summaries or meal photos may be sent to that provider to refine text or estimate a photographed meal. Otherwise, everything runs deterministically on this server.</li><li>Google Maps is only loaded if a Maps browser key is configured; otherwise an illustrative vector map is drawn locally.</li></ul>
      <h4>What we never do</h4><ul><li>We do not sell your data or use it for advertising.</li><li>We do not invent measurements, heart-rate readings, sleep data or medical results.</li></ul>
      <h4>Your controls</h4><p>Export a full JSON copy of your records or permanently delete your account from Profile &amp; Settings. Sample preview workspaces are temporary, clearly labelled synthetic records.</p>
      <p class="legal-note">This is a product template written for this project; have it reviewed for your jurisdiction before a public commercial launch.</p></div>`,
  },
  terms: {
    title: 'Terms of Service',
    html: `<div class="legal-copy">
      <p><strong>Last updated:</strong> December 2026</p>
      <h4>Coaching, not medical care</h4><p>Meta-fit provides general fitness and nutrition coaching observations. It is not a medical device and does not diagnose, treat or cure any condition. Speak with a qualified professional before changing your diet, supplements or training, especially with a health condition, pregnancy or injury.</p>
      <h4>Estimates are labelled</h4><p>Food analysis, calorie burn, workout volume, recovery indications and forecasts are estimates derived from reference tables and your logs. Review meal portions before saving them and treat every number as guidance, not certainty.</p>
      <h4>Sample preview workspaces</h4><p>Preview workspaces are temporary accounts populated with synthetic records so you can explore features. They do not describe a real person and may be replaced at any time.</p>
      <h4>Acceptable use</h4><p>Do not use Meta-fit to provide medical advice to others or upload unlawful content. Keep your account credentials secure.</p>
      <p class="legal-note">This is a product template written for this project; have it reviewed for your jurisdiction before a public commercial launch.</p></div>`,
  },
};

function openLegal(kind) {
  const doc = LEGAL[kind];
  if (doc) openModal({ title: doc.title, size: 'modal-lg', body: doc.html });
}

// ---------------------------------------------------------------------------
// LOGIN
// ---------------------------------------------------------------------------
export async function renderLogin(page) {
  const cfg = state.config || await loadConfig();
  const googleReady = Boolean(cfg?.google_oauth_configured);
  page.innerHTML = `<div class="login-screen">
    <section class="login-visual" aria-label="Meta-fit introduction">
      <div class="login-brandline"><span class="login-logo">${logoSvg(40)}</span><span class="login-brandname">Meta-fit</span></div>
      <div class="holo-stage" aria-hidden="true">
        <div class="holo-halo h1"></div><div class="holo-halo h2"></div><div class="holo-halo h3"></div>
        <div class="holo-ring hr1"></div><div class="holo-ring hr2"></div><div class="holo-ring hr3"></div>
        <div class="holo-orbit ho1"><span class="holo-node"></span></div>
        <div class="holo-orbit ho2"><span class="holo-node alt"></span></div>
        <div class="holo-orbit ho3"><span class="holo-node warm"></span></div>
        <div class="holo-core">${logoSvg(112)}</div>
        <div class="holo-pulse-line"></div>
        <div class="holo-tag t1">Nutrition</div><div class="holo-tag t2">Anatomy</div><div class="holo-tag t3">Training</div><div class="holo-tag t4">Movement</div><div class="holo-tag t5">Recovery</div>
        <svg class="holo-sweep" viewBox="0 0 600 600"><defs><linearGradient id="sweepG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E1D7CC" stop-opacity=".55"/><stop offset="1" stop-color="#E1D7CC" stop-opacity="0"/></linearGradient></defs><path d="M300 300 L300 30 A270 270 0 0 1 535 165 Z" fill="url(#sweepG)"/></svg>
      </div>
      <div class="login-hero">
        <p class="login-kicker">${icon('sparkles', 15)} 360° Fitness Intelligence</p>
        <h1>YOUR BODY. YOUR DATA.<br><em>YOUR INTELLIGENCE.</em></h1>
        <p class="login-copy">Welcome to the next generation of personal fitness intelligence.</p>
      </div>
      <ul class="login-pillars">
        <li>${icon('apple', 18)}<div><strong>Nutrition intelligence</strong><span>Analyse meals, macros and micronutrients.</span></div></li>
        <li>${icon('body', 18)}<div><strong>3D anatomy &amp; training</strong><span>Explore 25 muscles and plan smarter sessions.</span></div></li>
        <li>${icon('route', 18)}<div><strong>Movement &amp; endurance</strong><span>Track steps, walks and running routes.</span></div></li>
        <li>${icon('insights', 18)}<div><strong>One clear briefing</strong><span>Observations grounded in your own logs.</span></div></li>
      </ul>
      <div class="login-footnote">Built for real data — not guesses. Sample previews are clearly labelled.</div>
    </section>

    <section class="login-panel">
      <div class="login-card">
        <div class="login-card-top"><span class="chip chip-sage">${icon('shield', 13)} Private by design</span><span class="login-version">v${escapeHtml(cfg?.version || '1.0.0')}</span></div>
        <h2>Step into your intelligence.</h2>
        <p class="login-sub">Sign in to turn daily nutrition, training and movement into one clear picture.</p>
        <div class="login-alert" id="login-alert" role="alert" hidden></div>
        <button class="btn btn-google btn-lg btn-block" id="google-btn" type="button">${icon('google', 22)}<span>Continue with Google</span></button>
        <div class="login-config-note" id="google-note" hidden></div>
        <div class="login-or"><span>or explore first</span></div>
        <button class="btn btn-soft btn-lg btn-block" id="demo-btn" type="button">${icon('sparkles', 19)}<span>Explore sample preview</span></button>
        <p class="login-demo-note">${icon('info', 14)}<span>Opens a temporary workspace with clearly-labelled synthetic records. No real health data needed.</span></p>
        <div class="login-trust">
          <div><span class="lt-icon">${icon('checkCircle', 17)}</span><div><strong>Real measurements only</strong><span>Every estimate is labelled — nothing is invented.</span></div></div>
          <div><span class="lt-icon">${icon('shield', 17)}</span><div><strong>Your data stays yours</strong><span>Export or permanently delete it anytime.</span></div></div>
        </div>
        <p class="login-legal">By continuing, you agree to our <button type="button" class="link-btn" data-legal="terms">Terms of Service</button> and acknowledge our <button type="button" class="link-btn" data-legal="privacy">Privacy Policy</button>.</p>
      </div>
    </section>
  </div>`;

  const alertBox = page.querySelector('#login-alert');
  const showAlert = (msg, tone = 'error') => { alertBox.hidden = false; alertBox.className = `login-alert ${tone}`; alertBox.innerHTML = `${icon(tone === 'info' ? 'info' : 'alert', 18)}<div>${msg}</div>`; };
  const googleBtn = page.querySelector('#google-btn');
  const demoBtn = page.querySelector('#demo-btn');
  const note = page.querySelector('#google-note');

  googleBtn.addEventListener('click', async () => {
    note.hidden = true; alertBox.hidden = true;
    const config = state.config || await loadConfig();
    if (!config?.google_oauth_configured) {
      googleBtn.classList.add('needs-setup');
      note.hidden = false;
      note.innerHTML = `<strong>${icon('cpu', 15)} Google OAuth is integrated, but this server has no credentials yet.</strong><p>Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> (plus <code>GOOGLE_REDIRECT_URI</code>) to your server environment, then restart. Meta-fit will never simulate a Google sign-in.</p>`;
      return;
    }
    setBusy(googleBtn, true, 'Connecting to Google…');
    try {
      const res = await api('/auth/google/url', { auth: false });
      if (!res?.url) throw new Error('Google sign-in URL was not returned.');
      window.location.href = res.url;
    } catch (e) {
      setBusy(googleBtn, false); showAlert(escapeHtml(e.message || 'Google sign-in is unavailable right now.'));
    }
  });

  demoBtn.addEventListener('click', async () => {
    alertBox.hidden = true;
    setBusy(demoBtn, true, 'Preparing your sample workspace…');
    try {
      const data = await api('/auth/demo', { method: 'POST', auth: false });
      applySession(data);
      toast('Sample preview workspace ready. Every record is synthetic.', 'success', 'Welcome');
      navigate('#/app/home');
    } catch (e) {
      setBusy(demoBtn, false);
      showAlert(escapeHtml(e.message || 'Sample preview is unavailable right now.'));
    }
  });

  page.querySelectorAll('[data-legal]').forEach((b) => b.addEventListener('click', () => openLegal(b.dataset.legal)));
  if (getToken() && !state.user) setToken(null);
  return () => {};
}

// ---------------------------------------------------------------------------
// ONBOARDING — 3 steps
// ---------------------------------------------------------------------------
const ACTIVITY_LEVELS = [
  ['sedentary', 'Sedentary — desk-based, little exercise'],
  ['lightly_active', 'Lightly active — light exercise 1–2 days/week'],
  ['moderately_active', 'Moderately active — exercise 3–4 days/week'],
  ['very_active', 'Very active — hard exercise 5–6 days/week'],
  ['athlete', 'Athlete — daily training or physical job'],
];
const EXPERIENCE = [['beginner', 'Beginner — new or returning after a long break'], ['intermediate', 'Intermediate — consistent for 6+ months'], ['advanced', 'Advanced — structured training for years']];
const WORKOUT_TIMES = [['early_morning', 'Early morning (5–8 am)'], ['morning', 'Morning (8–11 am)'], ['afternoon', 'Afternoon (12–4 pm)'], ['evening', 'Evening (5–9 pm)'], ['flexible', 'Flexible / varies']];
const GENDERS = [['female', 'Female'], ['male', 'Male'], ['non_binary', 'Non-binary'], ['prefer_not_to_say', 'Prefer not to say']];
const GOALS = [
  { id: 'muscle_gain', icon: 'dumbbell', title: 'Muscle Gain', tagline: 'Build strength and lean mass', desc: 'A modest calorie surplus with a protein-forward plan and progressive resistance training.', points: ['Higher protein target (1.8 g/kg)', 'Slight surplus over maintenance (about +10%)', 'Progressive strength focus'] },
  { id: 'fat_loss', icon: 'flame', title: 'Fat Loss', tagline: 'Lose fat, protect muscle', desc: 'A controlled calorie deficit with high protein so you lose fat steadily without feeling depleted.', points: ['Moderate deficit (about 15–18% below maintenance)', 'High protein (1.8 g/kg) to protect lean mass', 'Consistency valued over intensity'] },
  { id: 'healthy_tracking', icon: 'heart', title: 'Healthy Fitness Tracking', tagline: 'Build balanced habits', desc: 'Eat around maintenance, move daily and let clear observations guide small, sustainable improvements.', points: ['Calories near maintenance', 'Balanced macronutrients', 'Habit-first coaching observations'] },
];
const ACTIVITY_FACTOR = { sedentary: 1.2, lightly_active: 1.375, moderately_active: 1.55, very_active: 1.725, athlete: 1.9 };

export async function renderOnboarding(page, ctx = {}) {
  const user = state.user || {};
  let profile = null;
  try { profile = await api('/profile'); } catch (e) { console.warn('profile preload', e); }
  const initial = profile || {};
  const form = {
    full_name: initial.full_name || user.name || '',
    email: initial.email || user.email || '',
    mobile: initial.mobile || '',
    occupation: initial.occupation || '',
    date_of_birth: initial.date_of_birth || '',
    age: initial.age || '',
    gender: initial.gender || '',
    height_cm: initial.height_cm || null,
    current_weight_kg: initial.current_weight_kg || null,
    units: initial.units || 'metric',
    target_weight_kg: initial.target_weight_kg || null,
    activity_level: initial.activity_level || 'moderately_active',
    workout_experience: initial.workout_experience || 'beginner',
    training_frequency: initial.training_frequency || 3,
    preferred_workout_time: initial.preferred_workout_time || 'evening',
    primary_goal: initial.primary_goal || '',
    step_goal: initial.step_goal || 8000,
    water_goal_ml: initial.water_goal_ml || 2500,
    calorie_intake: initial.calorie_intake || '',
    maintenance_calories: initial.maintenance_calories || '',
    calorie_target: initial.calorie_target || '',
  };
  let step = 1;
  let autoCalories = !(initial.calorie_intake && initial.maintenance_calories && initial.calorie_target);
  let avatarFile = null;
  let avatarPreview = user.avatar_url || null;
  let formAlert = '';

  const isImperial = () => form.units === 'imperial';
  const weightLabel = () => (isImperial() ? 'lb' : 'kg');
  const heightLabel = () => (isImperial() ? 'in' : 'cm');
  const dispWeight = (kg) => (kg == null || kg === '' ? '' : (Number(isImperial() ? toDisplayWeight(kg) : kg)).toFixed(1).replace(/\.0$/, ''));
  const dispHeight = (cm) => (cm == null || cm === '' ? '' : (Number(isImperial() ? cm / 2.54 : cm)).toFixed(1).replace(/\.0$/, ''));
  const ageNumber = () => { if (form.age !== '' && form.age != null) return Number(form.age); if (form.date_of_birth) { const d = new Date(form.date_of_birth); if (!Number.isNaN(d.getTime())) { const t = new Date(); let a = t.getFullYear() - d.getFullYear(); const m = t.getMonth() - d.getMonth(); if (m < 0 || (m === 0 && t.getDate() < d.getDate())) a--; return a; } } return 30; };

  function estimateTargets({ write = true } = {}) {
    const w = Number(form.current_weight_kg) || 70; const h = Number(form.height_cm) || 170; const age = ageNumber();
    const sexOffset = form.gender === 'male' ? 5 : form.gender === 'female' ? -161 : -78;
    const bmr = 10 * w + 6.25 * h - 5 * age + sexOffset;
    const factor = ACTIVITY_FACTOR[form.activity_level] || 1.55;
    const maintenance = Math.max(1200, Math.round((bmr * factor) / 10) * 10);
    const goal = form.primary_goal || 'healthy_tracking';
    let target = maintenance;
    if (goal === 'fat_loss') target = Math.max(form.gender === 'female' ? 1200 : 1500, Math.round((maintenance * 0.84) / 10) * 10);
    if (goal === 'muscle_gain') target = Math.round((maintenance * 1.1) / 10) * 10;
    target = Math.round(target / 10) * 10;
    if (write) { form.calorie_intake = maintenance; form.maintenance_calories = maintenance; form.calorie_target = target; }
    return { bmr: Math.round(bmr), maintenance, target, protein: Math.round(w * (goal === 'healthy_tracking' ? 1.4 : 1.8)) };
  }
  const derived = () => {
    const est = estimateTargets({ write: false });
    return { ...est, maintenance: Number(form.maintenance_calories) || est.maintenance, target: Number(form.calorie_target) || est.target, protein: Math.round((Number(form.current_weight_kg) || 70) * ((form.primary_goal || 'healthy_tracking') === 'healthy_tracking' ? 1.4 : 1.8)) };
  };

  function validateStep(s) {
    const errors = {};
    if (s === 1) {
      if (!form.full_name.trim() || form.full_name.trim().length < 2) errors.full_name = 'Enter your full name (at least 2 characters).';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
      if (form.mobile && form.mobile.replace(/\D/g, '').length > 0 && form.mobile.replace(/\D/g, '').length < 7) errors.mobile = 'Enter a valid phone number or leave it blank.';
      if (!(form.height_cm >= 100 && form.height_cm <= 250)) errors.height_cm = `Enter a height between ${isImperial() ? '39 and 98 in' : '100 and 250 cm'}.`;
      if (!(form.current_weight_kg >= 30 && form.current_weight_kg <= 350)) errors.current_weight_kg = `Enter a weight between ${isImperial() ? '66 and 772 lb' : '30 and 350 kg'}.`;
      if (!form.date_of_birth && (form.age === '' || form.age == null)) errors.age = 'Enter your age or date of birth.';
      else { const a = ageNumber(); if (!(a >= 13 && a <= 100)) errors.age = 'Age must be between 13 and 100.'; }
      if (form.date_of_birth && form.date_of_birth >= todayISO()) errors.date_of_birth = 'Date of birth must be in the past.';
    }
    if (s === 2) {
      if (!(form.target_weight_kg >= 30 && form.target_weight_kg <= 350)) errors.target_weight_kg = 'Enter a realistic target weight.';
      if (!(Number(form.training_frequency) >= 1 && Number(form.training_frequency) <= 7)) errors.training_frequency = 'Training frequency must be 1–7 days per week.';
      if (!(Number(form.step_goal) >= 1000 && Number(form.step_goal) <= 50000)) errors.step_goal = 'Step goal must be between 1,000 and 50,000.';
      if (!(Number(form.water_goal_ml) >= 500 && Number(form.water_goal_ml) <= 8000)) errors.water_goal_ml = 'Water goal must be between 500 and 8,000 ml.';
      if (!(Number(form.calorie_intake) >= 500 && Number(form.calorie_intake) <= 10000)) errors.calorie_intake = 'Enter a daily intake between 500 and 10,000 kcal.';
      if (!(Number(form.maintenance_calories) >= 700 && Number(form.maintenance_calories) <= 10000)) errors.maintenance_calories = 'Enter a maintenance value between 700 and 10,000 kcal.';
      if (!(Number(form.calorie_target) >= 700 && Number(form.calorie_target) <= 8000)) errors.calorie_target = 'Enter a target between 700 and 8,000 kcal.';
    }
    if (s === 3 && !GOALS.some((g) => g.id === form.primary_goal)) errors.primary_goal = 'Choose one primary goal to continue.';
    return errors;
  }
  function applyErrors(errors) {
    clearFormErrors(page);
    let first = null;
    Object.entries(errors).forEach(([k, v]) => { setFieldError(page, k, v); if (!first) first = k; });
    if (Object.keys(errors).length) {
      const el = page.querySelector(`[name="${first}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
    }
    return Object.keys(errors).length === 0;
  }

  function progressMarkup() {
    return `<div class="ob-progress"><div class="ob-steps">${[1, 2, 3].map((n) => `<div class="ob-step ${n === step ? 'active' : n < step ? 'done' : ''}"><span class="ob-step-dot">${n < step ? icon('check', 13) : n}</span><span>${['Personal', 'Fitness', 'Goal'][n - 1]}</span></div>`).join('<span class="ob-step-line"></span>')}</div><span class="ob-count">Step ${step} of 3</span></div>`;
  }

  function previewMarkup() {
    const d = derived();
    const goal = GOALS.find((g) => g.id === form.primary_goal);
    return `<aside class="ob-preview card">
      <span class="eyebrow">Your intelligence preview</span>
      <div class="ob-person">
        ${avatarPreview ? `<span class="avatar ob-avatar"><img src="${escapeHtml(avatarPreview)}" alt=""></span>` : `<span class="avatar ob-avatar">${escapeHtml(initialsOf(form.full_name || 'Meta Fit'))}</span>`}
        <div><strong>${escapeHtml(form.full_name || 'Your profile')}</strong><small>${escapeHtml(user.email || form.email || '')}</small></div>
      </div>
      <div class="ob-preview-goal ${goal ? '' : 'empty'}">
        <span class="ob-pg-icon">${icon(goal?.icon || 'target', 20)}</span>
        <div><small>Primary goal</small><strong>${goal ? goal.title : 'Not chosen yet'}</strong></div>
      </div>
      <dl class="ob-preview-list">
        <div><dt>Daily calorie target</dt><dd>${form.calorie_target ? `${Number(form.calorie_target).toLocaleString()} kcal` : '—'}</dd></div>
        <div><dt>Protein target</dt><dd>${form.current_weight_kg ? `${d.protein} g` : '—'}</dd></div>
        <div><dt>Weekly sessions</dt><dd>${form.training_frequency || '—'} / week</dd></div>
        <div><dt>Daily step goal</dt><dd>${Number(form.step_goal || 0).toLocaleString()}</dd></div>
        <div><dt>Hydration goal</dt><dd>${Number(form.water_goal_ml || 0).toLocaleString()} ml</dd></div>
      </dl>
      <p class="ob-preview-note">${icon('info', 14)} Targets are deterministic estimates using the Mifflin-St Jeor equation. You can adjust them anytime in Settings.</p>
      <ul class="ob-unlocks">
        <li>${icon('checkCircle', 15)} Personal dashboard &amp; daily briefing</li>
        <li>${icon('checkCircle', 15)} Nutrition analysis &amp; meal timeline</li>
        <li>${icon('checkCircle', 15)} Workout planner, 3D anatomy &amp; activity tracking</li>
      </ul>
    </aside>`;
  }

  function step1Markup() {
    const g = GENDERS.map(([v, l]) => `<option value="${v}" ${form.gender === v ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="ob-step-panel">
      <div class="ob-heading"><span class="eyebrow">Step 1 · Personal</span><h2>Tell us about you.</h2><p>This shapes your calorie and protein estimates. Nothing here is shared publicly.</p></div>
      <div class="form-grid two">
        <label class="field span-2"><span class="field-label">Full name</span><input class="input" name="full_name" type="text" autocomplete="name" placeholder="e.g. Aarav Sen" value="${escapeHtml(form.full_name)}" maxlength="80"></label>
        <label class="field"><span class="field-label">Email</span><input class="input" name="email" type="email" autocomplete="email" placeholder="you@example.com" value="${escapeHtml(form.email)}"></label>
        <label class="field"><span class="field-label">Mobile <em class="optional">optional</em></span><input class="input" name="mobile" type="tel" autocomplete="tel" placeholder="+91 98765 43210" value="${escapeHtml(form.mobile || '')}"></label>
        <label class="field"><span class="field-label">Occupation <em class="optional">optional</em></span><input class="input" name="occupation" type="text" placeholder="e.g. Product designer" value="${escapeHtml(form.occupation || '')}" maxlength="80"></label>
        <label class="field"><span class="field-label">Gender <em class="optional">optional</em></span><select class="select" name="gender"><option value="">Select…</option>${g}</select></label>
        <label class="field"><span class="field-label">Date of birth <em class="optional">optional</em></span><input class="input" name="date_of_birth" type="date" max="${todayISO()}" value="${escapeHtml(form.date_of_birth || '')}"></label>
        <label class="field"><span class="field-label">Age</span><input class="input" name="age" type="number" inputmode="numeric" min="13" max="100" placeholder="e.g. 29" value="${escapeHtml(String(form.age ?? ''))}"></label>
      </div>
      <div class="field units-field"><span class="field-label">Unit system</span>
        <div class="segmented" role="group" aria-label="Unit system">
          <button type="button" class="seg-btn ${form.units === 'metric' ? 'active' : ''}" data-units="metric">Metric <small>kg · cm · km</small></button>
          <button type="button" class="seg-btn ${form.units === 'imperial' ? 'active' : ''}" data-units="imperial">Imperial <small>lb · in · mi</small></button>
        </div>
      </div>
      <div class="form-grid two">
        <label class="field"><span class="field-label">Height (${heightLabel()})</span><input class="input" name="height_cm" type="number" inputmode="decimal" step="0.1" min="0" placeholder="${isImperial() ? 'e.g. 70' : 'e.g. 178'}" value="${dispHeight(form.height_cm)}"></label>
        <label class="field"><span class="field-label">Current weight (${weightLabel()})</span><input class="input" name="current_weight_kg" type="number" inputmode="decimal" step="0.1" min="0" placeholder="${isImperial() ? 'e.g. 165' : 'e.g. 75'}" value="${dispWeight(form.current_weight_kg)}"></label>
      </div>
      <div class="ob-photo">
        <div class="ob-photo-preview">${avatarPreview ? `<img src="${escapeHtml(avatarPreview)}" alt="Profile photo preview">` : icon('user', 26)}</div>
        <div class="ob-photo-text"><strong>Profile photo <em class="optional">optional</em></strong><span>JPG, PNG or WEBP up to ${state.config?.uploads?.max_mb || 8} MB.</span></div>
        <div class="ob-photo-actions">
          <button type="button" class="btn btn-soft btn-sm" id="avatar-pick">${icon('camera', 15)} ${avatarPreview ? 'Change' : 'Upload photo'}</button>
          ${avatarPreview ? `<button type="button" class="btn btn-ghost btn-sm" id="avatar-clear">Remove</button>` : ''}
          <input type="file" id="avatar-input" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
        </div>
      </div>
    </div>`;
  }

  function step2Markup() {
    const act = ACTIVITY_LEVELS.map(([v, l]) => `<option value="${v}" ${form.activity_level === v ? 'selected' : ''}>${l}</option>`).join('');
    const exp = EXPERIENCE.map(([v, l]) => `<option value="${v}" ${form.workout_experience === v ? 'selected' : ''}>${l}</option>`).join('');
    const times = WORKOUT_TIMES.map(([v, l]) => `<option value="${v}" ${form.preferred_workout_time === v ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="ob-step-panel">
      <div class="ob-heading"><span class="eyebrow">Step 2 · Fitness</span><h2>How do you train and move?</h2><p>We use this to estimate maintenance calories and shape your weekly plan.</p></div>
      <div class="form-grid two">
        <label class="field"><span class="field-label">Target weight (${weightLabel()})</span><input class="input" name="target_weight_kg" type="number" inputmode="decimal" step="0.1" placeholder="${isImperial() ? 'e.g. 160' : 'e.g. 72'}" value="${dispWeight(form.target_weight_kg)}"></label>
        <label class="field"><span class="field-label">Training days per week</span><input class="input" name="training_frequency" type="number" inputmode="numeric" min="1" max="7" step="1" value="${escapeHtml(String(form.training_frequency ?? ''))}"><span class="field-hint">1–7 days. This becomes your weekly session target.</span></label>
        <label class="field span-2"><span class="field-label">Daily activity level</span><select class="select" name="activity_level">${act}</select></label>
        <label class="field"><span class="field-label">Workout experience</span><select class="select" name="workout_experience">${exp}</select></label>
        <label class="field"><span class="field-label">Preferred workout time</span><select class="select" name="preferred_workout_time">${times}</select></label>
        <label class="field"><span class="field-label">Daily step goal</span><input class="input" name="step_goal" type="number" inputmode="numeric" min="1000" max="50000" step="500" value="${escapeHtml(String(form.step_goal ?? ''))}"></label>
        <label class="field"><span class="field-label">Daily water goal (ml)</span><input class="input" name="water_goal_ml" type="number" inputmode="numeric" min="500" max="8000" step="100" value="${escapeHtml(String(form.water_goal_ml ?? ''))}"></label>
      </div>
      <div class="ob-estimate">
        <div class="ob-estimate-head">
          <div><strong>${icon('cpu', 16)} Calorie estimates</strong><span>Mifflin-St Jeor equation with your activity level. Edit any value if you already track one.</span></div>
          <button type="button" class="btn btn-soft btn-sm" id="estimate-btn">${icon('refresh', 14)} Re-estimate</button>
        </div>
        <div class="form-grid three">
          <label class="field"><span class="field-label">Current intake (kcal)</span><input class="input" name="calorie_intake" type="number" inputmode="numeric" min="500" max="10000" step="10" value="${escapeHtml(String(form.calorie_intake ?? ''))}"></label>
          <label class="field"><span class="field-label">Maintenance (kcal)</span><input class="input" name="maintenance_calories" type="number" inputmode="numeric" min="700" max="10000" step="10" value="${escapeHtml(String(form.maintenance_calories ?? ''))}"></label>
          <label class="field"><span class="field-label">Daily target (kcal)</span><input class="input" name="calorie_target" type="number" inputmode="numeric" min="700" max="8000" step="10" value="${escapeHtml(String(form.calorie_target ?? ''))}"></label>
        </div>
        <p class="field-hint">Estimates, not prescriptions. Your target adjusts to your chosen goal in the next step unless you edit it manually.</p>
      </div>
    </div>`;
  }

  function step3Markup() {
    const d = derived();
    const goalCards = GOALS.map((g) => `<label class="goal-card ${form.primary_goal === g.id ? 'selected' : ''}">
      <input type="radio" name="primary_goal" value="${g.id}" ${form.primary_goal === g.id ? 'checked' : ''}>
      <span class="goal-icon">${icon(g.icon, 24)}</span>
      <span class="goal-body"><strong>${g.title}</strong><small>${g.tagline}</small><p>${g.desc}</p><ul>${g.points.map((p) => `<li>${icon('check', 13)} ${p}</li>`).join('')}</ul></span>
      <span class="goal-check">${icon('check', 14)}</span>
    </label>`).join('');
    return `<div class="ob-step-panel">
      <div class="ob-heading"><span class="eyebrow">Step 3 · Goal</span><h2>Choose one primary goal.</h2><p>Pick the outcome that matters most right now. You can change it later in Settings.</p></div>
      <div class="goal-grid" role="radiogroup" aria-label="Primary fitness goal">${goalCards}</div>
      <div class="ob-summary">
        <div class="ob-summary-head"><strong>Your starting plan</strong><span class="chip chip-apricot">Deterministic estimate</span></div>
        <div class="ob-summary-grid">
          <div><small>Daily calories</small><strong>${Number(form.calorie_target || d.target).toLocaleString()} kcal</strong><span>Target</span></div>
          <div><small>Protein</small><strong>${d.protein} g</strong><span>${form.primary_goal === 'healthy_tracking' ? '1.4 g/kg' : '1.8 g/kg'} body weight</span></div>
          <div><small>Maintenance</small><strong>${Number(form.maintenance_calories || d.maintenance).toLocaleString()} kcal</strong><span>Estimated</span></div>
          <div><small>Weekly training</small><strong>${form.training_frequency} sessions</strong><span>${form.preferred_workout_time.replace('_', ' ')}</span></div>
        </div>
        <p class="field-hint">${icon('info', 13)} Based on your height, weight, age, activity level and goal. This is not medical or dietary advice.</p>
      </div>
    </div>`;
  }

  function render() {
    const body = step === 1 ? step1Markup() : step === 2 ? step2Markup() : step3Markup();
    page.innerHTML = `<div class="onboarding-screen">
      <header class="ob-top">
        <a class="brand" href="#/onboarding" aria-label="Meta-fit onboarding"><span class="brand-mark">${logoSvg(38)}</span><span class="brand-text"><strong>Meta-fit</strong><small>Set up your intelligence</small></span></a>
        <button class="btn btn-ghost btn-sm" id="ob-logout" type="button">${icon('logout', 15)} Sign out</button>
      </header>
      <div class="ob-shell">
        <section class="ob-main card">
          ${progressMarkup()}
          <div class="form-alert" id="ob-alert" role="alert" ${formAlert ? '' : 'hidden'}>${icon('alert', 17)}<span>${escapeHtml(formAlert)}</span></div>
          ${body}
          <div class="ob-actions">
            ${step > 1 ? `<button type="button" class="btn btn-ghost" id="ob-back">${icon('arrowLeft', 16)} Back</button>` : '<span></span>'}
            ${step < 3 ? `<button type="button" class="btn btn-primary" id="ob-next">Continue ${icon('arrowRight', 16)}</button>` : `<button type="button" class="btn btn-primary btn-lg" id="ob-save">${icon('sparkles', 17)} Save &amp; enter Meta-fit</button>`}
          </div>
        </section>
        ${previewMarkup()}
      </div>
    </div>`;
    bindStep();
  }

  function setFormValue(name, raw) {
    if (name === 'height_cm') form.height_cm = raw === '' ? null : (isImperial() ? Number(raw) * 2.54 : Number(raw));
    else if (name === 'current_weight_kg') form.current_weight_kg = raw === '' ? null : (isImperial() ? Number(raw) / 2.2046226218 : Number(raw));
    else if (name === 'target_weight_kg') form.target_weight_kg = raw === '' ? null : (isImperial() ? Number(raw) / 2.2046226218 : Number(raw));
    else if (['age', 'training_frequency', 'step_goal', 'water_goal_ml', 'calorie_intake', 'maintenance_calories', 'calorie_target'].includes(name)) form[name] = raw === '' ? '' : Number(raw);
    else form[name] = raw;
    if (['calorie_intake', 'maintenance_calories', 'calorie_target'].includes(name)) autoCalories = false;
  }

  function bindStep() {
    page.querySelector('#ob-logout')?.addEventListener('click', async () => { const { logout } = await import('./app.js'); logout(); });
    page.querySelectorAll('[data-units]').forEach((b) => b.addEventListener('click', () => {
      if (form.units === b.dataset.units) return;
      form.units = b.dataset.units; render();
    }));
    page.querySelectorAll('input[name], select[name]').forEach((input) => {
      const evt = input.tagName === 'SELECT' || input.type === 'radio' || input.type === 'date' ? 'change' : 'input';
      input.addEventListener(evt, () => {
        if (input.type === 'radio') { form[input.name] = input.value; refreshEstimateIfAuto(true); refreshStepState(); return; }
        setFormValue(input.name, input.value);
        setFieldError(page, input.name, '');
        if (input.name === 'date_of_birth' && input.value) {
          const dob = new Date(input.value);
          if (!Number.isNaN(dob.getTime())) { const t = new Date(); let age = t.getFullYear() - dob.getFullYear(); const m = t.getMonth() - dob.getMonth(); if (m < 0 || (m === 0 && t.getDate() < dob.getDate())) age--; if (age >= 0 && age < 130) { form.age = age; const ageInput = page.querySelector('[name="age"]'); if (ageInput) ageInput.value = String(age); } }
        }
        if (input.name === 'activity_level' || input.name === 'gender') refreshEstimateIfAuto(true);
        updatePreview();
      });
    });
    // Units toggle special (avoid re-render loops on value input)
    page.querySelectorAll('[data-units]').forEach((b) => b.addEventListener('click', () => { setTimeout(() => { const el = page.querySelector('[name="height_cm"]'); if (el) el.focus(); }, 10); }));

    // Avatar
    const fileInput = page.querySelector('#avatar-input');
    page.querySelector('#avatar-pick')?.addEventListener('click', () => fileInput?.click());
    page.querySelector('#avatar-clear')?.addEventListener('click', () => { avatarFile = null; avatarPreview = null; render(); });
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0]; if (!file) return;
      const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
      const maxMb = state.config?.uploads?.max_mb || 8;
      if (!allowed.includes(file.type)) { toast('Choose a JPG, PNG, WEBP or GIF image.', 'error'); fileInput.value = ''; return; }
      if (file.size > maxMb * 1024 * 1024) { toast(`That image is larger than ${maxMb} MB.`, 'error'); fileInput.value = ''; return; }
      avatarFile = file; avatarPreview = URL.createObjectURL(file); render();
    });
    const estimateBtn = page.querySelector('#estimate-btn');
    estimateBtn?.addEventListener('click', () => {
      autoCalories = true; estimateTargets({ write: true }); render();
      toast('Calorie targets re-estimated with Mifflin-St Jeor.', 'info');
      scrollStep();
    });

    page.querySelector('#ob-next')?.addEventListener('click', () => {
      formAlert = '';
      if (!validateStep(step)) return;
      if (step === 1) {
        if (step === 1 && autoCalories) estimateTargets({ write: true });
        step = 2; render(); scrollStep(); return;
      }
      if (step === 2) {
        if (!form.primary_goal) { step = 3; render(); scrollStep(); return; }
        step = 3; render(); scrollStep();
      }
    });
    page.querySelector('#ob-back')?.addEventListener('click', () => { step = Math.max(1, step - 1); formAlert = ''; render(); scrollStep(); });
    page.querySelector('#ob-save')?.addEventListener('click', save);
  }

  function refreshStepState() {
    page.querySelectorAll('.goal-card').forEach((c) => c.classList.toggle('selected', c.querySelector('input')?.checked));
    const alert = page.querySelector('#ob-alert'); if (alert && formAlert) { alert.hidden = false; alert.querySelector('span').textContent = formAlert; }
    updatePreview();
  }
  function refreshEstimateIfAuto(doRender) {
    if (autoCalories) {
      estimateTargets({ write: true });
      if (step === 2) { render(); scrollStep(); return; }
      if (step === 3) { render(); return; }
    }
    if (step === 3) render();
  }
  function updatePreview() {
    const aside = page.querySelector('.ob-preview');
    if (!aside) return;
    const tmp = document.createElement('div'); tmp.innerHTML = previewMarkup(); aside.replaceWith(tmp.firstElementChild);
  }
  function scrollStep() { window.scrollTo({ top: 0, behavior: 'smooth' }); }

  async function save() {
    formAlert = '';
    clearFormErrors(page);
    if (!validateStep(3)) return;
    const btn = page.querySelector('#ob-save');
    setBusy(btn, true, 'Building your workspace…');
    const payload = {
      full_name: form.full_name.trim(), email: form.email.trim(), mobile: form.mobile?.trim() || null, occupation: form.occupation?.trim() || null,
      date_of_birth: form.date_of_birth || null, age: form.age === '' ? null : Number(form.age), gender: form.gender || null,
      height_cm: Math.round(Number(form.height_cm) * 10) / 10, current_weight_kg: Math.round(Number(form.current_weight_kg) * 10) / 10,
      target_weight_kg: Math.round(Number(form.target_weight_kg) * 10) / 10, units: form.units,
      calorie_intake: Number(form.calorie_intake), maintenance_calories: Number(form.maintenance_calories), calorie_target: Number(form.calorie_target),
      activity_level: form.activity_level, workout_experience: form.workout_experience, training_frequency: Number(form.training_frequency),
      preferred_workout_time: form.preferred_workout_time, primary_goal: form.primary_goal, step_goal: Number(form.step_goal), water_goal_ml: Number(form.water_goal_ml),
    };
    try {
      const profile = await api('/profile/onboarding', { method: 'PUT', body: payload });
      if (avatarFile) {
        try {
          const fd = new FormData(); fd.append('file', avatarFile);
          const up = await api('/profile/avatar', { method: 'POST', form: fd });
          if (state.user && up?.avatar_url) state.user.avatar_url = up.avatar_url;
        } catch (upErr) { toast(`Profile saved, but the photo could not be uploaded: ${upErr.message}`, 'warning'); }
      }
      state.profile = profile;
      if (state.user) { state.user.onboarding_complete = true; state.user.name = profile.full_name || state.user.name; state.user.email = profile.email || state.user.email; }
      await refreshProfile();
      toast('Your Meta-fit workspace is ready.', 'success', 'You’re all set');
      navigate('#/app/home');
    } catch (e) {
      setBusy(btn, false);
      const step1Fields = ['full_name', 'email', 'mobile', 'height_cm', 'current_weight_kg', 'age', 'date_of_birth', 'gender'];
      const step2Fields = ['target_weight_kg', 'training_frequency', 'step_goal', 'water_goal_ml', 'calorie_intake', 'maintenance_calories', 'calorie_target', 'activity_level', 'workout_experience', 'preferred_workout_time'];
      if (e.fields && Object.keys(e.fields).length) {
        const firstKey = Object.keys(e.fields)[0];
        const targetStep = step1Fields.includes(firstKey) ? 1 : step2Fields.includes(firstKey) ? 2 : 3;
        if (targetStep !== step) { step = targetStep; render(); }
        formAlert = e.message || 'Please review the highlighted fields.';
        applyErrors(e.fields);
        const alert = page.querySelector('#ob-alert'); if (alert) { alert.hidden = false; alert.querySelector('span').textContent = formAlert; }
        scrollStep();
      } else {
        formAlert = e.message || 'We could not save your profile. Please try again.';
        const alert = page.querySelector('#ob-alert'); if (alert) { alert.hidden = false; alert.querySelector('span').textContent = formAlert; }
      }
    }
  }

  if (autoCalories) estimateTargets({ write: true });
  render();
  return () => {};
}
