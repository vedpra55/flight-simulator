import { Aircraft, FLAPS } from './sim/aircraft';
import type { Autopilot } from './sim/autopilot';
import type { Voice } from './audio';
import { DEG, DEST, FT, KT, S_END, V1, V2, VAPP, VR, altAt, spdAt, toRunway } from './sim/layout';
import { clamp, lerp, smooth } from './sim/terrain';
import { Level, setWind } from './levels';

// The first officer, Maya, the controllers and the scenario. Steps run in order; each one watches the real aircraft.

export type FeedKind = 'good' | 'bad' | 'info' | 'great';
export type Feed = (kind: FeedKind, title: string, detail?: string) => void;
export interface Card { title: string; why: string; keys: [string, string][]; progress: number | null; urgent: boolean }
interface Step {
  title: string; why: string; keys?: [string, string][]; ok?: string; urgent?: boolean; say?: string; radio?: [string, string];
  when?: () => boolean; done: () => boolean; enter?: () => void; bar?: () => number;
}
export interface Sounds { say(t: string, k: Voice): void; ui(): void; warn(): void; alarm(): void; bang(): void; chime(): void }
export const flapName = (i: number) => (FLAPS[i].name === 'FULL' ? 'full' : FLAPS[i].name);

export interface Coach { text: string; dir: 'up' | 'down' | 'left' | 'right' | 'more' | 'less' | 'ok' }
export class Director {
  i = 0; ids: string[] = []; waiting = false; warning = ''; danger = 0; done = false; again = false; gatesHit = 0; gatesSeen = 0; comfort = 100; missed = 0; retries = 0; bad = 0; t = 0;
  level!: Level; leg = 0; shear = 0; lastBad = '';
  private stepT = 0; private started = false; private flags = new Set<string>(); private warnT = 0; private lastAgl = 0; private lib: Record<string, Step>; private badT: Record<string, number> = {}; private failT = 0; private overT = 0;
  /** Maya's running advice while landing; null when there is nothing to coach. `talkDown` switches it off. */
  coach: Coach | null = null; talkDown = true; private coachT = 0; private coachSaid = 0; private trend = { g: 0, p: 0, k: 0, dg: 0, dp: 0, dk: 0 };
  constructor(private a: Aircraft, private ap: Autopilot, private snd: Sounds, private sub: (who: string, text: string, kind: Voice) => void, private feed: Feed) { this.lib = this.script(); }

  begin(L: Level, leg = 0) { this.level = L; this.leg = leg; this.ids = L.legs[leg].steps; this.i = 0; this.started = this.waiting = this.done = this.again = false; this.warning = ''; this.danger = 0; this.stepT = 0; this.lastAgl = this.a.agl / FT; this.warnT = 0; this.badT = {}; this.failT = 0; if (leg === 0) { this.flags.clear(); this.t = 0; this.gatesHit = this.gatesSeen = this.missed = this.retries = this.bad = 0; this.comfort = 100; this.shear = 0; } for (const k of [...this.flags]) if (/^h\d/.test(k)) this.flags.delete(k); }
  save() { return { i: this.i, leg: this.leg, flags: [...this.flags], gatesHit: this.gatesHit, gatesSeen: this.gatesSeen, comfort: this.comfort, t: this.t, shear: this.shear, failT: this.failT }; }
  load(s: ReturnType<Director['save']>) { this.ids = this.level.legs[s.leg].steps; Object.assign(this, { i: s.i, leg: s.leg, flags: new Set(s.flags), gatesHit: s.gatesHit, gatesSeen: s.gatesSeen, comfort: s.comfort, t: s.t, shear: s.shear, failT: s.failT }); this.started = this.waiting = this.done = this.again = false; this.warning = ''; this.danger = 0; this.lastAgl = this.a.agl / FT; this.badT = {}; this.retries++; }
  /** Skip to a step after a go-around. */
  resume(i: number) { this.i = i; this.started = this.waiting = this.again = false; this.warning = ''; this.danger = 0; this.missed++; this.lastAgl = this.a.agl / FT; for (const k of [...this.flags]) if (/^h\d/.test(k)) this.flags.delete(k); if (this.shear > 0) this.shear = 3; }
  /** From the approach onwards: a crash here is a failed landing. */
  get landing() { const k = this.ids.findIndex(s => s === 'gear' || s === 'glide'); return this.leg === this.level.legs.length - 1 && k >= 0 && this.i >= k; }
  get canGoAround() { return this.leg === this.level.legs.length - 1 && !this.a.dead && !this.a.onGround && this.i > this.ids.indexOf('gear') && this.ids.includes('gear'); }
  get id() { return this.ids[this.i] ?? ''; }
  get step(): Step | undefined { return this.lib[this.id]; }
  talk(who: string, text: string, kind: Voice) { this.sub(who, text, kind); this.snd.say(text, kind); }
  private fo(text: string) { this.talk('Maya', text, 'fo'); }
  private once(k: string) { if (this.flags.has(k)) return false; this.flags.add(k); return true; }
  /** Something went wrong and the pilot can fix it. The same message never nags. */
  oops(title: string, fix: string, gap = 5) { if ((this.badT[title] ?? -99) > this.t - gap) return; this.badT[title] = this.t; this.lastBad = title; this.bad++; this.feed('bad', title, fix); }

