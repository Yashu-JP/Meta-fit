// Live map step counter: accelerometer step detection + GPS route/distance on a
// real HTML Google Map (Google Maps JavaScript API when a key is configured for
// live GPS route polylines, otherwise a real interactive HTML Google Maps embed).
import { api, state, escapeHtml, num, formatDistance, formatClock, formatPace, formatSpeed, toast, openModal } from './app.js';
import { icon } from './icons.js';

const LOCAL_MAPS_KEY = 'mf_google_maps_key';

export function getEffectiveMapsKey() {
  return state.config?.maps?.api_key || (typeof localStorage !== 'undefined' ? (localStorage.getItem(LOCAL_MAPS_KEY) || '').trim() : '') || null;
}

export function setLocalMapsKey(key) {
  const clean = String(key || '').trim();
  if (clean) localStorage.setItem(LOCAL_MAPS_KEY, clean);
  else localStorage.removeItem(LOCAL_MAPS_KEY);
  window.dispatchEvent(new CustomEvent('mf:maps-key-changed', { detail: { configured: Boolean(clean) } }));
}

export function openMapsConfigModal(onSaved) {
  const serverKey = Boolean(state.config?.maps?.api_key);
  const localKey = localStorage.getItem(LOCAL_MAPS_KEY) || '';
  const modal = openModal({
    title: 'Connect Google Maps',
    subtitle: 'Enable live Google street, satellite & terrain maps for route tracking.',
    body: `<div class="stack-sm">
      ${serverKey ? `<div class="inline-note sage">${icon('checkCircle', 16)}<div><strong>Server Google Maps key is active.</strong> Your deployment already supplies <code>GOOGLE_MAPS_API_KEY</code> via <code>.env</code>.</div></div>` : `<div class="inline-note">${icon('info', 16)}<div>No server key is currently set in <code>.env</code> (<code>GOOGLE_MAPS_API_KEY</code> is empty). You can connect a browser key here for this device, or add it to <code>.env</code> for everyone.</div></div>`}
      <form id="maps-key-form" class="stack-sm" novalidate>
        <label class="field">
          <span class="field-label">Google Maps JavaScript API Key</span>
          <input class="input" name="api_key" type="text" autocomplete="off" spellcheck="false" placeholder="AIzaSy…" value="${escapeHtml(localKey)}">
          <span class="field-hint">Restrict this key by HTTP referrer in Google Cloud Console and enable the <strong>Maps JavaScript API</strong>.</span>
        </label>
        <div class="tiny muted">For permanent server configuration, set <code>GOOGLE_MAPS_API_KEY=your_key</code> in <code>Meta-fit/.env</code> and restart the server.</div>
      </form>
    </div>`,
    footer: `${localKey ? `<button class="btn btn-ghost danger" type="button" data-maps-clear>Clear local key</button>` : ''}<button class="btn btn-ghost" type="button" data-modal-close>Cancel</button><button class="btn btn-primary" type="submit" form="maps-key-form" data-maps-save>${icon('check', 15)} Connect &amp; reload map</button>`,
  });
  modal.body.querySelector('#maps-key-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = new FormData(e.currentTarget).get('api_key');
    const clean = String(val || '').trim();
    if (clean && clean.length < 15) {
      toast('Enter a valid Google Maps JavaScript API key (usually starts with AIza).', 'warning');
      return;
    }
    setLocalMapsKey(clean);
    modal.close(true);
    toast(clean ? 'Google Maps API key saved. Loading live polyline map…' : 'Switched to standard HTML Google Maps embed.', 'success');
    if (typeof onSaved === 'function') onSaved(getEffectiveMapsKey());
  });
  modal.footer.querySelector('[data-maps-clear]')?.addEventListener('click', () => {
    setLocalMapsKey('');
    modal.close(true);
    toast('Local Google Maps key cleared.', 'info');
    if (typeof onSaved === 'function') onSaved(getEffectiveMapsKey());
  });
}

const EARTH_R = 6371000;
const SENSITIVITY = {
  low: { threshold: 1.55, label: 'Low' },
  normal: { threshold: 1.15, label: 'Normal' },
  high: { threshold: 0.8, label: 'High' },
};

function haversine(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(s));
}

