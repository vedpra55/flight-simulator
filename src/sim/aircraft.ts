import { Quaternion, Vector3 } from 'three';
import { DEG, DEST, FT, KT, MUMBAI, fromRunway, toRunway } from './layout';
import { clamp, ground, isWater, lerp, onRunway, smooth } from './terrain';

// Six-degree-of-freedom model of an E190-class twin jet.
// Body axes: +x right wing, +y up, -z forward.

export const FLAPS = [
  { name: '0', cl: 0, cd: 0, max: 1.45, vfe: 320, deg: 0 },
  { name: '1', cl: 0.25, cd: 0.006, max: 1.75, vfe: 230, deg: 7 },
  { name: '2', cl: 0.5, cd: 0.013, max: 1.95, vfe: 215, deg: 12 },
  { name: '3', cl: 0.75, cd: 0.022, max: 2.15, vfe: 200, deg: 20 },
  { name: '5', cl: 1.0, cd: 0.034, max: 2.35, vfe: 180, deg: 27 },
  { name: 'FULL', cl: 1.25, cd: 0.048, max: 2.55, vfe: 165, deg: 37 },
];
const MASS = 43000, S = 92.5, G = 9.81;
const CL0 = 0.2, CLA = 5.2, CD0 = 0.022, K = 0.049;
const TMAX = 146000;
const IX = 2.0e6, IY = 2.4e6, IZ = 6.5e5;

interface Leg { p: Vector3; k: number; c: number; nose: boolean; comp: number; load: number; wheel: number }
export type CrashKind = 'water' | 'hard' | 'gearup' | 'wing' | 'terrain' | 'nose' | 'building';
export interface Touchdown { fpm: number; kt: number; pitch: number; bank: number; along: number; across: number; crab: number; g: number; runway: string | null }

const V = () => new Vector3();
const X = new Vector3(1, 0, 0);
const t1 = V(), t2 = V(), t3 = V(), t4 = V(), force = V(), torque = V();
const qi = new Quaternion(), dq = new Quaternion();

export class Aircraft {
  pos = V(); vel = V(); quat = new Quaternion(); omega = V();
  // pilot inputs, -1..1
  pitchIn = 0; rollIn = 0; yawIn = 0;
  throttle = 0; brake = 0; reverse = false; parking = true;
  flapIdx = 0; flapPos = 0; gearDown = true; gearPos = 1;
  spoilerArmed = false; speedbrake = false; spoilerPos = 0; autobrake = true;
  lights = false;
  engineOn = [false, false]; n1 = [0, 0]; failed = [false, false];
  /** Weather acting on the jet: rough air 0..1, extra vertical air (m/s, down negative), tyre grip 0..1. */
  turb = 0; downdraft = 0; grip = 1;
  /** What the pilot's hands have actually moved: big surfaces take time. */
  private pit = 0; private rol = 0; private yaw = 0; private asym = 0; private trim = 0;
  // autopilot commands override the stick when set
  ap: { gamma: number; bank: number } | null = null;

  legs: Leg[] = [
    { p: new Vector3(0, -3.25, -12.9), k: 1.1e5, c: 3.2e4, nose: true, comp: 0, load: 0, wheel: 0 },
    { p: new Vector3(-2.97, -3.25, 0.9), k: 6.3e5, c: 1.35e5, nose: false, comp: 0, load: 0, wheel: 0 },
    { p: new Vector3(2.97, -3.25, 0.9), k: 6.3e5, c: 1.35e5, nose: false, comp: 0, load: 0, wheel: 0 },
  ];
  body = [
    { p: new Vector3(0, -1.2, -16.5), kind: 'nose' as CrashKind },
    { p: new Vector3(0, -1.68, 0), kind: 'gearup' as CrashKind },
    { p: new Vector3(4.9, -2.45, -4.6), kind: 'gearup' as CrashKind },
    { p: new Vector3(-4.9, -2.45, -4.6), kind: 'gearup' as CrashKind },
    { p: new Vector3(14.3, 0.2, 3.6), kind: 'wing' as CrashKind },
    { p: new Vector3(-14.3, 0.2, 3.6), kind: 'wing' as CrashKind },
  ];
  wind = V();
  gust = 0;
  // derived
  ias = 0; tas = 0; alpha = 0; beta = 0; gamma = 0; theta = 0; phi = 0; psi = 0; nz = 1; agl = 0; vs = 0; gs = 0;
  onGround = true; airborneFor = 0; stall = false; gammaHold = 0; phiHold = 0; steer = 0;
  crashed: CrashKind | null = null;
  tailstrike = false;
  touchdowns: Touchdown[] = [];
  private time = 0;
  private hadPitch = false;
  /** Optional obstacle test supplied by the scenery. */
  hitTest: ((x: number, y: number, z: number) => boolean) | null = null;
  onTouch: ((t: Touchdown) => void) | null = null;

