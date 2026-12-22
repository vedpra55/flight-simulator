import { Aircraft, FLAPS } from './sim/aircraft';
import type { Autopilot } from './sim/autopilot';
import type { Sound, Voice } from './audio';
import { CRUISE_FT, DEG, FT, GOA, KT, S_END, S_TOD, V1, V2, VAPP, VR, altAt, spdAt, toRunway } from './sim/layout';
import { clamp } from './sim/terrain';

// The first officer, Maya, and the controllers. Steps run in order; each one watches the real aircraft state.

export interface Target { label: string; now: string; goal: string; ok: boolean }
export interface Card { phase: string; title: string; why: string; keys: [string, string][]; targets: Target[] }
interface Step { id: string; phase: string; title: string; why: string; keys?: [string, string][]; when?: () => boolean; done: () => boolean; enter?: () => void; say?: string; targets?: () => Target[]; radio?: { from: string; text: string; back: string } }

export const PHASES = ['Preflight', 'Takeoff', 'Climb', 'Cruise', 'Descent', 'Approach', 'Landing'];

export class Director {
  i = 0; waiting = false; pending: { back: string; t: number } | null = null; acked = false; private t = 0; private stepT = 0; private steps: Step[]; private flags = new Set<string>(); private warnT: Record<string, number> = {};
  warning = ''; done = false; gatesHit = 0; gatesSeen = 0; comfort = 100; maxBank = 0; private lastAgl = 0; fuel = 100;
  constructor(private a: Aircraft, private ap: Autopilot, private snd: Sound, private sub: (who: string, text: string, kind: Voice, secs?: number) => void) { this.steps = this.script(); }

  reset() { this.i = 0; this.t = this.stepT = 0; this.pending = null; this.acked = false; this.flags.clear(); this.warnT = {}; this.warning = ''; this.done = false; this.gatesHit = this.gatesSeen = 0; this.comfort = 100; this.maxBank = 0; this.lastAgl = 0; this.started = false; }
  private started = false;
  jump(id: string) { this.i = this.steps.findIndex(s => s.id === id); this.started = false; this.pending = null; for (const f of ['80', 'v1', 'vr', 'pc', 'cruise1', 'cruise2']) this.flags.add(f); }
  get step() { return this.steps[this.i]; }
  talk(who: string, text: string, kind: Voice) { this.sub(who, text, kind); this.snd.say(text, kind); }
  private fo(text: string) { this.talk('Maya', text, 'fo'); }
  private once(k: string) { if (this.flags.has(k)) return false; this.flags.add(k); return true; }

  ack() { if (!this.pending) return false; this.talk('You', this.pending.back, 'you'); this.pending = null; this.acked = true; return true; }