// ------------------------------------------------------------------ real HTML Google Maps embed (no API key required)
function createGoogleEmbedMap(host, opts = {}) {
  const defaultLat = Number(opts.center?.lat) || 12.9716;
  const defaultLng = Number(opts.center?.lng) || 77.5946;
  let lat = defaultLat;
  let lng = defaultLng;
  let zoom = Number(opts.zoom) || 14;
  let mapType = opts.mapType || 'm'; // m = roadmap, k = satellite, p = terrain
  let queryText = opts.query || '';
  let lastSrc = '';
  let lastPos = null;
  let route = [];
  let hasGps = false;

  const buildUrl = () => {
    const q = queryText ? queryText : `${lat.toFixed(6)},${lng.toFixed(6)}`;
    return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${zoom}&t=${mapType}&output=embed`;
  };

  host.innerHTML = `<div class="step-map-google-embed" data-map-kind="google-embed">
    <iframe
      class="google-map-iframe"
      title="Google Maps live view"
      loading="lazy"
      allowfullscreen
      referrerpolicy="no-referrer-when-downgrade"
      src="${escapeHtml(buildUrl())}"></iframe>
    <div class="gmap-embed-controls">
      <div class="gmap-type-group" role="group" aria-label="Map view">
        <button type="button" class="gmap-type-btn active" data-gmap-type="m">Map</button>
        <button type="button" class="gmap-type-btn" data-gmap-type="k">Satellite</button>
        <button type="button" class="gmap-type-btn" data-gmap-type="p">Terrain</button>
      </div>
      <a class="gmap-open-link" data-gmap-open target="_blank" rel="noopener" href="https://www.google.com/maps?q=${defaultLat},${defaultLng}">${icon('external', 12)} Open Google Maps</a>
    </div>
  </div>`;

  const iframe = host.querySelector('.google-map-iframe');
  const openLink = host.querySelector('[data-gmap-open]');
  lastSrc = iframe.src;

  const updateSrc = (force = false) => {
    const next = buildUrl();
    if (force || next !== lastSrc) {
      iframe.src = next;
      lastSrc = next;
    }
    if (openLink) {
      const q = queryText ? queryText : `${lat.toFixed(6)},${lng.toFixed(6)}`;
      openLink.href = `https://www.google.com/maps?q=${encodeURIComponent(q)}&z=${zoom}`;
    }
  };

  host.querySelectorAll('[data-gmap-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mapType = btn.dataset.gmapType || 'm';
      host.querySelectorAll('[data-gmap-type]').forEach((b) => b.classList.toggle('active', b === btn));
      updateSrc(true);
    });
  });

  return {
    kind: 'google-embed',
    setPosition(pos) {
      const nLat = Number(pos?.lat);
      const nLng = Number(pos?.lng);
      if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return;
      const moved = !lastPos || haversine(lastPos, { lat: nLat, lng: nLng }) > 25;
      lat = nLat;
      lng = nLng;
      lastPos = { lat, lng };
      if (!hasGps || moved) {
        queryText = '';
        hasGps = true;
        zoom = Math.max(zoom, 15);
        updateSrc(false);
      }
    },
    setQuery(q) {
      queryText = String(q || '').trim();
      if (queryText) {
        zoom = 14;
        updateSrc(true);
      }
    },
    setRoute(points) {
      route = points || [];
      if (route.length && !hasGps) {
        const last = route[route.length - 1];
        lat = Number(last.lat);
        lng = Number(last.lng);
        zoom = 15;
        updateSrc(false);
      }
    },
    recenter() {
      if (lastPos) {
        queryText = '';
        lat = lastPos.lat;
        lng = lastPos.lng;
        zoom = 16;
        updateSrc(true);
      } else if (route.length) {
        const last = route[route.length - 1];
        queryText = '';
        lat = Number(last.lat);
        lng = Number(last.lng);
        zoom = 15;
        updateSrc(true);
      } else {
        updateSrc(true);
      }
    },
    fitRoute() {
      if (route.length) {
        const mid = route[Math.floor(route.length / 2)];
        queryText = '';
        lat = Number(mid.lat);
        lng = Number(mid.lng);
        zoom = 14;
        updateSrc(true);
      }
    },
    reset() {
      hasGps = false;
      lastPos = null;
      route = [];
      queryText = '';
      lat = defaultLat;
      lng = defaultLng;
      zoom = 14;
      updateSrc(true);
    },
    destroy() {
      host.innerHTML = '';
    },
  };
}

// ------------------------------------------------------------------ google map
let mapsLoaderPromise = null;
let mapsAuthFailed = false;
let mapsLoadedKey = null;

