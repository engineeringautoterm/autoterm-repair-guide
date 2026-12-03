// 3D view of the AIR-2D for the guide steps.
//
// Units: 1 scene unit = 10 mm (same as the first prototype, so its camera presets still apply).
// The GLBs are in glTF metres, so they are scaled ×100 on load.
// Frame (see CLAUDE.md): X = long axis, inlet/blower at -X, outlet at +X. Y = up (mounting flange at -Y). Z = across.
//
// Each step in the guide JSON says:
//   camera    – a key of CAMERAS below
//   remove    – part ids that are taken off (they slide out and fade)
//   highlight – part ids that pulse orange ("all" = whole heater, no pulse)

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODELS = 'models/';
const S = 100; // metres -> scene units (10 mm)

const CAMERAS = {
  all:  { pos: [26, 16, 30], target: [0, 0, 0] },
  side: { pos: [30, 9, 27], target: [12, 0, 3] },   // aims at hook_1 (outlet end, +Z side)
  top:  { pos: [8, 24, 14], target: [0, 2, 0] },
  plug: { pos: [-6, 15, 19], target: [0.3, 3.4, 3.2] },
  wires: { pos: [-9, 9, 21], target: [-3.5, 2.8, 3.6] },  // glow plug wire joints below the control board + the plug  // glow plug: looking down its axis from outside, a little from the inlet end
};

// Parts that leave the heater fully are hidden once they are out, so they don't block the view.
const HIDE_WHEN_OUT = new Set(['hooks', 'grilles', 'casing_upper', 'casing_lower']);

