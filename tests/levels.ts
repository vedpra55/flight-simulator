// Headless: a test pilot flies every level through the real flight model, director and scenarios.
// usage: npx tsx tests/levels.ts [level|all] [good|sloppy|coach] [-v]
import { Aircraft } from '../src/sim/aircraft';
import { Autopilot } from '../src/sim/autopilot';
import { DEG, DEST, FT, KT, S_END, spdAt, toRunway } from '../src/sim/layout';
import { Director } from '../src/director';
import { LEVELS, startLeg } from '../src/levels';

const arg = process.argv[2] ?? 'all', kinds = process.argv[3] ? [process.argv[3]] : ['good', 'sloppy', 'coach'], v = process.argv.includes('-v'); let fails = 0;
const quiet = { say() {}, ui() {}, warn() {}, alarm() {}, bang() {}, chime() {} };
for (const L of LEVELS) for (const kind of kinds) {
  if (arg !== 'all' && +arg !== L.n) continue;
  const a = new Aircraft(), ap = new Autopilot(), log: string[] = []; let t = 0, leg = 0, last = '', warn = '', wait = 0, prev = 0, tries = 0, gone = false; const heard: string[] = []; const warns: Record<string, number> = {}; const dt = 1 / 30, bad = kind === 'sloppy';
  const d = new Director(a, ap, quiet, () => {}, (k, a1, b) => log.push(`   ${t.toFixed(0)}s [${k}] ${a1}${b ? ' · ' + b : ''}`));
  startLeg(L, 0, a, ap); d.begin(L, 0);
  while (t < 900 && !a.crashed) {
    if (d.done) { if (leg + 1 < L.legs.length) { leg++; startLeg(L, leg, a, ap); d.begin(L, leg); } else break; }
    if (d.again) { if (++tries > 2) break; log.push(`   ${t.toFixed(0)}s MISSED, again`); startLeg(L, leg, a, ap); d.begin(L, leg); d.leg = leg; }
    const id = d.id, k = a.ias / KT; if (id !== last) { log.push(`${t.toFixed(0)}s ${id} s${(ap.s / 1000).toFixed(1)}/${(S_END / 1000).toFixed(1)} ${k.toFixed(0)}kt ${(a.pos.y / FT).toFixed(0)}ft thr${a.throttle.toFixed(2)}`); last = id; wait = bad ? 2.5 : 1; }
    const w = d.warning; if (w && w !== warn) log.push(`   ! ${w} at ${id} ${k.toFixed(0)}kt ${(a.agl / FT).toFixed(0)}ft`); warn = w; if (w) warns[w] = (warns[w] ?? 0) + dt;
    // hands
    const g = ap.guidance(a), eg = (g.gamma - a.gamma) / DEG, eb = (g.bank - a.phi) / DEG, gain = bad ? 0.5 : 1; let p = 0, r = 0, y = 0, th = 0; a.brake = 0; a.reverse = false;
    if (a.onGround && !a.touchdowns.length) { if (id !== 'start' && id !== 'flaps' && id !== 'park') th = 1; const off = -a.pos.z; r = Math.max(-1, Math.min(1, -off * 0.15 - (a.psi - 270 * DEG) * 6)); if (id === 'rotate') p = 1; if (a.failed[1]) y = -1; }
    else if (a.onGround) { a.throttle = 0; a.reverse = a.gs > 25 && !a.failed[0]; a.brake = 1; const q = toRunway(DEST, a.pos.x, a.pos.z), h = DEST.heading * DEG; let e = a.psi - h; e = Math.atan2(Math.sin(e), Math.cos(e)); r = Math.max(-1, Math.min(1, -q.across * 0.06 - e * 5)); }
    else {
      p = Math.max(-1, Math.min(1, eg * 0.5 * gain)); r = Math.max(-1, Math.min(1, eb * 0.12 * gain)); if (id === 'rotate' || (id === 'gearup' && a.agl < 60)) p = a.theta / DEG < 10 ? 1 : 0; if (id === 'swing') { y = -0.8; p = a.theta / DEG < 8 ? 0.6 : 0; }
      const want = L.fail === 'right' && a.failed[1] && ap.dist > 6500 ? 158 : spdAt(ap.s), acc = (k - prev) / dt, e = k - want + acc * 5; th = e < -2 ? 1 : e > 2 ? -1 : 0; if (['rotate', 'swing', 'gearup'].includes(id)) th = 1;
      if (d.shear > 0 && d.shear < 3 && !gone) { th = 1; p = a.theta / DEG < 13 ? 1 : 0; r = Math.max(-1, Math.min(1, -a.phi * 3)); }
      const fl = id.startsWith('flare'); if (fl) { th = -1; p = bad ? 0 : a.gamma / DEG < -1.8 ? 1 : 0; if (L.wx.kt > 15 && !bad && a.agl < 3.5) { let e2 = DEST.heading * DEG - a.psi; e2 = Math.atan2(Math.sin(e2), Math.cos(e2)); y = Math.max(-1, Math.min(1, e2 * 9)); r = Math.max(-1, Math.min(1, -a.phi * 4)); } }
      if (a.failed[0]) { th = 0; a.speedbrake = k > spdAt(ap.s) + (a.speedbrake ? 3 : 14) && a.agl > 40; }
    }
    // 'coach': on the approach, do only what Maya says, a third of a second late
    if (kind === 'coach') { if (d.coach?.text.startsWith('Go around')) d.again = true; heard.push(d.coach?.dir ?? ''); const c = heard.length > 10 ? heard.shift()! : ''; if (d.coach && !a.onGround) { p = c === 'up' ? 0.5 : c === 'down' ? -0.5 : 0; r = c === 'right' ? 0.45 : c === 'left' ? -0.45 : 0; y = 0; if (!a.dead) th = c === 'more' ? 1 : c === 'less' ? -1 : 0; if (a.dead) a.speedbrake = c === 'less' ? true : k > spdAt(ap.s) + 4 && a.speedbrake; } }
    prev = k; a.pitchIn = p; a.rollIn = r; a.yawIn = y; a.throttle = Math.max(0, Math.min(1, a.throttle + th * 0.52 * dt));
    if ((wait -= dt) < 0 && !d.waiting) {
      if (id === 'start') { a.engineOn = [true, true]; } else if (id === 'park') a.parking = false; else if (id === 'flaps') { a.flapIdx++; wait = .6; } else if (id === 'gearup') a.gearDown = false; else if (id === 'gear' || id === 'gear6') { a.gearDown = true; } else if (id === 'arm') a.spoilerArmed = true; else if (id === 'relight') d.relight();
      else if (/^flap|^full/.test(id) && d.mayFlap(1)) { a.flapIdx++; wait = 1; } if (['flap6'].includes(id)) a.spoilerArmed = true;
    }
    ap.update(a, dt); a.update(dt); d.update(dt); t += dt;
  }
  const td = a.touchdowns[0], ok = !a.crashed && !!td && a.gs < 2 && td.runway === DEST.name; if (!ok && kind !== 'sloppy') fails++;
  console.log(`${ok ? 'ok  ' : kind !== 'sloppy' ? 'FAIL' : 'lost'} level ${L.n} ${L.name}, ${kind}: ${t.toFixed(0)}s ${a.crashed ?? ''} ${td ? `${td.fpm.toFixed(0)}fpm ${td.kt.toFixed(0)}kt ${td.along.toFixed(0)}m off${td.across.toFixed(1)} crab${td.crab.toFixed(1)}` : 'no touchdown'} stop ${toRunway(DEST, a.pos.x, a.pos.z).along + 1724 | 0}m comfort ${d.comfort.toFixed(0)} missed ${tries} warns ${JSON.stringify(Object.fromEntries(Object.entries(warns).map(([k, x]) => [k.split('|')[0], +x.toFixed(1)])))}`);
  if (v || (!ok && kind !== 'sloppy')) console.log(log.join('\n'));
}
process.exit(fails ? 1 : 0);