  resetTakeoff() {
    const p = fromRunway(MUMBAI, -MUMBAI.length / 2 + 95, 0);
    this.pos.set(p.x, MUMBAI.elev + 2.95, p.z);
    this.vel.set(0, 0, 0); this.setAttitude(MUMBAI.heading, 0, 0); this.omega.set(0, 0, 0);
    this.common();
    this.engineOn = [false, false]; this.n1 = [0, 0];
    this.throttle = 0; this.flapIdx = 0; this.flapPos = 0; this.gearDown = true; this.gearPos = 1;
    this.parking = true; this.spoilerArmed = false; this.lights = false; this.onGround = true;
  }
  /** Put the jet in stable flight. */
  resetAir(x: number, z: number, altFt: number, hdg: number, kt: number, gammaDeg = 0, flap = 0, gear = false) {
    this.common();
    const h = altFt * FT, tas = (kt * KT) / Math.sqrt(Math.exp(-h / 9000));
    this.pos.set(x, h, z);
    this.vel.set(Math.sin(hdg * DEG) * Math.cos(gammaDeg * DEG), Math.sin(gammaDeg * DEG), -Math.cos(hdg * DEG) * Math.cos(gammaDeg * DEG)).multiplyScalar(tas);
    const q = 0.5 * 1.225 * (kt * KT) ** 2;
    const a = ((MASS * G) / (q * S) - CL0 - FLAPS[flap].cl) / CLA;
    this.setAttitude(hdg, gammaDeg + a / DEG, 0); this.omega.set(0, 0, 0);
    this.engineOn = [true, true]; this.throttle = 0.4; this.n1 = [0.55, 0.55];
    this.flapIdx = flap; this.flapPos = flap; this.gearDown = gear; this.gearPos = gear ? 1 : 0;
    this.gammaHold = gammaDeg * DEG; this.gamma = this.gammaHold; this.onGround = false; this.airborneFor = 60;
    this.parking = false; this.lights = true; this.spoilerArmed = false;
    this.ias = kt * KT; this.tas = this.gs = tas; this.attitude(); this.alpha = a; this.agl = h - ground(x, z) - 2.95;
  }
  private common() {
    this.failed = [false, false]; this.turb = this.downdraft = 0; this.grip = 1; this.pit = this.rol = this.yaw = this.asym = this.trim = 0;
    this.crashed = null; this.tailstrike = false; this.touchdowns = []; this.ap = null;
    this.pitchIn = this.rollIn = this.yawIn = 0; this.brake = 0; this.reverse = false;
    this.speedbrake = false; this.spoilerPos = 0; this.phiHold = 0; this.gammaHold = 0; this.airborneFor = 0;
    this.legs.forEach(l => { l.comp = 0; l.load = 0; });
  }
  setAttitude(hdg: number, pitch: number, bank: number) {
    this.quat.setFromAxisAngle(t1.set(0, 1, 0), -hdg * DEG)
      .multiply(qi.setFromAxisAngle(X, pitch * DEG))
      .multiply(dq.setFromAxisAngle(t1.set(0, 0, -1), bank * DEG));
  }

