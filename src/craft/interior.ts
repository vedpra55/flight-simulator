import * as THREE from 'three';
import { Aircraft, FLAPS } from '../sim/aircraft';
import type { Autopilot } from '../sim/autopilot';
import { DEG, FIXES, FT, KT, PATH, S_END, spdAt } from '../sim/layout';
import { clamp, lerp, rng } from '../sim/terrain';
import { merge } from '../world/land';

const box = (w: number, h: number, l: number, x = 0, y = 0, z = 0, rx = 0) => { const g = new THREE.BoxGeometry(w, h, l); if (rx) g.rotateX(rx); g.translate(x, y, z); return g; };
const cv = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };

// ---------- people ----------
const SKIN = ['#8d5a3b', '#a9704a', '#c68e63', '#7a4a2f', '#d9a679', '#b57d55'], HAIR = ['#1b1412', '#2a1d17', '#0f0d0d', '#4a3226', '#8b8580', '#3a2015'];
const CLOTH = ['#ff6f59', '#2f9db0', '#ffc145', '#f4efe6', '#5b6ee1', '#e8297f', '#3f9b5f', '#ff9a3c', '#8d5fd3', '#27465e', '#f2b5c4', '#d9e7ec'];
function personParts() {
  const head = new THREE.SphereGeometry(0.105, 14, 12); head.scale(0.92, 1.12, 1); head.translate(0, 0.72, -0.02);
  const neck = new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8); neck.translate(0, 0.59, 0);
  const hands = [-1, 1].map(s => { const g = new THREE.SphereGeometry(0.042, 8, 6); g.translate(s * 0.12, 0.17, -0.3); return g; });
  const nose = new THREE.ConeGeometry(0.018, 0.05, 6); nose.rotateX(-Math.PI / 2 - 0.4); nose.translate(0, 0.715, -0.13);
  const skin = merge([head, neck, nose, ...hands].map(g => ({ g, c: '#ffffff' })));
  const eyes = [-1, 1].map(s => { const g = new THREE.SphereGeometry(0.0135, 6, 5); g.translate(s * 0.036, 0.74, -0.117); return g; });
  const mouth = new THREE.TorusGeometry(0.026, 0.005, 5, 10, Math.PI); mouth.rotateZ(Math.PI); mouth.translate(0, 0.69, -0.115);
  const face = merge([...eyes, mouth].map(g => ({ g, c: '#1c1210' })));
  const cap = new THREE.SphereGeometry(0.118, 14, 9, 0, Math.PI * 2, 0, 1.45); cap.scale(0.95, 1.1, 1.02); cap.rotateX(0.42); cap.translate(0, 0.735, 0.005);
  const bun = new THREE.SphereGeometry(0.075, 9, 7); bun.scale(1.15, 1.5, 0.75); bun.translate(0, 0.64, 0.085);
  const torso = new THREE.CapsuleGeometry(0.15, 0.26, 5, 12); torso.scale(1.15, 1, 0.75); torso.translate(0, 0.33, 0.02);
  const arms: THREE.BufferGeometry[] = []; for (const s of [-1, 1]) { const u = new THREE.CapsuleGeometry(0.048, 0.2, 4, 8); u.rotateX(0.35); u.rotateZ(s * 0.12); u.translate(s * 0.205, 0.36, -0.03); const f = new THREE.CapsuleGeometry(0.041, 0.2, 4, 8); f.rotateX(Math.PI / 2 - 0.2); f.rotateY(s * 0.35); f.translate(s * 0.175, 0.2, -0.18); arms.push(u, f); }
  const cloth = merge([torso, ...arms].map(g => ({ g, c: '#ffffff' })));
  const legs: THREE.BufferGeometry[] = []; for (const s of [-1, 1]) { const u = new THREE.CapsuleGeometry(0.068, 0.32, 4, 8); u.rotateX(Math.PI / 2); u.translate(s * 0.09, 0.09, -0.2); const d = new THREE.CapsuleGeometry(0.055, 0.32, 4, 8); d.translate(s * 0.09, -0.15, -0.42); legs.push(u, d); }
  return { skin, face, hair: merge([{ g: cap, c: '#ffffff' }]), long: merge([{ g: cap, c: '#ffffff' }, { g: bun, c: '#ffffff' }]), cloth, legs: merge(legs.map(g => ({ g, c: '#ffffff' }))) };
}

