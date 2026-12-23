import { Level, Weather, wx } from './levels';
import { GOA, HILL, PALM, RouteId, Runway } from './sim/layout';

// The career: who wants what flown today, what it pays, and what you have earned so far.

export type Field = 'goa' | 'palm' | 'hill';
export const FIELDS: Record<Field, Runway> = { goa: GOA, palm: PALM, hill: HILL };
/** Things that go wrong without warning. */
export type Surprise = 'birds' | 'sick' | 'fog' | 'blocked';
export type Kind = 'parcel' | 'tour' | 'drop';
export interface Job { kind: Kind; risk: 0 | 1 | 2; route: RouteId; from: Field; to: Field; pay: number; title: string; line: string; brief: string; low?: number; event: Surprise | null }

export interface Career { money: number; rep: number; flown: number; at: Field; seed: number; paint: number; owned: string[]; seen: Surprise[]; best: number }
const KEY = 'goa-career', fresh = (): Career => ({ money: 5000, rep: 0, flown: 0, at: 'goa', seed: 1, paint: 0, owned: [], seen: [], best: 0 });
export function loadCareer(): Career {
  const c = fresh(); try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? '{}'); for (const k of ['money', 'rep', 'flown', 'seed', 'paint', 'best'] as const) if (Number.isFinite(j[k])) c[k] = j[k];
    if (j.at in FIELDS) c.at = j.at; if (Array.isArray(j.owned)) c.owned = j.owned.filter((x: unknown) => SHOP.some(s => s.id === x)); if (Array.isArray(j.seen)) c.seen = j.seen.filter((x: Surprise) => ALL.includes(x)); if (!PAINTS[c.paint]) c.paint = 0;
  } catch { /* private mode */ } return c;
}
export function storeCareer(c: Career) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ } }
export const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

// ---------- rank ----------
export const RANKS = [{ name: 'New pilot', rep: 0 }, { name: 'Bush pilot', rep: 9 }, { name: 'Captain', rep: 24 }];
export const rankOf = (rep: number) => RANKS.reduce((k, r, i) => (rep >= r.rep ? i : k), 0);

// ---------- hangar ----------
export const PAINTS = [{ name: 'Amber', body: '#f4efe4', trim: '#ffb000' }, { name: 'Coral', body: '#f7f1ea', trim: '#e4513b' }, { name: 'Sea green', body: '#eef3ee', trim: '#0f7f74' }, { name: 'Night blue', body: '#1f2f57', trim: '#f2c14e' }];
export const SHOP: { id: string; name: string; line: string; cost: number; paint?: number }[] = [
  { id: 'wheels', name: 'Stronger wheels', line: 'Survives a much harder landing', cost: 30000 }, { id: 'engine', name: 'Bigger engine', line: 'Climbs faster, copes better when hurt', cost: 55000 },
  { id: 'coral', name: 'Coral paint', line: 'White with a coral stripe', cost: 12000, paint: 1 }, { id: 'green', name: 'Sea green paint', line: 'White with a green stripe', cost: 12000, paint: 2 }, { id: 'night', name: 'Night blue paint', line: 'Dark blue with gold', cost: 18000, paint: 3 },
];