  private script(): Record<string, Step> {
    const a = this.a, ap = this.ap; const kt = () => a.ias / KT, ft = () => a.pos.y / FT, near = (d: number) => () => S_END - ap.s < d;
    const slow = (lim: number, idx: number, from = 185): Partial<Step> => ({ bar: () => a.flapIdx >= idx ? 1 : kt() > lim ? 0.7 * clamp((from - kt()) / Math.max(5, from - lim), 0, 1) : 0.7 + 0.3 * clamp((a.flapIdx - idx + 2) / 2, 0, 1) });
    const fly: [string, string][] = [['W S', 'nose'], ['A D', 'bank'], ['R F', 'thrust']];
    return {
      start: { title: 'Start the engines', why: 'Both fans spin up to idle.', keys: [['I', 'engines']], ok: 'Engines running', say: 'Cabin is ready, Captain. Start both engines, please.', done: () => a.running, bar: () => Math.min(...a.n1) / 0.22 },
      flaps: { title: 'Set flaps 2', why: 'Flaps bend the wing so it lifts at a lower speed.', keys: [['V', 'flaps down']], ok: 'Flaps 2 set', say: 'Flaps two for take-off.', done: () => a.flapIdx === 2, bar: () => a.flapIdx / 2 },
      park: { title: 'Release the parking brake', why: 'Nothing moves until this is off.', keys: [['P', 'brake']], ok: 'Brake released', radio: ['Mumbai Tower', 'Jazz 427, wind calm, runway 27, cleared for take-off.'], done: () => !a.parking },
      power: { title: 'Hold for full power', why: 'Big fans need a few seconds to wind up.', keys: [['R', 'thrust']], ok: 'Take-off power', say: 'Your aircraft, Captain.', done: () => a.throttle > 0.93, bar: () => a.throttle / 0.93 },
      roll: { title: `Keep straight until ${VR} knots`, why: 'Small taps. Then raise the nose.', keys: [['A D', 'steer']], done: () => kt() >= VR - 2, bar: () => kt() / VR },
      rotate: { title: 'Raise the nose', why: 'Hold it back until she leaves the ground, then let go.', keys: [['S', 'nose up']], ok: 'Airborne', done: () => !a.onGround && a.agl > 5, bar: () => a.theta / DEG / 8 },
      gearup: { title: 'Wheels up', why: 'The gear is pure drag now.', keys: [['G', 'gear']], ok: 'Gear up', say: 'Positive climb. Gear up.', done: () => !a.gearDown },
      climb: { title: 'Climb on the ring', why: 'Put the white marker inside the amber ring.', keys: fly, ok: 'Nice climb', radio: ['Mumbai Departure', 'Jazz 427, radar contact. Climb on course, have a good flight.'], done: () => ap.s > 9400 || (ft() > 1700 && ap.s > 7600), bar: () => (ap.s - 3600) / 5600 },
      line: { title: 'Turn on to the runway line', why: 'Follow the amber ring. Ease the speed back.', keys: fly, ok: 'Lined up', radio: ['Approach', 'Jazz 427, you are number one. Join the final approach.'], done: near(8900), bar: () => 1 - (S_END - ap.s - 8900) / Math.max(1, S_END - 8900) },
      gear: { title: 'Wheels down', why: 'Three green lights means locked. The drag slows you as well.', keys: [['G', 'gear']], ok: 'Gear down, three green', say: 'Gear down, please.', done: () => a.gearDown && a.gearPos > 0.95, when: () => S_END - ap.s < 9400, bar: () => a.gearPos },
      flap5: { title: 'Slow to 180, then flaps 5', why: 'Less thrust first. Press V twice once the speed is below 180.', keys: [['F', 'slow'], ['V', 'flaps']], ok: 'Flaps 5 set', done: () => a.flapIdx >= 4, ...slow(180, 4, 195) },
      full: { title: 'Slow to 165, then full flaps', why: 'The last notch, for the slowest landing.', keys: [['F', 'slow'], ['V', 'flaps']], ok: 'Landing flaps set', done: () => a.flapIdx >= 5, ...slow(165, 5, 182) },
      flap3: { title: 'Flaps 3 for one engine', why: 'More flap would be more drag than one engine can carry.', keys: [['V', 'flaps']], ok: 'Flaps 3 set', done: () => a.flapIdx >= 3, bar: () => a.flapIdx / 3 },
      arm: { title: 'Arm the spoilers', why: 'They press her on to the wheels at touchdown.', keys: [['B', 'spoilers']], ok: 'Ready to land', done: () => a.spoilerArmed },
      final: { title: 'Fly down to the runway', why: `Marker on the runway numbers. Hold ${VAPP} knots.`, keys: fly, radio: ['Tower', 'Jazz 427, cleared to land.'], done: () => a.agl < 10.5 && near(1700)(), bar: () => 1 - (S_END - ap.s) / 8000 },
      flare: { title: 'Thrust off, nose up a little', why: 'Two or three degrees, then let her settle.', keys: [['F', 'thrust off'], ['S', 'gently']], done: () => a.onGround },
      stop: { title: 'Brake', why: 'Keep her straight until you stop.', keys: [['F', 'reverse'], ['Space', 'brakes'], ['A D', 'steer']], done: () => a.onGround && a.gs < 1.6, bar: () => 1 - a.gs / 70 },
      // --- one engine ---
      swing: { title: 'Engine failure: hold her straight', why: 'Q for left rudder, lean left with A. Keep full thrust.', keys: [['Q', 'rudder'], ['A', 'bank'], ['R', 'full thrust']], urgent: true, ok: 'She is under control', say: 'Right engine failure! Left rudder. Keep climbing.', done: () => this.stepT > 3 && a.agl > 25 && Math.abs(ap.xte) < 260 && a.vs > 1, bar: () => clamp(this.stepT / 3, 0, 1) * clamp(a.agl / 25, 0, 1) },
      circuit: { title: 'Turn back over the sea', why: 'Gentle left turn, then right, back to the runway. Follow the ring.', keys: fly, ok: 'Runway ahead', radio: ['Mumbai Tower', 'Jazz 427, roger your mayday. Any runway is yours. Fire crews are standing by.'], done: near(6000), bar: () => ap.s / (S_END - 6000) },
      // --- no engines ---
      relight: { title: 'Both engines are out: try a restart', why: 'Hold about 215 knots with the nose down.', keys: [['I', 'restart']], urgent: true, when: () => a.failed[0], done: () => this.flags.has('relit') || this.stepT > 14, bar: () => this.stepT / 14 },
      glide: { title: 'Glide to Goa', why: 'Follow the ring. Too high: B for air brakes. Never let the speed run down.', keys: [['W S', 'nose'], ['A D', 'bank'], ['B', 'air brakes']], ok: 'You will make it', radio: ['Goa Tower', 'Jazz 427, roger mayday. The runway is clear. All yours.'], done: near(5200), bar: () => ap.s / (S_END - 5200) },
      gear6: { title: 'Wheels down now', why: 'They fall by their own weight. No going back.', keys: [['G', 'gear']], ok: 'Gear down, three green', done: () => a.gearDown && a.gearPos > 0.95, bar: () => a.gearPos },
      flap6: { title: 'Flaps 3', why: 'Below 200 knots. Press V three times.', keys: [['V', 'flaps']], ok: 'Flaps 3 set', done: () => a.flapIdx >= 3, bar: () => a.flapIdx / 3 },
      final6: { title: 'Aim for the numbers', why: 'Trade height for speed. Hold 145 knots.', keys: [['W S', 'nose'], ['A D', 'bank'], ['B', 'air brakes']], done: () => a.agl < 11 && near(2600)(), bar: () => 1 - (S_END - ap.s) / 4500 },
      flare6: { title: 'Nose up, gently', why: 'You only get one.', keys: [['S', 'nose up']], done: () => a.onGround },
    };
  }