// ---------- cabin ----------
export class Cabin {
  root = new THREE.Group();
  private seatsMeta: { x: number; y: number; z: number; ry: number; k: number }[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  constructor() {
    const G = this.root, FL = -0.92, Z1 = -11.8, Z2 = 10.2, L = Z2 - Z1, rows = Math.round(L / 0.82);
    // wall with real window openings (alpha-tested)
    const [c, g] = cv(2048, 256); const A = (deg: number) => (deg / 360) * 2048;
    g.fillStyle = '#f4efe6'; g.fillRect(0, 0, 2048, 256);
    for (const s of [0, 1]) { g.save(); if (s) { g.translate(2048, 0); g.scale(-1, 1); } g.fillStyle = '#e8e0d2'; g.fillRect(A(92), 0, A(60), 256); g.fillStyle = '#dcd3c3'; g.fillRect(A(91), 0, 5, 256); g.fillRect(A(56), 0, 4, 256); g.fillStyle = 'rgba(0,0,0,.07)'; g.fillRect(A(56), 0, A(36), 3); g.fillStyle = '#d6cfc2'; g.beginPath(); g.roundRect(A(74) - 74, 128 - 72, 148, 144, 54); g.fill(); g.fillStyle = '#fffaf0'; g.beginPath(); g.roundRect(A(74) - 66, 128 - 63, 132, 126, 48); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.roundRect(A(74) - 54, 128 - 50, 108, 100, 40); g.fill(); g.restore(); }
    const wt = new THREE.CanvasTexture(c); wt.colorSpace = THREE.SRGBColorSpace; wt.wrapT = THREE.RepeatWrapping; wt.repeat.set(1, rows); wt.anisotropy = 8;
    const wg = new THREE.CylinderGeometry(1.4, 1.4, L, 48, 1, true); wg.scale(1, 1, 1.12); wg.rotateX(Math.PI / 2); wg.rotateZ(0); // axis → z
    // u=0 must be straight up: cylinder starts at +z before rotation, which becomes -y
    const uv = wg.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) + 0.5) % 1.0001);
    const wallM = new THREE.MeshLambertMaterial({ map: wt, color: '#a9a5a0', alphaTest: 0.5, side: THREE.DoubleSide, emissive: '#fff3df', emissiveMap: wt, emissiveIntensity: 0.08 });
    // fix the wrap seam by rebuilding uv from position
    const wp = wg.getAttribute('position'); const ng = wg.toNonIndexed(); const np = ng.getAttribute('position'), nu = ng.getAttribute('uv'); void wp;
    for (let i = 0; i < np.count; i += 3) { const us = [0, 1, 2].map(k => { let a = Math.atan2(np.getX(i + k), np.getY(i + k) / 1.12) / (Math.PI * 2); if (a < 0) a += 1; return a; }); if (Math.max(...us) - Math.min(...us) > 0.5) us.forEach((v, k) => { if (v < 0.5) us[k] = v + 1; }); us.forEach((v, k) => nu.setX(i + k, v)); }
    wt.wrapS = THREE.RepeatWrapping;
    const wall = new THREE.Mesh(ng, wallM); wall.position.z = (Z1 + Z2) / 2; wall.castShadow = true; G.add(wall);

    const lit = (col: string, e = 0.1) => new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: e });
    const parts: { g: THREE.BufferGeometry; c: string }[] = [];
    parts.push({ g: box(2.5, 0.05, L, 0, FL, (Z1 + Z2) / 2), c: '#4a4457' }, { g: box(0.46, 0.055, L, 0, FL, (Z1 + Z2) / 2), c: '#6a5f78' });
    for (const s of [-1, 1]) { const b = new THREE.CylinderGeometry(0.24, 0.24, L, 14); b.rotateX(Math.PI / 2); b.scale(1.25, 0.8, 1); b.translate(s * 0.84, 0.98, (Z1 + Z2) / 2); parts.push({ g: b, c: '#fbf7ef' }); for (let i = 0; i < rows / 2; i++) parts.push({ g: box(0.012, 0.05, 0.16, s * 0.545, 0.96, Z1 + 0.8 + i * 1.64), c: '#b9b0a2' }); }
    for (const z of [Z1, Z2]) parts.push({ g: box(2.9, 3.2, 0.06, 0, 0.1, z), c: '#efe7d9' });
    parts.push({ g: box(0.62, 1.7, 0.03, 0, -0.05, Z2 - 0.05), c: '#d8cdbb' }, { g: box(0.62, 1.7, 0.03, 0, -0.05, Z1 + 0.05), c: '#d8cdbb' }, { g: box(0.9, 1.9, 0.04, -0.85, -0.05, Z2 - 0.06), c: '#ffab1f' }, { g: box(0.9, 1.9, 0.04, 0.85, -0.05, Z2 - 0.06), c: '#e8297f' });
    const st = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, color: '#b8b3ad', emissive: '#ffe9cf', emissiveIntensity: 0.03 })); st.receiveShadow = true; G.add(st);
    const strip = new THREE.Mesh(merge([box(0.5, 0.02, L, 0, 1.38, (Z1 + Z2) / 2), box(0.03, 0.03, L, -0.52, 0.86, (Z1 + Z2) / 2), box(0.03, 0.03, L, 0.52, 0.86, (Z1 + Z2) / 2)].map(q => ({ g: q, c: '#ffffff' }))), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe3bd').multiplyScalar(0.92) })); G.add(strip);

    // seats
    const seat = merge([
      { g: box(0.44, 0.13, 0.46, 0, 0, -0.05), c: '#3b3350' }, { g: box(0.42, 0.6, 0.1, 0, 0.36, 0.22, 0.13), c: '#3b3350' }, { g: box(0.36, 0.17, 0.115, 0, 0.72, 0.27, 0.13), c: '#ffab1f' },
      { g: box(0.045, 0.05, 0.42, 0.235, 0.2, 0), c: '#8f8a99' }, { g: box(0.36, 0.2, 0.02, 0, 0.36, 0.29, 0.13), c: '#544a6e' }, { g: box(0.3, 0.17, 0.012, 0, 0.6, 0.325, 0.13), c: '#14202c' }, { g: box(0.05, 0.3, 0.3, 0, -0.2, 0), c: '#8f8a99' },
    ]);
    const sM = new THREE.MeshLambertMaterial({ vertexColors: true, color: '#cfcac4', emissive: '#ffffff', emissiveIntensity: 0.02 });
    const list: THREE.Matrix4[] = []; const R = rng(42);
    for (let r = 0; r < 24; r++) { const z = Z1 + 1.55 + r * 0.82; if (z > Z2 - 0.7) break; for (const x of [-0.98, -0.5, 0.5, 0.98]) { list.push(new THREE.Matrix4().makeTranslation(x, FL + 0.42, z)); if (R() < 0.9 && !(x < -0.6 && z > 4.4 && z < 6.6)) this.seatsMeta.push({ x, y: FL + 0.42 + 0.06, z: z + 0.04, ry: (R() - 0.5) * 0.5, k: (R() * 1000) | 0 }); } }
    const sm = new THREE.InstancedMesh(seat, sM, list.length); list.forEach((m, i) => sm.setMatrixAt(i, m)); sm.castShadow = sm.receiveShadow = true; sm.frustumCulled = false; G.add(sm);
    const P = personParts(), n = this.seatsMeta.length;
    const mk = (geo: THREE.BufferGeometry, pick: (k: number, i: number) => string, e = 0.05) => { const m = new THREE.InstancedMesh(geo, lit('#ffffff', e), n); m.material.emissive.set('#000'); const col = new THREE.Color(); this.seatsMeta.forEach((s, i) => m.setColorAt(i, col.set(pick(s.k, i)))); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; G.add(m); this.meshes.push(m); return m; };
    mk(P.skin, k => SKIN[k % 6]); mk(P.face, () => '#1c1210'); mk(P.cloth, k => CLOTH[(k >> 3) % CLOTH.length]); mk(P.legs, k => ['#2c3a55', '#3d3a40', '#6b5844', '#1f2430', '#8a6d4f'][(k >> 5) % 5]); mk(P.hair, k => HAIR[(k >> 2) % 6]); mk(P.long, k => HAIR[(k >> 2) % 6]);
    G.add(Object.assign(new THREE.PointLight('#ffe2bd', 1.1, 9, 1.4), {})); (G.children[G.children.length - 1] as THREE.Object3D).position.set(0, 0.7, -8);
    const l2 = new THREE.PointLight('#ffe2bd', 1.1, 9, 1.4); l2.position.set(0, 0.7, 4); G.add(l2);
    this.update(0, 1, 0);
  }
  private M = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1);
  /** Passengers sway with the aircraft: nz = load factor, bank in radians. */
  update(t: number, nz: number, bank: number) {
    this.seatsMeta.forEach((o, i) => {
      const w = Math.sin(t * (0.5 + (o.k % 7) * 0.1) + o.k); this.e.set(clamp((nz - 1) * 0.25, -0.2, 0.25) + w * 0.015, o.ry * (0.6 + 0.4 * Math.sin(t * 0.23 + o.k)), clamp(bank * 0.12, -0.12, 0.12) + w * 0.012);
      this.M.compose(this.p.set(o.x, o.y + clamp((nz - 1) * -0.03, -0.03, 0.04), o.z), this.q.setFromEuler(this.e), this.s.setScalar(0.94 + (o.k % 9) * 0.013));
      const long = o.k % 5 < 2; for (let k = 0; k < 4; k++) this.meshes[k].setMatrixAt(i, this.M);
      const hide = this.hide; this.meshes[4].setMatrixAt(i, long ? hide : this.M); this.meshes[5].setMatrixAt(i, long ? this.M : hide);
    });
    this.meshes.forEach(m => (m.instanceMatrix.needsUpdate = true));
  }
  private hide = new THREE.Matrix4().makeScale(0, 0, 0);
}

