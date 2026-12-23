import * as THREE from 'three';
import type { Aircraft } from '../sim/aircraft';
import type { Autopilot } from '../sim/autopilot';
import { DEG, FT, KT } from '../sim/layout';
import { clamp, lerp, rng, smooth } from '../sim/terrain';
import { merge } from '../world/land';
import { G as GL, T } from '../assets';
import { PAINTS } from '../career';
import { grime, loft, outward, panel } from './exterior';
import { F, Screen, crowd, cv, mat, paint, rbox, rep, sway, windscreen } from './interior';

// Firefly: a four-seat, high-wing, single-propeller plane. One set of parts is seen from both sides of the glass.

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** z, half width, belly, top, how square the section is */
const ST = [
  [-2.72, 0.30, -0.36, 0.14, 2.3], [-2.66, 0.38, -0.43, 0.20, 2.5], [-2.5, 0.45, -0.51, 0.26, 2.7], [-2.1, 0.51, -0.58, 0.33, 2.9], [-1.6, 0.55, -0.62, 0.385, 3], [-1.2, 0.57, -0.64, 0.42, 3.1],
  [-1.0, 0.575, -0.645, 0.6, 3.2], [-0.78, 0.58, -0.65, 0.81, 3.4], [-0.56, 0.58, -0.65, 0.95, 3.6], [-0.35, 0.58, -0.65, 1.0, 3.7], [0.4, 0.58, -0.65, 1.0, 3.7], [0.95, 0.56, -0.62, 0.98, 3.5], [1.4, 0.51, -0.53, 0.86, 3.2],
  [1.9, 0.43, -0.4, 0.68, 2.8], [2.7, 0.32, -0.23, 0.53, 2.5], [3.7, 0.2, -0.06, 0.43, 2.3], [4.7, 0.09, 0.1, 0.36, 2.1], [5.15, 0.03, 0.19, 0.31, 2],
];
const Z0 = -2.72, LEN = 7.87, Y0 = -0.75, HIGH = 1.85, SEG = 64;
/** The hull, or a slightly smaller copy for the cabin lining. Each side of the plane gets half of the paint. */
function hull(k = 0) {
  const rings: number[][] = [], P: number[] = [], U: number[] = [], I: number[] = [];
  for (let i = 0; i < ST.length - 1; i++) { const a = ST[Math.max(0, i - 1)], b = ST[i], c = ST[i + 1], d = ST[Math.min(ST.length - 1, i + 2)]; for (let q = 0; q < 5; q++) { const t = q / 5; rings.push(b.map((_, j) => (j === 0 ? lerp(b[0], c[0], t) : 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)))); } } rings.push(ST[ST.length - 1]);
  for (const [z, w, lo, hi, n] of rings) for (let j = 0; j <= SEG + 1; j++) {
    const right = j <= SEG / 2, a = ((right ? j : j - 1) / SEG) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), mid = lerp(lo, hi, 0.46), e = 2 / n, y = mid + Math.sign(c) * Math.abs(c) ** e * (c > 0 ? hi - mid : mid - lo), up = clamp((y - 0.3) / 0.7, 0, 1);
    const x = Math.sign(s) * Math.abs(s) ** e * w * (1 - 0.13 * up); P.push(x - Math.sign(x) * k, y - (y > 0 ? k : -k), z); U.push((z - Z0) / LEN, (right ? 0 : 0.5) + clamp((y - Y0) / HIGH, 0, 1) * 0.5);
  }
  const K = SEG + 2; for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < K - 1; j++) { if (j === SEG / 2) continue; const a = i * K + j, b = a + K; I.push(a, a + 1, b, a + 1, b + 1, b); }
  // both ends closed
  for (const [i, s] of [[0, 1], [rings.length - 1, -1]]) { const c = P.length / 3; P.push(0, lerp(rings[i][2], rings[i][3], 0.46), rings[i][0]); U.push(i ? 1 : 0, 0.2); for (let j = 0; j < K - 1; j++) s > 0 ? I.push(c, i * K + j + 1, i * K + j) : I.push(c, i * K + j, i * K + j + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); outward(g); g.computeVertexNormals();
  const n = g.getAttribute('normal'); for (let i = 0; i < rings.length; i++) for (const [p, q] of [[0, K - 1], [SEG / 2, SEG / 2 + 1]]) { const a = i * K + p, b = i * K + q, v = V3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); }
  return g;
}
/** Only the part of a hull between two stations and above a line: the glass itself. */
function slice(g: THREE.BufferGeometry, keep: (x: number, y: number, z: number) => boolean) { const p = g.getAttribute('position'), I: number[] = [], i = g.index!; for (let k = 0; k < i.count; k += 3) { const q = [0, 1, 2].map(j => i.getX(k + j)), m = (f: (n: number) => number) => (f(q[0]) + f(q[1]) + f(q[2])) / 3; if (keep(m(n => p.getX(n)), m(n => p.getY(n)), m(n => p.getZ(n)))) I.push(...q); } const o = g.clone(); o.setIndex(I); return o; }

