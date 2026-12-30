// Three.js scene for the interactive anatomy body map.
// Builds a stylised muscular figure from primitives, each mesh tagged with a muscle id.

const V3 = (x, y, z) => [x, y, z];

export function buildFigure(THREE) {
  const root = new THREE.Group();
  const byId = new Map();
  const mats = new Map();
  const baseMats = [];
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xC9A391, roughness: 0.72, metalness: 0.03, transparent: true, opacity: 1 });
  const baseMat = new THREE.MeshStandardMaterial({ color: 0xB68D7B, roughness: 0.78, metalness: 0.02, transparent: true, opacity: 1 });
  const ivory = new THREE.MeshStandardMaterial({ color: 0xF3E8D4, roughness: 0.6, metalness: 0.08, emissive: 0x6E5B3E, emissiveIntensity: 0.14 });
  baseMats.push(skinMat, baseMat);
  const sphereGeo = new THREE.SphereGeometry(1, 24, 18);
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const matOf = (id) => {
    if (!mats.has(id)) {
      mats.set(id, new THREE.MeshStandardMaterial({ color: new THREE.Color('#C7A091'), roughness: 0.5, metalness: 0.06, transparent: true, opacity: 1 }));
    }
    return mats.get(id);
  };
  const reg = (mesh, id) => {
    if (id) {
      mesh.userData.muscleId = id;
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push(mesh);
      mesh.material = matOf(id);
    }
    root.add(mesh);
    return mesh;
  };
  const ell = (id, x, y, z, sx, sy, sz, rot = {}) => {
    const m = new THREE.Mesh(sphereGeo, id ? matOf(id) : baseMat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz);
    if (rot.x) m.rotation.x = rot.x; if (rot.y) m.rotation.y = rot.y; if (rot.z) m.rotation.z = rot.z;
    return reg(m, id);
  };
  const capGeo = (A, B, r, taper = 1) => {
    const dir = B.clone().sub(A); const dist = dir.length();
    const len = Math.max(0.012, dist - r * 1.05);
    return { geo: new THREE.CapsuleGeometry(r, len, 7, 18), dir, mid: A.clone().add(B).multiplyScalar(0.5), dist };
  };
  const cap = (id, a, b, r, opt = {}) => {
    const A = new THREE.Vector3(...a); const B = new THREE.Vector3(...b);
    const { geo, dir, mid } = capGeo(A, B, r);
    const m = new THREE.Mesh(geo, id ? matOf(id) : baseMat);
    m.position.copy(mid);
    m.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    if (opt.sx || opt.sy || opt.sz) m.scale.set(opt.sx || 1, opt.sy || 1, opt.sz || 1);
    return reg(m, id);
  };
  const both = (side, fn) => { fn(1); fn(-1); };

  // ---------------------------------------------------------------- skin / base
  ell(null, 0, 1.88, 0, 0.15, 0.17, 0.155);           // head
  ell(null, 0, 1.865, 0.12, 0.045, 0.055, 0.04);      // nose / face plane
  ell(null, 0, 1.36, 0, 0.232, 0.225, 0.122);         // ribcage underlay
  ell(null, 0, 1.0, 0, 0.192, 0.155, 0.118);          // pelvis underlay
  both(1, (s) => {}); // no-op keeps symmetric call order tidy

  // ---------------------------------------------------------------- neck & traps
  cap('neck', V3(0, 1.66, 0), V3(0, 1.795, 0), 0.074, { sz: 0.9 });
  both(1, (s) => {
    cap('trapezius', V3(s * 0.05, 1.675, -0.03), V3(s * 0.2, 1.585, -0.045), 0.048, { sz: 0.85 });
    ell('trapezius', s * 0.15, 1.60, -0.04, 0.075, 0.05, 0.045);
  });

  // ---------------------------------------------------------------- chest
  both(1, (s) => {
    ell('pec_major', s * 0.112, 1.405, 0.092, 0.128, 0.102, 0.08, { x: -0.12, z: s * 0.06 });
    cap('pec_minor', V3(s * 0.07, 1.49, 0.108), V3(s * 0.185, 1.468, 0.07), 0.03, { sz: 0.9 });
    for (let i = 0; i < 3; i++) {
      cap('serratus_anterior', V3(s * (0.195 - i * 0.004), 1.325 - i * 0.052, 0.078 - i * 0.012), V3(s * 0.235, 1.303 - i * 0.055, 0.03), 0.02, { sz: 0.8 });
    }
  });

  // ---------------------------------------------------------------- shoulders
  both(1, (s) => {
    ell('ant_deltoid', s * 0.297, 1.54, 0.048, 0.086, 0.095, 0.082);
    ell('lat_deltoid', s * 0.34, 1.525, 0, 0.076, 0.09, 0.086);
    ell('post_deltoid', s * 0.30, 1.54, -0.045, 0.082, 0.09, 0.076);
  });

  // ---------------------------------------------------------------- arms
  both(1, (s) => {
    cap('biceps', V3(s * 0.318, 1.455, 0.028), V3(s * 0.365, 1.225, 0.04), 0.056, { sz: 0.92 });
    cap('triceps', V3(s * 0.325, 1.455, -0.028), V3(s * 0.37, 1.225, -0.032), 0.055, { sz: 0.92 });
    cap('forearms', V3(s * 0.37, 1.19, 0.022), V3(s * 0.404, 0.935, 0.05), 0.05, { sx: 0.86, sz: 0.9 });
    ell(null, s * 0.415, 0.895, 0.055, 0.042, 0.062, 0.036); // hand
  });

  // ---------------------------------------------------------------- back
  both(1, (s) => {
    ell('lats', s * 0.193, 1.285, -0.068, 0.102, 0.19, 0.062, { z: s * -0.27 });
    ell('rhomboids', s * 0.072, 1.485, -0.102, 0.052, 0.095, 0.03, { z: s * 0.34 });
  });

  // ---------------------------------------------------------------- core
  both(1, (s) => {
    cap('obliques', V3(s * 0.122, 1.26, 0.082), V3(s * 0.155, 1.07, 0.066), 0.04, { sz: 0.82 });
    for (const [y, z] of [[1.262, 0.132], [1.172, 0.128], [1.084, 0.122]]) {
      ell('rectus_abdominis', s * 0.047, y, z, 0.045, 0.041, 0.03);
    }
  });
  ell('transverse_abdominis', 0, 1.14, 0.10, 0.105, 0.118, 0.032);

  // ---------------------------------------------------------------- glutes
  both(1, (s) => {
    ell('glute_min', s * 0.072, 0.985, -0.10, 0.04, 0.06, 0.04);
    ell('glute_med', s * 0.163, 1.02, -0.062, 0.055, 0.085, 0.055);
    ell('glute_max', s * 0.098, 0.955, -0.112, 0.112, 0.125, 0.098);
  });

  // ---------------------------------------------------------------- legs
  both(1, (s) => {
    ell(null, s * 0.132, 0.515, 0.02, 0.06, 0.062, 0.062);   // knee
    ell(null, s * 0.14, 0.14, 0, 0.042, 0.05, 0.045);        // ankle
    ell(null, s * 0.14, 0.062, 0.07, 0.062, 0.032, 0.14);    // foot
    cap('quads', V3(s * 0.108, 0.9, 0.035), V3(s * 0.136, 0.56, 0.045), 0.086, { sz: 0.92 });
    ell('quads', s * 0.158, 0.74, 0.02, 0.05, 0.115, 0.062);
    cap('hamstrings', V3(s * 0.10, 0.89, -0.038), V3(s * 0.13, 0.565, -0.04), 0.076, { sz: 0.92 });
    cap('adductors', V3(s * 0.045, 0.88, 0.006), V3(s * 0.072, 0.625, 0.012), 0.05, { sz: 0.9 });
    cap('gastrocnemius', V3(s * 0.132, 0.462, -0.028), V3(s * 0.14, 0.30, -0.046), 0.06, { sz: 0.9 });
    cap('soleus', V3(s * 0.14, 0.30, -0.028), V3(s * 0.142, 0.19, -0.022), 0.047, { sz: 0.9 });
    cap('tibialis', V3(s * 0.128, 0.455, 0.046), V3(s * 0.132, 0.2, 0.03), 0.033, { sz: 0.88 });
  });

  // ---------------------------------------------------------------- skeleton layer
  const skel = new THREE.Group();
  skel.visible = false;
  const sk = (mesh) => { skel.add(mesh); return mesh; };
  const skEll = (x, y, z, sx, sy, sz) => {
    const m = new THREE.Mesh(sphereGeo, ivory); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return sk(m);
  };
  const skCap = (a, b, r) => {
    const A = new THREE.Vector3(...a); const B = new THREE.Vector3(...b);
    const { geo, dir, mid } = capGeo(A, B, r);
    const m = new THREE.Mesh(geo, ivory); m.position.copy(mid); m.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    return sk(m);
  };
  skEll(0, 1.88, -0.005, 0.118, 0.14, 0.128);
  skEll(0, 1.80, 0.06, 0.06, 0.055, 0.055);
  for (let i = 0; i < 13; i++) {
    const t = i / 12; const y = 0.985 + t * 0.635;
    const z = -0.062 + Math.sin(t * Math.PI) * 0.022;
    const m = new THREE.Mesh(boxGeo, ivory); m.position.set(0, y, z); m.scale.set(0.052 - t * 0.008, 0.03, 0.048 - t * 0.006); sk(m);
  }
  for (let i = 0; i < 6; i++) {
    const r = 0.176 - i * 0.013; const y = 1.5 - i * 0.052;
    const rib = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0105, 6, 30, Math.PI * 1.55), ivory);
    rib.rotation.x = Math.PI / 2;
    const g = new THREE.Group(); g.add(rib); g.position.set(0, y, 0.005); g.rotation.y = 0.86; g.rotation.x = -0.06; sk(g);
  }
  const sternum = new THREE.Mesh(boxGeo, ivory); sternum.position.set(0, 1.36, 0.168); sternum.scale.set(0.026, 0.19, 0.018); sk(sternum);
  skEll(0, 0.985, -0.01, 0.165, 0.095, 0.105);
  both(1, (s) => {
    skCap(V3(s * 0.10, 0.965, 0), V3(s * 0.132, 0.53, 0.02), 0.025);
    skEll(s * 0.132, 0.515, 0.03, 0.045, 0.05, 0.045);
    skCap(V3(s * 0.132, 0.505, 0.015), V3(s * 0.14, 0.16, 0), 0.021);
    skCap(V3(s * 0.15, 0.47, -0.005), V3(s * 0.146, 0.19, -0.01), 0.011);
    skEll(s * 0.14, 0.075, 0.06, 0.05, 0.024, 0.115);
    skCap(V3(s * 0.285, 1.55, 0.01), V3(s * 0.36, 1.225, 0.02), 0.021);
    skCap(V3(s * 0.365, 1.21, 0.032), V3(s * 0.402, 0.945, 0.05), 0.015);
    skCap(V3(s * 0.372, 1.21, 0.002), V3(s * 0.406, 0.945, 0.022), 0.011);
    skCap(V3(s * 0.03, 1.59, 0.075), V3(s * 0.24, 1.565, 0.04), 0.013);
  });
  root.add(skel);

  return { root, byId, mats, baseMats, skel, ivory, sphereGeo };
}