  card(): Card | null {
    const s = this.step; if (!s) return null; const a = this.a;
    if (this.shear > 0 && this.shear < 3) return { title: 'Wind shear: climb away', why: 'Full thrust, nose up, hold it.', keys: [['R', 'full thrust'], ['S', 'nose up']], progress: clamp((a.vs + 6) / 12, 0, 1), urgent: true };
    if (this.waiting) return { title: this.id === 'relight' ? 'Cruise down towards Goa' : 'Stay on the ring', why: 'Next task coming up.', keys: [], progress: null, urgent: false };
    const st = this.id === 'stop' && this.level.fail === 'both' ? s.keys!.slice(1) : s.keys ?? [];
    return { title: s.title, why: s.why, keys: st, progress: s.bar ? clamp(s.bar(), 0, 1) : null, urgent: !!s.urgent };
  }

  update(dt: number) {
    const a = this.a; this.t += dt; if (this.done || a.crashed) { this.warning = ''; this.danger = 0; this.coach = null; return; }
    this.scenario(dt);
    const s = this.step;
    if (s) {
      if (!this.started) {
        this.waiting = !(s.when?.() ?? true);
        if (s.done() && !['stop', 'flare', 'flare6'].includes(this.id)) this.next();   // already satisfied: no words needed
        else if (!this.waiting) { this.started = true; this.stepT = 0; s.enter?.(); if (s.radio && this.once('r' + this.leg + this.id)) this.talk(s.radio[0], s.radio[1], 'atc'); else if (s.say && this.once('s' + this.leg + this.id)) this.fo(s.say); }
      } else { this.stepT += dt; if (s.done()) { if (s.ok) this.feed('good', s.ok); this.snd.ui(); this.next(); } }
      if (!this.step) this.done = true;
    }
    this.callouts(); this.warnings(dt); this.advise(dt);
    const jerk = Math.max(0, Math.abs(a.nz - 1) - 0.4), bank = Math.max(0, Math.abs(a.phi / DEG) - 32); if (!a.onGround) this.comfort = clamp(this.comfort - (jerk * 5 + bank * 0.25) * dt, 0, 100);
    // sailed past the runway: come round again
    if (!a.onGround && this.ap.dist < 40 && toRunway(DEST, a.pos.x, a.pos.z).along > DEST.length / 2 - 700 && this.level.fail !== 'both' && this.leg === this.level.legs.length - 1 && this.level.legs[this.leg].route !== 'dep') this.again = true;
  }
  private next() { this.i++; this.started = false; this.waiting = false; }