/** Windows as (z, y) outlines, seen from the side. */
const PANES: [number, number][][] = [
  [[-1.32, 0.445], [-0.66, 0.445], [-0.5, 0.86], [-0.47, 1.1], [-1.5, 1.1]], // windscreen, wrapping over the top
  [[-0.56, 0.42], [0.36, 0.42], [0.33, 0.83], [-0.4, 0.83]], [[0.46, 0.42], [1.14, 0.44], [0.98, 0.79], [0.44, 0.83]], [[1.3, 0.62], [1.93, 0.56], [1.95, 1.1], [1.28, 1.1]],
];
const W = 4096, H = 2048;
/** `lining` paints the inside instead. Both leave real holes where the glass goes. */
function skin(c: HTMLCanvasElement, kind: number, lining = false) {
  c.width = lining ? W / 2 : W; c.height = lining ? H / 2 : H; const g = c.getContext('2d')!, P = PAINTS[kind], night = kind === 3; if (lining) g.scale(0.5, 0.5);
  const M = W / LEN, X = (z: number) => (z - Z0) * M, MY = H / 2 / HIGH, half = (side: 0 | 1, draw: (Y: (y: number) => number) => void) => { g.save(); g.beginPath(); g.rect(0, side ? 0 : H / 2, W, H / 2); g.clip(); draw(y => H - (side ? H / 2 : 0) - (y - Y0) * MY); g.restore(); };
  for (const side of [0, 1] as const) half(side, Y => {
    const poly = (p: [number, number][], r = 26) => { g.beginPath(); p.forEach((_, i) => { const a = p[i], b = p[(i + 1) % p.length], n = p[(i + 2) % p.length], m = (u: number[], v: number[]) => [X((u[0] + v[0]) / 2), Y((u[1] + v[1]) / 2)] as const; if (!i) g.moveTo(...m(a, b)); g.arcTo(X(b[0]), Y(b[1]), ...m(b, n), r); }); g.closePath(); };
    if (lining) { const q = g.createLinearGradient(0, Y(1), 0, Y(-0.7)); q.addColorStop(0, '#c9c2b4'); q.addColorStop(0.42, '#a89f90'); q.addColorStop(0.44, '#5b4a3c'); q.addColorStop(1, '#3a302a'); g.fillStyle = q; g.fillRect(0, 0, W, H); g.strokeStyle = 'rgba(40,30,24,.5)'; g.lineWidth = 6; for (const z of [-0.45, 0.4, 1.2]) { g.beginPath(); g.moveTo(X(z), Y(-0.6)); g.lineTo(X(z), Y(0.4)); g.stroke(); } }
    else {
      g.fillStyle = P.body; g.fillRect(0, 0, W, H);
      // one sweep of colour from the nose, widening to the tail
      const band = (up: number, dn: number, col: string) => { g.fillStyle = col; g.beginPath(); g.moveTo(X(-2.8), Y(-0.02 + up)); g.bezierCurveTo(X(-1.4), Y(0.13 + up), X(0.4), Y(0.02 + up), X(1.7), Y(0.1 + up)); g.bezierCurveTo(X(3), Y(0.18 + up), X(4), Y(0.5 + up), X(5.4), Y(0.8 + up)); g.lineTo(X(5.4), Y(-0.1 - dn)); g.bezierCurveTo(X(3.6), Y(0.06 - dn), X(2), Y(-0.1 - dn), X(0.6), Y(-0.16 - dn)); g.bezierCurveTo(X(-1), Y(-0.22 - dn), X(-2), Y(-0.24 - dn), X(-2.8), Y(-0.32 - dn)); g.fill(); };
      band(0.0, 0.0, P.trim); g.save(); g.globalAlpha = 0.9; const line = (d: number, w: number) => { g.strokeStyle = night ? '#f7e7bd' : '#22304c'; g.lineWidth = w * M; g.beginPath(); g.moveTo(X(-2.8), Y(-0.32 - d)); g.bezierCurveTo(X(-2), Y(-0.24 - d), X(-1), Y(-0.22 - d), X(0.6), Y(-0.16 - d)); g.bezierCurveTo(X(2), Y(-0.1 - d), X(3.6), Y(0.06 - d), X(5.4), Y(-0.1 - d)); g.stroke(); }; line(0.035, 0.028); g.restore();
      // cowling: seams, cooling slot, exhaust soot
      g.strokeStyle = 'rgba(40,34,30,.5)'; g.lineWidth = 3; for (const z of [-2.5, -1.24, -0.52, 0.42, 1.24, 2.2, 3.2, 4.2]) { g.beginPath(); g.moveTo(X(z), Y(-0.7)); g.lineTo(X(z), Y(1.1)); g.stroke(); } g.beginPath(); g.moveTo(X(-2.6), Y(-0.1)); g.lineTo(X(-1.24), Y(-0.1)); g.stroke();
      g.strokeStyle = 'rgba(30,26,24,.65)'; g.lineWidth = 4; g.beginPath(); g.roundRect(X(-0.6), Y(0.4), 1.0 * M, 0.93 * MY, 40); g.stroke(); g.fillStyle = '#b8bcc0'; g.beginPath(); g.roundRect(X(0.18), Y(0.27), 0.15 * M, 0.035 * MY, 8); g.fill();
      g.fillStyle = 'rgba(60,64,70,.45)'; for (let z = -2.45; z < 4.8; z += 0.052) for (const y of [-0.42, 0.36]) if (z < -1.25 || z > 1.3) g.fillRect(X(z), Y(y), 3, 3); const so = g.createLinearGradient(X(-1.7), 0, X(0.4), 0); so.addColorStop(0, 'rgba(30,24,20,.6)'); so.addColorStop(1, 'rgba(30,24,20,0)'); g.fillStyle = so; g.fillRect(X(-1.7), Y(-0.5), 2.1 * M, 0.3 * MY);
      grime(g, W, H, 240, R => [X(-2.4 + R() * 6.4), Y(-0.5 + R() * 0.9), 40 + R() * 260, (R() - 0.5) * 8]);
      // name and registration
      const ink = night ? P.trim : '#22304c', word = (t: string, z: number, y: number, px: number, font: string, col: string) => { g.save(); g.translate(X(z), Y(y)); if (side === 0) g.scale(-1, 1); g.font = font.replace('$', String(px * MY)); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col; (g as any).letterSpacing = `${0.03 * MY}px`; g.fillText(t, 0, 0); g.restore(); };
      word('Firefly', -1.86, 0.17, 0.2, 'italic 700 $px "Barlow Condensed", sans-serif', ink); word('VT-FLY', 2.95, 0.12, 0.27, '700 $px "Barlow Condensed", sans-serif', night ? '#1f2f57' : '#fffaf0');
    }
    for (const p of PANES) { g.save(); g.lineWidth = lining ? 34 : 26; g.strokeStyle = lining ? '#2c2826' : '#3a3d42'; poly(p); g.stroke(); if (!lining) { g.lineWidth = 12; g.strokeStyle = '#aeb3b8'; g.stroke(); } g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill(); g.restore(); }
  });
  return c;
}
const canvasTex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
function wingSkin() {
  const [c, g] = cv(1024, 512), [b, h] = cv(1024, 512), R = rng(23); g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 512); h.fillStyle = '#808080'; h.fillRect(0, 0, 1024, 512);
  for (let x = 0; x < 1024; x += 52) for (const [q, w, col] of [[g, 1.2, 'rgba(60,66,74,.35)'], [h, 2.4, '#565656']] as const) { q.strokeStyle = col; q.lineWidth = w; q.beginPath(); q.moveTo(x, 0); q.lineTo(x, 512); q.stroke(); } h.fillStyle = '#a8a8a8'; g.fillStyle = 'rgba(70,76,84,.28)'; for (let x = 0; x < 1024; x += 52) for (let y = 5; y < 512; y += 10) for (const o of [-4, 4]) { h.fillRect(x + o, y, 2, 2); g.fillRect(x + o, y, 1.4, 1.4); }
  for (const y of [0.3, 0.66]) { g.strokeStyle = 'rgba(60,66,74,.4)'; g.beginPath(); g.moveTo(0, y * 512); g.lineTo(1024, y * 512); g.stroke(); } grime(g, 1024, 512, 150, r => [r() * 1024, (0.2 + r() * 0.5) * 512, (r() - 0.5) * 5, 40 + r() * 150]); void R;
  const m = canvasTex(c), n = new THREE.CanvasTexture(b); for (const t of [m, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; } return { map: m, bump: n };
}