// ---------- flight deck ----------
export class Cockpit {
  root = new THREE.Group();
  private pfd: Screen; private nd: Screen; private eicas: Screen;
  private yokes: THREE.Group[] = []; private levers: THREE.Object3D[] = []; private flapL: THREE.Object3D; private gearL: THREE.Object3D; private sbL: THREE.Object3D; private fo: THREE.Group; private foHead: THREE.Group; private tick = 0;
  static EYE = new THREE.Vector3(-0.5, 0.66, -14.25);
  constructor() {
    const G = this.root, C = Cockpit.EYE;
    // shell with cut-out windows
    const [c, g] = cv(4096, 1024); const X = (deg: number) => 2048 + (deg / 220) * 4096; // 0° = straight ahead
    g.fillStyle = '#4a4e57'; g.fillRect(0, 0, 4096, 1024); const gr = g.createLinearGradient(0, 0, 0, 1024); gr.addColorStop(0, 'rgba(255,255,255,.10)'); gr.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = gr; g.fillRect(0, 0, 4096, 1024);
    const hole = (p: number[][], cut: boolean, grow = 0) => { const cx = p.reduce((a, b) => a + b[0], 0) / p.length, cy = p.reduce((a, b) => a + b[1], 0) / p.length; const q = p.map(([x, y]) => [X(x) + Math.sign(x - cx) * grow, y + Math.sign(y - cy) * grow]); g.beginPath(); q.forEach((_, i) => { const a = q[i], b = q[(i + 1) % q.length]; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (!i) g.moveTo(mx, my); const n = q[(i + 2) % q.length]; g.arcTo(b[0], b[1], (b[0] + n[0]) / 2, (b[1] + n[1]) / 2, 60); }); g.closePath(); if (cut) g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over'; };
    for (const s of [-1, 1]) { const F = [[s * 1.7, 130], [s * 41, 165], [s * 47, 800], [s * 1.7, 800]], S = [[s * 47, 170], [s * 92, 260], [s * 100, 760], [s * 53, 800]]; for (const w of [F, S]) { g.fillStyle = '#23262c'; hole(w, false, 26); g.fillStyle = '#121418'; hole(w, false, 12); hole(w, true); } }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const sg = new THREE.CylinderGeometry(1.0, 1.52, 1.15, 48, 1, true, 0, 1); { // build an open cone patch by hand: angle → x,z around the crew
      const P: number[] = [], U: number[] = [], I: number[] = [], N = 60; for (let i = 0; i <= N; i++) { const u = i / N, a = ((u - 0.5) * 220 + 0) * DEG; for (const [v, r, y] of [[1, 0.98, 1.24], [0, 1.52, 0.12]]) { P.push(Math.sin(a) * r * 1.0, y, -Math.cos(a) * r * 1.02 - 14.05); U.push(u, v); } }
      for (let i = 0; i < N; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } sg.dispose();
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); q.setIndex(I); q.computeVertexNormals();
      const m = new THREE.Mesh(q, new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide })); m.castShadow = true; G.add(m);
    }
    const parts: { g: THREE.BufferGeometry; c: string }[] = []; const add = (q: THREE.BufferGeometry, k: string) => parts.push({ g: q, c: k });
    const roof = new THREE.CircleGeometry(1.06, 40); roof.rotateX(Math.PI / 2); roof.translate(0, 1.235, -14.05); add(roof, '#565a63');
    // main panel, glareshield, sidewalls, floor, rear wall
    const PZ = -15.12, tilt = -0.28;
    add(box(2.42, 0.72, 0.08, 0, 0.02, PZ - 0.04, tilt), '#5d626c'); add(box(2.5, 0.04, 0.36, 0, 0.385, PZ - 0.1, 0.05), '#2b2c33'); add(box(2.5, 0.045, 0.03, 0, 0.375, PZ + 0.085, 0.05), '#1d1f24');
    add(box(2.9, 0.05, 3, 0, -0.98, -14), '#34363d'); add(box(2.9, 2.6, 0.06, 0, 0.2, -12.75), '#6b6f78');
    for (const s of [-1, 1]) { add(box(0.36, 0.5, 1.6, s * 1.24, -0.16, -14.2), '#50545e'); add(box(0.3, 0.02, 1.4, s * 1.2, 0.1, -14.2), '#2b2d33'); add(box(0.05, 1.5, 0.06, s * 1.3, 0.5, -13.0), '#474b54'); }
    // pedestal
    add(box(0.46, 0.5, 1.15, 0, -0.42, -14.5), '#555963'); add(box(0.42, 0.03, 1.1, 0, -0.16, -14.5), '#2a2c32'); add(box(0.42, 0.24, 0.05, 0, -0.17, -15.0, -0.7), '#33363d');
    // overhead panel with switches
    add(box(0.9, 0.05, 0.8, 0, 1.2, -14.25, 0.1), '#3b3e46'); const R = rng(8);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const lit = R(); add(box(0.05, 0.03, 0.045, -0.37 + i * 0.105, 1.165 + j * -0.009 + 0.03, -14.56 + j * 0.088), lit < 0.12 ? '#ffb23e' : lit < 0.2 ? '#e8edf0' : '#1c1e22'); }
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) add(box(0.035, 0.012, 0.03, s * (0.08 + (i % 3) * 0.055), -0.143, -14.3 + ((i / 3) | 0) * 0.06), i % 4 ? '#17181c' : '#dfe3e6');
    // seats
    for (const s of [-1, 1]) { add(box(0.52, 0.14, 0.52, s * 0.52, -0.42, -13.95), '#3a3540'); add(box(0.5, 0.85, 0.13, s * 0.52, 0.02, -13.66, 0.12), '#3a3540'); add(box(0.32, 0.2, 0.1, s * 0.52, 0.56, -13.6, 0.12), '#4c4654'); add(box(0.14, 0.5, 0.2, s * 0.52, -0.7, -13.95), '#25272c'); }
    const body = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.05, flatShading: true })); body.castShadow = body.receiveShadow = true; G.add(body);
    // guidance panel numbers, standby strip
    this.pfd = new Screen(512, 512); this.nd = new Screen(512, 512); this.eicas = new Screen(512, 512);
    const scr = (s: Screen, x: number, w = 0.36, h = 0.36, y = 0.145) => { const bez = new THREE.Mesh(box(w + 0.035, h + 0.035, 0.02), new THREE.MeshStandardMaterial({ color: '#16171b', roughness: 0.5 })), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), s.mat); const q = new THREE.Group(); q.add(bez, m); m.position.z = 0.012; q.position.set(x, y, PZ + 0.012); q.rotation.x = tilt; G.add(q); };
    scr(this.pfd, -0.86); scr(this.nd, -0.44); scr(this.eicas, 0); scr(this.nd, 0.44); scr(this.pfd, 0.86);
    // yokes
    const dark = new THREE.MeshStandardMaterial({ color: '#1f2126', roughness: 0.55 });
    for (const s of [-1, 1]) { const col = new THREE.Group(); col.position.set(s * 0.52, -0.72, -14.72); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 0.62, 10), dark); post.position.y = 0.31; const w = new THREE.Group(); w.position.set(0, 0.62, 0.02); w.rotation.x = -0.25;
      const curve = (k: number) => new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(k * 0.08, -0.03, 0.01), new THREE.Vector3(k * 0.155, 0.01, 0.02), new THREE.Vector3(k * 0.185, 0.1, 0.035), new THREE.Vector3(k * 0.17, 0.17, 0.05)]);
      for (const k of [-1, 1]) w.add(new THREE.Mesh(new THREE.TubeGeometry(curve(k), 18, 0.018, 8), dark)); const hub = new THREE.Mesh(box(0.11, 0.075, 0.04), dark), logo = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), new THREE.MeshBasicMaterial({ color: '#ffab1f' })); logo.position.z = 0.022; w.add(hub, logo); col.add(post, w); G.add(col); col.traverse(o => (o.castShadow = true)); this.yokes.push(col); (col as any).wheel = w; }
    // levers
    const lever = (x: number, z: number, knob: string, w = 0.06) => { const q = new THREE.Group(); q.position.set(x, -0.2, z); const st = new THREE.Mesh(box(0.016, 0.2, 0.022, 0, 0.1), dark), k = new THREE.Mesh(box(w, 0.045, 0.04, 0, 0.21), new THREE.MeshStandardMaterial({ color: knob, roughness: 0.4 })); q.add(st, k); G.add(q); return q; };
    this.levers = [lever(-0.036, -14.66, '#e9ecee', 0.055), lever(0.036, -14.66, '#e9ecee', 0.055)]; this.flapL = lever(0.15, -14.55, '#ffab1f', 0.05); this.sbL = lever(-0.15, -14.6, '#dfe3e6', 0.05);
    this.gearL = new THREE.Group(); this.gearL.position.set(0.225, 0.02, PZ + 0.04); { const st = new THREE.Mesh(box(0.014, 0.014, 0.09, 0, 0, 0.045), dark), wh = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.022, 16), new THREE.MeshStandardMaterial({ color: '#f5f5f5' })); wh.rotation.z = Math.PI / 2; wh.position.z = 0.1; this.gearL.add(st, wh); } G.add(this.gearL);
    // first officer
    const P = personParts(); this.fo = new THREE.Group(); const M = (q: THREE.BufferGeometry, k: string, p: THREE.Object3D) => { const m = new THREE.Mesh(q, new THREE.MeshLambertMaterial({ color: k })); m.castShadow = true; m.receiveShadow = true; p.add(m); return m; };
    M(P.cloth, '#fbfbf8', this.fo); M(P.legs, '#1d2230', this.fo); this.foHead = new THREE.Group(); this.foHead.position.set(0, 0.6, 0); const hh = new THREE.Group(); hh.position.y = -0.6; this.foHead.add(hh); this.fo.add(this.foHead);
    M(P.skin, SKIN[2], hh); M(P.face, '#1c1210', hh); M(P.long, HAIR[0], hh); const hs = M(new THREE.TorusGeometry(0.122, 0.011, 8, 24, Math.PI), '#22242a', hh); hs.position.set(0, 0.745, 0); for (const s of [-1, 1]) { const e = M(new THREE.CylinderGeometry(0.038, 0.038, 0.03, 14), '#22242a', hh); e.rotation.z = Math.PI / 2; e.position.set(s * 0.115, 0.735, 0); } const mic = M(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 6), '#22242a', hh); mic.position.set(-0.09, 0.68, -0.07); mic.rotation.x = 1.2;
    for (const s of [-1, 1]) { const e = M(box(0.07, 0.014, 0.1), '#1d2230', this.fo); e.position.set(s * 0.17, 0.5, 0.01); e.rotation.z = -s * 0.3; for (let i = 0; i < 3; i++) { const b = M(box(0.072, 0.016, 0.012), '#ffc145', this.fo); b.position.set(s * 0.17, 0.501, -0.02 + i * 0.025); b.rotation.z = -s * 0.3; } }
    const tie = M(box(0.035, 0.24, 0.012), '#1d2230', this.fo); tie.position.set(0, 0.42, -0.1);
    this.fo.position.set(0.52, -0.3, -13.93); this.fo.scale.setScalar(1.08); G.add(this.fo);
    const pl = new THREE.PointLight('#cfe4ff', 0.55, 4, 1.2); pl.position.set(0, 0.95, -13.6); G.add(pl); void C;
  }
  update(a: Aircraft, ap: Autopilot, t: number, dt: number, looking: boolean) {
    const roll = a.ap ? clamp((a.phiHold - a.phi) * 4, -1, 1) : a.rollIn, pit = a.ap ? clamp((a.gammaHold - a.gamma) * 6, -1, 1) : a.pitchIn;
    this.yokes.forEach(y => { y.rotation.x = lerp(y.rotation.x, pit * 0.13, dt * 7); const w = (y as any).wheel as THREE.Group; w.rotation.z = lerp(w.rotation.z, -roll * 0.85, dt * 7); });
    const th = a.reverse ? -0.35 : a.throttle; this.levers.forEach(l => (l.rotation.x = lerp(l.rotation.x, 0.5 - th * 1.15, dt * 8)));
    this.flapL.rotation.x = -0.45 + (a.flapPos / 5) * 0.95; this.sbL.rotation.x = lerp(this.sbL.rotation.x, a.spoilerPos > 0.1 ? 0.5 : a.spoilerArmed ? -0.2 : -0.45, dt * 5); this.gearL.rotation.x = lerp(this.gearL.rotation.x, a.gearDown ? 0.55 : -0.55, dt * 6);
    this.foHead.rotation.set(Math.sin(t * 0.31) * 0.08 + (Math.sin(t * 0.17) > 0.6 ? 0.22 : 0), Math.sin(t * 0.23) * 0.35 + (Math.sin(t * 0.11) > 0.7 ? 0.5 : 0), 0);
    if (looking && this.tick++ % 3 === 0) { const k = (this.tick / 3) % 3 | 0; if (k === 0) drawPFD(this.pfd, a, ap); else if (k === 1) drawND(this.nd, a, ap); else drawEICAS(this.eicas, a); }
  }
}