  /** Checkpoints: everything needed to put the jet back exactly where it was. */
  save() {
    const { throttle, parking, flapIdx, flapPos, gearDown, gearPos, spoilerArmed, lights, gammaHold, phiHold, time, airborneFor } = this;
    return { v: [this.pos, this.vel, this.omega].map(q => q.toArray()), q: this.quat.toArray(), n1: [...this.n1], on: [...this.engineOn], failed: [...this.failed], turb: this.turb, grip: this.grip, k: { throttle, parking, flapIdx, flapPos, gearDown, gearPos, spoilerArmed, lights, gammaHold, phiHold, time, airborneFor } };
  }
  load(s: ReturnType<Aircraft['save']>) {
    this.common(); this.pos.fromArray(s.v[0]); this.vel.fromArray(s.v[1]); this.omega.fromArray(s.v[2]); this.quat.fromArray(s.q as [number, number, number, number]);
    this.n1 = [...s.n1]; this.engineOn = [...s.on]; this.failed = [...s.failed]; this.turb = s.turb; this.grip = s.grip; Object.assign(this, s.k); this.onGround = false; this.attitude();
  }

  update(dt: number) {
    const n = Math.max(1, Math.ceil(dt * 200));
    for (let i = 0; i < n && !this.crashed; i++) this.step(dt / n);
  }

  get thrustFrac() { return this.n1.reduce((a, n) => a + Math.max(0, (n - 0.2) / 0.8) ** 2, 0) / 2; }
  get dead() { return this.failed[0] && this.failed[1]; }
  get running() { return this.n1[0] > 0.22 && this.n1[1] > 0.22; }
  get stallSpeed() { const f = this.flapPos; return Math.sqrt((2 * MASS * G) / (1.225 * S * this.tab('max', f))) / KT; }

  private tab(k: 'cl' | 'cd' | 'max', f: number) {
    const i = Math.min(FLAPS.length - 2, Math.floor(f));
    return lerp(FLAPS[i][k], FLAPS[i + 1][k], f - i);
  }