export async function createScene({ stage, canvas, label, resetBtn, isVisible }) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); }
  catch (e) { throw new Error('WebGL not available'); }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 500);
  cam.position.set(...CAMERAS.all.pos);
  const ctl = new OrbitControls(cam, canvas);
  Object.assign(ctl, { enableDamping: true, enablePan: false, minDistance: 10, maxDistance: 80 });

  scene.add(new THREE.HemisphereLight(0xffffff, 0x553322, 1.3));
  const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(10, 20, 14); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-14, 6, -18); scene.add(fill);

  /* ---------- parts ---------- */
  // P[id] = { group, k: 0..1 how far removed, apply(k) moves it }
  const P = {};
  const part = (id, apply) => { const group = new THREE.Group(); group.name = id; scene.add(group); P[id] = { group, k: 0, apply }; return group; };
  const slide = (g, off) => k => g.position.set(off[0] * k, off[1] * k, off[2] * k);

  const M = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.55, metalness: 0.2 }, o));
  const add = (g, geo, mat, pos, rot) => { const m = new THREE.Mesh(geo, mat); if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot); g.add(m); return m; };
  const R90 = [0, 0, Math.PI / 2], RX = [Math.PI / 2, 0, 0];

  // --- fixed core: heat exchanger, blower, control unit, wiring = colour scan (internals_scan.glb, loaded below) ---
  const core = new THREE.Group(); scene.add(core);

  // --- glow plug parts: simple shapes on the real bushing axis found in the scan ---
  // The brass hex on the scan (S=27 bushing) sits at PLUG_AT, pointing out along PLUG_AXIS.
  // Local frame: +y = out of the heater along the plug axis; negative y = into the combustion chamber.
  const PLUG_AT = new THREE.Vector3(0.32, 3.86, 3.65);
  const PLUG_AXIS = new THREE.Vector3(-0.188, 0.667, 0.721).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), PLUG_AXIS);
  const onAxis = (g, geo, mat, ly, lx = 0, lz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.quaternion.copy(q);
    m.position.copy(new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(PLUG_AT)); g.add(m); return m;
  };
  const along = (d, side = [0, 0, 0]) => PLUG_AXIS.clone().multiplyScalar(d).add(new THREE.Vector3(...side)).toArray();

  const cc = part('plug_housing', () => {});      // ring around the hole ("hole A" / housing)
  onAxis(cc, new THREE.CylinderGeometry(1.9, 1.9, 0.5, 32, 1, true), M(0x7d8186, { metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide }), -0.75);

  const bush = part('bushing', null); bush.userData.off = along(3.5, [-4, 0, 0]);
  onAxis(bush, new THREE.CylinderGeometry(1.6, 1.6, 1.0, 6), M(0xc9a54a, { metalness: 0.8, roughness: 0.35 }), 0);           // S=27 hex
  onAxis(bush, new THREE.CylinderGeometry(1.15, 1.15, 0.9, 24), M(0xb8953e, { metalness: 0.8, roughness: 0.35 }), -0.9);      // thread

  const screen = part('screen', null); screen.userData.off = along(2.5);
  onAxis(screen, new THREE.CylinderGeometry(0.55, 0.55, 1.6, 16, 1, true), M(0xd0d0d0, { wireframe: true }), -1.9);
  // 45° marker: screen hole about 45° from the fuel tube (drawn across the screen, in the plane square to the axis)
  const marker = new THREE.Group(); screen.add(marker); marker.visible = false; marker.userData.noHighlight = true;
  const arm = onAxis(marker, new THREE.CylinderGeometry(0.08, 0.08, 2.4, 8), M(0xff5a1f, { emissive: 0xff5a1f, emissiveIntensity: 0.6 }), -1.9);
  arm.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, Math.PI / 4)));

  const plug = part('glow_plug', null); plug.userData.off = along(5, [3.5, 0, 0]);
  onAxis(plug, new THREE.CylinderGeometry(0.69, 0.69, 0.6, 6), M(0xd5d8db, { metalness: 0.8, roughness: 0.3 }), 0.8);       // S=12 hex
  onAxis(plug, new THREE.CylinderGeometry(0.18, 0.18, 0.8, 12), M(0xe8e8e8, { metalness: 0.6 }), 1.4);                       // terminal
  onAxis(plug, new THREE.CylinderGeometry(0.38, 0.3, 3.2, 16), M(0x9da3a8, { metalness: 0.8 }), -1.1);                        // body + heating tip

  // glow plug connections: contact on the control board + the two black sleeved wire joints below the board
  // (joint positions measured on the scan; owner pointed them out 3 Dec 2026)
  const conn = part('connector', null); conn.userData.off = [0, 3, 1.5];
  add(conn, new THREE.BoxGeometry(1, 0.7, 1.2), M(0xf1f1f1), [-5, 4.4, 3]);
  const sleeve = M(0x1c1c1c, { roughness: 0.8, metalness: 0 });
  add(conn, new THREE.CylinderGeometry(0.42, 0.42, 2.7, 16), sleeve, [-4.55, 2.52, 3.85]);                     // vertical joint
  const j2 = add(conn, new THREE.CylinderGeometry(0.32, 0.32, 2.2, 16), sleeve.clone(), [-3.59, 2.88, 3.75]);   // joint along the heater
  j2.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.09, -0.39, -0.91).normalize());

  for (const id of ['bushing', 'screen', 'glow_plug']) P[id].apply = slide(P[id].group, P[id].group.userData.off);

  // flexible glow plug wires (models/wires.json, traced from the scan and cut out of it).
  // Start of each wire follows the glow plug; when 'connector' is removed the joint end is pulled off by endPull_mm.
  // Weights (1-t)^2 and t^2 along the wire make the middle bend instead of moving stiffly.
  const wireDefs = await fetch(MODELS + 'wires.json').then(r => r.json()).then(j => j.wires).catch(() => []);
  const wires = wireDefs.map(w => {
    const base = w.points_mm.map(p => new THREE.Vector3(...p).multiplyScalar(0.1));
    const len = [0]; for (let i = 1; i < base.length; i++) len.push(len[i - 1] + base[i].distanceTo(base[i - 1]));
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), M(w.colour, { roughness: 0.5, metalness: 0 }));
    conn.add(mesh);
    return { base, t: len.map(l => l / len[len.length - 1]), pull: new THREE.Vector3(...w.endPull_mm).multiplyScalar(0.1), r: w.radius_mm / 10, mesh, key: '' };
  });
  P.connector.noFade = true;            // disconnected wires stay solid
  P.connector.apply = k => {
    const a = P.glow_plug.group.position;
    const key = `${a.x.toFixed(3)},${a.y.toFixed(3)},${a.z.toFixed(3)},${k.toFixed(3)}`;
    for (const w of wires) {
      if (w.key === key) continue;       // rebuild the tube only when something moved
      w.key = key;
      const pts = w.base.map((p, i) => { const t = w.t[i]; return p.clone().addScaledVector(a, (1 - t) ** 2).addScaledVector(w.pull, k * t * t); });
      w.mesh.geometry.dispose();
      w.mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, w.r, 8, false);
    }
  };

  // --- real CAD parts (GLB) ---
  label.textContent = 'Loading 3D…';
  const loader = new GLTFLoader();
  const load = name => loader.loadAsync(MODELS + name + '.glb').then(g => {
    const o = g.scene; o.scale.setScalar(S);
    o.traverse(m => { if (m.isMesh) m.material = m.material.clone(); });
    return o;
  });
  const [meta, upper, lower, gIn, gOut, flange, ...hooks] = await Promise.all([
    fetch(MODELS + 'parts.json').then(r => r.json()),
    load('casing_upper'), load('casing_lower'), load('grille_inlet'), load('grille_outlet'), load('mounting_flange'),
    load('hook_1'), load('hook_2'), load('hook_3'), load('hook_4'),
  ]);
  // scan loads separately so a slow connection still shows the casing first
  load('internals_scan').then(s => core.add(s)).catch(e => console.warn('internals scan not loaded', e));

  core.add(flange); // the flange stays with the heat exchanger
  part('casing_upper', null).add(upper); P.casing_upper.apply = slide(P.casing_upper.group, [0, 9, 0]);
  part('casing_lower', null).add(lower); P.casing_lower.apply = slide(P.casing_lower.group, [0, -9, 0]);

  // grilles: bayonet, so turn ~30° and pull off along the long axis
  const gr = part('grilles', null); gr.add(gIn, gOut);
  P.grilles.apply = k => {
    gIn.position.x = -6 * k; gIn.rotation.x = -0.5 * k;
    gOut.position.x = 6 * k; gOut.rotation.x = 0.5 * k;
  };

  // hooks: each slides off along its own remove_dir from parts.json
  const hk = part('hooks', null);
  const dirs = hooks.map((h, i) => { hk.add(h); return new THREE.Vector3(...meta[`hook_${i + 1}`].remove_dir).multiplyScalar(5); });
  P.hooks.apply = k => hooks.forEach((h, i) => h.position.copy(dirs[i]).multiplyScalar(k));

  label.textContent = 'Casing from CAD · inside from 3D scan · drag to turn';

  /* ---------- step state + animation ---------- */
  let cur = { remove: [], highlight: [] }, goal = null;
  const flame = new THREE.Color(0xff5a1f);
  const setGoal = c => { const p = CAMERAS[c] || CAMERAS.all; goal = { p: new THREE.Vector3(...p.pos), t: new THREE.Vector3(...p.target) }; };
  ctl.addEventListener('start', () => { goal = null; });
  resetBtn.addEventListener('click', () => setGoal(cur.camera));

  const size = () => { const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  new ResizeObserver(size).observe(canvas); size();

  let last = performance.now();
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (!isVisible()) return;
    const ease = 1 - Math.pow(1 - 0.08, dt * 60);
    const pulse = 0.45 + 0.35 * Math.sin(now / 1000 * 4);
    const glowAll = cur.highlight.includes('all');
    for (const id in P) {
      const p = P[id];
      p.k += ((cur.remove.includes(id) ? 1 : 0) - p.k) * ease;
      if (Math.abs(p.k - Math.round(p.k)) < 0.002) p.k = Math.round(p.k);
      p.apply(p.k);
      const hl = !glowAll && cur.highlight.includes(id);
      const gone = p.k > 0.98 && HIDE_WHEN_OUT.has(id);
      p.group.visible = !gone;
      const op = p.noFade ? 1 : 1 - p.k * 0.35;
      p.group.traverse(o => {
        if (!o.isMesh || o.parent?.userData.noHighlight) return;
        const m = o.material;
        if (hl) m.emissive.copy(flame).multiplyScalar(pulse); else m.emissive.setRGB(0, 0, 0);
        m.opacity = op; m.transparent = op < 1;
      });
    }
    if (goal) { cam.position.lerp(goal.p, ease * 0.75); ctl.target.lerp(goal.t, ease * 0.75); if (cam.position.distanceTo(goal.p) < 0.05) goal = null; }
    ctl.update();
    renderer.render(scene, cam);
  });

  return {
    go(step) { cur = step; marker.visible = !!step.screenAngleMarker; setGoal(step.camera); },
  };
}
