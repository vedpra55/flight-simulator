import { Aircraft } from './aircraft';
import { DEG, DEST, FT, KT, S_END, altAt, project, spdAt } from './layout';
import { clamp, lerp } from './terrain';

/** Route-following autopilot + autothrottle. Flies LNAV/VNAV and the ILS down to `minimums`; the landing is the pilot's. */
export class Autopilot {
  on = false;
  athr = false;
  autoland = false; // used by the automated test flight only
  idx = 0; s = 0; xte = 0; tx = -1; tz = 0;
  private integ = 0.4;
  targetSpd = 160;

  track(a: Aircraft, wide = false) {
    const p = project(a.pos.x, a.pos.z, this.idx, wide);
    this.idx = p.i; this.s = p.s; this.xte = p.xte; this.tx = p.tx; this.tz = p.tz;
  }
  get dist() { return S_END - this.s; }
  get targetAlt() { return altAt(this.s) * FT; }

  engage(a: Aircraft) { this.on = true; this.athr = true; this.integ = a.throttle; }
  hold(a: Aircraft) { this.integ = a.throttle; }
  disengage(a: Aircraft) { this.on = false; a.ap = null; a.phiHold = a.phi; a.gammaHold = a.gamma; }

  /** Guidance shared by the autopilot and the flight director. */
  guidance(a: Aircraft) {
    const L = a.p.look;
    const trk = Math.atan2(this.tx, -this.tz);
    const vtrk = Math.atan2(a.vel.x, -a.vel.z);
    const v = Math.max(a.gs, a.p.slowest);
    const intercept = clamp(-this.xte / (v * a.p.keen), -0.6, 0.6);
    let e = trk + intercept - vtrk;
    e = Math.atan2(Math.sin(e), Math.cos(e));
    // curvature feed-forward from the path a little ahead
    const p2 = project(a.pos.x + this.tx * L, a.pos.z + this.tz * L, this.idx + Math.round(L / 100));
    const dt = Math.atan2(Math.sin(Math.atan2(p2.tx, -p2.tz) - trk), Math.cos(Math.atan2(p2.tx, -p2.tz) - trk));
    const bank = clamp(Math.atan((v * v * dt) / L / 9.81) + e * 1.5, -27 * DEG, 27 * DEG);
    const tgt = this.targetAlt;
    const ahead = altAt(this.s + v * 4) * FT;
    const slope = (ahead - tgt) / (v * 4);
    const gamma = clamp(slope + (tgt - a.pos.y + a.p.bias * (this.dist < 13000 ? 1 : 0)) / (v * 7), -7 * DEG, 8.5 * DEG);
    return { bank, gamma };
  }

  update(a: Aircraft, dt: number) {
    this.track(a);
    if (this.on) {
      const g = this.guidance(a);
      if (this.autoland && a.pos.y - DEST.elev < (a.p.id === 'jet' ? 20 : 8) && this.dist < 1500) {
        g.gamma = lerp(-1.3 * DEG, -3 * DEG, clamp((a.agl - 1) / (a.p.settle * 0.7), 0, 1));
        if (a.agl < a.p.settle / 2) { a.throttle = 0; this.athr = false; }
        g.bank = clamp(g.bank, -3 * DEG, 3 * DEG);
      }
      a.ap = a.onGround ? null : g;
    } else a.ap = null;
    if (this.athr) this.throttle(a, dt);
  }
  throttle(a: Aircraft, dt: number) {
    this.targetSpd = spdAt(this.s);
    const e = this.targetSpd * KT - a.ias;
    const accel = (this.spdRate = lerp(this.spdRate, (a.ias - this.last) / dt, Math.min(1, dt * 2)));
    this.last = a.ias;
    this.integ = clamp(this.integ + (e * 0.012 - accel * 0.05) * dt * 1.6, 0, 0.92);
    const t = clamp(this.integ + e * 0.045 - accel * 0.12, 0, 0.95);
    a.throttle += clamp(t - a.throttle, -0.3 * dt, 0.3 * dt);
  }
  private last = 0;
  private spdRate = 0;
}