  private script(): Step[] {
    const a = this.a, ap = this.ap; const kt = () => a.ias / KT, ft = () => a.pos.y / FT, pitch = () => a.theta / DEG;
    const T = {
      spd: (g: () => number, tol = 12): (() => Target) => () => ({ label: 'Speed', now: `${Math.round(kt())}`, goal: `${Math.round(g())} kt`, ok: Math.abs(kt() - g()) < tol }),
      alt: (g: () => number, tol = 220): (() => Target) => () => ({ label: 'Altitude', now: Math.round(ft() / 10) * 10 + '', goal: `${(Math.round(g() / 50) * 50).toLocaleString('en-IN')} ft`, ok: Math.abs(ft() - g()) < tol }),
      nose: (lo: number, hi: number): (() => Target) => () => ({ label: 'Nose', now: `${pitch() >= 0 ? '+' : '−'}${Math.abs(pitch()).toFixed(0)}°`, goal: lo === hi ? `${lo}°` : `${lo}° to ${hi}°`, ok: pitch() > lo - 1 && pitch() < hi + 1 }),
      flap: (n: number): (() => Target) => () => ({ label: 'Flaps', now: FLAPS[a.flapIdx].name, goal: FLAPS[n].name, ok: a.flapIdx === n }),
      gear: (d: boolean): (() => Target) => () => ({ label: 'Gear', now: a.gearPos > 0.97 ? 'Down' : a.gearPos < 0.03 ? 'Up' : 'Moving', goal: d ? 'Down' : 'Up', ok: a.gearDown === d }),
      thr: (lo: number, hi: number, g: string): (() => Target) => () => ({ label: 'Thrust', now: `${Math.round(a.throttle * 100)}%`, goal: g, ok: a.throttle >= lo && a.throttle <= hi }),
      vs: (g: number): (() => Target) => () => { const v = a.vs / FT * 60; return { label: 'Vertical speed', now: `${Math.round(v / 50) * 50}`, goal: `${g} fpm`, ok: Math.abs(v - g) < 400 }; },
    };
    const all = (...f: (() => Target)[]) => () => f.map(q => q());
    const radio = (id: string, phase: string, from: string, text: string, back: string, when?: () => boolean): Step => ({ id, phase, title: 'Answer the radio', why: `${from} is waiting for your read-back.`, keys: [['Enter', 'Read back']], when, done: () => this.acked, radio: { from, text, back } });
    const near = (d: number) => () => S_END - ap.s < d;
    return [
      { id: 'start', phase: 'Preflight', title: 'Start both engines', why: 'The starters spin the fans; they settle near 24% N1 at idle.', keys: [['I', 'Engine start']], say: 'Cabin is secure and everyone is seated, Captain. Let’s start both engines.', done: () => a.running, targets: () => [0, 1].map(e => ({ label: `Engine ${e + 1}`, now: `${Math.round(a.n1[e] * 100)}%`, goal: '24% N1', ok: a.n1[e] > 0.22 })) },
      radio('clr', 'Preflight', 'Mumbai Ground', 'Jazz 427, Mumbai Ground, good afternoon. Cleared to Goa, runway 27, climb 6,000 feet, squawk 4271.', 'Cleared to Goa, runway 27, climb 6,000, squawk 4271. Jazz 427.'),
      { id: 'flaps', phase: 'Preflight', title: 'Set flaps 2', why: 'Flaps curve the wing so it lifts at a lower speed. Two notches for takeoff.', keys: [['V', 'Flaps down'], ['X', 'Flaps up']], say: 'Flaps two for takeoff, please.', done: () => a.flapIdx === 2, targets: all(T.flap(2)) },
      { id: 'lights', phase: 'Preflight', title: 'Exterior lights on', why: 'Landing lights and strobes go on before you enter a live runway.', keys: [['L', 'Lights']], done: () => a.lights, say: 'Lights on, and we’re ready.' },
      radio('cto', 'Preflight', 'Mumbai Tower', 'Jazz 427, wind 270 degrees 5 knots, runway 27, cleared for takeoff.', 'Runway 27, cleared for takeoff. Jazz 427.'),
      { id: 'park', phase: 'Takeoff', title: 'Release the parking brake', why: 'Nothing moves until this is off.', keys: [['P', 'Parking brake']], done: () => !a.parking },
      { id: 'power', phase: 'Takeoff', title: 'Full power', why: 'Hold until the levers reach the stop. The engines take a few seconds to spool.', keys: [['R', 'Hold for thrust']], say: 'Your aircraft. Set takeoff thrust.', done: () => a.throttle > 0.93, targets: all(T.thr(0.93, 1, '100%')) },
      { id: 'roll', phase: 'Takeoff', title: 'Keep the nose on the centreline', why: `Small taps left and right. At ${VR} knots you will raise the nose.`, keys: [['A', 'Left'], ['D', 'Right']], done: () => kt() >= VR - 2, targets: all(T.spd(() => VR, 3), () => ({ label: 'Centreline', now: `${Math.abs(toRunway({ cx: 0, cz: 0, heading: 270 } as never, a.pos.x, a.pos.z).across).toFixed(0)} m off`, goal: 'under 5 m', ok: Math.abs(a.pos.z) < 5 })) },
      { id: 'rotate', phase: 'Takeoff', title: 'Rotate: raise the nose', why: 'Hold back gently to about 10 degrees, then let go. She holds what you set.', keys: [['S', 'Hold, nose up']], done: () => !a.onGround && a.agl > 6, targets: all(T.nose(8, 12), T.spd(() => V2, 14)) },
      { id: 'gearup', phase: 'Takeoff', title: 'Gear up', why: 'We are climbing. Wheels are pure drag now.', keys: [['G', 'Landing gear']], say: 'Positive climb.', done: () => !a.gearDown, targets: all(T.gear(false), T.nose(8, 12)) },
      { id: 'climb1', phase: 'Climb', title: 'Climb through the gates', why: 'Steer the white marker onto the amber ring. Pull thrust back to about 85%.', keys: [['W S', 'Nose'], ['A D', 'Bank'], ['R F', 'Thrust']], done: () => ft() > 1500, targets: all(T.spd(() => spdAt(ap.s), 18), T.nose(7, 12)) },
      radio('dep', 'Climb', 'Mumbai Departure', 'Jazz 427, radar contact. Turn left on course, climb and maintain 6,000 feet.', 'Left on course, climbing 6,000. Jazz 427.'),
      { id: 'f1', phase: 'Climb', title: 'Flaps 1', why: 'Speed is building. Retract in stages so the wing never runs out of lift.', keys: [['X', 'Flaps up']], when: () => kt() > 172, done: () => a.flapIdx <= 1, targets: all(T.flap(1), T.spd(() => spdAt(ap.s), 20)) },
      { id: 'f0', phase: 'Climb', title: 'Flaps up, clean wing', why: 'Above 200 knots the clean wing carries us on its own.', keys: [['X', 'Flaps up']], when: () => kt() > 198, done: () => a.flapIdx === 0, targets: all(T.flap(0), T.spd(() => spdAt(ap.s), 20)) },
      { id: 'apon', phase: 'Climb', title: 'Autopilot, if you like', why: 'It flies the route and the speed. Keep hand-flying if you are enjoying it.', keys: [['Z', 'Autopilot']], when: () => ft() > 2800, say: 'Clean and climbing nicely. Autopilot is there if you want a break.', done: () => ap.on || this.stepT > 16 || ap.s > 24000, targets: all(T.spd(() => spdAt(ap.s), 15), T.alt(() => altAt(ap.s))) },
      { id: 'toc', phase: 'Climb', title: `Climb to ${CRUISE_FT.toLocaleString('en-IN')} feet`, why: 'Through the cloud layer and into clear air. Speed stays at 250 below 10,000 feet.', keys: [['C', 'Camera']], done: () => ft() > CRUISE_FT - 250 || ap.s > 30000, targets: all(T.alt(() => altAt(ap.s)), T.spd(() => spdAt(ap.s), 15)) },
      { id: 'cruise', phase: 'Cruise', title: 'Level at cruise', why: 'Look around: 4 visits the cabin, 3 is a window seat. The Konkan coast is on the left.', keys: [['N', 'Speed up time'], ['J', 'Skip to approach']], say: 'Cruise altitude. Seat belt sign is off. That’s the Konkan coast on the left.', enter: () => this.snd.chime(), done: () => ap.s > S_TOD - 2600, targets: all(T.alt(() => CRUISE_FT), T.spd(() => 250, 15)) },
      radio('des', 'Descent', 'Goa Approach', 'Jazz 427, Goa Approach, good evening. Descend 2,600 feet, expect ILS runway 08.', 'Descend 2,600, expecting runway 08. Jazz 427.'),
      { id: 'descend', phase: 'Descent', title: 'Start down', why: 'Thrust back to about 20%, nose just above the horizon. Lose 1,000 feet a minute.', keys: [['F', 'Less thrust'], ['W', 'Nose down']], when: () => ap.s > S_TOD - 400, say: 'Top of descent. Ease the power back.', done: near(24500), targets: all(T.alt(() => altAt(ap.s)), T.spd(() => spdAt(ap.s), 15), T.vs(-1050)) },
      { id: 'df1', phase: 'Descent', title: 'Flaps 1', why: 'First notch below 230 knots. It adds drag so we can slow down.', keys: [['V', 'Flaps down']], when: () => kt() < 228, say: 'Below two thirty. Flaps one.', done: () => a.flapIdx >= 1, targets: all(T.flap(1), T.spd(() => spdAt(ap.s), 15)) },
      radio('ils', 'Approach', 'Goa Approach', 'Jazz 427, turn left heading 080, cleared ILS runway 08. Contact Tower when established.', 'Left 080, cleared ILS 08. Jazz 427.', near(21500)),
      { id: 'df2', phase: 'Approach', title: 'Flaps 2, slow to 180', why: 'Level at 2,600 feet and turn left. The runway will slide into the windscreen.', keys: [['V', 'Flaps down'], ['A', 'Bank left']], when: () => kt() < 213 && near(19500)(), done: () => a.flapIdx >= 2, targets: all(T.flap(2), T.spd(() => spdAt(ap.s), 14), T.alt(() => altAt(ap.s))) },
      { id: 'gear', phase: 'Approach', title: 'Gear down', why: 'Three green lights means three wheels locked. The drag also helps us slow.', keys: [['G', 'Landing gear']], when: near(13600), say: 'Glideslope alive. Gear down.', done: () => a.gearDown, targets: all(T.gear(true), T.spd(() => spdAt(ap.s), 14)) },
      { id: 'full', phase: 'Approach', title: 'Flaps, stage by stage, to full', why: 'Under 200 for 3, under 180 for 5, under 165 for full.', keys: [['V', 'Flaps down']], when: near(12600), say: 'Gear is down, three green. Keep the flaps coming.', done: () => a.flapIdx === 5, targets: () => [{ label: 'Flaps', now: FLAPS[a.flapIdx].name, goal: a.flapIdx < 5 && kt() > FLAPS[a.flapIdx + 1].vfe ? `Below ${FLAPS[a.flapIdx + 1].vfe} kt first` : FLAPS[Math.min(5, a.flapIdx + 1)].name, ok: a.flapIdx === 5 }, T.spd(() => spdAt(ap.s), 12)(), T.alt(() => altAt(ap.s), 120)()] },
      { id: 'arm', phase: 'Approach', title: 'Arm the spoilers', why: 'They pop up at touchdown, press the jet onto its wheels and start the autobrake.', keys: [['B', 'Spoilers']], done: () => a.spoilerArmed, targets: () => [{ label: 'Spoilers', now: a.spoilerArmed ? 'Armed' : 'Stowed', goal: 'Armed', ok: a.spoilerArmed }] },
      radio('ctl', 'Landing', 'Goa Tower', 'Jazz 427, Goa Tower. Wind 080 degrees 4 knots, runway 08, cleared to land.', 'Cleared to land runway 08. Jazz 427.', near(8800)),
      { id: 'hands', phase: 'Landing', title: 'Take control', why: 'The autopilot does not land. Switch it off and fly the gates down.', keys: [['Z', 'Autopilot off']], done: () => !ap.on, say: 'Landing checklist complete. She’s all yours, Captain.' },
      { id: 'final', phase: 'Landing', title: 'Fly the gates to the runway', why: 'Two white and two red lights beside the runway: you are on the slope. More red, too low.', keys: [['W S', 'Nose'], ['A D', 'Bank'], ['R F', 'Thrust']], done: () => a.agl < 14 && near(1700)(), targets: all(T.spd(() => VAPP, 8), T.vs(-720), T.alt(() => altAt(ap.s), 70)) },
      { id: 'flare', phase: 'Landing', title: 'Thrust idle, raise the nose a little', why: 'Two or three degrees. Let her settle; do not push.', keys: [['F', 'Thrust idle'], ['S', 'Gently, nose up']], done: () => a.onGround, targets: all(T.nose(2, 5), T.thr(0, 0.06, 'Idle')) },
      { id: 'stop', phase: 'Landing', title: 'Reverse and brake', why: 'Keep her straight until we stop.', keys: [['F', 'Hold, reverse'], ['Space', 'Brakes'], ['A D', 'Steer']], done: () => a.onGround && a.gs < 1.6, targets: all(T.spd(() => 0, 5)) },
    ];
  }

