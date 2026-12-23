import * as THREE from 'three';
import { Aircraft } from '../sim/aircraft';
import type { Autopilot } from '../sim/autopilot';
import { DEG, DEST, FIXES, FT, KT, PATH, S_END, spdAt } from '../sim/layout';
import { clamp, lerp, rng } from '../sim/terrain';
import { merge } from '../world/land';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { G as GL, T } from '../assets';

const box = (w: number, h: number, l: number, x = 0, y = 0, z = 0, rx = 0) => { const g = new THREE.BoxGeometry(w, h, l); if (rx) g.rotateX(rx); g.translate(x, y, z); return g; };
export const cv = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };

export const rbox = (w: number, h: number, l: number, x = 0, y = 0, z = 0, rx = 0, r = 0.03, rz = 0) => { const g = new RoundedBoxGeometry(w, h, l, 2, Math.min(r, w / 2.01, h / 2.01, l / 2.01)); if (rz) g.rotateZ(rz); if (rx) g.rotateX(rx); g.translate(x, y, z); return g; };
export const rep = (t: THREE.Texture, size: number) => { const c = t.clone(); c.repeat.set(1 / size, 1 / size); c.needsUpdate = true; return c; };
export const mat = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.75, ...o });
export const paint = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => { const [c, g] = cv(w, h); draw(g); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
/** A flat panel with something drawn on it, facing +z before rotation. `glow` lights the print after dark. */
export function plate(w: number, h: number, t: THREE.Texture, glow: THREE.MeshStandardMaterial[] | null, rough = 0.6) { const m = mat({ map: t, roughness: rough }); if (glow) { m.emissive.set('#ffd9a8'); m.emissiveMap = t; m.emissiveIntensity = 0; glow.push(m); } const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.receiveShadow = true; return q; }

// ---------- people ----------
export const sway = { value: new THREE.Vector2() };
/** Scanned-skin people, seated. Heads look around and shoulders lean with the aircraft, all in the vertex shader. */
export function crowd(k: number, at: THREE.Matrix4[]) {
  const { geo, map } = T.people[k], m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide });
  m.onBeforeCompile = s => { s.uniforms.uT = GL.uT; s.uniforms.uSw = sway; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; uniform vec2 uSw;').replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = instanceMatrix[3].x*3.1 + instanceMatrix[3].z*7.3, hd = smoothstep(.49,.60,position.y), up = max(position.y,0.);
      float yw = hd*(sin(uT*.23+ph)*sin(uT*.11+ph*2.)*.30 + sin(uT*.41+ph)*.05), pt = hd*(sin(uT*.17+ph*3.)*.07 - .02); vec3 q = transformed - vec3(0.,.55,.05);
      q.yz = mat2(cos(pt),sin(pt),-sin(pt),cos(pt))*q.yz; q.xz = mat2(cos(yw),sin(yw),-sin(yw),cos(yw))*q.xz; transformed = q + vec3(0.,.55,.05);
      transformed.x += up*up*(uSw.x + sin(uT*.6+ph)*.012); transformed.z += up*up*(-uSw.y + sin(uT*.43+ph*2.)*.010); transformed.y += .004*sin(uT*1.3+ph)*smoothstep(.15,.4,position.y);`); };
  const q = new THREE.InstancedMesh(geo, m, at.length); at.forEach((M, i) => q.setMatrixAt(i, M)); q.frustumCulled = false; q.receiveShadow = true; return q;
}

// ---------- cabin ----------
export class Cabin {
  root = new THREE.Group(); private led: THREE.MeshBasicMaterial; private wall: THREE.MeshLambertMaterial; private lamps: THREE.PointLight[] = [];
  constructor() {
    const G = this.root, FL = -0.92, Z1 = -11.8, Z2 = 10.2, L = Z2 - Z1, Zm = (Z1 + Z2) / 2, rows = Math.round(L / 0.82), R = rng(42);
    // moulded wall lining: one bay per row, with a real opening for the window
    const [c, g] = cv(2048, 512); const A = (deg: number) => (deg / 360) * 2048, q0 = 512;
    g.fillStyle = '#e4e1da'; g.fillRect(0, 0, 2048, q0);
    for (const s of [0, 1]) { g.save(); if (s) { g.translate(2048, 0); g.scale(-1, 1); }
      const v = g.createLinearGradient(A(50), 0, A(125), 0); v.addColorStop(0, '#efece6'); v.addColorStop(0.45, '#e6e3dc'); v.addColorStop(0.6, '#d9d4ca'); v.addColorStop(1, '#b9b2a6'); g.fillStyle = v; g.fillRect(A(50), 0, A(80), q0);
      g.fillStyle = '#6f6a72'; g.fillRect(A(121), 0, A(40), q0); g.fillStyle = '#3f3b43'; g.fillRect(A(120.4), 0, 4, q0); // carpeted dado
      const e = g.createLinearGradient(0, 0, 0, 40); e.addColorStop(0, 'rgba(40,34,28,.34)'); e.addColorStop(0.12, 'rgba(40,34,28,.12)'); e.addColorStop(1, 'rgba(40,34,28,0)'); g.fillStyle = e; g.fillRect(A(50), 0, A(71), 40); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(A(50), 509, A(71), 3);
      const cx = A(74); for (let i = 0; i < 16; i++) { const o = 84 - i * 2, k = i / 15; g.fillStyle = `rgb(${lerp(226, 176, k)},${lerp(223, 171, k)},${lerp(216, 162, k)})`; g.beginPath(); g.roundRect(cx - o * 0.86, q0 / 2 - o * 1.5, o * 1.72, o * 3, o * 0.72); g.fill(); }
      g.strokeStyle = 'rgba(255,255,255,.65)'; g.lineWidth = 2; g.beginPath(); g.roundRect(cx - 73, q0 / 2 - 126, 146, 252, 60); g.stroke();
      g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.roundRect(cx - 45, q0 / 2 - 78, 90, 156, 40); g.fill(); g.restore(); }
    const wt = new THREE.CanvasTexture(c); wt.colorSpace = THREE.SRGBColorSpace; wt.wrapT = wt.wrapS = THREE.RepeatWrapping; wt.repeat.set(1, rows); wt.anisotropy = 8;
    const wg = new THREE.CylinderGeometry(1.4, 1.4, L, 72, 1, true); wg.scale(1, 1, 1.12); wg.rotateX(Math.PI / 2);
    this.wall = new THREE.MeshLambertMaterial({ map: wt, color: '#b8b5b0', alphaTest: 0.5, side: THREE.DoubleSide, emissive: '#fff0dc', emissiveMap: wt, emissiveIntensity: 0.08 });
    const ng = wg.toNonIndexed(), np = ng.getAttribute('position'), nu = ng.getAttribute('uv'); // u = 0 is straight up
    for (let i = 0; i < np.count; i += 3) { const us = [0, 1, 2].map(k => { let a = Math.atan2(np.getX(i + k), np.getY(i + k) / 1.12) / (Math.PI * 2); if (a < 0) a += 1; return a; }); if (Math.max(...us) - Math.min(...us) > 0.5) us.forEach((v, k) => { if (v < 0.5) us[k] = v + 1; }); us.forEach((v, k) => nu.setX(i + k, v)); }
    const wall = new THREE.Mesh(ng, this.wall); wall.position.z = Zm; wall.castShadow = true; G.add(wall);
    const winZ = (i: number) => Z1 + (i + 0.5) * (L / rows);
    // window blinds, pulled to wherever each passenger likes
    { const at: THREE.Matrix4[] = [], e = new THREE.Euler(), q = new THREE.Quaternion(); for (let i = 0; i < rows; i++) for (const s of [-1, 1]) { const k = R(); const h = k < 0.6 ? 0.05 : k < 0.85 ? 0.05 + R() * 0.2 : 0.42; if (i > 19 && i < 23 && s < 0) continue; at.push(new THREE.Matrix4().compose(new THREE.Vector3(s * (1.372 - (0.21 - h / 2) * 0.3), 0.432 + 0.21 - h / 2, winZ(i)), q.setFromEuler(e.set(0, 0, s * 0.31)), new THREE.Vector3(1, h, 1)).clone()); }
      const m = new THREE.InstancedMesh(new THREE.BoxGeometry(0.008, 1, 0.3), mat({ color: '#d5d0c6', roughness: 0.6 }), at.length); at.forEach((M, i) => m.setMatrixAt(i, M)); m.castShadow = true; m.frustumCulled = false; G.add(m); }

    // overhead bins, passenger units, aisle, bulkheads
    const pl: { g: THREE.BufferGeometry; c: string }[] = [], dk: typeof pl = [], prof = new THREE.Shape(); prof.moveTo(0.50, 0.93); prof.bezierCurveTo(0.44, 1.02, 0.45, 1.2, 0.60, 1.31); prof.lineTo(0.98, 1.12); prof.lineTo(1.22, 0.80); prof.lineTo(0.62, 0.86); prof.closePath();
    const binL = L / 14; for (const s of [-1, 1]) for (let i = 0; i < 14; i++) { const e = new THREE.ExtrudeGeometry(prof, { depth: binL - 0.014, bevelEnabled: false, curveSegments: 12 }); if (s < 0) { e.scale(-1, 1, 1); const ix = e.getAttribute('position'), nn = e.getAttribute('normal'); for (let k = 0; k < ix.count; k += 3) for (const at of [ix, nn]) { const t = [at.getX(k), at.getY(k), at.getZ(k)]; at.setXYZ(k, at.getX(k + 1), at.getY(k + 1), at.getZ(k + 1)); at.setXYZ(k + 1, t[0], t[1], t[2]); } e.computeVertexNormals(); } e.translate(0, 0, Z1 + i * binL); pl.push({ g: e, c: '#e9e6df' }); dk.push({ g: rbox(0.012, 0.035, 0.15, s * 0.478, 1.0, Z1 + (i + 0.5) * binL, 0, 0.005), c: '#8f8b84' }); }
    for (let i = 0; i < rows - 1; i++) for (const s of [-1, 1]) { const z = Z1 + 1.35 + i * 0.82; dk.push({ g: rbox(0.26, 0.012, 0.2, s * 0.86, 0.832, z, 0, 0.005, s * -0.1), c: '#c9c5bc' }); for (const x of [0.78, 0.93]) { const v = new THREE.CylinderGeometry(0.02, 0.024, 0.018, 12); v.translate(s * x, 0.822 - (x - 0.86) * 0.1, z); dk.push({ g: v, c: '#5d5a58' }); } }
    for (const z of [Z1, Z2]) pl.push({ g: box(2.9, 3.2, 0.06, 0, 0.1, z), c: '#d8d3c8' }); pl.push({ g: rbox(0.6, 1.72, 0.05, 0, -0.05, Z2 - 0.05), c: '#bfb8ab' }, { g: rbox(0.6, 1.72, 0.05, 0, -0.05, Z1 + 0.05), c: '#bfb8ab' });
    dk.push({ g: rbox(0.03, 0.14, 0.03, 0.22, -0.02, Z2 - 0.09), c: '#8f8b84' }, { g: rbox(0.03, 0.14, 0.03, 0.22, -0.02, Z1 + 0.09), c: '#8f8b84' }); for (const s of [-1, 1]) pl.push({ g: rbox(0.86, 1.8, 0.1, s * 0.8, 0.0, Z2 - 0.1), c: '#c98a2e' });
    const plastic = new THREE.Mesh(merge(pl), new THREE.MeshLambertMaterial({ vertexColors: true, color: '#c4c1bc', emissive: '#ffe9cf', emissiveIntensity: 0.05 })), trim = new THREE.Mesh(merge(dk), mat({ vertexColors: true, roughness: 0.4 })); plastic.receiveShadow = true; G.add(plastic, trim);
    const floor = new THREE.Mesh(merge([{ g: box(2.5, 0.05, L, 0, FL, Zm), c: '#3f3f43' }, { g: box(0.47, 0.054, L, 0, FL, Zm), c: '#4b4b50' }]), new THREE.MeshLambertMaterial({ vertexColors: true, map: rep(T.carpet, 0.5) })); (floor.material as THREE.MeshLambertMaterial).color.setScalar(2); floor.receiveShadow = true; G.add(floor);
    this.led = new THREE.MeshBasicMaterial({ color: '#ffe3bd' }); G.add(new THREE.Mesh(merge([box(0.3, 0.02, L, 0, 1.45, Zm), box(0.05, 0.02, L, -0.63, 1.33, Zm), box(0.05, 0.02, L, 0.63, 1.33, Zm)].map(q => ({ g: q, c: '#ffffff' }))), this.led));
    const exit = plate(0.3, 0.12, paint(256, 100, q => { q.fillStyle = '#0d5a33'; q.fillRect(0, 0, 256, 100); q.fillStyle = '#d9ffe6'; F(q, 82, 700); q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('EXIT', 128, 54); }), null); exit.position.set(0, 1.12, Z2 - 0.09); exit.rotation.y = Math.PI; (exit.material as THREE.MeshStandardMaterial).emissive.set('#6fe09c'); (exit.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.4; G.add(exit);

    // seats: stitched fabric, leather headrest covers, screens, trays and pockets
    const fab = merge([
      { g: rbox(0.45, 0.14, 0.48, 0, 0, -0.05, 0, 0.05), c: '#33353c' }, { g: rbox(0.45, 0.62, 0.1, 0, 0.36, 0.22, 0.13, 0.045), c: '#33353c' }, { g: rbox(0.075, 0.5, 0.12, -0.185, 0.33, 0.185, 0.13, 0.035), c: '#3d4048' }, { g: rbox(0.075, 0.5, 0.12, 0.185, 0.33, 0.185, 0.13, 0.035), c: '#3d4048' }, { g: rbox(0.075, 0.08, 0.44, -0.185, 0.055, -0.06, 0, 0.03), c: '#3d4048' }, { g: rbox(0.075, 0.08, 0.44, 0.185, 0.055, -0.06, 0, 0.03), c: '#3d4048' }, { g: rbox(0.38, 0.22, 0.03, 0, 0.17, 0.262, 0.13, 0.012), c: '#26282d' }]);
    const lea = merge([{ g: rbox(0.36, 0.2, 0.11, 0, 0.73, 0.268, 0.13, 0.05), c: '#2b2d33' }, { g: rbox(0.37, 0.165, 0.13, 0, 0.752, 0.27, 0.13, 0.055), c: '#b9853a' }, { g: rbox(0.055, 0.045, 0.4, 0.24, 0.2, 0.0, 0, 0.02), c: '#23252d' }]);
    const hard = merge([{ g: rbox(0.4, 0.4, 0.02, 0, 0.45, 0.282, 0.13, 0.008), c: '#8f9097' }, { g: rbox(0.36, 0.2, 0.018, 0, 0.39, 0.298, 0.13, 0.008), c: '#b4b5b9' }, { g: rbox(0.05, 0.022, 0.012, 0, 0.505, 0.325, 0.13, 0.004), c: '#5a5b60' }, { g: rbox(0.29, 0.18, 0.014, 0, 0.62, 0.322, 0.13, 0.008), c: '#121316' }, { g: rbox(0.04, 0.24, 0.05, 0.2, 0.06, 0.0, 0, 0.01), c: '#8f9097' }, { g: rbox(0.04, 0.34, 0.04, -0.16, -0.22, 0.1, 0.2, 0.01), c: '#a3a5aa' }, { g: rbox(0.04, 0.34, 0.04, 0.16, -0.22, 0.1, 0.2, 0.01), c: '#a3a5aa' }, { g: rbox(0.04, 0.34, 0.04, 0.16, -0.22, -0.16, -0.2, 0.01), c: '#a3a5aa' }, { g: rbox(0.2, 0.17, 0.008, -0.05, 0.27, 0.306, 0.13, 0.002), c: '#c25a45' }]);
    const list: THREE.Matrix4[] = [], who: THREE.Matrix4[][] = Array.from({ length: 7 }, () => []), Q = new THREE.Quaternion(), E = new THREE.Euler(); let last = -1;
    for (let r = 0; r < 24; r++) { const z = Z1 + 1.55 + r * 0.82; if (z > Z2 - 0.7) break; for (const x of [-0.98, -0.5, 0.5, 0.98]) { list.push(new THREE.Matrix4().makeTranslation(x, FL + 0.42, z)); if (R() < 0.88 && !(x < -0.6 && z > 4.4 && z < 6.6)) { let k = (R() * 7) | 0; if (k === last) k = (k + 1 + ((R() * 5) | 0)) % 7; last = k; const sc = 0.95 + R() * 0.07; who[k].push(new THREE.Matrix4().compose(new THREE.Vector3(x + (R() - 0.5) * 0.02, FL + 0.55, z + 0.045), Q.setFromEuler(E.set(0, (R() - 0.5) * 0.12, 0)), new THREE.Vector3((R() < 0.5 ? -1 : 1) * sc, sc, sc))); } } }
    const put = (g: THREE.BufferGeometry, m: THREE.Material, at = list, sh = true) => { const q = new THREE.InstancedMesh(g, m, at.length); at.forEach((M, i) => q.setMatrixAt(i, M)); q.castShadow = sh; q.receiveShadow = true; q.frustumCulled = false; G.add(q); return q; };
    const fm = new THREE.MeshLambertMaterial({ vertexColors: true, map: rep(T.fabric, 0.16) }), lm = mat({ vertexColors: true, map: rep(T.leather, 0.3), normalMap: rep(T.leatherN, 0.3), roughness: 0.5 }); fm.color.setScalar(2); lm.color.setScalar(2); put(fab, fm); put(lea, lm); put(hard, mat({ vertexColors: true, roughness: 0.5 }));
    const scr = new THREE.PlaneGeometry(0.262, 0.148); scr.rotateX(-0.13); scr.translate(0, 0.62, 0.3305); put(scr, new THREE.MeshBasicMaterial({ map: paint(512, 288, q => { q.fillStyle = '#0c2b45'; q.fillRect(0, 0, 512, 288); q.fillStyle = '#4e6b45'; q.beginPath(); q.moveTo(300, 0); q.bezierCurveTo(270, 90, 350, 150, 330, 288); q.lineTo(512, 288); q.lineTo(512, 0); q.fill(); q.strokeStyle = '#ffb52e'; q.lineWidth = 5; q.setLineDash([12, 9]); q.beginPath(); q.moveTo(305, 40); q.quadraticCurveTo(190, 130, 338, 235); q.stroke(); q.setLineDash([]); q.fillStyle = '#fff'; F(q, 30, 600); q.fillText('Mumbai', 322, 48); q.fillText('Goa', 352, 246); F(q, 44, 700); q.fillText('Jazz 427', 26, 60); F(q, 27, 500); q.fillText('Enjoy the view', 26, 98); }), color: '#a9a9a9' }), list, false);
    who.forEach((m, k) => m.length && G.add(crowd(k, m)));
    // something to hold for the two who are reading
    const held = (k: number, g: THREE.BufferGeometry, m: THREE.Material) => who[k].length && put(g, m, who[k], false);
    held(2, merge([{ g: rbox(0.075, 0.15, 0.009, 0, 0.385, -0.475, -0.5, 0.004), c: '#15161a' }]), mat({ vertexColors: true, roughness: 0.25 })); const glass = new THREE.PlaneGeometry(0.066, 0.138); glass.rotateX(-0.5); glass.translate(0, 0.388, -0.469); held(2, glass, new THREE.MeshBasicMaterial({ color: '#8fb4c9' }));
    held(6, merge([{ g: rbox(0.12, 0.17, 0.012, -0.058, 0.36, -0.365, -0.75, 0.004, 0.0), c: '#b4553f' }, { g: rbox(0.12, 0.17, 0.012, 0.058, 0.36, -0.365, -0.75, 0.004), c: '#b4553f' }, { g: rbox(0.108, 0.158, 0.014, -0.055, 0.366, -0.36, -0.75, 0.003), c: '#efe9da' }, { g: rbox(0.108, 0.158, 0.014, 0.055, 0.366, -0.36, -0.75, 0.003), c: '#efe9da' }]), mat({ vertexColors: true }));
    for (const z of [-8, -1, 6]) { const l = new THREE.PointLight('#ffe2bd', 1.0, 9, 1.4); l.position.set(0, 0.9, z); G.add(l); this.lamps.push(l); }
  }
  /** Passengers sway with the aircraft: nz = load factor, bank in radians. */
  update(_t: number, nz: number, bank: number) {
    sway.value.set(clamp(bank * 0.16, -0.12, 0.12), clamp((nz - 1) * 0.3, -0.16, 0.2)); const n = GL.uNight.value; this.led.color.set('#ffe3bd').lerp(night, n * 0.8); this.lamps.forEach(l => (l.intensity = lerp(1, 0.4, n))); this.wall.emissiveIntensity = lerp(0.08, 0.05, n);
  }
}
const night = new THREE.Color('#5a62c4').multiplyScalar(0.7);

// ---------- flight deck ----------
export class Cockpit {
  root = new THREE.Group();
  private pfd: Screen; private nd: Screen; private eicas: Screen;
  private fcu: Screen; private cdu: Screen; private glow: THREE.MeshStandardMaterial[] = []; private lamp: THREE.PointLight; private wet: THREE.ShaderMaterial; private yokes: THREE.Group[] = []; private levers: THREE.Object3D[] = []; private flapL: THREE.Object3D; private gearL: THREE.Object3D; private sbL: THREE.Object3D; private tick = 0;
  static EYE = new THREE.Vector3(-0.5, 0.66, -14.25);
  constructor() {
    const G = this.root, C = Cockpit.EYE;
    // shell with cut-out windows
    const [c, g] = cv(4096, 1024); const X = (deg: number) => 2048 + (deg / 220) * 4096; // 0° = straight ahead
    g.fillStyle = '#62666d'; g.fillRect(0, 0, 4096, 1024); const gr = g.createLinearGradient(0, 0, 0, 1024); gr.addColorStop(0, 'rgba(255,255,255,.10)'); gr.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = gr; g.fillRect(0, 0, 4096, 1024);
    const hole = (p: number[][], cut: boolean, grow = 0) => { const cx = p.reduce((a, b) => a + b[0], 0) / p.length, cy = p.reduce((a, b) => a + b[1], 0) / p.length; const q = p.map(([x, y]) => [X(x) + Math.sign(x - cx) * grow, y + Math.sign(y - cy) * grow]); g.beginPath(); q.forEach((_, i) => { const a = q[i], b = q[(i + 1) % q.length]; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (!i) g.moveTo(mx, my); const n = q[(i + 2) % q.length]; g.arcTo(b[0], b[1], (b[0] + n[0]) / 2, (b[1] + n[1]) / 2, 60); }); g.closePath(); if (cut) g.globalCompositeOperation = 'destination-out'; g.fill(); g.globalCompositeOperation = 'source-over'; };
    for (const s of [-1, 1]) { const F = [[s * 1.7, 130], [s * 41, 165], [s * 47, 800], [s * 1.7, 800]], S = [[s * 47, 170], [s * 92, 260], [s * 100, 760], [s * 53, 800]]; for (const w of [F, S]) { g.fillStyle = '#4b4e54'; hole(w, false, 34); g.fillStyle = '#75797f'; hole(w, false, 29); g.fillStyle = '#33363b'; hole(w, false, 24); g.fillStyle = '#0d0e10'; hole(w, false, 11); hole(w, true); } }
    { const R = rng(3); g.fillStyle = '#2a2c30'; for (const s of [-1, 1]) for (const d of [44, 50, 97, 103]) for (let y = 120; y < 900; y += 92) { const x = X(s * d); g.globalCompositeOperation = 'source-atop'; g.beginPath(); g.arc(x, y, 7, 0, 7); g.fillStyle = '#3a3d42'; g.fill(); g.fillStyle = '#8d9197'; g.fillRect(x - 5, y - 1, 10, 2); } g.strokeStyle = 'rgba(20,21,24,.5)'; g.lineWidth = 3; for (const y of [70, 905]) { g.beginPath(); g.moveTo(0, y); g.lineTo(4096, y); g.stroke(); } for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '20,20,22' : '200,202,206'},${R() * 0.05})`; g.fillRect(R() * 4096, R() * 1024, 2 + R() * 60, 1 + R() * 3); } g.globalCompositeOperation = 'source-over'; }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const grain = T.leatherN.clone(); grain.repeat.set(26, 7); grain.needsUpdate = true;
    const sg = new THREE.CylinderGeometry(1.0, 1.52, 1.15, 48, 1, true, 0, 1); { // build an open cone patch by hand: angle → x,z around the crew
      const P: number[] = [], U: number[] = [], I: number[] = [], N = 60; for (let i = 0; i <= N; i++) { const u = i / N, a = ((u - 0.5) * 220 + 0) * DEG; for (const [v, r, y] of [[1, 0.98, 1.24], [0, 1.52, 0.12]]) { P.push(Math.sin(a) * r * 1.0, y, -Math.cos(a) * r * 1.02 - 14.05); U.push(u, v); } }
      for (let i = 0; i < N; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } sg.dispose();
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); q.setIndex(I); q.computeVertexNormals();
      const m = new THREE.Mesh(q, mat({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7, normalMap: grain, normalScale: new THREE.Vector2(0.35, 0.35) })); m.castShadow = true; G.add(m);
      const gl = q.clone(); gl.scale(1.012, 1, 1.0); this.wet = windscreen(); const w = new THREE.Mesh(gl, this.wet); w.renderOrder = 8; w.position.z = 0.0; G.add(w);
    }
    const parts: { g: THREE.BufferGeometry; c: string }[] = [], soft: typeof parts = [], metal: typeof parts = []; const add = (q: THREE.BufferGeometry, k: string, l = parts) => l.push({ g: q, c: k });
    const roof = new THREE.CircleGeometry(1.06, 40); roof.rotateX(Math.PI / 2); roof.translate(0, 1.235, -14.05); add(roof, '#62666d');
    // main panel, padded glareshield, side consoles, floor, rear wall
    const PZ = -15.12, tilt = -0.28, ink = '#d9dcd6';
    add(box(2.42, 0.72, 0.08, 0, 0.02, PZ - 0.04, tilt), '#5a5e65'); add(rbox(2.52, 0.05, 0.40, 0, 0.385, PZ - 0.09, 0.05, 0.024), '#1d1e21', soft); add(rbox(2.52, 0.075, 0.055, 0, 0.372, PZ + 0.09, 0.05, 0.027), '#232427', soft);
    add(box(2.9, 0.05, 3, 0, -0.98, -14), '#2f3136'); add(box(2.9, 2.6, 0.06, 0, 0.2, -12.75), '#6b6f76');
    for (const s of [-1, 1]) { add(rbox(0.36, 0.5, 1.6, s * 1.24, -0.16, -14.2), '#4d5157'); add(rbox(0.3, 0.035, 1.4, s * 1.2, 0.1, -14.2), '#232427', soft); add(rbox(0.05, 1.5, 0.06, s * 1.3, 0.5, -13.0), '#474b52'); add(rbox(0.05, 0.05, 0.22, s * 1.13, 0.17, -14.35, 0, 0.022), '#17181a', soft); }
    const label = (g: CanvasRenderingContext2D, t: string, x: number, y: number, k = 17, c = ink, al: CanvasTextAlign = 'center') => { g.fillStyle = c; F(g, k, 600); g.textAlign = al; g.textBaseline = 'middle'; g.fillText(t, x, y); };
    const screw = (g: CanvasRenderingContext2D, x: number, y: number, r = 6) => { const q = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r); q.addColorStop(0, '#a5a9ad'); q.addColorStop(1, '#4a4d52'); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = '#26282b'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x - r * 0.6, y - r * 0.4); g.lineTo(x + r * 0.6, y + r * 0.4); g.stroke(); };
    const sheet = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c = '#565a61') => { g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.roundRect(x - 2, y - 1, w + 5, h + 6, 9); g.fill(); const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, c); q.addColorStop(1, '#4a4d54'); g.fillStyle = q; g.beginPath(); g.roundRect(x, y, w, h, 8); g.fill(); g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1.5; g.stroke(); for (const [i, j] of [[13, 13], [w - 13, 13], [13, h - 13], [w - 13, h - 13]]) screw(g, x + i, y + j); };
    const key = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: string, c = '#2a2c30', k = 15) => { g.fillStyle = '#121315'; g.beginPath(); g.roundRect(x - 1, y, w + 3, h + 4, 5); g.fill(); const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#44474d'); q.addColorStop(0.25, c); q.addColorStop(1, c); g.fillStyle = q; g.beginPath(); g.roundRect(x, y, w, h, 5); g.fill(); if (t) label(g, t, x + w / 2, y + h / 2 + 1, k); };
    const on = (g: CanvasRenderingContext2D, x: number, y: number, t: string, c: string, lit: boolean, w = 74, h = 38) => { g.fillStyle = '#0c0d0f'; g.beginPath(); g.roundRect(x, y, w, h, 4); g.fill(); g.strokeStyle = '#6d7177'; g.lineWidth = 2; g.stroke(); label(g, t, x + w / 2, y + h / 2 + 1, 17, lit ? c : '#3b3e43'); };
    const stick = (o: THREE.Mesh, x: number, y: number, z: number, rx: number) => { o.position.set(x, y, z); o.rotation.x = rx; G.add(o); return o; };
    const front = (o: THREE.Object3D, x: number, y: number, up = 0.004) => { o.position.set(x, 0.02 + y * Math.cos(tilt) + up * Math.sin(-tilt) * -1, PZ + y * Math.sin(tilt) + up * Math.cos(tilt)); o.rotation.x = tilt; G.add(o); };
    front(plate(2.42, 0.72, paint(2904, 864, g => { g.fillStyle = '#4c5057'; g.fillRect(0, 0, 2904, 864); const X2 = (x: number) => (x + 1.21) * 1200, Y2 = (y: number) => (0.36 - y) * 1200;
      for (const [x, w] of [[-0.86, 0.43], [-0.44, 0.38], [0, 0.43], [0.44, 0.38], [0.86, 0.43]]) sheet(g, X2(x - w / 2) + 4, Y2(0.35), w * 1200 - 8, 0.47 * 1200); sheet(g, X2(-1.2), Y2(-0.13), 1.0 * 1200, 0.21 * 1200); sheet(g, X2(-0.19), Y2(-0.13), 0.38 * 1200, 0.21 * 1200); sheet(g, X2(0.2), Y2(-0.13), 1.0 * 1200, 0.21 * 1200);
      for (const s of [-1, 1]) { const x0 = s < 0 ? -1.15 : 0.62; ['MAP', 'WX', 'TERR', 'TFC', 'SYS'].forEach((t, i) => key(g, X2(x0) + i * 88, Y2(-0.17), 76, 44, t)); label(g, 'DISPLAY', X2(x0) + 215, Y2(-0.15), 16); ['CHRONO', 'VENT', 'FOOT', 'LIGHT'].forEach((t, i) => { label(g, t, X2(x0) + 46 + i * 112, Y2(-0.235), 15); }); }
      label(g, 'LANDING GEAR', X2(0.13), Y2(-0.148), 16); label(g, 'AUTOBRAKE', X2(-0.09), Y2(-0.148), 16); label(g, 'RTO   OFF   LO   MED   HI', X2(-0.09), Y2(-0.232), 13); on(g, X2(-0.52), Y2(-0.16), 'GND PROX', '#ffb52e', false, 120); on(g, X2(-0.4), Y2(-0.16), 'STALL', '#ff6a4a', false, 100); on(g, X2(0.32), Y2(-0.16), 'ALT NAV', '#8ff0b0', true, 110);
    }), this.glow), 0, 0);
    // knobs on the panel
    const knob = (x: number, y: number, r2 = 0.013) => { const k = new THREE.CylinderGeometry(r2 * 0.86, r2, 0.02, 20); k.rotateX(Math.PI / 2); k.rotateX(tilt); k.translate(x, 0.02 + y, PZ + y * Math.sin(tilt) + 0.012); add(k, '#1b1c1f', metal); const n = box(0.003, r2 * 0.9, 0.003); n.translate(0, r2 * 0.45, 0.011); n.rotateX(tilt); n.translate(x, 0.02 + y, PZ + y * Math.sin(tilt) + 0.012); add(n, '#e8e8e4', metal); };
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) knob((s < 0 ? -1.15 : 0.62) + 0.038 + i * 0.0933, -0.262); knob(-0.09, -0.19, 0.017);
    // guidance panel sits proud of the glareshield
    add(rbox(0.94, 0.105, 0.09, 0, 0.445, PZ + 0.045, -0.12, 0.014), '#4b4e55'); this.fcu = new Screen(1024, 80);
    { const f = plate(0.92, 0.092, paint(1840, 184, g => { sheet(g, 2, 2, 1834, 178, '#5b5f66'); g.fillStyle = '#060708'; g.beginPath(); g.roundRect(236, 18, 1368, 84, 8); g.fill(); ['SPEED', 'HEADING', 'ALTITUDE', 'V/S'].forEach((t, i) => label(g, t, 390 + i * 356, 120, 18)); ['AP', 'A/T', 'NAV', 'APP'].forEach((t, i) => { key(g, 36 + (i % 2) * 92, 24 + ((i / 2) | 0) * 72, 80, 52, t, i < 3 ? '#1d4b33' : '#2a2c30', 22); }); ['FD', 'HDG', 'VNAV', 'HOLD'].forEach((t, i) => key(g, 1626 + (i % 2) * 92, 24 + ((i / 2) | 0) * 72, 80, 52, t, '#2a2c30', 22)); }), this.glow); f.position.set(0, 0.445, PZ + 0.0915); f.rotation.x = -0.12; G.add(f); const d = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.04), this.fcu.mat); d.position.set(0, 0.4605, PZ + 0.0915); d.rotation.x = -0.12; G.add(d); for (let i = 0; i < 4; i++) { const k = new THREE.CylinderGeometry(0.0105, 0.012, 0.022, 20); k.rotateX(Math.PI / 2); k.translate(-0.225 + i * 0.178, 0.411, PZ + 0.102); add(k, '#17181a', metal); } }
    // centre pedestal: flight computers, thrust quadrant, radios
    add(rbox(0.48, 0.5, 1.16, 0, -0.42, -14.5, 0, 0.02), '#4d5157'); this.cdu = new Screen(256, 220);
    stick(plate(0.44, 1.1, paint(880, 2200, g => { g.fillStyle = '#4a4e55'; g.fillRect(0, 0, 880, 2200);
      sheet(g, 14, 230, 852, 640); label(g, 'THRUST', 440, 262, 26); for (const x of [366, 514]) { g.fillStyle = '#08090a'; g.beginPath(); g.roundRect(x - 13, 300, 26, 520, 12); g.fill(); } ['TO/GA', 'CLB', 'CRZ', 'IDLE', 'REV'].forEach((t, i) => { label(g, t, 440, 330 + i * 112, 22); }); g.fillStyle = '#08090a'; g.beginPath(); g.roundRect(727, 300, 26, 520, 12); g.fill(); g.beginPath(); g.roundRect(127, 300, 26, 520, 12); g.fill(); ['0', '1', '2', '3', '5', 'FULL'].forEach((t, i) => label(g, t, 806, 320 + i * 96, 26)); label(g, 'FLAPS', 760, 262, 24); label(g, 'SPEED BRAKE', 130, 262, 22); ['ARM', '½', 'FULL'].forEach((t, i) => label(g, t, 62, 340 + i * 210, 22));
      for (const s of [0, 1]) { const x = 14 + s * 430; sheet(g, x, 890, 422, 700, '#53575e'); g.fillStyle = '#050607'; g.fillRect(x + 66, 920, 290, 250); 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((t, i) => key(g, x + 150 + (i % 5) * 50, 1290 + ((i / 5) | 0) * 46, 42, 36, t, '#2a2c30', 20)); '1234567890'.split('').forEach((t, i) => key(g, x + 22 + (i % 3) * 40, 1360 + ((i / 3) | 0) * 46, 34, 36, t, '#3a3d43', 20)); ['FPL', 'NAV', 'PROG', 'PERF', 'RTE', 'DIR', 'MENU', 'EXEC'].forEach((t, i) => key(g, x + 22 + (i % 4) * 97, 1194 + ((i / 4) | 0) * 44, 88, 36, t, t === 'EXEC' ? '#6b4a16' : '#2a2c30', 18)); for (let i = 0; i < 5; i++) for (const q of [18, 366]) key(g, x + q, 932 + i * 47, 38, 26, ''); }
      sheet(g, 14, 1606, 852, 270); ['COM 1', 'COM 2', 'NAV 1'].forEach((t, i) => { const x = 60 + i * 268; g.fillStyle = '#050607'; g.fillRect(x, 1650, 220, 70); F(g, 48, 700); g.fillStyle = '#ffb52e'; g.textAlign = 'center'; g.fillText(['118.10', '121.50', '110.30'][i], x + 110, 1688); label(g, t, x + 110, 1632, 20); key(g, x + 20, 1750, 80, 44, '◄►'); }); sheet(g, 14, 1890, 852, 290); ['VHF 1', 'VHF 2', 'HF', 'INT', 'PA', 'CAB'].forEach((t, i) => { key(g, 44 + i * 134, 1930, 116, 54, t, '#2a2c30', 22); }); label(g, 'RUDDER TRIM', 220, 2050, 22); label(g, 'PARKING BRAKE', 640, 2050, 22);
    }), this.glow), 0, -0.158, -14.5, -Math.PI / 2);
    for (const s of [-1, 1]) stick(new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.125), this.cdu.mat), s * 0.1085, -0.1565, -14.5 - 0.55 + 0.5225, -Math.PI / 2);
    for (let i = 0; i < 3; i++) for (const q of [0, 1]) { const k = new THREE.CylinderGeometry(0.009, 0.011, 0.02, 18); k.translate(-0.14 + i * 0.134 + q * 0.035, -0.148, -14.164); add(k, '#1b1c1f', metal); } { const k = new THREE.CylinderGeometry(0.018, 0.021, 0.026, 22); k.translate(-0.11, -0.146, -13.99); add(k, '#1b1c1f', metal); add(rbox(0.09, 0.03, 0.03, 0.1, -0.142, -13.985, 0, 0.012), '#a8321f'); }
    // overhead panel
    add(rbox(0.98, 0.06, 0.84, 0, 1.215, -14.25, 0.1, 0.02), '#4d5157'); { const o = plate(0.92, 0.8, paint(1472, 1280, g => { g.fillStyle = '#4a4e55'; g.fillRect(0, 0, 1472, 1280); const names = ['ELECTRICAL', 'FUEL', 'HYDRAULIC', 'AIR', 'ANTI-ICE', 'ENGINES', 'APU', 'LIGHTS', 'FIRE']; names.forEach((n, i) => { const x = 10 + (i % 3) * 486, y = 10 + ((i / 3) | 0) * 422; sheet(g, x, y, 478, 412); label(g, n, x + 239, y + 30, 26); for (let k = 0; k < 6; k++) label(g, ['ON', 'AUTO', 'PUMP', 'GEN 1', 'BUS', 'GEN 2'][(k + i) % 6], x + 82 + (k % 3) * 158, y + 70 + ((k / 3) | 0) * 118, 17); for (let k = 0; k < 3; k++) on(g, x + 34 + k * 144, y + 332, ['OFF', 'FAULT', 'OPEN'][(k + i) % 3], '#ffb52e', false, 122, 48); if (i === 8) { on(g, x + 40, y + 200, 'FIRE 1', '#ff5a3c', false, 180, 70); on(g, x + 256, y + 200, 'FIRE 2', '#ff5a3c', false, 180, 70); } g.strokeStyle = 'rgba(190,196,200,.35)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 82, y + 150); g.lineTo(x + 398, y + 150); g.stroke(); }); }), this.glow); o.position.set(0, 1.181, -14.25); o.rotation.x = Math.PI / 2 + 0.1; G.add(o);
      for (let i = 0; i < 8; i++) for (let k = 0; k < 6; k++) { const px = 10 + (i % 3) * 486 + 82 + (k % 3) * 158, py = 10 + ((i / 3) | 0) * 422 + 104 + ((k / 3) | 0) * 118, x = (px / 1472 - 0.5) * 0.92, z = -14.25 + (py / 1280 - 0.5) * 0.8, y = 1.181 - (py / 1280 - 0.5) * 0.8 * 0.1; if ((k + i) % 4) { const b = new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 6); b.translate(x, y - 0.004, z); add(b, '#8a8e93', metal); const t = new THREE.CylinderGeometry(0.0032, 0.0022, 0.026, 8); t.rotateX((k + i) % 3 ? 0.5 : -0.5); t.translate(x, y - 0.014, z); add(t, '#c9ccd0', metal); } else { const t = new THREE.CylinderGeometry(0.013, 0.011, 0.018, 18); t.translate(x, y - 0.01, z); add(t, '#1b1c1f', metal); } } }
    // crew seats in black leather with sheepskin backs
    for (const s of [-1, 1]) { const x = s * 0.52; add(rbox(0.52, 0.15, 0.52, x, -0.42, -13.95, 0, 0.06), '#232326', soft); add(rbox(0.5, 0.85, 0.14, x, 0.02, -13.66, 0.12, 0.06), '#232326', soft); add(rbox(0.3, 0.2, 0.11, x, 0.56, -13.6, 0.12, 0.045), '#29292d', soft); for (const k of [-1, 1]) add(rbox(0.09, 0.7, 0.17, x + k * 0.215, 0.0, -13.68, 0.12, 0.04), '#29292d', soft); add(rbox(0.055, 0.045, 0.34, x + s * -0.27, -0.16, -13.88, 0, 0.02), '#1b1b1d', soft); add(rbox(0.14, 0.5, 0.2, x, -0.7, -13.95), '#25272c'); }
    const put = (l: typeof parts, m: THREE.Material) => { const q = new THREE.Mesh(merge(l), m); q.castShadow = q.receiveShadow = true; G.add(q); };
    const lm = mat({ vertexColors: true, map: rep(T.leather, 0.35), normalMap: rep(T.leatherN, 0.35), roughness: 0.62 }); lm.color.setScalar(2); put(parts, mat({ vertexColors: true, normalMap: rep(T.leatherN, 0.2), normalScale: new THREE.Vector2(0.3, 0.3) })); put(soft, lm); put(metal, mat({ vertexColors: true, roughness: 0.38, metalness: 0.35 }));
    this.pfd = new Screen(512, 512); this.nd = new Screen(512, 512); this.eicas = new Screen(512, 512);
    const scr = (s: Screen, x: number, w = 0.36, h = 0.36, y = 0.145) => { const bez = new THREE.Mesh(rbox(w + 0.035, h + 0.035, 0.022, 0, 0, 0, 0, 0.009), mat({ color: '#1c1d21', roughness: 0.45 })), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), s.mat); const q = new THREE.Group(); q.add(bez, m); m.position.z = 0.012; q.position.set(x, y, PZ + 0.012); q.rotation.x = tilt; G.add(q); };
    scr(this.pfd, -0.86); scr(this.nd, -0.44); scr(this.eicas, 0); scr(this.nd, 0.44); scr(this.pfd, 0.86);
    // yokes
    const dark = mat({ color: '#222327', roughness: 0.55, normalMap: rep(T.leatherN, 0.2) });
    for (const s of [-1, 1]) { const col = new THREE.Group(); col.position.set(s * 0.52, -0.72, -14.72); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 0.62, 10), dark); post.position.y = 0.31; const w = new THREE.Group(); w.position.set(0, 0.62, 0.02); w.rotation.x = -0.25;
      const curve = (k: number) => new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(k * 0.08, -0.03, 0.01), new THREE.Vector3(k * 0.155, 0.01, 0.02), new THREE.Vector3(k * 0.185, 0.1, 0.035), new THREE.Vector3(k * 0.17, 0.17, 0.05)]);
      for (const k of [-1, 1]) w.add(new THREE.Mesh(new THREE.TubeGeometry(curve(k), 18, 0.019, 12), dark)); const hub = new THREE.Mesh(rbox(0.12, 0.08, 0.045, 0, 0, 0, 0, 0.018), dark), logo = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), new THREE.MeshBasicMaterial({ color: '#ffab1f' })); logo.position.z = 0.022; w.add(hub, logo); col.add(post, w); G.add(col); col.traverse(o => (o.castShadow = true)); this.yokes.push(col); (col as any).wheel = w; }
    // levers
    const lever = (x: number, z: number, knob: string, w = 0.06) => { const q = new THREE.Group(); q.position.set(x, -0.2, z); const st = new THREE.Mesh(box(0.016, 0.2, 0.022, 0, 0.1), dark), k = new THREE.Mesh(rbox(w, 0.045, 0.045, 0, 0.21, 0, 0, 0.016), new THREE.MeshStandardMaterial({ color: knob, roughness: 0.4 })); q.add(st, k); G.add(q); return q; };
    this.levers = [lever(-0.037, -14.75, '#e9ecee', 0.055), lever(0.037, -14.75, '#e9ecee', 0.055)]; this.flapL = lever(0.16, -14.72, '#d8dadc', 0.05); this.sbL = lever(-0.15, -14.72, '#dfe3e6', 0.05);
    this.gearL = new THREE.Group(); this.gearL.position.set(0.155, -0.17, PZ + 0.07); { const st = new THREE.Mesh(box(0.014, 0.014, 0.09, 0, 0, 0.045), dark), wh = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.022, 16), new THREE.MeshStandardMaterial({ color: '#f5f5f5' })); wh.rotation.z = Math.PI / 2; wh.position.z = 0.1; this.gearL.add(st, wh); } G.add(this.gearL);
    // first officer
    const at = new THREE.Matrix4().compose(new THREE.Vector3(0.52, -0.27, -13.92), new THREE.Quaternion(), new THREE.Vector3().setScalar(1.03)), maya = crowd(7, [at]); maya.castShadow = true; G.add(maya);
    const kit: typeof parts = []; for (const s of [-1, 1]) { add(rbox(0.052, 0.012, 0.1, s * 0.135, 0.512, 0.1, 0.1, 0.004, -s * 0.38), '#141926', kit); for (let i = 0; i < 3; i++) add(rbox(0.054, 0.014, 0.01, s * 0.135, 0.5135, 0.075 + i * 0.022, 0.1, 0.002, -s * 0.38), '#d6a53c', kit); } const ks = new THREE.Mesh(merge(kit), mat({ vertexColors: true, roughness: 0.5, metalness: 0.2 })); ks.applyMatrix4(at); G.add(ks);
    const pl = new THREE.PointLight('#cfe4ff', 0.55, 4, 1.2); pl.position.set(0, 0.95, -13.6); G.add(pl); this.lamp = pl; void C;
  }
  /** 0 = dry, 1 = heavy rain */ set rain(k: number) { this.wet.uniforms.uRain.value = Math.min(1, k); }
  update(a: Aircraft, ap: Autopilot, t: number, dt: number, looking: boolean) {
    const roll = a.ap ? clamp((a.phiHold - a.phi) * 4, -1, 1) : a.rollIn, pit = a.ap ? clamp((a.gammaHold - a.gamma) * 6, -1, 1) : a.pitchIn;
    this.yokes.forEach(y => { y.rotation.x = lerp(y.rotation.x, pit * 0.13, dt * 7); const w = (y as any).wheel as THREE.Group; w.rotation.z = lerp(w.rotation.z, -roll * 0.85, dt * 7); });
    const th = a.reverse ? -0.35 : a.throttle; this.levers.forEach(l => (l.rotation.x = lerp(l.rotation.x, 0.5 - th * 1.15, dt * 8)));
    this.flapL.rotation.x = -0.45 + (a.flapPos / 5) * 0.95; this.sbL.rotation.x = lerp(this.sbL.rotation.x, a.spoilerPos > 0.1 ? 0.5 : a.spoilerArmed ? -0.2 : -0.45, dt * 5); this.gearL.rotation.x = lerp(this.gearL.rotation.x, a.gearDown ? 0.55 : -0.55, dt * 6);
    void t; sway.value.set(clamp(a.phi * 0.1, -0.08, 0.08), clamp((a.nz - 1) * 0.2, -0.1, 0.12)); const n = GL.uNight.value, dim = 1.05 - n * 0.5; this.glow.forEach(m => (m.emissiveIntensity = n * 0.55)); this.lamp.intensity = 0.55 - n * 0.4; for (const s of [this.pfd, this.nd, this.eicas, this.fcu, this.cdu]) s.mat.color.setScalar(dim); this.wet.uniforms.uSpd.value = clamp(a.ias / 60, 0.25, 1.3);
    if (looking && this.tick++ % 3 === 0) { const k = (this.tick / 3) % 4 | 0; if (k === 0) drawPFD(this.pfd, a, ap); else if (k === 1) drawND(this.nd, a, ap); else if (k === 2) drawEICAS(this.eicas, a); else { drawFCU(this.fcu, a, ap); if (this.tick < 40 || !(this.tick % 90)) drawCDU(this.cdu, ap); } }
  }
}

