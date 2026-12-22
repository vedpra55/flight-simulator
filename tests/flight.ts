// Headless test pilot: flies Mumbai -> Goa through the same flight model the game uses.
import { Aircraft, FLAPS } from '../src/sim/aircraft';
import { Autopilot } from '../src/sim/autopilot';
import { GOA, TDZ, GLIDE, fromRunway, DEG, FT, KT, S_END, S_GS, VR } from '../src/sim/layout';

let fails = 0;
const final = (d: number) => { const p = fromRunway(GOA, -GOA.length / 2 + TDZ - d, 0); return [p.x, p.z, (GOA.elev + d * Math.tan(GLIDE)) / FT] as const; };
const check = (n: string, ok: boolean, v: unknown) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${n}: ${v}`); if (!ok) fails++; };
const dt = 1 / 60;

function fly(verbose: boolean) {
  const a = new Aircraft(), ap = new Autopilot();
  a.resetTakeoff(); ap.track(a, true); a.gust = 0.4;
  let t = 0; const sim = (sec: number, f?: () => void) => { for (let i = 0; i < sec / dt && !a.crashed; i++) { f?.(); ap.update(a, dt); a.update(dt); t += dt; } };
  a.engineOn = [true, true]; sim(12);
  check('engines idle', a.running, a.n1[0].toFixed(3));
  check('sits still', a.gs < 0.05 && Math.abs(a.theta) < 1 * DEG, `${a.gs.toFixed(3)} m/s, pitch ${(a.theta / DEG).toFixed(2)}`);
  a.flapIdx = 2; sim(5); a.parking = false; a.throttle = 1;
  const x0 = a.pos.x, t0 = t; while (a.ias / KT < VR && t < 200) sim(dt);
  check('roll to VR (m)', x0 - a.pos.x > 700 && x0 - a.pos.x < 2200, `${(x0 - a.pos.x).toFixed(0)} in ${(t - t0).toFixed(1)}s`);
  while (a.onGround && t < 200 && !a.crashed) { a.pitchIn = 1; sim(dt); }
  check('liftoff', !a.crashed && !a.tailstrike, `${(a.ias / KT).toFixed(0)}kt pitch ${(a.theta / DEG).toFixed(1)} at ${(x0 - a.pos.x).toFixed(0)}m tailstrike=${a.tailstrike}`);
  while (a.theta / DEG < 12 && t < 200) sim(dt); a.pitchIn = 0; sim(4);
  check('initial climb', a.vs > 6, `${(a.vs / FT * 60).toFixed(0)}fpm ${(a.ias / KT).toFixed(0)}kt pitch ${(a.theta / DEG).toFixed(1)}`);
  a.gearDown = false; sim(5); ap.engage(a);
  let maxXte = 0, maxAlt = 0, maxBank = 0, next = 0;
  while (!a.crashed && t < 1200 && !(a.touchdowns.length && a.gs < 5)) {
    const k = a.ias / KT;
    if (ap.s < S_END / 2) { if (k > 215) a.flapIdx = 0; else if (k > 185) a.flapIdx = Math.min(a.flapIdx, 1); }
    else { if (ap.dist < 22000) a.flapIdx = Math.max(a.flapIdx, k < 225 ? 1 : 0); if (ap.dist < 17000 && k < 200) a.flapIdx = Math.max(a.flapIdx, 2);
      if (ap.dist < 13000) a.gearDown = true; if (ap.dist < 11500 && k < 190) a.flapIdx = Math.max(a.flapIdx, 3); if (ap.dist < 10000 && k < 176) a.flapIdx = 4; if (ap.dist < 8800 && k < 162) a.flapIdx = 5; a.spoilerArmed = true; }
    ap.autoland = true; sim(dt);
    if (a.touchdowns.length) { ap.on = false; ap.athr = false; a.throttle = 0; a.reverse = a.gs > 30; a.brake = .5; }
    else if (ap.s > 9000) { maxXte = Math.max(maxXte, Math.abs(ap.xte)); maxAlt = Math.max(maxAlt, Math.abs(ap.targetAlt - a.pos.y)); maxBank = Math.max(maxBank, Math.abs(a.phi / DEG)); }
    if (verbose && t > next) { next = t + 30; console.log(`  t${t.toFixed(0)} s${(ap.s / 1000).toFixed(1)} ias${k.toFixed(0)}/${ap.targetSpd.toFixed(0)} alt${(a.pos.y / FT).toFixed(0)}/${(ap.targetAlt / FT).toFixed(0)} vs${(a.vs / FT * 60).toFixed(0)} thr${a.throttle.toFixed(2)} aoa${(a.alpha / DEG).toFixed(1)} pit${(a.theta / DEG).toFixed(1)} bank${(a.phi / DEG).toFixed(0)} xte${ap.xte.toFixed(0)} f${FLAPS[a.flapIdx].name}`); }
  }
  check('max cross-track after departure (m)', maxXte < 250, maxXte.toFixed(0));
  check('max altitude deviation (m)', maxAlt < 200, maxAlt.toFixed(0));
  check('no crash', !a.crashed, a.crashed);
  const td = a.touchdowns[0];
  check('touchdown', !!td && td.fpm < 350 && Math.abs(td.across) < 8 && td.runway === 'VOGO', JSON.stringify(td));
  check('stops on runway', a.gs < 5 && a.touchdowns.length > 0, `${t.toFixed(0)}s total, bounces ${a.touchdowns.length - 1}`);
}
function handsOff() {
  const a = new Aircraft(); a.resetAir(-12000, 27000, 7000, 175, 250); a.throttle = 0.42;
  const s = (sec: number) => { for (let i = 0; i < sec / dt; i++) a.update(dt); };
  s(20); check('hands-off level', Math.abs(a.vs) < 1 && Math.abs(a.phi) < 0.02, `vs ${a.vs.toFixed(2)} ias ${(a.ias / KT).toFixed(0)}`);
  a.rollIn = 1; s(1.4); a.rollIn = 0; s(1); const b = a.phi / DEG; s(8);
  check('holds bank', Math.abs(a.phi / DEG - b) < 3 && b > 15, `${b.toFixed(1)} -> ${(a.phi / DEG).toFixed(1)}, vs ${a.vs.toFixed(2)}`);
  a.rollIn = -1; let n = 0; while (a.phi > 0.03 && n++ < 600) a.update(dt); a.rollIn = 0; s(4); check('rolls level', Math.abs(a.phi / DEG) < 2, (a.phi / DEG).toFixed(1));
  a.pitchIn = 1; s(2); a.pitchIn = 0; s(3); check('pull up', a.gamma / DEG > 2 && a.gamma / DEG < 9, `gamma ${(a.gamma / DEG).toFixed(1)}`);
  a.throttle = 0; a.pitchIn = 1; s(60); check('stall protection', !a.crashed && Math.abs(a.phi) < 0.3, `ias ${(a.ias / KT).toFixed(0)} vs ${(a.stallSpeed).toFixed(0)} aoa ${(a.alpha / DEG).toFixed(1)} vs ${a.vs.toFixed(1)}`);
}
/** A sloppy human: late flare, off-centre. Easy mode should still survive this. */
function manualLanding() {
  for (const late of [9, 5, 0]) {
    const a = new Aircraft(), ap = new Autopilot();
    
    a.resetAir(...final(9000), 80, 145, -3, 4, true); ap.track(a, true); ap.engage(a); a.flapIdx = 5; a.gearDown = true; a.spoilerArmed = true;
    let t = 0;
    while (!a.crashed && !a.touchdowns.length && t < 400) {  if (a.agl < 120 && ap.on) { ap.disengage(a); ap.athr = false; a.throttle = 0.47; } if (a.agl < late) { a.pitchIn = 0.55; a.throttle = 0; } if (a.gamma > -0.012) a.pitchIn = 0; ap.update(a, dt); a.update(dt); t += dt; }
    const td = a.touchdowns[0];
    check(`manual, flare at ${late} m`, !a.crashed, `${a.crashed ?? ''} ${td ? td.fpm.toFixed(0) + 'fpm ' + td.along.toFixed(0) + 'm' : 'none'}`);
  }
}
console.log('route', (S_END / 1000).toFixed(1), 'km, GS at', ((S_END - S_GS) / 1000).toFixed(1));
fly(process.argv.includes('-v')); handsOff(); manualLanding();
process.exit(fails ? 1 : 0);
