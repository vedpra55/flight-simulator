import type { Aircraft } from './sim/aircraft';
import { KT } from './sim/layout';
import { clamp, smooth } from './sim/terrain';

export type Voice = 'atc' | 'fo' | 'gpws' | 'crew' | 'you';

/** Everything is synthesised: no audio files. */
export class Sound {
  ctx: AudioContext | null = null; volume = 0.8; voices = true;
  private master!: GainNode; private world!: GainNode; private lp!: BiquadFilterNode; private musicBus!: GainNode; private noise!: AudioBuffer;
  private n: Record<string, { g: GainNode; f?: BiquadFilterNode; o?: OscillatorNode; o2?: OscillatorNode }> = {};
  private lump!: OscillatorNode; private cough = 1; private coughT = 0; private seat: 'in' | 'out' | 'cabin' = 'in'; private musicOn = false; private nextBeat = 0; private beat = 0; private timer = 0; private stallT = 0; private seam = 0; private wipe = 0; private creak = 2; private drip = 0; /** 0 dry, 1 heavy */ rain = 0;

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = (this.ctx = new AudioContext()); this.master = C.createGain(); this.master.gain.value = this.volume;
    const cmp = C.createDynamicsCompressor(); cmp.threshold.value = -14; cmp.ratio.value = 5; this.master.connect(cmp).connect(C.destination);
    this.lp = C.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 1200; this.world = C.createGain(); this.world.connect(this.lp).connect(this.master);
    this.musicBus = C.createGain(); this.musicBus.gain.value = 0; this.musicBus.connect(this.master);
    const len = C.sampleRate * 4; this.noise = C.createBuffer(1, len, C.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const nz = (name: string, type: BiquadFilterType, f: number, q: number) => { const s = C.createBufferSource(); s.buffer = this.noise; s.loop = true; const fl = C.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = C.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.world); s.start(0, Math.random() * 3); this.n[name] = { g, f: fl }; };
    nz('roar', 'lowpass', 300, 0.6); nz('hiss', 'bandpass', 2200, 0.5); nz('wind', 'bandpass', 700, 0.4); nz('rumble', 'lowpass', 90, 1.2); nz('gear', 'bandpass', 260, 0.7); nz('rev', 'bandpass', 480, 0.6); nz('sub', 'lowpass', 62, 0.9); nz('body', 'bandpass', 118, 1.1); nz('rain', 'highpass', 2600, 0.4); nz('drum', 'bandpass', 520, 0.6);
    const osc = (name: string, type: OscillatorType, det: number) => { const o = C.createOscillator(), o2 = C.createOscillator(), g = C.createGain(); o.type = o2.type = type; o2.detune.value = det; g.gain.value = 0; o.connect(g); o2.connect(g); g.connect(this.world); o.start(); o2.start(); this.n[name] = { g, o, o2 }; };
    osc('whine', 'triangle', 9); osc('buzz', 'sawtooth', -7); osc('motor', 'sawtooth', 12); osc('drone', 'sawtooth', 0); osc('drone2', 'triangle', 0);
    // propeller: exhaust pulses, blade beat, and a slow lump that says there are only a few cylinders
    { const g = C.createGain(), f = C.createBiquadFilter(), o = C.createOscillator(), o2 = C.createOscillator(), h = C.createGain(); f.type = 'lowpass'; f.Q.value = 0.9; o.type = 'sawtooth'; o2.type = 'square'; h.gain.value = 0.35; g.gain.value = 0; const am = C.createGain(), l = C.createOscillator(), lg = C.createGain(); lg.gain.value = 0.32; l.connect(lg).connect(am.gain); o.connect(am); o2.connect(h).connect(am); am.connect(f).connect(g).connect(this.world); o.start(); o2.start(); l.start(); this.n.prop = { g, f, o, o2 }; this.lump = l; } nz('air', 'bandpass', 420, 0.5);
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  setSeat(s: 'in' | 'out' | 'cabin') { this.seat = s; }
  duck(paused: boolean) { if (this.ctx) this.world.gain.setTargetAtTime(paused ? 0 : 1, this.ctx.currentTime, 0.1); }