  private step(dt: number) {
    this.time += dt;
    // ----- systems -----
    for (let e = 0; e < 2; e++) {
      const tgt = this.failed[e] ? 0.05 + 0.12 * smooth(60, 160, this.ias / KT) : this.engineOn[e] ? 0.24 + 0.76 * (this.reverse ? 0.62 : this.throttle) : 0;
      const n = this.n1[e];
      const rate = n < 0.235 ? 0.04 : n < 0.5 ? 0.085 : 0.17; // big fans spool slowly
      this.n1[e] += clamp(tgt - n, -rate * 1.2 * dt, rate * dt);
    }
    this.flapPos += clamp(this.flapIdx - this.flapPos, -0.45 * dt, 0.45 * dt);
    this.gearPos += clamp((this.gearDown ? 1 : 0) - this.gearPos, -0.16 * dt, 0.16 * dt);
    const idle = this.throttle < 0.08 || this.dead;
    // control surfaces lag the hands; with 43 tonnes behind them the jet leans into a turn, it does not snap
    this.pit += (this.pitchIn - this.pit) * Math.min(1, dt * 4.2); this.rol += (this.rollIn - this.rol) * Math.min(1, dt * 2.7); this.yaw += (this.yawIn - this.yaw) * Math.min(1, dt * 4);
    const groundSpoil = this.spoilerArmed && this.onGround && idle && (this.gs > 20 || this.spoilerPos > 0.5) && this.gs > 3;
    const spTgt = groundSpoil ? 1 : this.speedbrake && !this.onGround ? 0.5 : 0;
    this.spoilerPos += clamp(spTgt - this.spoilerPos, -2 * dt, 2.5 * dt);

    // ----- air data -----
    const h = this.pos.y;
    const rho = 1.225 * Math.exp(-h / 9000);
    const gustV = this.gust * smooth(3, 60, this.agl);
    const T = this.time;
    t1.copy(this.vel).sub(this.wind);
    t1.y -= gustV * (Math.sin(T * 1.7) * 0.6 + Math.sin(T * 3.1 + 1) * 0.4 + Math.sin(T * 0.63) * 0.6) + this.downdraft * smooth(8, 90, this.agl);
    const air = this.turb * smooth(2, 40, this.agl);
    t1.y -= air * 3.4 * (Math.sin(T * 2.3) * Math.sin(T * 0.41) + 0.6 * Math.sin(T * 5.3 + 2) + 0.35 * Math.sin(T * 9.7)); t1.x -= air * 2.6 * Math.sin(T * 1.13 + 1) ; t1.z -= air * 2.6 * Math.sin(T * 0.83);
    qi.copy(this.quat).invert();
    const vb = t2.copy(t1).applyQuaternion(qi);
    const speed = Math.max(vb.length(), 0.01);
    const q = 0.5 * rho * speed * speed;
    this.tas = speed; this.ias = Math.sqrt((2 * q) / 1.225);
    const fast = smooth(4, 20, speed);
    this.alpha = Math.atan2(-vb.y, -vb.z) * fast;
    this.beta = Math.asin(clamp(vb.x / speed, -1, 1)) * fast;
    this.attitude();
    this.gs = Math.hypot(this.vel.x, this.vel.z);
    this.gamma = Math.atan2(this.vel.y, Math.max(this.gs, 1)) * fast;
    this.vs = this.vel.y;
    const gh = ground(this.pos.x, this.pos.z);
    this.agl = h - gh - 2.95;

    // ----- aerodynamics -----
    const clf = this.tab('cl', this.flapPos), clmax = this.tab('max', this.flapPos);
    const aMax = (clmax - CL0 - clf) / CLA;
    let cl = CL0 + clf + CLA * this.alpha;
    this.stall = !this.onGround && this.alpha > aMax * 0.93;
    if (this.alpha > aMax) cl = clmax - (this.alpha - aMax) * 4;
    if (this.alpha < -0.2) cl = CL0 + clf - CLA * 0.2;
    const ge = clamp(1 - this.agl / 16, 0, 1);             // ground effect
    cl *= 1 + 0.06 * ge;
    cl -= this.spoilerPos * (this.onGround ? 1.1 : 0.28);
    const cd = CD0 + K * (1 - 0.35 * ge) * cl * cl + this.tab('cd', this.flapPos) + 0.019 * this.gearPos + 0.07 * this.spoilerPos + Math.abs(this.beta) * 0.15;
    const vhat = t3.copy(vb).divideScalar(speed);
    force.copy(vhat).multiplyScalar(-q * S * cd);
    force.addScaledVector(t4.crossVectors(X, vhat).normalize(), q * S * cl);
    force.x -= q * S * 0.95 * this.beta;
    const each = this.n1.map(n => Math.max(0, (n - 0.2) / 0.8) ** 2);
    const lapse = Math.pow(rho / 1.225, 0.75) * (1 - 0.22 * clamp(speed / 260, 0, 1));
    // uneven thrust yaws her, + = nose right. Rudder trim takes most of it out once you have had a while to fight it.
    const pull = ((each[0] - each[1]) / 2) * TMAX * lapse * 4.9 / IY, tr = this.failed[1] && !this.onGround && this.airborneFor > 9 ? pull * 0.85 : 0; this.trim += (tr - this.trim) * Math.min(1, dt / (Math.abs(tr) < Math.abs(this.trim) ? 0.9 : 4)); this.asym = pull - this.trim;
    const thr = this.thrustFrac * TMAX * Math.pow(rho / 1.225, 0.75) * (1 - 0.22 * clamp(speed / 260, 0, 1));
    force.z -= this.reverse && this.onGround ? -thr * 0.42 : thr;
    const aeroUp = force.y;

    // ----- flight control laws -----
    const cmd = this.control(q, clf, aMax, cl, dt);
    torque.set(0, 0, 0);

    // ----- wheels -----
    force.applyQuaternion(this.quat);
    let contact = 0;
    this.steer = lerp(this.steer, clamp(this.yawIn + (this.onGround ? this.rollIn : 0), -1, 1) * lerp(0.62, 0.035, smooth(4, 45, this.gs)), Math.min(1, dt * 6));
    let impact = 0;
    for (const leg of this.legs) {
      leg.load = 0;
      if (this.gearPos < 0.95) { leg.comp = 0; continue; }
      const r = t1.copy(leg.p).applyQuaternion(this.quat);
      const wx = this.pos.x + r.x, wy = this.pos.y + r.y, wz = this.pos.z + r.z;
      const pen = ground(wx, wz) - wy;
      if (pen <= 0) { leg.comp = 0; continue; }
      if (isWater(wx, wz)) return this.crash('water');
      const v = t2.copy(this.omega).applyQuaternion(this.quat).cross(r).add(this.vel);
      if (leg.comp === 0) impact = Math.max(impact, -v.y);
      leg.comp = pen;
      const N = Math.max(0, leg.k * pen * (1 + pen * 0.8) + leg.c * clamp(-v.y, -2.2, 3.2));
      leg.load = N; contact++;
      const st = leg.nose ? this.steer : 0;
      const wf = t3.set(Math.sin(st), 0, -Math.cos(st)).applyQuaternion(this.quat); wf.y = 0; wf.normalize();
      const vl = v.x * wf.x + v.z * wf.z, vr = -v.x * wf.z + v.z * wf.x;
      const paved = !!onRunway(wx, wz);
      let br = leg.nose ? 0 : Math.max(this.brake, this.parking ? 1 : 0);
      if (!leg.nose && this.autobrake && this.spoilerPos > 0.6 && this.onGround) br = Math.max(br, 0.55);
      const mu = (paved ? 0.016 : 0.07) * Math.min(1, Math.abs(vl)) + br * 0.42 * this.grip;
      const Fl = -clamp(vl * 0.8, -mu, mu) * N;
      const Fr = -clamp(vr * 0.55, -0.72 * (0.45 + 0.55 * this.grip), 0.72 * (0.45 + 0.55 * this.grip)) * N;
      leg.wheel += (vl / 0.5) * dt;
      const F = t4.set(wf.x * Fl - wf.z * Fr, N, wf.z * Fl + wf.x * Fr);
      force.add(F);
      torque.add(r.cross(F));
    }
    const was = this.onGround;
    this.onGround = contact > 0;
    if (this.onGround && !was && this.airborneFor > 3) {
      const rw = onRunway(this.pos.x, this.pos.z);
      const ref = !rw || rw.name === DEST.name ? DEST : rw, p = toRunway(ref, this.pos.x, this.pos.z);
      const td: Touchdown = { fpm: impact / FT * 60, kt: this.ias / KT, pitch: this.theta / DEG, bank: this.phi / DEG, along: p.along + ref.length / 2, across: p.across, crab: Math.atan2(Math.sin(this.psi - Math.atan2(this.vel.x, -this.vel.z)), Math.cos(this.psi - Math.atan2(this.vel.x, -this.vel.z))) / DEG, g: 1 + impact * 0.42, runway: rw?.name ?? null };
      this.touchdowns.push(td);
      if (impact > 6.2) return this.crash('hard');
      if (this.theta < -4 * DEG && impact > 2.2) return this.crash('nose');
      this.onTouch?.(td);
    }
    if (this.onGround && !was) this.airborneFor = 0;
    if (!this.onGround) this.airborneFor += dt;

    // ----- airframe contact -----
    for (const b of this.body) {
      const r = t1.copy(b.p).applyQuaternion(this.quat);
      const x = this.pos.x + r.x, y = this.pos.y + r.y, z = this.pos.z + r.z;
      if (b.kind === 'gearup' && this.gearPos > 0.9 && contact > 0 && Math.abs(this.vs) < 4) continue; // bumping over grass on the wheels
      if (y < ground(x, z) + 0.02) return this.crash(isWater(x, z) ? 'water' : Math.abs(this.vs) > 9 || (this.gearPos > 0.9 && b.kind === 'gearup') ? 'terrain' : b.kind);
      if (this.hitTest?.(x, y, z)) return this.crash('building');
    }
    if (this.onGround && this.theta > 11 * DEG) this.tailstrike = true;
    if (this.onGround && !onRunway(this.pos.x, this.pos.z) && this.gs > 62) return this.crash('terrain');

    // ----- integrate -----
    this.nz = lerp(this.nz, (contact ? force.y / (MASS * G) : aeroUp / (MASS * G)), Math.min(1, dt * 8));
    this.vel.addScaledVector(force, dt / MASS); this.vel.y -= G * dt;
    this.pos.addScaledVector(this.vel, dt);
    torque.applyQuaternion(qi);
    this.omega.x += (torque.x / IX + (cmd.x - this.omega.x) * cmd.gx) * dt;
    this.omega.y += (torque.y / IY + (cmd.y - this.omega.y) * cmd.gy) * dt;
    this.omega.z += (torque.z / IZ + (cmd.z - this.omega.z) * cmd.gz) * dt;
    const w = this.omega.length();
    if (w > 1e-7) this.quat.multiply(dq.setFromAxisAngle(t1.copy(this.omega).divideScalar(w), w * dt)).normalize();
  }

