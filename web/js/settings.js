// Profile & settings: personal details, targets, weight log, preferences, devices, export/delete.
import {
  api, state, escapeHtml, num, todayISO, fmtDate, formatWeight, toDisplayWeight, fromDisplayWeight,
  weightUnit, avatarHtml, openModal, confirmDialog, toast, setBusy, setFieldError, clearFormErrors,
  refreshProfile, logout, getToken, API,
} from './app.js';
import { icon } from './icons.js';
import { compact } from './charts.js';
import { loadingHtml, errorHtml, bindRetry, emptyState, applyAppearance, fmtDateTime, debounce } from './ui.js';

const TABS = [
  { key: 'profile', label: 'Profile', iconName: 'user' },
  { key: 'notifications', label: 'Notifications', iconName: 'bell' },
  { key: 'privacy', label: 'Privacy', iconName: 'shield' },
  { key: 'appearance', label: 'Appearance', iconName: 'sliders' },
  { key: 'devices', label: 'Devices & apps', iconName: 'watch' },
  { key: 'account', label: 'Account & data', iconName: 'lock' },
];

const ACTIVITY_LEVELS = [
  ['sedentary', 'Sedentary — desk-based, little exercise'],
  ['lightly_active', 'Lightly active — light exercise 1–2 days/week'],
  ['moderately_active', 'Moderately active — exercise 3–4 days/week'],
  ['very_active', 'Very active — hard exercise 5–6 days/week'],
  ['athlete', 'Athlete — daily training or physical job'],
];
const EXPERIENCE = [
  ['beginner', 'Beginner — new or returning after a long break'],
  ['intermediate', 'Intermediate — consistent for 6+ months'],
  ['advanced', 'Advanced — structured training for years'],
];
const WORKOUT_TIMES = [
  ['early_morning', 'Early morning (5–8 am)'],
  ['morning', 'Morning (8–11 am)'],
  ['afternoon', 'Afternoon (12–4 pm)'],
  ['evening', 'Evening (5–9 pm)'],
  ['flexible', 'Flexible / varies'],
];
const GENDERS = [['female', 'Female'], ['male', 'Male'], ['non_binary', 'Non-binary'], ['prefer_not_to_say', 'Prefer not to say']];
const GOALS = [
  ['fat_loss', 'Fat Loss — lose fat, protect muscle'],
  ['muscle_gain', 'Muscle Gain — build strength and lean mass'],
  ['healthy_tracking', 'Healthy Tracking — balanced habits'],
];

const NOTIFICATION_ROWS = [
  ['protein_reminder', 'Protein reminders', 'Nudge when protein intake is behind target in the evening.'],
  ['workout_reminder', 'Workout reminders', 'Remind you before planned training sessions.'],
  ['hydration_reminder', 'Hydration reminders', 'Prompts to log water through the day.'],
  ['weekly_report', 'Weekly report', 'A summary of nutrition, training and activity for the week.'],
  ['ai_observations', 'AI observations', 'Surface new patterns once there is enough data.'],
  ['recovery_alert', 'Recovery alerts', 'Flag when training load or resting heart rate suggests an easier day.'],
];
const PRIVACY_ROWS = [
  ['location_permission', 'Location permission', 'Allow route capture for outdoor walks and runs. Off means routes are entered manually.'],
  ['personalization', 'Personalised coaching', 'Use your logged records to tailor targets, observations and suggestions.'],
  ['research_opt_in', 'Research opt-in', 'Allow de-identified, aggregated metrics to support product research.'],
];
const APPEARANCE_ROWS = [
  ['reduce_motion', 'Reduce motion', 'Minimise animations and transitions across the app.'],
  ['compact_mode', 'Compact density', 'Tighten spacing so more information fits on screen.'],
];

const SETTING_LABELS = {
  protein_reminder: 'Protein reminders', workout_reminder: 'Workout reminders', hydration_reminder: 'Hydration reminders',
  weekly_report: 'Weekly report', ai_observations: 'AI observations', recovery_alert: 'Recovery alerts',
  location_permission: 'Location permission', personalization: 'Personalised coaching', research_opt_in: 'Research opt-in',
  reduce_motion: 'Reduce motion', compact_mode: 'Compact density',
};