  update(a: Aircraft, dt: number, dist: number) {
    if (!this.ctx) return; const t = this.ctx.currentTime, set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k);
    const small = a.p.id === 'prop', pn = a.n1[0], n = small ? 0 : (a.n1[0] + a.n1[1]) / 2, dead = a.crashed ? 0 : 1, out = this.seat === 'out', q = clamp(a.ias / ((small ? 150 : 250) * KT), 0, 1.4), far = out ? clamp(40 / Math.max(40, dist), 0.05, 1) : 1;
    set(this.lp.frequency, out ? 9000 * (0.25 + 0.75 * far) : this.seat === 'cabin' ? 900 : 1700, 0.15);
    set(this.n.roar.g.gain, dead * far * (n ** 2.4) * (out ? 1.25 : 0.62)); set(this.n.roar.f!.frequency, 140 + n * 620);
    set(this.n.hiss.g.gain, dead * far * (n ** 2) * (out ? 0.26 : 0.09)); set(this.n.hiss.f!.frequency, 900 + n * 2800);
    set(this.n.whine.g.gain, dead * far * smooth(0.02, 0.3, n) * (out ? 0.055 : 0.03)); set(this.n.whine.o!.frequency, 60 + n * 1750); set(this.n.whine.o2!.frequency, 62 + n * 1750);
    set(this.n.buzz.g.gain, dead * far * smooth(0.6, 1, n) * (out ? 0.05 : 0.045)); set(this.n.buzz.o!.frequency, 40 + n * 88); set(this.n.buzz.o2!.frequency, 40 + n * 88);
    { const run = small && dead ? smooth(0.03, 0.2, pn) : 0, hz = (650 + pn * 1950) / 60 * 2; this.coughT -= dt; if (this.coughT < 0) { this.coughT = 0.05 + Math.random() * 0.12; this.cough = a.power < 1 ? 0.3 + Math.random() * 0.8 : 0.94 + Math.random() * 0.1; } const f = far * run * this.cough, p = this.n.prop; set(p.g.gain, f * (0.16 + pn * 0.3) * (out ? 0.8 : 0.62), 0.03); set(p.f!.frequency, (out ? 520 : 300) + pn * (out ? 1500 : 620)); set(p.o!.frequency, hz * (0.97 + this.cough * 0.03)); set(p.o2!.frequency, hz / 2); set(this.lump.frequency, hz / 4); set(this.n.air.g.gain, f * pn * (out ? 0.5 : 0.36)); set(this.n.air.f!.frequency, 260 + pn * 420); }
    // the weight of the thing: sub-bass thrust, airframe body tone, and two engines drifting in and out of beat
    const load = n ** 1.5, inn = out ? 0.8 : 1; set(this.n.sub.g.gain, dead * far * load * 3.4 * inn); set(this.n.sub.f!.frequency, 44 + n * 38); set(this.n.body.g.gain, dead * far * (load * 1.5 + q * 0.4) * inn); set(this.n.body.f!.frequency, 82 + n * 70);
    a.n1.forEach((e0, i) => { const e = small ? 0 : e0, d = i ? this.n.drone2 : this.n.drone; set(d.g.gain, dead * far * smooth(0.12, 0.7, e) * (i ? 0.16 : 0.05)); set(d.o!.frequency, 27 + e * 47); set(d.o2!.frequency, (27 + e * 47) * 2.004 + i * 0.9); });
    const rn = this.rain * dead; set(this.n.rain.g.gain, rn * (out ? 0.05 : 0.055 + q * 0.09)); set(this.n.drum.g.gain, rn * (out ? 0.05 : 0.13 + q * 0.2) * (0.75 + Math.random() * 0.5)); 
    if (rn && !out) { this.wipe += dt; const T = 1.15 - 0.25 * this.rain; if (this.wipe > T / 2) { this.wipe -= T / 2; if (this.seat === 'in') { this.hit(0.3, 620, 0.10, 'bandpass', 1.4); this.hit(0.05, 210, 0.22, 'lowpass', 0.7, 0.3); } } this.drip -= dt; if (this.drip < 0) { this.drip = 0.03 + Math.random() * 0.09; this.hit(0.02, 2400 + Math.random() * 3200, 0.07 * rn, 'bandpass', 2); } }
    if (a.onGround && dead && a.gs > 4) { this.seam += a.gs * dt; if (this.seam > 15) { this.seam = 0; const v = clamp(a.gs / 70, 0.15, 1) * (out ? 0.25 * far : 0.6); this.hit(0.12, 95, v); this.hit(0.1, 85, v * 0.8, 'lowpass', 0.7, clamp(14 / a.gs, 0.05, 0.5)); } }
    this.creak -= dt * (0.4 + a.turb * 2.5 + Math.abs(a.downdraft) * 0.4 + Math.abs(a.nz - 1) * 4); if (this.creak < 0 && dead) { this.creak = 0.7 + Math.random() * 2.2; if (!out && !a.onGround) { this.hit(0.06, 300 + Math.random() * 500, 0.12, 'bandpass', 4); this.hit(0.16, 90, 0.4); } }
    set(this.n.wind.g.gain, dead * q * q * (out ? 0.16 : 0.42)); set(this.n.wind.f!.frequency, 380 + q * 800);
    set(this.n.gear.g.gain, small ? 0 : dead * a.gearPos * (a.onGround ? 0 : 1) * q * 0.75 + dead * a.spoilerPos * q * 0.6);
    set(this.n.rumble.g.gain, dead * (a.onGround ? clamp(a.gs / 60, 0, 1) : 0) * 2.2 * (0.8 + Math.random() * 0.4)); set(this.n.rumble.f!.frequency, 50 + a.gs * 1.3);
    set(this.n.rev.g.gain, dead * (a.reverse && a.onGround ? 0.95 * n : 0));
    const mv = Math.abs(a.flapPos - a.flapIdx) > 0.02 || (a.gearPos > 0.02 && a.gearPos < 0.98); set(this.n.motor.g.gain, mv && dead ? (out ? 0.01 : 0.03) : 0, 0.05); set(this.n.motor.o!.frequency, 185 + (a.gearPos % 1) * 40); set(this.n.motor.o2!.frequency, 371);
    this.stallT -= dt; if (a.stall && dead && this.stallT < 0) { this.stallT = 0.055; this.hit(0.045, 170, 0.75); this.burst(0.03, 82, 0.3, 'square'); }
    if (this.musicOn) this.sequence();
  }
  // ---------- one-shots ----------
  private burst(len: number, f: number, v: number, type: OscillatorType, f2 = f, bus?: AudioNode) { const C = this.ctx; if (!C) return; const o = C.createOscillator(), g = C.createGain(), t = C.currentTime; o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + len); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(bus ?? this.master); o.start(t); o.stop(t + len + 0.02); }
  private hit(len: number, f: number, v: number, type: BiquadFilterType = 'lowpass', q = 0.7, delay = 0, bus?: AudioNode) { const C = this.ctx; if (!C) return; const s = C.createBufferSource(), fl = C.createBiquadFilter(), g = C.createGain(), t = C.currentTime + delay; s.buffer = this.noise; s.loop = len > 0.9; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(fl).connect(g).connect(bus ?? this.master); s.start(t, Math.random() * 3, len + 0.05); }
  click() { this.hit(0.03, 2600, 0.35, 'bandpass', 1.5); this.burst(0.03, 190, 0.12, 'square', 120); }
  ui() { this.burst(0.09, 660, 0.06, 'sine', 990); }
  chime() { this.burst(1.1, 784, 0.13, 'sine'); setTimeout(() => this.burst(1.5, 622, 0.13, 'sine'), 380); }
  gate() { this.burst(0.35, 1318, 0.045, 'sine'); setTimeout(() => this.burst(0.5, 1975, 0.04, 'sine'), 70); }
  warn() { this.burst(0.16, 880, 0.12, 'square', 860); setTimeout(() => this.burst(0.2, 660, 0.12, 'square', 650), 170); }
  good() { this.burst(0.16, 880, 0.09, 'sine'); setTimeout(() => this.burst(0.34, 1318, 0.1, 'sine'), 90); }
  bad() { this.burst(0.2, 233, 0.16, 'square', 208); setTimeout(() => this.burst(0.3, 185, 0.16, 'square', 165), 150); }
  star(i: number) { this.burst(0.7, [784, 988, 1318][i], 0.14, 'sine'); this.burst(0.5, [1568, 1976, 2637][i], 0.04, 'sine'); }
  alarm() { for (let i = 0; i < 6; i++) setTimeout(() => this.burst(0.17, i % 2 ? 760 : 1010, 0.11, 'square'), i * 190); }
  bang() { this.hit(1.1, 160, 2.2); this.hit(0.35, 900, 0.8); this.burst(0.7, 80, 0.8, 'sine', 24); }
  apDisc() { for (let i = 0; i < 3; i++) setTimeout(() => this.burst(0.11, i % 2 ? 700 : 1000, 0.09, 'square'), i * 120); }
  thunk() { this.hit(0.35, 130, 1.1); this.burst(0.2, 70, 0.4, 'sine', 40); }
  touchdown(k: number) { this.hit(0.55, 110, 0.8 + k); this.burst(0.3, 62, 0.5 + k * 0.4, 'sine', 30); this.hit(0.42, 1900, 0.28, 'bandpass', 2.5, 0.02); this.hit(0.5, 1500, 0.2, 'bandpass', 3, 0.12); }
  boom() { this.hit(3.6, 240, 2.6); this.hit(1.2, 1300, 1.0); this.burst(1.6, 90, 1.2, 'sine', 22); for (let i = 0; i < 9; i++) this.hit(0.25 + Math.random() * 0.4, 500 + Math.random() * 2500, 0.4, 'bandpass', 1.5, 0.25 + Math.random() * 1.8); }
  thunder(k: number) { this.hit(4.5, 95, 1.7 * k, 'lowpass', 0.8, (1 - k) * 2.4); this.hit(2.2, 380, 0.6 * k, 'lowpass', 0.6, (1 - k) * 2.4); }
  splash() { this.hit(3, 900, 1.8, 'bandpass', 0.4); this.hit(2.2, 160, 1.8); }
  applause() { for (let i = 0; i < 520; i++) { const t = Math.random() * 5; if (Math.random() > Math.min(1, t * 2) * Math.min(1, (5 - t) * 0.5)) continue; this.hit(0.028, 900 + Math.random() * 1700, 0.10 + Math.random() * 0.1, 'bandpass', 1.6, t); } }
  static(len = 0.12) { this.hit(len, 2300, 0.12, 'bandpass', 0.8); }

  // ---------- speech ----------
  say(text: string, who: Voice) {
    if (who === 'atc' || who === 'you') this.static();
    if (!this.voices || typeof speechSynthesis === 'undefined' || this.volume < 0.02) return;
    try {
      const u = new SpeechSynthesisUtterance(speakable(text)), vs = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)), pick = (re: RegExp, lang: RegExp) => vs.find(v => lang.test(v.lang) && re.test(v.name)) ?? vs.find(v => lang.test(v.lang)) ?? vs.find(v => re.test(v.name)) ?? vs[0];
      const IN = /en[-_]IN/i, GB = /en[-_]GB/i;
      if (who === 'atc') { u.voice = pick(/ravi|rishi|prabhat|male/i, IN) ?? null; u.rate = 1.12; u.pitch = 0.88; } else if (who === 'fo') { u.voice = pick(/heera|neerja|veena|female|isha/i, IN) ?? null; u.rate = 1.08; u.pitch = 1.12; } else if (who === 'gpws') { u.voice = pick(/male|daniel|george/i, GB) ?? null; u.rate = 1.15; u.pitch = 0.6; } else if (who === 'you') { u.voice = pick(/daniel|google uk english male|male/i, GB) ?? null; u.rate = 1.15; } else { u.voice = pick(/heera|neerja|female/i, IN) ?? null; }
      u.volume = Math.min(1, this.volume * 1.15); if (who === 'gpws') speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch { /* speech is optional */ }
  }
  hush() { try { speechSynthesis.cancel(); } catch { /* optional */ } }

  // ---------- procedural jazz trio ----------
  music(on: boolean, level = 0.32) { if (!this.ctx) return; if (on && !this.musicOn) { this.nextBeat = this.ctx.currentTime + 0.15; } this.musicOn = on || this.musicBus.gain.value > 0.01; this.musicBus.gain.setTargetAtTime(on ? level : 0, this.ctx.currentTime, on ? 0.5 : 0.9); clearTimeout(this.timer); if (!on) this.timer = window.setTimeout(() => (this.musicOn = false), 4000); }
  private tone(t: number, midi: number, len: number, v: number, kind: 'ep' | 'bass' | 'lead') {
    const C = this.ctx!, f = 440 * 2 ** ((midi - 69) / 12), g = C.createGain(), o = C.createOscillator(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0006, t + len);
    if (kind === 'bass') { o.type = 'triangle'; o.frequency.value = f; const l = C.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = 520; o.connect(l).connect(g); }
    else { o.type = 'sine'; o.frequency.value = f; const m = C.createOscillator(), mg = C.createGain(); m.frequency.value = f * (kind === 'lead' ? 1 : 2); mg.gain.setValueAtTime(f * (kind === 'lead' ? 1.1 : 0.7), t); mg.gain.exponentialRampToValueAtTime(1, t + len * 0.7); m.connect(mg).connect(o.frequency); m.start(t); m.stop(t + len); o.connect(g); }
    g.connect(this.musicBus); o.start(t); o.stop(t + len + 0.02);
  }
  private sequence() {
    const C = this.ctx!; const B = 60 / 104;
    // ii–V–I–vi in F, with rootless voicings
    const ch = [[43, [58, 62, 65, 69]], [36, [58, 62, 64, 69]], [41, [57, 60, 64, 67]], [38, [57, 60, 65, 66]], [43, [58, 62, 65, 69]], [36, [58, 61, 64, 68]], [41, [57, 60, 64, 67]], [41, [57, 60, 63, 67]]] as const;
    const scale = [65, 67, 69, 70, 72, 74, 76, 77, 79, 81];
    while (this.nextBeat < C.currentTime + 0.25) {
      const t = this.nextBeat, b = this.beat, bar = (b >> 2) % 8, q = b % 4, [root, v] = ch[bar], next = ch[(bar + 1) % 8][0], sw = B * 0.66;
      this.tone(t, q === 0 ? root : q === 1 ? root + 7 - (root > 40 ? 12 : 0) + 0 : q === 2 ? root + (bar === 1 || bar === 5 ? 4 : 3) : next + (Math.random() < 0.5 ? 1 : -1), B * 0.95, 0.5, 'bass');
      if (q === 0) v.forEach(m => this.tone(t, m, B * 1.6, 0.085, 'ep')); if (q === 1 && Math.random() < 0.75) v.forEach(m => this.tone(t + sw, m, B * 0.8, 0.07, 'ep'));
      this.hit(0.07, 7800, q % 2 ? 0.1 : 0.05, 'highpass', 0.7, t - C.currentTime, this.musicBus); if (q % 2) this.hit(0.05, 9000, 0.05, 'highpass', 0.7, t + sw - C.currentTime, this.musicBus); this.hit(B * 0.8, 3600, 0.03, 'bandpass', 0.5, t - C.currentTime, this.musicBus);
      if ((bar % 4 !== 3 || q < 2) && Math.random() < 0.62) { this.lead = clamp(this.lead + Math.round((Math.random() - 0.5) * 4.6), 0, 9); this.tone(t + (Math.random() < 0.5 ? 0 : sw), scale[this.lead], B * (0.6 + Math.random()), 0.12, 'lead'); }
      this.nextBeat += B; this.beat++;
    }
  }
  private lead = 4;
}

const DIG = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
/** Aviation reading of figures: "427" → "four two seven", "6,000" → "six thousand". */
export const speakable = (s: string) => s.replace(/(\d+),(\d{3})/g, (_, a, b) => `${a} thousand${+b ? ' ' + +b / 100 + ' hundred' : ''}`).replace(/\b\d{3,4}\b/g, m => [...m].map(d => DIG[+d]).join(' ')).replace(/\b0\d\b/g, m => [...m].map(d => DIG[+d]).join(' ')).replace(/\bkt\b/g, 'knots').replace(/\bILS\b/g, 'I L S');