/** One wide board of round dials, drawn live. */
function dials(s: Screen, a: Aircraft, ap: Autopilot, night: number) {
  const g = s.g, w = s.w, h = s.h; g.fillStyle = '#26221f'; g.fillRect(0, 0, w, h); g.fillStyle = '#322d29'; g.beginPath(); g.roundRect(8, 8, 690, h - 16, 24); g.fill(); g.beginPath(); g.roundRect(716, 8, w - 724, h - 16, 24); g.fill();
  const ink = night > 0.4 ? '#ffcf92' : '#f4f1e8', R = 92, dial = (x: number, y: number, r = R) => { const q = g.createRadialGradient(x, y - r * 0.4, r * 0.2, x, y, r * 1.12); q.addColorStop(0, '#17181b'); q.addColorStop(0.88, '#0a0b0d'); q.addColorStop(0.9, '#6a6e74'); q.addColorStop(1, '#1b1c1f'); g.fillStyle = q; g.beginPath(); g.arc(x, y, r * 1.12, 0, 7); g.fill(); };
  const say = (t: string, x: number, y: number, k = 20, col = ink) => { F(g, k, 700); g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y); };
  const ang = (k: number, a0 = -140, a1 = 140) => (a0 + (a1 - a0) * k - 90) * DEG, tick = (x: number, y: number, t: number, r0: number, r1: number, lw = 3, col = ink) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(x + Math.cos(t) * r0, y + Math.sin(t) * r0); g.lineTo(x + Math.cos(t) * r1, y + Math.sin(t) * r1); g.stroke(); };
  const hand = (x: number, y: number, t: number, r: number, lw = 6, col = '#fff') => { tick(x, y, t, -r * 0.2, r, lw, col); g.fillStyle = '#33363b'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); }, arc = (x: number, y: number, t0: number, t1: number, r: number, col: string, lw = 8) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.arc(x, y, r, t0, t1); g.stroke(); };
  const xs = [122, 354, 586], ys = [122, 346];
  { const [x, y] = [xs[0], ys[0]], k = (v: number) => ang(clamp((v - 30) / 170, 0, 1)); dial(x, y); arc(x, y, k(48), k(88), R - 14, '#f4f1e8', 5); arc(x, y, k(54), k(130), R - 6, '#3ec46d'); arc(x, y, k(130), k(180), R - 6, '#e8b92f'); tick(x, y, k(182), R - 16, R, 6, '#e5322d'); for (let v = 40; v <= 200; v += 20) { tick(x, y, k(v), R - 18, R - 2); say(String(v), x + Math.cos(k(v)) * (R - 34), y + Math.sin(k(v)) * (R - 34), 20); } say('KNOTS', x, y + 34, 15); hand(x, y, k(Math.max(30, a.ias / KT)), R - 18); }
  { const [x, y] = [xs[1], ys[0]]; dial(x, y); g.save(); g.beginPath(); g.arc(x, y, R - 3, 0, 7); g.clip(); g.translate(x, y); g.rotate(-a.phi); g.translate(0, a.theta / DEG * 3); g.fillStyle = '#3f8fd6'; g.fillRect(-300, -400, 600, 400); g.fillStyle = '#7a4e2b'; g.fillRect(-300, 0, 600, 400); g.fillStyle = '#fff'; g.fillRect(-300, -1.5, 600, 3); for (let p = -20; p <= 20; p += 5) if (p) g.fillRect(p % 10 ? -14 : -30, -p * 3 - 1, p % 10 ? 28 : 60, 2); g.restore(); g.strokeStyle = '#ffb52e'; g.lineWidth = 6; g.beginPath(); g.moveTo(x - 56, y); g.lineTo(x - 22, y); g.moveTo(x + 22, y); g.lineTo(x + 56, y); g.stroke(); g.fillStyle = '#ffb52e'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  { const [x, y] = [xs[2], ys[0]], ft = Math.max(0, a.pos.y / FT), k = (v: number) => (v * 360 - 90) * DEG; dial(x, y); for (let v = 0; v < 10; v++) { tick(x, y, k(v / 10), R - 16, R - 2); say(String(v), x + Math.cos(k(v / 10)) * (R - 32), y + Math.sin(k(v / 10)) * (R - 32), 23); } say('FEET', x, y - 30, 15); say(String(Math.round(ft / 10) * 10), x, y + 36, 24, '#ffb52e'); hand(x, y, k(ft / 10000), R - 48, 9); hand(x, y, k((ft % 1000) / 1000), R - 16, 5); }
  { const [x, y] = [xs[0], ys[1]]; dial(x, y); g.save(); g.translate(x, y); g.rotate(a.phi); g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.moveTo(-58, 0); g.lineTo(58, 0); g.moveTo(0, 0); g.lineTo(0, -22); g.stroke(); g.restore(); for (const d of [-20, 0, 20, 160, 180, 200]) tick(x, y, d * DEG, R - 18, R - 2, 4); const sl = clamp(-(a as any).beta * 2 || 0, -1, 1); g.fillStyle = '#e9e6dc'; g.beginPath(); g.roundRect(x - 40, y + 40, 80, 20, 10); g.fill(); g.fillStyle = '#111'; g.beginPath(); g.arc(x + sl * 28, y + 50, 9, 0, 7); g.fill(); }
  { const [x, y] = [xs[1], ys[1]]; dial(x, y); g.save(); g.translate(x, y); g.rotate(-a.psi); for (let d = 0; d < 360; d += 10) { const t = (d - 90) * DEG; tick(0, 0, t, R - (d % 30 ? 12 : 18), R - 2, d % 30 ? 2 : 3); if (d % 30 === 0) { g.save(); g.rotate(d * DEG); say(({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[d] ?? String(d / 10), 0, -R + 32, 23); g.restore(); } } g.restore(); g.fillStyle = '#ffb52e'; g.beginPath(); g.moveTo(x, y - 34); g.lineTo(x + 8, y - 8); g.lineTo(x + 32, y + 4); g.lineTo(x + 8, y + 8); g.lineTo(x + 5, y + 30); g.lineTo(x - 5, y + 30); g.lineTo(x - 8, y + 8); g.lineTo(x - 32, y + 4); g.lineTo(x - 8, y - 8); g.fill(); }
  { const [x, y] = [xs[2], ys[1]], k = (v: number) => (180 + v / 2000 * 150) * DEG; dial(x, y); for (let v = -2000; v <= 2000; v += 500) { tick(x, y, k(v), R - (v % 1000 ? 12 : 18), R - 2); if (v % 1000 === 0) say(String(Math.abs(v / 1000)), x + Math.cos(k(v)) * (R - 34), y + Math.sin(k(v)) * (R - 34), 23); } say('CLIMB', x + 24, y - 24, 14); hand(x, y, k(clamp(a.vs / FT * 60, -2000, 2000)), R - 20); }
  // engine, fuel, radios
  { const x = 832, y = 122, n = a.n1[0], rpm = a.engineOn[0] ? 650 + n * 1950 : n * 1500, k = (v: number) => ang(v / 3000); dial(x, y); arc(x, y, k(2100), k(2600), R - 6, '#3ec46d'); tick(x, y, k(2650), R - 16, R, 6, '#e5322d'); for (let v = 0; v <= 30; v += 5) { tick(x, y, k(v * 100), R - 18, R - 2); say(String(v), x + Math.cos(k(v * 100)) * (R - 34), y + Math.sin(k(v * 100)) * (R - 34), 20); } say('RPM', x, y + 38, 16); hand(x, y, k(rpm * (a.power < 1 ? 0.85 + Math.sin(performance.now() / 70) * 0.04 : 1)), R - 18); }
  [['FUEL', 0.7], ['OIL', 0.55], ['TEMP', a.power < 1 ? 0.96 : 0.5]].forEach(([t, v], i) => { const x = 772 + i * 104, y = 312; dial(x, y, 40); arc(x, y, ang(0.25, -70, 70), ang(0.75, -70, 70), 34, '#3ec46d', 5); hand(x, y, ang(v as number, -70, 70), 30, 4, (v as number) > 0.9 ? '#ff5a47' : '#fff'); say(t as string, x, y + 62, 17); });
  g.fillStyle = '#0a0b0d'; g.beginPath(); g.roundRect(960, 34, w - 992, 76, 8); g.fill(); g.beginPath(); g.roundRect(960, 128, w - 992, 76, 8); g.fill(); say('118.10', 1100, 74, 46, '#ffb52e'); say(ap.on ? 'AP ON' : '121.50', 1100, 168, 46, ap.on ? '#7dffa6' : '#ffb52e'); say(`FLAPS  ${Math.round(a.p.flaps[a.flapIdx].deg)}°`, 1140, 312, 30); s.done();
}

const EYE = V3(-0.27, 0.665, -0.2);
export class PropPlane {
  root = new THREE.Group(); static EYE = EYE;
  /** solid parts, for the sun to hide behind */ nonWing: THREE.Object3D[] = [];
  private inside = new THREE.Group(); private pilot!: THREE.Object3D; private guests: THREE.Object3D[] = []; private crate!: THREE.Object3D;
  private flaps: THREE.Object3D[] = []; private ail: THREE.Object3D[] = []; private elev: THREE.Object3D[] = []; private rud = new THREE.Group(); private fan = new THREE.Group(); private disc: THREE.MeshBasicMaterial; private legs: { g: THREE.Object3D; w: THREE.Object3D }[] = [];
  private wet: THREE.ShaderMaterial; private board = new Screen(1280, 470); private yokes: THREE.Group[] = []; private knob = new THREE.Group(); private lamp = new THREE.PointLight('#ffd9a8', 0, 3, 1.3);
  private nav: THREE.Sprite[] = []; private strobe: THREE.Sprite[] = []; private beacon: THREE.Sprite[] = []; private land: THREE.Sprite[] = [];
  private outer = document.createElement('canvas'); private tex: THREE.CanvasTexture; private body: THREE.MeshPhysicalMaterial; private trim: THREE.MeshPhysicalMaterial; private plain: THREE.MeshPhysicalMaterial; private kind = -1; private tick = 0;

  constructor() {
    const R = this.root, add = (g: THREE.BufferGeometry, m: THREE.Material, p: THREE.Object3D = R) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    const ws = wingSkin(), gloss = { roughness: 0.3, metalness: 0.02, clearcoat: 0.8, clearcoatRoughness: 0.12 };
    this.tex = canvasTex(this.outer); this.body = new THREE.MeshPhysicalMaterial({ ...gloss, map: ws.map, bumpMap: ws.bump, bumpScale: 1 }); this.trim = new THREE.MeshPhysicalMaterial(gloss); this.plain = new THREE.MeshPhysicalMaterial(gloss);
    const steel = mat({ color: '#c3c7ca', roughness: 0.28, metalness: 0.9 }), dark = mat({ color: '#1b1c1f', roughness: 0.75 }), UP = V3(0, 1, 0);
    const h = hull(), shell = add(h, new THREE.MeshPhysicalMaterial({ ...gloss, map: this.tex, alphaTest: 0.5 })); this.nonWing.push(shell);
    const glassy = (y: number, z: number) => y > 0.4 && z > -1.36 && z < 2, pane = new THREE.Mesh(slice(h, (_x, y, z) => glassy(y, z)), new THREE.MeshPhysicalMaterial({ color: '#9fc0cc', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.6 })); pane.scale.setScalar(0.995); pane.renderOrder = 7; R.add(pane);
    this.wet = windscreen(V3(0.3, -0.03, 1.6)); const drops = new THREE.Mesh(slice(h, (_x, y, z) => glassy(y, z) && z < 0.4), this.wet); drops.scale.setScalar(0.998); drops.renderOrder = 8; R.add(drops);
    // one wing over the top, with a strut each side
    const sec = (x: number, y: number, z: number, c: number, t: number) => ({ p: V3(x, y, z), c, t });
    for (const s of [-1, 1]) {
      add(loft([sec(0, 1.0, -0.56, 1.62, 0.21), sec(s * 2.75, 1.035, -0.54, 1.6, 0.2), sec(s * 5.2, 1.07, -0.36, 1.18, 0.13)], UP, v => [Math.abs(v.x) / 5.5, (v.z + 0.6) / 1.7]), this.body);
      add(loft([sec(s * 5.2, 1.07, -0.36, 1.18, 0.13), sec(s * 5.42, 1.09, -0.22, 0.95, 0.1), sec(s * 5.52, 1.12, 0.05, 0.55, 0.04)], UP), this.trim);
      const f = panel(V3(s * 0.62, 0.985, 0.98), V3(s * 2.7, 1.015, 0.98), 0.42, 0.075, this.body), l = panel(V3(s * 2.76, 1.02, 0.98), V3(s * 5.1, 1.05, 0.79), 0.36, 0.06, this.trim); R.add(f.pivot, l.pivot); this.flaps.push(f.h); this.ail.push(l.h);
      add(loft([sec(s * 0.55, -0.42, -0.02, 0.16, 0.05), sec(s * 2.62, 0.97, -0.12, 0.14, 0.045)], V3(-s * 0.8, 0.6, 0).normalize()), this.trim);
      add(loft([sec(s * 0.05, 0.27, 4.2, 0.95, 0.09), sec(s * 1.72, 0.3, 4.45, 0.55, 0.05)], UP, v => [Math.abs(v.x) / 3, (v.z - 4.2)]), this.body); const e = panel(V3(s * 0.1, 0.27, 5.08), V3(s * 1.68, 0.3, 4.96), 0.38, 0.055, this.trim); R.add(e.pivot); this.elev.push(e.h);
    }
    const fin = add(loft([sec(0, 0.3, 3.2, 1.75, 0.1), sec(0, 0.55, 3.95, 1.1, 0.11), sec(0, 1.62, 4.62, 0.62, 0.07), sec(0, 1.7, 4.75, 0.45, 0.03)], V3(1, 0, 0)), this.trim); this.nonWing.push(fin);
    this.rud.position.set(0, 0.36, 5.03); add(loft([sec(0, 0, 0, 0.52, 0.08), sec(0, 1.28, 0.2, 0.34, 0.05)], V3(1, 0, 0)), this.plain, this.rud); R.add(this.rud);
    // propeller, spinner, air intakes, exhaust
    this.fan.position.set(0, -0.09, -2.78); { const sp = add(new THREE.LatheGeometry([[0, 0.3], [0.05, 0.27], [0.11, 0.19], [0.15, 0.08], [0.165, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 32), this.trim, this.fan); sp.rotation.x = -Math.PI / 2; const wood = mat({ color: '#2a2c30', roughness: 0.4 }), tip = mat({ color: '#f3c33a', roughness: 0.5 });
      for (const s of [0, Math.PI]) { const q = new THREE.Group(); q.rotation.z = s; q.position.z = -0.06; for (const [r0, r1, m] of [[0.08, 0.84, wood], [0.84, 0.94, tip]] as const) { const b = add(loft([r0, lerp(r0, r1, 0.5), r1].map(r => ({ p: V3(-0.05, r, 0), c: 0.075 + Math.sin(clamp(r / 0.94, 0, 1) * 2.6) * 0.06, t: 0.03 - r * 0.018 })), V3(1, 0, 0)), m, q); b.rotation.y = 0.95; } this.fan.add(q); } }
    { const [c, g] = cv(256, 256); g.translate(128, 128); const q = g.createRadialGradient(0, 0, 20, 0, 0, 128); q.addColorStop(0, 'rgba(30,32,38,.5)'); q.addColorStop(0.86, 'rgba(40,42,48,.34)'); q.addColorStop(0.9, 'rgba(243,195,58,.62)'); q.addColorStop(0.985, 'rgba(243,195,58,.5)'); q.addColorStop(1, 'rgba(243,195,58,0)'); g.fillStyle = q; for (let i = 0; i < 2; i++) { g.save(); g.rotate(i * Math.PI); g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 128, -0.95, 0.95); g.fill(); g.restore(); } g.globalAlpha = 0.45; g.beginPath(); g.arc(0, 0, 128, 0, 7); g.fill();
      this.disc = new THREE.MeshBasicMaterial({ map: canvasTex(c), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }); const d = new THREE.Mesh(new THREE.CircleGeometry(0.95, 48), this.disc); d.position.z = -0.07; d.renderOrder = 6; this.fan.add(d); } R.add(this.fan);
    for (const s of [-1, 1]) { const i = add(new THREE.CircleGeometry(0.1, 24), dark); i.scale.set(1.25, 0.9, 1); i.rotation.y = Math.PI; i.position.set(s * 0.22, -0.02, -2.728); } const lamp = add(new THREE.CircleGeometry(0.07, 20), mat({ color: '#dfe6ea', roughness: 0.1, metalness: 0.4 })); lamp.rotation.y = Math.PI; lamp.position.set(0, -0.31, -2.73); const ex = add(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 14), steel); ex.position.set(0.24, -0.68, -1.7); ex.rotation.x = 0.7;
    // wheels that never fold
    for (const [x, z] of [[0, -1.72], [-1.28, 0.42], [1.28, 0.42]]) {
      const g = new THREE.Group(), w = new THREE.Group(), r = 0.22; w.position.y = -1.03; const t = add(new THREE.TorusGeometry(r - 0.065, 0.068, 14, 32), dark, w); t.rotation.y = Math.PI / 2; const hb = add(new THREE.CylinderGeometry(0.1, 0.1, 0.09, 18), steel, w); hb.rotation.z = Math.PI / 2; for (let i = 0; i < 3; i++) { const b = add(new THREE.BoxGeometry(0.095, 0.03, 0.06), dark, w); b.position.set(0, Math.cos(i * 2.1) * 0.06, Math.sin(i * 2.1) * 0.06); }
      const pant = add(new THREE.SphereGeometry(1, 26, 16, 0, Math.PI * 2, 0, 1.75), this.trim, g); pant.scale.set(0.115, 0.23, 0.42); pant.position.set(0, -0.985, 0.06); g.add(w); g.position.set(x, 0, z);
      if (x) { const leg = add(loft([{ p: V3(-x + Math.sign(x) * 0.42, -0.56, -0.07), c: 0.2, t: 0.05 }, { p: V3(-Math.sign(x) * 0.08, -0.98, -0.05), c: 0.12, t: 0.035 }], V3(Math.sign(x) * 0.45, 0.9, 0).normalize()), this.body, g); void leg; } else { const o = add(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 14), steel, g); o.position.y = -0.66; for (const s of [-1, 1]) { const k = add(new THREE.BoxGeometry(0.02, 0.28, 0.06), steel, g); k.position.set(s * 0.09, -0.95, 0); } }
      R.add(g); this.legs.push({ g, w });
    }
    this.cabin(); R.add(this.inside);
    const [gc, gg] = cv(64, 64), gr = gg.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(0.2, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); gg.fillStyle = gr; gg.fillRect(0, 0, 64, 64); const glow = new THREE.CanvasTexture(gc);
    const sprite = (x: number, y: number, z: number, c: string, k: number, size: number, l: THREE.Sprite[]) => { const m = new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }); m.color.set(c).multiplyScalar(k); const s = new THREE.Sprite(m); s.position.set(x, y, z); s.scale.setScalar(size); s.onBeforeRender = (_r, _s, cam) => { const e = s.matrixWorld.elements, q = cam.matrixWorld.elements; m.opacity = this.lum * smooth(2, 14, Math.hypot(e[12] - q[12], e[13] - q[13], e[14] - q[14])); }; R.add(s); l.push(s); };
    sprite(-5.5, 1.1, 0.1, '#ff2a1c', 4, 0.36, this.nav); sprite(5.5, 1.1, 0.1, '#22ff66', 4, 0.36, this.nav); for (const s of [-1, 1]) sprite(s * 5.5, 1.1, 0.3, '#ffffff', 5, 0.7, this.strobe); sprite(0, 1.78, 4.95, '#ff3322', 6, 0.6, this.beacon); sprite(0, -0.31, -2.78, '#fff4d8', 6, 0.9, this.land);
    this.paint(0);
  }
  private lum = 0.2;
  paint(i: number) { if (i === this.kind) return; this.kind = i; skin(this.outer, i); this.tex.dispose(); this.tex.needsUpdate = true; for (const m of [this.body, this.plain]) m.color.set(PAINTS[i].body); this.trim.color.set(PAINTS[i].trim); }
  /** Who or what is in the back: nothing, parcels, or people. */
  load(kind: 'parcel' | 'tour' | 'drop' | null, seed = 0) { this.guests.forEach((g, i) => (g.visible = kind === 'tour' && (i === seed % 2 || seed % 3 > 0))); this.crate.visible = kind === 'parcel' || kind === 'drop'; }

  private cabin() {
    const G = this.inside, lining = canvasTex(skin(document.createElement('canvas'), 0, true)), wall = new THREE.Mesh(hull(0.028), mat({ map: lining, alphaTest: 0.5, side: THREE.BackSide, roughness: 0.85 })); wall.castShadow = false; wall.receiveShadow = true; wall.geometry = slice(wall.geometry, (_x, _y, z) => z > -1.42 && z < 2.6); G.add(wall);
    const parts: { g: THREE.BufferGeometry; c: string }[] = [], soft: typeof parts = [], add = (g: THREE.BufferGeometry, c: string, l = parts) => l.push({ g, c }), PZ = -0.98;
    add(rbox(0.86, 0.04, 2.1, 0, -0.5, 0.1), '#3a312b'); add(rbox(1.04, 0.84, 0.05, 0, -0.06, PZ - 0.09, 0, 0.03), '#2c2724'); add(rbox(1.0, 0.045, 0.2, 0, 0.4, PZ - 0.02, 0, 0.02), '#1e1b1a', soft); add(rbox(0.74, 0.04, 0.2, 0, 0.392, PZ - 0.15, 0, 0.02), '#1e1b1a', soft); add(rbox(1.0, 0.035, 0.04, 0, 0.392, PZ + 0.07, 0, 0.016), '#26221f', soft);
    add(rbox(0.16, 0.42, 0.3, 0, -0.32, PZ + 0.1, 0, 0.02), '#332d29'); for (const s of [-1, 1]) { const x = s * 0.27; add(rbox(0.47, 0.13, 0.48, x, -0.27, -0.1, 0, 0.05), '#6d4630', soft); add(rbox(0.45, 0.66, 0.12, x, 0.06, 0.17, 0.14, 0.05), '#6d4630', soft); add(rbox(0.26, 0.15, 0.09, x, 0.46, 0.235, 0.14, 0.035), '#7d5238', soft); add(rbox(0.42, 0.22, 0.4, x, -0.41, -0.1), '#2a2523'); }
    add(rbox(1.0, 0.13, 0.46, 0, -0.27, 0.86, 0, 0.05), '#6d4630', soft); add(rbox(1.0, 0.62, 0.12, 0, 0.05, 1.15, 0.16, 0.05), '#6d4630', soft); add(rbox(0.98, 0.22, 0.42, 0, -0.41, 0.86), '#2a2523');
    const put = (l: typeof parts, m: THREE.Material) => { const q = new THREE.Mesh(merge(l), m); q.castShadow = q.receiveShadow = true; G.add(q); return q; }, leather = mat({ vertexColors: true, map: rep(T.leather, 0.35), normalMap: rep(T.leatherN, 0.35), roughness: 0.6 }); leather.color.setScalar(2); put(parts, mat({ vertexColors: true, roughness: 0.8 })); put(soft, leather);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.382), this.board.mat); face.position.set(0, 0.17, PZ - 0.055); G.add(face);
    const lower = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.13), mat({ map: paint(1280, 160, g => { g.fillStyle = '#2b2622'; g.fillRect(0, 0, 1280, 160); g.textAlign = 'center'; g.textBaseline = 'middle'; ['MASTER', 'FUEL PUMP', 'BEACON', 'LANDING', 'STROBE'].forEach((t, i) => { const x = 400 + i * 92; g.fillStyle = '#0c0d0f'; g.fillRect(x - 24, 34, 48, 62); g.fillStyle = i ? '#e9e4d8' : '#d5402c'; g.fillRect(x - 18, 38, 36, 30); g.fillStyle = '#e9e4d8'; F(g, 17); g.fillText(t, x, 118); }); g.fillStyle = '#e9e4d8'; F(g, 20); g.fillText('THROTTLE', 905, 24); g.fillText('MIXTURE', 1010, 24); g.fillText('FLAPS', 1130, 24); }) })); lower.position.set(0, -0.09, PZ - 0.056); G.add(lower);
    const dark = mat({ color: '#1d1d20', roughness: 0.5 }), brass = mat({ color: '#b8bcc0', roughness: 0.3, metalness: 0.8 }), m = (g: THREE.BufferGeometry, k: THREE.Material, p: THREE.Object3D, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(g, k); q.position.set(x, y, z); q.castShadow = true; p.add(q); return q; };
    for (const s of [-1, 1]) { const y = new THREE.Group(); y.position.set(s * 0.27, -0.03, PZ - 0.04); m(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 12), brass, y, 0, 0, 0.13).rotation.x = Math.PI / 2; const w = new THREE.Group(); w.position.z = 0.3; y.add(w); const c = new THREE.CatmullRomCurve3([V3(-0.135, 0.085, 0), V3(-0.15, 0.02, 0.012), V3(-0.11, -0.045, 0), V3(0, -0.02, 0), V3(0.11, -0.045, 0), V3(0.15, 0.02, 0.012), V3(0.135, 0.085, 0)]); m(new THREE.TubeGeometry(c, 40, 0.0145, 10), dark, w); m(rbox(0.07, 0.05, 0.03, 0, -0.018, 0, 0, 0.012), dark, w); m(new THREE.CircleGeometry(0.013, 18), new THREE.MeshBasicMaterial({ color: '#ffab1f' }), w, 0, -0.018, 0.016); (y as any).wheel = w; G.add(y); this.yokes.push(y); }
    this.knob.position.set(0.215, -0.09, PZ - 0.05); m(new THREE.CylinderGeometry(0.007, 0.007, 0.2, 8), brass, this.knob, 0, 0, 0).rotation.x = Math.PI / 2; m(new THREE.CylinderGeometry(0.024, 0.02, 0.03, 20), dark, this.knob, 0, 0, 0.11).rotation.x = Math.PI / 2; G.add(this.knob); const mx = m(new THREE.CylinderGeometry(0.017, 0.015, 0.03, 16), mat({ color: '#c2301f', roughness: 0.4 }), G, 0.3, -0.09, PZ - 0.02); mx.rotation.x = Math.PI / 2;
    // a compass on the windscreen, a photo, and the crew
    m(rbox(0.075, 0.06, 0.05, 0, 0.45, PZ - 0.02, 0, 0.014), dark, G); m(new THREE.PlaneGeometry(0.055, 0.022), mat({ color: '#efe9d8' }), G, 0, 0.452, PZ + 0.0065);
    const sit = (k: number, x: number, z: number, y = -0.235, s = 0.93) => { const q = crowd(k, [new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion(), V3(s, s, s))]); q.castShadow = true; G.add(q); return q; };
    sit(7, 0.27, -0.06); this.pilot = sit(5, -0.27, -0.06); this.guests = [sit(2, -0.26, 0.9), sit(0, 0.26, 0.9)];
    this.crate = new THREE.Group(); const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: string) => m(rbox(w, h, l, 0, 0, 0, 0, 0.012), mat({ color: c, roughness: 0.9 }), this.crate, x, y, z); box(0.42, 0.34, 0.36, -0.24, -0.03, 0.84, '#b98b57'); box(0.36, 0.26, 0.34, 0.22, -0.07, 0.84, '#a67a48'); box(0.3, 0.2, 0.28, 0.2, 0.16, 0.86, '#c79c68'); for (const [x, y] of [[-0.24, 0.142], [0.22, 0.0605]]) box(0.06, 0.004, 0.36, x, y, 0.84, '#d5402c'); G.add(this.crate);
    this.lamp.position.set(0, 0.8, -0.2); G.add(this.lamp); this.load(null);
  }
  set rain(k: number) { this.wet.uniforms.uRain.value = Math.min(1, k); }
  update(a: Aircraft, ap: Autopilot, t: number, dt: number, seat: boolean, inside: boolean) {
    const roll = a.ap ? clamp((a.phiHold - a.phi) * 4, -1, 1) : a.rollIn, pit = a.ap ? clamp((a.gammaHold - a.gamma) * 5, -1, 1) : a.pitchIn, k = Math.min(1, dt * 9);
    this.flaps.forEach(f => { const d = a.flapPos / 3; f.rotation.x = d * 35 * DEG; f.position.set(0, -0.03 * d, 0.08 * d); }); this.ail[0].rotation.x = lerp(this.ail[0].rotation.x, roll * 0.36, k); this.ail[1].rotation.x = lerp(this.ail[1].rotation.x, -roll * 0.36, k); this.elev.forEach(e => (e.rotation.x = lerp(e.rotation.x, -pit * 0.4, k))); this.rud.rotation.y = lerp(this.rud.rotation.y, a.yawIn * 0.38, k);
    const n = a.n1[0], spin = smooth(0.05, 0.28, n); this.fan.rotation.z -= Math.min(6 + n * 60, 22) * dt * (n > 0.015 ? 1 : 0); this.fan.children.forEach((c, i) => { if (i === 1 || i === 2) c.visible = spin < 0.75; }); this.disc.opacity = spin * (seat ? 0.17 : 0.62);
    this.legs.forEach((l, i) => { l.g.position.y = Math.min(0.16, a.legs[i]?.comp ?? 0) * 0.9; l.w.rotation.x = -(a.legs[i]?.wheel ?? 0); if (!i) l.g.rotation.y = -a.steer; });
    const night = GL.uNight.value, on = a.lights, st = t % 1.3; this.lum = lerp(0.1, 1, Math.max(night, GL.uOv.value * 0.3)); this.nav.forEach(s => (s.visible = on)); this.strobe.forEach(s => (s.visible = on && (st < 0.05 || (st > 0.14 && st < 0.19)))); this.beacon.forEach(s => (s.visible = (n > 0.02 || on) && t % 1.1 < 0.13)); this.land.forEach(s => (s.visible = on));
    this.pilot.visible = !seat; this.lamp.intensity = night * 0.35; this.wet.uniforms.uSpd.value = clamp(a.ias / 40, 0.25, 1.3); this.wet.visible = inside || this.wet.uniforms.uRain.value > 0.01;
    if (inside) sway.value.set(clamp(a.phi * 0.12, -0.1, 0.1), clamp((a.nz - 1) * 0.2, -0.1, 0.12)); this.yokes.forEach(y => { y.position.z = lerp(y.position.z, -1.02 + pit * 0.07, k); const w = (y as any).wheel as THREE.Group; w.rotation.z = lerp(w.rotation.z, -roll * 0.9, k); }); this.knob.position.z = lerp(this.knob.position.z, -1.03 + (1 - a.throttle) * 0.075, k);
    this.board.mat.color.setScalar(1.05 - night * 0.45); if (inside && this.tick++ % 3 === 0) dials(this.board, a, ap, night);
  }
}
