import * as THREE from 'three';
import { DEG, Runway } from '../sim/layout';
import { rng } from '../sim/terrain';
import { concrete, merge } from './land';
import { G as GL } from '../assets';
import { asphaltBase, finish, paved, points, wear } from './airport';

/** A short country runway: patched tarmac, a hut, a tin hangar and a windsock. */
export class Strip {
  group = new THREE.Group(); private sock = new THREE.Group(); private lamps: THREE.PointsMaterial; private papi: { m: THREE.Mesh[]; x: number; z: number }[] = [];
  constructor(scene: THREE.Scene, public r: Runway, guest?: THREE.Object3D) {
    const G = this.group, L = r.length, W = r.width, H = L / 2, hill = r.name === 'HILL', R = rng(hill ? 41 : 17); G.position.set(r.cx, r.elev, r.cz); G.rotation.y = -r.heading * DEG;
    const flat = (w: number, l: number, x: number, z: number, y: number, m: THREE.Material) => { const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2); const q = new THREE.Mesh(g, m); q.position.set(x, y, z); q.receiveShadow = true; G.add(q); return q; };
    for (const e of [1, -1]) flat(W, H, 0, e * H / 2, 0, paved({ map: this.tarmac(e > 0 ? r.ident : r.otherEnd, W, H, e > 0 ? 7 : 9) })).rotation.y = e > 0 ? 0 : Math.PI;
    const dirt = paved({ color: hill ? '#8a5a3c' : '#a98a5f' }, 7), apron = paved({ color: '#77716a' }, 8); for (const s of [-1, 1]) { flat(3.4, L + 24, s * (W / 2 + 1.6), 0, -0.05, dirt); flat(W + 10, 16, 0, s * (H + 8), -0.07, dirt); }
    flat(30, 96, -46, 10, -0.05, apron); for (const z of [-30, 50]) flat(24, 11, -23, z, -0.06, apron);
    const parts: { g: THREE.BufferGeometry; c: string }[] = [], box = (x: number, y: number, z: number, w: number, h: number, l: number, c: string, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, l); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); g.translate(x, y + h / 2, z); parts.push({ g, c }); };
    const wall = hill ? '#e6efe6' : '#f6e7c8', roof = hill ? '#3f7a55' : '#c4553a', door = hill ? '#2c5a44' : '#2f6f8f';
    // the hut, with a porch and a bench
    { const x = -71, z = 30; box(x, 0, z, 9, 3.3, 15, wall); for (const s of [-1, 1]) box(x + s * 2.75, 3.75, z, 6.7, 0.18, 17.4, roof, 0, -s * 0.36); box(x + 6.4, 2.65, z, 4.4, 0.14, 16, roof, 0, -0.12); for (const k of [-7, 0, 7]) box(x + 8.2, 0, z + k, 0.18, 2.6, 0.18, '#ffffff'); box(x + 4.55, 0, z + 3, 0.12, 2.3, 1.3, door); for (const k of [-4.5, -1]) { box(x + 4.54, 1.1, z + k, 0.12, 1.25, 1.7, '#ffffff'); box(x + 4.58, 1.2, z + k, 0.12, 1.05, 1.5, '#2b3d48'); } box(x + 5.4, 0.42, z - 2.7, 0.5, 0.08, 3.4, '#8a5f3c'); box(x + 5.4, 0, z - 4, 0.4, 0.42, 0.1, '#6d4a2e'); box(x + 5.4, 0, z - 1.4, 0.4, 0.42, 0.1, '#6d4a2e'); }
    // tin hangar, open at the front
    { const x = -73, z = -8, g = new THREE.CylinderGeometry(8.2, 8.2, 15, 26, 1, true, 0, Math.PI); g.rotateZ(Math.PI / 2); g.rotateY(0); g.rotateX(-Math.PI / 2 + Math.PI / 2); const s = new THREE.CylinderGeometry(8.2, 8.2, 15, 26, 1, true); s.rotateZ(Math.PI / 2); s.scale(1, 0.78, 1); s.translate(x, 0, z); parts.push({ g: s, c: '#aab2b5' }); const i = new THREE.CylinderGeometry(8.05, 8.05, 14.9, 26, 1, true); i.rotateZ(Math.PI / 2); i.scale(-1, 0.78, 1); i.translate(x, 0, z); parts.push({ g: i, c: '#5b6062' }); const b = new THREE.CircleGeometry(8.15, 26); b.rotateY(Math.PI / 2); b.scale(1, 0.78, 1); b.translate(x - 7.4, 0, z); parts.push({ g: b, c: '#8e979a' }); g.dispose(); }
    // fuel drums, crates, a little white jeep, a fence
    for (let i = 0; i < 9; i++) { const g = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 14); g.translate(-63 + (i % 3) * 0.68, 0.45, 8 + ((i / 3) | 0) * 0.68); parts.push({ g, c: ['#c8402c', '#2f6f8f', '#d9a02c'][i % 3] }); } for (let i = 0; i < 6; i++) box(-62 + R() * 1.6, i > 3 ? 0.8 : 0, 18 + i * 0.5, 0.8, 0.8, 0.8, '#b38a5a', R());
    { const x = -58, z = 44; box(x, 0.45, z, 1.7, 0.62, 3.7, '#f1efe8', 0.4); box(x + 0.1, 1.05, z + 0.3, 1.55, 0.72, 1.9, '#f1efe8', 0.4); box(x + 0.1, 1.15, z + 0.3, 1.6, 0.48, 1.7, '#27343d', 0.4); for (const [a, b] of [[-0.8, -1.2], [0.8, -1.2], [-0.8, 1.2], [0.8, 1.2]]) { const g = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14); g.rotateZ(Math.PI / 2); g.translate(a, 0.36, b); g.rotateY(0.4); g.translate(x, 0, z); parts.push({ g, c: '#1b1c1f' }); } }
    for (let z = -70; z <= 90; z += 4) { box(-84, 0, z, 0.12, 1.2, 0.12, '#e9e6dc'); if (z < 90) for (const y of [0.5, 1]) box(-84, y, z + 2, 0.06, 0.08, 4, '#e9e6dc'); }
    // side cones along the edge
    for (let z = -H + 40; z < H; z += 80) for (const s of [-1, 1]) { const g = new THREE.ConeGeometry(0.34, 0.75, 10); g.translate(s * (W / 2 + 2.2), 0.37, z); parts.push({ g, c: '#ff7a2b' }); }
    const m = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, map: concrete(5), roughness: 0.82, color: new THREE.Color(1.6, 1.6, 1.6), side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; G.add(m);
    // its name, painted on a board on the roof
    const c = document.createElement('canvas'); c.width = 1024; c.height = 160; const g = c.getContext('2d')!; g.fillStyle = hill ? '#2c5a44' : '#23405e'; g.fillRect(0, 0, 1024, 160); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(10, 10, 1004, 140); g.font = '700 112px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; (g as any).letterSpacing = '12px'; g.fillText(r.label.toUpperCase(), 512, 86); const sign = new THREE.Mesh(new THREE.PlaneGeometry(10.5, 1.64), new THREE.MeshLambertMaterial({ map: finish(c), side: THREE.DoubleSide })); sign.rotation.y = Math.PI / 2; sign.position.set(-62.4, 4.1, 30); G.add(sign);
    if (guest) { guest.position.set(-72.5, 1.17, -8); guest.rotation.y = -Math.PI / 2; G.add(guest); }
    // lights, and four lamps that tell you whether you are high or low
    const lp: number[] = [], lc: number[] = [], add = (x: number, z: number, k: string, y = 0.4) => { lp.push(x, y, z); const q = new THREE.Color(k); lc.push(q.r, q.g, q.b); }; for (let z = -H; z <= H; z += 50) for (const s of [-1, 1]) add(s * (W / 2 + 1), z, '#fff1cc'); for (let x = -W / 2; x <= W / 2; x += 3) for (const s of [-1, 1]) add(x, s * (H + 1), '#3dff7e'); for (const s of [-1, 1]) for (let i = 1; i <= 6; i++) for (let k = -1; k <= 1; k++) add(k * 1.6, s * (H + i * 30), '#fff1c4', 0.8); for (const k of [-1, 1]) add(-66.2, 30 + k * 5, '#ffd9a0', 2.6);
    const pt = points(lp, lc, 3); G.add(pt); this.lamps = pt.material as THREE.PointsMaterial;
    for (const e of [1, -1]) { const l: THREE.Mesh[] = [], z = e * (H - (r.tdz ?? 110)); for (let i = 0; i < 4; i++) { const q = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), new THREE.MeshBasicMaterial({ fog: false })); q.position.set(e * (-W / 2 - 6 - (3 - i) * 3.4), 0.7, z); G.add(q); l.push(q); } const h = r.heading * DEG; this.papi.push({ m: l, x: r.cx - z * Math.sin(h), z: r.cz + z * Math.cos(h) }); }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 6, 8), new THREE.MeshLambertMaterial({ color: '#fff' })); pole.position.set(-24, 3, -58); G.add(pole); for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.5 - i * 0.06, 0.44 - i * 0.06, 0.85, 12, 1, true), new THREE.MeshLambertMaterial({ color: i % 2 ? '#fff' : '#ff6a2b', side: THREE.DoubleSide })); s.rotation.x = Math.PI / 2; s.position.z = 0.42 + i * 0.85; this.sock.add(s); } this.sock.position.set(-24, 6, -58); G.add(this.sock);
    scene.add(G);
  }
  private tarmac(id: string, W: number, len: number, seed: number) {
    const cw = 1024, ch = 4096, c = document.createElement('canvas'); c.width = cw; c.height = ch; const g = c.getContext('2d')!, w = cw / W, m = ch / len, R = rng(seed); asphaltBase(g, cw, ch, W, len, R);
    for (let i = 0; i < 34; i++) { g.fillStyle = `rgba(${R() < 0.6 ? '22,22,25' : '120,112,102'},${0.2 + R() * 0.3})`; g.fillRect(R() * cw, R() * ch, (1 + R() * 5) * w, (1 + R() * 9) * m); }
    const white = 'rgba(232,229,218,.9)', base = (x: number, y: number, ww: number, h: number) => { g.fillStyle = white; g.fillRect(x * w, ch - (y + h) * m, ww * w, h * m); }; for (let i = 0; i < 4; i++) { base(W / 2 - 2.2 - i * 2.4, 4, 1.2, 14); base(W / 2 + 1 + i * 2.4, 4, 1.2, 14); } base(0.4, 0, 0.35, len); base(W - 0.75, 0, 0.35, len);
    g.save(); g.translate(cw / 2, ch - 30 * m); g.scale(1, m / w); g.fillStyle = white; g.font = `700 ${9 * w}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.scale(1, 1.2); g.fillText(id, 0, 0); g.restore(); for (let y = 48; y < len; y += 30) base(W / 2 - 0.2, y, 0.4, 16); for (const s of [-1, 1]) base(W / 2 + s * 5 - 1, 100, 2, 22);
    wear(g, cw, ch, w, m, R, 3400); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(13,13,15,${0.05 + R() * 0.08})`; g.fillRect((W / 2 + (R() < 0.5 ? -1 : 1) * (1.3 + (R() - 0.5) * 0.9)) * w, ch - (60 + (R() + R()) * 90) * m, 0.14 * w, (5 + R() * 22) * m); } return finish(c);
  }
  private v = new THREE.Vector3();
  update(t: number, cam: THREE.Vector3) {
    this.group.visible = Math.hypot(cam.x - this.r.cx, cam.z - this.r.cz) < 16000; if (!this.group.visible) return; const lit = Math.max(GL.uNight.value, GL.uOv.value * 0.8); this.lamps.color.setScalar(0.7 + 1.7 * lit); this.lamps.size = 0.7 + 2.1 * lit;
    for (const { m, x, z } of this.papi) { const a = Math.atan2(cam.y - this.r.elev, Math.hypot(cam.x - x, cam.z - z)) / DEG, d = m[0].getWorldPosition(this.v).distanceTo(cam); [3.5, 3.17, 2.83, 2.5].forEach((lim, i) => { const q = m[i].material as THREE.MeshBasicMaterial; q.color.setRGB(...(a > lim ? [5, 4.8, 4.2] : [6, 0.25, 0.12]) as [number, number, number]).multiplyScalar(0.25 + 0.75 * Math.min(1, d / 500)); m[i].scale.setScalar(Math.min(6, 0.5 + d / 500)); }); }
    this.sock.rotation.set(0.3 + Math.sin(t * 2.4) * 0.07, Math.sin(t * 0.8) * 0.3, 0);
  }
}
