// Body anatomy: real-time 360° interactive 3D virtual avatar (no static photos).
// Supports Male & Female comparison, Current vs Goal comparison, live parametric morphing
// (height, weight, body fat %, muscle mass %, age, build), auto body-fat/muscle estimator
// + US Navy tape calculator, 3D tape measurement guides, 8 anatomical layers,
// and live reactive workout session completion connectivity.
import { api, state, escapeHtml, num, fmtDate, toast, setBusy, todayISO, addDaysISO } from './app.js';
import { icon } from './icons.js';
import { loadingHtml, errorHtml, bindRetry, emptyState, debounce } from './ui.js';
import { mixColor, heatPalette, detailPanelHtml } from './anatomyui.js';
import { createAnatomyViewer } from './anatomyviewer.js';
import { BUILD_PRESETS, estimateComposition, estimateUsNavyBodyFat } from './anatomy3d.js';
import { TURNAROUND_ANGLES, ANGLE_LABELS, normalizeAngle } from './anatomyfigure.js';

const PREFS_KEY = 'mf_anatomy_3d_prefs_v1';

const LAYERS = [
  { key: 'muscles', label: 'Muscles', iconName: 'body' },
  { key: 'surface', label: 'My avatar', iconName: 'user' },
  { key: 'composition', label: 'Body fat', iconName: 'scale' },
  { key: 'build', label: 'Build', iconName: 'dumbbell' },
  { key: 'core', label: 'Deep core', iconName: 'layers' },
  { key: 'tendons', label: 'Tendons', iconName: 'pulse' },
  { key: 'skeleton', label: 'Skeleton', iconName: 'grid' },
  { key: 'age', label: 'Age', iconName: 'history' },
];

const LAYER_NOTES = {
  muscles: 'Interactive 3D musculature — drag 360°, hover or click any muscle to inspect training load & recovery',
  surface: 'Sculpted 3D virtual body matched to your height, weight, body fat % & muscle %',
  composition: 'Translucent subcutaneous fat shell over lean muscle core — drag the Body Fat % slider to see changes live',
  build: 'Live 3D somatotype morphing across Skinny, Slim, Athletic, Muscular & Heavier frames',
  core: 'Translucent shell exposing 3D ribcage, spine, pelvis & deep core stabilisers',
  tendons: 'Highlights aponeuroses, linea alba, IT bands, patellar & Achilles tendons in ivory',
  skeleton: 'Full articulated 3D skeletal reference inside a ghost silhouette',
  age: 'Subtle posture & body distribution preview across age decades (20s–60s)',
};

const AGE_DECADES = [20, 30, 40, 50, 60];
const FAT_PRESETS = {
  male: [8, 12, 16, 20, 25, 32],
  female: [15, 20, 24, 28, 33, 38],
};

function readPrefs() {
  try { const raw = localStorage.getItem(PREFS_KEY); return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
function savePrefs(s) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      layer: s.layer, build: s.build, compareMode: s.compareMode,
      showGuides: s.showGuides, showFatShell: s.showFatShell, autoRotate: s.autoRotate,
    }));
  } catch { /* ignore */ }
}

