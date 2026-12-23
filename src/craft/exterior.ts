import * as THREE from 'three';
import type { Aircraft } from '../sim/aircraft';
import { DEG } from '../sim/layout';
import { lerp, smooth } from '../sim/terrain';
import { merge } from '../world/land';
import { rng } from '../sim/terrain';
import { G as GL, T } from '../assets';

export const AMBER = '#ffab1f', CORAL = '#ff5a4a', PINK = '#e8297f';
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// fuselage stations: z, half-width, half-height, centre height
const ST = [
  [-17.7, 0.02, 0.02, -0.5], [-17.55, 0.28, 0.26, -0.49], [-17.2, 0.55, 0.52, -0.44], [-16.7, 0.8, 0.78, -0.36], [-16.1, 1.03, 1.02, -0.27], [-15.4, 1.22, 1.26, -0.17],
  [-14.6, 1.37, 1.46, -0.09], [-13.6, 1.47, 1.6, -0.03], [-12.4, 1.51, 1.67, 0], [-6, 1.51, 1.68, 0], [0, 1.51, 1.68, 0], [6.5, 1.51, 1.68, 0], [8.5, 1.45, 1.54, 0.14],
  [10.5, 1.3, 1.28, 0.4], [12.5, 1.07, 1.0, 0.68], [14.5, 0.78, 0.72, 0.94], [16.5, 0.45, 0.42, 1.2], [18.1, 0.14, 0.14, 1.36],
];
const Z0 = -17.7, LEN = 35.8;
function fuselageGeo(seg = 72) {
  // Catmull-Rom between stations keeps the nose and tail cone smooth
  const rings: number[][] = [];
  for (let i = 0; i < ST.length - 1; i++) {
    const a = ST[Math.max(0, i - 1)], b = ST[i], c = ST[i + 1], d = ST[Math.min(ST.length - 1, i + 2)];
    const sub = i < 8 || i > 10 ? 5 : 2;
    for (let k = 0; k < sub; k++) { const t = k / sub; rings.push(b.map((_, j) => j === 0 ? lerp(b[0], c[0], t) : 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))); }
  }
  rings.push(ST[ST.length - 1]);
  const P: number[] = [], U: number[] = [], I: number[] = [];
  rings.forEach(([z, rx, ry, yc]) => { for (let j = 0; j <= seg; j++) { const a = (j / seg) * Math.PI * 2; P.push(Math.sin(a) * rx, yc + Math.cos(a) * ry, z); U.push((z - Z0) / LEN, j / seg); } });
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); outward(g); g.computeVertexNormals();
  // weld the seam normals
  const n = g.getAttribute('normal'); for (let i = 0; i < rings.length; i++) { const a = i * (seg + 1), b = a + seg; const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
  return g;
}