class Screen {
  c: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mat: THREE.MeshBasicMaterial;
  constructor(public w: number, public h: number) { [this.c, this.g] = cv(w, h); this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8; this.mat = new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color(1.05, 1.05, 1.05) }); }
  done() { this.tex.needsUpdate = true; }
}
const F = (g: CanvasRenderingContext2D, s: number, w = 600) => (g.font = `${w} ${s}px "Barlow Condensed", sans-serif`);

function drawPFD(s: Screen, a: Aircraft, ap: Autopilot) {
  const g = s.g, W = s.w; g.fillStyle = '#05070a'; g.fillRect(0, 0, W, W); const cx = 256, cy = 236, k = 8.2; // px per degree
  g.save(); g.beginPath(); g.roundRect(104, 60, 304, 350, 26); g.clip(); g.translate(cx, cy); g.rotate(-a.phi); g.translate(0, (a.theta / DEG) * k);
  g.fillStyle = '#1f86e8'; g.fillRect(-500, -1200, 1000, 1200); g.fillStyle = '#9a5b27'; g.fillRect(-500, 0, 1000, 1200); g.fillStyle = '#fff'; g.fillRect(-500, -1.5, 1000, 3);
  F(g, 20); g.textBaseline = 'middle'; for (let p = -30; p <= 30; p += 5) if (p) { const w = p % 10 ? 26 : 56; g.fillRect(-w, -p * k - 1, w * 2, 2); if (!(p % 10)) { g.textAlign = 'left'; g.fillText(String(Math.abs(p)), w + 8, -p * k); g.textAlign = 'right'; g.fillText(String(Math.abs(p)), -w - 8, -p * k); } } g.restore();
  const gd = ap.guidance(a); g.save(); g.translate(cx, cy); g.strokeStyle = '#ff4fd8'; g.lineWidth = 4; const fy = clamp(-(gd.gamma + a.alpha - a.theta) / DEG * k, -120, 120), fx = clamp((gd.bank - a.phi) / DEG * 4, -110, 110); if (!a.onGround) { g.beginPath(); g.moveTo(-70, fy); g.lineTo(70, fy); g.moveTo(fx, -70); g.lineTo(fx, 70); g.stroke(); }
  g.fillStyle = '#05070a'; g.strokeStyle = '#ffd23e'; g.lineWidth = 5; g.beginPath(); g.moveTo(-90, 0); g.lineTo(-36, 0); g.lineTo(-20, 18); g.moveTo(90, 0); g.lineTo(36, 0); g.lineTo(20, 18); g.stroke(); g.fillStyle = '#ffd23e'; g.fillRect(-4, -4, 8, 8); g.restore();
  // speed and altitude tapes
  const tape = (x: number, w: number, v: number, step: number, px: number, right: boolean) => { g.fillStyle = 'rgba(30,36,46,.95)'; g.fillRect(x, 60, w, 350); g.save(); g.beginPath(); g.rect(x, 60, w, 350); g.clip(); g.fillStyle = '#e9eef2'; F(g, 21); g.textAlign = right ? 'left' : 'right'; for (let q = Math.floor(v / step - 6) * step; q < v + step * 7; q += step) { if (q < 0) continue; const y = cy - (q - v) * px; g.fillRect(right ? x : x + w - 10, y - 1, 10, 2); g.fillText(String(q), right ? x + 16 : x + w - 16, y); } g.restore(); g.fillStyle = '#000'; g.strokeStyle = '#fff'; g.lineWidth = 2; g.fillRect(x, cy - 21, w, 42); g.strokeRect(x, cy - 21, w, 42); g.fillStyle = '#5bff8a'; F(g, 32, 700); g.textAlign = 'center'; g.fillText(String(Math.round(v)), x + w / 2, cy + 1); };
  tape(8, 88, a.ias / KT, 10, 3.2, false); tape(416, 90, Math.max(0, a.pos.y / FT), 100, 0.32, true);
  g.fillStyle = '#ff7be3'; F(g, 24, 700); g.textAlign = 'center'; g.fillText(String(Math.round(spdAt(ap.s))), 52, 40); g.fillText(String(Math.round(ap.targetAlt / FT / 100) * 100), 460, 40); g.fillStyle = ap.on ? '#5bff8a' : '#8d98a5'; g.fillText(ap.on ? 'AP  LNAV  VNAV' : 'MANUAL', 256, 34);
  g.fillStyle = '#fff'; F(g, 30, 700); g.fillText(String(Math.round(a.psi / DEG) || 360).padStart(3, '0') + '°', 256, 440); F(g, 24); g.fillStyle = '#5bff8a'; g.fillText(`${Math.round(a.vs / FT * 60 / 50) * 50} fpm`, 456, 440); if (a.agl < 760) { g.fillStyle = '#ffd23e'; F(g, 30, 700); g.fillText(String(Math.max(0, Math.round(a.agl / FT))), 256, 390); }
  s.done();
}
function drawND(s: Screen, a: Aircraft, ap: Autopilot) {
  const g = s.g; g.fillStyle = '#05070a'; g.fillRect(0, 0, 512, 512); g.save(); g.translate(256, 400); const range = 14000, k = 330 / range;
  g.strokeStyle = '#4b5664'; g.lineWidth = 2; for (const r of [165, 330]) { g.beginPath(); g.arc(0, 0, r, Math.PI * 1.12, Math.PI * 1.88); g.stroke(); }
  g.save(); g.rotate(-a.psi); g.strokeStyle = '#ff4fd8'; g.lineWidth = 4; g.beginPath(); let st = false; for (let i = Math.max(0, ap.idx - 60); i < Math.min(PATH.length, ap.idx + 260); i += 3) { const x = (PATH[i].x - a.pos.x) * k, y = (PATH[i].z - a.pos.z) * k; st ? g.lineTo(x, y) : g.moveTo(x, y); st = true; } g.stroke();
  F(g, 24); for (const f of FIXES) { const x = (f.x - a.pos.x) * k, y = (f.z - a.pos.z) * k; if (Math.hypot(x, y) > 480) continue; g.save(); g.translate(x, y); g.rotate(a.psi); g.fillStyle = '#7fe9ff'; g.beginPath(); g.moveTo(0, -8); g.lineTo(8, 0); g.lineTo(0, 8); g.lineTo(-8, 0); g.fill(); g.textAlign = 'left'; g.fillText(f.name, 13, 5); g.restore(); }
  for (let d = 0; d < 360; d += 30) { g.save(); g.rotate(d * DEG); g.translate(0, -345); g.fillStyle = '#dfe6ec'; g.textAlign = 'center'; g.fillText(String(d / 10 || 36), 0, 0); g.restore(); } g.restore();
  g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, -16); g.lineTo(0, 22); g.moveTo(-18, 2); g.lineTo(18, 2); g.moveTo(-8, 18); g.lineTo(8, 18); g.stroke(); g.restore();
  F(g, 26, 700); g.textAlign = 'left'; g.fillStyle = '#5bff8a'; g.fillText(`GS ${Math.round(a.gs / KT)}`, 16, 34); g.textAlign = 'right'; g.fillStyle = '#7fe9ff'; g.fillText(`GOA ${((S_END - ap.s) / 1852).toFixed(1)} NM`, 496, 34); s.done();
}
function drawEICAS(s: Screen, a: Aircraft) {
  const g = s.g; g.fillStyle = '#05070a'; g.fillRect(0, 0, 512, 512); g.textAlign = 'center';
  a.n1.forEach((n, i) => { const x = 140 + i * 232, y = 130; g.lineWidth = 8; g.strokeStyle = '#38424e'; g.beginPath(); g.arc(x, y, 78, Math.PI * 0.75, Math.PI * 2.1); g.stroke(); g.strokeStyle = '#5bff8a'; g.beginPath(); g.arc(x, y, 78, Math.PI * 0.75, Math.PI * (0.75 + 1.35 * clamp(n, 0, 1))); g.stroke(); g.fillStyle = '#fff'; F(g, 40, 700); g.fillText((n * 100).toFixed(0), x, y + 12); }); g.fillStyle = '#8d98a5'; F(g, 24); g.fillText('N1 %', 256, 118);
  g.textAlign = 'left'; const row = (y: number, l: string, v: string, c: string) => { g.fillStyle = '#8d98a5'; F(g, 27); g.fillText(l, 50, y); g.fillStyle = c; F(g, 30, 700); g.fillText(v, 230, y); };
  row(280, 'FLAPS', FLAPS[a.flapIdx].name, Math.abs(a.flapPos - a.flapIdx) > 0.05 ? '#ffd23e' : '#5bff8a'); row(325, 'GEAR', a.gearPos > 0.97 ? 'DOWN' : a.gearPos < 0.03 ? 'UP' : 'MOVING', a.gearPos > 0.97 || a.gearPos < 0.03 ? '#5bff8a' : '#ffd23e'); row(370, 'SPOILERS', a.spoilerPos > 0.05 ? 'OUT' : a.spoilerArmed ? 'ARMED' : 'STOWED', '#5bff8a'); row(415, 'AUTOBRAKE', a.autobrake ? 'MED' : 'OFF', '#5bff8a'); row(460, 'PARK BRK', a.parking ? 'SET' : 'OFF', a.parking ? '#ffd23e' : '#5bff8a'); s.done();
}