  card(): Card {
    const s = this.step; if (!s) return { phase: 'Landing', title: 'Welcome to Goa', why: '', keys: [], targets: [] };
    if (this.waiting) { const k = this.a.ias / KT, ft = this.a.pos.y / FT, S = spdAt(this.ap.s), A = altAt(this.ap.s); const slow = k < S - 12, fast = k > S + 12; return { phase: s.phase, title: this.ap.on ? 'On course' : slow ? 'A little more speed' : fast ? 'Ease the speed back' : 'Hold it there', why: this.ap.on ? 'Autopilot has the route. Watch the numbers.' : 'Follow the amber ring. Next task coming up.', keys: this.ap.on ? [] : [['R F', 'Thrust'], ['W S', 'Nose']], targets: [{ label: 'Speed', now: `${Math.round(k)}`, goal: `${Math.round(S)} kt`, ok: !slow && !fast }, { label: 'Altitude', now: `${Math.round(ft / 10) * 10}`, goal: `${(Math.round(A / 50) * 50).toLocaleString('en-IN')} ft`, ok: Math.abs(ft - A) < 220 }] }; }
    return { phase: s.phase, title: s.title, why: s.why, keys: s.keys ?? [], targets: s.targets?.() ?? [] };
  }

  update(dt: number) {
    const a = this.a, ap = this.ap; this.t += dt; if (this.done || a.crashed) { this.warning = ''; return; }
    const s = this.step;
    if (s) {
      if (!this.started) {
        this.waiting = !(s.when?.() ?? true);
        // a step that is already satisfied needs no words
        if (!s.radio && s.done() && s.id !== 'stop') this.next();
        else if (!this.waiting) { this.started = true; this.stepT = 0; s.enter?.(); if (s.say) this.fo(s.say); if (s.radio) { this.acked = false; this.pending = { back: s.radio.back, t: 0 }; this.talk(s.radio.from, s.radio.text, 'atc'); } }
      } else { this.stepT += dt; if (this.pending && (this.pending.t += dt) > 15) { this.ack(); } if (s.done()) { this.snd.ui(); this.next(); } }
      if (!this.step) this.done = true;
    }
    this.callouts(); this.warnings(dt);
    // passengers
    const jerk = Math.max(0, Math.abs(a.nz - 1) - 0.34), bank = Math.max(0, Math.abs(a.phi / DEG) - 31); if (!a.onGround) this.comfort = clamp(this.comfort - (jerk * 5 + bank * 0.25) * dt, 0, 100); this.maxBank = Math.max(this.maxBank, Math.abs(a.phi / DEG));
  }
  private next() { this.i++; this.started = false; this.waiting = false; }