  /** Failures and weather that act on the jet. */
  private scenario(dt: number) {
    const a = this.a, L = this.level, k = a.ias / KT, d = S_END - this.ap.s; let extra = 0; a.downdraft = 0;
    if (L.fail === 'right' && !a.failed[1] && (k > V1 + 5 && !a.onGround || a.agl > 6)) { a.failed[1] = true; this.snd.bang(); this.snd.alarm(); this.feed('bad', 'Right engine failed', 'Hold Q and lean left'); }
    if (L.fail === 'both' && !a.failed[0] && this.t > 5) { a.failed = [true, true]; this.snd.bang(); this.snd.alarm(); this.feed('bad', 'Both engines stopped', 'Nose down, keep your speed'); this.talk('Maya', 'We have lost both engines! Mayday, mayday, Jazz 427.', 'fo'); }
    if (L.shear) {
      if (this.shear === 0 && d < 4300 && !a.onGround) { this.shear = 0.001; this.failT = 0; this.snd.alarm(); this.feed('bad', 'Wind shear', 'Full thrust, nose up'); this.talk('Aircraft', 'Wind shear. Wind shear.', 'gpws'); }
      else if (this.shear > 0 && this.shear < 3) {
        this.failT += dt; const p = smooth(0, 1.6, this.failT) * (1 - smooth(7, 12, this.failT)); a.downdraft = 9 * p; extra = -34 * p;
        this.shear = clamp(this.failT / 12 * 3, 0.001, 3);
        if (this.failT > 5 && a.vs > 2.5 && k > 125 && a.throttle > 0.8) { this.shear = 3; this.feed('good', 'You are out of it', 'Rejoin the ring, or press J to go around'); this.fo('Good flying. We are clear of it.'); }
        else if (this.shear >= 3) this.feed('good', 'The wind is back', 'Rejoin the ring, or press J to go around');
      }
    }
    setWind(L, a, this.t, extra);
  }