function sel(name, value, options) {
  return `<select class="select" name="${name}">${options.map(([v, l]) => `<option value="${escapeHtml(v)}" ${String(value) === v ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}</select>`;
}

function toggleRow(group, key, label, desc, checked) {
  return `<div class="setting-row">
    <div class="setting-row-text"><strong>${escapeHtml(label)}</strong><span>${escapeHtml(desc)}</span></div>
    <label class="switch" aria-label="${escapeHtml(label)}">
      <input type="checkbox" data-setting data-group="${group}" data-key="${key}" ${checked ? 'checked' : ''}>
      <span class="switch-track"></span>
    </label>
  </div>`;
}

export async function render(page, ctx) {
  const initialTab = TABS.some((t) => t.key === ctx?.query?.tab) ? ctx.query.tab : 'profile';
  const s = {
    tab: initialTab,
    profile: state.profile || null,
    settings: null,
    weights: null,
    loading: true,
    error: '',
    saving: false,
    tabs: { ...(state.profile ? { profile: state.profile } : {}) },
  };
  page.innerHTML = `<div id="settings-root">${loadingHtml('Loading your profile and settings\u2026')}</div>`;
  const root = page.querySelector('#settings-root');

  async function load(showLoading = true) {
    if (showLoading) { s.loading = true; paint(); }
    try {
      const [profile, settings, weights] = await Promise.all([
        api('/profile'),
        api('/settings'),
        api('/profile/weights?days=180').catch(() => ({ items: [] })),
      ]);
      s.profile = profile; s.settings = settings; s.weights = weights;
      state.profile = profile;
      s.tabs.profile = profile;
      s.error = '';
      applyAppearance(settings.appearance || {});
    } catch (err) {
      s.error = err?.message || 'Unable to load settings.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  async function refreshShell() {
    try {
      const nav = await import('./navigation.js');
      nav.refreshShell('settings', 'Profile & Settings');
    } catch { /* shell refresh is cosmetic */ }
  }

  function setTab(tab) {
    if (!TABS.some((t) => t.key === tab)) return;
    s.tab = tab;
    try { window.history.replaceState(null, '', `#/app/settings${tab === 'profile' ? '' : `?tab=${tab}`}`); } catch { /* ignore */ }
    paint();
  }

  // ------------------------------------------------------------------ profile
  function profileCard() {
    const p = s.profile || {};
    const u = state.user || {};
    const userForAvatar = { name: p.full_name || u.name, avatar_url: u.avatar_url };
    return `<section class="profile-card">
      <span class="profile-avatar-wrap">${avatarHtml(userForAvatar, 74, 'avatar')}</span>
      <div class="profile-card-text">
        <span class="eyebrow" style="color:var(--apricot-soft)">Your profile</span>
        <h3>${escapeHtml(p.full_name || u.name || 'Athlete')}</h3>
        <p>${escapeHtml(p.email || u.email || '')}${p.mobile ? ` \u00b7 ${escapeHtml(p.mobile)}` : ''}</p>
        <div class="chips-wrap" style="margin-top:.55rem">
          <span class="chip">${icon('target', 12)} ${escapeHtml(p.targets?.goal_label || 'Goal')}</span>
          <span class="chip">${icon('flame', 12)} ${num(p.calorie_target)} kcal target</span>
          <span class="chip">${icon('dumbbell', 12)} ${num(p.training_frequency || 0)}\u00d7 / week</span>
          <span class="chip">${icon('footsteps', 12)} ${compact(p.step_goal || 0)} steps</span>
        </div>
      </div>
      <div class="profile-card-actions">
        <input type="file" id="avatar-file" class="sr-only" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Upload profile photo">
        <button class="btn btn-soft btn-sm" type="button" data-avatar-btn>${icon('camera', 15)} Change photo</button>
        <button class="btn btn-plum btn-sm" type="button" data-log-weight>${icon('scale', 15)} Log weigh-in</button>
      </div>
    </section>`;
  }

  function weightsCard() {
    const items = s.weights?.items || [];
    const p = s.profile || {};
    const recent = items.slice(-6).reverse();
    const start = items[0]?.weight_kg;
    const current = p.current_weight_kg;
    const change = start != null && current != null ? current - start : null;
    return `<section class="card chart-card">
      <div class="card-head">
        <div>
          <span class="eyebrow">Body weight</span>
          <h3>Weigh-in history</h3>
          <p class="card-sub">${items.length ? `${items.length} recorded weigh-in${items.length === 1 ? '' : 's'}${change != null ? ` \u00b7 ${change > 0 ? '+' : ''}${num(change, 1)} kg since first log` : ''}.` : 'No weigh-ins recorded yet. Log one to start a trend.'}</p>
        </div>
        <span class="chip chip-plum">${icon('scale', 13)} ${current != null ? formatWeight(current) : '\u2014'}${p.target_weight_kg != null ? ` \u2192 ${formatWeight(p.target_weight_kg)}` : ''}</span>
      </div>
      ${items.length ? `<div class="table-wrap"><table class="data-table numeric-table">
        <thead><tr><th>Date</th><th>Weight</th><th>Change</th><th>Note</th></tr></thead>
        <tbody>${items.slice().reverse().map((w, idx, arr) => {
          const prev = arr[idx + 1];
          const delta = prev && prev.weight_kg != null && w.weight_kg != null ? Number(w.weight_kg) - Number(prev.weight_kg) : null;
          return `<tr>
            <td>${escapeHtml(fmtDate(w.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}</td>
            <td><strong>${formatWeight(w.weight_kg)}</strong></td>
            <td>${delta != null ? `${delta > 0 ? '+' : ''}${num(delta, 1)} kg` : '\u2014'}</td>
            <td>${escapeHtml(w.note || 'Weigh-in')}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>` : emptyState('No weigh-ins yet', 'Log your weight to start a numeric record.', 'scale')}
    </section>`;
  }

  function profileForm() {
    const p = s.profile || {};
    const unit = weightUnit();
    const toDisp = (kg) => (kg == null ? '' : String(Math.round(Number(toDisplayWeight(kg)) * 10) / 10));
    return `<form class="card stack" id="profile-form" novalidate>
      <div class="card-head">
        <div>
          <span class="eyebrow">Details &amp; targets</span>
          <h3>Edit profile</h3>
          <p class="card-sub">Changes update your targets and the coaching indexes across the app.</p>
        </div>
      </div>

      <div class="settings-sub">
        <h3>${icon('user', 17)} Personal</h3>
        <div class="form-grid two">
          <label class="field"><span class="field-label">Full name</span><input class="input" name="full_name" type="text" value="${escapeHtml(p.full_name || '')}" maxlength="120" required></label>
          <label class="field"><span class="field-label">Email</span><input class="input" name="email" type="email" value="${escapeHtml(p.email || '')}" maxlength="160" required></label>
          <label class="field"><span class="field-label">Mobile <span class="optional">optional</span></span><input class="input" name="mobile" type="tel" value="${escapeHtml(p.mobile || '')}" maxlength="40"></label>
          <label class="field"><span class="field-label">Occupation <span class="optional">optional</span></span><input class="input" name="occupation" type="text" value="${escapeHtml(p.occupation || '')}" maxlength="80"></label>
          <label class="field"><span class="field-label">Date of birth</span><input class="input" name="date_of_birth" type="date" value="${escapeHtml(p.date_of_birth || '')}" max="${todayISO()}"></label>
          <label class="field"><span class="field-label">Gender</span>${sel('gender', p.gender || '', [['', 'Not specified'], ...GENDERS])}</label>
        </div>
      </div>

      <div class="settings-sub">
        <h3>${icon('ruler', 17)} Body &amp; units</h3>
        <div class="form-grid three">
          <label class="field"><span class="field-label">Height (cm)</span><input class="input" name="height_cm" type="number" min="100" max="250" step="0.5" value="${p.height_cm ?? ''}" required></label>
          <label class="field"><span class="field-label">Current weight (${unit})</span><input class="input" name="current_weight_kg" type="number" min="${unit === 'lb' ? 66 : 30}" max="${unit === 'lb' ? 770 : 350}" step="0.1" value="${toDisp(p.current_weight_kg)}" required></label>
          <label class="field"><span class="field-label">Target weight (${unit})</span><input class="input" name="target_weight_kg" type="number" min="${unit === 'lb' ? 66 : 30}" max="${unit === 'lb' ? 770 : 350}" step="0.1" value="${toDisp(p.target_weight_kg)}" required></label>
          <label class="field"><span class="field-label">Units</span>${sel('units', p.units || 'metric', [['metric', 'Metric (kg, km, cm)'], ['imperial', 'Imperial (lb, mi, in)']])}</label>
          <label class="field"><span class="field-label">Activity level</span>${sel('activity_level', p.activity_level || 'moderately_active', ACTIVITY_LEVELS)}</label>
          <label class="field"><span class="field-label">Workout experience</span>${sel('workout_experience', p.workout_experience || 'beginner', EXPERIENCE)}</label>
          <label class="field"><span class="field-label">Body fat % <span class="optional">optional, measured</span></span><input class="input" name="body_fat_pct" type="number" min="3" max="70" step="0.1" placeholder="e.g. 18.5" value="${p.body_fat_pct ?? ''}"><span class="field-hint">Leave blank to estimate from BMI, age and sex. Feeds your 3D Evolution model.</span></label>
          <div class="field span-2" style="justify-content:flex-end;display:flex;align-items:flex-end;gap:.5rem;flex-wrap:wrap">
            <a class="btn btn-ai btn-sm" href="#/onboarding?edit=1">${icon('edit', 15)} Edit profile setup</a>
            <a class="btn btn-soft btn-sm" href="#/app/anatomy">${icon('body', 15)} Open 3D Evolution</a>
          </div>
        </div>
        ${p.composition ? `<div class="metric-strip">
          <div><small>Body fat</small><strong>${num(p.composition.body_fat_pct, 1)}%</strong><span>${escapeHtml(p.composition.body_fat_estimated ? 'Estimated' : p.composition.body_fat_category || '')}</span></div>
          <div><small>Fat mass</small><strong>${num(p.composition.fat_mass_kg, 1)} kg</strong></div>
          <div><small>Lean mass</small><strong>${num(p.composition.lean_mass_kg, 1)} kg</strong></div>
          <div><small>BMI</small><strong>${num(p.composition.bmi, 1)}</strong><span>${escapeHtml(p.composition.bmi_category || '')}</span></div>
          <div><small>BMR estimate</small><strong>${num(p.composition.bmr_estimate)} kcal</strong></div>
        </div>` : ''}
      </div>

      <div class="settings-sub">
        <h3>${icon('target', 17)} Goal &amp; daily targets</h3>
        <div class="form-grid three">
          <label class="field span-2"><span class="field-label">Primary goal</span>${sel('primary_goal', p.primary_goal || 'healthy_tracking', GOALS)}</label>
          <label class="field"><span class="field-label">Preferred workout time</span>${sel('preferred_workout_time', p.preferred_workout_time || 'flexible', WORKOUT_TIMES)}</label>
          <label class="field"><span class="field-label">Training days / week</span><input class="input" name="training_frequency" type="number" min="1" max="7" step="1" value="${p.training_frequency ?? 4}" required></label>
          <label class="field"><span class="field-label">Daily calorie target (kcal)</span><input class="input" name="calorie_target" type="number" min="700" max="8000" step="10" value="${p.calorie_target ?? ''}" required></label>
          <label class="field"><span class="field-label">Protein target (g)</span><input class="input" name="protein_target_g" type="number" min="20" max="400" step="1" value="${p.protein_target_g ?? ''}"></label>
          <label class="field"><span class="field-label">Step goal</span><input class="input" name="step_goal" type="number" min="1000" max="50000" step="500" value="${p.step_goal ?? ''}" required></label>
          <label class="field"><span class="field-label">Water goal (ml)</span><input class="input" name="water_goal_ml" type="number" min="500" max="8000" step="100" value="${p.water_goal_ml ?? ''}" required></label>
          <label class="field"><span class="field-label">Weekly workout target</span><input class="input" name="weekly_workout_target" type="number" min="1" max="14" step="1" value="${p.weekly_workout_target ?? p.training_frequency ?? 4}" required></label>
        </div>
        ${p.targets ? `<div class="metric-strip">
          <div><small>Maintenance</small><strong>${num(p.targets.maintenance_calories)} kcal</strong></div>
          <div><small>Carbs target</small><strong>${num(p.targets.carb_target_g)} g</strong></div>
          <div><small>Fat target</small><strong>${num(p.targets.fat_target_g)} g</strong></div>
          <div><small>BMR estimate</small><strong>${num(p.targets.bmr_estimate)} kcal</strong></div>
          <div><small>BMI</small><strong>${num(p.targets.bmi, 1)}</strong></div>
        </div>` : ''}
      </div>

      <div class="form-actions">
        <button class="btn btn-primary" type="submit" data-save-profile>${icon('check', 16)} Save changes</button>
        <span class="tiny muted">Targets recalculate automatically when your goal or weight changes.</span>
      </div>
    </form>`;
  }

  function profilePanel() {
    return `<div class="settings-panel">
      ${profileCard()}
      ${weightsCard()}
      ${profileForm()}
    </div>`;
  }

  // ------------------------------------------------------------ preferences
  function prefPanel(group, title, desc, rows, iconName) {
    const values = s.settings?.[group] || {};
    return `<div class="settings-panel">
      <section class="card stack-sm">
        <div class="card-head">
          <div>
            <span class="eyebrow">Preferences</span>
            <h3>${escapeHtml(title)}</h3>
            <p class="card-sub">${escapeHtml(desc)}</p>
          </div>
          <span class="stat-icon">${icon(iconName, 17)}</span>
        </div>
        <div class="settings-sub">
          ${rows.map(([key, label, d]) => toggleRow(group, key, label, d, Boolean(values[key]))).join('')}
        </div>
        <p class="tiny muted">Preferences are saved to your account as soon as you change them.</p>
      </section>
    </div>`;
  }

  function devicesPanel() {
    const st = s.settings || {};
    const devices = st.devices || [];
    const integ = st.integrations || {};
    const integItems = [
      ['Google sign-in', integ.google_oauth ? 'Configured' : 'Not configured', 'google'],
      ['AI refinement', integ.ai_refinement ? `Active (${integ.ai_provider || 'provider'})` : 'Rules engine only', 'sparkles'],
      ['Route maps', integ.maps ? 'Google Maps configured' : 'Built-in vector route preview', 'mapPin'],
      ['Wearable sync', integ.device_sync ? 'Enabled' : 'Integration point only', 'watch'],
    ];
    return `<div class="settings-panel">
      <section class="card stack-sm">
        <div class="card-head">
          <div>
            <span class="eyebrow">Integrations</span>
            <h3>Connected devices &amp; apps</h3>
            <p class="card-sub">Device sync is opt-in and only imports records you authorise. Until a provider is configured, log records manually or import them.</p>
          </div>
          <span class="stat-icon">${icon('watch', 17)}</span>
        </div>
        <div class="stack-sm">
          ${devices.map((d) => `<div class="device-card">
            <span class="device-icon">${icon('activity', 20)}</span>
            <div class="device-body">
              <strong>${escapeHtml(d.name)} <span class="badge ${d.configured ? 'ok' : 'neutral'}">${escapeHtml(d.platform || '')}</span></strong>
              <p>${escapeHtml(d.description || '')}</p>
              <p class="device-state">${icon(d.configured ? 'checkCircle' : 'info', 13)} ${escapeHtml(d.integration_state || 'Integration ready \u00b7 credentials required')}</p>
              <div class="chips-wrap">${(d.env || []).map((e) => `<code class="chip chip-ghost">${escapeHtml(e)}</code>`).join('')}</div>
              <div data-device-note="${escapeHtml(d.id)}"></div>
            </div>
            <div class="device-actions">
              <span class="badge neutral">${escapeHtml(d.status_label || 'Not connected')}</span>
              <button class="btn btn-soft btn-sm" type="button" data-connect-device="${escapeHtml(d.id)}">${icon('external', 14)} Connect</button>
            </div>
          </div>`).join('') || emptyState('No providers listed', 'Device integrations will appear here when available.', 'watch')}
        </div>
      </section>
      <section class="card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Platform status</span>
            <h3>Current integrations</h3>
            <p class="card-sub">What this deployment can do right now. Unconfigured services never fabricate data.</p>
          </div>
        </div>
        <div class="integration-grid">
          ${integItems.map(([label, value, ic]) => `<div class="integration-tile">${icon(ic, 18)}<div><strong>${escapeHtml(label)}</strong><span>${escapeHtml(value)}</span></div></div>`).join('')}
        </div>
      </section>
    </div>`;
  }

  function accountPanel() {
    const st = s.settings || {};
    const acct = st.account || {};
    const u = state.user || {};
    return `<div class="settings-panel">
      <section class="card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Account</span>
            <h3>Sign-in &amp; membership</h3>
            <p class="card-sub">Your account controls access to this workspace and its stored records.</p>
          </div>
          <span class="stat-icon">${icon('user', 17)}</span>
        </div>
        <div class="list-rows">
          <div class="list-row"><span class="list-row-icon">${icon('user', 16)}</span><div class="list-row-body"><strong>${escapeHtml(acct.name || u.name || 'Athlete')}</strong><small>${escapeHtml(acct.email || u.email || '')}</small></div><span class="badge ok">Personal account</span></div>
          <div class="list-row"><span class="list-row-icon">${icon('shield', 16)}</span><div class="list-row-body"><strong>Authentication</strong><small>${escapeHtml(acct.auth_provider === 'google' ? 'Google account' : 'Email & password')}</small></div><span class="badge neutral">${escapeHtml(acct.auth_provider || 'password')}</span></div>
          <div class="list-row"><span class="list-row-icon">${icon('calendar', 16)}</span><div class="list-row-body"><strong>Member since</strong><small>${escapeHtml(acct.member_since || (acct.created_at ? fmtDate(acct.created_at.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' }) : '\u2014'))}</small></div></div>
        </div>
        <div class="form-actions" style="margin-top:.9rem">
          <button class="btn btn-ghost btn-sm" type="button" data-signout>${icon('logout', 15)} Sign out</button>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <div>
            <span class="eyebrow">Your data</span>
            <h3>Export everything</h3>
            <p class="card-sub">Download a JSON file containing your profile, settings, food logs, water, workouts, activity, routes and weight history.</p>
          </div>
          <span class="stat-icon">${icon('download', 17)}</span>
        </div>
        <div class="row wrap gap-sm">
          <button class="btn btn-primary btn-sm" type="button" data-export>${icon('download', 15)} Export my data (JSON)</button>
          <span class="tiny muted">The download is generated live from records stored on this server.</span>
        </div>
      </section>

      <section class="card account-danger">
        <div class="card-head">
          <div>
            <span class="eyebrow" style="color:var(--bad)">Danger zone</span>
            <h3>Delete account &amp; records</h3>
            <p class="card-sub">Permanently removes your account plus every food log, water entry, workout, activity day, session, route, weight log, profile and setting. This cannot be undone.</p>
          </div>
          <span class="stat-icon" style="background:rgba(168,95,88,.14);color:var(--bad)">${icon('alert', 17)}</span>
        </div>
        <div class="row wrap gap-sm" style="margin-top:.75rem">
          <button class="btn btn-danger btn-sm" type="button" data-delete-account>${icon('trash', 15)} Delete my account</button>
          <span class="tiny muted">Export first if you want to keep a copy of your records.</span>
        </div>
      </section>
    </div>`;
  }

  function panelHtml() {
    if (s.tab === 'profile') return profilePanel();
    if (s.tab === 'notifications') return prefPanel('notifications', 'Notifications', 'Choose which coaching nudges and summaries you want to receive.', NOTIFICATION_ROWS, 'bell');
    if (s.tab === 'privacy') return prefPanel('privacy', 'Privacy & personalisation', 'Control how location, personalisation and research features use your records.', PRIVACY_ROWS, 'shield');
    if (s.tab === 'appearance') return prefPanel('appearance', 'Appearance', 'Tune motion and density for your comfort. Changes apply immediately and are saved to your account.', APPEARANCE_ROWS, 'sliders');
    if (s.tab === 'devices') return devicesPanel();
    return accountPanel();
  }

  function paint() {
    if (!root.isConnected) return;
    if (s.loading && !s.settings) { root.innerHTML = loadingHtml('Loading your profile and settings\u2026'); return; }
    if (s.error && !s.settings) { root.innerHTML = errorHtml(s.error); bindRetry(root, () => load(true)); return; }
    root.innerHTML = `<div class="stack">
      <div class="section-head">
        <div>
          <span class="eyebrow">Profile &amp; Settings</span>
          <h2>Personalise Meta-fit</h2>
          <p class="muted small">Keep your profile accurate so targets, analytics and coaching observations stay grounded in your real data.</p>
        </div>
        <span class="chip chip-plum">${icon('shield', 13)} Private workspace</span>
      </div>
      ${s.error ? `<div class="inline-note danger">${icon('alert', 16)}<div>${escapeHtml(s.error)}</div></div>` : ''}
      <div class="settings-layout">
        <nav class="settings-nav" aria-label="Settings sections">
          ${TABS.map((t) => `<button class="settings-tab ${s.tab === t.key ? 'active' : ''}" type="button" data-tab="${t.key}" aria-current="${s.tab === t.key ? 'page' : 'false'}">${icon(t.iconName, 17)} ${escapeHtml(t.label)}</button>`).join('')}
        </nav>
        ${panelHtml()}
      </div>
    </div>`;
    bind();
  }

  function bind() {
    root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    root.querySelector('[data-avatar-btn]')?.addEventListener('click', () => root.querySelector('#avatar-file')?.click());
    root.querySelector('#avatar-file')?.addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) uploadAvatar(f); });
    root.querySelectorAll('[data-log-weight]').forEach((b) => b.addEventListener('click', () => openWeightModal(b)));
    root.querySelectorAll('[data-setting]').forEach((cb) => cb.addEventListener('change', () => saveSetting(cb)));
    root.querySelectorAll('[data-connect-device]').forEach((b) => b.addEventListener('click', () => connectDevice(b)));
    root.querySelector('[data-export]')?.addEventListener('click', (e) => exportData(e.currentTarget));
    root.querySelector('[data-delete-account]')?.addEventListener('click', deleteAccount);
    root.querySelector('[data-signout]')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Sign out?', message: 'You will need to sign in again to access your workspace.', confirmLabel: 'Sign out', iconName: 'logout' });
      if (ok) logout();
    });
    const form = root.querySelector('#profile-form');
    form?.addEventListener('submit', (e) => { e.preventDefault(); saveProfile(form); });
  }

  async function saveSetting(cb) {
    const group = cb.dataset.group;
    const key = cb.dataset.key;
    const value = cb.checked;
    cb.disabled = true;
    try {
      const res = await api('/settings', { method: 'PUT', body: { [group]: { [key]: value } } });
      s.settings = res;
      if (group === 'appearance') applyAppearance(res.appearance || {});
      toast(`${SETTING_LABELS[key] || 'Setting'} ${value ? 'enabled' : 'disabled'}.`, 'success');
    } catch (err) {
      cb.checked = !value;
      toast(err?.message || 'Could not save that preference.', 'error');
    } finally {
      cb.disabled = false;
    }
  }

  async function saveProfile(form) {
    clearFormErrors(form);
    const fd = new FormData(form);
    const unit = weightUnit();
    const numField = (name) => { const v = fd.get(name); return v === '' || v == null ? null : Number(v); };
    const errors = [];
    const fullName = String(fd.get('full_name') || '').trim();
    const email = String(fd.get('email') || '').trim();
    if (fullName.length < 2) { setFieldError(form, 'full_name', 'Enter your full name (at least 2 characters).'); errors.push('full_name'); }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setFieldError(form, 'email', 'Enter a valid email address.'); errors.push('email'); }
    const height = numField('height_cm');
    if (height == null || height < 100 || height > 250) { setFieldError(form, 'height_cm', 'Height must be between 100 and 250 cm.'); errors.push('height_cm'); }
    const curDisp = numField('current_weight_kg'); const tgtDisp = numField('target_weight_kg');
    const curKg = curDisp != null ? Number(fromDisplayWeight(curDisp)) : null;
    const tgtKg = tgtDisp != null ? Number(fromDisplayWeight(tgtDisp)) : null;
    if (curKg == null || curKg < 30 || curKg > 350) { setFieldError(form, 'current_weight_kg', `Enter a weight between ${unit === 'lb' ? 66 : 30} and ${unit === 'lb' ? 770 : 350} ${unit}.`); errors.push('current_weight_kg'); }
    if (tgtKg == null || tgtKg < 30 || tgtKg > 350) { setFieldError(form, 'target_weight_kg', `Enter a weight between ${unit === 'lb' ? 66 : 30} and ${unit === 'lb' ? 770 : 350} ${unit}.`); errors.push('target_weight_kg'); }
    if (errors.length) { form.querySelector('.has-error input, .has-error select')?.focus(); return; }

    const payload = {
      full_name: fullName, email,
      mobile: String(fd.get('mobile') || '').trim() || null,
      occupation: String(fd.get('occupation') || '').trim() || null,
      date_of_birth: String(fd.get('date_of_birth') || '') || null,
      gender: String(fd.get('gender') || '') || null,
      height_cm: height, current_weight_kg: Number(curKg.toFixed(2)), target_weight_kg: Number(tgtKg.toFixed(2)),
      body_fat_pct: numField('body_fat_pct'),
      units: String(fd.get('units') || 'metric'),
      activity_level: String(fd.get('activity_level') || 'moderately_active'),
      workout_experience: String(fd.get('workout_experience') || 'beginner'),
      preferred_workout_time: String(fd.get('preferred_workout_time') || 'flexible'),
      primary_goal: String(fd.get('primary_goal') || 'healthy_tracking'),
      training_frequency: Number(fd.get('training_frequency')),
      weekly_workout_target: Number(fd.get('weekly_workout_target')),
      calorie_target: Number(fd.get('calorie_target')),
      step_goal: Number(fd.get('step_goal')),
      water_goal_ml: Number(fd.get('water_goal_ml')),
    };
    const protein = numField('protein_target_g');
    if (protein != null) payload.protein_target_g = protein;

    const btn = form.querySelector('[data-save-profile]');
    setBusy(btn, true, 'Saving\u2026');
    try {
      const updated = await api('/profile', { method: 'PATCH', body: payload });
      s.profile = updated; s.tabs.profile = updated; state.profile = updated;
      state.user = { ...(state.user || {}), name: updated.full_name || state.user?.name, email: updated.email || state.user?.email };
      s.weights = await api('/profile/weights?days=180').catch(() => s.weights);
      toast('Profile updated.');
      paint();
      await refreshShell();
    } catch (err) {
      if (err?.fields && typeof err.fields === 'object') {
        Object.entries(err.fields).forEach(([k, v]) => setFieldError(form, k, String(v)));
        form.querySelector('.has-error input, .has-error select')?.focus();
      }
      toast(err?.message || 'Could not save profile.', 'error');
      setBusy(btn, false);
    }
  }

  async function uploadAvatar(file) {
    if (!file.type.startsWith('image/')) { toast('Choose a JPG, PNG, WEBP or GIF image.', 'warning'); return; }
    const fd = new FormData();
    fd.append('file', file);
    const btn = root.querySelector('[data-avatar-btn]');
    setBusy(btn, true, 'Uploading\u2026');
    try {
      const res = await api('/profile/avatar', { method: 'POST', form: fd });
      state.user = { ...(state.user || {}), avatar_url: res.avatar_url };
      if (state.profile) state.profile.avatar_url = res.avatar_url;
      toast('Profile photo updated.');
      paint();
      await refreshShell();
    } catch (err) {
      toast(err?.message || 'Could not upload photo.', 'error');
      setBusy(btn, false);
    }
  }

  function openWeightModal(trigger) {
    const p = s.profile || {};
    const unit = weightUnit();
    const curDisp = p.current_weight_kg != null ? Math.round(Number(toDisplayWeight(p.current_weight_kg)) * 10) / 10 : '';
    const modal = openModal({
      title: 'Log weigh-in',
      subtitle: 'Record your weight for a day. This updates your trend and coaching indexes.',
      size: 'modal-sm',
      body: `<form class="stack-sm" id="weight-form" novalidate>
        <label class="field"><span class="field-label">Weight (${unit})</span><input class="input" name="weight" type="number" min="1" max="1400" step="0.1" value="${curDisp}" required autofocus></label>
        <label class="field"><span class="field-label">Date</span><input class="input" name="date" type="date" value="${todayISO()}" max="${todayISO()}" required></label>
        <label class="field"><span class="field-label">Note <span class="optional">optional</span></span><input class="input" name="note" type="text" maxlength="160" placeholder="e.g. morning, after rest day"></label>
      </form>`,
      footer: `<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button><button class="btn btn-primary" type="submit" form="weight-form" data-save-weight>${icon('check', 15)} Save weigh-in</button>`,
    });
    const form = modal.body.querySelector('#weight-form');
    const btn = modal.footer.querySelector('[data-save-weight]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); clearFormErrors(form);
      const fd = new FormData(form);
      const disp = Number(fd.get('weight'));
      const date = String(fd.get('date') || '');
      if (!Number.isFinite(disp) || disp <= 0 || disp > 1400) { setFieldError(form, 'weight', 'Enter a valid weight.'); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setFieldError(form, 'date', 'Choose a date.'); return; }
      if (date > todayISO()) { setFieldError(form, 'date', 'Weigh-ins cannot be in the future.'); return; }
      const kg = Number(fromDisplayWeight(disp));
      if (kg <= 20 || kg >= 400) { setFieldError(form, 'weight', `Weight must be between ${unit === 'lb' ? 66 : 30} and ${unit === 'lb' ? 770 : 350} ${unit}.`); return; }
      setBusy(btn, true, 'Saving\u2026');
      try {
        await api('/profile/weight', { method: 'POST', body: { weight_kg: Number(kg.toFixed(2)), date, note: String(fd.get('note') || '').trim() || null } });
        modal.close(true);
        toast('Weigh-in saved.');
        s.loading = false;
        await load(false);
      } catch (err) {
        toast(err?.message || 'Could not save weigh-in.', 'error');
        setBusy(btn, false);
      }
    });
  }

  async function connectDevice(btn) {
    const id = btn.dataset.connectDevice;
    const noteEl = root.querySelector(`[data-device-note="${CSS.escape(id)}"]`);
    setBusy(btn, true, 'Connecting\u2026');
    try {
      await api(`/settings/devices/${encodeURIComponent(id)}/connect`, { method: 'POST', body: {} });
      toast('Device connected.');
      await load(false);
    } catch (err) {
      const msg = err?.message || 'Device sync is not enabled on this server yet.';
      if (noteEl) noteEl.innerHTML = `<div class="inline-note warm" style="margin-top:.5rem">${icon('info', 15)}<div>${escapeHtml(msg)}</div></div>`;
      toast(msg, 'error');
      setBusy(btn, false);
    }
  }

  async function exportData(btn) {
    setBusy(btn, true, 'Preparing\u2026');
    try {
      const token = getToken();
      const res = await fetch(`${API}/settings/export`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: 'include' });
      if (!res.ok) {
        let msg = 'Could not export your data.';
        try { const j = await res.json(); msg = j?.detail?.message || j?.detail || msg; } catch { /* ignore */ }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const match = /filename="?([^";]+)"?/i.exec(cd);
      const filename = match?.[1] || `metafit-export-${todayISO()}.json`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Export downloaded.');
    } catch (err) {
      toast(err?.message || 'Could not export your data.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  async function deleteAccount() {
    const ok = await confirmDialog({
      title: 'Delete your account permanently?',
      message: 'This erases your profile, settings, nutrition logs, water, workouts, activity days, sessions, routes and weight history from this server. It cannot be undone.',
      confirmLabel: 'Delete account forever',
      tone: 'danger',
      requireText: 'DELETE',
      iconName: 'trash',
    });
    if (!ok) return;
    try {
      await api('/settings/account', { method: 'DELETE', body: { confirm: 'DELETE' } });
      toast('Account and records deleted.', 'info');
      await logout();
    } catch (err) {
      toast(err?.message || 'Could not delete the account.', 'error');
    }
  }

  await load(true);
  return () => {};
}
