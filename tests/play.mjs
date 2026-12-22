// Plays the built game start to finish with key presses only, the way a person would.
// usage: node tests/play.mjs full|hand|sloppy
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const kind = process.argv[2] ?? 'full';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }); let bad = 0;
p.on('pageerror', e => { bad++; console.log('PAGEERR', e.message); }); p.on('console', m => m.type() === 'error' && (bad++, console.log(m.text().slice(0, 300))));
await p.addInitScript(() => { window.requestAnimationFrame = () => 0; try { localStorage.setItem('goa-bound', '{"q":"low","voice":false}'); } catch {} });
await p.goto('file://' + process.cwd() + '/dist/index.html'); await p.waitForFunction(() => window.game, null, { timeout: 60000, polling: 200 });
const r = await p.evaluate(kind => {
  const g = window.game, { a, ap, dir } = g, log = [], held = new Set(), D = 57.29578; let t = 0, lastStep = '', n = 0;
  const ev = (ty, k) => window.dispatchEvent(new KeyboardEvent(ty, { key: k })); const hold = (k, on) => { if (on && !held.has(k)) { ev('keydown', k); held.add(k); } else if (!on && held.has(k)) { ev('keyup', k); held.delete(k); } }; const tap = k => { ev('keydown', k); ev('keyup', k); };
  document.querySelector('[data-do=start]').click(); let wait = 0, warns = {}, warped = false;
  while (n++ < 40000 && g.mode !== 'end') {
    g.frame(1 / 30, false); t += 1 / 30; const s = dir.step?.id ?? '-', kt = a.ias / .514444; if (dir.warning) { if (!warns[dir.warning]) log.push(`! ${dir.warning} at ${s}, ${(a.agl / .3048).toFixed(0)}ft above ground, s ${ap.s | 0}`); warns[dir.warning] = (warns[dir.warning] ?? 0) + 1; }
    if (s !== lastStep) { log.push(`${t.toFixed(0)}s ${s} (${kt.toFixed(0)}kt ${(a.pos.y / .3048).toFixed(0)}ft)`); lastStep = s; wait = 0.8; } if (g.mode !== 'fly') continue;
    if ((wait -= 1 / 30) > 0) continue;
    // discrete tasks: do what the card says once it is showing
    if (!dir.waiting) { const press = { start: 'i', clr: 'Enter', cto: 'Enter', dep: 'Enter', des: 'Enter', ils: 'Enter', ctl: 'Enter', lights: 'l', park: 'p', gearup: 'g', gear: 'g', arm: 'b', f1: 'x', f0: 'x', df1: 'v', df2: 'v', flaps: 'v', apon: kind === 'full' ? 'z' : null, hands: 'z' }[s]; if (press && !(s === 'start' && a.engineOn[0])) { tap(press); wait = 1.2; } if (s === 'full') { const v = [0, 230, 215, 200, 180, 165][a.flapIdx + 1]; if (kt < v) { tap('v'); wait = 2; } } if (s === 'cruise' && kind === 'full' && !warped && ap.on) { warped = true; tap('n'); } }
    // continuous flying from the on-screen cues
    const man = !ap.on, onG = a.onGround; if (onG && !a.touchdowns.length) { hold('r', s === 'power'); hold('s', s === 'rotate'); hold('a', a.pos.z < -0.6 && a.gs > 5 ? false : a.pos.z > .6); hold('d', false); continue; }
    if (onG) { hold('f', a.gs > 25); hold(' ', a.gs < 45); hold('s', false); hold('w', false); const R = g.goa, h = R.heading / D, off = (a.pos.x - R.cx) * Math.cos(h) + (a.pos.z - R.cz) * Math.sin(h), dr = off + 2.5 * Math.sin(a.psi - h) * a.gs; hold('a', dr > 1.5); hold('d', dr < -1.5); continue; }
    if (man) { const gd = ap.guidance(a), eg = (gd.gamma - a.gamma) * D, eb = (gd.bank - a.phi) * D; let want = s === 'rotate' || s === 'gearup' ? (a.theta * D < 10 ? 1 : 0) : eg > .7 ? 1 : eg < -.7 ? -1 : 0; if (s === 'flare' || (dir.i > 28 && a.agl < 10)) want = kind === 'sloppy' ? 0 : a.gamma * D < -1.1 ? 1 : 0; hold('s', want > 0); hold('w', want < 0); hold('d', eb > 1.2); hold('a', eb < -1.2);
      const spd = g.path.find(q => q.s >= ap.s)?.spd ?? 135, es = kt - spd, acc = window.__k ? (kt - window.__k) * 30 : 0; window.__k = kt; const tt = es + acc * 5; const fl = s === 'flare'; hold('r', !fl && tt < -3); hold('f', fl || tt > 3); } else for (const k of ['s', 'w', 'a', 'd', 'r', 'f']) hold(k, false);
  }
  return { mode: g.mode, t: t | 0, crashed: a.crashed, td: a.touchdowns, title: document.querySelector('#eTitle').textContent, stats: document.querySelector('#eStats').innerText.replace(/\n/g, ' '), log, warns, last: `s ${ap.s | 0} ${dir.step?.id} thr ${a.throttle.toFixed(2)}`, comfort: dir.comfort };
}, kind);
console.log(kind, JSON.stringify(r, null, 1)); await p.waitForTimeout(4600); console.log('debrief', await p.evaluate(() => ({ body: document.body.className, bar: document.querySelector('#bars i').getBoundingClientRect().height, shown: !document.querySelector('#end').hidden }))); await b.close(); process.exit(bad || r.crashed || !r.td.length ? 1 : 0);