  /** One correction at a time, the biggest first, like a first officer talking you down. */
  private advise(dt: number) {
    const a = this.a, ap = this.ap; this.coachT += dt; this.coachSaid += dt;
    if (!this.talkDown || !this.landing || a.onGround || ap.on || ap.dist > 9500 || (this.shear > 0 && this.shear < 3)) { this.coach = null; return; }
    // where the jet is heading, not only where it is: a cue that waits for the error to show comes too late
    const q = this.trend, k = a.ias / KT, m = 1 - Math.exp(-dt * 5), rate = (now: number, was: number) => clamp((now - was) / Math.max(dt, 0.001), -12, 12); if (Math.abs(k - q.k) < 3) { q.dg += (rate(a.gamma / DEG, q.g) - q.dg) * m; q.dp += (rate(a.phi / DEG, q.p) - q.dp) * m; q.dk += (rate(k, q.k) - q.dk) * m; } q.g = a.gamma / DEG; q.p = a.phi / DEG; q.k = k;
    const g = ap.guidance(a), eg = (g.gamma - a.gamma) / DEG - q.dg * 0.7, eb = (g.bank - a.phi) / DEG - q.dp * 0.5, ek = k - spdAt(ap.s) + q.dk * 5, near = this.id.startsWith('flare'); let c: Coach = { text: 'Good. Hold it there', dir: 'ok' };
    if (near) {
      const off = eb + ap.xte * -0.15; if (a.agl > 2.5 && Math.abs(off) > 3 && Math.abs(ap.xte) > 5 && Math.abs(a.phi / DEG) < 6) c = { text: off > 0 ? 'Lean right a little' : 'Lean left a little', dir: off > 0 ? 'right' : 'left' };
      else if (Math.abs(a.phi / DEG) > 4) c = { text: 'Wings level', dir: a.phi > 0 ? 'left' : 'right' };
      else if (a.throttle > 0.06 && !a.dead) c = { text: 'Thrust off', dir: 'less' };
      else if (a.gamma / DEG < -1.7) c = { text: 'Nose up, gently', dir: 'up' };
      else if (a.vs > 0.2) c = { text: 'Ease the nose down', dir: 'down' };
      else c = { text: 'Hold it. Let her settle', dir: 'ok' };
    } else {
      const want: [number, Coach][] = [
        [Math.min(3, Math.abs(eb) / lerp(2.2, 5, smooth(1500, 5000, ap.dist))), Math.abs(g.bank / DEG) < 3 ? { text: 'Wings level', dir: eb > 0 ? 'right' : 'left' } : { text: eb > 0 ? 'Lean right a little' : 'Lean left a little', dir: eb > 0 ? 'right' : 'left' }],
        [Math.min(2.4, Math.abs(eg) / 0.9), eg > 0 ? { text: 'Nose up a little', dir: 'up' } : { text: 'Nose down a little', dir: 'down' }],
        a.dead ? [ek > 14 && !a.speedbrake ? Math.min(1.7, ek / 14) : 0, { text: 'Too fast. Air brakes', dir: 'less' }] : [ek > 0 ? (a.throttle < 0.04 ? 0 : Math.min(a.throttle > 0.4 ? 3.5 : 1.7, ek / 8)) : a.throttle > 0.96 ? 0 : Math.min(2.3, -ek / 6), ek > 0 ? { text: 'Less thrust', dir: 'less' } : { text: 'More thrust', dir: 'more' }],
      ]; const top = want.reduce((m, w) => (w[0] > m[0] ? w : m)); if (top[0] > 1) c = top[1];
    }
    // not going to work out: say so while there is still height to leave
    if (this.canGoAround && ((ap.dist < 900 && ap.dist > 150 && Math.abs(ap.xte) > 38) || (ap.dist < 1800 && a.pos.y / FT > altAt(ap.s) + 330))) c = { text: 'Go around. Press J', dir: 'up' };
    const old = this.coach; if (old?.text === c.text) return; if (old && this.coachT < (near ? 0.3 : c.dir === 'ok' ? 0.4 : 0.8)) return;
    this.coach = c; this.coachT = 0; if (this.coachSaid > (near ? 0.6 : c.dir === 'ok' ? 9 : 4)) { this.coachSaid = 0; this.snd.say(c.text + '.', 'fo'); }
  }

