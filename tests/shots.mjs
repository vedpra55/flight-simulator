// Screenshots from the real game. usage: node tests/shots.mjs outdir name[,name] [w] [h]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [,, out, names, w = 1280, h = 720] = process.argv;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, ...(+w < 900 ? { hasTouch: true, isMobile: true } : {}) });
p.on('console', m => ['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && console.log(m.type(), m.text().slice(0, 600))); p.on('pageerror', e => console.log('PAGEERR', e.message, e.stack?.slice(0, 400)));
await p.addInitScript(() => { const r = requestAnimationFrame; window.__raf = r; window.requestAnimationFrame = () => 0; try { localStorage.setItem('goa-bound', '{"q":"med","voice":false}'); } catch {} });
await p.goto('file://' + process.cwd() + '/dist/index.html'); const t0 = Date.now(); await p.waitForFunction(() => window.game, null, { timeout: 120000, polling: 200 }); console.log('boot', Date.now() - t0, 'ms');
// at(level, leg, s, camera): put the jet on the route at s metres (negative = before the runway), flown by the autopilot
const S = {
  menu: g => {}, levels: g => document.querySelector('#menu [data-do=levels]').click(), brief1: g => g.open(0), brief2: g => { g.open(1); g.go(3); }, brief4: g => { g.open(3); g.go(1); }, brief5: g => { g.open(4); g.go(3); }, brief6: g => { g.open(5); g.go(2); },
  cabin: g => { g.open(0); g.fly(); g.go(3); }, outside: g => { g.open(0); g.fly(); g.go(8); }, cockpit: g => { g.leg(0); g.go(3); }, gate: g => { g.leg(0); g.go(1); g.cam1('chase'); g.go(.5); },
  down: g => { g.leg(0); g.a.engineOn = [true, true]; g.go(1); g.input.look.y = .6; g.input.look.x = .35; }, maya: g => { g.leg(0); g.go(1); g.input.look.x = 1.0; g.input.look.y = .12; }, fan: g => { g.leg(0); g.go(1); g.cam1('chase'); g.input.look.x = 2.85; g.input.look.y = .1; g.input.zoom = .42; },
  roll: g => { g.leg(0); g.cam1('chase'); g.a.engineOn = [true, true]; g.a.n1 = [.9, .9]; g.a.throttle = 1; g.a.parking = false; g.a.flapIdx = 2; g.go(14); }, city: g => { g.at(0, 0, 5200, 'chase'); g.input.look.x = 1.3; g.input.look.y = .2; }, climb: g => g.at(0, 0, 4600, 'chase'), climbcp: g => g.at(0, 0, 5600, 'cockpit'),
  goa: g => g.at(0, 1, -5200, 'chase'), goacp: g => g.at(0, 1, -4200, 'cockpit'), short: g => g.at(0, 1, -1500, 'chase'), shortcp: g => g.at(0, 1, -1300, 'cockpit'), window: g => g.at(0, 1, -4500, 'window'), cabinair: g => g.at(0, 1, -6500, 'cabin'), engine: g => { g.at(0, 1, -5000, 'chase'); g.input.look.x = 2.6; g.input.look.y = -.1; }, close: g => { g.leg(0); g.a.engineOn = [true, true]; g.go(1); g.cam1('chase'); g.input.look.x = 2.5; g.input.look.y = .02; },
  rain: g => g.at(1, 0, -2600, 'cockpit'), rainout: g => g.at(1, 0, -1500, 'chase'), cloud: g => g.at(1, 0, -7000, 'chase'), rainland: g => g.land(1, 0, 'chase'), rainroll: g => g.land(1, 0, 'cockpit'), wind: g => g.at(2, 0, -5000, 'chase'), windcp: g => g.at(2, 0, -2200, 'cockpit'), one: g => g.at(3, 0, -4500, 'chase'),
  night: g => g.at(4, 0, -3200, 'cockpit'), nightout: g => g.at(4, 0, -1700, 'chase'), bolt: g => { g.at(4, 0, -2600, 'chase'); g.env.boltT = 0; g.go(.12); }, glide: g => { g.at(5, 0, -6000, 'chase'); }, glidecp: g => g.at(5, 0, -4000, 'cockpit'),
  touch: g => g.land(0, 1, 'chase'), end: g => { g.land(0, 1, 'chase'); g.ap.disengage(g.a); g.a.throttle = 0; g.input.tBrake = true; let n = 0; while (g.mode === 'fly' && n++ < 4000) g.tick(); g.go(2); }, crash: g => { g.at(0, 1, -2500, 'chase'); g.ap.disengage(g.a); g.a.vel.y = -60; g.a.pos.y = 20; g.go(1.3); }, wasted: g => { g.at(0, 1, -2500, 'chase'); g.ap.disengage(g.a); g.a.vel.y = -60; g.a.pos.y = 20; g.go(8); },
  bad: g => { g.leg(0); g.go(.6); g.a.engineOn = [true, true]; g.a.n1 = [.22, .22]; g.go(1.5); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' })); g.go(.5); }, good: g => { g.leg(0); g.a.engineOn = [true, true]; g.a.n1 = [.22, .22]; g.go(1.6); g.a.flapIdx = 2; g.a.flapPos = 1.9; g.go(1.2); }, danger: g => { g.at(0, 1, -5000, 'cockpit'); g.ap.disengage(g.a); g.a.vel.y = -24; g.go(1.2); },
  pause: g => { g.at(0, 1, -5000, 'cockpit'); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); }, controls: g => document.querySelector('#menu [data-do=controls]').click(), settings: g => document.querySelector('#menu [data-do=settings]').click(),
};
for (const n of names.split(',')) {
  const t = Date.now();
  const info = await p.evaluate(([src]) => { const g = window.game; g.tick = () => g.frame(1 / 30, false); g.go = s => { for (let i = 0; i < s * 30; i++) g.tick(); };
    const K = 0.514444; g.at = (l, k, s, c) => { g.open(l); g.leg(k); const S = s < 0 ? g.end + s : s, i = g.path.findIndex(p => p.s > S), p = g.path[i], A = g.alt(p.s); g.a.resetAir(p.x, p.z, A + 9, Math.atan2(p.tx, -p.tz) * 57.29578, g.spd(p.s), 0, s < 0 ? (s > -5500 ? 5 : 3) : 2, s < 0 && s > -7000); g.ap.idx = i; g.ap.track(g.a); g.ap.engage(g.a); g.ap.autoland = false; if (s < 0 && g.dir.ids.includes('final')) g.dir.i = g.dir.ids.indexOf(s > -5500 ? 'final' : 'flap5' in g.dir.ids ? 'flap5' : 'gear'); g.go(2); g.cam1(c); g.go(.2); };
    g.land = (l, k, c) => { g.at(l, k, -1600, c); g.ap.autoland = true; let n = 0; while (!g.a.touchdowns.length && n++ < 2000) g.tick(); g.go(.4); };
    (0, eval)('(' + src + ')')(g); g.frame(1 / 30, true); const i = g.view.renderer.info; i.autoReset = false; i.reset(); g.frame(1 / 30, true); return `s=${g.ap.s | 0} mode=${g.mode} calls=${i.render.calls} tris=${(i.render.triangles / 1e6).toFixed(2)}M`; }, [S[n].toString()]).catch(e => 'ERR ' + e.message);
  await p.waitForTimeout(700); await p.evaluate(() => window.game.frame(1 / 30, true)); await p.screenshot({ path: `${out}/${n}.png`, timeout: 90000 }); console.log(n, info, Date.now() - t, 'ms');
}
await b.close();
