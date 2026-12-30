// Real-time 360° interactive 3D anatomy viewer powered by Three.js (no static photo plates).
import { mountAnatomy3D } from './anatomy3d.js';
import { escapeHtml } from './app.js';

export function createAnatomyViewer({ root, s, heatColor, itemOf, loadMap, recMap, onSelectMuscle, onAngleChange, onReady }) {
  let disposed = false;
  let ctrl = null;
  let tooltipEl = null;

  const host = () => root.querySelector('#anatomy-figure-host');

  function makeParams() {
    const comp = s.previewComp || s.composition || {};
    return {
      mode: s.compareMode || 'single',
      gender: s.gender === 'female' ? 'female' : 'male',
      heightCm: Number(s.draft?.height_cm ?? s.profile?.height_cm) || (s.gender === 'female' ? 165 : 178),
      weightKg: Number(s.draft?.weight_kg ?? s.profile?.current_weight_kg) || (s.gender === 'female' ? 60 : 75),
      bodyFatPct: Number(s.draft?.body_fat_pct ?? comp.body_fat_pct) || (s.gender === 'female' ? 24 : 18),
      muscleMassPct: Number(s.draft?.muscle_mass_pct ?? comp.muscle_mass_pct) || (s.gender === 'female' ? 34 : 42),
      age: Number(s.draft?.age ?? s.profile?.age) || (s.ageBand ? Number(s.ageBand) + 4 : 28),
      build: s.build || comp.build || 'athletic',
      goal: s.draft?.primary_goal ?? s.profile?.primary_goal ?? 'healthy_tracking',
      targetWeightKg: Number(s.draft?.target_weight_kg ?? s.profile?.target_weight_kg) || null,
      layer: s.layer || 'muscles',
      heatMode: s.heatMode || 'load',
      heatColor,
      region: s.region || 'all',
      regionOf: (id) => itemOf(id)?.region || null,
      selectedId: s.selectedId || null,
      showGuides: Boolean(s.showGuides),
      showFatShell: Boolean(s.showFatShell),
    };
  }

  function ensureTooltip(container) {
    if (tooltipEl && tooltipEl.isConnected) return tooltipEl;
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'anatomy-3d-tooltip';
    tooltipEl.hidden = true;
    container.appendChild(tooltipEl);
    return tooltipEl;
  }

  function handleHover(id, pt) {
    const h = host();
    if (!h) return;
    const tip = ensureTooltip(h);
    if (!id || !pt) { tip.hidden = true; return; }
    const item = itemOf(id);
    if (!item) { tip.hidden = true; return; }
    const load = loadMap?.get(id);
    const rec = recMap?.get(id);
    const line = s.heatMode === 'recovery'
      ? (rec?.recovery_pct != null ? `${Math.round(rec.recovery_pct)}% recovered · ${rec.status || ''}` : 'No recent load')
      : (load?.sets ? `${load.sets} sets logged (${load.percent}% peak)` : 'Untrained in window');
    tip.innerHTML = `<strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.region_label || '')} · ${escapeHtml(line)}</span>`;
    tip.style.left = `${Math.max(12, Math.min(h.clientWidth - 210, pt.left + 16))}px`;
    tip.style.top = `${Math.max(10, Math.min(h.clientHeight - 58, pt.top - 12))}px`;
    tip.hidden = false;
  }

  async function build() {
    const h = host();
    if (!h) return;
    h.innerHTML = `<div class="anatomy-3d-loading"><span class="spinner"></span><span>Initializing 360° 3D virtual anatomy…</span></div>`;
    try {
      const THREE = await import('three');
      const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
      if (disposed || !h.isConnected) return;
      h.innerHTML = `<canvas class="anatomy-3d-canvas" id="anatomy-3d-canvas" role="img" aria-label="Interactive 360 degree 3D virtual anatomy model"></canvas>`;
      const canvas = h.querySelector('#anatomy-3d-canvas');
      ensureTooltip(h);
      ctrl = mountAnatomy3D({
        THREE,
        OrbitControls,
        canvas,
        initialMode: s.compareMode || 'single',
        onSelect: (id) => onSelectMuscle?.(id),
        onHover: handleHover,
        onAngleChange: (deg) => onAngleChange?.(deg),
      });
      ctrl.apply(makeParams());
      ctrl.setAuto(Boolean(s.autoRotate));
      if (s.pendingPulseIds?.length) {
        ctrl.triggerPulse(s.pendingPulseIds);
        s.pendingPulseIds = [];
      }
      if (onReady) onReady(true);
    } catch (err) {
      console.error('3D anatomy viewer failed:', err);
      if (!disposed && h.isConnected) {
        h.innerHTML = `<div class="anatomy-3d-error"><strong>3D WebGL view unavailable</strong><p>${escapeHtml(err?.message || 'Please enable hardware acceleration / WebGL in your browser to interact with the 360° virtual anatomy model.')}</p></div>`;
      }
      if (onReady) onReady(false);
    }
  }

  function refresh() {
    if (disposed || !ctrl) return;
    ctrl.apply(makeParams());
  }

  function viewChanged() {
    if (disposed || !ctrl) return;
    ctrl.apply(makeParams());
    ctrl.flyToAngle(s.angle ?? 0, true);
  }

  function setAngle(deg, animate = true) {
    if (disposed || !ctrl) return;
    ctrl.flyToAngle(deg, animate);
  }

  function setAuto(on) {
    if (disposed || !ctrl) return;
    ctrl.setAuto(Boolean(on));
  }

  function triggerPulse(ids) {
    if (disposed || !ctrl) return;
    ctrl.triggerPulse(ids || []);
  }

  function reset() {
    if (disposed || !ctrl) return;
    ctrl.apply(makeParams());
    ctrl.resetView();
  }

  function zoom(factor) {
    if (disposed || !ctrl) return;
    ctrl.zoom(factor);
  }

  function dispose() {
    disposed = true;
    ctrl?.dispose();
    ctrl = null;
    tooltipEl = null;
  }

  return { build, refresh, viewChanged, setAngle, setAuto, triggerPulse, reset, zoom, dispose, is3D: () => Boolean(ctrl) };
}
