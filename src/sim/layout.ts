// World layout. 1 unit = 1 metre. +x east, +z south, +y up.
// Mumbai and Goa are 60 km apart here. Levels fly short routes around either airport; `setRoute` swaps the active one.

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

/** The same strip of tarmac used from the other side. */
export const MUMBAI_09: Runway = { ...MUMBAI, ident: '09', otherEnd: '27', heading: 90 };
const onFinal = (r: Runway, d: number, off = 0) => { const p = fromRunway(r, -r.length / 2 + TDZ - d, off); return p; }; // d metres before the aim point

type Pt = { name: string; x: number; z: number; r: number };
type Tab = [number, number][];
/** Tables are [distance, value]; a negative distance is measured back from the end of the route. */
interface RouteDef { dest: Runway; pts: Pt[]; alt: Tab; spd: Tab; gs: boolean }
const take = { name: 'VABB', ...fromRunway(MUMBAI, -MUMBAI.length / 2 + 60, 0), r: 0 };
/** Dog-leg on to final: `lead` metres flown at an angle before joining `join` metres out. */
const arrival = (r: Runway, join: number, lead: number, ang: number): Pt[] => {
  const j = onFinal(r, join), f = fwd(r.heading + ang);
  return [{ name: 'START', x: j.x - f.x * lead, z: j.z - f.z * lead, r: 0 }, { name: 'FINAL', ...j, r: 3200 }, { name: r.name, ...onFinal(r, 0), r: 0 }];
};
export type RouteId = 'world' | 'dep' | 'goa' | 'goaShort' | 'bom' | 'ret' | 'glide';
export const ROUTES: Record<RouteId, RouteDef> = {
  // the whole coast: only used to decide where scenery needs detail
  world: { dest: GOA, gs: true, alt: [[0, 40], [2100, 40], [22000, 6000], [-22000, 2600]], spd: [[0, 160]], pts: [take, { name: 'JUHU', x: -8600, z: 0, r: 4200 }, { name: 'ALIBG', x: -13200, z: 12500, r: 5200 }, { name: 'RATNA', x: -12400, z: 27000, r: 9000 }, { name: 'MALVN', x: -10400, z: 42000, r: 9000 }, { name: 'GOIF', ...onFinal(GOA, 17500), r: 3800 }, { name: 'VOGO', ...onFinal(GOA, 0), r: 0 }] },
  dep: { dest: GOA, gs: false, alt: [[0, 40], [2100, 40], [8500, 2600], [16000, 3600]], spd: [[0, 160], [5000, 165], [8500, 215], [12000, 235]], pts: [take, { name: 'JUHU', x: -7400, z: 0, r: 3800 }, { name: 'GOA', x: -13200, z: 12500, r: 0 }] },
  goa: { dest: GOA, gs: true, alt: [[0, 1700]], spd: [[0, 185], [-10800, 180], [-8200, 160], [-5600, 135]], pts: arrival(GOA, 9400, 4200, 28) },
  goaShort: { dest: GOA, gs: true, alt: [[0, 1700]], spd: [[0, 165], [-8000, 160], [-5400, 135]], pts: arrival(GOA, 7600, 1900, 9) },
  bom: { dest: MUMBAI, gs: true, alt: [[0, 1500]], spd: [[0, 175], [-9000, 165], [-5600, 137]], pts: arrival(MUMBAI, 8200, 2600, -20) },
  ret: { dest: MUMBAI_09, gs: true, alt: [[0, 40], [2000, 40], [6500, 750], [11000, 1200]], spd: [[0, 158], [-7000, 156], [-4000, 138]], pts: [take, { name: 'TURN', x: -3000, z: 0, r: 1700 }, { name: 'SEA', x: -6300, z: 3300, r: 1500 }, { name: 'BACK', x: -8500, z: 3300, r: 1550 }, { name: 'FINAL', x: -8500, z: 0, r: 1550 }, { name: 'VABB', ...onFinal(MUMBAI_09, 0), r: 0 }] },
  glide: { dest: GOA, gs: false, alt: [[0, 5000], [2600, 4850], [-6000, 1500], [-3000, 880], [-1000, 400], [0, 184]], spd: [[0, 215], [-7000, 200], [-5000, 178], [-3000, 158], [-1200, 146], [0, 140]], pts: arrival(GOA, 9000, 8000, 34) },
};
export let ROUTE: RouteDef = ROUTES.world;
export let DEST: Runway = GOA;

export const FIXES: Fix[] = [];
export const PATH: PathPoint[] = [];

/** Fillet every corner so the line is something a jet can actually fly. */
function buildPath() {
  const raw = ROUTE.pts; PATH.length = 0; FIXES.length = 0;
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
export let S_END = 0;                                   // aim point on the destination runway
/** Make a route the active one. PATH and FIXES are rewritten in place. */
export function setRoute(id: RouteId) {
  ROUTE = ROUTES[id]; DEST = ROUTE.dest; buildPath(); S_END = PATH[PATH.length - 1].s;
  altT = ROUTE.alt.map(([d, v]) => [d < 0 ? S_END + d : d, v]); spdT = ROUTE.spd.map(([d, v]) => [d < 0 ? S_END + d : d, v]);
  if (id === 'glide') altT[altT.length - 1][0] = S_END;
  PATH.forEach(p => { p.alt = altAt(p.s) * FT; p.spd = spdAt(p.s); });
}
let altT: Tab = [[0, 0]], spdT: Tab = [[0, 0]];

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
  const t = lerpTable(altT, s);
  return ROUTE.gs && s > S_END - 13000 ? Math.min(t, (DEST.elev + Math.max(0, S_END - s) * Math.tan(GLIDE)) / FT) : t;
}
/** Target speed (knots IAS) at distance s along the route. */
export const spdAt = (s: number) => lerpTable(spdT, s);
export const V1 = 128, VR = 134, V2 = 140, VAPP = 135, VREF = 130;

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

setRoute('world');
/** Snapshot of the coast-long line, for scenery that is placed once. */
export const WORLD_PATH: readonly PathPoint[] = PATH.map(p => ({ ...p }));
