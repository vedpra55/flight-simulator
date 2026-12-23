import { FT, GOA, HILL, MUMBAI, PALM, RUNWAYS, Runway, toRunway } from './layout';

// ---------- noise ----------
function hash(ix: number, iz: number) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export const rand2 = hash;
export function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x: number, z: number, oct = 4) {
  let a = 0.5, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x, z); n += a; a *= 0.5; const t = x * 1.6 - z * 1.2; z = x * 1.2 + z * 1.6 + 17.3; x = t; }
  return s / n;
}
export function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------- coast ----------
const bump = (z: number, c: number, w: number) => Math.exp(-(((z - c) / w) ** 2));

export function coastX(z: number) {
  const calm = 1 - 0.85 * bump(z, 0, 2600) - 0.85 * bump(z, GOA.cz + 300, 2200);
  let x = -3700 + (z / 58000) * 11500;
  x += (1100 * noise(z / 6500, 3.7) + 380 * noise(z / 1900, 9.1)) * calm;
  x += 2300 * bump(z, 5700, 1500);    // Mahim bay
  x += 9500 * bump(z, 20500, 2900);   // mouth of Mumbai harbour
  return x;
}

/** Roughly signed distance to the shoreline: positive on land. */
export function landDist(x: number, z: number) {
  let d = (x - coastX(z)) * 0.92;
  // Mumbai harbour
  if (z > 2000 && z < 30000) {
    const wob = 700 * noise(x / 2600, z / 2600);
    const h = (Math.hypot((x - 9800) / 5200, (z - 15800) / 9800) - 1) * 5200 + wob;
    d = Math.min(d, h);
  }
  // Goa rivers: Mandovi and Zuari
  for (const [rz, w] of [[GOA.cz - 7200, 620], [GOA.cz + 5600, 900], [36500, 260], [47500, 300]] as const) {
    const inland = Math.max(0, x - coastX(rz));
    if (inland > 26000) continue;
    const c = rz + 1500 * noise(x / 5200, rz) * smooth(500, 5000, inland);
    d = Math.min(d, (Math.abs(z - c) - w * (1 - inland / 26000) - 60) * 0.95);
  }
  return d;
}

function pad(r: Runway, x: number, z: number) {
  const p = toRunway(r, x, z);
  const dx = Math.max(0, Math.abs(p.along) - r.length / 2 - 330);
  const dz = Math.max(0, p.across > 0 ? p.across - 260 : -p.across - 760);
  return 1 - smooth(0, 560, Math.hypot(dx, dz));
}
/** The same for a village strip. `soft` is how far the ground takes to go back to its own shape. */
function strip(r: Runway, x: number, z: number, soft = 130) {
  if (Math.abs(x - r.cx) + Math.abs(z - r.cz) > 3200) return 0; const p = toRunway(r, x, z);
  return 1 - smooth(0, soft, Math.hypot(Math.max(0, Math.abs(p.along) - r.length / 2 - 70), Math.max(0, p.across > 0 ? p.across - 40 : -p.across - 75)));
}
export const airportPad = (x: number, z: number) => Math.max(pad(MUMBAI, x, z), pad(GOA, x, z), strip(PALM, x, z), strip(HILL, x, z));
/** Trees and houses keep out: the strip itself and the way in over each end. */
export const stripClear = (x: number, z: number) => [PALM, HILL].every(r => { const p = toRunway(r, x, z), o = Math.max(0, Math.abs(p.along) - r.length / 2); return o > 420 || Math.abs(p.across) > 36 + o * 0.05 && !(o < 20 && p.across < 0 && p.across > -82 && Math.abs(p.along) < 150); });

/** 1 in greater Mumbai, 0 elsewhere. */
export const cityMask = (x: number, z: number) =>
  smooth(-13500, -9000, z) * (1 - smooth(18500, 21000, z)) * (1 - smooth(5200, 8200, x + 900 * noise(z / 3000, 1.2)));

export function terrain(x: number, z: number) {
  const d = landDist(x, z);
  let h: number;
  if (d < 0) h = Math.max(-70, d * 0.035 - 0.4);
  else {
    h = Math.min(d * 0.028, 4) + smooth(100, 700, d) * 4;
    const inland = x - coastX(z);
    const city = cityMask(x, z);
    const n = fbm(x / 3800, z / 3800, 4) * 0.5 + 0.5;
    const rough = lerp(12, 95, smooth(300, 5000, d)) * (1 - 0.9 * city);
    h += Math.pow(n, 1.5) * rough * smooth(150, 1100, d);
    // Western Ghats
    const g = smooth(15000, 29000, inland);
    if (g > 0) {
      const ridge = 1 - Math.abs(fbm(x / 6200 + 4, z / 6200, 5)) * 1.7;
      h += g * (180 + 900 * Math.max(0, ridge) ** 1.6) * smooth(0, 2600, d);
    }
    // Sanjay Gandhi park hills, north of Mumbai
    const sg = Math.exp(-(((x - 6200) / 2600) ** 2 + ((z + 9800) / 3600) ** 2));
    h += sg * 330 * (0.65 + 0.5 * fbm(x / 1100, z / 1100, 4));
  }
  // flat ground for the airports, half a metre below the pavement
  const pm = pad(MUMBAI, x, z); if (pm > 0) h = lerp(h, MUMBAI.elev - 0.5, pm);
  const pg = pad(GOA, x, z); if (pg > 0) h = lerp(h, GOA.elev - 0.5, pg);
  const pb = strip(PALM, x, z, 110); if (pb > 0) h = lerp(h, PALM.elev - 0.4, pb * smooth(20, 70, d));
  const ph = strip(HILL, x, z, 900 + 330 * noise(x / 420, z / 420)); if (ph > 0) h = lerp(h, HILL.elev - 0.4, ph);
  return h;
}

export function onRunway(x: number, z: number): Runway | null {
  for (const r of RUNWAYS) {
    const p = toRunway(r, x, z);
    if (Math.abs(p.along) < r.length / 2 + (r.small ? 10 : 60) && Math.abs(p.across) < r.width / 2 + 4) return r;
  }
  return null;
}
/** Height of whatever the wheels would touch. */
export function ground(x: number, z: number) {
  const r = onRunway(x, z);
  if (r) return r.elev;
  let h = Math.max(0, terrain(x, z));
  // grass shoulder: ramp down from the tarmac instead of a kerb
  for (const q of RUNWAYS) if (Math.abs(x - q.cx) < 4000 && Math.abs(z - q.cz) < 4000) { const e = offEdge(q, x, z); if (e < 25) h = lerp(q.elev, h, e / 25); }
  return h;
}
/** Metres outside the paved edge of the nearest runway (0 on it). */
function offEdge(r: Runway, x: number, z: number) {
  const p = toRunway(r, x, z);
  return Math.hypot(Math.max(0, Math.abs(p.along) - r.length / 2 - (r.small ? 10 : 60)), Math.max(0, Math.abs(p.across) - r.width / 2 - 4));
}
export const isWater = (x: number, z: number) => !onRunway(x, z) && terrain(x, z) <= 0;
export { FT };
