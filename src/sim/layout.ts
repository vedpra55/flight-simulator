// World layout. 1 unit = 1 metre. +x east, +z south, +y up.
// The Mumbai–Goa distance is compressed (~75 km of flying instead of ~430) so a flight lasts about ten minutes.

export const FT = 0.3048;
export const KT = 0.514444;
export const DEG = Math.PI / 180;

export interface Runway {
  name: string;
  city: string;
  ident: string;     // runway used in the game
  otherEnd: string;
  cx: number; cz: number;
  elev: number;
  heading: number;   // degrees true, direction of use
  length: number;
  width: number;
}

export const MUMBAI: Runway = {
  name: 'VABB', city: 'MUMBAI', ident: '27', otherEnd: '09',
  cx: 0, cz: 0, elev: 12, heading: 270, length: 3448, width: 56,
};
export const GOA: Runway = {
  name: 'VOGO', city: 'GOA', ident: '08', otherEnd: '26',
  cx: 10900, cz: 58000, elev: 56, heading: 80, length: 3458, width: 56,
};

export const fwd = (hdg: number) => ({ x: Math.sin(hdg * DEG), z: -Math.cos(hdg * DEG) });

/** Position in runway axes: `along` from centre in the landing direction, `across` positive to the right. */
export function toRunway(r: Runway, x: number, z: number) {
  const f = fwd(r.heading);
  const dx = x - r.cx, dz = z - r.cz;
  return { along: dx * f.x + dz * f.z, across: -dx * f.z + dz * f.x };
}
export function fromRunway(r: Runway, along: number, across: number) {
  const f = fwd(r.heading);
  return { x: r.cx + f.x * along - f.z * across, z: r.cz + f.z * along + f.x * across };
}

// ---------- Route ----------
export interface PathPoint { x: number; z: number; s: number; tx: number; tz: number; alt: number; spd: number }
export interface Fix { name: string; x: number; z: number; s: number }

export const GLIDE = 3 * DEG;
export const TDZ = 330; // aim point beyond the threshold, m

const goaThr = -GOA.length / 2;
const aim = goaThr + TDZ;
const onFinal = (d: number) => fromRunway(GOA, aim - d, 0); // d metres before the aim point

const raw: { name: string; x: number; z: number; r: number }[] = [
  { name: 'VABB', ...fromRunway(MUMBAI, -MUMBAI.length / 2 + 60, 0), r: 0 },
  { name: 'JUHU', x: -8600, z: 0, r: 4200 },
  { name: 'ALIBG', x: -13200, z: 12500, r: 5200 },
  { name: 'RATNA', x: -12400, z: 27000, r: 9000 },
  { name: 'MALVN', x: -10400, z: 42000, r: 9000 },
  { name: 'GOIF', ...onFinal(17500), r: 3800 },
  { name: 'VOGO', ...onFinal(0), r: 0 },
];

export const FIXES: Fix[] = [];
export const PATH: PathPoint[] = [];