  /** Fly-by-wire: stick asks for load factor and roll rate; hands off, it holds flight path and bank. */
  private control(q: number, clf: number, aMax: number, cl: number, dt: number) {
    const V0 = Math.max(this.tas, 30);
    const auth = clamp(q / 2400, 0, 1.2);
    if (this.onGround && this.airborneFor === 0) {
      const kt = this.ias / KT;
      const a = smooth(92, 128, kt);
      this.gammaHold = 6 * DEG; this.phiHold = 0; this.hadPitch = true;
      let rate: number, gx: number;
      const up = this.ap ? 0 : this.pit;
      if (up > 0.05) { rate = (up * 4.6 * DEG) * smooth(10.8, 7.5, 0) + up * 4.6 * DEG * (1 - smooth(8.5, 10.6, this.theta / DEG)); gx = 5 * a; }
      else { rate = -2.6 * DEG; gx = 1.6 * smooth(40, 110, kt); if (this.theta < 0.3 * DEG) rate = 0; }
      // a dead engine drags the nose; rudder grows with speed
      const psid = this.yaw * 7.5 * DEG * smooth(35, 110, kt) + this.asym * 0.6;
      return { x: rate, y: -psid, z: 0, gx, gy: 0.9 * auth + (Math.abs(this.asym) > 0.005 ? 0.5 : 0), gz: 2.5 * auth };
    }
    // --- pitch ---
    let gdot: number;
    const lim = (0.75 * G) / V0;
    if (this.ap) {
      this.gammaHold = this.ap.gamma;
      gdot = clamp((this.gammaHold - this.gamma) * 0.7, -lim * 0.35, lim * 0.35);
    } else if (Math.abs(this.pitchIn) > 0.02 || Math.abs(this.pit) > 0.12) {
      gdot = this.pit * (this.pit > 0 ? 0.46 : 0.38) * (G / V0);
      if (this.theta > 18 * DEG) gdot = Math.min(gdot, 0);
      if (this.theta < -13 * DEG) gdot = Math.max(gdot, 0);
      this.hadPitch = true;
      this.gammaHold = this.gamma;
    } else {
      if (this.hadPitch) {
        // keep the nose where the pilot left it: hold the flight path that pitch gives at 1 g
        const trim = clamp(((MASS * G * Math.cos(this.gamma)) / Math.max(q * S, 1) / Math.max(0.6, Math.cos(this.phi)) - CL0 - clf) / CLA, -0.08, aMax * 0.9);
        const want = this.theta - trim;
        // near the ground keep the sink rate instead, so a flare is not undone
        this.gammaHold = clamp(lerp(this.gamma, want, smooth(8, 30, this.agl) || (this.gamma > 0 ? 1 : 0)), -14 * DEG, 15 * DEG);
        this.hadPitch = false;
      }
      gdot = clamp((this.gammaHold - this.gamma) * 0.8, -lim, lim);
    }
    // flare law: with idle thrust close to the ground she settles gently instead of floating down the runway
    if (!this.ap && this.gearPos > 0.9 && this.flapPos > 2.5 && this.agl < 14 && (this.throttle < 0.15 || this.dead)) {
      const want = -lerp(0.75, 1.5, smooth(1, 12, this.agl)) * DEG;
      if (this.gamma > want) { gdot = Math.min(gdot, clamp((want - this.gamma) * 1.1, -0.022, 0.022)); this.gammaHold = Math.min(this.gammaHold, want); }
    }
    const nreq = (Math.cos(this.gamma) + (gdot * V0) / G) / Math.max(0.5, Math.cos(this.phi));
    let aReq = ((nreq * MASS * G) / Math.max(q * S, 1) - CL0 - clf + this.spoilerPos * 0.28) / CLA;
    aReq = clamp(aReq, -0.09, aMax * 0.96);
    const thDot = gdot + 1.9 * (aReq - this.alpha);
    // --- roll ---
    let phiDot: number;
    if (this.ap) { this.phiHold = this.ap.bank; phiDot = clamp((this.phiHold - this.phi) * 1.1, -9 * DEG, 9 * DEG); }
    else if (Math.abs(this.rollIn) > 0.02 || Math.abs(this.rol) > 0.1) {
      phiDot = this.rol * 17 * DEG;
      const over = this.phi * Math.sign(this.rol);
      phiDot *= 1 - smooth(27 * DEG, 36 * DEG, over);
      this.phiHold = this.phi;
    } else {
      if (Math.abs(this.phiHold) < 4 * DEG) this.phiHold *= Math.exp(-dt * 1.2);
      phiDot = clamp((this.phiHold - this.phi) * 1.6, -15 * DEG, 15 * DEG);
    }
    // sideslip rolls the wings; rough air throws them about
    phiDot += -0.7 * this.beta + this.turb * smooth(4, 60, this.agl) * (Math.sin(this.time * 1.31) * Math.sin(this.time * 0.37 + 1) * 5.5 + Math.sin(this.time * 3.7) * 1.8) * DEG;
    // --- yaw: coordinate the turn, weathercock, rudder ---
    const psiDot = (G * Math.tan(clamp(this.phi, -1.2, 1.2))) / V0 + 1.1 * this.beta + this.yaw * (3.2 + 5.5 * smooth(60, 15, this.agl)) * DEG + this.asym * 0.42;
    const st = Math.sin(this.theta), ct = Math.cos(this.theta), sp = Math.sin(this.phi), cp = Math.cos(this.phi);
    const p = phiDot - psiDot * st, qq = thDot * cp + psiDot * ct * sp, r = -thDot * sp + psiDot * ct * cp;
    void cl;
    return { x: qq, y: -r, z: -p, gx: 4.4 * auth, gy: 2.6 * auth, gz: 3.4 * auth };
  }

  private attitude() {
    const f = t3.set(0, 0, -1).applyQuaternion(this.quat);
    this.theta = Math.asin(clamp(f.y, -1, 1));
    let hd = Math.atan2(f.x, -f.z); if (hd < 0) hd += Math.PI * 2;
    this.psi = hd;
    const r = t4.set(1, 0, 0).applyQuaternion(this.quat);
    const u = t3.set(0, 1, 0).applyQuaternion(this.quat);
    this.phi = Math.atan2(-r.y, u.y);
  }
  private crash(k: CrashKind) { this.crashed = k; }
}