function loadGoogleMaps(apiKey) {
  if (!apiKey) return Promise.reject(new Error('No Google Maps API key configured.'));
  if (mapsLoadedKey && mapsLoadedKey !== apiKey) {
    mapsLoaderPromise = null;
    mapsAuthFailed = false;
    document.querySelectorAll('script[data-metafit-maps]').forEach((el) => el.remove());
    try { delete window.google?.maps; } catch { /* ignore */ }
  }
  if (window.google?.maps?.importLibrary && !mapsAuthFailed && mapsLoadedKey === apiKey) {
    return Promise.resolve(window.google.maps);
  }
  if (window.google?.maps?.Map && !mapsAuthFailed && mapsLoadedKey === apiKey) {
    return Promise.resolve(window.google.maps);
  }
  if (mapsLoaderPromise && mapsLoadedKey === apiKey) return mapsLoaderPromise;

  mapsLoadedKey = apiKey;
  mapsAuthFailed = false;
  mapsLoaderPromise = new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      mapsLoaderPromise = null;
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    const succeed = (maps) => {
      if (settled) return;
      settled = true;
      resolve(maps);
    };
    window.gm_authFailure = () => {
      mapsAuthFailed = true;
      window.dispatchEvent(new CustomEvent('mf:maps-auth-failure'));
      fail(new Error('Google Maps rejected this API key (check Maps JavaScript API, billing & HTTP referrer restrictions).'));
    };
    const timeout = setTimeout(() => fail(new Error('Google Maps timed out while loading.')), 12000);
    const cbName = '__mfGoogleMapsInit';
    window[cbName] = () => {
      clearTimeout(timeout);
      if (mapsAuthFailed) return;
      if (window.google?.maps) succeed(window.google.maps);
      else fail(new Error('Google Maps loaded without exposing google.maps.'));
    };
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&loading=async&callback=${cbName}`;
    script.async = true;
    script.defer = true;
    script.dataset.metafitMaps = '1';
    script.onerror = () => {
      clearTimeout(timeout);
      fail(new Error('Unable to load Google Maps JavaScript API (network or blocked script).'));
    };
    document.head.appendChild(script);
  });
  return mapsLoaderPromise;
}

const METAFIT_MAP_STYLES = [
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry.fill', stylers: [{ color: '#c4deed' }] },
  { featureType: 'landscape.natural', elementType: 'geometry.fill', stylers: [{ color: '#e9e6dc' }] },
  { featureType: 'poi.park', elementType: 'geometry.fill', stylers: [{ color: '#cfe3c4' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#f4d98d' }] },
];

export async function createGoogleMapAdapter(host, apiKey, opts = {}) {
  const gmaps = await loadGoogleMaps(apiKey);
  let MapCtor = gmaps.Map;
  let PolylineCtor = gmaps.Polyline;
  let CircleCtor = gmaps.Circle;
  let MarkerCtor = gmaps.Marker;
  let LatLngBoundsCtor = gmaps.LatLngBounds;
  let SymbolPath = gmaps.SymbolPath;
  if (typeof gmaps.importLibrary === 'function') {
    const mapsLib = await gmaps.importLibrary('maps');
    MapCtor = mapsLib.Map || MapCtor;
    PolylineCtor = mapsLib.Polyline || PolylineCtor;
    CircleCtor = mapsLib.Circle || CircleCtor;
    LatLngBoundsCtor = gmaps.LatLngBounds || mapsLib.LatLngBounds || LatLngBoundsCtor;
    SymbolPath = gmaps.SymbolPath || mapsLib.SymbolPath || SymbolPath;
    try {
      const markerLib = await gmaps.importLibrary('marker');
      MarkerCtor = gmaps.Marker || markerLib.Marker || MarkerCtor;
    } catch { /* legacy Marker may still be available on gmaps */ }
  }
  if (!MapCtor) throw new Error('Google Maps Map constructor unavailable.');

  host.innerHTML = '<div class="step-map-google" data-map-kind="google"></div>';
  const el = host.querySelector('.step-map-google');
  const initialCenter = opts.center || { lat: 12.9716, lng: 77.5946 };
  const map = new MapCtor(el, {
    center: initialCenter,
    zoom: opts.zoom || 15,
    mapTypeControl: opts.interactive !== false,
    mapTypeControlOptions: { mapTypeIds: ['roadmap', 'terrain', 'hybrid'] },
    zoomControl: opts.interactive !== false,
    fullscreenControl: opts.interactive !== false,
    streetViewControl: false,
    gestureHandling: opts.interactive === false ? 'none' : 'cooperative',
    styles: METAFIT_MAP_STYLES,
  });
  const casing = PolylineCtor ? new PolylineCtor({ map, path: [], strokeColor: '#FFFFFF', strokeOpacity: 0.95, strokeWeight: 9, zIndex: 2 }) : null;
  const line = PolylineCtor ? new PolylineCtor({ map, path: [], strokeColor: '#3478F6', strokeOpacity: 1, strokeWeight: 5, zIndex: 3 }) : null;
  const accCircle = CircleCtor ? new CircleCtor({ map, visible: false, radius: 15, fillColor: '#3478F6', fillOpacity: 0.14, strokeColor: '#3478F6', strokeOpacity: 0.35, strokeWeight: 1, zIndex: 1 }) : null;
  const me = MarkerCtor ? new MarkerCtor({
    map, visible: false, zIndex: 5, title: 'Your live location',
    icon: SymbolPath ? { path: SymbolPath.CIRCLE, scale: 8, fillColor: '#3478F6', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 3 } : undefined,
  }) : null;
  const start = MarkerCtor ? new MarkerCtor({
    map, visible: false, zIndex: 4, title: 'Start point',
    icon: SymbolPath ? { path: SymbolPath.CIRCLE, scale: 6, fillColor: '#4E5F4B', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 2.5 } : undefined,
  }) : null;
  let last = null;
  let currentPath = [];
  let followMe = true;
  if (map.addListener) {
    map.addListener('dragstart', () => { followMe = false; });
  }
  return {
    kind: 'google',
    map,
    setPosition(pos) {
      const ll = { lat: Number(pos.lat), lng: Number(pos.lng) };
      if (!Number.isFinite(ll.lat) || !Number.isFinite(ll.lng)) return;
      me?.setPosition(ll); me?.setVisible(true);
      if (accCircle) {
        accCircle.setCenter(ll);
        accCircle.setRadius(Math.max(8, Math.min(200, Number(pos.accuracy) || 18)));
        accCircle.setVisible(true);
      }
      if (!last) { map.setCenter(ll); map.setZoom(17); }
      else if (followMe && haversine(last, ll) > 0.6) map.panTo(ll);
      last = ll;
    },
    setRoute(points) {
      currentPath = (points || []).map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      line?.setPath(currentPath);
      casing?.setPath(currentPath);
      if (currentPath.length) {
        start?.setPosition(currentPath[0]);
        start?.setVisible(true);
      } else start?.setVisible(false);
    },
    recenter() {
      followMe = true;
      if (last) { map.panTo(last); if (map.getZoom() < 16) map.setZoom(17); }
      else if (currentPath.length) { map.panTo(currentPath[currentPath.length - 1]); }
    },
    fitRoute() {
      if (!currentPath.length || !LatLngBoundsCtor) return;
      const bounds = new LatLngBoundsCtor();
      currentPath.forEach((pt) => bounds.extend(pt));
      if (last) bounds.extend(last);
      map.fitBounds(bounds, 48);
    },
    reset() {
      currentPath = []; followMe = true;
      line?.setPath([]); casing?.setPath([]);
      me?.setVisible(false); start?.setVisible(false); accCircle?.setVisible(false);
      last = null;
    },
    destroy() {
      try { line?.setMap(null); casing?.setMap(null); me?.setMap(null); start?.setMap(null); accCircle?.setMap(null); } catch { /* ignore */ }
      host.innerHTML = '';
    },
  };
}

// Mount a standalone real HTML Google Maps widget (used on Home page).
export function mountHomeMapWidget(host, { route = [], onOpenActivity } = {}) {
  let adapter = null;
  let destroyed = false;
  let token = 0;

  const paintShell = (kind, errMsg = '') => {
    const isJs = kind === 'google';
    const hasKey = Boolean(getEffectiveMapsKey());
    host.innerHTML = `<div class="home-map-wrap">
      <div class="home-map-top">
        <div class="row gap-xs" style="align-items:center;flex-wrap:wrap">
          <span class="chip ${isJs ? 'chip-sage' : 'chip-sage'}">${icon('checkCircle', 12)} ${isJs ? 'Google Maps JS Live' : 'Google Maps Live'}</span>
          <form class="home-map-search" data-home-map-search-form>
            <input class="input" type="search" name="q" placeholder="Search place or city…" aria-label="Search Google Maps">
            <button class="btn btn-xs btn-soft" type="submit" aria-label="Search">${icon('search', 12)}</button>
          </form>
        </div>
        <div class="row gap-xs" style="flex-wrap:wrap">
          <button class="btn btn-xs btn-soft" type="button" data-home-maps-locate title="Use my current location">${icon('locate', 12)} Locate</button>
          <button class="btn btn-xs ${hasKey ? 'btn-soft' : 'btn-ghost'}" type="button" data-home-maps-cfg title="Optional: add Maps JS key for live GPS route lines">${icon('sliders', 12)} ${hasKey ? 'API Key' : 'JS Key'}</button>
          ${onOpenActivity ? `<a class="btn btn-xs btn-primary" href="#/app/activity">Track route ${icon('arrowRight', 12)}</a>` : ''}
        </div>
      </div>
      <div class="home-map-canvas" data-home-map-host></div>
      ${errMsg ? `<div class="home-map-err">${icon('alert', 14)}<span>${escapeHtml(errMsg)}</span></div>` : ''}
    </div>`;
    const mapHost = host.querySelector('[data-home-map-host]');
    host.querySelector('[data-home-maps-cfg]')?.addEventListener('click', () => openMapsConfigModal(() => load()));
    host.querySelector('[data-home-map-search-form]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = String(new FormData(e.currentTarget).get('q') || '').trim();
      if (!q) return;
      if (adapter?.setQuery) adapter.setQuery(q);
      else toast('Place search works directly inside Google Maps below.', 'info');
    });
    host.querySelector('[data-home-maps-locate]')?.addEventListener('click', () => {
      if (!navigator.geolocation) { toast('Geolocation is not supported in this browser.', 'warning'); return; }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          adapter?.setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
          adapter?.recenter?.();
          toast('Google Map centered on your live GPS location.', 'success');
        },
        () => toast('Allow location permission to center Google Maps on your position.', 'info'),
        { enableHighAccuracy: true, timeout: 10000 },
      );
    });
    return mapHost;
  };

  async function load() {
    const my = ++token;
    if (adapter) { adapter.destroy(); adapter = null; }
    const apiKey = getEffectiveMapsKey();
    const mapHost = paintShell(apiKey ? 'google' : 'google-embed');
    if (apiKey) {
      try {
        const g = await createGoogleMapAdapter(mapHost, apiKey, { interactive: true, zoom: route.length ? 14 : 13 });
        if (destroyed || my !== token) { g.destroy(); return; }
        adapter = g;
        if (route.length) { g.setRoute(route); g.fitRoute(); }
        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => { if (!destroyed && my === token) { g.setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }); if (!route.length) g.recenter(); } },
            () => { /* optional */ },
            { maximumAge: 60000, timeout: 6000 },
          );
        }
        return;
      } catch (err) {
        if (destroyed || my !== token) return;
        const fallbackHost = paintShell('google-embed', `Maps JS key error — showing real HTML Google Maps embed instead.`);
        adapter = createGoogleEmbedMap(fallbackHost, { zoom: 13 });
        if (route.length) adapter.setRoute(route);
        return;
      }
    }
    adapter = createGoogleEmbedMap(mapHost, { zoom: 13 });
    if (route.length) adapter.setRoute(route);
    else if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => { if (!destroyed && my === token) adapter?.setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }); },
        () => { /* keep default real Google Maps center */ },
        { maximumAge: 60000, timeout: 5000 },
      );
    }
  }

  load();
  const onAuthFail = () => {
    if (!destroyed) {
      const fb = paintShell('google-embed', 'Google Maps JS key rejected — showing standard HTML Google Maps embed.');
      adapter?.destroy();
      adapter = createGoogleEmbedMap(fb, { zoom: 13 });
    }
  };
  window.addEventListener('mf:maps-auth-failure', onAuthFail);
  return () => {
    destroyed = true;
    window.removeEventListener('mf:maps-auth-failure', onAuthFail);
    adapter?.destroy();
    adapter = null;
  };
}

// ------------------------------------------------------------------ controller
class StepTracker {
  constructor() {
    this.host = null;
    this.mapHost = null;
    this.map = null;
    this.mapToken = 0;
    this.cfg = { apiKey: null, weightKg: 70, heightCm: 170, strideM: 0.72, dayGoal: 8000, onSaved: null, sensitivity: 'normal' };
    this.status = 'idle'; // idle | tracking | paused | saving | saved
    this.startedAt = null;
    this.startedPerf = 0;
    this.elapsedMs = 0;
    this.lastResumePerf = 0;
    this.steps = 0;
    this.gpsDistanceM = 0;
    this.route = [];
    this.position = null;
    this.lastPoint = null;
    this.watchId = null;
    this.timer = 0;
    this.motionBound = false;
    this.gpsStatus = 'idle';
    this.motionStatus = 'idle';
    this.motionPeak = 0;
    this.message = '';
    this.error = '';
    this.saved = null;
    this.saveError = '';
    this.mapKindLabel = 'Initializing map…';
    this.mapErr = '';
    this.accel = { lp: null, armed: true, lastStepPerf: 0 };
    this.boundMotion = (e) => this.onMotion(e);
    this.boundMotionNoData = () => this.markMotionUnavailable();
  }

  configure(opts) { Object.assign(this.cfg, opts || {}); }

  activeElapsedMs() {
    return this.elapsedMs + (this.status === 'tracking' && this.lastResumePerf ? performance.now() - this.lastResumePerf : 0);
  }

  distanceM() {
    return this.gpsUsable() ? this.gpsDistanceM : Math.max(this.gpsDistanceM, this.steps * this.cfg.strideM);
  }

  gpsUsable() { return this.gpsStatus === 'active' && this.gpsDistanceM > 0; }
  distanceIsEstimated() { return !this.gpsUsable() && this.steps > 0; }

  // ---------------------------------------------------------------- sensors
  async requestMotionPermission() {
    if (typeof DeviceMotionEvent === 'undefined') { this.motionStatus = 'unavailable'; return false; }
    try {
      if (typeof DeviceMotionEvent.requestPermission === 'function') {
        this.motionStatus = 'requesting';
        const res = await DeviceMotionEvent.requestPermission();
        if (res !== 'granted') { this.motionStatus = 'denied'; return false; }
      }
    } catch { this.motionStatus = 'denied'; return false; }
    if (!this.motionBound) {
      window.addEventListener('devicemotion', this.boundMotion);
      this.motionBound = true;
      // Some desktop browsers expose the API but never fire events.
      setTimeout(() => { if (this.status === 'tracking' && this.motionStatus !== 'active') this.markMotionUnavailable(); }, 3500);
    }
    this.motionStatus = 'active';
    return true;
  }

  markMotionUnavailable() {
    if (this.motionStatus === 'active' || this.motionStatus === 'requesting') return;
    this.motionStatus = 'unavailable';
    this.sync();
  }

  onMotion(e) {
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || (a.x == null && a.y == null && a.z == null)) return;
    const raw = { x: Number(a.x) || 0, y: Number(a.y) || 0, z: Number(a.z) || 0 };
    if (this.status !== 'tracking') return;
    if (this.motionStatus !== 'active') { this.motionStatus = 'active'; this.sync(); }
    const lp = this.accel.lp || (this.accel.lp = { ...raw });
    const alpha = 0.82;
    lp.x = alpha * lp.x + (1 - alpha) * raw.x;
    lp.y = alpha * lp.y + (1 - alpha) * raw.y;
    lp.z = alpha * lp.z + (1 - alpha) * raw.z;
    const mag = Math.hypot(raw.x - lp.x, raw.y - lp.y, raw.z - lp.z);
    this.motionPeak = mag;
    const th = (SENSITIVITY[this.cfg.sensitivity] || SENSITIVITY.normal).threshold;
    const now = performance.now();
    if (this.accel.armed && mag > th && now - this.accel.lastStepPerf > 270) {
      this.accel.lastStepPerf = now;
      this.accel.armed = false;
      this.countStep(now);
    } else if (!this.accel.armed && mag < th * 0.55) {
      this.accel.armed = true;
    }
  }

  countStep(now = performance.now()) {
    if (this.status !== 'tracking') return;
    this.steps += 1;
    if (!this.accel.lastStepPerf) this.accel.lastStepPerf = now;
    this.sync();
  }

  startGps() {
    if (!navigator.geolocation) { this.gpsStatus = 'unavailable'; return; }
    if (this.watchId != null) return;
    this.gpsStatus = 'requesting';
    try {
      this.watchId = navigator.geolocation.watchPosition(
        (pos) => this.onGps(pos),
        (err) => {
          this.gpsStatus = err?.code === 1 ? 'denied' : 'unavailable';
          if (this.status === 'tracking' && this.gpsStatus === 'denied') {
            this.message = 'Location permission is off, so distance is estimated from your steps. Enable location for a live GPS route.';
          }
          this.sync();
        },
        { enableHighAccuracy: true, maximumAge: 1500, timeout: 20000 },
      );
    } catch {
      this.gpsStatus = 'unavailable';
    }
  }

  onGps(pos) {
    const lat = Number(pos.coords.latitude); const lng = Number(pos.coords.longitude);
    const accuracy = Number(pos.coords.accuracy);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const wasActive = this.gpsStatus === 'active';
    this.gpsStatus = 'active';
    this.position = { lat, lng, accuracy };
    const now = Date.now();
    const elapsedSec = Math.round(this.activeElapsedMs() / 1000);
    if (this.status === 'tracking') {
      const prev = this.lastPoint;
      if (prev) {
        const d = haversine(prev, { lat, lng });
        const dt = Math.max((now - prev.ms) / 1000, 0.2);
        const speed = d / dt;
        const tooInaccurate = Number.isFinite(accuracy) && accuracy > 65;
        if (!tooInaccurate && d >= 1.2 && d < 70 && speed < 7.5) {
          this.gpsDistanceM += d;
          this.lastPoint = { lat, lng, ms: now };
          this.route.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), t: elapsedSec });
          if (this.route.length > 3000) this.route = this.route.filter((_, i) => i % 2 === 0 || i === this.route.length - 1);
        }
      } else {
        this.lastPoint = { lat, lng, ms: now };
        this.route.push({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), t: elapsedSec });
      }
    }
    this.message = '';
    this.sync();
    if (!wasActive && this.map?.setPosition) this.map.setPosition(this.position);
    if (this.map?.setRoute) this.map.setRoute(this.route);
  }

  stopSensors() {
    if (this.watchId != null) { try { navigator.geolocation.clearWatch(this.watchId); } catch { /* ignore */ } this.watchId = null; }
    if (this.timer) { clearInterval(this.timer); this.timer = 0; }
    if (this.motionBound) { window.removeEventListener('devicemotion', this.boundMotion); this.motionBound = false; }
  }

  // ---------------------------------------------------------------- actions
  async start() {
    if (this.status === 'tracking' || this.status === 'saving') return;
    this.status = 'tracking';
    this.startedAt = new Date();
    this.startedPerf = performance.now();
    this.lastResumePerf = this.startedPerf;
    this.elapsedMs = 0;
    this.steps = 0;
    this.gpsDistanceM = 0;
    this.route = [];
    this.position = null;
    this.lastPoint = null;
    this.saved = null; this.saveError = ''; this.error = '';
    this.gpsStatus = 'requesting';
    this.motionStatus = 'requesting';
    this.message = '';
    this.mapKindLabel = 'Initializing map…';
    this.mapErr = '';
    this.accel = { lp: null, armed: true, lastStepPerf: 0 };
    this.motionPeak = 0;
    this.render();
    await this.requestMotionPermission();
    this.startGps();
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this.sync(), 500);
    this.sync();
    setTimeout(() => { if (this.status === 'tracking' && this.motionStatus !== 'active') this.markMotionUnavailable(); }, 1200);
  }

  pause() {
    if (this.status !== 'tracking') return;
    this.elapsedMs += performance.now() - this.lastResumePerf;
    this.lastResumePerf = 0;
    this.lastPoint = null;
    this.status = 'paused';
    this.render();
  }

  resume() {
    if (this.status !== 'paused') return;
    this.status = 'tracking';
    this.lastResumePerf = performance.now();
    this.lastPoint = null;
    this.render();
  }

  async finish() {
    if (this.status !== 'tracking' && this.status !== 'paused') return;
    if (this.status === 'tracking') this.elapsedMs += performance.now() - this.lastResumePerf;
    this.lastResumePerf = 0;
    const durationMs = Math.max(0, this.elapsedMs);
    if (durationMs < 3000 && this.steps < 2) {
      toast('Track for at least a few seconds before saving.', 'info');
      return;
    }
    this.status = 'saving';
    this.error = '';
    this.saveError = '';
    this.stopSensors();
    this.render();
    const endedAt = new Date(this.startedAt.getTime() + durationMs);
    const distanceKm = this.distanceM() / 1000;
    const payload = {
      mode: 'walking',
      started_at: this.startedAt.toISOString(),
      ended_at: endedAt.toISOString(),
      duration_sec: Math.max(1, Math.round(durationMs / 1000)),
      steps: Math.round(this.steps),
      source: 'device',
      route: this.route.map((p) => ({ lat: p.lat, lng: p.lng, t: p.t })),
    };
    if (distanceKm > 0) payload.distance_km = Number(distanceKm.toFixed(3));
    try {
      const res = await api('/activity/sessions', { method: 'POST', body: payload });
      this.saved = res;
      this.status = 'saved';
      toast('Walk saved to your activity log.', 'success', 'Session complete');
      this.render();
      if (typeof this.cfg.onSaved === 'function') this.cfg.onSaved(res);
    } catch (err) {
      this.status = 'paused';
      this.saveError = err?.message || 'Could not save this session. Please try again.';
      this.render();
    }
  }

  retrySave() {
    if (this.status !== 'paused') return;
    this.status = 'tracking';
    this.lastResumePerf = 0;
    this.finish();
  }

  discard() {
    this.stopSensors();
    this.status = 'idle';
    this.startedAt = null; this.elapsedMs = 0; this.steps = 0; this.gpsDistanceM = 0;
    this.route = []; this.position = null; this.lastPoint = null;
    this.saved = null; this.saveError = ''; this.error = ''; this.message = '';
    this.gpsStatus = 'idle'; this.motionStatus = 'idle';
    this.map?.reset?.();
    this.render();
  }

  setSensitivity(value) {
    this.cfg.sensitivity = SENSITIVITY[value] ? value : 'normal';
    this.render();
  }

  // ---------------------------------------------------------------- rendering
  mount(host) {
    this.host = host;
    if (!host) return;
    this.render();
  }

  detach() {
    // Keep sensors running if a walk is in progress; just release the DOM/map.
    this.host = null; this.mapHost = null;
    if (this.map) { this.map.destroy(); this.map = null; }
  }

  initMap() {
    const token = ++this.mapToken;
    const host = this.mapHost;
    if (!host) return;
    if (this.map) { this.map.destroy(); this.map = null; }
    const updateNote = (text, tone = '') => {
      this.mapKindLabel = text;
      const note = this.host?.querySelector('.step-map-note');
      if (note) { note.textContent = text; note.dataset.tone = tone; }
    };
    const apply = (adapter) => {
      if (token !== this.mapToken || !this.host) { adapter.destroy(); return; }
      this.map = adapter;
      if (adapter.kind === 'google') updateNote('Google Maps JS · Live route & GPS tracking', 'ok');
      else if (this.mapErr) updateNote(`Google Maps HTML embed (${this.mapErr})`, 'warn');
      else updateNote('Google Maps · Live interactive HTML map', 'ok');
      if (this.position) adapter.setPosition(this.position);
      if (this.route.length) adapter.setRoute(this.route);
    };
    const apiKey = this.cfg.apiKey || getEffectiveMapsKey();
    this.mapErr = '';
    if (apiKey && host) {
      updateNote('Connecting to Google Maps…');
      createGoogleMapAdapter(host, apiKey, { interactive: true })
        .then(apply)
        .catch((err) => {
          if (token !== this.mapToken || !this.host) return;
          this.mapErr = err?.message || 'JS key error';
          apply(createGoogleEmbedMap(host));
        });
    } else {
      apply(createGoogleEmbedMap(host));
    }
  }

  chip(text, tone = '') {
    return `<span class="step-chip ${tone}">${icon(tone === 'ok' ? 'checkCircle' : tone === 'warn' ? 'info' : tone === 'bad' ? 'alert' : 'pulse', 12)} ${escapeHtml(text)}</span>`;
  }

  statusChip() {
    if (this.status === 'tracking') return `<span class="step-status is-live"><i></i> Tracking live</span>`;
    if (this.status === 'paused') return `<span class="step-status is-paused"><i></i> Paused</span>`;
    if (this.status === 'saving') return `<span class="step-status is-saving"><i></i> Saving…</span>`;
    if (this.status === 'saved') return `<span class="step-status is-saved">${icon('checkCircle', 13)} Saved to activity</span>`;
    return `<span class="step-status"><i></i> Ready</span>`;
  }

  sensorChips() {
    const out = [];
    if (this.motionStatus === 'active') out.push(this.chip('Motion sensor active', 'ok'));
    else if (this.motionStatus === 'denied') out.push(this.chip('Motion permission denied — use tap to count', 'bad'));
    else if (this.motionStatus === 'unavailable' || this.motionStatus === 'idle') out.push(this.chip(this.status === 'idle' ? 'Motion sensor on start' : 'No motion sensor — tap to add steps', 'warn'));
    else if (this.motionStatus === 'requesting') out.push(this.chip('Requesting motion sensor…'));
    if (this.gpsStatus === 'active') out.push(this.chip(this.position?.accuracy ? `GPS ±${Math.round(this.position.accuracy)} m` : 'GPS active', 'ok'));
    else if (this.gpsStatus === 'denied') out.push(this.chip('Location off — distance estimated from steps', 'warn'));
    else if (this.gpsStatus === 'requesting') out.push(this.chip('Locating by GPS…'));
    else if (this.gpsStatus === 'unavailable') out.push(this.chip('GPS unavailable — distance estimated', 'warn'));
    else out.push(this.chip('GPS on start'));
    return out.join('');
  }

  render() {
    const host = this.host;
    if (!host || !host.isConnected) { this.host = null; return; }
    const status = this.status;
    const running = status === 'tracking';
    const canTap = running;
    const showSaved = status === 'saved' && this.saved;
    const motionHelp = running && this.motionStatus !== 'active'
      ? `<p class="step-help">${icon('info', 14)} <span>${this.motionStatus === 'denied' ? 'Motion access was declined. Tap the step button as you walk to count steps.' : this.motionStatus === 'requesting' ? 'Waiting for the motion sensor to stream data…' : 'No motion sensor detected on this device. Tap the button below to add each step manually.'}</span></p>` : '';
    host.innerHTML = `<section class="card step-tracker ${running ? 'is-tracking' : ''}" id="live-step-tracker">
      <div class="step-head">
        <div>
          <span class="eyebrow">${icon('mapPin', 12)} Live map step counter</span>
          <h3>${running ? 'Your walk is being tracked live' : status === 'paused' ? 'Walk paused' : status === 'saved' ? 'Walk complete' : 'Start a walk and watch every step count'}</h3>
          <p class="card-sub">Uses your phone's motion sensor to count steps and GPS to draw your route and distance on the map. Every number below comes from this live session.</p>
        </div>
        ${this.statusChip()}
      </div>
      <div class="step-body">
        <div class="step-map-panel">
          <div class="step-map-host" data-step-map></div>
          <div class="step-map-overlay-actions">
            <button class="step-map-btn" type="button" data-step-action="maps-cfg" title="Connect or change Google Maps API key">${icon('sliders', 13)}<span>${getEffectiveMapsKey() ? 'Google Maps' : 'Connect Google Maps'}</span></button>
            <button class="step-map-btn" type="button" data-step-action="recenter" title="Recenter on your location">${icon('locate', 13)}</button>
            <button class="step-map-btn" type="button" data-step-action="fit" title="Fit full route">${icon('maximize', 13)}</button>
          </div>
          <div class="step-map-note">${escapeHtml(this.mapKindLabel || '')}</div>
        </div>
        <div class="step-numbers">
          <div class="step-primary">
            <div class="step-big"><strong data-step-steps>${num(Math.round(this.steps))}</strong><span>steps</span></div>
            <div class="step-goal">
              <div class="step-goal-top"><span>Daily goal</span><strong data-step-goal-pct>0%</strong></div>
              <div class="step-goal-bar"><i data-step-goal-bar style="width:0%"></i></div>
              <small data-step-goal-note>of ${num(this.cfg.dayGoal)} steps</small>
            </div>
          </div>
          <div class="step-grid">
            <div class="step-metric"><small>Distance</small><strong data-step-distance>0.00 km</strong><span data-step-distance-src>waiting for data</span></div>
            <div class="step-metric"><small>Duration</small><strong data-step-duration>00:00</strong><span>active time</span></div>
            <div class="step-metric"><small>Pace</small><strong data-step-pace>—</strong><span>per distance</span></div>
            <div class="step-metric"><small>Speed</small><strong data-step-speed>0.0 km/h</strong><span>average</span></div>
            <div class="step-metric"><small>Calories</small><strong data-step-calories>0 kcal</strong><span>walking estimate</span></div>
            <div class="step-metric"><small>Cadence</small><strong data-step-cadence>0 /min</strong><span>steps per minute</span></div>
          </div>
          <div class="step-sensors" data-step-sensors>${this.sensorChips()}</div>
          ${motionHelp}
          <p class="step-message" data-step-message ${this.message ? '' : 'hidden'}>${icon('info', 14)} <span>${escapeHtml(this.message)}</span></p>
          ${this.saveError ? `<p class="step-message danger" role="alert">${icon('alert', 14)} <span>${escapeHtml(this.saveError)}</span></p>` : ''}
          <div class="step-actions">
            ${status === 'idle' || status === 'saved' ? `<button class="btn btn-primary btn-lg" type="button" data-step-action="start">${icon('play', 18)} <span>${status === 'saved' ? 'Start another walk' : 'Start tracking'}</span></button>` : ''}
            ${running ? `<button class="btn btn-soft" type="button" data-step-action="pause">${icon('pause', 16)} <span>Pause</span></button><button class="btn btn-primary" type="button" data-step-action="finish">${icon('stop', 16)} <span>Finish &amp; save</span></button>` : ''}
            ${status === 'paused' ? `<button class="btn btn-primary" type="button" data-step-action="resume">${icon('play', 16)} <span>Resume</span></button><button class="btn btn-soft" type="button" data-step-action="finish">${icon('stop', 16)} <span>Finish &amp; save</span></button><button class="btn btn-ghost danger" type="button" data-step-action="discard">Discard</button>` : ''}
            ${canTap ? `<button class="btn btn-soft step-tap-btn" type="button" data-step-action="tap">${icon('footsteps', 16)} <span>Tap +1 step</span></button>` : ''}
            ${status === 'saved' ? `<button class="btn btn-ghost" type="button" data-step-action="discard">Clear summary</button>` : ''}
          </div>
          ${status === 'idle' ? `<div class="step-setup-row">
            <label class="field"><span class="field-label">Step sensitivity</span><select class="select" data-step-sensitivity>${Object.entries(SENSITIVITY).map(([k, v]) => `<option value="${k}" ${this.cfg.sensitivity === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
            <p class="step-help">${icon('shield', 14)} <span>Allow motion &amp; location when your browser asks. Nothing is shared; your route is saved only when you press Finish.</span></p>
          </div>` : ''}
          ${showSaved ? this.savedSummaryHtml() : ''}
        </div>
      </div>
    </section>`;

    this.mapHost = host.querySelector('[data-step-map]');
    this.initMap();
    host.querySelectorAll('[data-step-action]').forEach((btn) => btn.addEventListener('click', () => {
      const action = btn.dataset.stepAction;
      if (action === 'start') this.start();
      else if (action === 'pause') this.pause();
      else if (action === 'resume') this.resume();
      else if (action === 'finish') this.finish();
      else if (action === 'discard') this.discard();
      else if (action === 'tap') this.countStep();
      else if (action === 'recenter') this.map?.recenter?.();
      else if (action === 'fit') this.map?.fitRoute?.();
      else if (action === 'maps-cfg') openMapsConfigModal((key) => { this.cfg.apiKey = key; this.initMap(); });
    }));
    host.querySelector('[data-step-sensitivity]')?.addEventListener('change', (e) => this.setSensitivity(e.target.value));
    this.sync();
  }

  savedSummaryHtml() {
    const s = this.saved || {};
    return `<div class="step-saved">
      <div class="step-saved-head">${icon('checkCircle', 18)}<strong>Session saved</strong><span>${escapeHtml(s.mode_label || 'Walking')} \u00b7 ${num(s.steps || 0)} steps \u00b7 ${formatDistance(s.distance_km || 0, 2)} \u00b7 ${formatClock(s.duration_sec || 0)}</span></div>
      <div class="metric-strip">
        <div><small>Average pace</small><strong>${s.avg_pace_sec_km ? formatPace(s.avg_pace_sec_km) : '\u2014'}</strong></div>
        <div><small>Average speed</small><strong>${formatSpeed(s.avg_speed_kmh)}</strong></div>
        <div><small>Calories</small><strong>${num(s.calories || 0)} kcal</strong></div>
        <div><small>Stride length</small><strong>${s.stride_length_m ? `${num(s.stride_length_m, 2)} m` : '\u2014'}</strong></div>
        <div><small>GPS points</small><strong>${num((s.route || []).length)}</strong></div>
      </div>
    </div>`;
  }

  // Update live numbers without rebuilding the DOM.
  sync() {
    const host = this.host;
    if (!host || !host.isConnected) return;
    const q = (sel) => host.querySelector(sel);
    const durationSec = this.activeElapsedMs() / 1000;
    const distanceM = this.distanceM();
    const distanceKm = distanceM / 1000;
    const speedKmh = durationSec > 1 ? distanceKm / (durationSec / 3600) : 0;
    const paceSec = distanceKm > 0.02 ? durationSec / distanceKm : null;
    const calories = Math.round(distanceKm * this.cfg.weightKg * 0.75);
    const cadence = durationSec > 10 ? this.steps / (durationSec / 60) : 0;
    const goalPct = this.cfg.dayGoal > 0 ? Math.min(100, (this.steps / this.cfg.dayGoal) * 100) : 0;
    const set = (sel, text) => { const el = q(sel); if (el && el.textContent !== text) el.textContent = text; };
    set('[data-step-steps]', num(Math.round(this.steps)));
    set('[data-step-distance]', formatDistance(distanceKm, 2));
    set('[data-step-distance-src]', this.distanceIsEstimated() ? 'estimated from steps' : (this.gpsUsable() ? 'measured by GPS' : 'waiting for data'));
    set('[data-step-duration]', formatClock(durationSec));
    set('[data-step-pace]', paceSec ? formatPace(paceSec).replace(/^([\d:]+) \//, '$1 /') : '\u2014');
    set('[data-step-speed]', formatSpeed(speedKmh));
    set('[data-step-calories]', `${num(calories)} kcal`);
    set('[data-step-cadence]', `${num(Math.round(cadence))} /min`);
    set('[data-step-goal-pct]', `${num(Math.round(goalPct))}%`);
    set('[data-step-goal-note]', `of ${num(this.cfg.dayGoal)} steps \u00b7 ${num(Math.max(0, this.cfg.dayGoal - Math.round(this.steps)))} to go`);
    const bar = q('[data-step-goal-bar]'); if (bar) bar.style.width = `${goalPct.toFixed(1)}%`;
    const sensors = q('[data-step-sensors]'); if (sensors) { const html = this.sensorChips(); if (sensors.innerHTML !== html) sensors.innerHTML = html; }
    const msg = q('[data-step-message]');
    if (msg) {
      msg.hidden = !this.message;
      const span = msg.querySelector('span'); if (span) span.textContent = this.message;
    }
    if (this.map && this.position) this.map.setPosition(this.position);
    if (this.map && this.route.length) this.map.setRoute(this.route);
    if (typeof this.cfg.onTick === 'function') this.cfg.onTick({ steps: this.steps, distanceM, durationSec });
  }
}

let sharedTracker = null;

export function getStepTracker() {
  if (!sharedTracker) sharedTracker = new StepTracker();
  return sharedTracker;
}

export function computeStrideM(profile) {
  const h = Number(profile?.height_cm);
  const factor = profile?.gender === 'female' ? 0.413 : 0.415;
  if (Number.isFinite(h) && h >= 100) return Math.max(0.5, Math.min(0.95, (h * factor) / 100));
  return 0.72;
}