  private callouts() {
    const a = this.a, k = a.ias / KT;
    if (a.onGround && !a.touchdowns.length) { if (k > 80 && this.once('80')) this.fo('Eighty knots.'); if (k > V1 && this.once('v1')) this.fo('V one.'); if (k > VR - 2 && this.once('vr')) this.fo('Rotate.'); }
    const ag = a.agl / FT, was = this.lastAgl; this.lastAgl = ag;
    if (!a.onGround && S_END - this.ap.s < 9000) for (const h of [1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10]) if (was > h && ag <= h && this.once('h' + h)) {
      this.talk('Aircraft', h === 1000 ? 'One thousand.' : h === 500 ? 'Five hundred.' : h % 100 === 0 ? ['One', 'Two', 'Three', 'Four'][h / 100 - 1] + ' hundred.' : h === 20 && a.throttle > 0.1 ? 'Retard, retard.' : ['Ten.', 'Twenty.', 'Thirty.', 'Forty.', 'Fifty.'][h / 10 - 1], 'gpws');
      if (h === 500 && this.level.wx.base < 900) this.fo('Lights in sight, straight ahead.');
    }
  }
  private warnings(dt: number) {
    const a = this.a, k = a.ias / KT, d = S_END - this.ap.s; let w = '', fix = '', voice = '', red = 1;
    const F = FLAPS[a.flapIdx], vs = a.vs / FT * 60, ag = a.agl / FT; const loc = toRunway(DEST, a.pos.x, a.pos.z), over = Math.abs(loc.across) < 200 && Math.abs(loc.along) < DEST.length / 2 + 1500, dead = a.failed[0] && a.failed[1];
    if (!a.onGround && a.airborneFor > 5) {
      if (a.stall) { w = 'Stall'; fix = dead ? 'Nose down with W' : 'Nose down with W, full thrust with R'; voice = 'Stall. Stall.'; }
      else if (ag < 1200 && vs < (dead ? -2700 : -2000) && ag > 40) { w = 'Falling too fast'; fix = 'Pull up with S'; voice = 'Sink rate. Pull up.'; }
      else if (ag < 180 && !over && d > 2500 && a.airborneFor > 12 && (vs < -100 || a.airborneFor > 60)) { w = 'Too low'; fix = dead ? 'Ease the nose up' : 'Climb: S and R'; voice = 'Terrain. Pull up.'; }
      else if (Math.abs(a.phi / DEG) > 37) { w = 'Banked too far'; fix = `Roll level with ${a.phi > 0 ? 'A' : 'D'}`; voice = 'Bank angle.'; }
      else if (ag < 700 && a.gearPos < 0.9 && d < 6500 && !(dead && ag > 450)) { w = 'Wheels are up'; fix = 'Press G now'; voice = 'Too low. Gear.'; }
      else if (k > F.vfe + 6) { w = `Too fast for flaps ${flapName(a.flapIdx)}`; fix = `Slow below ${F.vfe}: hold F`; red = 0.6; }
      else if (k < Math.max(a.stallSpeed * 1.13, a.flapIdx >= 4 ? 118 : 0) && ag > 30) { w = 'Too slow'; fix = dead ? 'Nose down with W' : 'Add thrust with R'; voice = 'Airspeed low.'; }
      else if (d < 7000 && d > 1500 && a.pos.y / FT < altAt(this.ap.s) - (dead ? 500 : 190)) { w = 'Below the path'; fix = dead ? 'Ease the nose up' : 'Nose up, add thrust'; voice = 'Glideslope.'; red = 0.6; }
      else if (d < 6000 && d > 900 && a.pos.y / FT > altAt(this.ap.s) + (dead ? 700 : 320)) { w = 'Too high'; fix = dead ? 'Air brakes with B' : 'Less thrust, nose down. J to go around'; red = 0; }
      else if (Math.abs(this.ap.xte) > 1500) { w = 'Off course'; fix = 'Turn back to the amber ring'; red = 0.4; }
    }
    if (w) this.overT += dt; else this.overT = 0;
    const show = this.overT > 0.35; this.warning = show ? `${w}|${fix}` : ''; this.danger = show ? red : this.shear > 0 && this.shear < 3 ? 0.9 : 0;
    this.warnT -= dt; if (show && voice && this.warnT <= 0) { this.warnT = 3.4; this.snd.warn(); this.talk('Aircraft', voice, 'gpws'); }
  }
  /** Player pressed the restart button with both engines dead. */
  relight() { if (!(this.a.failed[0] && this.a.failed[1]) || !this.once('relit')) return false; this.oops('No restart', 'Glide it is. Nose down, hold 215 knots'); this.fo('Nothing. We are a glider. Goa is straight ahead.'); return true; }
  /** Is this lever safe to move right now? Explains itself when it is not. */
  mayFlap(dir: 1 | -1) {
    const a = this.a, k = a.ias / KT, n = a.flapIdx + dir; if (n < 0 || n > 5) return false;
    if (dir > 0 && !a.onGround && k > FLAPS[n].vfe + 3) { this.oops(`Too fast for flaps ${flapName(n)}`, a.failed[0] ? `Slow below ${FLAPS[n].vfe}: nose up a little` : `Slow below ${FLAPS[n].vfe}: hold F`, 1.5); return false; }
    if (dir > 0 && a.onGround && n > 2 && !a.touchdowns.length) { this.oops('Flaps 2 is enough', 'More would slow the take-off', 1.5); return false; }
    if (dir < 0 && !a.onGround) { const need = [150, 128, 118, 112, 108][n] + 14; if (k < need) { this.oops('Too slow to raise the flaps', `Wait for ${need} knots`, 1.5); return false; } }
    if (dir < 0 && a.onGround && a.gs > 20) return false;
    return true;
  }
  mayGear() {
    const a = this.a; if (a.onGround) { this.oops('Not on the ground', 'Wheels come up once you are flying', 1.5); return false; }
    if (!a.gearDown && a.ias / KT > 250) { this.oops('Too fast for the wheels', 'Slow below 250: hold F', 1.5); return false; } return true;
  }
}
export { V2 };
