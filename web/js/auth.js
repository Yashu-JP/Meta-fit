// Login + 3-step onboarding flows.
import {
  state, api, loadConfig, applySession, navigate, toast, openModal, setBusy, setFieldError, clearFormErrors, escapeHtml,
  avatarHtml, initialsOf, todayISO, clamp, fromDisplayWeight, toDisplayWeight, weightUnit, refreshProfile, getToken, setToken, rerender,
} from './app.js';

function passwordStrength(value) {
  const v = String(value || '');
  let score = 0;
  if (v.length >= 8) score += 1;
  if (v.length >= 12) score += 1;
  if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score += 1;
  if (/\d/.test(v)) score += 1;
  if (/[^A-Za-z0-9]/.test(v)) score += 1;
  if (score <= 2) return ['Weak', 'weak'];
  if (score <= 3) return ['Fair', 'fair'];
  return ['Strong', 'strong'];
}
import { icon, logoSvg } from './icons.js';
import { estimateComposition, mountMiniAvatar3D, bodyGlyph, glyphKindFor } from './anatomy3d.js';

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
      <h4>How it is used</h4><ul><li>To calculate your dashboard, targets, charts and coaching observations.</li><li>If a server-side AI provider key is configured, meal photos you choose to analyze may be sent to that provider to estimate nutrition. Otherwise, everything runs deterministically on this server.</li><li>Google Maps is embedded directly as a real HTML Google Map, with optional Google Maps JavaScript API support for live route polylines.</li></ul>
      <h4>What we never do</h4><ul><li>We do not sell your data or use it for advertising.</li><li>We do not invent measurements, heart-rate readings, sleep data or medical results.</li></ul>
      <h4>Your controls</h4><p>Export a full JSON copy of your records or permanently delete your account from Profile &amp; Settings. Passwords are stored only as salted PBKDF2 hashes and are never shown in plain text.</p>
      <p class="legal-note">This is a product template written for this project; have it reviewed for your jurisdiction before a public commercial launch.</p></div>`,
  },
  terms: {
    title: 'Terms of Service',
    html: `<div class="legal-copy">
      <p><strong>Last updated:</strong> December 2026</p>
      <h4>Coaching, not medical care</h4><p>Meta-fit provides general fitness and nutrition coaching observations. It is not a medical device and does not diagnose, treat or cure any condition. Speak with a qualified professional before changing your diet, supplements or training, especially with a health condition, pregnancy or injury.</p>
      <h4>Estimates are labelled</h4><p>Food analysis, calorie burn, workout volume, recovery indications and forecasts are estimates derived from reference tables and your logs. Review meal portions before saving them and treat every number as guidance, not certainty.</p>
      <h4>Your account</h4><p>You are responsible for the accuracy of the information you enter and for keeping your password confidential. You can export or delete your data at any time.</p>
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
  let mode = "login";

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
        <div class="holo-tag t1">Nutrition</div><div class="holo-tag t2">3D Evolution</div><div class="holo-tag t3">Training</div><div class="holo-tag t4">Movement</div><div class="holo-tag t5">Recovery</div>
        <svg class="holo-sweep" viewBox="0 0 600 600"><defs><linearGradient id="sweepG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E1D7CC" stop-opacity=".55"/><stop offset="1" stop-color="#E1D7CC" stop-opacity="0"/></linearGradient></defs><path d="M300 300 L300 30 A270 270 0 0 1 535 165 Z" fill="url(#sweepG)"/></svg>
      </div>
      <div class="login-hero">
        <p class="login-kicker">${icon('sparkles', 15)} 360° Fitness Intelligence</p>
        <h1>YOUR BODY. YOUR DATA.<br><em>YOUR INTELLIGENCE.</em></h1>
        <p class="login-copy">Welcome to the next generation of personal fitness intelligence.</p>
      </div>
      <ul class="login-pillars">
        <li>${icon('apple', 18)}<div><strong>Nutrition intelligence</strong><span>Scan meals live and see calories, macros and micronutrients.</span></div></li>
        <li>${icon('body', 18)}<div><strong>Evolving 3D avatar</strong><span>Your virtual body upgrades from Bronze to Diamond as you train.</span></div></li>
        <li>${icon('route', 18)}<div><strong>Map step tracker</strong><span>Count live steps and distance on a map as you walk.</span></div></li>
        <li>${icon('insights', 18)}<div><strong>One clear briefing</strong><span>Exact numbers grounded in your own logs.</span></div></li>
      </ul>
      <div class="login-footnote">Built for real data — not guesses. Every estimate is clearly labelled.</div>
    </section>

    <section class="login-panel">
      <div class="login-card" id="login-card">
        <div class="login-card-top"><span class="chip chip-sage">${icon('shield', 13)} Private by design</span><span class="login-version">v${escapeHtml(cfg?.version || '1.0.0')}</span></div>
        <h2 id="auth-title">Welcome back.</h2>
        <p class="login-sub" id="auth-sub">Sign in with your email and password to continue to your workspace.</p>
        <div class="login-alert" id="login-alert" role="alert" hidden></div>
        <div class="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" class="auth-tab active" role="tab" aria-selected="true" data-auth-tab="login">Sign in</button>
          <button type="button" class="auth-tab" role="tab" aria-selected="false" data-auth-tab="signup">Create account</button>
        </div>
        <form id="auth-form" class="auth-form" novalidate>
          <label class="field" id="auth-name-field" hidden><span class="field-label">Full name</span><input class="input" name="name" type="text" autocomplete="name" placeholder="Enter your full name" maxlength="120"><span class="field-error" data-error-for="name" hidden></span></label>
          <label class="field"><span class="field-label">Email address</span><input class="input" name="email" type="email" autocomplete="email" placeholder="you@example.com" required><span class="field-error" data-error-for="email" hidden></span></label>
          <label class="field"><span class="field-label">Password</span>
            <span class="auth-password-wrap"><input class="input" name="password" type="password" autocomplete="current-password" placeholder="At least 8 characters" minlength="8" maxlength="128" required><button type="button" class="auth-eye" data-toggle-password aria-label="Show password">${icon('eye', 17)}</button></span>
            <span class="field-error" data-error-for="password" hidden></span>
          </label>
          <div class="auth-strength" id="auth-strength" hidden><span class="auth-strength-bar"><i></i></span><small>Use 8+ characters with a mix of letters and numbers.</small></div>
          <button class="btn btn-primary btn-lg btn-block" id="auth-submit" type="submit">${icon('login', 18)}<span>Sign in</span></button>
        </form>
        <div class="auth-divider" id="auth-divider" ${googleReady ? "" : "hidden"}><span>or continue with</span></div>
        <button class="btn btn-google btn-block" id="google-btn" type="button" ${googleReady ? "" : "hidden"}>${icon('google', 20)}<span>Continue with Google</span></button>
        <div class="login-config-note" id="google-note" hidden></div>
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
  const form = page.querySelector('#auth-form');
  const nameField = page.querySelector('#auth-name-field');
  const title = page.querySelector('#auth-title');
  const sub = page.querySelector('#auth-sub');
  const submit = page.querySelector('#auth-submit');
  const passwordInput = form.querySelector('input[name="password"]');
  const strength = page.querySelector('#auth-strength');
  const strengthBar = strength.querySelector('i');
  const strengthText = strength.querySelector('small');
  const googleBtn = page.querySelector('#google-btn');
  const googleDivider = page.querySelector('#auth-divider');
  const note = page.querySelector('#google-note');

  const clearErrors = () => {
    alertBox.hidden = true;
    form.querySelectorAll('[data-error-for]').forEach((el) => { el.hidden = true; el.textContent = ''; });
    form.querySelectorAll('.input').forEach((el) => el.classList.remove('invalid'));
  };
  const setError = (fieldName, message) => {
    const input = form.querySelector(`[name="${fieldName}"]`);
    const err = form.querySelector(`[data-error-for="${fieldName}"]`);
    if (input) input.classList.add('invalid');
    if (err) { err.textContent = message; err.hidden = false; }
  };

  function setMode(next) {
    mode = next === "signup" ? "signup" : "login";
    clearErrors();
    page.querySelectorAll("[data-auth-tab]").forEach((tab) => {
      const active = tab.dataset.authTab === mode;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", active ? "true" : "false");
    });
    nameField.hidden = mode !== "signup";
    strength.hidden = mode !== "signup";
    title.textContent = mode === "signup" ? "Create your account." : "Welcome back.";
    sub.textContent = mode === "signup" ? "Start with a real account. We will build your personal plan in the next step." : "Sign in with your email and password to continue to your workspace.";
    passwordInput.setAttribute("autocomplete", mode === "signup" ? "new-password" : "current-password");
    passwordInput.placeholder = mode === "signup" ? "Create a password (8+ characters)" : "Your password";
    submit.innerHTML = `${icon(mode === "signup" ? "plus" : "arrowRight", 18)}<span>${mode === "signup" ? "Create account" : "Sign in"}</span>`;
    googleDivider.hidden = !googleReady;
    googleBtn.hidden = !googleReady;
    const activeTab = page.querySelector(`[data-auth-tab="${mode}"]`);
    activeTab?.focus({ preventScroll: true });
  }

  page.querySelectorAll("[data-auth-tab]").forEach((tab) => tab.addEventListener("click", () => setMode(tab.dataset.authTab)));

  form.querySelector("[data-toggle-password]")?.addEventListener("click", (ev) => {
    const btn = ev.currentTarget;
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
    btn.classList.toggle("showing", show);
  });

  passwordInput.addEventListener("input", () => {
    if (mode !== "signup") return;
    const v = passwordInput.value;
    if (!v) { strengthBar.className = ""; strengthBar.style.width = "0%"; strengthText.textContent = "Use 8+ characters with a mix of letters and numbers."; return; }
    const [label, key] = passwordStrength(v);
    strengthBar.className = key;
    strengthBar.style.width = `${Math.min(100, 22 + v.length * 6)}%`;
    strengthText.textContent = `${label} password — ${key === "weak" ? "try 8+ characters with a mix of letters and numbers." : key === "fair" ? "add a number or symbol to strengthen it." : "good to go."}`;
  });

  submit.addEventListener("click", async () => {
    clearErrors();
    const fd = new FormData(form);
    const name = String(fd.get("name") || "").trim();
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    let ok = true;
    if (mode === "signup" && name.length < 2) { setError("name", "Enter your full name (at least 2 characters)."); ok = false; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setError("email", "Enter a valid email address."); ok = false; }
    if (password.length < 8) { setError("password", "Use a password with at least 8 characters."); ok = false; }
    if (!ok) return;
    setBusy(submit, true, mode === "signup" ? "Creating your account…" : "Signing in…");
    try {
      const data = await api(mode === "signup" ? "/auth/signup" : "/auth/login", { method: "POST", auth: false, body: { name, email, password } });
      applySession(data);
      toast(mode === "signup" ? "Account created. Let us set up your plan." : `Welcome back${data?.user?.name ? `, ${String(data.user.name).split(" ")[0]}` : ""}.`, "success");
      navigate(data?.user?.onboarding_complete ? "#/app/home" : "#/onboarding");
    } catch (e) {
      setBusy(submit, false);
      if (e?.fields) Object.entries(e.fields).forEach(([k, v]) => setError(k, String(v)));
      showAlert(escapeHtml(e?.message || (mode === "signup" ? "We could not create your account. Please try again." : "We could not sign you in. Please try again.")));
    }
  });

  googleBtn.addEventListener("click", async () => {
    note.hidden = true; alertBox.hidden = true;
    const config = state.config || await loadConfig();
    if (!config?.google_oauth_configured) return;
    setBusy(googleBtn, true, "Connecting to Google…");
    try {
      const res = await api("/auth/google/url", { auth: false });
      if (!res?.url) throw new Error("Google sign-in URL was not returned.");
      window.location.href = res.url;
    } catch (e) {
      setBusy(googleBtn, false); showAlert(escapeHtml(e.message || "Google sign-in is unavailable right now."));
    }
  });

  page.querySelectorAll("[data-legal]").forEach((b) => b.addEventListener("click", () => openLegal(b.dataset.legal)));
  if (getToken() && !state.user) setToken(null);
  setMode("login");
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