  private callouts() {
    const a = this.a, k = a.ias / KT;
    if (a.onGround && this.i < 12 && !a.touchdowns.length) { if (k > 80 && this.once('80')) this.fo('Eighty knots.'); if (k > V1 && this.once('v1')) this.fo('V one.'); if (k > VR - 2 && this.once('vr')) this.fo('Rotate.'); }
    if (this.ap.s > 36000 && this.step?.id === 'cruise') { if (this.once('cruise1')) this.talk('Mumbai Control', 'Jazz 427, traffic two o’clock, opposite direction, 2,000 feet above. Contact Goa Approach shortly. Safe flight.', 'atc'); }
    const ag = a.agl / FT, was = this.lastAgl; this.lastAgl = ag;
    if (!a.onGround && S_END - this.ap.s < 9000) for (const h of [1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10]) if (was > h && ag <= h && this.once('h' + h)) this.talk('Aircraft', h === 1000 ? 'One thousand.' : h === 500 ? 'Five hundred.' : h % 100 === 0 ? ['One', 'Two', 'Three', 'Four'][h / 100 - 1] + ' hundred.' : h === 20 && a.throttle > 0.1 ? 'Retard, retard.' : ['Ten.', 'Twenty.', 'Thirty.', 'Forty.', 'Fifty.'][h / 10 - 1], 'gpws');
  }
  private warnings(dt: number) {
    const a = this.a, k = a.ias / KT, d = S_END - this.ap.s; let w = '', voice = '';
    const vfe = FLAPS[a.flapIdx].vfe, vs = a.vs / FT * 60, ag = a.agl / FT; const loc = toRunway(GOA, a.pos.x, a.pos.z), over = Math.abs(loc.across) < 200 && Math.abs(loc.along) < GOA.length / 2 + 1500;
    if (!a.onGround && a.airborneFor > 6) {
      if (a.stall) { w = 'Stall: nose down, add power'; voice = 'Stall. Stall.'; }
      else if (ag < 1400 && vs < -1900) { w = 'Sink rate: pull up'; voice = 'Sink rate. Pull up.'; }
      else if (ag < 180 && !over && d > 2500 && (vs < -100 || a.airborneFor > 60)) { w = 'Too low: climb'; voice = 'Terrain. Pull up.'; }
      else if (Math.abs(a.phi / DEG) > 38) { w = 'Bank angle: roll level'; voice = 'Bank angle.'; }
      else if (ag < 750 && a.gearPos < 0.9 && d < 9000) { w = 'Gear is not down'; voice = 'Too low. Gear.'; }
      else if (k > vfe + 6) { w = a.flapIdx ? `Too fast for flaps ${FLAPS[a.flapIdx].name}: limit ${vfe} kt` : 'Overspeed: reduce thrust'; }
      else if (k < VAPP - 14 && ag > 30) { w = 'Speed low: add thrust'; voice = 'Airspeed low.'; }
      else if (d < 7000 && d > 1500 && a.pos.y / FT < altAt(this.ap.s) - 170) { w = 'Below the glideslope'; voice = 'Glideslope.'; }
      else if (Math.abs(this.ap.xte) > 3500) w = 'Off course: follow the amber line on the map';
      else if (d < -600 && ag > 150 && this.step?.id !== 'stop') w = 'Runway missed: press J to try the approach again';
    }
    this.warning = w; this.warnT.x = (this.warnT.x ?? 0) - dt; if (voice && this.warnT.x <= 0) { this.warnT.x = 3.4; this.snd.warn(); this.talk('Aircraft', voice, 'gpws'); }
  }
}
