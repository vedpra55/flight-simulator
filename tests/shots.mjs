// Screenshots from the real game. usage: node tests/shots.mjs outdir name[,name] [w] [h]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [,, out, names, w = 1280, h = 720] = process.argv;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, ...(+w < 900 ? { hasTouch: true, isMobile: true } : {}) });
p.on('console', m => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 600))); p.on('pageerror', e => console.log('PAGEERR', e.message, e.stack?.slice(0, 400)));
await p.addInitScript(() => { const r = requestAnimationFrame; window.__raf = r; window.requestAnimationFrame = () => 0; try { localStorage.setItem('goa-bound', '{"q":"med","voice":false}'); } catch {} });
await p.goto('file://' + process.cwd() + '/dist/index.html'); const t0 = Date.now(); await p.waitForFunction(() => window.game, null, { timeout: 120000, polling: 200 }); console.log('boot', Date.now() - t0, 'ms');
const S = {
  menu: g => {}, cabin: g => { g.begin(); g.go(3); }, engine: g => { g.begin(); g.go(9.5); },
  cockpit: g => { g.begin(); g.go(15.2); g.go(2); }, chaserw: g => { g.begin(); g.go(15.2); g.cam1('chase'); g.a.engineOn = [true, true]; g.go(1); },
  takeoff: g => { g.at(5200, 'chase'); }, climb: g => g.at(12500, 'chase'), city: g => { g.at(4300, 'chase'); g.input.look.x = 1.2; g.input.look.y = 0.25; }, cruise: g => g.at(30000, 'chase'), window: g => g.at(33000, 'window'), cabinair: g => g.at(33000, 'cabin'), cruisecp: g => g.at(32000, 'cockpit'),
  final: g => { g.approach(); g.go(3); }, finalchase: g => { g.approach(); g.go(20); g.cam1('chase'); }, short: g => { g.approach(); g.ap.engage(g.a); g.go(108); g.cam1('chase'); }, shortcp: g => { g.approach(); g.ap.engage(g.a); g.go(108); },
  land: g => { g.approach(); g.ap.engage(g.a); g.ap.autoland = true; g.cam1('chase'); let n = 0; while (!g.a.touchdowns.length && n++ < 9000) g.tick(); g.go(0.35); }, end: g => { g.approach(); g.ap.engage(g.a); g.ap.autoland = true; let n = 0; while (!g.a.touchdowns.length && n++ < 9000) g.tick(); g.ap.disengage(g.a); g.a.throttle = 0; g.input.tBrake = true; n = 0; while (g.mode === 'fly' && n++ < 4000) g.tick(); g.go(2); },
  crash: g => { g.approach(); g.go(1); g.a.vel.y = -60; g.a.pos.y = 20; g.go(1.3); }, wasted: g => { g.approach(); g.go(1); g.a.vel.y = -60; g.a.pos.y = 20; g.go(8); }, pause: g => { g.approach(); g.go(5); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); }, controls: g => document.querySelector('#menu [data-do=controls]').click(), settings: g => document.querySelector('#menu [data-do=settings]').click(),
};
for (const n of names.split(',')) {
  const t = Date.now();
  const info = await p.evaluate(([src]) => { const g = window.game; g.tick = () => g.frame(1 / 30, false); g.go = s => { for (let i = 0; i < s * 30; i++) g.tick(); };
    g.at = (s, c) => { g.approach(true); g.ap.disengage(g.a); const P = g.path, q = P.find(v => v.s > s); g.a.resetAir(q.x, q.z, q.alt / .3048 + 9, Math.atan2(q.tx, -q.tz) * 57.29578, q.spd, 0, q.spd < 180 ? 2 : 0); g.ap.track(g.a, true); g.ap.engage(g.a); g.dir.jump(s < 9000 ? 'climb1' : s < 25000 ? 'toc' : 'cruise'); g.go(4); g.cam1(c); };
    (0, eval)('(' + src + ')')(g); g.frame(1 / 30, true); g.frame(1 / 30, true); const i = g.view.renderer.info; return `s=${g.ap.s | 0} mode=${g.mode} fps-calls=${i.render.calls}`; }, [S[n].toString()]).catch(e => 'ERR ' + e.message);
  await p.waitForTimeout(700); await p.evaluate(() => window.game.frame(1 / 30, true)); await p.screenshot({ path: `${out}/${n}.png`, timeout: 90000 }); console.log(n, info, Date.now() - t, 'ms');
}
await b.close();