const lines = (g: CanvasRenderingContext2D, w: number, c: string) => { g.lineWidth = w; g.strokeStyle = c; };
/** Skin relief and wear for the hull: frames, stringer laps, rivets, access panels. Grey 128 = flush. */
function hullBump() {
  const W = 4096, H = 1024, M = W / LEN, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, R = rng(11), X = (z: number) => (z - Z0) * M; g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  const Ya = [0, 52, 96, 128, 180, 232, 264, 308, 360].map(a => (a / 360) * H), fr: number[] = []; for (let z = -15.2; z < 17.5; z += z < -13 || z > 10 ? 1.6 : 3.28) fr.push(X(z));
  lines(g, 2.4, '#3c3c3c'); for (const x of fr) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (const y of Ya) { g.beginPath(); g.moveTo(X(-15.2), y); g.lineTo(X(17), y); g.stroke(); }
  g.fillStyle = '#a2a2a2'; for (const x of fr) for (const o of [-7, 7]) for (let y = 4; y < H; y += 9) g.fillRect(x + o - 1, y - 1, 2, 2); for (const y of Ya) for (const o of [-6, 6]) for (let x = X(-15.2); x < X(17); x += 9) g.fillRect(x - 1, y + o - 1, 2, 2);
  lines(g, 1.8, '#4a4a4a'); for (let i = 0; i < 46; i++) { const x = X(-14 + R() * 29), y = (118 + R() * 124) / 360 * H, w = 14 + R() * 46, h = 10 + R() * 26; g.beginPath(); g.roundRect(x, y, w, h, 4); g.stroke(); }
  for (const s of [0, 1]) { g.save(); if (s) g.transform(1, 0, 0, -1, 0, H); lines(g, 5, '#262626'); for (const z of [-13.4, 10.6]) { g.beginPath(); g.roundRect(X(z), 58 / 360 * H, 0.85 * M, 1.75 * M, 0.12 * M); g.stroke(); } g.beginPath(); g.roundRect(X(6.2), 128 / 360 * H, 1.1 * M, 0.9 * M, 8); g.stroke(); g.beginPath(); g.roundRect(X(-9.2), 130 / 360 * H, 1.2 * M, 0.9 * M, 8); g.stroke(); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}
/** Years of oil, rain and hydraulic streaks, multiplied over the paint. */
export function grime(g: CanvasRenderingContext2D, W: number, H: number, k: number, streak: (R: () => number) => [number, number, number, number]) { const R = rng(29); g.save(); g.globalCompositeOperation = 'multiply'; for (let i = 0; i < k; i++) { const [x, y, dx, dy] = streak(R), q = g.createLinearGradient(x, y, x + dx, y + dy), a = 0.03 + R() * 0.10; q.addColorStop(0, `rgba(70,58,46,${a})`); q.addColorStop(1, 'rgba(70,58,46,0)'); g.strokeStyle = q; g.lineWidth = 1 + R() * 5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx, y + dy); g.stroke(); } g.restore(); void W; void H; }
/** Wing and tailplane skin seen from above: u = span, v = chordwise position in metres. */
function wingMaps() {
  const W = 2048, H = 1024, mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')!] as const; }, [c, g] = mk(), [b, h] = mk(), R = rng(17); g.fillStyle = '#969b9f'; g.fillRect(0, 0, W, H); h.fillStyle = '#808080'; h.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${R() < 0.5 ? '130,134,138' : '168,172,175'},${R() * 0.25})`; g.fillRect(R() * W, R() * H, 40 + R() * 260, 20 + R() * 120); }
  for (const [q, w, col] of [[g, 1.6, 'rgba(60,66,72,.55)'], [h, 2.6, '#3a3a3a']] as const) { lines(q, w, col); for (let x = 0; x < W; x += 86) { q.beginPath(); q.moveTo(x, 0); q.lineTo(x, H); q.stroke(); } for (const y of [0.16, 0.34, 0.56, 0.74]) { q.beginPath(); q.moveTo(0, y * H); q.lineTo(W, y * H); q.stroke(); } for (let x = 43; x < W; x += 86) { q.beginPath(); q.ellipse(x, 0.45 * H, 20, 42, 0, 0, 7); q.stroke(); } }
  h.fillStyle = '#a4a4a4'; g.fillStyle = 'rgba(70,76,82,.35)'; for (let x = 0; x < W; x += 86) for (let y = 6; y < H; y += 11) for (const o of [-6, 6]) { h.fillRect(x + o, y, 2, 2); g.fillRect(x + o, y, 1.5, 1.5); } for (const y of [0.16, 0.34, 0.56, 0.74]) for (let x = 4; x < W; x += 9) for (const o of [-7, 7]) { h.fillRect(x, y * H + o, 2, 2); g.fillRect(x, y * H + o, 1.5, 1.5); }
  grime(g, W, H, 420, r2 => [r2() * W, (0.3 + r2() * 0.5) * H, (r2() - 0.5) * 8, 60 + r2() * 260]); g.strokeStyle = 'rgba(30,32,36,.75)'; g.lineWidth = 3; g.setLineDash([16, 10]); g.strokeRect(0.13 * W, 0.36 * H, 0.2 * W, 0.34 * H); g.setLineDash([]);
  const le = g.createLinearGradient(0, 0, 0, 0.13 * H); le.addColorStop(0, '#e3e6e8'); le.addColorStop(0.92, '#cfd3d6'); le.addColorStop(1, '#6b7075'); g.fillStyle = le; g.fillRect(0, 0, W, 0.13 * H);
  const [m, n] = mk(); n.fillStyle = 'rgb(0,118,30)'; n.fillRect(0, 0, W, H); n.fillStyle = 'rgb(0,58,235)'; n.fillRect(0, 0, W, 0.13 * H);
  const tx = (q: HTMLCanvasElement, srgb = false) => { const t = new THREE.CanvasTexture(q); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }; return { map: tx(c, true), bump: tx(b), orm: tx(m) };
}
function liveryTexture(aniso: number) {
  const W = 4096, H = 1024; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!;
  g.fillStyle = '#e6e4de'; g.fillRect(0, 0, W, H);
  const X = (z: number) => ((z - Z0) / LEN) * W, Y = (a: number) => (a / 360) * H, M = W / LEN;
  const half = (right: boolean) => {
    g.save(); g.beginPath(); g.rect(0, right ? H / 2 : 0, W, H / 2); g.clip();
    if (right) g.transform(1, 0, 0, -1, 0, H);
    // belly
    g.fillStyle = '#c9c6bf'; g.fillRect(0, Y(142), W, Y(40));
    // sunset sweep up to the tail
    const sweep = (z: number, col: string, w: number) => { g.fillStyle = col; g.beginPath(); g.moveTo(X(z), Y(180)); g.bezierCurveTo(X(z + 5), Y(150), X(z + 5.5), Y(70), X(z + 8.5), 0); g.lineTo(X(z + 8.5 + w), 0); g.bezierCurveTo(X(z + 5.5 + w), Y(70), X(z + 5 + w), Y(150), X(z + w), Y(180)); g.fill(); };
    sweep(1.8, AMBER, 60); sweep(5.4, CORAL, 60); sweep(8.6, PINK, 60);
    sweep(0.9, AMBER, 0.45); sweep(0.1, AMBER, 0.22);
    // five-line stave running along the cabin
    g.lineWidth = 0.035 * M; g.strokeStyle = AMBER;
    for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(X(-5.4), Y(104 + i * 4.4)); g.bezierCurveTo(X(-3), Y(100 + i * 4.4), X(0), Y(122 + i * 4.4), X(3.5), Y(112 + i * 5)); g.stroke(); }
    const note = (z: number, a: number, s: number, col: string) => { g.fillStyle = col; const x = X(z), y = Y(a); g.save(); g.translate(x, y); g.rotate(-0.35); g.beginPath(); g.ellipse(0, 0, 0.17 * M * s, 0.12 * M * s, 0, 0, 7); g.fill(); g.restore(); g.fillRect(x + 0.12 * M * s, y - 0.75 * M * s, 0.045 * M * s, 0.72 * M * s); };
    note(-4.4, 118, 0.8, CORAL); note(-3.3, 122, 0.8, CORAL); note(-1.4, 126, 0.8, PINK);
    // cabin windows, doors, flight deck glazing
    const rr = (x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
    for (let z = -11.2; z < 9.6; z += 0.82) { rr(X(z) - 0.17 * M, Y(66), 0.34 * M, 0.44 * M, 0.13 * M); g.fillStyle = '#c9ced2'; g.fill(); rr(X(z) - 0.135 * M, Y(66) + 0.035 * M, 0.27 * M, 0.37 * M, 0.11 * M); g.fillStyle = '#152433'; g.fill(); }
    g.lineWidth = 3; g.strokeStyle = 'rgba(70,80,90,.55)';
    for (const z of [-13.4, 10.6]) { rr(X(z), Y(58), 0.85 * M, 1.75 * M, 0.12 * M); g.stroke(); rr(X(z) + 0.31 * M, Y(66), 0.22 * M, 0.3 * M, 6); g.fillStyle = '#152433'; g.fill(); }
    g.strokeStyle = 'rgba(90,100,110,.22)'; g.lineWidth = 2; for (const z of [-12, -8, -4, 0, 4, 8, 11.6]) { g.beginPath(); g.moveTo(X(z), 0); g.lineTo(X(z), Y(180)); g.stroke(); }
    g.fillStyle = '#10202d'; const poly = (p: number[][]) => { g.beginPath(); p.forEach(([z, a], i) => (i ? g.lineTo(X(z), Y(a)) : g.moveTo(X(z), Y(a)))); g.closePath(); g.fill(); g.lineWidth = 7; g.strokeStyle = '#7d868d'; g.stroke(); };
    poly([[-15.75, 2], [-14.95, 3], [-14.62, 42], [-15.45, 54], [-15.72, 30]]); poly([[-14.5, 44], [-13.85, 47], [-13.72, 66], [-14.75, 72], [-15.3, 57]]);
    // titles
    g.save(); g.translate(X(-10.5), Y(112)); if (right) g.scale(-1, 1); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${1.35 * M}px "Big Shoulders Display", Impact, sans-serif`; (g as any).letterSpacing = `${0.12 * M}px`; const gr = g.createLinearGradient(-2.6 * M, 0, 2.6 * M, 0); gr.addColorStop(right ? 1 : 0, AMBER); gr.addColorStop(0.55, CORAL); gr.addColorStop(right ? 0 : 1, PINK); g.fillStyle = gr; g.fillText('JAZZ', 0, 0);
    g.restore();
    g.save(); g.translate(X(-7.4), Y(124)); if (right) g.scale(-1, 1); g.font = `600 ${0.5 * M}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#3a3440'; (g as any).letterSpacing = `${0.1 * M}px`; g.fillText('AIRLINES', 0, 0); g.restore();
    g.save(); g.translate(X(8.4), Y(98)); if (right) g.scale(-1, 1); g.font = `700 ${0.5 * M}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.fillStyle = '#fff'; g.fillText('VT-JZZ', 0, 0); g.restore();
    g.restore();
  };
  half(false); half(true);
  { const Rz = (z: number) => X(z); lines(g, 1.5, 'rgba(70,78,86,.30)'); for (let z = -15.2; z < 17.5; z += z < -13 || z > 10 ? 1.6 : 3.28) { g.beginPath(); g.moveTo(Rz(z), 0); g.lineTo(Rz(z), H); g.stroke(); } for (const a of [52, 96, 128, 232, 264, 308]) { g.beginPath(); g.moveTo(X(-15.2), Y(a)); g.lineTo(X(17), Y(a)); g.stroke(); } }
  grime(g, W, H, 900, R => { const up = R() < 0.35, a = up ? 66 + R() * 30 : 118 + R() * 62, y = Y(R() < 0.5 ? a : 360 - a); return [X(-14 + R() * 29), y, 40 + R() * 420, (R() - 0.5) * 8]; });
  g.fillStyle = 'rgba(40,44,48,.9)'; for (const s of [130, 230]) for (const z of [-14.4, -14.1, -13.85]) { g.beginPath(); g.arc(X(z), Y(s), 5, 0, 7); g.fill(); } // static ports
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}
function finTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 512, 512, 0); gr.addColorStop(0, CORAL); gr.addColorStop(0.35, PINK); gr.addColorStop(0.75, '#c21c79'); gr.addColorStop(1, '#8f1c86'); g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  g.fillStyle = AMBER; g.beginPath(); g.moveTo(0, 512); g.lineTo(0, 330); g.bezierCurveTo(160, 330, 300, 200, 512, 60); g.lineTo(512, 130); g.bezierCurveTo(320, 300, 200, 430, 130, 512); g.fill();
  // beamed notes
  g.fillStyle = '#fffaf0'; g.save(); g.translate(262, 250); g.rotate(-0.12); for (const x of [-62, 48]) { g.beginPath(); g.ellipse(x, 92, 36, 26, -0.4, 0, 7); g.fill(); g.fillRect(x + 24, -70, 12, 160); } g.beginPath(); g.moveTo(-38, -70); g.lineTo(84, -92); g.lineTo(84, -52); g.lineTo(-38, -30); g.fill(); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const FOIL = Array.from({ length: 17 }, (_, i) => { const x = 0.5 - 0.5 * Math.cos((i / 16) * Math.PI); return [x, Math.max(0, (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4) * 10)]; });
export interface Sec { p: THREE.Vector3; c: number; t: number }
/** Loft an aerofoil through leading-edge sections. `n` is the thickness direction. */
export function loft(secs: Sec[], n: THREE.Vector3, uv?: (p: THREE.Vector3) => [number, number]) {
  const prof = [...FOIL.map(([x, y]) => [x, y]), ...FOIL.slice(1, -1).reverse().map(([x, y]) => [x, -y * 0.75])];
  const K = prof.length, P: number[] = [], U: number[] = [], I: number[] = [];
  for (const s of secs) for (let j = 0; j < K; j++) { const v = s.p.clone().addScaledVector(n, prof[j][1] * s.t * 0.5); v.z += prof[j][0] * s.c; P.push(v.x, v.y, v.z); const q = uv ? uv(v) : [Math.abs(s.p.x + (n.x > 0.5 ? s.p.y : 0)) / 15, prof[j][0]]; U.push(q[0], q[1]); }
  for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < K; j++) { const a = i * K + j, b = i * K + ((j + 1) % K); I.push(a, b, a + K, b, b + K, a + K); }
  for (const [o, f] of [[0, 1], [(secs.length - 1) * K, 0]]) for (let j = 1; j < K - 1; j++) f ? I.push(o, o + j + 1, o + j) : I.push(o, o + j, o + j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return outward(g);
}
const wingSecs = (s: number): Sec[] => [
  { p: V3(0, -1.2, -3.7), c: 6.5, t: 0.95 }, { p: V3(s * 1.5, -1.12, -2.95), c: 5.65, t: 0.82 }, { p: V3(s * 4.9, -0.86, -1.2), c: 3.95, t: 0.52 },
  { p: V3(s * 9.4, -0.42, 1.05), c: 2.72, t: 0.32 }, { p: V3(s * 13.5, 0.02, 3.1), c: 1.62, t: 0.18 }, { p: V3(s * 14.1, 0.22, 3.5), c: 1.4, t: 0.14 }, { p: V3(s * 14.45, 0.7, 4.0), c: 1.1, t: 0.1 }, { p: V3(s * 14.75, 1.75, 4.95), c: 0.55, t: 0.05 },
];
/** Trailing-edge panel hinged along a→b. Local +z trails aft. */
export function panel(a: THREE.Vector3, b: THREE.Vector3, chord: number, thick: number, mat: THREE.Material) {
  const pivot = new THREE.Group(); pivot.position.copy(a);
  const d = b.clone().sub(a), L = d.length(); const flip = d.x < 0;
  const xa = d.clone().normalize().multiplyScalar(flip ? -1 : 1), ya = V3(0, 1, 0), za = new THREE.Vector3().crossVectors(xa, ya).normalize(); ya.crossVectors(za, xa);
  pivot.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xa, ya, za));
  const s = flip ? -1 : 1;
  const g = loft([{ p: V3(0, 0, 0), c: chord, t: thick }, { p: V3(s * L, 0, 0), c: chord * 0.82, t: thick * 0.8 }], V3(0, 1, 0));
  const h = new THREE.Group(); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; h.add(m); pivot.add(h); return { pivot, h };
}
/** Make every triangle face outwards, whatever order it was built in. */
export function outward(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'), i = g.index!; let v = 0; const a = V3(0, 0, 0), b = V3(0, 0, 0), c = V3(0, 0, 0); g.computeBoundingBox(); const m = g.boundingBox!.getCenter(V3(0, 0, 0));
  for (let k = 0; k < i.count; k += 3) { a.fromBufferAttribute(p, i.getX(k)).sub(m); b.fromBufferAttribute(p, i.getX(k + 1)).sub(m); c.fromBufferAttribute(p, i.getX(k + 2)).sub(m); v += a.dot(b.cross(c)); }
  return v < 0 ? flipWinding(g) : g;
}
function flipWinding(g: THREE.BufferGeometry) { const i = g.index!; for (let k = 0; k < i.count; k += 3) { const t = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, t); } g.computeVertexNormals(); return g; }
const mirror = (_s: number, g: THREE.BufferGeometry) => g;
const nacelle = () => { const pts = [[0.62, 0.2], [0.72, 0.03], [0.8, 0], [0.89, 0.12], [0.95, 0.6], [0.965, 1.0], [0.955, 1.5], [0.915, 2.1], [0.85, 2.6], [0.76, 3.05], [0.7, 3.24], [0.675, 3.25], [0.66, 2.8], [0.64, 2.2]].map(([r, y]) => new THREE.Vector2(r, y)); const g = new THREE.LatheGeometry(pts, 56); g.rotateX(Math.PI / 2); g.translate(0, 0, -1.9); return g; };
const finGeo = () => loft([{ p: V3(0, 1.0, 9.9), c: 6.6, t: 0.3 }, { p: V3(0, 2.0, 11.6), c: 4.7, t: 0.36 }, { p: V3(0, 6.9, 15.6), c: 2.35, t: 0.18 }, { p: V3(0, 7.1, 16.0), c: 1.8, t: 0.1 }], V3(1, 0, 0), v => [(v.z - 11) / 7.2, (v.y - 1.2) / 6]);
const stabSecs = (s: number): Sec[] => [{ p: V3(s * 0.2, 1.25, 14.2), c: 2.7, t: 0.28 }, { p: V3(s * 5.9, 1.85, 17.0), c: 1.15, t: 0.12 }];
const ENG = (s: number) => V3(s * 4.9, -1.62, -2.75);

/** A ring of twisted blades, root to tip. */
function blades(n: number, r0: number, r1: number, c0: number, c1: number) {
  const P: number[] = [], I: number[] = [], N = 8; for (let b = 0; b < n; b++) { const o = P.length / 3, A = (b / n) * Math.PI * 2; for (let i = 0; i <= N; i++) { const k = i / N, r = r0 + (r1 - r0) * k, tw = 0.45 + k * 0.62, c = c0 + (c1 - c0) * k + Math.sin(k * 3.14) * 0.035, sweep = k * k * 0.05; for (let j = 0; j < 4; j++) { const q = j / 3 - 0.5, cam = (0.25 - q * q) * 0.045, u = Math.sin(tw) * q * c + Math.cos(tw) * cam, z = Math.cos(tw) * q * c - Math.sin(tw) * cam + sweep, a = A + u / r; P.push(Math.sin(a) * r, Math.cos(a) * r, z); } } for (let i = 0; i < N; i++) for (let j = 0; j < 3; j++) { const a = o + i * 4 + j; I.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
/** Engine cowling paint: seams, latches, warning band, exhaust soot. */
function cowl() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const g = c.getContext('2d')!; g.fillStyle = '#eda428'; g.fillRect(0, 0, 2048, 1024); const Y = (v: number) => (1 - v) * 1024; lines(g, 3, 'rgba(70,40,10,.6)'); for (const v of [0.24, 0.46, 0.66]) { g.beginPath(); g.moveTo(0, Y(v)); g.lineTo(2048, Y(v)); g.stroke(); } for (const u of [0.02, 0.48, 0.52, 0.98]) { g.beginPath(); g.moveTo(u * 2048, Y(0.24)); g.lineTo(u * 2048, Y(0.7)); g.stroke(); } g.fillStyle = 'rgba(70,40,10,.4)'; for (const v of [0.225, 0.255, 0.445, 0.475]) for (let x = 0; x < 2048; x += 16) g.fillRect(x, Y(v), 3, 3);
  g.fillStyle = '#d8dadc'; for (let i = 0; i < 6; i++) g.fillRect(0.49 * 2048 + i * 9, Y(0.3 + i * 0.025), 16, 7); g.fillStyle = 'rgba(178,40,30,.85)'; g.fillRect(0, Y(0.275), 2048, 7); const so = g.createLinearGradient(0, Y(0.66), 0, Y(0.85)); so.addColorStop(0, 'rgba(40,30,24,0)'); so.addColorStop(1, 'rgba(40,30,24,.55)'); g.fillStyle = so; g.fillRect(0, 0, 2048, Y(0.66)); g.fillStyle = '#4d4f52'; g.fillRect(0, 0, 2048, Y(0.8)); grime(g, 2048, 1024, 260, R => [R() * 2048, Y(0.25 + R() * 0.3), (R() - 0.5) * 6, -60 - R() * 200]);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

export interface GlowSprite { s: THREE.Sprite; base: number }
export class Exterior {
  root = new THREE.Group();
  private flaps: { h: THREE.Object3D; k: number }[] = []; private ail: THREE.Object3D[] = []; private spoil: THREE.Object3D[] = []; private elev: THREE.Object3D[] = []; private rud!: THREE.Object3D;
  private fans: THREE.Object3D[] = []; private legs: { g: THREE.Object3D; strut: THREE.Object3D; wheels: THREE.Object3D[]; nose: boolean; side: number }[] = [];
  private nav: THREE.Sprite[] = []; private strobe: THREE.Sprite[] = []; private beacon: THREE.Sprite[] = []; private land: THREE.Sprite[] = [];
  /** shown together with the cabin interior */
  fuselage: THREE.Mesh; nonWing: THREE.Object3D[] = [];
  private static glow: THREE.Texture; private blurM = new THREE.MeshStandardMaterial({ color: '#6f7378', roughness: 0.4, metalness: 0.8, transparent: true, opacity: 0, depthWrite: false });

  constructor(aniso: number) {
    const R = this.root;
    const paint = new THREE.MeshPhysicalMaterial({ map: liveryTexture(aniso), roughness: 0.32, metalness: 0.02, clearcoat: 0.8, clearcoatRoughness: 0.12 });
    const wm = wingMaps(), bump = hullBump(); paint.bumpMap = bump; paint.bumpScale = 1.6;
    const grey = new THREE.MeshStandardMaterial({ map: wm.map, bumpMap: wm.bump, bumpScale: 1.4, roughnessMap: wm.orm, metalnessMap: wm.orm, roughness: 1, metalness: 1 }), rb = T.asphaltN.clone(); rb.repeat.set(6, 2); rb.needsUpdate = true; const dark = new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.82, normalMap: rb, normalScale: new THREE.Vector2(0.5, 0.5) }), steel = new THREE.MeshStandardMaterial({ color: '#c3c7ca', roughness: 0.26, metalness: 0.95 }), ti = new THREE.MeshStandardMaterial({ color: '#8e9196', roughness: 0.34, metalness: 0.9, side: THREE.DoubleSide }), burnt = new THREE.MeshStandardMaterial({ color: '#8a7360', roughness: 0.42, metalness: 0.9, side: THREE.DoubleSide });
    const tail = new THREE.MeshPhysicalMaterial({ map: finTexture(), roughness: 0.3, clearcoat: 0.7 }), amber = new THREE.MeshPhysicalMaterial({ map: cowl(), roughness: 0.34, clearcoat: 0.8, side: THREE.DoubleSide }), rudM = new THREE.MeshPhysicalMaterial({ color: '#e59a22', roughness: 0.34, clearcoat: 0.7 }), flapM = new THREE.MeshStandardMaterial({ map: wm.map, bumpMap: wm.bump, bumpScale: 1, roughness: 0.5, metalness: 0.15 }), pinkM = new THREE.MeshStandardMaterial({ color: PINK, roughness: 0.35 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = R) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    this.fuselage = add(fuselageGeo(), paint);
    const belly = add(new THREE.SphereGeometry(1, 48, 28), new THREE.MeshStandardMaterial({ color: '#b9b6b0', roughness: 0.42, bumpMap: bump, bumpScale: 1.2 })); belly.scale.set(1.62, 0.85, 5.6); belly.position.set(0, -1.2, -0.1);
    const fin = add(finGeo(), tail); this.nonWing.push(this.fuselage, belly, fin);
    { const a = V3(0, 1.75, 16.3), b = V3(0, 6.75, 17.85); const g = loft([{ p: V3(0, 0, 0), c: 1.35, t: 0.22 }, { p: b.clone().sub(a), c: 0.7, t: 0.12 }], V3(1, 0, 0)); this.rud = new THREE.Group(); this.rud.position.copy(a); add(g, rudM, this.rud); R.add(this.rud); this.nonWing.push(this.rud); }

    for (const s of [-1, 1]) {
      const UP = V3(0, 1, 0);
      const wing = wingSecs(s); add(mirror(s, loft(wing.slice(0, 6), UP)), grey); add(mirror(s, loft(wing.slice(5), V3(0.4 * -s, 0.9, 0).normalize())), pinkM);
      add(mirror(s, loft(stabSecs(s), UP)), grey);
      const p1 = panel(V3(s * 1.7, -1.17, 2.0), V3(s * 4.75, -0.95, 2.05), 1.35, 0.2, flapM), p2 = panel(V3(s * 5.0, -0.93, 2.05), V3(s * 9.7, -0.46, 3.05), 1.05, 0.16, flapM);
      const a1 = panel(V3(s * 9.9, -0.4, 3.25), V3(s * 13.3, 0, 4.15), 0.62, 0.11, grey);
      const sp = [[2.2, 3.4], [3.5, 4.7], [5.4, 7], [7.1, 8.8]].map(([a, b]) => { const za = (x: number) => x < 4.9 ? 1.5 : 1.45 + (x - 4.9) * 0.24, ya = (x: number) => -0.98 + (x - 2) * 0.088; return panel(V3(s * a, ya(a) + 0.17, za(a)), V3(s * b, ya(b) + 0.15, za(b)), 0.75, 0.05, flapM); });
      const e = panel(V3(s * 0.7, 1.32, 16.4), V3(s * 5.7, 1.84, 17.85), 0.72, 0.13, grey);
      R.add(p1.pivot, p2.pivot, a1.pivot, e.pivot); this.flaps.push({ h: p1.h, k: 1 }, { h: p2.h, k: 0.92 }); this.ail.push(a1.h); this.elev.push(e.h); sp.forEach(q => { R.add(q.pivot); this.spoil.push(q.h); });
      // flap-track fairings
      for (const x of [3.3, 6.6, 9]) { const f = add(new THREE.SphereGeometry(1, 18, 12), flapM); f.scale.set(0.13, 0.16, 1.0); f.position.set(s * x, -1.24 + (x - 2) * 0.09, x < 5 ? 2.1 : 1.9 + (x - 5) * 0.24); }
      // engine
      const E = new THREE.Group(); E.position.copy(ENG(s)); R.add(E);
      add(nacelle(), amber, E);
      const lip = add(new THREE.TorusGeometry(0.795, 0.082, 18, 64), steel, E); lip.position.z = -1.87;
      const inlet = add(new THREE.CircleGeometry(0.72, 28), dark, E); inlet.position.z = -1.25; inlet.rotation.y = Math.PI;
      const fan = new THREE.Group(); fan.position.z = -1.35; fan.add(new THREE.Mesh(blades(24, 0.2, 0.7, 0.2, 0.17), ti)); const vanes = add(blades(40, 0.45, 0.68, 0.1, 0.16), ti, E); vanes.position.z = 1.0; vanes.castShadow = false;
      const liner = add(new THREE.CylinderGeometry(0.725, 0.66, 0.62, 48, 1, true), new THREE.MeshStandardMaterial({ color: '#777b80', roughness: 0.6, metalness: 0.4, side: THREE.BackSide }), E); liner.rotation.x = -Math.PI / 2; liner.position.z = -1.5; const blur = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.71, 48), this.blurM); blur.rotation.y = Math.PI; blur.position.z = -1.47; E.add(blur);
      const spin = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.42], [0.05, 0.39], [0.12, 0.29], [0.18, 0.15], [0.215, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 32), new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.35, metalness: 0.5 })); spin.rotation.x = -Math.PI / 2; spin.position.z = 0.02; fan.add(spin); const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 8, 28, 4), new THREE.MeshBasicMaterial({ color: '#fff' })); swirl.position.z = -0.24; fan.add(swirl); E.add(fan); this.fans.push(fan);
      const core = add(new THREE.CylinderGeometry(0.44, 0.29, 1.5, 40, 1, true), burnt, E); core.rotation.x = -Math.PI / 2; core.position.z = 1.5; const plug = add(new THREE.ConeGeometry(0.2, 0.75, 28), burnt, E); plug.rotation.x = Math.PI / 2; plug.position.z = 2.4;
      const py = add(loft([{ p: V3(0, 0.75, -1.1), c: 3.6, t: 0.28 }, { p: V3(0, 1.0, 0.3), c: 3.2, t: 0.22 }], V3(1, 0, 0)), flapM, E); void py;
    }
    this.gear(dark, steel);
    // lights
    if (!Exterior.glow) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, '#fff'); q.addColorStop(0.2, 'rgba(255,255,255,.7)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); Exterior.glow = new THREE.CanvasTexture(c); }
    const sprite = (x: number, y: number, z: number, c: string, k: number, size: number, l: THREE.Sprite[]) => { const m = new THREE.SpriteMaterial({ map: Exterior.glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }); m.color.set(c).multiplyScalar(k); const s = new THREE.Sprite(m); s.position.set(x, y, z); s.scale.setScalar(size); s.onBeforeRender = (_r, _s, cam) => { const e = s.matrixWorld.elements, c = cam.matrixWorld.elements, d = Math.hypot(e[12] - c[12], e[13] - c[13], e[14] - c[14]); m.opacity = this.lum * smooth(4, 42, d); }; R.add(s); l.push(s); };
    sprite(-14.3, 0.3, 3.55, '#ff2a1c', 4, 0.8, this.nav); sprite(14.3, 0.3, 3.55, '#22ff66', 4, 0.8, this.nav);
    sprite(-14.4, 0.3, 4.6, '#ffffff', 5, 1.5, this.strobe); sprite(14.4, 0.3, 4.6, '#ffffff', 5, 1.5, this.strobe); sprite(0, 1.4, 18.3, '#ffffff', 4, 1.1, this.strobe);
    sprite(0, 1.8, 1, '#ff3322', 6, 1.5, this.beacon); sprite(0, -2.1, 1, '#ff3322', 6, 1.5, this.beacon);
    sprite(-1.75, -1.0, -3.2, '#fff4d8', 6, 1.8, this.land); sprite(1.75, -1.0, -3.2, '#fff4d8', 6, 1.8, this.land); sprite(0, -2.2, -13.3, '#fff4d8', 5, 1.2, this.land);
  }
  private lum = -1;
  private gear(dark: THREE.Material, steel: THREE.Material) {
    const white = new THREE.MeshStandardMaterial({ color: '#e9ebec', roughness: 0.45 }), hub = new THREE.MeshStandardMaterial({ color: '#b9bec2', metalness: 0.6, roughness: 0.4 });
    for (const [x, y, z, nose] of [[0, -1.2, -12.9, 1], [-2.97, -0.95, 0.9, 0], [2.97, -0.95, 0.9, 0]] as const) {
      const g = new THREE.Group(); g.position.set(x, y, z); this.root.add(g); const strut = new THREE.Group(); g.add(strut);
      const r = nose ? 0.32 : 0.5, L = -3.25 - y + r; // axle height
      const mk = (o: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number, p: THREE.Object3D) => { const q = new THREE.Mesh(o, m); q.position.set(px, py, pz); q.castShadow = true; p.add(q); return q; };
      mk(new THREE.CylinderGeometry(0.13, 0.13, 1.5, 10), white, 0, L / 2 + 0.35, 0, g); mk(new THREE.CylinderGeometry(0.08, 0.08, 1.4, 10), steel, 0, L + 0.6, 0, strut);
      for (const [px, pz] of [[0.09, 0.1], [-0.09, 0.1]]) { const p = mk(new THREE.CylinderGeometry(0.014, 0.014, 1.5, 6), dark, px, L / 2 + 0.3, pz, g); void p; } for (const q of [0, 1]) { const k = mk(new THREE.BoxGeometry(0.05, 0.42, 0.09), steel, 0, L + 0.42 + q * 0.34, nose ? -0.2 : 0.2, strut); k.rotation.x = (q ? 1 : -1) * (nose ? -0.45 : 0.45); }
      const br = mk(new THREE.CylinderGeometry(0.055, 0.055, 1.5, 6), white, nose ? 0 : -Math.sign(x) * 0.42, L / 2 + 0.3, nose ? 0.4 : 0, g); br.rotation.set(nose ? -0.55 : 0, 0, nose ? 0 : -Math.sign(x) * 0.55);
      mk(new THREE.CylinderGeometry(0.06, 0.06, nose ? 0.6 : 0.95, 8), steel, 0, L, 0, strut).rotation.z = Math.PI / 2;
      const wheels: THREE.Object3D[] = [];
      for (const s of [-1, 1]) { const w = new THREE.Group(); w.position.set(s * (nose ? 0.2 : 0.36), L, 0); const t = mk(new THREE.LatheGeometry([[0.52, -0.26], [0.74, -0.31], [0.92, -0.27], [0.985, -0.17], [1, -0.115], [0.975, -0.1], [1, -0.085], [1, -0.02], [0.975, 0], [1, 0.02], [1, 0.085], [0.975, 0.1], [1, 0.115], [0.985, 0.17], [0.92, 0.27], [0.74, 0.31], [0.52, 0.26]].map(([x, y]) => new THREE.Vector2(x * r, y * r)), 48), dark, 0, 0, 0, w); t.rotation.z = Math.PI / 2; const h = mk(new THREE.CylinderGeometry(r * 0.55, r * 0.55, r * 0.5, 14), hub, 0, 0, 0, w); h.rotation.z = Math.PI / 2; for (let i = 0; i < 5; i++) { const b = mk(new THREE.BoxGeometry(r * 0.53, r * 0.14, r * 0.3), dark, 0, Math.cos(i * 1.257) * r * 0.34, Math.sin(i * 1.257) * r * 0.34, w); b.rotation.x = i * 1.257; } strut.add(w); wheels.push(w); }
      const door = mk(new THREE.BoxGeometry(nose ? 0.04 : 0.06, 0.9, nose ? 1.5 : 1.2), white, nose ? 0.42 : Math.sign(x) * 0.28, -0.5, 0, g); void door;
      this.legs.push({ g, strut, wheels, nose: !!nose, side: Math.sign(x) });
    }
  }
  update(a: Aircraft, t: number, dt: number) {
    const f = a.flapPos / 5;
    this.flaps.forEach(({ h, k }) => { h.rotation.x = f * 37 * DEG * k; h.position.set(0, -0.12 * f, 0.34 * smooth(0, 0.5, f)); });
    const roll = a.ap ? Math.max(-1, Math.min(1, (a.phiHold - a.phi) * 5)) : a.rollIn, pit = a.ap ? 0 : a.pitchIn;
    this.ail[0].rotation.x = lerp(this.ail[0].rotation.x, roll * 0.35, dt * 8); this.ail[1].rotation.x = lerp(this.ail[1].rotation.x, -roll * 0.35, dt * 8);
    this.elev.forEach(e => (e.rotation.x = lerp(e.rotation.x, -pit * 0.35, dt * 8))); this.rud.rotation.y = lerp(this.rud.rotation.y, a.yawIn * 0.35, dt * 8);
    this.spoil.forEach((s, i) => { const inRoll = i < 4 ? Math.max(0, -roll) : Math.max(0, roll); s.rotation.x = -Math.max(a.spoilerPos * 0.95, a.onGround ? 0 : inRoll * 0.18); });
    this.fans.forEach((q, i) => (q.rotation.z -= Math.min(a.n1[i] * 46, 21) * dt)); this.blurM.opacity = smooth(0.12, 0.45, Math.max(a.n1[0], a.n1[1])) * 0.5; const lum = lerp(0.10, 1, Math.max(GL.uNight.value, GL.uOv.value * 0.3)); if (lum !== this.lum) { this.lum = lum; for (const l of [this.nav, this.land, this.strobe, this.beacon]) l.forEach(q => (q.material.opacity = lum)); }
    this.legs.forEach((l, i) => { const g = a.gearPos; l.g.visible = g > 0.03; const e = smooth(0, 1, g);
      if (l.nose) l.g.rotation.x = -(1 - e) * 1.65; else l.g.rotation.z = -(1 - e) * 1.5 * l.side;
      l.strut.position.y = Math.min(0.42, a.legs[i].comp); if (l.nose) l.strut.rotation.y = -a.steer; l.wheels.forEach(w => (w.rotation.x = -a.legs[i].wheel)); });
    const on = a.lights; this.nav.forEach(s => (s.visible = on)); const st = t % 1.3; this.strobe.forEach(s => (s.visible = on && (st < 0.05 || (st > 0.14 && st < 0.19)))); this.beacon.forEach(s => (s.visible = (a.n1[0] > 0.02 || on) && t % 1.1 < 0.13)); this.land.forEach(s => (s.visible = on && a.gearPos > 0.5));
  }
}

/** Light single-mesh jets for the apron. */
let parkedGeo: THREE.BufferGeometry | null = null;
const TAILS = [['#27477c', '#ffffff'], ['#d9952c', '#e8297f'], ['#a83a34', '#ffffff'], ['#2a6e66', '#ffd34d'], ['#4c3466', '#ff8a3c'], ['#ffab1f', '#e8297f']];
export function parkedJet(i: number): THREE.Object3D {
  const g = new THREE.Group();
  if (!parkedGeo) {
    const p: { g: THREE.BufferGeometry; c: string }[] = [{ g: fuselageGeo(18), c: '#ffffff' }];
    for (const s of [-1, 1]) { p.push({ g: mirror(s, loft(wingSecs(s), V3(0, 1, 0))), c: '#cfd3d6' }, { g: mirror(s, loft(stabSecs(s), V3(0, 1, 0))), c: '#cfd3d6' }); const n = nacelle(), e = ENG(s); n.translate(e.x, e.y, e.z); p.push({ g: n, c: '#f2f2f2' }); const q = new THREE.CircleGeometry(0.75, 12); q.rotateY(Math.PI); q.translate(e.x, e.y, e.z - 1.7); p.push({ g: q, c: '#202226' }); const w = new THREE.CylinderGeometry(0.5, 0.5, 0.9, 10); w.rotateZ(Math.PI / 2); w.translate(s * 2.97, -2.45, 0.9); p.push({ g: w, c: '#1c1d20' }); const l = new THREE.BoxGeometry(0.2, 1.6, 0.2); l.translate(s * 2.97, -1.6, 0.9); p.push({ g: l, c: '#dddddd' }); }
    const w = new THREE.CylinderGeometry(0.33, 0.33, 0.5, 10); w.rotateZ(Math.PI / 2); w.translate(0, -2.6, -12.9); p.push({ g: w, c: '#1c1d20' }); const l = new THREE.BoxGeometry(0.16, 1.6, 0.16); l.translate(0, -2, -12.9); p.push({ g: l, c: '#dddddd' });
    for (let z = -11; z < 9.6; z += 0.82) for (const s of [-1, 1]) { const b = new THREE.BoxGeometry(0.04, 0.36, 0.26); b.translate(s * 1.47, 0.45, z); p.push({ g: b, c: '#1b2a38' }); }
    const ws = new THREE.BoxGeometry(2.1, 0.5, 0.9); ws.rotateX(0.5); ws.translate(0, 0.66, -14.95); p.push({ g: ws, c: '#16232f' });
    parkedGeo = merge(p);
  }
  const body = new THREE.Mesh(parkedGeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), fin = new THREE.Mesh(finGeo(), new THREE.MeshLambertMaterial({ color: TAILS[i % 6][0], side: THREE.DoubleSide }));
  body.castShadow = fin.castShadow = true; g.add(body, fin); return g;
}
