import * as THREE from 'three';
import { Aircraft, FLAPS } from '../sim/aircraft';
import type { Autopilot } from '../sim/autopilot';
import type { Director } from '../director';
import { DEG, FIXES, FT, KT, PATH, S_END, altAt, spdAt } from '../sim/layout';
import { cityMask, clamp, landDist } from '../sim/terrain';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class Hud {
  private base: HTMLCanvasElement; private map = $<HTMLCanvasElement>('#map'); private sym = $<HTMLCanvasElement>('#sym'); private last = ''; private lastTitle = ''; private subs: { h: string; t: number }[] = []; private tick = 0;
  static X0 = -30000; static Z0 = -26000; static K = 1 / 100;
  constructor() {
    const c = (this.base = document.createElement('canvas')); c.width = 700; c.height = 1120; const g = c.getContext('2d')!, im = g.createImageData(700, 1120);
    for (let j = 0; j < 1120; j++) for (let i = 0; i < 700; i++) { const x = Hud.X0 + (i + 0.5) * 100, z = Hud.Z0 + (j + 0.5) * 100, d = landDist(x, z), k = (j * 700 + i) * 4; const col = d < -900 ? [28, 72, 118] : d < 0 ? [44, 110, 150] : d < 120 ? [240, 214, 160] : cityMask(x, z) > 0.45 ? [150, 146, 150] : [92, 140, 88]; im.data.set([...col, 235], k); }
    g.putImageData(im, 0, 0); g.strokeStyle = 'rgba(0,0,0,.001)';
  }
  subtitle(who: string, text: string, kind: string) { const t = Math.max(2.2, text.length * 0.062 + 1); this.subs.unshift({ h: `<p><i class="${kind}">${esc(who)}</i> ${esc(text)}</p>`, t }); if (this.subs.length > 2) this.subs.length = 2; this.drawSubs(); }
  clearSubs() { this.subs = []; this.drawSubs(); }
  private drawSubs() { $('#subs').innerHTML = this.subs.map(s => s.h).join(''); }

  update(a: Aircraft, ap: Autopilot, dir: Director, cam: THREE.PerspectiveCamera, dt: number, symbology: boolean, warp: number) {
    let ch = false; this.subs.forEach(s => (s.t -= dt)); const n = this.subs.length; this.subs = this.subs.filter(s => s.t > 0); ch = n !== this.subs.length; if (ch) this.drawSubs();
    this.symbols(a, ap, cam, symbology);
    if (this.tick++ % 4) return;
    const k = a.onGround && a.gs < 12 ? a.gs / KT : a.ias / KT, ft = a.pos.y / FT, card = dir.card();
    const html = card.title + card.targets.map(t => t.now + t.goal).join() + card.keys.join();
    if (html !== this.last) {
      this.last = html; const el = $('#card'); $('#card .ph').textContent = `Maya, first officer · ${card.phase}`; $('#card h2').textContent = card.title; $('#card .why').textContent = card.why;
      $('#card .tg').innerHTML = card.targets.map(t => `<div class="${t.ok ? 'ok' : ''}"><span>${esc(t.label)}</span><b>${esc(t.now)}</b><span>${esc(t.goal)}</span></div>`).join('');
      const ke = $('#card .keys'); ke.innerHTML = card.keys.map(([x, l]) => `<span><kbd>${esc(x)}</kbd>${esc(l)}</span>`).join(''); ke.classList.toggle('r', false);
      if (card.title !== this.lastTitle) { this.lastTitle = card.title; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    }
    const S = spdAt(ap.s), A = altAt(ap.s), roll = a.onGround;
    $('#spd b').textContent = String(Math.round(k)); const se = $('#spd em'); se.textContent = roll ? '' : `aim ${Math.round(S)}`; se.className = Math.abs(k - S) < 10 ? 'ok' : '';
    $('#alt b').textContent = Math.round(ft < 1000 ? ft : Math.round(ft / 10) * 10).toLocaleString('en-IN'); const ae = $('#alt em'); const vs = Math.round(a.vs / FT * 60 / 50) * 50; ae.textContent = roll ? '' : `${vs > 0 ? '+' : vs < 0 ? '−' : ''}${Math.abs(vs)} fpm · aim ${(Math.round(A / 50) * 50).toLocaleString('en-IN')}`; ae.className = Math.abs(ft - A) < 180 ? 'ok' : '';
    $('#hdg').textContent = String(Math.round(a.psi / DEG) % 360 || 360).padStart(3, '0') + '°';
    const f = FIXES.find(q => q.s > ap.s + 200) ?? FIXES[FIXES.length - 1]; $('#next').textContent = `${f.name === 'VOGO' ? 'Goa runway 08' : f.name} ${(Math.max(0, f.s - ap.s) / 1852).toFixed(1)} nm${warp > 1 ? `  ·  time ×${warp}` : ''}`;
    $('#prog').style.width = clamp(ap.s / S_END, 0, 1) * 100 + '%'; $('#comf').style.width = dir.comfort + '%';
    const c = (l: string, v: string, cl = '') => `<div class="${cl}">${l}<b>${v}</b></div>`; const moving = Math.abs(a.flapIdx - a.flapPos) > 0.03, gm = a.gearPos > 0.03 && a.gearPos < 0.97;
    $('#sys').innerHTML = (ap.on ? c('Autopilot', 'On', 'on') : '') + c('Brakes', a.parking ? 'Park' : a.brake > 0.1 ? 'On' : a.spoilerPos > 0.6 ? 'Auto' : 'Off', a.parking || a.brake > 0.1 ? 'hot' : '') + c('Spoilers', a.spoilerPos > 0.1 ? 'Out' : a.spoilerArmed ? 'Armed' : 'In', a.spoilerPos > 0.1 ? 'hot' : a.spoilerArmed ? 'on' : '') + c('Gear', gm ? '· · ·' : a.gearPos > 0.5 ? 'Down' : 'Up', gm ? 'hot' : a.gearPos > 0.5 ? 'on' : '') + c('Flaps', FLAPS[a.flapIdx].name, moving ? 'hot' : a.flapIdx ? 'on' : '') + c('Thrust', a.reverse ? 'Rev' : Math.round(a.throttle * 100) + '%', a.reverse ? 'hot' : '');
    const w = $('#warn'); w.classList.toggle('on', !!dir.warning); if (dir.warning) w.textContent = dir.warning;
    this.drawMap(a, ap);
  }
  private drawMap(a: Aircraft, ap: Autopilot) {
    const g = this.map.getContext('2d')!, W = 440, H = 300, z = a.agl < 500 && Math.min(ap.s, S_END - ap.s) < 9000 ? 3.2 : 1.55; g.fillStyle = '#1c4876'; g.fillRect(0, 0, W, H); g.save(); g.translate(W / 2, H * 0.66); g.rotate(-a.psi); g.scale(z, z);
    const mx = (x: number) => (x - a.pos.x) * Hud.K, mz = (y: number) => (y - a.pos.z) * Hud.K; g.imageSmoothingEnabled = true; g.drawImage(this.base, mx(Hud.X0), mz(Hud.Z0));
    g.strokeStyle = '#ffb52e'; g.lineWidth = 6 / z; g.lineJoin = 'round'; g.beginPath(); for (let i = Math.max(0, ap.idx - 2); i < Math.min(PATH.length, ap.idx + 330); i += 4) g.lineTo(mx(PATH[i].x), mz(PATH[i].z)); g.stroke(); const e = PATH[PATH.length - 1]; g.lineTo(mx(e.x), mz(e.z));
    for (const f of [FIXES[0], FIXES[FIXES.length - 1]]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(mx(f.x), mz(f.z), 7 / z, 0, 7); g.fill(); }
    g.restore(); g.save(); g.translate(W / 2, H * 0.66); g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 14); g.lineTo(0, 7); g.lineTo(-12, 14); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
  private v = new THREE.Vector3(); private q = new THREE.Vector3();
  /** Flight-path marker (where you are going) and the amber ring (where you should be going). */
  private symbols(a: Aircraft, ap: Autopilot, cam: THREE.PerspectiveCamera, on: boolean) {
    const c = this.sym, dpr = Math.min(2, devicePixelRatio), W = innerWidth, H = innerHeight; if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); } const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (!on || a.gs < 25 || a.crashed) return;
    const scr = (v: THREE.Vector3) => { const p = v.project(cam); return p.z > 1 || p.z < -1 ? null : [(p.x + 1) * W / 2, (1 - p.y) * H / 2] as const; };
    const mark = scr(this.v.copy(a.vel).normalize().multiplyScalar(2000).add(cam.position));
    const look = Math.min(S_END, ap.s + a.gs * 7 + 120); let i = ap.idx; while (i < PATH.length - 1 && PATH[i].s < look) i++; const p = PATH[i];
    this.q.set(p.x, altAt(look) * FT + 2.9, p.z).sub(a.pos); const ringOn = !a.onGround && a.airborneFor > 1.5 && S_END - ap.s > 420; const d = scr(this.q.normalize().multiplyScalar(2000).add(cam.position));
    g.lineCap = 'round'; g.shadowColor = 'rgba(6,12,34,.6)'; g.shadowBlur = 5;
    const fade = clamp((S_END - ap.s - 1100) / 2200, 0, 1); if (ringOn && fade > 0) { g.globalAlpha = fade; let x: number, y: number, off = false; if (d) { [x, y] = d; } else { x = W / 2 - Math.sign(ap.xte) * W; y = H / 2; } const m = 90; if (x < W * 0.28 || x > W * 0.78 || y < m || y > H - 150) { off = true; x = clamp(x, W * 0.28, W * 0.78); y = clamp(y, m, H - 150); }
      const near = mark ? Math.hypot(mark[0] - x, mark[1] - y) < 24 : false; g.strokeStyle = near ? '#7dffa6' : '#ffb52e'; g.lineWidth = 2.5 + fade; g.beginPath(); g.arc(x, y, 24, 0, 7); g.stroke();
      if (mark && !near) { const an = Math.atan2(y - mark[1], x - mark[0]), dist = Math.hypot(x - mark[0], y - mark[1]); if (dist > 70 || off) { g.lineWidth = 2; g.globalAlpha = 0.7; g.setLineDash([2, 9]); g.beginPath(); g.moveTo(mark[0] + Math.cos(an) * 22, mark[1] + Math.sin(an) * 22); g.lineTo(x - Math.cos(an) * 27, y - Math.sin(an) * 27); g.stroke(); g.setLineDash([]); g.globalAlpha = fade; } } g.globalAlpha = 1; }
    if (mark && !a.onGround) { const [x, y] = mark; g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.save(); g.translate(x, y); g.rotate(a.phi * 0.999); const near = clamp((S_END - ap.s - 600) / 2400, 0, 1); g.globalAlpha = 0.6 + 0.4 * near; g.scale(0.62 + 0.38 * near, 0.62 + 0.38 * near); g.beginPath(); g.arc(0, 0, 8, 0, 7); g.moveTo(-9, 0); g.lineTo(-26, 0); g.moveTo(9, 0); g.lineTo(26, 0); g.moveTo(0, -9); g.lineTo(0, -17); g.stroke(); g.restore(); }
    g.shadowBlur = 0;
  }
}
