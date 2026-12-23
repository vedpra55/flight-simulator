import * as THREE from 'three';
import type { Aircraft } from '../sim/aircraft';
import type { Autopilot } from '../sim/autopilot';
import { TARGET, TRIES } from '../levels';
import { boxFrom, fall, flapName, type Director, type FeedKind } from '../director';
import { DEG, DEST, FIXES, FT, KT, PATH, S_END, PALM, HILL, GOA, altAt, spdAt } from '../sim/layout';
import { cityMask, clamp, landDist } from '../sim/terrain';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Hud {
  private base: HTMLCanvasElement; private map = $<HTMLCanvasElement>('#map'); private sym = $<HTMLCanvasElement>('#sym'); private last = ''; private lastTitle = ''; private tipT = 0; private flown = new Set<string>(); private live = { f: -1, g: -1, t: -1, F: 0, G: 0, T: 0 }; tryNo = 1; /** metres between the smoke and where the box would land now */ miss = 1e9; private subs: { h: string; t: number }[] = []; private tick = 0;
  static X0 = -30000; static Z0 = -26000; static K = 1 / 100;
  constructor() {
    const c = (this.base = document.createElement('canvas')); c.width = 700; c.height = 1120; const g = c.getContext('2d')!, im = g.createImageData(700, 1120);
    for (let j = 0; j < 1120; j++) for (let i = 0; i < 700; i++) { const x = Hud.X0 + (i + 0.5) * 100, z = Hud.Z0 + (j + 0.5) * 100, d = landDist(x, z), k = (j * 700 + i) * 4; const col = d < -900 ? [28, 72, 118] : d < 0 ? [44, 110, 150] : d < 120 ? [240, 214, 160] : cityMask(x, z) > 0.45 ? [150, 146, 150] : [92, 140, 88]; im.data.set([...col, 235], k); }
    g.putImageData(im, 0, 0); g.strokeStyle = 'rgba(0,0,0,.001)';
  }
  subtitle(who: string, text: string, kind: string) { const t = Math.max(2.2, text.length * 0.062 + 1); this.subs.unshift({ h: `<p><i class="${kind}">${esc(who)}</i> ${esc(text)}</p>`, t }); this.subs.length = 1; this.drawSubs(); }
  clearSubs() { this.subs = []; this.drawSubs(); }
  private drawSubs() { $('#subs').innerHTML = this.subs.map(s => s.h).join(''); }

  private queue: [FeedKind, string, string?][] = []; private busy = 0; private held = '';
  /** The big verdict in the middle of the screen. Bad news jumps the queue. */
  feed(kind: FeedKind, title: string, detail?: string) { if (kind === 'bad' || kind === 'great') { this.queue = []; this.busy = 0; } this.queue.push([kind, title, detail]); if (this.queue.length > 2) this.queue.shift(); }
  /** A new level: teach the keys again. */
  fresh() { this.flown.clear(); }
  clearFeed() { this.queue = []; this.busy = 0; this.held = ''; $('#feed').className = ''; $('#warn').className = ''; document.body.classList.remove('danger', 'warned'); this.last = this.lastTitle = ''; }
  saved() { const c = $('#ck'); c.classList.add('on'); setTimeout(() => c.classList.remove('on'), 2200); }

  update(a: Aircraft, ap: Autopilot, dir: Director, cam: THREE.PerspectiveCamera, dt: number, symbology: boolean) {
    this.subs.forEach(s => (s.t -= dt)); const n = this.subs.length; this.subs = this.subs.filter(s => s.t > 0); if (n !== this.subs.length) this.drawSubs();
    this.symbols(a, ap, cam, symbology, dir.level.help, dir);
    this.busy -= dt; if (this.busy <= 0) { if (dir.warning) this.queue = this.queue.filter(x => x[0] !== 'good' && x[0] !== 'info'); const q = this.queue.shift(), el = $('#feed'); if (q) { el.className = ''; void el.offsetWidth; $('#feed b').textContent = q[1]; $('#feed span').textContent = q[2] ?? ''; el.className = q[0] + ' on'; this.busy = q[0] === 'good' ? 1.3 : 2.6; } }
    if (this.tick++ % 4) return;
    const k = a.onGround && a.gs < 12 ? a.gs / KT : a.ias / KT, ft = a.pos.y / FT, card = dir.card(), T = $('#task');
    T.style.visibility = card && !a.crashed ? '' : 'hidden';
    if (card) {
      // one line in the centre: Maya's correction while landing, otherwise the task
      const steer = ['final', 'flare', 'final6', 'flare6', 'glide'].includes(dir.id) || dir.waiting, c = steer ? dir.coach : null, title = c?.text ?? card.title;
      const h = card.title + card.keys.join(); if (h !== this.last) { this.last = h; $('#tips p').textContent = card.why; $('#tips .keys').innerHTML = card.keys.map(([x, l]) => `<span><kbd>${esc(x)}</kbd>${esc(l)}</span>`).join(''); const two = card.keys.length > 1 && !card.urgent, k = card.keys.map(x => x[0]).join(); this.tipT = !card.keys.length || (two && this.flown.has(k)) ? 0 : two ? 9 : 1e9; this.flown.add(k); }
      this.tipT -= dt * 4; $('#tips').classList.toggle('on', this.tipT > 0 && !a.crashed); $('#task h2 span').textContent = title; T.className = T.className.replace(/ ?c-\w+/g, '') + (c ? ' c-' + c.dir : '');
      const b = $('#task .bar'); b.classList.toggle('off', card.progress === null || !!c); $('#task .bar i').style.width = (card.progress ?? 0) * 100 + '%'; T.classList.toggle('hot', card.urgent);
      if (title !== this.lastTitle) { this.lastTitle = title; T.classList.remove('pop'); void T.offsetWidth; T.classList.add('pop'); }
    }
    // numbers with a target band: white bar inside green means "leave it alone"
    const S = spdAt(ap.s), A = altAt(ap.s), roll = a.onGround, tape = (id: string, v: number, aim: number, span: number, txt: string, note: string) => { const e = (v - aim) / span, el = $(id), far = Math.abs(e) > 0.27; $(id + ' b').textContent = txt; $(id + ' em').textContent = roll ? '' : note; $(id + ' em').className = far ? '' : 'ok'; $(id + ' u').style.top = clamp(50 - e * 45, 3, 97) + '%'; el.classList.toggle('far', far); el.classList.toggle('plain', roll); };
    const P = a.p; tape('#spd', k, S, P.span[0], String(Math.round(k)), k > S + P.near[0] ? `slow to ${Math.round(S)}` : k < S - P.near[0] ? `speed up to ${Math.round(S)}` : '');
    tape('#alt', ft, A, P.span[1], Math.round(ft < 1000 ? ft : Math.round(ft / 10) * 10).toLocaleString('en-IN'), ft > A + P.near[1] ? `go down to ${(Math.round(A / 50) * 50).toLocaleString('en-IN')}` : ft < A - P.near[1] ? `climb to ${(Math.round(A / 50) * 50).toLocaleString('en-IN')}` : '');
    const d = Math.max(0, S_END - ap.s) / 1000; const clk = dir.clock, nx = $('#next'); nx.classList.toggle('hot', clk !== null); nx.textContent = clk !== null ? `Doctor waiting · ${Math.floor(clk / 60)}:${String(Math.floor(clk % 60)).padStart(2, '0')} · ${d.toFixed(1)} km` : a.touchdowns.length ? '' : `${dir.level.legs[dir.leg].route === 'dep' ? '' : `${DEST.label}${DEST.small ? '' : ` runway ${DEST.ident}`} · ${d.toFixed(1)} km`}${ap.on ? ' · autopilot' : this.tryNo > 1 ? ` · try ${this.tryNo} of ${TRIES}` : ''}`;
    // pictures
    ($('#iFlap .f') as unknown as SVGElement).style.transform = `rotate(${P.flaps[Math.round(a.flapPos)].deg * 1.35}deg)`; $('#iFlap b').textContent = flapName(a); $('#iFlap').classList.toggle('act', Math.abs(a.flapIdx - a.flapPos) > 0.03);
    const mv = a.gearPos > 0.03 && a.gearPos < 0.97; $('#iGear').className = mv ? 'move' : a.gearPos > 0.5 ? 'down' : ''; $('#iGear b').textContent = mv ? 'moving' : a.gearPos > 0.5 ? 'down' : 'up';
    document.querySelectorAll<HTMLElement>('#iThr i').forEach((e, i) => { e.hidden = i >= P.engines; (e.firstElementChild as HTMLElement).style.height = a.n1[i] * 100 + '%'; e.className = a.failed[i] ? 'dead' : ''; }); $('#iThr').className = a.reverse ? 'rev' : ''; $('#iThr b').textContent = a.reverse ? 'rev' : a.dead ? 'none' : Math.round(a.throttle * 100) + '%';
    // levers show themselves only while they move or while the task is about them
    const m = this.live, now = dt * 4, see = (id: string, left: number, task: RegExp) => $(id).classList.toggle('see', left > 0 || task.test(dir.id)); m.F = a.flapIdx !== m.f ? 5 : m.F - now; m.G = P.gearFixed ? 0 : mv || +a.gearDown !== m.g ? 5 : m.G - now; m.T = !ap.athr && Math.abs(a.throttle - m.t) > 0.01 ? 3 : m.T - now; m.f = a.flapIdx; m.g = +a.gearDown; m.t = a.throttle;
    see('#iFlap', m.F, /^(flap|full)/); see('#iGear', m.G, /^gear/); see('#iThr', m.T, /^(start|power)/);
    const w = $('#warn'); if (dir.warning !== this.held) { this.held = dir.warning; w.classList.toggle('on', !!dir.warning); if (dir.warning) { const [x, y] = dir.warning.split('|'); $('#warn b').textContent = x; $('#warn span').textContent = y; } } document.body.classList.toggle('warned', !!dir.warning);
    document.body.classList.toggle('danger', dir.danger > 0); if (dir.danger) document.body.style.setProperty('--d', String(dir.danger));
    this.drawMap(a, ap, dir);
  }
  private drawMap(a: Aircraft, ap: Autopilot, dir: Director) {
    const g = this.map.getContext('2d')!, W = 440, H = 300, z = a.p.size < 1 ? (S_END - ap.s < 3000 ? 9 : 5.6) : S_END - ap.s < 6000 ? 4.4 : 2.7; g.fillStyle = '#1c4876'; g.fillRect(0, 0, W, H); g.save(); g.translate(W / 2, H * 0.66); g.rotate(-a.psi); g.scale(z, z);
    const mx = (x: number) => (x - a.pos.x) * Hud.K, mz = (y: number) => (y - a.pos.z) * Hud.K; g.imageSmoothingEnabled = true; g.drawImage(this.base, mx(Hud.X0), mz(Hud.Z0));
    g.strokeStyle = '#ffb52e'; g.lineWidth = 6 / z; g.lineJoin = 'round'; g.beginPath(); for (let i = Math.max(0, ap.idx - 2); i < Math.min(PATH.length, ap.idx + 330); i += 4) g.lineTo(mx(PATH[i].x), mz(PATH[i].z)); g.stroke(); const e = PATH[PATH.length - 1]; g.lineTo(mx(e.x), mz(e.z));
    g.lineCap = 'butt'; g.strokeStyle = '#2b2d33'; for (const r of [GOA, PALM, HILL]) { const h = r.heading * DEG, u = Math.sin(h) * r.length / 2, v = -Math.cos(h) * r.length / 2; g.lineWidth = Math.max(7 / z, 0.6); g.beginPath(); g.moveTo(mx(r.cx - u), mz(r.cz - v)); g.lineTo(mx(r.cx + u), mz(r.cz + v)); g.stroke(); }
    if (TARGET.on && dir.dropped === null && !dir.box) { g.fillStyle = '#ff6a2b'; g.beginPath(); g.arc(mx(TARGET.x), mz(TARGET.z), 9 / z, 0, 7); g.fill(); }
    for (const f of [FIXES[0], FIXES[FIXES.length - 1]]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(mx(f.x), mz(f.z), 7 / z, 0, 7); g.fill(); }
    g.restore(); g.save(); g.translate(W / 2, H * 0.66); g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 14); g.lineTo(0, 7); g.lineTo(-12, 14); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
  private v = new THREE.Vector3(); private q = new THREE.Vector3();
  /** Flight-path marker (where you are going) and the amber ring (where you should be going). */
  private symbols(a: Aircraft, ap: Autopilot, cam: THREE.PerspectiveCamera, on: boolean, help: number, dir: Director) {
    const c = this.sym, dpr = Math.min(2, devicePixelRatio), W = innerWidth, H = innerHeight; if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); } const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (!on || a.gs < 25 || a.crashed) return;
    const scr = (v: THREE.Vector3) => { const p = v.project(cam); return p.z > 1 || p.z < -1 ? null : [(p.x + 1) * W / 2, (1 - p.y) * H / 2] as const; };
    const mark = scr(this.v.copy(a.vel).normalize().multiplyScalar(2000).add(cam.position));
    const look = Math.min(S_END, ap.s + a.gs * 7 + 120 * a.p.far); let i = ap.idx; while (i < PATH.length - 1 && PATH[i].s < look) i++; const p = PATH[i];
    this.q.set(p.x, altAt(look) * FT + a.p.bias, p.z).sub(a.pos); const ringOn = !a.onGround && a.airborneFor > 1.5 && S_END - ap.s > 420 * a.p.far; const d = scr(this.q.normalize().multiplyScalar(2000).add(cam.position));
    g.lineCap = 'round'; g.shadowColor = 'rgba(6,12,34,.6)'; g.shadowBlur = 5;
    const F = a.p.far, fade = clamp((S_END - ap.s - (help > 1 ? 900 : 2200) * F) / (1600 * F), 0, 1); if (ringOn && fade > 0) { g.globalAlpha = fade; let x: number, y: number, off = false; if (d) { [x, y] = d; } else { x = W / 2 - Math.sign(ap.xte) * W; y = H / 2; } const m = 120; if (x < W * 0.28 || x > W * 0.78 || y < m || y > H - 150) { off = true; x = clamp(x, W * 0.28, W * 0.78); y = clamp(y, m, H - 150); }
      const near = mark ? Math.hypot(mark[0] - x, mark[1] - y) < 24 : false; g.strokeStyle = near ? '#7dffa6' : '#ffb52e'; g.lineWidth = 2.5 + fade; g.beginPath(); g.arc(x, y, 24, 0, 7); g.stroke();
      if (mark && !near) { const an = Math.atan2(y - mark[1], x - mark[0]), dist = Math.hypot(x - mark[0], y - mark[1]); if (dist > 70 || off) { g.lineWidth = 2; g.globalAlpha = 0.7; g.setLineDash([2, 9]); g.beginPath(); g.moveTo(mark[0] + Math.cos(an) * 22, mark[1] + Math.sin(an) * 22); g.lineTo(x - Math.cos(an) * 27, y - Math.sin(an) * 27); g.stroke(); g.setLineDash([]); g.globalAlpha = fade; } } g.globalAlpha = 1; }
    if (mark && !a.onGround) { const [x, y] = mark; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.save(); g.translate(x, y); g.rotate(a.phi * 0.999); const near = clamp((S_END - ap.s - 600 * F) / (2400 * F), 0, 1); g.globalAlpha = 0.6 + 0.4 * near; g.scale(0.62 + 0.38 * near, 0.62 + 0.38 * near); g.beginPath(); g.arc(0, 0, 8, 0, 7); g.moveTo(-9, 0); g.lineTo(-26, 0); g.moveTo(9, 0); g.lineTo(26, 0); g.moveTo(0, -9); g.lineTo(0, -17); g.stroke(); g.restore(); }
    // where the box would land if you let go now, and where it should land
    this.miss = 1e9; if (TARGET.on && dir.dropped === null && !dir.box && Math.abs(TARGET.s - ap.s) < 2600 && ap.s < TARGET.s + 150) {
      const b = boxFrom(a); for (let i = 0; i < 400 && !b.down; i++) fall(b, 0.05, a.wind.x, a.wind.z); const miss = Math.hypot(b.x - TARGET.x, b.z - TARGET.z), hot = (this.miss = miss) < 45, t = scr(this.v.set(TARGET.x, TARGET.y + 1, TARGET.z)), c = scr(this.v.set(b.x, b.y, b.z)); g.lineWidth = 3;
      // the outer ring closes in as the moment to let go comes nearer; it meets the inner one, both turn green
      const wait = Math.max(0, TARGET.s - ap.s - Math.hypot(b.x - a.pos.x, b.z - a.pos.z)), x = t ? clamp(t[0], W * 0.3, W * 0.7) : W / 2, y = t ? clamp(t[1], 170, H * 0.6) : H * 0.6, r = 30; g.strokeStyle = hot ? '#7dffa6' : '#ff8a3d'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); if (!hot && wait > 0) { g.globalAlpha = 0.85; g.beginPath(); g.arc(x, y, r + Math.min(130, wait * 0.16), 0, 7); g.stroke(); g.globalAlpha = 1; }
      if (hot) { g.font = '700 34px "Barlow Condensed"'; g.textAlign = 'center'; g.fillStyle = '#7dffa6'; g.fillText('Drop: press Enter', x, y - 46); }
      if (c && c[1] < H * 0.92) { const [u, v] = c; g.strokeStyle = hot ? '#7dffa6' : '#fff'; g.beginPath(); g.moveTo(u - 15, v); g.lineTo(u + 15, v); g.moveTo(u, v - 15); g.lineTo(u, v + 15); g.stroke(); }
    }
    g.shadowBlur = 0;
  }
}