const BUILD_LABELS = { skinny: 'Skinny', slim: 'Slim', athletic: 'Athletic', bodybuilder: 'Muscular', heavier: 'Heavier' };

const BODY_STARTS = [
  { id: 'lean', label: 'Lean', tagline: 'Low fat, lighter frame', summary: 'A lighter frame with little mass to spare. Building strength and adding healthy size is the fastest way to reshape your model.', color: '#7E9A8B' },
  { id: 'average', label: 'Average', tagline: 'Untrained baseline', summary: 'A balanced everyday frame with room to add muscle and tighten up. Consistency will visibly change your shape.', color: '#9A86A8' },
  { id: 'soft', label: 'Soft', tagline: 'Higher body fat', summary: 'Extra softness sits around the waist and chest. Fat loss with muscle retention gives the most dramatic transformation.', color: '#C98A6B' },
  { id: 'muscular', label: 'Muscular', tagline: 'Already training', summary: 'You already carry a strength base. Your evolution refines that foundation toward your peak athletic form.', color: '#B58A4C' },
];

const PATH_META = {
  lean_bulk: {
    icon: 'trendingUp', primary_goal: 'muscle_gain', primaryLabel: 'Muscle Gain', goalGlyph: 'muscular', accent: '#C98A5B',
    label: 'Lean to Bulk', tagline: 'Add size and strength to a lighter frame',
    summary: 'A controlled calorie surplus with progressive lifting adds visible muscle across shoulders, chest and arms.',
    outcomes: ['Higher daily calories and protein', 'Shoulders, chest and arms gain size', 'Model becomes broader and stronger'],
    goalLabel: 'Muscular bulk',
  },
  cut_muscular: {
    icon: 'flame', primary_goal: 'fat_loss', primaryLabel: 'Fat Loss', goalGlyph: 'muscular', accent: '#C97A5A',
    label: 'Bulk to Muscular', tagline: 'Strip body fat and reveal the muscle underneath',
    summary: 'A steady calorie deficit with high protein burns fat while protecting muscle, revealing a leaner, defined frame.',
    outcomes: ['Moderate calorie deficit', 'Body fat drops and the waist narrows', 'Model becomes leaner and more defined'],
    goalLabel: 'Lean and defined',
  },
  recomp: {
    icon: 'refresh', primary_goal: 'healthy_tracking', primaryLabel: 'Healthy Tracking', goalGlyph: 'athletic', accent: '#7E9A74',
    label: 'Recomposition', tagline: 'Swap fat for muscle at a steady weight',
    summary: 'Eat near maintenance, train consistently and let your body slowly trade fat for lean muscle.',
    outcomes: ['Calories around maintenance', 'Muscle rises while fat falls', 'Model tightens and tones up'],
    goalLabel: 'Toned and balanced',
  },
  stay_fit: {
    icon: 'heart', primary_goal: 'healthy_tracking', primaryLabel: 'Healthy Tracking', goalGlyph: 'athletic', accent: '#8A7AA6',
    label: 'Fitness Tracking', tagline: 'Track, maintain and keep your athletic edge',
    summary: 'Focus on movement, balanced nutrition and consistency to hold a healthy, fit physique at its best.',
    outcomes: ['Balanced maintenance nutrition', 'Daily movement and training consistency', 'Model stays lean, athletic and energised'],
    goalLabel: 'Healthy and athletic',
  },
};
const TIER_LADDER = [['bronze', 'Bronze', 0], ['silver', 'Silver', 250], ['gold', 'Gold', 600], ['platinum', 'Platinum', 1050], ['diamond', 'Diamond', 1550]];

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
    body_fat_pct: initial.body_fat_pct ?? '',
    body_start: initial.body_start || '',
    body_path: initial.body_path || '',
    units: initial.units || 'metric',
    target_weight_kg: initial.target_weight_kg || null,
    activity_level: initial.activity_level || 'moderately_active',
    workout_experience: initial.workout_experience || 'beginner',
    training_frequency: initial.training_frequency || 4,
    preferred_workout_time: initial.preferred_workout_time || 'evening',
    primary_goal: initial.primary_goal || '',
    step_goal: initial.step_goal || 8000,
    water_goal_ml: initial.water_goal_ml || 2500,
    calorie_intake: initial.calorie_intake || '',
    maintenance_calories: initial.maintenance_calories || '',
    calorie_target: initial.calorie_target || '',
  };
  let step = 1;
  let previewMode = 'start';
  let autoCalories = !(initial.calorie_intake && initial.maintenance_calories && initial.calorie_target);
  let avatarFile = null;
  let avatarPreview = user.avatar_url || null;
  let preview3d = null;
  let preview3dHost = null;
  let disposed = false;
  let formAlert = '';
  const isEditMode = Boolean(ctx?.query?.edit === '1' || user.onboarding_complete);

  const isImperial = () => form.units === 'imperial';
  const weightLabel = () => (isImperial() ? 'lb' : 'kg');
  const heightLabel = () => (isImperial() ? 'in' : 'cm');
  const dispWeight = (kg) => (kg == null || kg === '' ? '' : (Number(isImperial() ? toDisplayWeight(kg) : kg)).toFixed(1).replace(/\.0$/, ''));
  const dispHeight = (cm) => (cm == null || cm === '' ? '' : (Number(isImperial() ? cm / 2.54 : cm)).toFixed(1).replace(/\.0$/, ''));
  const ageNumber = () => {
    if (form.age !== '' && form.age != null) return Number(form.age);
    if (form.date_of_birth) {
      const d = new Date(form.date_of_birth);
      if (!Number.isNaN(d.getTime())) {
        const t = new Date(); let a = t.getFullYear() - d.getFullYear();
        const m = t.getMonth() - d.getMonth();
        if (m < 0 || (m === 0 && t.getDate() < d.getDate())) a--;
        return a;
      }
    }
    return 30;
  };
  const modelGender = () => form.gender || 'prefer_not_to_say';
  const bodyFatValue = () => (form.body_fat_pct === '' || form.body_fat_pct == null ? null : Number(form.body_fat_pct));
  const measure = () => ({
    gender: modelGender(),
    heightCm: form.height_cm || (form.gender === 'female' ? 165 : 175),
    weightKg: form.current_weight_kg || (form.gender === 'female' ? 60 : 74),
    age: ageNumber(),
    bodyFatPct: bodyFatValue(),
    targetWeightKg: form.target_weight_kg || null,
  });

  function baseComp() {
    return estimateComposition({ ...measure(), goal: form.primary_goal || 'healthy_tracking' });
  }

  function detectBodyStart() {
    const comp = baseComp();
    const bf = comp.body_fat_pct; const bmi = comp.bmi; const build = comp.build;
    const bfHigh = comp.sex === 'female' ? 31 : comp.sex === 'neutral' ? 27.5 : 24;
    if (build === 'bodybuilder' || (form.workout_experience === 'advanced' && bmi >= 22)) return 'muscular';
    if (build === 'heavier' || (bf != null && bf >= bfHigh) || bmi >= 27) return 'soft';
    if (build === 'skinny' || build === 'slim' || bmi < 21.5) return 'lean';
    return 'average';
  }
  const activeBodyStart = () => (BODY_STARTS.some((s) => s.id === form.body_start) ? form.body_start : detectBodyStart());

  function recommendedPath(bodyStart = activeBodyStart()) {
    const goal = form.primary_goal || 'healthy_tracking';
    if (bodyStart === 'muscular') return goal === 'fat_loss' ? 'recomp' : 'stay_fit';
    if (bodyStart === 'soft') return (goal === 'fat_loss' || goal === 'muscle_gain') ? 'cut_muscular' : 'recomp';
    if (bodyStart === 'lean') return goal === 'muscle_gain' ? 'lean_bulk' : 'recomp';
    if (goal === 'muscle_gain') return 'lean_bulk';
    if (goal === 'fat_loss') return 'cut_muscular';
    return 'recomp';
  }
  const activeBodyPath = () => (PATH_META[form.body_path] ? form.body_path : recommendedPath());

  function startTier() {
    const start = activeBodyStart();
    const base = { lean: 0, average: 50, soft: 0, muscular: 250 }[start] || 0;
    const exp = { beginner: 0, intermediate: 100, advanced: 250 }[form.workout_experience] || 0;
    const act = { very_active: 50, athlete: 100 }[form.activity_level] || 0;
    const freq = Number(form.training_frequency) >= 5 ? 50 : 0;
    const xp = Math.min(600, base + exp + act + freq);
    let tier = TIER_LADDER[0];
    let idx = 0;
    TIER_LADDER.forEach((t, i) => { if (xp >= t[2]) { tier = t; idx = i; } });
    return { xp, id: tier[0], label: tier[1], index: idx };
  }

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
    return {
      ...est,
      maintenance: Number(form.maintenance_calories) || est.maintenance,
      target: Number(form.calorie_target) || est.target,
      protein: Math.round((Number(form.current_weight_kg) || 70) * ((form.primary_goal || 'healthy_tracking') === 'healthy_tracking' ? 1.4 : 1.8)),
    };
  };

  function validateStep(s) {
    const errors = {};
    if (s === 1) {
      if (!form.full_name.trim() || form.full_name.trim().length < 2) errors.full_name = 'Enter your full name (at least 2 characters).';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
      if (form.mobile && form.mobile.replace(/\D/g, '').length > 0 && form.mobile.replace(/\D/g, '').length < 7) errors.mobile = 'Enter a valid phone number or leave it blank.';
      if (!GENDERS.some(([v]) => v === form.gender)) errors.gender = 'Choose an option so your 3D model matches you.';
      if (!(form.height_cm >= 100 && form.height_cm <= 250)) errors.height_cm = `Enter a height between ${isImperial() ? '39 and 98 in' : '100 and 250 cm'}.`;
      if (!(form.current_weight_kg >= 30 && form.current_weight_kg <= 350)) errors.current_weight_kg = `Enter a weight between ${isImperial() ? '66 and 772 lb' : '30 and 350 kg'}.`;
      if (!form.date_of_birth && (form.age === '' || form.age == null)) errors.age = 'Enter your age or date of birth.';
      else { const a = ageNumber(); if (!(a >= 13 && a <= 100)) errors.age = 'Age must be between 13 and 100.'; }
      if (form.date_of_birth && form.date_of_birth >= todayISO()) errors.date_of_birth = 'Date of birth must be in the past.';
      if (form.body_fat_pct !== '' && form.body_fat_pct != null && !(Number(form.body_fat_pct) >= 3 && Number(form.body_fat_pct) <= 70)) errors.body_fat_pct = 'Body fat percentage must be between 3 and 70.';
      if (!BODY_STARTS.some((s) => s.id === activeBodyStart())) errors.body_start = 'Choose your starting body structure.';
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
    if (s === 3 && !PATH_META[activeBodyPath()]) errors.body_path = 'Choose the goal path you want your 3D model to evolve toward.';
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
    return `<div class="ob-progress">
      <div class="ob-steps" role="list" aria-label="Onboarding steps">
        ${[1, 2, 3].map((n) => `<div class="ob-step ${n === step ? 'active' : n < step ? 'done' : ''}" role="listitem">
          <span class="ob-step-dot">${n < step ? icon('check', 13) : n}</span>
          <span class="ob-step-label">${['About you', 'Routine', 'Goal'][n - 1]}</span>
        </div>${n < 3 ? '<span class="ob-step-line"></span>' : ''}`).join('')}
      </div>
      <span class="ob-count">Step ${step} of 3</span>
    </div>`;
  }

  function currentComp() {
    return estimateComposition({
      ...measure(),
      goal: form.primary_goal || 'healthy_tracking',
      bodyStart: activeBodyStart(),
      bodyPath: activeBodyPath(),
    });
  }

  function avatarParams() {
    const comp = currentComp();
    const m = measure();
    if (previewMode === 'goal') {
      const proj = comp.goal_projection;
      return {
        gender: modelGender(),
        heightCm: m.heightCm,
        weightKg: proj.weight_kg,
        bodyFatPct: proj.body_fat_pct,
        muscleMassPct: proj.muscle_mass_pct,
        age: m.age,
        build: proj.build || 'athletic',
        goal: form.primary_goal || 'healthy_tracking',
        targetWeightKg: form.target_weight_kg || null,
        tier: 'diamond',
        layer: 'surface',
        autoRotate: true,
      };
    }
    const st = startTier();
    return {
      gender: modelGender(),
      heightCm: m.heightCm,
      weightKg: m.weightKg,
      bodyFatPct: comp.body_fat_pct,
      muscleMassPct: comp.muscle_mass_pct,
      age: m.age,
      build: comp.build || 'athletic',
      goal: form.primary_goal || 'healthy_tracking',
      targetWeightKg: form.target_weight_kg || null,
      tier: st.id,
      layer: 'surface',
      autoRotate: true,
    };
  }

  function syncPreview3D() {
    const host = page.querySelector('#ob-3d-host');
    if (!host) return;
    if (preview3d && preview3dHost === host) {
      preview3d.update(avatarParams());
      return;
    }
    if (preview3d) { preview3d.dispose(); preview3d = null; }
    preview3dHost = host;
    mountMiniAvatar3D(host, avatarParams()).then((ctrl) => {
      if (disposed || host !== preview3dHost || !host.isConnected) { ctrl?.dispose?.(); return; }
      preview3d = ctrl;
    });
  }

  function previewListHtml() {
    const d = derived();
    const comp = currentComp();
    const proj = comp.goal_projection;
    const startMeta = BODY_STARTS.find((s) => s.id === activeBodyStart()) || BODY_STARTS[1];
    const effectiveBf = comp.body_fat_pct;
    const effectiveMm = comp.muscle_mass_pct;
    const effectiveBuild = comp.build || 'athletic';
    return `
      <div><dt>Starting structure <em class="ob-auto-tag">${form.body_start ? 'chosen' : 'auto'}</em></dt><dd>${escapeHtml(startMeta.label)}</dd></div>
      <div><dt>Starting body fat</dt><dd>${effectiveBf != null ? `${effectiveBf}%` : '—'}</dd></div>
      <div><dt>Muscle mass</dt><dd>${effectiveMm != null ? `${effectiveMm}%` : '—'}${comp.muscle_mass_kg != null ? ` · ${comp.muscle_mass_kg} kg` : ''}</dd></div>
      <div><dt>3D body build</dt><dd>${escapeHtml(BUILD_LABELS[effectiveBuild] || effectiveBuild)}</dd></div>
      <div class="ob-goal-row"><dt>Diamond goal shape</dt><dd>${proj.body_fat_pct}% BF · ${proj.muscle_mass_pct}% muscle</dd></div>
      <div><dt>BMI</dt><dd>${comp.bmi != null ? `${comp.bmi}` : '—'}</dd></div>
      <div><dt>Daily calorie target</dt><dd>${form.calorie_target ? `${Number(form.calorie_target).toLocaleString()} kcal` : '—'}</dd></div>
      <div><dt>Protein target</dt><dd>${form.current_weight_kg ? `${d.protein} g` : '—'}</dd></div>`;
  }

  function previewMarkup() {
    const st = startTier();
    const startMeta = BODY_STARTS.find((s) => s.id === activeBodyStart()) || BODY_STARTS[1];
    const path = PATH_META[activeBodyPath()];
    const goalMode = previewMode === 'goal';
    return `<aside class="ob-preview card">
      <div class="ob-preview-head">
        <span class="eyebrow">Live 3D Model</span>
        <span class="chip ob-auto-chip">${icon('sparkles', 12)} Auto-derived</span>
      </div>
      <div class="ob-preview-modes" role="group" aria-label="3D preview mode">
        <button type="button" class="ob-mode-btn ${goalMode ? '' : 'active'}" data-preview-mode="start" aria-pressed="${goalMode ? 'false' : 'true'}">${icon('body', 13)} Starting form</button>
        <button type="button" class="ob-mode-btn ${goalMode ? 'active' : ''}" data-preview-mode="goal" aria-pressed="${goalMode ? 'true' : 'false'}">${icon('sparkles', 13)} Goal reference</button>
      </div>
      <div class="ob-3d-stage" id="ob-3d-host"></div>
      <p class="ob-stage-hint" id="ob-stage-hint">${icon('rotate', 13)} ${goalMode ? `Diamond goal · ${escapeHtml(path.goalLabel)}` : 'Drag to rotate 360° · updates live as you type'}</p>
      <div class="ob-person">
        ${avatarPreview ? `<span class="avatar ob-avatar"><img src="${escapeHtml(avatarPreview)}" alt=""></span>` : `<span class="avatar ob-avatar">${escapeHtml(initialsOf(form.full_name || 'Meta Fit'))}</span>`}
        <div class="ob-person-copy"><strong>${escapeHtml(form.full_name || 'Your profile')}</strong><small>${escapeHtml(user.email || form.email || '')}</small></div>
        <span class="ob-tier-starter ${goalMode ? 'goal' : ''}" id="ob-tier-badge">${icon(goalMode ? 'sparkles' : 'award', 13)} ${goalMode ? 'Diamond goal' : `${st.label} start`}</span>
      </div>
      <div class="ob-preview-path">
        <span class="ob-path-glyph start" style="color:${startMeta.color}">${bodyGlyph(activeBodyStart())}</span>
        <span class="ob-path-line">${icon('arrowRight', 14)}</span>
        <span class="ob-path-glyph goal">${bodyGlyph(path.goalGlyph)}</span>
        <div class="ob-path-copy"><small>${form.body_path ? 'Chosen path' : 'Auto-recommended path'}</small><strong>${escapeHtml(path.label)}</strong><span>${icon('target', 11)} Diamond goal: ${escapeHtml(path.goalLabel)}</span></div>
      </div>
      <dl class="ob-preview-list" id="ob-preview-list">${previewListHtml()}</dl>
      <p class="ob-preview-note" id="ob-preview-note">${icon('info', 14)} Your body composition is calculated from your profile. Your 3D figure starts at ${escapeHtml(st.label)} and evolves toward its Diamond goal as you complete workouts and log meals.</p>
    </aside>`;
  }

  function step1Markup() {
    const g = GENDERS.map(([v, l]) => `<option value="${v}" ${form.gender === v ? 'selected' : ''}>${l}</option>`).join('');
    const bodyStart = activeBodyStart();
    const startMeta = BODY_STARTS.find((s) => s.id === bodyStart) || BODY_STARTS[1];
    const startCards = BODY_STARTS.map((s) => `<button type="button" class="ob-start-card ${bodyStart === s.id ? 'selected' : ''}" data-body-start="${s.id}" role="radio" aria-checked="${bodyStart === s.id ? 'true' : 'false'}" style="--start-color:${s.color}">
        <span class="ob-start-glyph">${bodyGlyph(s.id)}</span>
        <span class="ob-start-copy"><strong>${s.label}</strong><small>${s.tagline}</small></span>
        <span class="ob-start-check">${icon('check', 12)}</span>
        ${!form.body_start && bodyStart === s.id ? '<em class="ob-start-auto-tag">Auto</em>' : ''}
      </button>`).join('');
    return `<div class="ob-step-panel">
      <div class="ob-heading">
        <span class="eyebrow">Step 1 · About you</span>
        <h2>Shape your starting 3D model.</h2>
        <p>Just the basics. Your starting body structure is detected from your details, and you can override it. No sliders and no manual tuning.</p>
      </div>

      <div class="ob-form-card">
        <div class="form-grid two">
          <label class="field span-2"><span class="field-label">Full name</span><input class="input" name="full_name" type="text" autocomplete="name" placeholder="Enter your full name" value="${escapeHtml(form.full_name)}" maxlength="80"></label>
          <label class="field"><span class="field-label">Email</span><input class="input" name="email" type="email" autocomplete="email" placeholder="you@example.com" value="${escapeHtml(form.email)}"></label>
          <label class="field"><span class="field-label">Mobile <em class="optional">optional</em></span><input class="input" name="mobile" type="tel" autocomplete="tel" placeholder="+91 98765 43210" value="${escapeHtml(form.mobile || '')}"></label>
          <label class="field span-2"><span class="field-label">Occupation <em class="optional">optional</em></span><input class="input" name="occupation" type="text" placeholder="e.g. Designer, Engineer" value="${escapeHtml(form.occupation || '')}" maxlength="80"></label>
          <label class="field"><span class="field-label">Figure &amp; gender</span><select class="select" name="gender"><option value="">Select…</option>${g}</select></label>
          <label class="field"><span class="field-label">Date of birth <em class="optional">optional</em></span><input class="input" name="date_of_birth" type="date" max="${todayISO()}" value="${escapeHtml(form.date_of_birth || '')}"></label>
          <label class="field"><span class="field-label">Age</span><input class="input" name="age" type="number" inputmode="numeric" min="13" max="100" placeholder="e.g. 26" value="${escapeHtml(String(form.age ?? ''))}"></label>
          <div class="field units-field"><span class="field-label">Unit system</span>
            <div class="segmented" role="group" aria-label="Unit system">
              <button type="button" class="seg-btn ${form.units === 'metric' ? 'active' : ''}" data-units="metric">Metric <small>kg · cm · km</small></button>
              <button type="button" class="seg-btn ${form.units === 'imperial' ? 'active' : ''}" data-units="imperial">Imperial <small>lb · in · mi</small></button>
            </div>
          </div>
          <label class="field"><span class="field-label">Height (${heightLabel()})</span><input class="input" name="height_cm" type="number" inputmode="decimal" step="0.1" min="0" placeholder="${isImperial() ? 'e.g. 70' : 'e.g. 176'}" value="${dispHeight(form.height_cm)}"></label>
          <label class="field"><span class="field-label">Current weight (${weightLabel()})</span><input class="input" name="current_weight_kg" type="number" inputmode="decimal" step="0.1" min="0" placeholder="${isImperial() ? 'e.g. 165' : 'e.g. 74'}" value="${dispWeight(form.current_weight_kg)}"></label>
          <label class="field"><span class="field-label">Body fat % <em class="optional">optional · if known</em></span><input class="input" name="body_fat_pct" type="number" inputmode="decimal" step="0.1" min="3" max="70" placeholder="Auto-estimated" value="${escapeHtml(String(form.body_fat_pct ?? ''))}"></label>
          <div class="field ob-bf-hint"><span class="field-label">Why this helps</span><span class="field-hint">${icon('info', 13)} Enter a measured body fat % if you have one. Otherwise we estimate it from height, weight, age and gender.</span></div>
        </div>
      </div>

      <div class="ob-structure" id="ob-structure">
        <div class="ob-structure-head">
          <div class="ob-structure-title"><span class="ob-structure-icon">${icon('body', 17)}</span><div><strong>Starting body structure</strong><span>Auto-detected from your profile. Pick the closest shape if the auto choice does not match you.</span></div></div>
          <button type="button" class="ob-auto-btn ${form.body_start ? '' : 'active'}" id="ob-start-auto">${icon('cpu', 13)} Auto-detect</button>
        </div>
        <div class="ob-start-grid" role="radiogroup" aria-label="Starting body structure">${startCards}</div>
        <p class="ob-structure-note">${icon('info', 13)} <span id="ob-start-summary">${escapeHtml(startMeta.summary)}</span></p>
      </div>

      <div class="ob-auto-strip">
        <span class="ob-auto-icon">${icon('cpu', 17)}</span>
        <div><strong>Calculated automatically</strong><span>Body fat %, muscle mass, build and BMI are derived from your profile — then your 3D model evolves with your tracked records toward its Diamond goal.</span></div>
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
    const dayBtns = [1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" class="ob-day-btn ${Number(form.training_frequency) === n ? 'active' : ''}" data-ob-days="${n}" aria-pressed="${Number(form.training_frequency) === n ? 'true' : 'false'}">${n}</button>`).join('');
    return `<div class="ob-step-panel">
      <div class="ob-heading">
        <span class="eyebrow">Step 2 · Routine &amp; targets</span>
        <h2>Set your training rhythm.</h2>
        <p>Tell us how you train and move. Calorie and protein targets are estimated for you and adjust automatically as your details change.</p>
      </div>

      <div class="ob-form-card">
        <div class="form-grid two">
          <label class="field"><span class="field-label">Target weight (${weightLabel()})</span><input class="input" name="target_weight_kg" type="number" inputmode="decimal" step="0.1" placeholder="${isImperial() ? 'e.g. 160' : 'e.g. 72'}" value="${dispWeight(form.target_weight_kg)}"></label>
          <div class="field">
            <span class="field-label">Training days per week <strong class="ob-val-pill" id="ob-days-lbl">${Number(form.training_frequency) || 4} days</strong></span>
            <div class="ob-day-grid" role="group" aria-label="Training days per week">${dayBtns}</div>
            <span class="field-hint">1–7 days. This becomes your weekly session target and feeds your evolution XP.</span>
          </div>
          <label class="field span-2"><span class="field-label">Daily activity level</span><select class="select" name="activity_level">${act}</select></label>
          <label class="field"><span class="field-label">Workout experience</span><select class="select" name="workout_experience">${exp}</select></label>
          <label class="field"><span class="field-label">Preferred workout time</span><select class="select" name="preferred_workout_time">${times}</select></label>
          <label class="field"><span class="field-label">Daily step goal</span><input class="input" name="step_goal" type="number" inputmode="numeric" min="1000" max="50000" step="500" value="${escapeHtml(String(form.step_goal ?? ''))}"></label>
          <label class="field"><span class="field-label">Daily water goal (ml)</span><input class="input" name="water_goal_ml" type="number" inputmode="numeric" min="500" max="8000" step="100" value="${escapeHtml(String(form.water_goal_ml ?? ''))}"></label>
        </div>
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
    const bodyStart = activeBodyStart();
    const selectedPath = activeBodyPath();
    const recommended = recommendedPath(bodyStart);
    const st = startTier();
    const pathCards = Object.entries(PATH_META).map(([id, p]) => `<label class="path-card ${selectedPath === id ? 'selected' : ''}" style="--path-accent:${p.accent}">
      <input type="radio" name="body_path" value="${id}" ${selectedPath === id ? 'checked' : ''}>
      <span class="path-art" aria-hidden="true">
        <span class="path-glyph start">${bodyGlyph(bodyStart)}</span>
        <span class="path-arrow">${icon('arrowRight', 14)}</span>
        <span class="path-glyph goal">${bodyGlyph(p.goalGlyph)}</span>
        <span class="path-goal-chip">Diamond goal</span>
      </span>
      <span class="path-body">
        <span class="path-top"><span class="path-icon">${icon(p.icon, 18)}</span><strong>${p.label}</strong>${recommended === id ? '<em class="path-rec">Recommended</em>' : ''}</span>
        <small>${p.tagline}</small>
        <p>${p.summary}</p>
        <ul>${p.outcomes.map((o) => `<li>${icon('check', 12)} ${o}</li>`).join('')}</ul>
        <span class="path-focus">${icon('target', 12)} Nutrition focus: ${p.primaryLabel} · Goal shape: ${p.goalLabel}</span>
      </span>
      <span class="goal-check">${icon('check', 14)}</span>
    </label>`).join('');
    const ladder = TIER_LADDER.map(([, label], i) => `<span class="ob-evo-step ${i < st.index ? 'reached' : ''} ${i === st.index ? 'start' : ''}"><i></i>${label}</span>`).join('');
    const selectedMeta = PATH_META[selectedPath];
    return `<div class="ob-step-panel">
      <div class="ob-heading">
        <span class="eyebrow">Step 3 · Goal reference</span>
        <h2>Choose the body you are evolving toward.</h2>
        <p>Each path is a Diamond-tier goal reference. Your starting form, nutrition focus and 3D model update to match the path you pick.</p>
      </div>
      <div class="path-grid" role="radiogroup" aria-label="Goal reference path">${pathCards}</div>
      <div class="ob-summary">
        <div class="ob-summary-head"><strong>Your starting plan</strong><span class="chip chip-apricot">${escapeHtml(selectedMeta.label)} · ${escapeHtml(selectedMeta.primaryLabel)}</span></div>
        <div class="ob-summary-grid">
          <div><small>Daily calories</small><strong>${Number(form.calorie_target || d.target).toLocaleString()} kcal</strong><span>Target</span></div>
          <div><small>Protein</small><strong>${d.protein} g</strong><span>${selectedMeta.primary_goal === 'healthy_tracking' ? '1.4 g/kg' : '1.8 g/kg'} body weight</span></div>
          <div><small>Maintenance</small><strong>${Number(form.maintenance_calories || d.maintenance).toLocaleString()} kcal</strong><span>Estimated</span></div>
          <div><small>Weekly training</small><strong>${form.training_frequency} sessions</strong><span>${String(form.preferred_workout_time || '').replace('_', ' ')}</span></div>
        </div>
        <div class="ob-evo-path" aria-label="Evolution path">${ladder}</div>
        <p class="field-hint">${icon('info', 13)} <span>You start at <strong>${escapeHtml(st.label)}</strong>${st.xp ? ` with a ${st.xp} XP head start from your starting body and training background` : ''}. Completing workouts, logging meals and hitting daily movement evolves your 3D model all the way to Diamond. This is not medical or dietary advice.</span></p>
      </div>
    </div>`;
  }

  function render() {
    const body = step === 1 ? step1Markup() : step === 2 ? step2Markup() : step3Markup();
    page.innerHTML = `<div class="onboarding-screen">
      <header class="ob-top">
        <a class="brand" href="#/onboarding" aria-label="Meta-fit onboarding"><span class="brand-mark">${logoSvg(38)}</span><span class="brand-text"><strong>Meta-fit</strong><small>Profile setup · 3D Evolution</small></span></a>
        <div class="row gap-xs">
          ${isEditMode ? `<a class="btn btn-soft btn-sm" href="#/app/home">${icon('home', 14)} Back to Home</a>` : ''}
          <button class="btn btn-ghost btn-sm" id="ob-logout" type="button">${icon('logout', 15)} Sign out</button>
        </div>
      </header>
      <div class="ob-shell">
        <section class="ob-main card">
          ${progressMarkup()}
          <div class="form-alert" id="ob-alert" role="alert" ${formAlert ? '' : 'hidden'}>${icon('alert', 17)}<span>${escapeHtml(formAlert)}</span></div>
          ${body}
          <div class="ob-actions">
            ${step > 1 ? `<button type="button" class="btn btn-ghost" id="ob-back">${icon('arrowLeft', 16)} Back</button>` : '<span></span>'}
            ${step < 3 ? `<button type="button" class="btn btn-primary btn-lg" id="ob-next">Continue ${icon('arrowRight', 16)}</button>` : `<button type="button" class="btn btn-primary btn-lg" id="ob-save">${icon('sparkles', 17)} Save &amp; enter Meta-fit</button>`}
          </div>
        </section>
        ${previewMarkup()}
      </div>
    </div>`;
    bindStep();
    syncPreview3D();
  }

  function setFormValue(name, raw) {
    if (name === 'height_cm') form.height_cm = raw === '' ? null : (isImperial() ? Number(raw) * 2.54 : Number(raw));
    else if (name === 'current_weight_kg') form.current_weight_kg = raw === '' ? null : (isImperial() ? Number(raw) / 2.2046226218 : Number(raw));
    else if (name === 'target_weight_kg') form.target_weight_kg = raw === '' ? null : (isImperial() ? Number(raw) / 2.2046226218 : Number(raw));
    else if (['age', 'body_fat_pct', 'training_frequency', 'step_goal', 'water_goal_ml', 'calorie_intake', 'maintenance_calories', 'calorie_target'].includes(name)) form[name] = raw === '' ? '' : Number(raw);
    else form[name] = raw;
    if (['calorie_intake', 'maintenance_calories', 'calorie_target'].includes(name)) autoCalories = false;
  }

  function bindStep() {
    page.querySelector('#ob-logout')?.addEventListener('click', async () => { const { logout } = await import('./app.js'); logout(); });
    page.querySelectorAll('[data-units]').forEach((b) => b.addEventListener('click', () => {
      if (form.units === b.dataset.units) return;
      form.units = b.dataset.units; render();
    }));
    page.querySelectorAll('[data-body-start]').forEach((btn) => btn.addEventListener('click', () => {
      if (form.body_start === btn.dataset.bodyStart) return;
      form.body_start = btn.dataset.bodyStart;
      render();
    }));
    page.querySelector('#ob-start-auto')?.addEventListener('click', () => {
      if (!form.body_start) return;
      form.body_start = '';
      render();
    });
    page.querySelectorAll('[data-preview-mode]').forEach((btn) => btn.addEventListener('click', () => {
      previewMode = btn.dataset.previewMode === 'goal' ? 'goal' : 'start';
      page.querySelectorAll('[data-preview-mode]').forEach((b) => {
        const on = b.dataset.previewMode === previewMode;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      refreshPreviewForMode();
      syncPreview3D();
    }));
    page.querySelectorAll('[data-ob-days]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const n = Number(btn.dataset.obDays) || 4;
        form.training_frequency = n;
        page.querySelectorAll('[data-ob-days]').forEach((b) => {
          const on = Number(b.dataset.obDays) === n;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const lbl = page.querySelector('#ob-days-lbl'); if (lbl) lbl.textContent = `${n} days`;
        setFieldError(page, 'training_frequency', '');
      });
    });
    page.querySelectorAll('input[name], select[name]').forEach((input) => {
      const evt = input.tagName === 'SELECT' || input.type === 'radio' || input.type === 'date' ? 'change' : 'input';
      input.addEventListener(evt, () => {
        if (input.type === 'radio') {
          if (input.name === 'body_path' && PATH_META[input.value]) {
            form.body_path = input.value;
            form.primary_goal = PATH_META[input.value].primary_goal;
            if (autoCalories) estimateTargets({ write: true });
            render();
            return;
          }
          form[input.name] = input.value; refreshEstimateIfAuto(true); refreshStepState(); return;
        }
        setFormValue(input.name, input.value);
        setFieldError(page, input.name, '');
        if (input.name === 'date_of_birth' && input.value) {
          const dob = new Date(input.value);
          if (!Number.isNaN(dob.getTime())) {
            const t = new Date(); let age = t.getFullYear() - dob.getFullYear();
            const m = t.getMonth() - dob.getMonth();
            if (m < 0 || (m === 0 && t.getDate() < dob.getDate())) age--;
            if (age >= 0 && age < 130) { form.age = age; const ageInput = page.querySelector('[name="age"]'); if (ageInput) ageInput.value = String(age); }
          }
        }
        if (input.name === 'activity_level' || input.name === 'gender') refreshEstimateIfAuto(true);
        updatePreview();
      });
    });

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
      if (!applyErrors(validateStep(step))) return;
      if (step === 1) {
        if (autoCalories) estimateTargets({ write: true });
        step = 2; render(); scrollStep(); return;
      }
      if (step === 2) {
        step = 3; render(); scrollStep();
      }
    });
    page.querySelector('#ob-back')?.addEventListener('click', () => { step = Math.max(1, step - 1); formAlert = ''; render(); scrollStep(); });
    page.querySelector('#ob-save')?.addEventListener('click', save);
  }

  function refreshPreviewForMode() {
    const goalMode = previewMode === 'goal';
    const st = startTier();
    const path = PATH_META[activeBodyPath()];
    const badge = page.querySelector('#ob-tier-badge');
    if (badge) {
      badge.classList.toggle('goal', goalMode);
      badge.innerHTML = `${icon(goalMode ? 'sparkles' : 'award', 13)} ${goalMode ? 'Diamond goal' : `${st.label} start`}`;
    }
    const hint = page.querySelector('#ob-stage-hint');
    if (hint) hint.innerHTML = `${icon('rotate', 13)} ${goalMode ? `Diamond goal · ${escapeHtml(path.goalLabel)}` : 'Drag to rotate 360° · updates live as you type'}`;
  }

  function refreshStructureUi() {
    if (step !== 1) return;
    const start = activeBodyStart();
    const meta = BODY_STARTS.find((s) => s.id === start) || BODY_STARTS[1];
    page.querySelectorAll('[data-body-start]').forEach((btn) => {
      const on = btn.dataset.bodyStart === start;
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      let tag = btn.querySelector('.ob-start-auto-tag');
      if (on && !form.body_start) {
        if (!tag) { tag = document.createElement('em'); tag.className = 'ob-start-auto-tag'; tag.textContent = 'Auto'; btn.appendChild(tag); }
      } else if (tag) tag.remove();
    });
    const sum = page.querySelector('#ob-start-summary');
    if (sum) sum.textContent = meta.summary;
    const autoBtn = page.querySelector('#ob-start-auto');
    if (autoBtn) autoBtn.classList.toggle('active', !form.body_start);
    const pathId = activeBodyPath();
    const path = PATH_META[pathId];
    const st = startTier();
    const startGlyph = page.querySelector('.ob-path-glyph.start');
    if (startGlyph) { startGlyph.innerHTML = bodyGlyph(start); startGlyph.style.color = meta.color; }
    const goalGlyph = page.querySelector('.ob-path-glyph.goal');
    if (goalGlyph) goalGlyph.innerHTML = bodyGlyph(path.goalGlyph);
    const pathCopy = page.querySelector('.ob-path-copy');
    if (pathCopy) pathCopy.innerHTML = `<small>${form.body_path ? 'Chosen path' : 'Auto-recommended path'}</small><strong>${escapeHtml(path.label)}</strong><span>${icon('target', 11)} Diamond goal: ${escapeHtml(path.goalLabel)}</span>`;
    const note = page.querySelector('#ob-preview-note');
    if (note) note.innerHTML = `${icon('info', 14)} Your body composition is calculated from your profile. Your 3D figure starts at ${escapeHtml(st.label)} and evolves toward its Diamond goal as you complete workouts and log meals.`;
    refreshPreviewForMode();
  }

  function refreshStepState() {
    page.querySelectorAll('.path-card').forEach((c) => c.classList.toggle('selected', Boolean(c.querySelector('input')?.checked)));
    const alert = page.querySelector('#ob-alert'); if (alert && formAlert) { alert.hidden = false; alert.querySelector('span').textContent = formAlert; }
    refreshStructureUi();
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
    refreshStructureUi();
    const list = page.querySelector('.ob-preview-list');
    if (list) list.innerHTML = previewListHtml();
    const nameEl = page.querySelector('.ob-person strong');
    if (nameEl) nameEl.textContent = form.full_name || 'Your profile';
    syncPreview3D();
  }
  function scrollStep() { window.scrollTo({ top: 0, behavior: 'smooth' }); }

  async function save() {
    formAlert = '';
    clearFormErrors(page);
    if (!applyErrors(validateStep(3))) return;
    const btn = page.querySelector('#ob-save');
    setBusy(btn, true, 'Building your workspace…');
    const pathId = activeBodyPath();
    const pathMeta = PATH_META[pathId];
    if (autoCalories) estimateTargets({ write: true });
    const payload = {
      full_name: form.full_name.trim(), email: form.email.trim(), mobile: form.mobile?.trim() || null, occupation: form.occupation?.trim() || null,
      date_of_birth: form.date_of_birth || null, age: form.age === '' ? null : Number(form.age), gender: form.gender || null,
      height_cm: Math.round(Number(form.height_cm) * 10) / 10, current_weight_kg: Math.round(Number(form.current_weight_kg) * 10) / 10,
      target_weight_kg: Math.round(Number(form.target_weight_kg) * 10) / 10, units: form.units,
      body_fat_pct: form.body_fat_pct === '' || form.body_fat_pct == null ? null : Number(form.body_fat_pct),
      body_start: activeBodyStart(), body_path: pathId,
      calorie_intake: Number(form.calorie_intake), maintenance_calories: Number(form.maintenance_calories), calorie_target: Number(form.calorie_target),
      activity_level: form.activity_level, workout_experience: form.workout_experience, training_frequency: Number(form.training_frequency),
      preferred_workout_time: form.preferred_workout_time, primary_goal: pathMeta ? pathMeta.primary_goal : form.primary_goal,
      step_goal: Number(form.step_goal), water_goal_ml: Number(form.water_goal_ml),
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
      const step1Fields = ['full_name', 'email', 'mobile', 'height_cm', 'current_weight_kg', 'body_fat_pct', 'body_start', 'age', 'date_of_birth', 'gender'];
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
  return () => {
    disposed = true;
    preview3d?.dispose?.();
    preview3d = null;
    preview3dHost = null;
  };
}