/** Rain on the glass: drops that act as tiny lenses, runs pushed up by the airflow, and two wipers clearing them. */
export function windscreen(o = new THREE.Vector3(0.12, -14.05, 1)) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uO: { value: o }, uT: GL.uT, uRain: { value: 0 }, uSpd: { value: 0.5 }, uSkyH: GL.uSkyH, uFlash: GL.uFlash, uNight: GL.uNight }, vertexShader: `#include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vL; void main(){ vL = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
    #include <logdepthbuf_vertex>
    }`, fragmentShader: `#include <common>
    #include <logdepthbuf_pars_fragment>
    uniform vec3 uO; uniform float uT,uRain,uSpd,uNight,uFlash; uniform vec3 uSkyH; varying vec3 vL; vec2 vP;
    vec3 h3(vec2 p){ vec3 q = vec3(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)),dot(p,vec2(419.2,371.9))); return fract(sin(q)*43758.5453); }
    vec3 lens(vec2 p, float s, float rate){ vec2 q = p*s, id = floor(q), f = fract(q)-.5; vec3 h = h3(id); float l = fract(uT*rate*(.5+h.z)+h.x*9.); id += floor(uT*rate*(.5+h.z)+h.x*9.)*7.; h = h3(id); vec2 c = (h.xy-.5)*.55; float r = (.07+.20*h.z*h.z)*smoothstep(0.,.05,l)*(1.-smoothstep(.55,1.,l)); vec2 d = (f-c)*vec2(1.,.82+.3*h.y); return vec3(d/max(r,.001), smoothstep(r,r*.75,length(d))*step(.35,h.x+uRain*.5)); }
    vec3 run(vec2 p, float s){ vec2 q = vec2(p.x*s, p.y*2.2); q.x += sin(p.y*11.+floor(q.x)*3.)*.16; float col = floor(q.x); vec3 h = h3(vec2(col,3.)); q.y -= uT*uSpd*(.8+1.6*h.y)+h.x*9.; float cell = floor(q.y); h = h3(vec2(col,cell)); vec2 f = vec2(fract(q.x)-.5-(h.x-.5)*.5, fract(q.y)); float w = .03+.05*h.z, tail = smoothstep(.15,.95,f.y)*smoothstep(1.,.96,f.y); float m = smoothstep(w,w*.4,abs(f.x))*tail*step(.5,h.y); return vec3(f.x/w, (f.y-.9)*3., m*.7); }
    void main(){
    #include <logdepthbuf_fragment>
      vP = vec2(atan(vL.x/1.012, -(vL.z-uO.y)/1.02)*1.25, (vL.y-uO.x)*1.107*uO.z); vec4 o = vec4(0.); float ax = abs(vP.x);
      if (uRain > .01) {
        float since = 9., T = 1.15 - .25*uRain; vec2 q = vec2(ax-.16, vP.y-.20); float L = length(q), a = atan(q.y, q.x)/1.9, inz = step(L,.80)*step(.10,L)*step(0.02,a)*step(a,.98), blade = 0.;
        if (ax < 1.03) { float t = mod(uT, T), t1 = acos(clamp(1.-2.*a,-1.,1.))/6.2832*T; if (inz > .5) since = min(mod(t-t1,T), mod(t+t1,T)); float now = .5-.5*cos(6.2832*t/T); float ang = now*1.9; vec2 dir = vec2(cos(ang),sin(ang)); float al = dot(q,dir), pe = abs(dot(q,vec2(-dir.y,dir.x))); blade = smoothstep(.013,.008,pe)*step(.0,al)*step(al,.80); }
        float dry = smoothstep(.02,.8,since); vec3 A = lens(vP,17.,.35), B = lens(vP+3.7,31.,.6), C = lens(vP+9.1,62.,1.1), D = run(vP, 11.); 
        vec3 d = A; if (B.z > d.z) d = B; if (C.z > d.z) d = vec3(C.xy,C.z*.8); if (D.z > d.z) d = D; float m = d.z*dry*mix(.6,1.,uRain);
        vec3 sky = uSkyH*1.12 + uFlash*.5, gnd = uSkyH*.34; vec3 c = mix(sky, gnd, smoothstep(-.7,.8,d.y)); c += pow(max(0.,1.-length(d.xy-vec2(-.35,.45))*1.9),3.)*(uSkyH*.9+.03);
        float film = (.05+.05*dry)*uRain; o = vec4(mix(uSkyH*.95,c,step(.01,m)), max(m*.72, film)); o = mix(o, vec4(vec3(.012),1.), blade);
      } else { float s = h3(floor(vP*260.)).x; o = vec4(uSkyH, step(.9985,s)*.10 + .012); }
      if (o.a < .004) discard; gl_FragColor = o; }` });
}

