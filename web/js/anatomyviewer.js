// Anatomy figure viewer: detailed SVG body with pan/zoom, hotspot callouts and muscle selection.
import { figureSvg, bodyFatBand, BODYFAT_BANDS } from './anatomyfigure.js';
import { HOTSPOTS, hotspotPercent } from './anatomyui.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createAnatomyViewer({ root, s, heatColor, heatOpacity, regionView, itemOf, onSelectMuscle, onHotspotRegion, onReady }) {
  let disposed = false;
  let hsRefs = [];
  const preloaded = new Set();
  let view = { scale: 1, tx: 0, ty: 0 };
  let drag = null;
  let lastPointer = null;
  const $ = (sel) => root.querySelector(sel);
  const layerEl = () => $('#anatomy-zoom-layer');
  const host = () => $('#anatomy-figure-host');
  const hsHost = () => $('#anatomy-hotspots');

  function visualState() {
    return {
      gender: s.gender === 'female' ? 'female' : 'male',
      view: s.view,
      layer: s.layer,
      fatPct: s.composition?.body_fat_pct,
      fatBand: s.fatBand,
      heatColor,
      heatOpacity,
      region: s.region,
      regionOf: (id) => itemOf(id)?.region || null,
      selectedId: s.selectedId,
      hoverId: s.hoverId,
    };
  }

  function preloadPlates() {
    const g = s.gender === 'female' ? 'female' : 'male';
    const v = s.view === 'back' ? 'back' : 'front';
    const urls = [
      `assets/anatomy/layer-${g}-muscles.webp`,
      `assets/anatomy/layer-${g}-back-muscles.webp`,
      ...['skeleton', 'core', 'tendons', 'shell'].map((k) => `assets/anatomy/layer-${g}-${k}.webp`),
      ...BODYFAT_BANDS[g].map((b) => `assets/anatomy/bodyfat-${g}-${v}-${b}.webp`),
    ];
    // warm the current figure plate first so switching layers feels instant
    const current = visualState();
    const currentUrl = current.layer === 'composition'
      ? `assets/anatomy/bodyfat-${g}-${v}-${current.fatBand != null ? current.fatBand : bodyFatBand(g, current.fatPct)}.webp`
      : current.layer === 'muscles' && v === 'back'
        ? `assets/anatomy/layer-${g}-back-muscles.webp`
        : `assets/anatomy/layer-${g}-${current.layer === 'surface' ? 'shell' : current.layer === 'muscles' ? 'muscles' : current.layer}.webp`;
    urls.sort((a, b) => (a === currentUrl ? -1 : b === currentUrl ? 1 : 0));
    for (const u of urls) {
      if (preloaded.has(u)) continue;
      preloaded.add(u);
      const img = new Image();
      img.decoding = 'async';
      img.src = u;
    }
  }

  function renderFigure() {
    const h = host();
    if (!h) return;
    h.innerHTML = figureSvg(visualState());
  }

  function applyTransform() {
    const el = layerEl();
    if (el) el.style.transform = `translate(${view.tx.toFixed(1)}px, ${view.ty.toFixed(1)}px) scale(${view.scale.toFixed(3)})`;
  }

  function setZoom(next, keepCenter = true) {
    const scale = clamp(next, 0.75, 3.4);
    if (keepCenter) {
      const k = scale / view.scale;
      view.tx *= k; view.ty *= k;
    }
    view.scale = scale;
    applyTransform();
  }

  function updateHotspotsMeta() {
    for (const ref of hsRefs) {
      const v = regionView(ref.region);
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

  function placeHotspots() {
    for (const ref of hsRefs) {
      const [px, py] = hotspotPercent(ref.x, ref.y, s.gender);
      ref.el.style.left = `${px}%`;
      ref.el.style.top = `${py}%`;
      ref.el.style.display = ref.side === s.view ? '' : 'none';
      ref.el.classList.toggle('label-right', px < 55);
      ref.el.classList.toggle('label-left', px >= 55);
    }
  }

  function buildHotspots() {
    const h = hsHost();
    if (!h) return;
    h.innerHTML = '';
    hsRefs = [];
    for (const side of ['front', 'back']) {
      for (const hs of HOTSPOTS[side]) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `hotspot${hs.label ? ' has-label' : ''}`;
        el.dataset.hotspotRegion = hs.region;
        el.dataset.side = side;
        el.style.pointerEvents = 'auto';
        el.innerHTML = `<span class="hotspot-dot"></span><span class="hotspot-label"><strong></strong><small></small></span>`;
        el.addEventListener('click', (e) => { e.stopPropagation(); onHotspotRegion(hs.region); });
        h.appendChild(el);
        hsRefs.push({ el, side, region: hs.region, x: hs.x, y: hs.y });
      }
    }
    updateHotspotsMeta();
    placeHotspots();
  }

  function setHover(id) {
    if (s.hoverId === id) return;
    s.hoverId = id;
    const h = host();
    if (!h) return;
    h.querySelectorAll('[data-muscle]').forEach((el) => el.classList.toggle('is-hover', id != null && el.dataset.muscle === id));
  }

  function bindPointer() {
    const wrap = $('.anatomy-canvas-wrap');
    const figHost = host();
    if (!wrap || !figHost) return;

    let moved = false;
    let downShape = null;
    wrap.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      if (e.target.closest('.hotspot')) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
      downShape = e.target.closest?.('[data-muscle]') || null;
      moved = false;
    });
    wrap.addEventListener('pointermove', (e) => {
      if (drag && e.pointerId === drag.id) {
        const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
        if (!moved && Math.hypot(dx, dy) > 4) {
          moved = true;
          try { wrap.setPointerCapture(e.pointerId); } catch { /* ignore */ }
          wrap.classList.add('is-panning');
        }
        if (moved) { view.tx = drag.tx + dx; view.ty = drag.ty + dy; applyTransform(); }
        return;
      }
      if (e.pointerType === 'mouse') {
        const shape = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-muscle]');
        setHover(shape && figHost.contains(shape) ? shape.dataset.muscle : null);
      }
    });
    const endDrag = (e) => {
      if (drag && e.pointerId === drag.id) {
        drag = null;
        wrap.classList.remove('is-panning');
        if (e.type === 'pointerup' && moved) {
          // consume the click that follows a pan
          const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
          wrap.addEventListener('click', swallow, { capture: true, once: true });
          setTimeout(() => wrap.removeEventListener('click', swallow, { capture: true }), 60);
        }
      }
    };
    wrap.addEventListener('pointerup', endDrag);
    wrap.addEventListener('pointercancel', endDrag);
    wrap.addEventListener('pointerleave', () => { if (!drag) setHover(null); });

    wrap.addEventListener('click', (e) => {
      let shape = e.target.closest?.('[data-muscle]') || null;
      if (!shape) {
        const at = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-muscle]');
        if (at && figHost.contains(at)) shape = at;
      }
      if (!shape && downShape && figHost.contains(downShape)) shape = downShape;
      downShape = null;
      if (shape && figHost.contains(shape)) {
        onSelectMuscle(shape.dataset.muscle);
      }
    });

    let wheelTimer = 0;
    wrap.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && Math.abs(e.deltaY) < 2) return;
      e.preventDefault();
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        setZoom(view.scale * factor);
      }, 10);
    }, { passive: false });

    // Touch pinch zoom
    const touches = new Map();
    let pinchStart = null;
    wrap.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        const [a, b] = e.touches;
        touches.set(a.identifier, { x: a.clientX, y: a.clientY });
        touches.set(b.identifier, { x: b.clientX, y: b.clientY });
        pinchStart = { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), scale: view.scale };
      }
    }, { passive: true });
    wrap.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && pinchStart) {
        e.preventDefault();
        const [a, b] = e.touches;
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        setZoom(pinchStart.scale * (dist / (pinchStart.dist || 1)));
      }
    }, { passive: false });
    wrap.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) pinchStart = null;
    }, { passive: true });
  }

  function refresh() {
    if (disposed) return;
    preloadPlates();
    updateHotspotsMeta();
    placeHotspots();
    renderFigure();
  }

  function viewChanged() {
    refresh();
    applyTransform();
  }

  function reset() {
    view = { scale: 1, tx: 0, ty: 0 };
    applyTransform();
    refresh();
  }

  function zoom(factor) {
    setZoom(view.scale * factor);
  }

  function build() {
    buildHotspots();
    renderFigure();
    applyTransform();
    bindPointer();
    if (onReady) onReady(false);
  }

  function dispose() {
    disposed = true;
    hsRefs = [];
  }

  return { build, refresh, viewChanged, reset, zoom, setAuto: () => {}, dispose, is3D: () => false };
}
