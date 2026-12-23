import type { Aircraft } from './sim/aircraft';
import type { Autopilot } from './sim/autopilot';
import { DEG, FROM, FT, KT, PATH, ROUTE, RouteId, S_END, altAt, setRoute, spdAt } from './sim/layout';
import { PLANES } from './sim/planes';
import { ground, smooth } from './sim/terrain';
import type { Job } from './career';

/** What the sky is doing. The renderer, the sound and the flight model all read the same numbers. */
export interface Weather {
  /** 0 bright afternoon, 1 golden hour */ time: number;
  /** 0 day, 1 deep night */ night: number;
  /** cloud cover 0..1 */ cover: number;
  /** cloud base in feet when overcast */ base: number;
  /** how far you can see, metres */ vis: number;
  rain: number; storm: boolean; wet: number;
  /** direction the wind blows from, steady knots, extra knots in gusts */ from: number; kt: number; gust: number;
  turb: number; grip: number;
}
export type Fail = 'right' | 'both' | null;
interface Leg { route: RouteId; /** where along the way to fly low for a drop, 0 to 1 */ low?: number; at: 'gate' | 'lined' | 'air'; flap?: number; kt?: number; time?: number; steps: string[] }
export interface Level {
  n: number; id: string; name: string; from: string; to: string; line: string; brief: string; tips: string[]; icon: 'sun' | 'rain' | 'wind' | 'engine' | 'storm' | 'glide';
  wx: Weather; legs: Leg[]; fail: Fail; shear?: boolean;
  plane?: 'jet' | 'prop'; job?: Job;
  /** 3 shows everything, 0 leaves it to you */ help: number; minutes: string;
}
export const wx = (o: Partial<Weather>): Weather => ({ time: 0.1, night: 0, cover: 0.25, base: 4000, vis: 38000, rain: 0, storm: false, wet: 0, from: 270, kt: 4, gust: 1, turb: 0.05, grip: 1, ...o });
const LAND = ['gear', 'flap5', 'full', 'arm', 'final', 'flare', 'stop'];

