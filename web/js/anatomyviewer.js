// Body-map viewer controller: manages 3D scene lifecycle, hotspots and SVG fallback.
import { figureSvg } from './anatomyfigure.js';
import { mountAnatomy3D } from './anatomy3d.js';
import { HOTSPOTS, SVG_X, SVG_Y } from './anatomyui.js';

export function createAnatomyViewer({ root, s, heatColor, regionView, itemOf, onSelectMuscle, onHotspotRegion, onReady }) {
  let api3d = null;
  let hsRefs = [];
  let raf = 0;
  let disposed = false;
  let initStarted = false;
  const tmp = { x: 0, y: 0, z: 0 };
  const $ = (sel) => root.querySelector(sel);
  const wrap = () => $('.anatomy-canvas-wrap');
  const visualState = () => ({
    heatColor,
    region: s.region,
    regionOf: (id) => itemOf(id)?.region || null,
    selectedId: s.selectedId,
    layer: s.layer,
  });

  function viewData(regionId) {
    return regionView(regionId);
  }

  function paintFallback() {
    const host = $('#anatomy-fallback');
    if (!host) return;
    host.innerHTML = figureSvg({
      view: s.view,
      layer: s.layer,
      heatColor,
      isDim: (id) => s.region !== 'all' && itemOf(id)?.region !== s.region,
      isSelected: (id) => id === s.selectedId,
    });
  }

  function updateHotspotsMeta() {
    for (const ref of hsRefs) {
      const v = viewData(ref.region);
      ref.el.classList.toggle('is-active', s.region === ref.region);
      ref.el.classList.toggle('is-empty', !v.hasData);
      const dot = ref.el.querySelector('.hotspot-dot');
      const strong = ref.el.querySelector('.hotspot-label strong');
      const small = ref.el.querySelector('.hotspot-label small');
      if (dot) dot.style.background = v.color;
      if (strong) strong.textContent = v.label;
      if (small) small.textContent = v.sub;
      ref.el.setAttribute('aria-label', `${v.regionName}: ${v.sub}. Show ${v.regionName} muscles`);
    }
  }

  function placeHotspotsStatic() {
    for (const ref of hsRefs) {
      const [x, y] = ref.anchor;
      const px = SVG_X(x); const py = SVG_Y(y);
      ref.el.style.left = `${px}%`;
      ref.el.style.top = `${py}%`;
      ref.el.style.display = ref.side === s.view ? '' : 'none';
      ref.el.style.opacity = '1';
      ref.el.classList.toggle('label-right', px < 50);
      ref.el.classList.toggle('label-left', px >= 50);
    }
  }

  function buildHotspots() {
    const host = $('#anatomy-hotspots');
    if (!host) return;
    host.innerHTML = '';
    hsRefs = [];
    for (const side of ['front', 'back']) {
      for (const hs of HOTSPOTS[side]) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `hotspot${hs.label ? ' has-label' : ''}`;
        el.dataset.hotspotRegion = hs.region;
        el.dataset.side = side;
        el.innerHTML = `<span class="hotspot-dot"></span><span class="hotspot-label"><strong></strong><small></small></span>`;
        el.addEventListener('click', (e) => { e.stopPropagation(); onHotspotRegion(hs.region); });
        host.appendChild(el);
        hsRefs.push({ el, side, region: hs.region, anchor: hs.anchor });
      }
    }
    updateHotspotsMeta();
    placeHotspotsStatic();
  }

  function loop() {
    cancelAnimationFrame(raf);
    const tick = () => {
      if (disposed || !api3d) return;
      raf = requestAnimationFrame(tick);
      const cs = api3d.cameraSide();
      for (const ref of hsRefs) {
        if (cs.side !== ref.side || cs.weight <= 0.01) { ref.el.style.display = 'none'; continue; }
        const p = api3d.project(ref.anchor, tmp);
        if (p.z > 1) { ref.el.style.display = 'none'; continue; }
        ref.el.style.display = '';
        ref.el.style.opacity = String(cs.weight.toFixed(2));
        ref.el.style.left = `${p.x.toFixed(2)}%`;
        ref.el.style.top = `${p.y.toFixed(2)}%`;
        ref.el.classList.toggle('label-right', p.x < 50);
        ref.el.classList.toggle('label-left', p.x >= 50);
      }
    };
    tick();
  }

  async function start3D() {
    if (initStarted || disposed) return;
    initStarted = true;
    const canvas = $('#anatomy-canvas');
    const host = wrap();
    try {
      if (!canvas || !host) throw new Error('canvas missing');
      const probe = document.createElement('canvas');
      if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) throw new Error('WebGL unavailable');
      const [THREE, oc] = await Promise.all([
        import('three'),
        import('three/addons/controls/OrbitControls.js'),
      ]);
      if (disposed || !canvas.isConnected) return;
      api3d = mountAnatomy3D({
        THREE,
        OrbitControls: oc.OrbitControls,
        canvas,
        onSelect: (id) => onSelectMuscle(id),
        onHover: (id) => { s.hoverId = id; },
      });
      host.classList.add('is-3d');
      api3d.apply(visualState());
      api3d.flyTo(s.view, false);
      if (s.auto) api3d.setAuto(true);
      loop();
      if (onReady) onReady(true);
    } catch (err) {
      api3d = null;
      host?.classList.remove('is-3d');
      placeHotspotsStatic();
      if (onReady) onReady(false);
      if (!disposed) console.warn('Meta-fit anatomy 3D viewer unavailable, using SVG body map.', err);
    }
  }

  function refresh() {
    if (disposed) return;
    if (api3d) api3d.apply(visualState()); else placeHotspotsStatic();
    updateHotspotsMeta();
    paintFallback();
  }

  function viewChanged() {
    paintFallback();
    if (api3d) {
      api3d.setAuto(false);
      api3d.flyTo(s.view, true);
    } else {
      placeHotspotsStatic();
      updateHotspotsMeta();
    }
  }

  function reset() {
    s.view = 'front';
    s.auto = false;
    if (api3d) { api3d.setAuto(false); api3d.resetView(); } else { placeHotspotsStatic(); updateHotspotsMeta(); }
    paintFallback();
  }

  function setAuto(on) {
    s.auto = Boolean(on);
    if (api3d) api3d.setAuto(s.auto);
  }

  function zoom(factor) {
    if (api3d) api3d.zoom(factor);
  }

  function build() {
    buildHotspots();
    paintFallback();
    start3D();
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(raf);
    if (api3d) { try { api3d.dispose(); } catch { /* ignore */ } }
    api3d = null;
  }

  return { build, refresh, viewChanged, reset, setAuto, zoom, dispose, is3D: () => Boolean(api3d) };
}