export function mountAnatomy3D({ THREE, OrbitControls, canvas, onSelect, onHover }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
  if ('toneMapping' in renderer && THREE.ACESFilmicToneMapping) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
  }
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 40);
  camera.position.set(0.5, 1.22, 4.35);
  scene.add(new THREE.HemisphereLight(0xfff5e8, 0x6e5b52, 1.2));
  const key = new THREE.DirectionalLight(0xfff0dd, 2.35); key.position.set(2.2, 4.2, 4.6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xd9c4ff, 1.55); rim.position.set(-3.2, 2.6, -3.8); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffd9c2, 0.7); fill.position.set(-2, 1.2, 3.2); scene.add(fill);

  const fig = buildFigure(THREE);
  scene.add(fig.root);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.04, 0);
  controls.enableDamping = true; controls.dampingFactor = 0.085;
  controls.enablePan = false; controls.minDistance = 2.55; controls.maxDistance = 6.2;
  controls.rotateSpeed = 0.72; controls.zoomSpeed = 0.8;
  controls.minPolarAngle = 0.7; controls.maxPolarAngle = Math.PI - 0.7;
  controls.autoRotateSpeed = 1.25;
  controls.update();

  const meshes = [];
  fig.byId.forEach((list) => { for (const m of list) meshes.push(m); });
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const tmpColor = new THREE.Color();
  const dimColor = new THREE.Color('#D8C7BC');
  const black = new THREE.Color('#000000');
  const selEm = new THREE.Color('#FFD7A6');
  const hovEm = new THREE.Color('#FFE8CF');
  let state = { heatColor: () => '#C7A091', region: 'all', selectedId: null, hoverId: null, layer: 'muscles' };
  let autoRotate = false;
  let tween = null;
  let raf = 0;
  let disposed = false;
  let hovered = null;
  let pointerPending = null;
  let hoverRaf = 0;
  const down = { x: 0, y: 0, active: false };

  function apply(next) {
    if (next) state = { ...state, ...next };
    const skeleton = state.layer === 'skeleton';
    fig.skel.visible = skeleton;
    for (const [id, mat] of fig.mats) {
      const inRegion = state.region === 'all' || !state.regionOf || state.regionOf(id) === state.region;
      const isSel = id === state.selectedId;
      const isHov = id === state.hoverId;
      tmpColor.set(state.heatColor(id));
      if (skeleton) {
        mat.color.copy(tmpColor); mat.opacity = 0.15; mat.depthWrite = false;
      } else if (!inRegion) {
        mat.color.copy(tmpColor).lerp(dimColor, 0.66); mat.opacity = 0.22; mat.depthWrite = false;
      } else {
        mat.color.copy(tmpColor); mat.opacity = 1; mat.depthWrite = true;
      }
      mat.transparent = mat.opacity < 1;
      mat.emissive.copy(isSel ? selEm : (isHov ? hovEm : black));
      mat.emissiveIntensity = isSel ? 0.45 : (isHov ? 0.24 : 0);
    }
    const baseOpacity = skeleton ? 0.2 : 1;
    for (const m of fig.baseMats) { m.transparent = baseOpacity < 1; m.opacity = baseOpacity; m.depthWrite = baseOpacity >= 1; }
  }

  function resize() {
    const host = canvas.parentElement;
    if (!host) return;
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function flyTo(side, animate = true) {
    const target = controls.target;
    const sign = side === 'back' ? -1 : 1;
    const dest = new THREE.Vector3(0.42 * sign, 1.22, 4.38 * sign);
    if (!animate) {
      camera.position.copy(dest); camera.lookAt(target); controls.update(); tween = null; controls.enabled = true; return;
    }
    const fromOff = camera.position.clone().sub(target);
    const toOff = dest.clone().sub(target);
    const from = new THREE.Spherical().setFromVector3(fromOff);
    const to = new THREE.Spherical().setFromVector3(toOff);
    let dTheta = to.theta - from.theta;
    while (dTheta > Math.PI) dTheta -= Math.PI * 2;
    while (dTheta < -Math.PI) dTheta += Math.PI * 2;
    tween = { from, to, dTheta, t: 0, dur: 0.62 };
    controls.enabled = false;
  }

  function zoom(factor) {
    const off = camera.position.clone().sub(controls.target);
    const len = Math.max(controls.minDistance, Math.min(controls.maxDistance, off.length() * factor));
    off.setLength(len);
    camera.position.copy(controls.target).add(off);
    controls.update();
  }

  function resetView() {
    controls.target.set(0, 1.04, 0);
    flyTo('front', true);
  }

  function cameraSide() {
    const off = camera.position.clone().sub(controls.target);
    const dist = off.length() || 1;
    const k = off.z / dist;
    if (k > 0.16) return { side: 'front', weight: Math.max(0, Math.min(1, (k - 0.16) / 0.28)) };
    if (k < -0.16) return { side: 'back', weight: Math.max(0, Math.min(1, (-k - 0.16) / 0.28)) };
    return { side: 'side', weight: 0 };
  }

  const projVec = new THREE.Vector3();
  function project(anchor, out) {
    projVec.set(anchor[0], anchor[1], anchor[2]);
    projVec.project(camera);
    out.x = (projVec.x * 0.5 + 0.5) * 100;
    out.y = (-projVec.y * 0.5 + 0.5) * 100;
    out.z = projVec.z;
    return out;
  }

  function pick(clientX, clientY) {
    if (state.layer === 'skeleton') return null;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(meshes, false);
    for (const h of hits) {
      const mat = h.object.material;
      if (mat && mat.opacity < 0.45) continue;
      return h.object.userData.muscleId || null;
    }
    return null;
  }

  function setHover(id) {
    if (hovered === id) return;
    hovered = id;
    if (state.hoverId !== id) { state.hoverId = id; apply(); }
    if (onHover) onHover(id);
  }

  const onPointerDown = (e) => { if (e.button != null && e.button !== 0) return; down.x = e.clientX; down.y = e.clientY; down.active = true; if (onHover) onHover(null, true); };
  const onPointerUp = (e) => {
    if (!down.active) return; down.active = false;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (moved > 6) return;
    const id = pick(e.clientX, e.clientY);
    if (id && onSelect) onSelect(id);
  };
  const onPointerMove = (e) => {
    if (e.pointerType === 'touch') return;
    pointerPending = { x: e.clientX, y: e.clientY, left: e.clientX - canvas.getBoundingClientRect().left, top: e.clientY - canvas.getBoundingClientRect().top };
    if (hoverRaf || down.active) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const p = pointerPending; if (!p || disposed) return;
      const id = pick(p.x, p.y);
      setHover(id);
      canvas.style.cursor = id ? 'pointer' : 'grab';
      if (onHover) onHover(id, false, p);
    });
  };
  const onPointerLeave = () => { pointerPending = null; setHover(null); if (onHover) onHover(null, true); };
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);

  let ro = null;
  if (window.ResizeObserver) { ro = new ResizeObserver(() => resize()); ro.observe(canvas.parentElement); }

  const clock = new THREE.Clock();
  function frame() {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, clock.getDelta());
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.dur);
      const k = tween.t < 0.5 ? 2 * tween.t * tween.t : 1 - Math.pow(-2 * tween.t + 2, 2) / 2;
      const sp = new THREE.Spherical(
        tween.from.radius + (tween.to.radius - tween.from.radius) * k,
        tween.from.phi + (tween.to.phi - tween.from.phi) * k,
        tween.from.theta + tween.dTheta * k,
      );
      camera.position.setFromSpherical(sp).add(controls.target);
      camera.lookAt(controls.target);
      if (tween.t >= 1) { tween = null; controls.enabled = true; controls.update(); }
    } else {
      controls.update();
    }
    renderer.render(scene, camera);
  }

  resize();
  apply();
  raf = requestAnimationFrame(frame);

  return {
    apply,
    resize,
    flyTo,
    zoom,
    resetView,
    cameraSide,
    project,
    pick,
    setAuto(on) { autoRotate = Boolean(on); controls.autoRotate = autoRotate; },
    get autoRotate() { return autoRotate; },
    dispose() {
      disposed = true; cancelAnimationFrame(raf); if (hoverRaf) cancelAnimationFrame(hoverRaf);
      if (ro) ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      try { controls.dispose(); } catch { /* ignore */ }
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) { (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose()); }
      });
      try { renderer.dispose(); renderer.forceContextLoss?.(); } catch { /* ignore */ }
    },
  };
}