/** Landings you may attempt before the flight is over. */
export const TRIES = 3;
export const LEVELS: Level[] = [
  {
    n: 1, id: 'first', name: 'First flight', from: 'Mumbai', to: 'Goa', icon: 'sun', help: 3, minutes: '5 min', fail: null,
    line: 'Clear sky. Learn to take off and land.', brief: 'A sunny afternoon and 96 people going on holiday. Maya, your first officer, talks you through every step.',
    tips: ['Raise the nose with S at 134 knots', 'Put the white marker inside the amber ring', 'Close the thrust just before the wheels touch'],
    wx: wx({ time: 0.12 }), legs: [{ route: 'dep', at: 'gate', steps: ['start', 'flaps', 'park', 'power', 'roll', 'rotate', 'gearup', 'climb'] }, { route: 'goa', at: 'air', flap: 2, kt: 185, time: 0.62, steps: ['line', ...LAND] }],
  },
  {
    n: 2, id: 'monsoon', name: 'Monsoon', from: 'Offshore', to: 'Goa', icon: 'rain', help: 3, minutes: '4 min', fail: null,
    line: 'Heavy rain. The runway shows up late.', brief: 'Cloud sits 600 feet above Goa and the runway is soaked. You will fly the approach on the ring alone until the lights come through.',
    tips: ['Trust the ring inside the cloud', 'Land firmly, early, and on the centreline', 'Brakes are weak on water: hold reverse as well'],
    wx: wx({ time: 0.35, cover: 1, base: 650, vis: 3600, rain: 0.85, wet: 1, from: 60, kt: 12, gust: 5, turb: 0.28, grip: 0.42 }), legs: [{ route: 'goa', at: 'air', flap: 2, kt: 185, steps: ['line', ...LAND] }],
  },
  {
    n: 3, id: 'crosswind', name: 'Crosswind', from: 'Offshore', to: 'Mumbai', icon: 'wind', help: 2, minutes: '4 min', fail: null,
    line: 'A gusty evening. The wind pushes you sideways.', brief: 'Twenty-four knots straight across Mumbai runway 27, gusting to thirty-two. The jet will point one way and travel another.',
    tips: ['Keep the marker on the runway, not the nose', 'Tap A or D early, never late', 'Kick the nose straight with Q or E just before touchdown'],
    wx: wx({ time: 0.95, cover: 0.55, base: 3200, vis: 26000, from: 350, kt: 24, gust: 8, turb: 0.5 }), legs: [{ route: 'bom', at: 'air', flap: 2, kt: 175, steps: ['line', ...LAND] }],
  },
  {
    n: 4, id: 'engine', name: 'Engine failure', from: 'Mumbai', to: 'Mumbai', icon: 'engine', help: 2, minutes: '5 min', fail: 'right',
    line: 'One engine quits on take-off. Bring her back.', brief: 'Full load, hot afternoon, and the right engine is about to let go. You cannot stop. Hold her straight, turn back over the sea and land on one.',
    tips: ['The nose swings right: hold Q and lean left', 'Full thrust on the good engine', 'Climb slowly, turn gently, land once'],
    wx: wx({ time: 0.5, cover: 0.45, base: 3800, vis: 24000, from: 280, kt: 6, gust: 3, turb: 0.15 }), legs: [{ route: 'ret', at: 'lined', steps: ['power', 'roll', 'rotate', 'swing', 'gearup', 'circuit', 'gear', 'flap3', 'arm', 'final', 'flare', 'stop'] }],
  },
  {
    n: 5, id: 'storm', name: 'Night storm', from: 'Offshore', to: 'Goa', icon: 'storm', help: 1, minutes: '4 min', fail: null, shear: true,
    line: 'Lightning, black sky, and the wind can vanish.', brief: 'A thunderstorm is sitting beside the approach. Somewhere on the way down the wind will drop out from under you. Land, or climb away and try again.',
    tips: ['Wind shear: full power and nose up at once', 'Going around costs nothing', 'Watch your speed, not the lightning'],
    wx: wx({ time: 0.9, night: 1, cover: 0.95, base: 1500, vis: 9000, rain: 0.6, storm: true, wet: 1, from: 100, kt: 18, gust: 9, turb: 0.62, grip: 0.55 }), legs: [{ route: 'goa', at: 'air', flap: 2, kt: 185, steps: ['line', ...LAND] }],
  },
  {
    n: 6, id: 'glide', name: 'No engines', from: 'Over the sea', to: 'Goa', icon: 'glide', help: 1, minutes: '4 min', fail: 'both',
    line: 'Both engines stop. One runway, one chance.', brief: 'Five thousand feet over the Arabian Sea and both engines go quiet. Seventeen kilometres to Goa. You are a glider now.',
    tips: ['Nose down keeps you flying, nose up does not', 'Too high? Air brakes with B', 'Gear and flaps late: they cost height'],
    wx: wx({ time: 0.8, cover: 0.4, base: 5200, vis: 32000, from: 80, kt: 6, gust: 2, turb: 0.12 }), legs: [{ route: 'glide', at: 'air', flap: 0, kt: 215, steps: ['relight', 'glide', 'gear6', 'flap6', 'final6', 'flare6', 'stop'] }],
  },
];

