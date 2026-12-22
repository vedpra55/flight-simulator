import * as THREE from 'three';
import { DEG, GOA, MUMBAI, Runway, TDZ, fromRunway } from '../sim/layout';
import { rng } from '../sim/terrain';
import { merge } from './land';

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };

/** Paint one end of the runway: 900 m of real ICAO-style markings. */
function endTexture(ident: string, W: number) {
  const [c, g] = canvas(512, 4096); const m = 4096 / 900, w = 512 / W; const R = rng(ident.charCodeAt(0));
  const base = (x: number, y: number, ww: number, h: number, f: string) => { g.fillStyle = f; g.fillRect(x * w, 4096 - (y + h) * m, ww * w, h * m); };
  base(0, 0, W, 900, '#5d5957');
  for (let i = 0; i < 1500; i++) { g.fillStyle = R() < 0.5 ? 'rgba(20,20,24,.09)' : 'rgba(130,130,140,.05)'; g.fillRect(R() * 512, R() * 4096, 10 + R() * 60, 20 + R() * 160); }
  for (let y = 0; y < 900; y += 30) base(0, y, W, 0.25, 'rgba(15,15,18,.35)');
  const white = '#f3f1ea', C = W / 2;
  base(1.2, 0, 0.9, 900, white); base(W - 2.1, 0, 0.9, 900, white);
  for (let i = 0; i < 6; i++) { base(C - 3.2 - 1.8 - i * 3.6, 6, 1.8, 30, white); base(C + 3.2 + i * 3.6, 6, 1.8, 30, white); }
  g.save(); g.translate(256, 4096 - 58 * m); g.scale(1, (m / w) * 1); g.fillStyle = white; g.font = `700 ${13 * w}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.scale(1, 1.25); g.fillText(ident, 0, 0); g.restore();
  for (let y = 90; y < 900; y += 50) base(C - 0.45, y, 0.9, 30, white);
  const bars = (y: number, n: number) => { for (let i = 0; i < n; i++) { base(C - 9 - 1.8 - i * 3.3, y, 1.8, 22, white); base(C + 9 + i * 3.3, y, 1.8, 22, white); } };
  bars(150, 3); base(C - 9 - 8, 300, 8, 50, white); base(C + 9, 300, 8, 50, white); bars(450, 2); bars(600, 1); bars(750, 1);
  for (let i = 0; i < 900; i++) { const y = 230 + (R() + R() + R()) * 160; const s = R() < 0.5 ? -1 : 1; g.fillStyle = `rgba(12,12,14,${0.02 + R() * 0.035})`; g.fillRect((C + s * (3.4 + (R() - 0.5) * 3.6)) * w, 4096 - y * m, 5 + R() * 5, 120 + R() * 320); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t;
}
function midTexture(W: number) {
  const [c, g] = canvas(256, 512); const w = 256 / W, m = 512 / 100; const R = rng(4);
  g.fillStyle = '#5d5957'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 120; i++) { g.fillStyle = 'rgba(20,20,24,.09)'; g.fillRect(R() * 256, R() * 512, 10 + R() * 40, 10 + R() * 60); }
  g.fillStyle = '#f3f1ea'; g.fillRect(1.2 * w, 0, 0.9 * w, 512); g.fillRect((W - 2.1) * w, 0, 0.9 * w, 512); g.fillRect((W / 2 - 0.45) * w, 0, 0.9 * w, 30 * m); g.fillRect((W / 2 - 0.45) * w, 50 * m, 0.9 * w, 30 * m);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.wrapT = THREE.RepeatWrapping; return t;
}

export class Airport {
  group = new THREE.Group();
  private papi: THREE.Mesh[] = []; private sock: THREE.Object3D;
  private strobes: THREE.Points;
  constructor(scene: THREE.Scene, public r: Runway, parked: (i: number) => THREE.Object3D) {
    const G = this.group; G.position.set(r.cx, r.elev, r.cz); G.rotation.y = -r.heading * DEG; // local -z = landing direction, +x = right
    const L = r.length, W = r.width, H = L / 2;
    const lam = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(o);
    const flat = (w: number, l: number, x: number, z: number, y: number, mat: THREE.Material) => { const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.receiveShadow = true; G.add(m); return m; };
    // --- runway: two painted ends and a repeating middle ---
    const e1 = flat(W, 900, 0, H - 450, 0, lam({ map: endTexture(r.ident, W) }));
    const e2 = flat(W, 900, 0, -H + 450, 0, lam({ map: endTexture(r.otherEnd, W) })); e2.rotation.y = Math.PI; void e1;
    const mt = midTexture(W); mt.repeat.set(1, (L - 1800) / 100); flat(W, L - 1800, 0, 0, 0, lam({ map: mt }));
    const asphalt = lam({ color: '#5a5755' }), taxi = lam({ color: '#6c6864' }), conc = lam({ color: '#a9a69e' }), yellow = new THREE.MeshLambertMaterial({ color: '#ffc62e' });
    flat(W, 60, 0, H + 30, -0.02, asphalt); flat(W, 60, 0, -H - 30, -0.02, asphalt);
    // --- taxiways (left side) ---
    const tx = -190; flat(26, L, tx, 0, -0.2, taxi); flat(0.5, L, tx, 0, -0.14, yellow);
    for (const z of [H - 14, H * 0.45, -H * 0.1, -H * 0.55, -H + 14]) { flat(190, 26, tx / 2, z, -0.22, taxi); flat(150, 0.5, tx / 2 - 14, z, -0.15, yellow); flat(1, 26, -W / 2 - 60, z, -0.14, yellow); }
    const ax = -370; flat(300, 1500, ax - 5, 0, -0.24, conc);
    for (let z = -690; z <= 690; z += 60) flat(300, 0.35, ax - 5, z, -0.17, lam({ color: '#8b8981' }));
    // --- buildings ---
    const parts: { g: THREE.BufferGeometry; c: string }[] = [], glass: { g: THREE.BufferGeometry; c: string }[] = [];
    const box = (x: number, y: number, z: number, w: number, h: number, l: number, c: string, to = parts, rot = 0) => { const g = new THREE.BoxGeometry(w, h, l); if (rot) g.rotateY(rot); g.translate(x, y + h / 2, z); to.push({ g, c }); };
    const goa = r === GOA, trim = goa ? '#ff8a3c' : '#ffffff', wall = goa ? '#fff3dc' : '#eef1f3';
    box(-575, 0, 0, 74, 13, 640, wall); box(-537, 2, 0, 3, 10, 636, '#5fa6c4', glass); box(-575, 13, 0, 96, 2.2, 668, trim);
    // sculpted roof canopy
    for (let i = 0; i < 9; i++) { const g = new THREE.CylinderGeometry(38, 38, 70, 14, 1, false, -0.62, 1.24); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 2); g.rotateY(0); const q = new THREE.SphereGeometry(36, 12, 6, 0, Math.PI * 2, 0, 0.75); q.scale(1.25, 0.6, 0.98); q.translate(-575, -1 - 0 + 0, -280 + i * 70); q.translate(0, 0.5, 0); parts.push({ g: q, c: i % 2 ? '#ffffff' : goa ? '#ffd9a8' : '#dfe8ee' }); g.dispose(); }
    for (let i = 0; i < 7; i++) { const z = -260 + i * 87; box(-505, 4.2, z, 62, 4, 4.5, '#dfe5ea'); box(-478, 4.0, z, 6.5, 4.6, 7, trim); box(-505, 0, z, 1.4, 4.2, 1.4, '#9aa3aa'); }
    // control tower
    const T = (rt: number, rb: number, h: number, y: number, c: string, to = parts) => { const g = new THREE.CylinderGeometry(rt, rb, h, 12); g.translate(-470, y + h / 2, 430); to.push({ g, c }); };
    T(4.5, 7, 52, 0, '#f7f4ec'); T(11, 6, 6, 52, trim); T(12, 10.5, 6.5, 58, '#3f88ab', glass); T(12.8, 12.8, 1.6, 64.5, '#ffffff'); T(0.3, 0.3, 12, 66, '#ff4f3c');
    // hangars
    for (let i = 0; i < 3; i++) { const g = new THREE.CylinderGeometry(33, 33, 76, 18, 1, false, 0, Math.PI); g.rotateZ(0); g.rotateX(Math.PI / 2); g.rotateY(Math.PI / 2); g.scale(1, 0.72, 1); g.rotateY(Math.PI / 2); g.translate(-540, 0, -480 - i * 76); void g; const s = new THREE.CylinderGeometry(33, 33, 76, 18); s.rotateZ(Math.PI / 2); s.scale(1, 0.75, 1); s.translate(-560, 0, -480 - i * 76); parts.push({ g: s, c: ['#ffb23e', '#f2f0ea', '#59b0c9'][i] }); box(-521, 0, -480 - i * 76, 1, 17, 46, '#6d7880'); }
    // service vehicles
    const R = rng(3); for (let i = 0; i < 34; i++) { const x = -500 + R() * 150, z = -420 + R() * 800, rot = R() * 3; box(x, 0.3, z, 2.4, 1.9, 5 + R() * 3, ['#ffcf33', '#ffffff', '#ff7043', '#35a7c9'][(R() * 4) | 0], parts, rot); }
    const mk = (p: typeof parts, mat: THREE.Material) => { const m = new THREE.Mesh(merge(p), mat); m.castShadow = m.receiveShadow = true; G.add(m); };
    mk(parts, lam({ vertexColors: true, flatShading: true })); mk(glass, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.12, flatShading: true }));
    // terminal name
    const [sc, sg] = canvas(1024, 128); sg.font = '700 118px "Barlow Condensed", sans-serif'; sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.fillStyle = goa ? '#c8401f' : '#1d3b63'; (sg as any).letterSpacing = '18px'; sg.fillText(goa ? 'GOA INTERNATIONAL' : 'MUMBAI', 512, 68);
    const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; const sign = new THREE.Mesh(new THREE.PlaneGeometry(130, 16), new THREE.MeshBasicMaterial({ map: st, transparent: true, side: THREE.DoubleSide })); sign.rotation.y = Math.PI / 2; sign.position.set(-526, 23.5, 0); G.add(sign);
    // parked traffic
    for (let i = 0; i < 6; i++) { const p = parked(i); p.position.set(-456, 2.95, -250 + i * 87 + 11); p.rotation.y = Math.PI / 2; G.add(p); }

    // --- lights ---
    const lp: number[] = [], lc: number[] = []; const add = (x: number, z: number, c: string, y = 0.5) => { lp.push(x, y, z); const k = new THREE.Color(c); lc.push(k.r, k.g, k.b); };
    for (let z = -H; z <= H; z += 60) { const c = z < -H + 600 ? '#ffc24a' : '#fff6da'; add(-W / 2 - 1.5, z, c); add(W / 2 + 1.5, z, c); }
    for (let x = -W / 2; x <= W / 2; x += 3) { add(x, H + 2, '#3dff7e'); add(x, -H - 2, '#ff3b30'); }
    for (let z = -H; z < H; z += 120) { add(tx - 14, z, '#3f8cff'); add(tx + 14, z, '#3f8cff'); }
    for (let i = 1; i <= 12; i++) for (let k = -2; k <= 2; k++) { add(k * 2, H + 60 + i * 30, '#fff1c4', 1); if (i === 10) { add(k * 2 - 12, H + 360, '#fff1c4', 1); add(k * 2 + 12, H + 360, '#fff1c4', 1); } }
    G.add(this.points(lp, lc, 3.4));
    const sp: number[] = [], sl: number[] = []; for (let i = 0; i < 10; i++) { sp.push(0, 1.4, H + 90 + i * 33); sl.push(1, 1, 1); }
    this.strobes = this.points(sp, sl, 11); G.add(this.strobes);
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(1.5, 10, 8), new THREE.MeshBasicMaterial()); m.position.set(-W / 2 - 16 - (3 - i) * 9, 1.2, H - TDZ); G.add(m); this.papi.push(m); }
    // windsock
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), lam({ color: '#ffffff' })); pole.position.set(W / 2 + 45, 3.5, H - 380); G.add(pole);
    this.sock = new THREE.Group(); for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.75 - i * 0.09, 0.66 - i * 0.09, 1.3, 10, 1, true), lam({ color: i % 2 ? '#ffffff' : '#ff6a2b', side: THREE.DoubleSide })); s.rotation.x = Math.PI / 2; s.position.z = 0.65 + i * 1.3; this.sock.add(s); } this.sock.position.set(W / 2 + 45, 7, H - 380); G.add(this.sock);
    scene.add(G);
  }
  private points(p: number[], c: number[], size: number) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    const [cv, x] = canvas(32, 32); const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
    const m = new THREE.PointsMaterial({ size, sizeAttenuation: true, vertexColors: true, map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = clamp(gl_PointSize, 2.0, 26.0);\n#include <logdepthbuf_vertex>'); };
    m.color.setScalar(1.7);
    return new THREE.Points(g, m);
  }
  private v = new THREE.Vector3();
  update(t: number, cam: THREE.Vector3) {
    this.group.visible = Math.hypot(cam.x - this.r.cx, cam.z - this.r.cz) < 30000;
    if (!this.group.visible) return;
    // PAPI: each lamp flips from red to white at its own angle, 2.5° … 3.5°
    const p = fromRunway(this.r, -this.r.length / 2 + TDZ, 0);
    const a = Math.atan2(cam.y - this.r.elev, Math.hypot(cam.x - p.x, cam.z - p.z)) / DEG;
    [3.5, 3.17, 2.83, 2.5].forEach((lim, i) => (this.papi[i].material as THREE.MeshBasicMaterial).color.setRGB(...(a > lim ? [5, 4.8, 4.2] : [6, 0.25, 0.12]) as [number, number, number]));
    const d = this.papi[0].getWorldPosition(this.v).distanceTo(cam); this.papi.forEach(m => m.scale.setScalar(Math.min(7, 0.55 + d / 900)));
    const k = Math.floor((t * 14) % 16); const c = this.strobes.geometry.getAttribute('color') as THREE.BufferAttribute; for (let i = 0; i < 10; i++) { const on = 9 - i === k ? 1.6 : 0; c.setXYZ(i, on, on, on); } c.needsUpdate = true;
    this.sock.rotation.set(0.35 + Math.sin(t * 2.2) * 0.06, Math.sin(t * 0.7) * 0.25, 0);
  }
}
export { MUMBAI };
