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
  plug: { pos: [-11, 8, -25], target: [-8, -0.5, -3] }, // glow plug side: looking along +Z at the plug hole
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

  // --- placeholder internals (replace with scans / R&D CAD) ---
  const core = new THREE.Group(); scene.add(core);
  add(core, new THREE.BoxGeometry(16, 6, 6), M(0xa7adb4, { metalness: 0.6 }), [1.5, 0, 0]);                    // heat exchanger
  for (let x = -6; x <= 9; x += 1) add(core, new THREE.BoxGeometry(0.18, 7.8, 7.8), M(0xc2c7cc, { metalness: 0.6 }), [x, 0, 0]); // fins
  add(core, new THREE.CylinderGeometry(4.4, 4.4, 2.2, 40), M(0x262626), [-13.4, 0, 0], R90);                  // blower
  add(core, new THREE.CylinderGeometry(1, 1, 2.4, 20), M(0x111111), [-13.4, 0, 0], R90);
  add(core, new THREE.BoxGeometry(7, 1, 4), M(0x2b2b2b), [2, 4.4, 0]);                                         // control unit
  add(core, new THREE.BoxGeometry(6.2, 0.2, 3.4), M(0x1f6f3f), [2, 5, 0]);

  const CCX = -8; // combustion chamber centre, X = -80 mm
  const cc = part('plug_housing', () => {});
  add(cc, new THREE.CylinderGeometry(2.6, 2.6, 5.8, 40), M(0x8d8f91, { metalness: 0.7, roughness: 0.35 }), [CCX, 0, 0], R90);
  add(cc, new THREE.CylinderGeometry(1.15, 1.15, 0.6, 24), M(0x666a6e, { metalness: 0.7 }), [CCX, 0, -2.6], RX);

  const conn = part('connector', null); conn.userData.off = [0, 3, 0];
  add(conn, new THREE.BoxGeometry(1, 0.7, 1.2), M(0xf1f1f1), [-1.6, 4.4, 1.3]);

  const bush = part('bushing', null); bush.userData.off = [-3, -4, -5];
  add(bush, new THREE.CylinderGeometry(1.25, 1.25, 1.2, 6), M(0xb8bcc0, { metalness: 0.8, roughness: 0.3 }), [CCX, 0, -3.5], RX);

  const screen = part('screen', null); screen.userData.off = [0, 0, -3];
  add(screen, new THREE.CylinderGeometry(0.55, 0.55, 1.6, 16, 1, true), M(0xd0d0d0, { wireframe: true }), [CCX, 0, -2.2], RX);
  // 45° marker: screen hole about 45° from the fuel tube
  const marker = new THREE.Group(); marker.position.set(CCX, 0, -2.2); marker.rotation.z = Math.PI / 4; marker.visible = false; screen.add(marker);
  add(marker, new THREE.CylinderGeometry(0.08, 0.08, 2.2, 8), M(0xff5a1f, { emissive: 0xff5a1f, emissiveIntensity: 0.6 }), [0, 1.1, 0]);
  marker.userData.noHighlight = true;

  const plug = part('glow_plug', null); plug.userData.off = [3, -4.5, -7];
  add(plug, new THREE.CylinderGeometry(0.35, 0.35, 3.4, 16), M(0x9da3a8, { metalness: 0.8 }), [CCX, 0, -3.6], RX);
  add(plug, new THREE.CylinderGeometry(0.72, 0.72, 0.8, 6), M(0xd5d8db, { metalness: 0.8, roughness: 0.3 }), [CCX, 0, -5.5], RX);

  for (const id of ['connector', 'bushing', 'screen', 'glow_plug']) P[id].apply = slide(P[id].group, P[id].group.userData.off);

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

  label.textContent = 'Casing from CAD · inside is placeholder · drag to turn';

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
      const op = 1 - p.k * 0.35;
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