// ---------- job board ----------
const ALL: Surprise[] = ['birds', 'sick', 'fog', 'blocked'];
const rand = (seed: number) => { let s = (seed * 2654435761) >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
/** Where each kind of job can go. `low` is how far along the drop is, 0 to 1. */
export const WAYS: { route: RouteId; from: Field; to: Field; tour?: string; low?: number }[] = [
  { route: 'goa-palm', from: 'goa', to: 'palm', tour: 'the church, the lighthouse and the beach' },
  { route: 'goa-hill', from: 'goa', to: 'hill', low: 0.4 }, { route: 'palm-goa', from: 'palm', to: 'goa', tour: 'the lighthouse and the long beach' },
  { route: 'palm-hill', from: 'palm', to: 'hill', low: 0.5 }, { route: 'hill-goa', from: 'hill', to: 'goa', low: 0.45 }, { route: 'hill-palm', from: 'hill', to: 'palm', tour: 'the tea gardens and the river', low: 0.3 },
];
const CARGO = ['the morning post', 'two boxes of mangoes', 'a wedding cake', 'spare parts for a fishing boat', 'school books', 'fresh fish on ice', 'a new water pump', 'twelve very quiet chickens'];
const WHO = ['A couple on their first holiday', 'Two retired teachers', 'A film scout with a camera', 'A family of three'];
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function board(c: Career): Job[] {
  const R = rand(c.seed), pick = <T,>(l: T[]) => l[Math.floor(R() * l.length)], here = WAYS.filter(w => w.from === c.at);
  if (c.flown === 0) return [{ kind: 'parcel', risk: 0, route: 'goa-palm', from: 'goa', to: 'palm', pay: 6000, title: 'The morning post', line: 'Your first job. Calm air, short hop.', brief: 'One sack of letters for Palm Strip, a short runway behind the beach. Maya talks you through the whole flight.', event: null }];
  const used = new Set<string>(), jobs: Job[] = [];
  for (const risk of [0, 1, 2] as const) {
    const kinds: Kind[] = [...(['parcel', 'tour', 'drop'] as Kind[])].sort(() => R() - 0.5).sort((a, b) => +used.has(a) - +used.has(b)); let kind = kinds[0], ways = here.filter(w => (kind === 'tour' ? w.tour : kind === 'drop' ? w.low : !w.tour || w.low));
    if (!ways.length) { kind = kinds[1]; ways = here.filter(w => (kind === 'tour' ? w.tour : kind === 'drop' ? w.low : true)); } if (!ways.length) { kind = 'parcel'; ways = here; }
    used.add(kind); const w = pick(ways), to = FIELDS[w.to].label, pay = Math.round(([7000, 14000, 34000][risk] * (kind === 'drop' ? 1.25 : kind === 'tour' ? 1.1 : 1) * (0.9 + R() * 0.25)) / 500) * 500, thing = pick(CARGO), who = pick(WHO);
    // anything can happen, but not the thing that happened last time
    const can = ALL.filter(e => (e === 'sick' ? kind === 'tour' : e === 'blocked' ? FIELDS[w.to].small : true)), rest = can.filter(e => !c.seen.slice(-2).includes(e)), event = c.flown < 2 && risk < 2 ? null : R() < [0.25, 0.5, 0.8][risk] ? pick(rest.length ? rest : can) : null;
    jobs.push({ kind, risk, route: w.route, from: w.from, to: w.to, pay, event, low: kind === 'drop' ? w.low : undefined,
      title: kind === 'parcel' ? `${cap(thing)} to ${to}` : kind === 'tour' ? `Sightseeing to ${to}` : `Medicine drop, then ${to}`,
      line: ['Calm and clear', 'A gusty breeze', pick(['Rain and low cloud', 'Strong gusts at dusk', 'Night, and the wind is up'])][risk],
      brief: kind === 'parcel' ? `${to} is waiting for ${thing}.` : kind === 'tour' ? `${who} would like to see ${w.tour}. Fly gently and they will tip.` : `A village on the way needs medicine and has no runway. Fly low, drop the box on the smoke, then land at ${to}.` });
  }
  return jobs;
}
/** A job in the form the rest of the game understands. */
export function jobLevel(j: Job, c: Career): Level {
  const dest = FIELDS[j.to], first = c.flown === 0, h = dest.heading, side = (c.seed % 2 ? 1 : -1) * 50, sky = (j.line.startsWith('Rain') ? { time: 0.3, cover: 1, base: 1400, vis: 6000, rain: 0.7, wet: 1, grip: 0.6 } : j.line.startsWith('Night') ? { time: 0.9, night: 1, cover: 0.4, base: 4000, vis: 16000 } : { time: 0.95, cover: 0.5, base: 3500, vis: 22000 }) as Partial<Weather>;
  const w = j.risk === 0 ? wx({ time: first ? 0.12 : [0.1, 0.45, 0.75][c.seed % 3], from: (h + side / 3 + 360) % 360, kt: 4, gust: 1, turb: first ? 0.08 : 0.12 }) : j.risk === 1 ? wx({ time: [0.2, 0.6, 0.85][c.seed % 3], cover: 0.45, from: (h + side + 360) % 360, kt: 9, gust: 4, turb: 0.3, vis: 28000 }) : wx({ from: (h + side + 360) % 360, kt: 13, gust: 6, turb: 0.48, ...sky });
  const mid = j.kind === 'drop' ? ['drop', 'cruise'] : ['cruise'];
  return {
    n: 0, id: 'job', plane: 'prop', name: j.title, from: FIELDS[j.from].label, to: dest.label, line: j.line, icon: j.risk < 2 ? (j.risk ? 'wind' : 'sun') : w.rain ? 'rain' : w.night ? 'storm' : 'wind', fail: null, help: 3, minutes: '4 min', job: j,
    brief: j.brief, tips: first ? ['Raise the nose with S at 55 knots', 'She is light: small, short taps', 'Close the throttle just above the runway'] : j.kind === 'drop' ? ['Put the cross on the smoke, then press Enter', 'Lower and slower is more accurate'] : j.kind === 'tour' ? ['Turn gently, they are holding cameras'] : [],
    wx: w, legs: [{ route: j.route, low: j.low, at: first ? 'gate' : 'lined', steps: [...(first ? ['start', 'flaps', 'park'] : []), 'power', 'roll', 'rotate', 'climb', 'up', ...mid, 'setup', 'full', 'final', 'flare', 'stop'] }],
  };
}

// ---------- the pay slip ----------
export interface Slip { rows: [string, number][]; total: number; stars: number }
/** What the flight was worth. Nothing here is hidden: every line is shown to the pilot. */
export function settle(j: Job, r: { fpm: number; tries: number; comfort: number; time: number; par: number; drop: number | null; event: 'none' | 'solved' | 'failed'; score: number; checks: number }): Slip {
  const rows: [string, number][] = [], add = (l: string, n: number) => { n = Math.round(n / 100) * 100; if (n) rows.push([l, n]); };
  add(j.kind === 'drop' ? 'Delivery' : j.kind === 'tour' ? 'Tickets' : 'Freight', j.pay * (j.kind === 'drop' ? 0.5 : 1)); if (j.kind === 'drop' && r.drop !== null && r.drop < 160) add(r.drop < 40 ? 'Medicine, right on the smoke' : 'Medicine delivered', j.pay * (r.drop < 40 ? 0.7 : 0.5));
  if (r.fpm < 200) add('Smooth landing', j.pay * 0.2); if (r.time < r.par) add('On time', j.pay * 0.1); if (j.kind === 'tour' && r.comfort > 88) add('Tips', j.pay * 0.25);
  if (r.event === 'solved') add('Handled the emergency', j.pay * 0.5); if (r.event === 'failed' && j.event === 'sick') add('Hospital was reached late', -j.pay * 0.25);
  if (r.fpm > 480) add('Wheel repair', -Math.min(6000, (r.fpm - 480) * 12 + 800)); if (r.tries > 1) add('Repairs from last try', -2500 * (r.tries - 1));
  const total = Math.max(0, rows.reduce((s, x) => s + x[1], 0)); return { rows, total, stars: r.score >= 78 ? 3 : r.score >= 52 ? 2 : 1 };
}
export const WRECK = 5000;