/** Where the box should land, for a drop job. */
export const TARGET = { x: 0, y: 0, z: 0, s: 0, on: false };
/** Lay out the route, with a low pass over the drop if there is one. */
function plot(g: Leg) {
  TARGET.on = g.low !== undefined; if (!TARGET.on) return setRoute(g.route); setRoute(g.route); const s = g.low! * S_END, p = PATH.reduce((b, q) => (Math.abs(q.s - s) < Math.abs(b.s - s) ? q : b)); Object.assign(TARGET, { x: p.x, z: p.z, s: p.s, y: ground(p.x, p.z) });
  const low = TARGET.y / FT + 420; setRoute(g.route, t => { const at = (d: number) => { let i = 1; while (i < t.length - 1 && t[i][0] < d) i++; const [a, u] = t[i - 1], [b, v] = t[i]; return u + (v - u) * Math.max(0, Math.min(1, (d - a) / (b - a))); }, k = (d: number) => smooth(450, 2300, Math.abs(d - s)), out = t.map(q => [...q] as [number, number]); for (let d = s - 2400; d <= s + 2400; d += 200) out.push([d, low + (at(d) - low) * k(d)]); return out.filter(q => q[0] <= s - 2400 || q[0] >= s + 2400 || Math.abs(((q[0] - s) / 200) % 1) < 1e-6).sort((a, b) => a[0] - b[0]); });
}
/** Put the plane at the start of a leg, with the level's weather acting on it. */
export function startLeg(L: Level, k: number, a: Aircraft, ap: Autopilot) {
  const g = L.legs[k], P = PLANES[L.plane ?? 'jet']; if (a.p !== P) a.become(P); plot(g); ap.on = ap.athr = false; a.ap = null; ap.idx = 0;
  if (g.at === 'air') {
    const p = PATH[2]; a.resetAir(p.x, p.z, altAt(p.s) + 9, Math.atan2(p.tx, -p.tz) / DEG, g.kt ?? spdAt(p.s), 0, g.flap ?? 0, false);
    a.throttle = 0.5; a.n1 = [0.62, 0.62]; setWind(L, a, 0); a.vel.add(a.wind);
  } else {
    a.resetTakeoff(FROM, ROUTE.start); if (g.at === 'lined') { a.engineOn = [true, true]; a.n1 = [0.24, 0.24]; a.flapIdx = a.flapPos = a.p.takeFlap; a.parking = false; a.lights = true; }
    setWind(L, a, 0);
  }
  a.grip = L.wx.grip; a.turb = L.wx.turb; a.gust = 0.25; ap.track(a);
}
/** Another go at the landing: already lined up, gear still to come. */
export function startAgain(L: Level, k: number, a: Aircraft, ap: Autopilot) {
  const g = L.legs[k], prop = a.p.id === 'prop', hurt = a.power; plot(g); ap.on = ap.athr = false; const want = Math.max(300, S_END - (prop ? 3700 : 9300)); ap.idx = PATH.findIndex(p => p.s > want); const p = PATH[ap.idx], one = L.fail === 'right', none = L.fail === 'both';
  a.resetAir(p.x, p.z, altAt(p.s) + 9, Math.atan2(p.tx, -p.tz) / DEG, one ? 150 : none ? spdAt(p.s) : a.p.vjoin, 0, none || prop ? 0 : 2, false); a.power = hurt; if (none) { a.failed = [true, true]; a.n1 = [0.08, 0.08]; a.throttle = 0; } else if (one) { a.failed = [false, true]; a.n1 = [0.9, 0.1]; a.throttle = 0.9; } else { a.throttle = 0.5; a.n1 = [0.62, 0.62]; }
  setWind(L, a, 0); a.vel.add(a.wind); a.grip = L.wx.grip; a.turb = L.wx.turb; a.gust = 0.25; ap.track(a); return g.steps.indexOf(none ? 'glide' : prop ? 'setup' : 'gear');
}
/** Wind direction and speed, wandering as gusts come and go. */
export function setWind(L: Level, a: Aircraft, t: number, extra = 0) {
  const w = L.wx, k = (w.kt + w.gust * (0.6 * Math.sin(t * 0.47) + 0.4 * Math.sin(t * 1.21 + 2)) + extra) * KT, d = (w.from + 5 * Math.sin(t * 0.13)) * DEG;
  a.wind.set(-Math.sin(d) * k, 0, Math.cos(d) * k);
}
export { S_END };

// ---------- progress ----------
export interface Save { stars: number[]; score: number[] }
export function loadSave(): Save { const s: Save = { stars: LEVELS.map(() => 0), score: LEVELS.map(() => 0) }; try { const j = JSON.parse(localStorage.getItem('goa-levels') ?? '{}'); LEVELS.forEach((_, i) => { s.stars[i] = +j.stars?.[i] || 0; s.score[i] = +j.score?.[i] || 0; }); } catch { /* private mode */ } return s; }
export function storeSave(s: Save) { try { localStorage.setItem('goa-levels', JSON.stringify(s)); } catch { /* private mode */ } }
export const unlocked = (s: Save, i: number) => i === 0 || s.stars[i - 1] > 0;
