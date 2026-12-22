// Plays whole levels in the real game with real key presses. usage: node tests/play.mjs level[,level] [good|bad|lose] [shotdir]
// "lose" fails three landings in a row, one by flying past, and checks that the level then ends.
// "bad" first makes the classic mistakes of that level, checks that the game explains them, then recovers and still lands.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [,, lvls = '1', kind = 'good', out] = process.argv; let fails = 0;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const lv of lvls.split(',').map(Number)) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }), errs = []; const ctx = p.context(); void ctx;
  p.on('console', m => m.type() === 'error' && errs.push(m.text().slice(0, 300))); p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(n => { window.requestAnimationFrame = () => 0; localStorage.setItem('goa-bound', '{"q":"low","voice":false}'); localStorage.setItem('goa-levels', JSON.stringify({ stars: [0, 1, 2, 3, 4, 5].map(i => +(i < n - 1)), score: [0, 0, 0, 0, 0, 0] })); }, lv);
  await p.goto('file://' + process.cwd() + '/dist/index.html'); await p.waitForFunction(() => window.game, null, { timeout: 60000, polling: 200 });
  await p.evaluate(([lv, kind]) => {
    const g = window.game, D = Math.PI / 180, KT = .514444, FT = .3048, held = new Set(), S = window.S = { t: 0, log: [], bad: kind === 'bad', lost: false, wait: 1, last: '', duty: 0, lastWarn: '', plan: 0 };
    const ev = (k, on) => dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: k === 'space' ? ' ' : k })); const hold = (k, on) => { if (on !== held.has(k)) { on ? held.add(k) : held.delete(k); ev(k, on); } }; const tap = S.tap = k => { ev(k, true); ev(k, false); };
    const say = m => S.log.push(`${S.t.toFixed(0)}s ${m}`); S.say = say; const feed = document.querySelector('#feed'); let was = ''; const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)); let k0 = 0;
    S.release = () => { for (const k of [...held]) hold(k, false); };
    S.step = () => { // one 30 Hz frame
      const a = g.a, ap = g.ap, d = g.dir, dt = 1 / 30, id = d.id; S.t += dt; if (g.mode !== 'fly') { S.release(); g.frame(dt, false); return; }
      const G = ap.guidance(a), kts = a.ias / KT, eg = (G.gamma - a.gamma) / D, eb = (G.bank - a.phi) / D; let P = 0, R = 0, Y = 0, T = 0, B = false; const dest = g.dest, h = dest.heading * D, dx = a.pos.x - dest.cx, dz = a.pos.z - dest.cz, across = dx * Math.cos(h) + dz * Math.sin(h);
      if (id !== S.last) { say(`[${id}] off${across.toFixed(0)} xte${ap.xte.toFixed(0)} ${(a.ias / KT) | 0}kt ${(a.pos.y / FT) | 0}ft`); S.last = id; S.wait = 1; }
      if (a.onGround && !a.touchdowns.length) { if (!['start', 'flaps', 'park'].includes(id)) T = 1; R = a.pos.z * .15 - (a.psi - 270 * D) * 6; if (id === 'rotate') P = 1; if (a.failed[1]) Y = -1; }
      else if (a.onGround) { T = -1; B = true; R = -across * .06 - wrap(a.psi - h) * 5; }
      else {
        P = eg * .5; R = eb * .12; if (id === 'rotate' || (id === 'gearup' && a.agl < 60)) P = a.theta / D < 10 ? 1 : 0; if (id === 'swing') { Y = -.8; P = a.theta / D < 8 ? .6 : 0; }
        const want = a.failed[1] && !a.failed[0] && ap.dist > 6500 ? 158 : g.spd(ap.s), e = kts - want + (kts - k0) / dt * 5; T = e < -2 ? 1 : e > 2 ? -1 : 0; if (['rotate', 'swing', 'gearup'].includes(id)) T = 1;
        if (d.shear > 0 && d.shear < 3) { T = 1; P = a.theta / D < 13 ? 1 : 0; R = -a.phi * 3; if (S.ignore) { T = 0; P = eg * .2; } }
        if (id.startsWith('flare')) { T = -1; P = a.gamma / D < -1.8 ? 1 : 0; if (Math.abs(a.wind.x) + Math.abs(a.wind.z) > 7 && a.agl < 3.5) { Y = -wrap(a.psi - h) * 9; R = -a.phi * 4; } }
        if (a.failed[0]) { T = 0; const wantB = kts > g.spd(ap.s) + (a.speedbrake ? 3 : 14) && a.agl > 40; if (wantB !== a.speedbrake && !S.nob) tap('b'); }
      }
      k0 = kts; if (S.hands) [P, R, Y, T, B] = S.hands(P, R, Y, T, B);
      S.duty = (S.duty + 1) % 6; const pw = v => Math.abs(v) > .12 && (Math.abs(v) * 6 > S.duty + .5); hold('s', P > 0 && pw(P)); hold('w', P < 0 && pw(P)); hold('d', R > 0 && pw(R)); hold('a', R < 0 && pw(R)); hold('e', Y > 0 && pw(Y)); hold('q', Y < 0 && pw(Y)); hold('r', T > 0); hold('f', T < 0); hold('space', B);
      if ((S.wait -= dt) < 0 && !d.waiting && !S.idle) {
        if (id === 'start') tap('i'), S.wait = 9; else if (id === 'park') tap('p'), S.wait = 2; else if (id === 'flaps') tap('v'), S.wait = .5; else if (id === 'gearup' || id === 'gear' || id === 'gear6') { if (a.gearDown === (id === 'gearup')) tap('g'); S.wait = 2; } else if (id === 'arm') tap('b'), S.wait = 2; else if (id === 'relight') tap('i'), S.wait = 9; else if (/^flap|^full/.test(id)) { const n = [140, 200, 200, 200, 180, 165][Math.min(5, a.flapIdx + 1)] ?? 0; if (kts < (n || 999) || a.failed[0]) tap('v'); S.wait = 1; }
      }
      if (['flap6', 'final6'].includes(id) && !a.spoilerArmed && a.flapIdx >= 3 && !a.speedbrake && a.gearDown && a.agl < 40) tap('b');
      g.frame(dt, false); const f = feed.textContent.trim().replace(/\s+/g, ' '); if (f && f !== was) say('» ' + f); was = f; const w = d.warning; if (w && w !== S.lastWarn) say(`! ${w} ${kts | 0}kt thr${a.throttle.toFixed(2)} a${(a.alpha / D).toFixed(1)} g${(a.gamma / D).toFixed(1)}>${(G.gamma / D).toFixed(1)} b${(a.phi / D) | 0} fl${a.flapIdx} agl${a.agl | 0}`); S.lastWarn = w;
    };
    S.run = (max, stop) => { let n = max * 30; while (n-- > 0 && !stop?.()) S.step(); };
  }, [lv, kind]);
  const run = (sec, until = 'false') => p.evaluate(([n, u]) => { const g = window.game, S = window.S; void S; const f = new Function('g', 'S', 'return ' + u); S.run(n, () => f(g, S)); return [g.mode, S.t]; }, [sec, until]);
  const settle = () => p.waitForTimeout(650), ev = s => p.evaluate(s), shot = async n => { if (out) { await ev('game.frame(1/30, true)'); await p.waitForTimeout(400); await p.screenshot({ path: `${out}/L${lv}-${n}.png` }); } };
  /** Fly until the level is over, waiting out every fade to black. */
  const finish = async (cap = 420) => { const t0 = await ev('S.t'); for (;;) { const [m, t] = await run(20, `!['fly','intro','cut'].includes(g.mode) || document.body.classList.contains('black')`); if (await ev(`document.body.classList.contains('black')`)) { await settle(); continue; } if (m === 'load') { await settle(); continue; } if (m === 'end' || m === 'crash' || t - t0 > cap) { await run(8); await settle(); await p.waitForTimeout(m === 'end' ? 2800 : 0); return await ev('game.mode + (game.a.crashed ? ":" + game.a.crashed : "")'); } } };
  const dump = async () => console.log((await p.evaluate(() => window.S.log)).map(l => '    ' + l).join('\n'));
  const text = s => p.locator(s).innerText().then(t => t.replace(/\s+/g, ' ')), click = async s => { await p.locator(s).first().click(); await settle(); };
  const check = (ok, what) => { if (!ok) fails++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); }, seen = async t => check(await p.evaluate(t => window.S.log.some(l => l.includes(t)), t), `game said “${t}”`);
  console.log(`Level ${lv}, ${kind}`); await click('#menu [data-do=levels]'); check(await p.locator('#lvl button:not([disabled])').count() === lv, `${lv} level(s) unlocked`); await click(`#lvl [data-lv="${lv - 1}"]`); await shot('brief'); await click('#brief .go'); if (lv === 1) { await p.keyboard.press('Enter'); await settle(); }
  const retry = async (cause, again = true) => { await run(6); const hit = (await ev('game.a.crashed')) != null; if (!hit) { await dump(); console.log(await ev(`JSON.stringify([game.mode, game.a.onGround, game.a.agl, game.a.gs, game.a.gearPos, game.end - game.ap.s])`)); throw new Error('no crash'); } check(hit, `crashed (${await ev('game.a.crashed')}, wanted ${cause})`); await shot('crash'); check(await p.locator('#end').isVisible(), 'crash screen: ' + (await text('#eTitle')) + ' · ' + (await text('#eLead'))); await ev('S.hands = null; S.idle = S.ignore = S.nob = false; S.release()'); await click(`#eActs [data-do=${again ? 'again' : 'check'}]`); await settle(); check(await ev('game.mode') === 'fly' && await ev('!game.a.crashed'), again ? 'lined up for another landing' : 'back in the air from the checkpoint'); if (again) { await run(.5); await shot('again'); check(await ev('game.end - game.ap.s > 5000 && game.dir.landing'), 'on the approach: ' + await text('#next')); } };
  if (kind === 'bad') {
    if (lv === 1) {
      await run(1); await ev(`S.idle = true; S.tap('g')`); await run(1); await seen('Not on the ground'); await ev(`S.hands = () => [0,0,0,1,false]`); await ev(`S.idle = false`); await run(20, `g.dir.id === 'park'`); await ev(`S.idle = true`); await run(2); await seen('Parking brake is still on'); await ev(`S.hands = () => [0,0,0,0,false]; S.tap('v')`); await run(1); await seen('Flaps 2 is enough');
      await ev(`S.idle = false; S.hands = null`); await run(60, `g.dir.id === 'climb' && g.a.agl > 200`); await shot('climb'); await ev(`S.hands = () => [1,0,0,-1,false]; S.idle = true`); await run(25, `/Stall/.test(g.dir.warning)`); await run(.5); await shot('stall'); await run(1); check(await ev(`S.log.some(l => /Stall|Too slow/.test(l))`), 'stall warning'); await ev(`S.hands = () => [-1,0,0,-1,false]`); await run(60, `g.mode === 'crash'`); await retry('water', false);
    } else if (lv === 2) { await ev(`S.idle = true`); await run(20, `g.dir.id === 'gear' && !g.dir.waiting`); await run(200, `g.a.agl < 60`); await ev(`S.hands = (P,R) => [game.a.gamma > -.06 ? -.6 : 0, R, 0, -1, false]`); await run(40, `g.mode !== 'fly'`); await seen('Wheels are up'); await retry('gearup'); }
    else if (lv === 3) { await run(200, `g.end - g.ap.s < 1800`); await ev(`S.tap('j')`); await settle(); await run(1); await seen('Going around'); check(await ev('game.end - game.ap.s > 7000'), 'set up for a second approach'); await ev(`S.hands = (P,R,Y,T,B) => [P,1,Y,T,B]`); await run(2.5); await shot('bank'); await run(4, `S.log.some(l => l.includes('Banked too far'))`); await ev(`S.hands = null`); await run(6); }
    else if (lv === 4) { await run(60, `g.a.failed[1]`); await ev(`S.hands = () => [1,0,0,-1,false]`); await run(1); await shot('fail'); await run(40, `g.mode !== 'fly'`); await seen('Right engine failed'); await retry('any', false); }
    else if (lv === 5) { await run(200, `g.dir.shear > 0`); await run(.8); await shot('shear'); await ev(`S.ignore = true`); await run(80, `g.mode !== 'fly' || g.a.onGround`); await seen('Wind shear'); if (await ev('game.mode') === 'crash') await retry('hard'); else { console.log('  .. survived the shear without reacting'); await ev('S.ignore = false'); } }
    else if (lv === 6) { await run(30, `g.a.failed[0]`); await run(2); await shot('dead'); await seen('Both engines stopped'); await run(60, `g.dir.id === 'glide'`); await ev(`S.nob = true; if (!game.a.speedbrake) S.tap('b'); S.hands = () => [-.6,0,0,0,false]`); await run(240, `g.mode !== 'fly'`); await retry('water'); }
  }
  if (kind === 'lose') {
    const dive = async () => { await ev(`S.hands = (P,R) => [-1, R, 0, -1, false]`); await run(120, `g.mode !== 'fly'`); await run(6); await ev('S.hands = null'); };
    await run(lv === 1 ? 260 : 200, `g.dir.landing && g.end - g.ap.s < 6000`); if (lv === 1) { while (await ev('game.mode !== "fly" || game.dir.leg !== 1')) { await run(20, `document.body.classList.contains('black')`); await settle(); } await run(200, `g.end - g.ap.s < 6000`); }
    await dive(); check(/2 tries left/.test(await text('#eActs')), 'offered: ' + await text('#eActs')); await click('#eActs [data-do=again]'); await settle(); await run(1); await seen('Landing 2 of 3'); await shot('second');
    if (lv < 6) { check(await ev('game.ap.athr'), 'Maya holds the speed'); await ev(`S.idle = true; S.hands = () => [.25, 0, 0, 0, false]`); await run(200, `document.body.classList.contains('black') || g.mode !== 'fly'`); await ev('S.hands = null; S.idle = false'); if (await ev('game.mode') !== 'fly') { await run(6); await click('#eActs [data-do=again]'); } await settle(); }
    else { await dive(); check(/last try/.test(await text('#eActs')), 'offered: ' + await text('#eActs')); await click('#eActs [data-do=again]'); await settle(); }
    await run(1); await seen('Landing 3 of 3'); await shot('third'); await dive(); check(await p.locator('#eActs [data-do=again]').count() === 0, 'no fourth try: ' + await text('#eTitle') + ' · ' + await text('#eLead') + ' · ' + await text('#eActs')); await shot('over'); check(!errs.length, errs.length ? 'errors: ' + errs[0] : 'no page errors'); await p.close(); continue;
  }
  const end = await finish(); if (end !== 'end') await dump(); const vis = await p.locator('#end').isVisible(); check(end === 'end' && vis, `finished: ${end}`); if (vis) console.log('  ' + (await text('#eTitle')) + ' · ' + (await text('#eLead')) + ' · ' + (await text('#eStats')) + ' · stars ' + await p.locator('#stars .on').count()); await shot('end');
  const sv = await ev(`JSON.parse(localStorage.getItem('goa-levels')).stars[${lv - 1}]`); check(sv >= 1, `${sv} star(s) saved`); if (kind === 'good' && lv < 6) { if (sv < 1) { await p.close(); continue; } await click('#eActs [data-do=next]'); check(await p.locator('#brief').isVisible(), 'next level opens: ' + await text('#bTitle')); }
  check(!errs.length, errs.length ? 'errors: ' + errs[0] : 'no page errors'); if (process.argv.includes('-v') ) await dump(); await p.close();
}
await b.close(); process.exit(fails ? 1 : 0);