export async function render(page, ctx) {
  const saved = readPrefs();
  const s = {
    anat: null, analytics: null, profile: null, composition: null, workouts: [],
    loading: true, error: '',
    compareMode: ['single', 'compare_sex', 'compare_goal'].includes(saved.compareMode) ? saved.compareMode : 'single',
    gender: 'male',
    angle: 0,
    liveDeg: 0,
    layer: LAYERS.some((l) => l.key === saved.layer) ? saved.layer : 'muscles',
    heatMode: 'load',
    build: BUILD_PRESETS[saved.build] ? saved.build : 'athletic',
    ageBand: null,
    showGuides: Boolean(saved.showGuides),
    showFatShell: Boolean(saved.showFatShell),
    autoRotate: Boolean(saved.autoRotate),
    region: 'all', query: '', selectedId: null, detailTab: 'overview',
    detail: null, exercises: [], detailLoading: false, exercisesLoading: false,
    detailCache: new Map(), exerciseCache: new Map(),
    loadMap: new Map(), recMap: new Map(),
    itemsById: new Map(), regionsById: new Map(),
    draft: null, // live slider values before saving
    previewComp: null,
    useAutoFat: true,
    useAutoMuscle: true,
    navyOpen: false,
    navyNeck: 38,
    navyWaist: 84,
    navyHip: 96,
    pendingPulseIds: [],
    lastWorkoutAlert: null,
    disposed: false,
  };

  let viewer = null;
  page.innerHTML = `<div id="anatomy-root"></div>`;
  const root = page.querySelector('#anatomy-root');

  const itemOf = (id) => s.itemsById.get(id) || null;
  const regionName = (id) => s.regionsById.get(id)?.label || id;

  function syncDraftFromProfile(profile) {
    const p = profile || {};
    const c = p.composition || {};
    const g = p.gender === 'female' ? 'female' : 'male';
    s.gender = g;
    s.useAutoFat = p.body_fat_pct == null;
    s.useAutoMuscle = true;
    s.draft = {
      gender: g,
      height_cm: Number(p.height_cm) || (g === 'female' ? 165 : 178),
      weight_kg: Number(p.current_weight_kg) || (g === 'female' ? 60 : 75),
      target_weight_kg: Number(p.target_weight_kg) || (g === 'female' ? 58 : 72),
      age: Number(p.age) || 28,
      primary_goal: p.primary_goal || 'healthy_tracking',
      body_fat_pct: p.body_fat_pct != null ? Number(p.body_fat_pct) : (c.body_fat_pct ?? (g === 'female' ? 24 : 18)),
      muscle_mass_pct: c.muscle_mass_pct ?? (g === 'female' ? 34 : 42),
    };
    s.build = c.build && BUILD_PRESETS[c.build] ? c.build : s.build;
    s.navyNeck = g === 'female' ? 32 : 38;
    s.navyWaist = Math.round(c.estimated_measurements_cm?.waist || (g === 'female' ? 72 : 84));
    s.navyHip = Math.round(c.estimated_measurements_cm?.hips || (g === 'female' ? 96 : 95));
    recalcPreview();
  }

  function recalcPreview() {
    if (!s.draft) return;
    const comp = estimateComposition({
      gender: s.draft.gender,
      heightCm: s.draft.height_cm,
      weightKg: s.draft.weight_kg,
      age: s.draft.age,
      bodyFatPct: s.useAutoFat ? null : s.draft.body_fat_pct,
      musclePctOverride: s.useAutoMuscle ? null : s.draft.muscle_mass_pct,
      goal: s.draft.primary_goal,
      targetWeightKg: s.draft.target_weight_kg,
    });
    if (s.useAutoFat) s.draft.body_fat_pct = comp.body_fat_pct;
    if (s.useAutoMuscle) s.draft.muscle_mass_pct = comp.muscle_mass_pct;
    s.previewComp = comp;
  }

  function buildMaps() {
    const a = s.analytics || {};
    s.loadMap = new Map();
    s.recMap = new Map();
    for (const g of a.muscle_frequency || []) {
      for (const id of g.anatomy_ids || []) {
        const cur = s.loadMap.get(id);
        if (!cur || (g.sets || 0) > (cur.sets || 0)) {
          s.loadMap.set(id, { sets: g.sets || 0, percent: g.percent || 0, last_trained: g.last_trained || null, group: g.group });
        }
      }
    }
    for (const m of a.recovery?.muscles || []) {
      for (const id of m.anatomy_ids || []) {
        const cur = s.recMap.get(id);
        if (!cur || (m.recovery_pct ?? 101) < (cur.recovery_pct ?? 101)) {
          s.recMap.set(id, { recovery_pct: m.recovery_pct ?? null, status: m.status || null, last_trained: m.last_trained || null });
        }
      }
    }
  }

  function heatColor(id) {
    if (s.layer !== 'muscles') return '#C46C5B';
    if (s.heatMode === 'recovery') {
      const r = s.recMap.get(id);
      return r && r.recovery_pct != null ? mixColor('recovery', r.recovery_pct) : mixColor('load', 0);
    }
    const l = s.loadMap.get(id);
    return mixColor('load', l ? l.percent : 0);
  }

  function filteredItems() {
    const items = s.anat?.items || [];
    const q = s.query.trim().toLowerCase();
    return items.filter((m) => {
      if (s.region !== 'all' && m.region !== s.region) return false;
      if (!q) return true;
      return `${m.name} ${m.short_name || ''} ${m.region_label || ''} ${m.primary_function || ''} ${(m.recommended_exercises || []).join(' ')}`.toLowerCase().includes(q);
    });
  }

  function stageStats() {
    const a = s.analytics || {};
    const c = s.previewComp || s.composition || {};
    const groups = a.muscle_frequency || [];
    const hit = groups.filter((g) => (g.sets || 0) > 0).length;
    const summary = a.summary || {};
    const rec = a.recovery || {};
    return [
      { icon: 'scale', tone: 'plum', label: 'Body fat', value: c.body_fat_pct != null ? `${num(c.body_fat_pct, 1)}%` : '—', note: s.useAutoFat ? 'Auto-estimated from height, weight & age' : 'Measured / custom value' },
      { icon: 'dumbbell', tone: 'apricot', label: 'Muscle mass', value: c.muscle_mass_pct != null ? `${num(c.muscle_mass_pct, 1)}%` : '—', note: c.muscle_mass_kg != null ? `${num(c.muscle_mass_kg, 1)} kg skeletal muscle est.` : 'Based on lean body mass' },
      { icon: 'pulse', tone: 'sage', label: 'Groups trained', value: a.has_data ? `${hit}/${groups.length || 12}` : '0', note: a.has_data ? `${num(summary.week_sessions || 0)}/${num(summary.week_target || 4)} this week` : 'Complete a workout to light up 3D model' },
      { icon: 'target', tone: 'rose', label: 'Goal recovery', value: rec.status || 'Ready', note: c.goal_projection ? `Target: ${num(c.goal_projection.weight_kg, 1)} kg · ${num(c.goal_projection.body_fat_pct, 1)}% fat` : 'Set a goal to compare Current vs Goal' },
    ];
  }

  function calloutCard(t) {
    return `<div class="anatomy-callout tone-${t.tone}">
      <div class="ac-top"><small>${escapeHtml(t.label)}</small><span class="ac-icon">${icon(t.icon, 15)}</span></div>
      <strong>${escapeHtml(String(t.value))}</strong>
      <p>${escapeHtml(t.note)}</p>
    </div>`;
  }

  function stageTitleHtml() {
    if (s.compareMode === 'compare_sex') return `Male vs Female<span class="ast-dot">·</span><span class="muted">Live 3D Comparison</span>`;
    if (s.compareMode === 'compare_goal') return `Current vs Goal<span class="ast-dot">·</span><span class="muted">${escapeHtml(s.previewComp?.goal_projection?.label || 'Target Body')}</span>`;
    const gLabel = s.gender === 'female' ? 'Female' : 'Male';
    const layerLabel = LAYERS.find((l) => l.key === s.layer)?.label || 'Muscles';
    return `${gLabel} 3D Avatar<span class="ast-dot">·</span><span class="muted">${escapeHtml(layerLabel)} · ${s.liveDeg}°</span>`;
  }

  function compareOverlayHtml() {
    if (s.compareMode === 'compare_sex') {
      const m = estimateComposition({ gender: 'male', heightCm: s.gender === 'male' ? s.draft.height_cm : 178, weightKg: s.gender === 'male' ? s.draft.weight_kg : 76, age: s.draft.age, bodyFatPct: s.gender === 'male' ? s.draft.body_fat_pct : 16 });
      const f = estimateComposition({ gender: 'female', heightCm: s.gender === 'female' ? s.draft.height_cm : 165, weightKg: s.gender === 'female' ? s.draft.weight_kg : 60, age: s.draft.age, bodyFatPct: s.gender === 'female' ? s.draft.body_fat_pct : 24 });
      return `<div class="anatomy-compare-bar">
        <div class="acb-col"><strong>Male</strong><span>${num(m.height_cm, 0)} cm · ${num(m.weight_kg, 1)} kg · ${num(m.body_fat_pct, 1)}% fat · ${num(m.muscle_mass_pct, 1)}% muscle · BMR ${num(m.bmr_estimate)}</span></div>
        <div class="acb-vs">VS</div>
        <div class="acb-col"><strong>Female</strong><span>${num(f.height_cm, 0)} cm · ${num(f.weight_kg, 1)} kg · ${num(f.body_fat_pct, 1)}% fat · ${num(f.muscle_mass_pct, 1)}% muscle · BMR ${num(f.bmr_estimate)}</span></div>
      </div>`;
    }
    if (s.compareMode === 'compare_goal' && s.previewComp?.goal_projection) {
      const c = s.previewComp;
      const g = c.goal_projection;
      return `<div class="anatomy-compare-bar">
        <div class="acb-col"><strong>Current</strong><span>${num(c.weight_kg, 1)} kg · ${num(c.body_fat_pct, 1)}% fat · ${num(c.muscle_mass_pct, 1)}% muscle</span></div>
        <div class="acb-vs">${icon('arrowRight', 14)}</div>
        <div class="acb-col is-goal"><strong>${escapeHtml(g.label)}</strong><span>${num(g.weight_kg, 1)} kg (${g.delta_weight_kg > 0 ? '+' : ''}${num(g.delta_weight_kg, 1)}) · ${num(g.body_fat_pct, 1)}% fat (${g.delta_bf_pct > 0 ? '+' : ''}${num(g.delta_bf_pct, 1)}) · ${num(g.muscle_mass_pct, 1)}% muscle (${g.delta_muscle_pct > 0 ? '+' : ''}${num(g.delta_muscle_pct, 1)})</span></div>
      </div>`;
    }
    return '';
  }

  function layerSubControlsHtml() {
    if (s.layer === 'build') {
      return `<div class="anatomy-pill-strip" role="group" aria-label="Select body build">
        ${Object.entries(BUILD_PRESETS).map(([k, b]) => `<button class="afb-pill ${s.build === k ? 'active' : ''}" type="button" data-build="${k}"><strong>${escapeHtml(b.label)}</strong><small>${escapeHtml(b.sub)}</small></button>`).join('')}
      </div>`;
    }
    if (s.layer === 'age') {
      return `<div class="anatomy-pill-strip" role="group" aria-label="Select age group">
        ${AGE_DECADES.map((age) => `<button class="afb-pill ${(s.ageBand ?? Math.round((s.draft?.age || 28) / 10) * 10) === age ? 'active' : ''}" type="button" data-age-band="${age}"><strong>${age}s</strong><small>decade</small></button>`).join('')}
      </div>`;
    }
    if (s.layer === 'composition') {
      const presets = FAT_PRESETS[s.gender] || FAT_PRESETS.male;
      return `<div class="anatomy-pill-strip" role="group" aria-label="Preview body fat percent">
        ${presets.map((bf) => `<button class="afb-pill ${Math.round(s.draft?.body_fat_pct || 18) === bf ? 'active' : ''}" type="button" data-fat-preset="${bf}"><strong>${bf}%</strong><small>body fat</small></button>`).join('')}
        <button class="afb-pill ${s.useAutoFat ? 'active' : ''}" type="button" data-auto-fat><strong>Auto</strong><small>from BMI</small></button>
      </div>`;
    }
    return '';
  }

  function builderPanelHtml() {
    const d = s.draft;
    const c = s.previewComp;
    if (!d || !c) return '';
    const m = c.estimated_measurements_cm || {};
    const navyEst = estimateUsNavyBodyFat({ gender: d.gender, heightCm: d.height_cm, neckCm: s.navyNeck, waistCm: s.navyWaist, hipCm: s.navyHip });
    return `<section class="card anatomy-builder-card" id="anatomy-builder-panel">
      <div class="card-head">
        <div>
          <span class="eyebrow">${icon('sliders', 12)} Personal 3D Avatar Setup</span>
          <h3>Customize your body &amp; auto-estimate fat / muscle %</h3>
          <p class="card-sub">Don't know your body fat % or muscle %? Adjust height, weight, age &amp; goal — Meta-fit computes both automatically and morphs your 3D avatar live.</p>
        </div>
        <div class="row wrap gap-xs">
          <button class="btn btn-soft btn-sm" type="button" data-auto-both>${icon('sparkles', 14)} Auto-estimate both</button>
          <button class="btn btn-ghost btn-sm" type="button" data-toggle-navy>${icon('ruler', 14)} Tape calculator</button>
          <button class="btn btn-primary btn-sm" type="button" data-save-avatar>${icon('check', 14)} Save to profile</button>
        </div>
      </div>

      <div class="builder-grid">
        <div class="builder-sliders">
          <label class="slider-field">
            <div class="sf-head"><span>Height</span><strong id="lbl-height">${num(d.height_cm, 0)} cm</strong></div>
            <input type="range" min="135" max="215" step="1" value="${d.height_cm}" data-slider="height_cm">
          </label>
          <label class="slider-field">
            <div class="sf-head"><span>Current weight</span><strong id="lbl-weight">${num(d.weight_kg, 1)} kg</strong></div>
            <input type="range" min="35" max="170" step="0.5" value="${d.weight_kg}" data-slider="weight_kg">
          </label>
          <label class="slider-field">
            <div class="sf-head"><span>Target weight</span><strong id="lbl-target">${num(d.target_weight_kg, 1)} kg</strong></div>
            <input type="range" min="35" max="160" step="0.5" value="${d.target_weight_kg}" data-slider="target_weight_kg">
          </label>
          <label class="slider-field">
            <div class="sf-head"><span>Body fat % <em>${s.useAutoFat ? 'auto' : 'custom'}</em></span><strong id="lbl-bf">${num(c.body_fat_pct, 1)}%</strong></div>
            <input type="range" min="5" max="50" step="0.5" value="${c.body_fat_pct}" data-slider="body_fat_pct">
          </label>
          <label class="slider-field">
            <div class="sf-head"><span>Muscle mass % <em>${s.useAutoMuscle ? 'auto' : 'custom'}</em></span><strong id="lbl-mm">${num(c.muscle_mass_pct, 1)}%</strong></div>
            <input type="range" min="20" max="56" step="0.5" value="${c.muscle_mass_pct}" data-slider="muscle_mass_pct">
          </label>
          <div class="builder-selects">
            <label class="field"><span class="field-label">Age</span><input class="input" type="number" min="13" max="95" value="${d.age}" data-input="age"></label>
            <label class="field"><span class="field-label">Fitness goal</span>
              <select class="select" data-input="primary_goal">
                <option value="fat_loss" ${d.primary_goal === 'fat_loss' ? 'selected' : ''}>Fat Loss</option>
                <option value="muscle_gain" ${d.primary_goal === 'muscle_gain' ? 'selected' : ''}>Muscle Gain</option>
                <option value="healthy_tracking" ${d.primary_goal === 'healthy_tracking' ? 'selected' : ''}>Healthy Balance</option>
              </select>
            </label>
          </div>
        </div>

        <div class="builder-metrics">
          <div class="anatomy-comp-grid builder-comp-grid">
            <div class="comp-metric comp-primary"><small>Body fat</small><strong id="bm-bf">${num(c.body_fat_pct, 1)}%</strong><span>${escapeHtml(s.useAutoFat ? 'Auto (Deurenberg)' : 'Custom / measured')}</span></div>
            <div class="comp-metric comp-primary"><small>Muscle mass</small><strong id="bm-mm">${num(c.muscle_mass_pct, 1)}%</strong><span id="bm-mm-kg">${num(c.muscle_mass_kg, 1)} kg skeletal</span></div>
            <div class="comp-metric"><small>Lean mass</small><strong id="bm-lean">${num(c.lean_mass_kg, 1)} kg</strong><span>muscle, bone, water</span></div>
            <div class="comp-metric"><small>Fat mass</small><strong id="bm-fat">${num(c.fat_mass_kg, 1)} kg</strong><span>stored adipose</span></div>
            <div class="comp-metric"><small>BMI / FFMI</small><strong id="bm-bmi">${num(c.bmi, 1)} / ${num(c.ffmi, 1)}</strong><span id="bm-build">${escapeHtml(c.build)}</span></div>
            <div class="comp-metric"><small>BMR / Water</small><strong id="bm-bmr">${num(c.bmr_estimate)} kcal</strong><span id="bm-water">${num(c.body_water_pct, 1)}% water</span></div>
          </div>

          <div class="meas-box">
            <div class="row between wrap gap-xs">
              <span class="eyebrow">${icon('ruler', 12)} Estimated body measurements (cm)</span>
              <button class="chip ${s.showGuides ? 'chip-plum' : 'chip-ghost'}" type="button" data-toggle-guides>${s.showGuides ? '3D tape guides ON' : 'Show 3D tape guides'}</button>
            </div>
            <div class="meas-grid" id="meas-grid">
              ${[['Shoulders', m.shoulders], ['Chest', m.chest], ['Waist', m.waist], ['Hips', m.hips], ['Bicep', m.bicep], ['Thigh', m.thigh], ['Calf', m.calf], ['Neck', m.neck]].map(([l, v]) => `<div><small>${l}</small><strong>${v != null ? `${num(v, 1)} cm` : '—'}</strong></div>`).join('')}
            </div>
          </div>
        </div>
      </div>

      ${s.navyOpen ? `<div class="navy-panel">
        <div class="row between wrap gap-sm">
          <div><strong>US Navy Tape Body-Fat Estimator</strong><p class="small muted">Use a soft tape measure for a closer estimate without a DEXA scan.</p></div>
          <span class="chip chip-sage" id="navy-result">${navyEst != null ? `Estimated: ${num(navyEst, 1)}%` : 'Enter values'}</span>
        </div>
        <div class="form-grid three" style="margin-top:.65rem">
          <label class="field"><span class="field-label">Neck (cm)</span><input class="input" type="number" step="0.5" min="25" max="60" value="${s.navyNeck}" data-navy="navyNeck"></label>
          <label class="field"><span class="field-label">Waist (cm)</span><input class="input" type="number" step="0.5" min="50" max="160" value="${s.navyWaist}" data-navy="navyWaist"></label>
          ${d.gender === 'female' ? `<label class="field"><span class="field-label">Hip (cm)</span><input class="input" type="number" step="0.5" min="65" max="170" value="${s.navyHip}" data-navy="navyHip"></label>` : `<div></div>`}
        </div>
        <div class="row end gap-xs" style="margin-top:.6rem">
          <button class="btn btn-primary btn-sm" type="button" data-apply-navy>${icon('check', 14)} Apply estimate to 3D model</button>
        </div>
      </div>` : ''}
    </section>`;
  }

  function workoutConnectHtml() {
    const a = s.analytics || {};
    const planned = (s.workouts || []).filter((w) => w.status === 'planned' && w.focus !== 'Rest');
    const completed = (s.workouts || []).filter((w) => w.status === 'completed').slice().reverse().slice(0, 4);
    const freq = (a.muscle_frequency || []).slice(0, 6);
    const sum = a.summary || {};

    return `<section class="card anatomy-workout-card">
      <div class="card-head">
        <div>
          <span class="eyebrow">${icon('zap', 12)} Reactive Workout Connectivity</span>
          <h3>Live session link &amp; goal tracking</h3>
          <p class="card-sub">Complete a workout here or in the Workout Planner — your 3D anatomy pulses immediately, updates load &amp; recovery colours, and tracks weekly goal adherence.</p>
        </div>
        <a class="btn btn-soft btn-sm" href="#/app/workouts">${icon('dumbbell', 14)} Workout Planner</a>
      </div>

      ${s.lastWorkoutAlert ? `<div class="inline-note sage" style="margin-bottom:.75rem">${icon('checkCircle', 16)}<div><strong>${escapeHtml(s.lastWorkoutAlert.title)}</strong><br>${escapeHtml(s.lastWorkoutAlert.text)}</div></div>` : ''}

      <div class="aw-grid">
        <div class="aw-col">
          <span class="eyebrow">Planned sessions (complete to pulse 3D model)</span>
          ${planned.length ? `<div class="list-rows">${planned.slice(0, 4).map((w) => `<div class="list-row">
            <span class="list-row-icon">${icon('dumbbell', 16)}</span>
            <div class="list-row-body"><strong>${escapeHtml(w.name)}</strong><small>${escapeHtml(w.focus)} · ${num(w.duration_min)} min · ${escapeHtml(fmtDate(w.date, { day: 'numeric', month: 'short' }))}</small></div>
            <button class="btn btn-primary btn-xs" type="button" data-quick-complete="${w.id}">${icon('check', 13)} Complete</button>
          </div>`).join('')}</div>` : emptyState('No pending planned workouts', 'Schedule a session in the Workout Planner to trigger live 3D reactions.', 'calendar', `<a class="btn btn-soft btn-xs" href="#/app/workouts">Plan a workout</a>`)}
        </div>

        <div class="aw-col">
          <span class="eyebrow">Goal progress · ${num(sum.week_sessions || 0)} / ${num(sum.week_target || 4)} sessions this week</span>
          <div class="aw-progress-bar"><i style="width:${Math.min(100, ((sum.week_sessions || 0) / Math.max(1, sum.week_target || 4)) * 100)}%"></i></div>
          ${freq.length ? `<div class="chips-wrap" style="margin-top:.65rem">${freq.map((g) => `<button class="chip chip-plum" type="button" data-jump-group="${escapeHtml((g.anatomy_ids || [])[0] || '')}" title="Highlight ${escapeHtml(g.group)} on 3D model">${escapeHtml(g.group)}: <strong>${num(g.sets)} sets</strong></button>`).join('')}</div>` : ''}
          ${completed.length ? `<div class="aw-recent">${completed.map((w) => `<div class="aw-recent-item">${icon('checkCircle', 14)}<span><strong>${escapeHtml(w.name)}</strong> · ${escapeHtml(fmtDate(w.date, { day: 'numeric', month: 'short' }))} (${num(w.total_sets || 0)} sets)</span></div>`).join('')}</div>` : ''}
        </div>
      </div>
    </section>`;
  }

  function stageHtml(stats, hasData) {
    return `<section class="card anatomy-stage-card">
      <div class="anatomy-stage-top">
        <div class="ast-title">
          <span class="eyebrow">Interactive 360° WebGL Virtual Anatomy</span>
          <h3 id="anatomy-view-title">${stageTitleHtml()}</h3>
        </div>
        <div class="anatomy-toolbar">
          <div class="segmented anatomy-seg" role="tablist" aria-label="View mode">
            <button class="seg-btn ${s.compareMode === 'single' ? 'active' : ''}" type="button" data-compare="single">${icon('user', 14)} My 3D</button>
            <button class="seg-btn ${s.compareMode === 'compare_sex' ? 'active' : ''}" type="button" data-compare="compare_sex">${icon('layers', 14)} M vs F</button>
            <button class="seg-btn ${s.compareMode === 'compare_goal' ? 'active' : ''}" type="button" data-compare="compare_goal">${icon('target', 14)} Current vs Goal</button>
          </div>
          <div class="segmented anatomy-seg" role="tablist" aria-label="Body sex template">
            <button class="seg-btn ${s.gender === 'male' ? 'active' : ''}" type="button" data-gender="male">Male</button>
            <button class="seg-btn ${s.gender === 'female' ? 'active' : ''}" type="button" data-gender="female">Female</button>
          </div>
          <button class="tool-btn ${s.showGuides ? 'active' : ''}" type="button" data-toggle-guides title="Toggle 3D measurement tape rings">${icon('ruler', 15)} <span>Tapes</span></button>
          <button class="tool-btn ${s.showFatShell ? 'active' : ''}" type="button" data-toggle-fatshell title="Toggle translucent subcutaneous fat shell">${icon('scale', 15)} <span>Fat layer</span></button>
          <button class="tool-btn ${s.autoRotate ? 'active' : ''}" type="button" data-toggle-auto title="Auto-rotate 360° turntable">${icon('rotate', 15)} <span>360° Spin</span></button>
          <button class="tool-btn" type="button" data-reset title="Reset camera & defaults">${icon('refresh', 15)}</button>
        </div>
      </div>

      ${compareOverlayHtml()}

      <div class="anatomy-stage">
        <div class="anatomy-callouts anatomy-callouts-left">${stats.slice(0, 2).map(calloutCard).join('')}</div>
        <div class="anatomy-canvas-wrap">
          <div class="anatomy-figure-host" id="anatomy-figure-host"></div>
          <div class="anatomy-angle-bar" role="group" aria-label="360 degree camera angles">
            <button class="angle-step-btn" type="button" data-angle-step="-45" aria-label="Rotate left 45°">${icon('chevronLeft', 15)}</button>
            <div class="angle-pills">
              ${TURNAROUND_ANGLES.map((a) => `<button class="angle-pill ${Math.abs(s.angle - a) <= 22 ? 'active' : ''}" type="button" data-angle="${a}" title="${escapeHtml(ANGLE_LABELS[a])}">${a}°</button>`).join('')}
            </div>
            <button class="angle-step-btn" type="button" data-angle-step="45" aria-label="Rotate right 45°">${icon('chevronRight', 15)}</button>
          </div>
          <div class="anatomy-zoom">
            <button type="button" data-zoom="in" aria-label="Zoom in">${icon('plus', 16)}</button>
            <button type="button" data-zoom="out" aria-label="Zoom out">${icon('minus', 16)}</button>
            <button type="button" data-zoom="reset" aria-label="Reset zoom">${icon('maximize', 15)}</button>
          </div>
          ${hasData ? '' : `<div class="anatomy-empty-hint">${icon('info', 14)} <span>Drag freely to inspect in 360° · Complete a workout to light up trained muscles live.</span></div>`}
        </div>
        <div class="anatomy-callouts anatomy-callouts-right">${stats.slice(2).map(calloutCard).join('')}</div>
      </div>

      <div class="anatomy-mobile-stats">${stats.map(calloutCard).join('')}</div>

      <div class="anatomy-layer-bar">
        <div class="segmented anatomy-layer-seg" role="tablist" aria-label="3D anatomy layer">
          ${LAYERS.map((l) => `<button class="seg-btn ${s.layer === l.key ? 'active' : ''}" type="button" data-layer="${l.key}">${icon(l.iconName, 14)} ${l.label}</button>`).join('')}
        </div>
        <div class="segmented anatomy-heat-seg" role="tablist" aria-label="Muscle overlay" ${s.layer !== 'muscles' ? 'hidden' : ''}>
          <button class="seg-btn ${s.heatMode === 'load' ? 'active' : ''}" type="button" data-heat="load">${icon('flame', 14)} Load</button>
          <button class="seg-btn ${s.heatMode === 'recovery' ? 'active' : ''}" type="button" data-heat="recovery">${icon('pulse', 14)} Recovery</button>
        </div>
        <div class="anatomy-legend" aria-hidden="true">
          ${s.layer === 'muscles'
            ? `<span>${s.heatMode === 'recovery' ? 'Needs rest' : 'Untrained'}</span><i style="background:linear-gradient(90deg, ${heatPalette(s.heatMode).join(', ')})"></i><span>${s.heatMode === 'recovery' ? 'Recovered' : 'Peak'}</span>`
            : `<span class="muted small">${escapeHtml(LAYER_NOTES[s.layer] || '')}</span>`}
        </div>
      </div>

      <div id="anatomy-layer-sub">${layerSubControlsHtml()}</div>

      <div class="anatomy-stage-foot">
        <span class="anatomy-hint">Drag to rotate 360° · Scroll/pinch to zoom · Click any 3D muscle · Double-click to reset view</span>
        <span class="anatomy-credit">Real-time procedural 3D WebGL model · Educational estimate, not medical imaging</span>
      </div>
    </section>`;
  }

  function libraryHtml(items) {
    const regions = s.anat?.regions || [];
    const total = s.anat?.total || 0;
    return `<aside class="card anatomy-library">
      <div class="al-head">
        <div><span class="eyebrow">Muscle library</span><h3>Muscles <span class="muted" id="anatomy-count">${items.length}</span></h3></div>
        <span class="stat-icon">${icon('body', 17)}</span>
      </div>
      <label class="field anatomy-search">
        <span class="sr-only">Search muscles</span>
        <input class="input" type="search" placeholder="Search muscles or function…" value="${escapeHtml(s.query)}" data-search autocomplete="off">
      </label>
      <div class="anatomy-region-chips" role="group" aria-label="Filter by region">
        <button class="chip chip-filter ${s.region === 'all' ? 'chip-plum' : 'chip-ghost'}" type="button" data-region-chip="all">All <span>${num(total)}</span></button>
        ${regions.map((r) => `<button class="chip chip-filter ${s.region === r.id ? 'chip-plum' : 'chip-ghost'}" type="button" data-region-chip="${escapeHtml(r.id)}">${escapeHtml(r.label)} <span>${num(r.count || 0)}</span></button>`).join('')}
      </div>
      <div class="anatomy-list" id="anatomy-list" role="list"></div>
    </aside>`;
  }

  function paintList() {
    const list = root.querySelector('#anatomy-list');
    if (!list) return;
    const items = filteredItems();
    const countEl = root.querySelector('#anatomy-count');
    if (countEl) countEl.textContent = String(items.length);
    if (!items.length) { list.innerHTML = emptyState('No muscles match', 'Try a different region or search term.', 'search'); return; }
    list.innerHTML = items.map((m) => {
      const l = s.loadMap.get(m.id);
      const r = s.recMap.get(m.id);
      const tag = s.heatMode === 'recovery' ? (r?.recovery_pct != null ? `${num(r.recovery_pct)}%` : '—') : (l?.sets ? `${num(l.sets)} sets` : '—');
      return `<button class="muscle-row ${m.id === s.selectedId ? 'active' : ''}" type="button" data-muscle="${escapeHtml(m.id)}">
        <span class="muscle-row-dot" style="background:${heatColor(m.id)}"></span>
        <span class="muscle-row-body"><strong>${escapeHtml(m.name)}</strong><small>${escapeHtml(m.region_label || '')} · ${escapeHtml(m.difficulty || 'Reference')}</small></span>
        <span class="muscle-row-tag">${escapeHtml(tag)}</span>
      </button>`;
    }).join('');
  }

  function paintDetail() {
    const el = root.querySelector('#anatomy-detail');
    if (!el) return;
    el.innerHTML = detailPanelHtml({
      item: itemOf(s.selectedId), detail: s.detail, exercises: s.exercises, tab: s.detailTab,
      loading: s.detailLoading, exercisesLoading: s.exercisesLoading,
      loadInfo: s.loadMap.get(s.selectedId), recInfo: s.recMap.get(s.selectedId),
    });
  }

  function updateBuilderReadouts() {
    const c = s.previewComp;
    if (!c) return;
    const setText = (sel, txt) => { const el = root.querySelector(sel); if (el) el.textContent = txt; };
    setText('#lbl-height', `${num(s.draft.height_cm, 0)} cm`);
    setText('#lbl-weight', `${num(s.draft.weight_kg, 1)} kg`);
    setText('#lbl-target', `${num(s.draft.target_weight_kg, 1)} kg`);
    setText('#lbl-bf', `${num(c.body_fat_pct, 1)}%`);
    setText('#lbl-mm', `${num(c.muscle_mass_pct, 1)}%`);
    setText('#bm-bf', `${num(c.body_fat_pct, 1)}%`);
    setText('#bm-mm', `${num(c.muscle_mass_pct, 1)}%`);
    setText('#bm-mm-kg', `${num(c.muscle_mass_kg, 1)} kg skeletal`);
    setText('#bm-lean', `${num(c.lean_mass_kg, 1)} kg`);
    setText('#bm-fat', `${num(c.fat_mass_kg, 1)} kg`);
    setText('#bm-bmi', `${num(c.bmi, 1)} / ${num(c.ffmi, 1)}`);
    setText('#bm-build', c.build);
    setText('#bm-bmr', `${num(c.bmr_estimate)} kcal`);
    setText('#bm-water', `${num(c.body_water_pct, 1)}% water`);
    const mg = root.querySelector('#meas-grid');
    const m = c.estimated_measurements_cm || {};
    if (mg) {
      mg.innerHTML = [['Shoulders', m.shoulders], ['Chest', m.chest], ['Waist', m.waist], ['Hips', m.hips], ['Bicep', m.bicep], ['Thigh', m.thigh], ['Calf', m.calf], ['Neck', m.neck]]
        .map(([l, v]) => `<div><small>${l}</small><strong>${v != null ? `${num(v, 1)} cm` : '—'}</strong></div>`).join('');
    }
    const callouts = root.querySelectorAll('.anatomy-callout');
    if (callouts.length >= 2) {
      const bfVal = callouts[0].querySelector('strong');
      if (bfVal) bfVal.textContent = `${num(c.body_fat_pct, 1)}%`;
      const mmVal = callouts[1].querySelector('strong');
      if (mmVal) mmVal.textContent = `${num(c.muscle_mass_pct, 1)}%`;
    }
    const cmpBar = root.querySelector('.anatomy-compare-bar');
    if (cmpBar) cmpBar.outerHTML = compareOverlayHtml();
  }

  function syncToolbar() {
    root.querySelectorAll('[data-compare]').forEach((b) => b.classList.toggle('active', b.dataset.compare === s.compareMode));
    root.querySelectorAll('[data-gender]').forEach((b) => b.classList.toggle('active', b.dataset.gender === s.gender));
    root.querySelectorAll('[data-layer]').forEach((b) => b.classList.toggle('active', b.dataset.layer === s.layer));
    root.querySelectorAll('[data-heat]').forEach((b) => b.classList.toggle('active', b.dataset.heat === s.heatMode));
    root.querySelector('[data-toggle-guides]')?.classList.toggle('active', s.showGuides);
    root.querySelector('[data-toggle-fatshell]')?.classList.toggle('active', s.showFatShell);
    root.querySelector('[data-toggle-auto]')?.classList.toggle('active', s.autoRotate);
    const heatSeg = root.querySelector('.anatomy-heat-seg');
    if (heatSeg) heatSeg.hidden = s.layer !== 'muscles';
    const title = root.querySelector('#anatomy-view-title');
    if (title) title.innerHTML = stageTitleHtml();
    const sub = root.querySelector('#anatomy-layer-sub');
    if (sub) sub.innerHTML = layerSubControlsHtml();
    const legend = root.querySelector('.anatomy-legend');
    if (legend) {
      legend.innerHTML = s.layer === 'muscles'
        ? `<span>${s.heatMode === 'recovery' ? 'Needs rest' : 'Untrained'}</span><i style="background:linear-gradient(90deg, ${heatPalette(s.heatMode).join(', ')})"></i><span>${s.heatMode === 'recovery' ? 'Recovered' : 'Peak'}</span>`
        : `<span class="muted small">${escapeHtml(LAYER_NOTES[s.layer] || '')}</span>`;
    }
    const oldCmp = root.querySelector('.anatomy-compare-bar');
    const htmlCmp = compareOverlayHtml();
    if (oldCmp && htmlCmp) oldCmp.outerHTML = htmlCmp;
    else if (oldCmp && !htmlCmp) oldCmp.remove();
    else if (!oldCmp && htmlCmp) root.querySelector('.anatomy-stage-top')?.insertAdjacentHTML('afterend', htmlCmp);
  }

  async function selectMuscle(id) {
    const item = itemOf(id);
    if (!item) return;
    if (s.selectedId !== id) s.detailTab = 'overview';
    s.selectedId = id;
    s.detail = s.detailCache.get(id) || null;
    s.exercises = s.exerciseCache.get(id) || [];
    s.detailLoading = !s.detailCache.has(id);
    s.exercisesLoading = !s.exerciseCache.has(id);
    paintList();
    paintDetail();
    viewer?.refresh();
    if (!s.detailLoading && !s.exercisesLoading) return;
    try {
      const [detail, ex] = await Promise.all([
        s.detailCache.has(id) ? Promise.resolve(s.detailCache.get(id)) : api(`/anatomy/muscles/${encodeURIComponent(id)}`),
        s.exerciseCache.has(id) ? Promise.resolve(s.exerciseCache.get(id)) : api(`/exercises?muscle=${encodeURIComponent(id)}`).then((r) => r.items || []).catch(() => []),
      ]);
      s.detailCache.set(id, detail);
      s.exerciseCache.set(id, ex);
    } catch (err) {
      s.detailCache.set(id, { error: err?.message || 'Could not load this muscle.' });
    }
    if (s.disposed || s.selectedId !== id) return;
    s.detail = s.detailCache.get(id);
    s.exercises = s.exerciseCache.get(id) || [];
    s.detailLoading = false;
    s.exercisesLoading = false;
    paintDetail();
  }

  async function saveAvatarToProfile(btn) {
    if (!s.draft) return;
    setBusy(btn, true, 'Saving…');
    try {
      const payload = {
        gender: s.draft.gender,
        height_cm: Math.round(Number(s.draft.height_cm) * 10) / 10,
        current_weight_kg: Math.round(Number(s.draft.weight_kg) * 10) / 10,
        target_weight_kg: Math.round(Number(s.draft.target_weight_kg) * 10) / 10,
        age: Math.round(Number(s.draft.age)),
        primary_goal: s.draft.primary_goal,
        body_fat_pct: s.useAutoFat ? null : Math.round(Number(s.draft.body_fat_pct) * 10) / 10,
      };
      const updated = await api('/profile', { method: 'PATCH', body: payload });
      s.profile = updated;
      s.composition = updated.composition;
      state.profile = updated;
      window.dispatchEvent(new CustomEvent('mf:profile-updated', { detail: updated }));
      toast('3D avatar & body composition saved to your profile.', 'success');
      recalcPreview();
      viewer?.refresh();
      updateBuilderReadouts();
    } catch (err) {
      toast(err?.message || 'Could not save body setup.', 'error');
    } finally {
      setBusy(btn, false);
    }
  }

  async function refreshWorkoutsAndPulse(workoutDetail = null) {
    try {
      const monthStart = `${todayISO().slice(0, 7)}-01`;
      const rangeEnd = addDaysISO(todayISO(), 14);
      const [analytics, monthRes] = await Promise.all([
        api('/workouts/analytics?days=90'),
        api(`/workouts?start=${monthStart}&end=${rangeEnd}`).catch(() => ({ items: [] })),
      ]);
      if (s.disposed) return;
      s.analytics = analytics;
      s.workouts = [...(monthRes.items || [])];
      buildMaps();
      let pulseIds = [];
      if (workoutDetail?.exercises?.length) {
        const groups = new Set(workoutDetail.exercises.map((e) => (e.muscle_group || '').toLowerCase()));
        for (const f of analytics.muscle_frequency || []) {
          if (groups.has((f.group || '').toLowerCase())) pulseIds.push(...(f.anatomy_ids || []));
        }
      }
      if (!pulseIds.length && analytics.muscle_frequency?.length) {
        pulseIds = analytics.muscle_frequency.slice(0, 3).flatMap((f) => f.anatomy_ids || []);
      }
      pulseIds = Array.from(new Set(pulseIds));
      s.lastWorkoutAlert = {
        title: workoutDetail?.name ? `Workout synced: ${workoutDetail.name}` : 'Anatomy synced with latest workouts',
        text: pulseIds.length ? `Highlighting ${pulseIds.length} activated muscle groups in 3D. Load & recovery heat updated.` : 'Training metrics updated.',
      };
      const wCard = root.querySelector('.anatomy-workout-card');
      if (wCard) wCard.outerHTML = workoutConnectHtml();
      paintList();
      paintDetail();
      viewer?.refresh();
      if (pulseIds.length) {
        if (viewer?.is3D()) viewer.triggerPulse(pulseIds);
        else s.pendingPulseIds = pulseIds;
      }
    } catch (err) {
      console.warn('Workout sync failed', err);
    }
  }

  async function quickCompleteWorkout(id, btn) {
    setBusy(btn, true, 'Syncing…');
    try {
      const done = await api(`/workouts/${id}/complete`, { method: 'POST', body: {} });
      toast(`Completed "${done.name}" — 3D anatomy updated!`, 'success');
      window.dispatchEvent(new CustomEvent('mf:workout-completed', { detail: done }));
      await refreshWorkoutsAndPulse(done);
    } catch (err) {
      toast(err?.message || 'Could not complete workout.', 'error');
      setBusy(btn, false);
    }
  }

  function onClick(e) {
    const t = e.target.closest?.('button, [data-muscle]');
    if (!t || !root.contains(t)) return;
    if (t.dataset.dtab) { s.detailTab = t.dataset.dtab; paintDetail(); return; }
    if (t.dataset.compare) {
      s.compareMode = t.dataset.compare;
      savePrefs(s);
      syncToolbar();
      viewer?.viewChanged();
      return;
    }
    if (t.dataset.gender) {
      s.gender = t.dataset.gender;
      s.draft.gender = t.dataset.gender;
      recalcPreview();
      syncToolbar();
      updateBuilderReadouts();
      viewer?.refresh();
      return;
    }
    if (t.dataset.layer) {
      s.layer = t.dataset.layer;
      savePrefs(s);
      syncToolbar();
      viewer?.refresh();
      paintList();
      return;
    }
    if (t.dataset.build) {
      s.build = t.dataset.build;
      savePrefs(s);
      syncToolbar();
      viewer?.refresh();
      return;
    }
    if (t.dataset.ageBand) {
      s.ageBand = Number(t.dataset.ageBand);
      s.draft.age = s.ageBand + 4;
      recalcPreview();
      syncToolbar();
      updateBuilderReadouts();
      viewer?.refresh();
      return;
    }
    if (t.dataset.fatPreset) {
      s.useAutoFat = false;
      s.draft.body_fat_pct = Number(t.dataset.fatPreset);
      recalcPreview();
      syncToolbar();
      updateBuilderReadouts();
      viewer?.refresh();
      return;
    }
    if (t.matches('[data-auto-fat]')) {
      s.useAutoFat = true;
      recalcPreview();
      syncToolbar();
      updateBuilderReadouts();
      viewer?.refresh();
      toast('Body fat % auto-estimated from height, weight & age.', 'info');
      return;
    }
    if (t.matches('[data-auto-both]')) {
      s.useAutoFat = true;
      s.useAutoMuscle = true;
      recalcPreview();
      const bPanel = root.querySelector('#anatomy-builder-panel');
      if (bPanel) bPanel.outerHTML = builderPanelHtml();
      viewer?.refresh();
      toast('Body fat % & muscle % auto-estimated from your profile.', 'success');
      return;
    }
    if (t.matches('[data-toggle-guides]')) {
      s.showGuides = !s.showGuides;
      savePrefs(s);
      syncToolbar();
      const btn2 = root.querySelector('.meas-box [data-toggle-guides]');
      if (btn2) { btn2.className = `chip ${s.showGuides ? 'chip-plum' : 'chip-ghost'}`; btn2.textContent = s.showGuides ? '3D tape guides ON' : 'Show 3D tape guides'; }
      viewer?.refresh();
      return;
    }
    if (t.matches('[data-toggle-fatshell]')) {
      s.showFatShell = !s.showFatShell;
      savePrefs(s);
      syncToolbar();
      viewer?.refresh();
      return;
    }
    if (t.matches('[data-toggle-auto]')) {
      s.autoRotate = !s.autoRotate;
      savePrefs(s);
      syncToolbar();
      viewer?.setAuto(s.autoRotate);
      return;
    }
    if (t.matches('[data-toggle-navy]')) {
      s.navyOpen = !s.navyOpen;
      const bPanel = root.querySelector('#anatomy-builder-panel');
      if (bPanel) bPanel.outerHTML = builderPanelHtml();
      return;
    }
    if (t.matches('[data-apply-navy]')) {
      const est = estimateUsNavyBodyFat({ gender: s.draft.gender, heightCm: s.draft.height_cm, neckCm: s.navyNeck, waistCm: s.navyWaist, hipCm: s.navyHip });
      if (est == null) { toast('Enter valid neck/waist/hip measurements.', 'warning'); return; }
      s.useAutoFat = false;
      s.draft.body_fat_pct = est;
      recalcPreview();
      const bPanel = root.querySelector('#anatomy-builder-panel');
      if (bPanel) bPanel.outerHTML = builderPanelHtml();
      viewer?.refresh();
      toast(`Applied US Navy body-fat estimate (${num(est, 1)}%) to 3D model.`, 'success');
      return;
    }
    if (t.matches('[data-save-avatar]')) { saveAvatarToProfile(t); return; }
    if (t.dataset.heat) {
      s.heatMode = t.dataset.heat;
      syncToolbar();
      viewer?.refresh();
      paintList();
      return;
    }
    if (t.dataset.angle != null) {
      s.angle = normalizeAngle(Number(t.dataset.angle));
      s.liveDeg = s.angle;
      root.querySelectorAll('[data-angle]').forEach((b) => b.classList.toggle('active', Number(b.dataset.angle) === s.angle));
      viewer?.setAngle(s.angle, true);
      return;
    }
    if (t.dataset.angleStep != null) {
      s.angle = ((s.angle + Number(t.dataset.angleStep)) % 360 + 360) % 360;
      s.liveDeg = s.angle;
      root.querySelectorAll('[data-angle]').forEach((b) => b.classList.toggle('active', Math.abs(Number(b.dataset.angle) - s.angle) <= 22));
      viewer?.setAngle(s.angle, true);
      return;
    }
    if (t.dataset.zoom) {
      if (t.dataset.zoom === 'reset') viewer?.reset();
      else viewer?.zoom(t.dataset.zoom === 'in' ? 0.82 : 1.22);
      return;
    }
    if (t.matches('[data-reset]')) {
      syncDraftFromProfile(s.profile);
      s.compareMode = 'single'; s.layer = 'muscles'; s.angle = 0; s.liveDeg = 0; s.autoRotate = false; s.region = 'all'; s.query = '';
      syncToolbar();
      const bPanel = root.querySelector('#anatomy-builder-panel');
      if (bPanel) bPanel.outerHTML = builderPanelHtml();
      viewer?.setAuto(false);
      viewer?.reset();
      paintList();
      toast('3D avatar reset to your saved profile.', 'info');
      return;
    }
    if (t.dataset.regionChip) {
      s.region = t.dataset.regionChip;
      root.querySelectorAll('[data-region-chip]').forEach((b) => {
        const on = b.dataset.regionChip === s.region;
        b.classList.toggle('chip-plum', on); b.classList.toggle('chip-ghost', !on);
      });
      paintList();
      viewer?.refresh();
      return;
    }
    if (t.dataset.quickComplete) { quickCompleteWorkout(Number(t.dataset.quickComplete), t); return; }
    if (t.dataset.jumpGroup) { selectMuscle(t.dataset.jumpGroup); return; }
    if (t.dataset.muscle) { selectMuscle(t.dataset.muscle); return; }
    if (t.matches('[data-plan]')) { ctx.navigate('#/app/workouts'); return; }
    if (t.matches('[data-ask]')) {
      const item = itemOf(s.selectedId);
      ctx.openAi?.(`How should I train ${item?.name || 'this muscle'} based on my recent workouts and recovery?`);
    }
  }

  const applySearch = debounce((value) => { s.query = value; paintList(); }, 140);
  function onInput(e) {
    const el = e.target;
    if (el.matches?.('[data-search]')) { applySearch(el.value); return; }
    if (el.dataset.slider) {
      const k = el.dataset.slider;
      const v = Number(el.value);
      if (k === 'body_fat_pct') s.useAutoFat = false;
      if (k === 'muscle_mass_pct') s.useAutoMuscle = false;
      s.draft[k] = v;
      recalcPreview();
      updateBuilderReadouts();
      viewer?.refresh();
      return;
    }
    if (el.dataset.input) {
      const k = el.dataset.input;
      s.draft[k] = k === 'age' ? Number(el.value) || 28 : el.value;
      recalcPreview();
      updateBuilderReadouts();
      viewer?.refresh();
      return;
    }
    if (el.dataset.navy) {
      s[el.dataset.navy] = Number(el.value) || 0;
      const est = estimateUsNavyBodyFat({ gender: s.draft.gender, heightCm: s.draft.height_cm, neckCm: s.navyNeck, waistCm: s.navyWaist, hipCm: s.navyHip });
      const chip = root.querySelector('#navy-result');
      if (chip) chip.textContent = est != null ? `Estimated: ${num(est, 1)}%` : 'Enter values';
    }
  }

  const onWorkoutCompleted = (ev) => {
    if (s.disposed) return;
    refreshWorkoutsAndPulse(ev?.detail || null);
  };

  function paint() {
    if (s.disposed) return;
    if (s.loading && !s.anat) { root.innerHTML = loadingHtml('Building your 3D anatomy studio…'); return; }
    if (s.error && !s.anat) { root.innerHTML = errorHtml(s.error); bindRetry(root, () => load()); return; }
    if (viewer) { viewer.dispose(); viewer = null; }
    const hasData = Boolean(s.analytics?.has_data);
    root.innerHTML = `<div class="stack anatomy-page">
      <div class="section-head">
        <div>
          <span class="eyebrow">360° Virtual Body Anatomy</span>
          <h2>Your interactive 3D body model</h2>
          <p class="muted small">A live 3D virtual avatar tuned to your height, weight, body fat %, muscle mass % and goal — compare Male vs Female or Current vs Goal, and watch trained muscles react to every completed workout.</p>
        </div>
        <div class="row wrap gap-sm">
          <span class="chip chip-sage">${icon('rotate', 13)} Real-time 3D WebGL</span>
          <span class="chip chip-plum">${icon('layers', 13)} ${LAYERS.length} 3D layers</span>
          <span class="chip chip-ghost">${icon('target', 13)} ${num(s.anat?.total || 0)} muscles</span>
        </div>
      </div>

      ${stageHtml(stageStats(), hasData)}
      ${builderPanelHtml()}
      ${workoutConnectHtml()}

      <div class="anatomy-workspace">
        ${libraryHtml(filteredItems())}
        <div class="anatomy-detail" id="anatomy-detail"></div>
      </div>
      ${s.anat?.disclaimer ? `<div class="inline-note">${icon('info', 16)}<div>${escapeHtml(s.anat.disclaimer)}</div></div>` : ''}
    </div>`;

    paintList();
    paintDetail();
    viewer = createAnatomyViewer({
      root, s, heatColor, itemOf, loadMap: s.loadMap, recMap: s.recMap,
      onSelectMuscle: (id) => selectMuscle(id),
      onAngleChange: (deg) => {
        s.liveDeg = deg;
        const title = root.querySelector('#anatomy-view-title');
        if (title && s.compareMode === 'single') title.innerHTML = stageTitleHtml();
      },
    });
    viewer.build();
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onInput);
  }

  async function load() {
    s.loading = true; s.error = '';
    if (!s.anat) root.innerHTML = loadingHtml('Building your 3D anatomy studio…');
    try {
      const monthStart = `${todayISO().slice(0, 7)}-01`;
      const rangeEnd = addDaysISO(todayISO(), 14);
      const [anat, analytics, profile, wRes] = await Promise.all([
        api('/anatomy/muscles'),
        api('/workouts/analytics?days=90').catch(() => null),
        api('/profile').catch(() => null),
        api(`/workouts?start=${monthStart}&end=${rangeEnd}`).catch(() => ({ items: [] })),
      ]);
      if (s.disposed) return;
      s.anat = anat;
      s.analytics = analytics;
      s.profile = profile;
      s.composition = profile?.composition || null;
      s.workouts = wRes.items || [];
      syncDraftFromProfile(profile);
      s.itemsById = new Map((anat.items || []).map((m) => [m.id, m]));
      s.regionsById = new Map((anat.regions || []).map((r) => [r.id, r]));
      buildMaps();
      if (!s.selectedId || !itemOf(s.selectedId)) s.selectedId = itemOf('pec_major') ? 'pec_major' : ((anat.items || [])[0]?.id || null);
      s.loading = false;
      paint();
      if (s.selectedId) selectMuscle(s.selectedId);
    } catch (err) {
      s.loading = false;
      s.error = err?.message || 'Unable to load 3D anatomy data.';
      paint();
    }
  }

  window.addEventListener('mf:workout-completed', onWorkoutCompleted);
  await load();
  return () => {
    s.disposed = true;
    window.removeEventListener('mf:workout-completed', onWorkoutCompleted);
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    root.removeEventListener('change', onInput);
    if (viewer) { viewer.dispose(); viewer = null; }
  };
}