/** Fillet every corner so the line is something a jet can actually fly. */
function buildPath() {
  const pts: { x: number; z: number }[] = [];
  const STEP = 100;
  const line = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / STEP));
    for (let i = 0; i < n; i++) pts.push({ x: ax + ((bx - ax) * i) / n, z: az + ((bz - az) * i) / n });
  };
  let cx = raw[0].x, cz = raw[0].z;
  const fixAt: number[] = [0];
  for (let i = 1; i < raw.length - 1; i++) {
    const p = raw[i], a = raw[i - 1], b = raw[i + 1];
    let ux = p.x - a.x, uz = p.z - a.z, vx = b.x - p.x, vz = b.z - p.z;
    const ul = Math.hypot(ux, uz), vl = Math.hypot(vx, vz);
    ux /= ul; uz /= ul; vx /= vl; vz /= vl;
    const turn = Math.acos(Math.min(1, Math.max(-1, ux * vx + uz * vz)));
    const t = p.r * Math.tan(turn / 2);
    const sx = p.x - ux * t, sz = p.z - uz * t;
    line(cx, cz, sx, sz);
    const side = Math.sign(ux * vz - uz * vx); // +1 = right turn
    const ox = sx - uz * p.r * side, oz = sz + ux * p.r * side;
    const a0 = Math.atan2(sz - oz, sx - ox);
    const n = Math.max(2, Math.round((p.r * turn) / STEP));
    for (let k = 0; k < n; k++) {
      const an = a0 + side * turn * (k / n);
      pts.push({ x: ox + Math.cos(an) * p.r, z: oz + Math.sin(an) * p.r });
      if (k === n >> 1) fixAt.push(pts.length - 1);
    }
    cx = p.x + vx * t; cz = p.z + vz * t;
  }
  const last = raw[raw.length - 1];
  line(cx, cz, last.x, last.z);
  pts.push({ x: last.x, z: last.z });
  fixAt.push(pts.length - 1);
  let s = 0;
  pts.forEach((p, i) => {
    if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    PATH.push({ x: p.x, z: p.z, s, tx: 0, tz: 0, alt: 0, spd: 0 });
  });
  PATH.forEach((p, i) => {
    const a = PATH[Math.max(0, i - 1)], b = PATH[Math.min(PATH.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    p.tx = (b.x - a.x) / l; p.tz = (b.z - a.z) / l;
  });
  raw.forEach((r, i) => FIXES.push({ name: r.name, x: r.x, z: r.z, s: PATH[fixAt[i]].s }));
}
buildPath();

export const S_END = PATH[PATH.length - 1].s;           // aim point at Goa
export const CRUISE_FT = 6000;
export const PLATFORM_FT = 2600;                        // altitude to be level at before the glideslope
export const S_TOD = S_END - 47000;                     // top of descent
export const S_GS = S_END - (PLATFORM_FT * FT - GOA.elev) / Math.tan(GLIDE); // glideslope intercept

const lerpTable = (t: [number, number][], s: number) => {
  if (s <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (s < t[i][0]) {
    const [a, va] = t[i - 1], [b, vb] = t[i];
    return va + ((vb - va) * (s - a)) / (b - a);
  }
  return t[t.length - 1][1];
};
/** Target altitude (feet) at distance s along the route. */
export function altAt(s: number) {
  if (s > S_GS) return (GOA.elev + Math.max(0, S_END - s) * Math.tan(GLIDE)) / FT;
  return lerpTable([[0, 40], [2100, 40], [10500, 3000], [22000, CRUISE_FT], [S_TOD, CRUISE_FT], [S_END - 22000, PLATFORM_FT]], s);
}
/** Target speed (knots IAS) at distance s along the route. */
export function spdAt(s: number) {
  return lerpTable([[0, 160], [6500, 165], [11500, 250], [S_TOD, 250], [S_TOD + 9000, 230], [S_END - 21000, 220], [S_END - 15500, 180], [S_END - 12500, 172], [S_END - 7500, VAPP]], s);
}
export const V1 = 128, VR = 134, V2 = 140, VAPP = 135, VREF = 130;
PATH.forEach(p => { p.alt = altAt(p.s) * FT; p.spd = spdAt(p.s); });

/** Closest point on the route, searching around a hint index. */
export function project(x: number, z: number, hint: number, wide = false) {
  const lo = wide ? 0 : Math.max(0, hint - 25), hi = wide ? PATH.length - 1 : Math.min(PATH.length - 1, hint + 60);
  let bi = hint, bd = Infinity;
  for (let i = lo; i <= hi; i++) {
    const d = (PATH[i].x - x) ** 2 + (PATH[i].z - z) ** 2;
    if (d < bd) { bd = d; bi = i; }
  }
  const p = PATH[bi];
  const dx = x - p.x, dz = z - p.z;
  const ds = dx * p.tx + dz * p.tz;
  return { i: bi, s: p.s + ds, xte: -dx * p.tz + dz * p.tx, tx: p.tx, tz: p.tz }; // xte > 0: right of track
}