export class Screen {
  c: HTMLCanvasElement; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mat: THREE.MeshBasicMaterial;
  constructor(public w: number, public h: number) { [this.c, this.g] = cv(w, h); this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8; this.mat = new THREE.MeshBasicMaterial({ map: this.tex, color: new THREE.Color(1.05, 1.05, 1.05) }); }
  done() { this.tex.needsUpdate = true; }
}
export const F = (g: CanvasRenderingContext2D, s: number, w = 600) => (g.font = `${w} ${s}px "Barlow Condensed", sans-serif`);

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
  F(g, 26, 700); g.textAlign = 'left'; g.fillStyle = '#5bff8a'; g.fillText(`GS ${Math.round(a.gs / KT)}`, 16, 34); g.textAlign = 'right'; g.fillStyle = '#7fe9ff'; g.fillText(`${DEST.city.toUpperCase()} ${((S_END - ap.s) / 1852).toFixed(1)} NM`, 496, 34); s.done();
}
function drawEICAS(s: Screen, a: Aircraft) {
  const g = s.g; g.fillStyle = '#05070a'; g.fillRect(0, 0, 512, 512); g.textAlign = 'center';
  a.n1.forEach((n, i) => { const x = 140 + i * 232, y = 130; g.lineWidth = 8; g.strokeStyle = '#38424e'; g.beginPath(); g.arc(x, y, 78, Math.PI * 0.75, Math.PI * 2.1); g.stroke(); g.strokeStyle = '#5bff8a'; g.beginPath(); g.arc(x, y, 78, Math.PI * 0.75, Math.PI * (0.75 + 1.35 * clamp(n, 0, 1))); g.stroke(); g.fillStyle = '#fff'; F(g, 40, 700); g.fillText((n * 100).toFixed(0), x, y + 12); }); g.fillStyle = '#8d98a5'; F(g, 24); g.fillText('N1 %', 256, 118);
  g.textAlign = 'left'; const row = (y: number, l: string, v: string, c: string) => { g.fillStyle = '#8d98a5'; F(g, 27); g.fillText(l, 50, y); g.fillStyle = c; F(g, 30, 700); g.fillText(v, 230, y); };
  row(280, 'FLAPS', a.p.flaps[a.flapIdx].name, Math.abs(a.flapPos - a.flapIdx) > 0.05 ? '#ffd23e' : '#5bff8a'); row(325, 'GEAR', a.gearPos > 0.97 ? 'DOWN' : a.gearPos < 0.03 ? 'UP' : 'MOVING', a.gearPos > 0.97 || a.gearPos < 0.03 ? '#5bff8a' : '#ffd23e'); row(370, 'SPOILERS', a.spoilerPos > 0.05 ? 'OUT' : a.spoilerArmed ? 'ARMED' : 'STOWED', '#5bff8a'); row(415, 'AUTOBRAKE', a.autobrake ? 'MED' : 'OFF', '#5bff8a'); row(460, 'PARK BRK', a.parking ? 'SET' : 'OFF', a.parking ? '#ffd23e' : '#5bff8a'); s.done();
}
function drawFCU(s: Screen, a: Aircraft, ap: Autopilot) { const g = s.g; g.fillStyle = '#060708'; g.fillRect(0, 0, 1024, 80); F(g, 66, 700); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffc56a'; [String(Math.round(spdAt(ap.s))), String(Math.round(a.psi / DEG) || 360).padStart(3, '0') + '°', String(Math.max(0, Math.round(ap.targetAlt / FT / 100) * 100)), String(Math.round(a.vs / FT * 60 / 100) * 100)].forEach((t, i) => g.fillText(t, 115 + i * 265, 44)); s.done(); }
function drawCDU(s: Screen, ap: Autopilot) { const g = s.g; g.fillStyle = '#05070a'; g.fillRect(0, 0, 256, 220); g.textBaseline = 'middle'; F(g, 24, 700); g.fillStyle = '#7fe9ff'; g.textAlign = 'center'; g.fillText('ACT FPLN  1/2', 128, 20); let y = 54; for (const f of FIXES.filter(q => q.s > ap.s - 500).slice(0, 4)) { g.textAlign = 'left'; g.fillStyle = y < 60 ? '#ff7be3' : '#5bff8a'; g.fillText(f.name, 12, y); g.textAlign = 'right'; g.fillStyle = '#e8edf0'; g.fillText(((f.s - ap.s) / 1852).toFixed(1), 244, y); y += 38; } g.textAlign = 'left'; g.fillStyle = '#ffc56a'; g.fillText('< ' + DEST.city.toUpperCase(), 12, 200); s.done(); }
