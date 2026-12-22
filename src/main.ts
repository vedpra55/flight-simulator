import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '../node_modules/@fontsource/big-shoulders-display/latin-900.css';
import './style.css';
import * as THREE from 'three';
import { Aircraft, CrashKind, Touchdown } from './sim/aircraft';
import { Autopilot } from './sim/autopilot';
import { DEG, FT, GLIDE, GOA, KT, MUMBAI, PATH, S_END, TDZ, altAt, fromRunway, spdAt } from './sim/layout';
import { clamp, ground, lerp, smooth } from './sim/terrain';
import { Environment } from './world/env';
import { buildScenery, buildTerrain } from './world/land';
import { Airport } from './world/airport';
import { Clouds } from './world/clouds';
import { Effects } from './world/fx';
import { Exterior, parkedJet } from './craft/exterior';
import { Cabin, Cockpit } from './craft/interior';
import { Director } from './director';
import { Hud } from './ui/hud';
import { Input } from './input';
import { Sound } from './audio';
import { View } from './render';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
type Cam = 'cockpit' | 'chase' | 'window' | 'cabin' | 'flyby';
const CAMS: Cam[] = ['cockpit', 'chase', 'window', 'cabin', 'flyby'];
type Mode = 'load' | 'menu' | 'intro' | 'fly' | 'crash' | 'end';

const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-hover: hover)').matches;
const opt = { vol: 0.8, voice: true, gates: true, inv: false, q: touch ? 'low' : 'med' };
try { Object.assign(opt, JSON.parse(localStorage.getItem('goa-bound') ?? '{}')); } catch { /* private mode */ }
const Q = { low: { r: 1, sh: 1024, dens: 0.55, ms: 2, cl: 0.6 }, med: { r: 1.5, sh: 2048, dens: 0.85, ms: 4, cl: 1 }, high: { r: 2, sh: 4096, dens: 1, ms: 4, cl: 1.25 } }[opt.q as 'low' | 'med' | 'high'] ?? { r: 1.5, sh: 2048, dens: 0.85, ms: 4, cl: 1 };

const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.05, 200000);
const view = new View($<HTMLCanvasElement>('#gl'), scene, cam, Q.ms);
const snd = new Sound(), input = new Input($('#gl')), a = new Aircraft(), ap = new Autopilot();
let hud: Hud, env: Environment, ext: Exterior, cabin: Cabin, deck: Cockpit, fx: Effects, clouds: Clouds, dir: Director, scenery: ReturnType<typeof buildScenery>, ports: Airport[];
const craft = new THREE.Group(); scene.add(craft);

let mode: Mode = 'load', paused = false, view1: Cam = 'cockpit', time = 0, introT = 0, warp = 1, slow = 1, endT = 0, shake = 0, hit = 0, cockpitCam: Cam = 'cockpit';
let quick = false; const flyby = new THREE.Vector3(); let gateIdx = 0;

// ---------- loading, in slices so the bar moves ----------
async function boot() {
  const bar = $('#loadB'), txt = $('#loadT'); const step = (p: number, t: string) => new Promise<void>(r => { bar.style.width = p + '%'; txt.textContent = t; setTimeout(r, 30); });
  try { await Promise.race([Promise.all(['600 20px "Barlow Condensed"', '700 20px "Barlow Condensed"', '900 20px "Big Shoulders Display"'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 2500))]); } catch { /* fallback fonts */ }
  await step(8, 'Filling the Arabian Sea'); env = new Environment(scene, view.renderer, Q.sh);
  await step(26, 'Building the Konkan coast'); buildTerrain(scene, env.oceanMat.uniforms.uT as { value: number });
  await step(48, 'Raising Mumbai, planting palms in Goa'); scenery = buildScenery(scene, Q.dens); a.hitTest = scenery.hit;
  await step(68, 'Painting runways'); ports = [new Airport(scene, MUMBAI, parkedJet), new Airport(scene, GOA, i => parkedJet(i + 1))];
  await step(78, 'Rolling out the jet'); const an = view.renderer.capabilities.getMaxAnisotropy(); ext = new Exterior(an); craft.add(ext.root);
  await step(86, 'Boarding passengers'); cabin = new Cabin(); deck = new Cockpit(); craft.add(cabin.root, deck.root);
  await step(93, 'Stirring up clouds'); clouds = new Clouds(scene, env, Q.cl); fx = new Effects(scene); hud = new Hud();
  dir = new Director(a, ap, snd, (w, t, k) => { if (mode !== 'menu') hud.subtitle(w, t, k); }); a.onTouch = touched; fx.showGates = opt.gates; ui();
  view.resize(Math.min(devicePixelRatio, Q.r)); fx.resize(innerHeight * view.ratio); menu(); await step(100, 'Ready');
  addEventListener('resize', () => { view.resize(); fx.resize(innerHeight * view.ratio); });
  (window as any).game = { goa: GOA, a, ap, dir, env, cam, view, scene, path: PATH, cam1: setCam, frame, begin, approach, input, get mode() { return mode; } };
  last = performance.now(); requestAnimationFrame(loop); document.body.classList.add('ready');
}

// ---------- flow ----------
const show = (id: string | null) => { for (const s of ['menu', 'pause', 'controls', 'settings', 'end']) $('#' + s).hidden = s !== id; if (id) $('#' + id).scrollTop = 0; document.body.classList.toggle('ended', id === 'end'); if (id === 'end') document.body.classList.remove('cine'); };
function common() { fx.clear(); snd.hush(); hud.clearSubs(); dir.reset(); ap.on = ap.athr = false; warp = slow = 1; endT = 0; hit = 0; shake = 0; gateIdx = 0; paused = false; craft.visible = true; a.wind.set(1.6, 0, 0.6); a.gust = 0.45; view.grade.uniforms.uDead.value = 0; document.body.classList.remove('crash', 'cine'); snd.duck(false); }
function menu() { mode = 'menu'; common(); a.resetTakeoff(); a.lights = true; ap.track(a, true); $('#hud').hidden = true; setCam('chase'); show('menu'); env.setTime(0.72); snd.music(true); }
function begin() { snd.init(); mode = 'intro'; quick = false; common(); a.resetTakeoff(); ap.track(a, true); show(null); $('#hud').hidden = false; introT = 0; env.setTime(0.08); document.body.classList.add('cine'); snd.music(true, 0.26); setCam('cabin'); }
function introShots(dt: number) {
  const p = introT; introT += dt; const at = (t: number) => p <= t && introT > t;
  if (at(1.2)) snd.chime(); if (at(2.1)) dir.talk('Cabin crew', 'Welcome aboard Jazz 427 to Goa. Seat belts fastened, please. Cabin crew, seats for departure.', 'crew');
  if (at(7.2)) setCam('chase'); if (at(15)) flight();
}
function flight() { if (mode !== 'intro') return; mode = 'fly'; document.body.classList.remove('cine'); snd.music(false); setCam('cockpit'); }
function approach(far = false) {
  snd.init(); const flying = mode === 'fly' && !a.crashed, wasAp = ap.on; common(); show(null); $('#hud').hidden = false; mode = 'fly'; snd.music(false);
  if (far) { const s = S_END - 21800; let i = PATH.findIndex(p => p.s > s); const p = PATH[i]; a.resetAir(p.x, p.z, altAt(p.s) + 9, Math.atan2(p.tx, -p.tz) / DEG, spdAt(p.s), 0, 1); a.gust = 0.45; ap.track(a, true); dir.jump('ils'); if (wasAp || !flying) { ap.engage(a); } else ap.athr = false; quick = quick || !flying; }
  else { const d = 9300, q = fromRunway(GOA, -GOA.length / 2 + TDZ - d, 0); a.resetAir(q.x, q.z, (GOA.elev + d * Math.tan(GLIDE)) / FT + 9, GOA.heading, 142, -3, 5, true); a.throttle = 0.5; a.n1 = [0.6, 0.6]; a.spoilerArmed = true; ap.track(a, true); dir.jump('ctl'); quick = true; }
  a.lights = true; gateIdx = fx.gateS.findIndex(s => s > ap.s); setCam('cockpit');
}
function touched(t: Touchdown) {
  const k = clamp(t.fpm / 700, 0.1, 1); snd.touchdown(k); shake = Math.max(shake, 0.25 + k); hit = k * 0.5; const v = new THREE.Vector3();
  for (const l of a.legs) if (!l.nose) { v.copy(l.p).applyQuaternion(a.quat).add(a.pos); fx.tyre(v.x, ground(v.x, v.z), v.z, a.vel, 0.7 + k); }
}
const CAUSE: Record<CrashKind, [string, string]> = {
  water: ['In the water', 'You were too low over the sea. Keep two white and two red lights on the way in.'], hard: ['Too hard', 'The wheels hit at over 1,200 feet a minute. Raise the nose a little at 30 feet.'], gearup: ['Wheels up', 'The landing gear was not down. Press G about seven miles out.'],
  wing: ['Wingtip strike', 'The bank was too steep near the ground. Level the wings before the runway.'], terrain: ['Off the runway', 'You ran out of tarmac or hit the ground early. Follow the gates to the numbers.'], nose: ['Nose first', 'You pushed the nose down at touchdown. Hold it slightly up and let her settle.'], building: ['Hit a building', 'Stay over the runway line until you are above the city.'],
};
function crash() {
  mode = 'crash'; endT = 0; slow = 0.22; setCam('chase'); snd[a.crashed === 'water' ? 'splash' : 'boom'](); fx.crash(a, []); craft.visible = false; shake = 2.2; hit = 1; ap.on = false; hud.clearSubs(); snd.hush(); document.body.classList.add('cine', 'crash');
}
function stats(rows: [string, string, string?][]) { $('#eStats').innerHTML = rows.map(([l, v, c]) => `<div class="${c ?? ''}"><dt>${l}</dt><dd>${v}</dd></div>`).join(''); }
const acts = (l: [string, string][]) => ($('#eActs').innerHTML = l.map(([d, t], i) => `<button ${i ? '' : 'class="go"'} data-do="${d}">${t}</button>`).join(''));
function crashScreen() { const [t, w] = CAUSE[a.crashed!]; $('#eMark').textContent = 'Flight 427 did not make it'; $('#eTitle').textContent = t; $('#eLead').textContent = w; stats([['Speed', `${Math.round(a.ias / KT)} <small>kt</small>`], ['Vertical speed', `${Math.round(a.vs / FT * 60)} <small>fpm</small>`]]); const late = ap.s > S_END / 2; acts(late ? [['approach', 'Try the landing again'], ['far', 'From the approach'], ['menu', 'Main menu']] : [['start', 'Try again'], ['approach', 'Practise the landing'], ['menu', 'Main menu']]); show('end'); snd.music(true, 0.12); mode = 'end'; }
function landed() {
  mode = 'end'; endT = 0; const td = a.touchdowns[0], fpm = Math.max(...a.touchdowns.map(t => t.fpm)), off = Math.abs(td.across), zone = td.along, goa = td.runway === 'VOGO';
  const sc = (v: number, best: number, worst: number) => clamp(1 - (v - best) / (worst - best), 0, 1); const gate = dir.gatesSeen ? dir.gatesHit / dir.gatesSeen : 1;
  let score = sc(fpm, 160, 720) * 38 + sc(off, 1.5, 18) * 18 + sc(Math.abs(zone - 420), 170, 900) * 16 + dir.comfort * 0.14 + gate * 14; if (a.touchdowns.length > 1) score -= 5; if (a.tailstrike) score -= 10; if (!goa) score *= 0.3; score = Math.round(clamp(score, 0, 100));
  const t = !goa ? 'Wrong field' : fpm < 170 ? 'Butter' : fpm < 330 ? 'Smooth' : fpm < 560 ? 'Firm' : 'Rough'; $('#eMark').innerHTML = goa ? 'Welcome to Goa, Captain' : 'You are on the ground, but not in Goa'; $('#eTitle').textContent = t;
  $('#eLead').textContent = !goa ? 'Everyone is safe. The beach will have to wait.' : fpm < 170 ? 'Row 12 did not wake up.' : fpm < 330 ? 'A landing the whole crew will take credit for.' : fpm < 560 ? 'On the ground, on the centreline of a holiday.' : 'Everyone walked off. A little more flare next time.';
  let best = 0; try { best = +(localStorage.getItem('goa-best') ?? 0); if (score > best) localStorage.setItem('goa-best', String(score)); } catch { /* fine */ }
  const c = (g: boolean, b: boolean) => (g ? 'good' : b ? 'bad' : ''); stats([['Score', `${score} <small>/ 100</small>`, c(score > 80, score < 45)], ['Touchdown', `${Math.round(fpm)} <small>fpm</small>`, c(fpm < 200, fpm > 560)], ['Off centreline', `${off.toFixed(1)} <small>m</small>`, c(off < 4, off > 14)], ['Past the threshold', `${Math.round(zone)} <small>m</small>`, c(Math.abs(zone - 420) < 220, zone > 1200 || zone < 0)], ['Gates flown', `${dir.gatesHit} <small>/ ${dir.gatesSeen}</small>`], ['Passenger comfort', `${Math.round(dir.comfort)}<small>%</small>`, c(dir.comfort > 85, dir.comfort < 50)], ['Best score', `${Math.max(best, score)}`]]);
  acts(quick ? [['approach', 'Land again'], ['start', 'Fly the full route'], ['menu', 'Main menu']] : [['start', 'Fly again'], ['approach', 'Practise the landing'], ['menu', 'Main menu']]);
  snd.applause(); snd.chime(); hud.clearSubs(); document.body.classList.add('cine'); setCam('chase'); setTimeout(() => { if (mode === 'end' && !a.crashed) { show('end'); snd.music(true); } }, 3200);
}

// ---------- input ----------
function setCam(c: Cam) { view1 = c; input.look.x = input.look.y = 0; input.zoom = 1; camInit = true; document.body.classList.toggle('calm', c === 'cabin' || c === 'window'); if (c === 'flyby') placeFlyby(); snd.setSeat(c === 'cockpit' ? 'in' : c === 'cabin' || c === 'window' ? 'cabin' : 'out'); if (mode === 'fly') cockpitCam = c; }
function placeFlyby() { const f = a.vel.lengthSq() > 25 ? a.vel.clone().setY(0).normalize() : new THREE.Vector3(0, 0, -1).applyQuaternion(a.quat); const s = Math.max(60, a.gs * 3.2); flyby.copy(a.pos).addScaledVector(f, s).add(new THREE.Vector3(-f.z, 0, f.x).multiplyScalar(a.agl > 60 ? 45 : 48)); flyby.y = Math.max(ground(flyby.x, flyby.z) + 2.2, a.agl > 60 ? a.pos.y + a.vel.y * 3 - 8 : 0); }
function command(k: string, shift = false) {
  if (mode === 'intro') { if (['enter', 'space', 'escape'].includes(k)) flight(); return; }
  if (mode !== 'fly') return; if (k === 'escape') { pause(!paused); return; } if (paused) return;
  switch (k) {
    case 'i': if (a.onGround) { const on = !a.engineOn[0]; if (!on && a.gs > 1) break; a.engineOn = [on, on]; snd.click(); } break;
    case 'v': case ']': if (shift) return command('x'); if (a.flapIdx < 5) { a.flapIdx++; snd.click(); } break;
    case 'x': case '[': if (a.flapIdx > 0 && !(a.onGround && a.gs > 20)) { a.flapIdx--; snd.click(); } break;
    case 'g': if (a.onGround) { snd.warn(); break; } a.gearDown = !a.gearDown; snd.click(); setTimeout(() => snd.thunk(), a.gearDown ? 5900 : 6100); break;
    case 'b': if (a.onGround || a.spoilerArmed || a.gearDown) a.spoilerArmed = !a.spoilerArmed; else a.speedbrake = !a.speedbrake; snd.click(); break;
    case 'p': if (a.onGround) { a.parking = !a.parking; snd.click(); } break;
    case 'l': a.lights = !a.lights; snd.click(); break;
    case 'z': if (ap.on) { ap.disengage(a); ap.athr = false; snd.apDisc(); warp = 1; } else if (!a.onGround && a.agl > 90) { ap.engage(a); snd.click(); } else snd.warn(); break;
    case 't': ap.athr = !ap.athr; snd.click(); break;
    case 'c': setCam(CAMS[(CAMS.indexOf(view1) + 1) % 5]); break;
    case '1': case '2': case '3': case '4': case '5': setCam(CAMS[+k - 1]); break;
    case 'h': document.body.classList.toggle('nohud'); break;
    case 'k': fx.showGates = opt.gates = !opt.gates; break;
    case 'enter': dir.ack(); break;
    case 'n': if (warp > 1) warp = 1; else if (ap.on && ap.s > 16000 && ap.s < S_END - 26000) warp = 4; else snd.warn(); break;
    case 'j': if (!a.onGround && (ap.s > 20000 || dir.warning.includes('missed'))) { document.body.classList.add('black'); setTimeout(() => { approach(true); document.body.classList.remove('black'); }, 650); } break;
  }
}
input.onKey = command;
function pause(p: boolean) { paused = p; snd.duck(p); show(p ? 'pause' : null); if (p) snd.hush(); }
let backTo = 'menu';
document.addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]'); if (!b) return; snd.init(); snd.setVolume(opt.vol); snd.ui(); b.blur(); const d = b.dataset.do!;
  if (d === 'start') begin(); else if (d === 'approach') { quick = true; approach(false); } else if (d === 'far') approach(true); else if (d === 'menu') menu(); else if (d === 'resume') pause(false); else if (d === 'controls' || d === 'settings') { backTo = $('#menu').hidden ? 'pause' : 'menu'; show(d); } else if (d === 'back') show(backTo);
});
addEventListener('pointerdown', () => { if (mode === 'menu') { snd.init(); snd.setVolume(opt.vol); snd.music(true); } else if (mode === 'intro' && introT > 1) flight(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'fly' && !paused) pause(true); });

function ui() {
  const keys: [string, string][] = [['Nose down / up', 'W S'], ['Bank left / right', 'A D'], ['Rudder', 'Q E'], ['Thrust up / down', 'R F'], ['Reverse, on the ground', 'F'], ['Wheel brakes', 'Space'], ['Flaps down / up', 'V X'], ['Landing gear', 'G'], ['Spoilers', 'B'], ['Parking brake', 'P'], ['Engines', 'I'], ['Lights', 'L'], ['Autopilot', 'Z'], ['Autothrottle', 'T'], ['Answer the radio', 'Enter'], ['Next camera', 'C'], ['Cockpit, chase, window, cabin, flyby', '1–5'], ['Look around', 'Drag'], ['Zoom', 'Wheel'], ['Speed up time in cruise', 'N'], ['Skip to the approach', 'J'], ['Gates on / off', 'K'], ['Hide the display', 'H'], ['Pause', 'Esc']];
  $('#keylist').innerHTML = keys.map(([l, k]) => `<p>${l}<span>${k.split(' ').map(x => `<kbd>${x}</kbd>`).join('')}</span></p>`).join('');
  const save = () => { try { localStorage.setItem('goa-bound', JSON.stringify(opt)); } catch { /* fine */ } }; const el = <T extends HTMLElement>(i: string) => $<T>('#' + i);
  const v = el<HTMLInputElement>('oVol'), vo = el<HTMLInputElement>('oVoice'), g = el<HTMLInputElement>('oGates'), n = el<HTMLInputElement>('oInv'), q = el<HTMLSelectElement>('oQ'); v.value = String(opt.vol); vo.checked = opt.voice; g.checked = opt.gates; n.checked = opt.inv; q.value = opt.q; snd.volume = opt.vol; snd.voices = opt.voice; input.invert = opt.inv;
  v.oninput = () => { opt.vol = +v.value; snd.setVolume(opt.vol); save(); }; vo.onchange = () => { opt.voice = snd.voices = vo.checked; save(); }; g.onchange = () => { opt.gates = fx.showGates = g.checked; save(); }; n.onchange = () => { opt.inv = input.invert = n.checked; save(); }; q.onchange = () => { opt.q = q.value as 'low'; save(); view.resize(Math.min(devicePixelRatio, { low: 1, med: 1.5, high: 2 }[opt.q as 'low'])); fx.resize(innerHeight * view.ratio); };
  $('#menuBtn').onclick = () => command('escape');
  // touch controls
  const on = () => { document.body.classList.add('touch'); }; if (touch) on(); addEventListener('touchstart', on, { once: true });
  const st = $('#stick'), kn = $('#stick i'); const mv = (e: PointerEvent) => { const r = st.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } input.stick.x = x; input.stick.y = y; kn.style.transform = `translate(${x * 44}px,${y * 44}px)`; }; st.onpointerdown = e => { st.setPointerCapture(e.pointerId); input.stick.on = true; mv(e); }; st.onpointermove = e => { if (input.stick.on) mv(e); }; st.onpointerup = st.onpointercancel = () => { input.stick = { x: 0, y: 0, on: false }; kn.style.transform = ''; };
  const th = $('#thr'); let td = false; const tm = (e: PointerEvent) => { const r = th.getBoundingClientRect(); a.throttle = clamp(1 - (e.clientY - r.top - 8) / (r.height - 16), 0, 1); ap.athr = false; }; th.onpointerdown = e => { th.setPointerCapture(e.pointerId); td = true; tm(e); }; th.onpointermove = e => { if (td) tm(e); }; th.onpointerup = () => (td = false);
  const T: [string, string][] = [['enter', 'Radio'], ['i', 'Engines'], ['p', 'Park brake'], ['z', 'Autopilot'], ['v', 'Flaps +'], ['x', 'Flaps −'], ['g', 'Gear'], ['b', 'Spoilers'], ['l', 'Lights'], ['c', 'Camera'], ['rev', 'Reverse'], ['brk', 'Brakes']]; $('#tb').innerHTML = T.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('');
  $('#tb').querySelectorAll<HTMLElement>('button').forEach(b => { const k = b.dataset.t!; b.onpointerdown = e => { e.preventDefault(); if (k === 'brk') input.tBrake = true; else if (k === 'rev') input.tRev = true; else command(k); }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => { if (k === 'brk') input.tBrake = false; if (k === 'rev') input.tRev = false; }; });
}
const KEYMAP: Record<string, string> = { Enter: 'enter', I: 'i', P: 'p', Z: 'z', V: 'v', X: 'x', G: 'g', B: 'b', L: 'l', C: 'c' };

// ---------- cameras ----------
let camInit = true; const cp = new THREE.Vector3(), cl = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), e1 = new THREE.Euler(0, 0, 0, 'YXZ'); let fov = 55, orbit = 0;
const chaseDir = new THREE.Vector3(); const lastPos = new THREE.Vector3();
function camera(dt: number, real: number) {
  const L = input.look; if (view1 === 'chase' && !L.drag && L.idle > 3.5 && mode === 'fly') { const k = Math.exp(-real * 1.6); L.x = Math.atan2(Math.sin(L.x), Math.cos(L.x)) * k; L.y *= k; }
  shake *= Math.exp(-real * 3.2); const rum = a.onGround && !a.crashed ? clamp(a.gs / 75, 0, 1) * 0.35 : 0, buf = a.stall ? 0.5 : 0, sk = (shake + rum + buf + (a.spoilerPos > 0.1 && !a.onGround ? 0.15 : 0)) * (paused ? 0 : 1); const j = (n: number) => (Math.sin(time * 47 + n * 9) + Math.sin(time * 71 + n * 4) + (Math.random() - 0.5)) * 0.4;
  let wantFov = 55; const inside = view1 === 'cockpit' || view1 === 'window' || view1 === 'cabin';
  if (mode === 'menu') {
    orbit += real * 0.05; const an = -0.62 + Math.sin(orbit) * 0.2; v1.set(Math.sin(an) * 27, -1.35 + Math.sin(orbit * 0.7) * 0.4, -Math.cos(an) * 29).applyQuaternion(a.quat).add(a.pos); cam.position.copy(v1); const wide = innerWidth > innerHeight; v2.set(wide ? 9.5 : 0, wide ? 1.6 : -5, -4).applyQuaternion(a.quat).add(a.pos); cam.lookAt(v2); wantFov = wide ? 40 : 62;
  } else if (mode === 'intro' && view1 === 'chase') {
    const t = introT - 7.2; v1.set(lerp(-15, -10.5, t / 8), lerp(-1.7, 0.6, t / 8), lerp(-15, -27, smooth(0, 8, t))).applyQuaternion(a.quat).add(a.pos); cam.position.copy(v1); v2.set(-1, -0.4, lerp(-3, -8, t / 8)).applyQuaternion(a.quat).add(a.pos); cam.lookAt(v2); wantFov = 44;
  } else if (inside) {
    const s = 0.012 * sk;
    if (view1 === 'cockpit') { v1.copy(Cockpit.EYE); e1.set(-0.13 - L.y, -L.x, 0); wantFov = 66 * input.zoom; }
    else if (view1 === 'window') { v1.set(-1.0, 0.44, 5.95); e1.set(-0.16 - L.y, 0.92 - L.x, 0); wantFov = 62 * input.zoom; }
    else { v1.set(0, 0.6, -11.1); e1.set(-0.09 - L.y, Math.PI - L.x, 0); if (mode === 'intro') { v1.z = lerp(-11.3, -9.9, introT / 7.2); } wantFov = 60 * input.zoom; }
    v1.x += j(1) * s; v1.y += j(2) * s - clamp((a.nz - 1) * 0.02, -0.03, 0.03); cam.position.copy(v1).applyQuaternion(a.quat).add(a.pos); q1.setFromEuler(e1); cam.quaternion.copy(a.quat).multiply(q1); cam.rotateZ(j(3) * s * 0.35); cam.rotateX(j(4) * s * 0.35);
  } else if (view1 === 'flyby' && mode === 'fly') {
    cam.position.copy(flyby); cam.lookAt(a.pos); const d = flyby.distanceTo(a.pos); wantFov = clamp(2 * Math.atan(34 / d) / DEG, 6, 60) * input.zoom; v2.copy(a.pos).sub(flyby); if (d > 520 && v2.dot(a.vel) > 0) placeFlyby();
  } else {
    // chase: trails the velocity vector so banks and pitch changes read clearly
    if (mode === 'crash' || (mode === 'end' && a.crashed)) { orbit += dt * 0.12; const R = 105 + endT * 4; v1.set(Math.sin(orbit) * R, 34 + endT * 2, Math.cos(orbit) * R).add(a.pos); v1.y = Math.max(v1.y, ground(v1.x, v1.z) + 12); cam.position.lerpVectors(cam.position, v1, camInit ? 1 : 1 - Math.exp(-real * 1.5)); cl.copy(a.pos).y += 9; cam.lookAt(cl); }
    else {
      v1.set(0, 0, -1).applyQuaternion(a.quat); if (a.gs > 20) v1.lerp(v2.copy(a.vel).normalize(), 0.55).normalize(); if (camInit) chaseDir.copy(v1); else chaseDir.lerp(v1, 1 - Math.exp(-dt * 2.6)).normalize();
      const yaw = Math.atan2(chaseDir.x, -chaseDir.z) + L.x + (mode === 'end' ? 2.5 + endT * 0.05 : 0), pit = clamp(Math.asin(clamp(chaseDir.y, -1, 1)) * 0.6 - 0.2 - L.y, -1.35, 0.6), D = 43 * input.zoom * (mode === 'end' ? 1.1 : 1);
      cp.set(-Math.sin(yaw) * Math.cos(pit) * D, -Math.sin(pit) * D + 1.5, Math.cos(yaw) * Math.cos(pit) * D).add(a.pos); cp.y = Math.max(cp.y, ground(cp.x, cp.z) + 1.4); cam.position.copy(cp); cl.copy(a.pos).addScaledVector(chaseDir, 9); cl.y += 2.2; if (mode === 'end') { v2.set(cp.z - cl.z, 0, cl.x - cp.x).normalize(); cl.addScaledVector(v2, innerWidth > innerHeight ? 13 : 0); cl.y -= 3; } cam.lookAt(cl); cam.rotateZ(-a.phi * 0.12); wantFov = 52 + clamp(a.gs / 130, 0, 1) * 7;
    }
    cam.position.x += j(1) * 0.05 * sk; cam.position.y += j(2) * 0.05 * sk;
  }
  if (!inside && mode !== 'menu') cam.position.y = Math.max(cam.position.y, ground(cam.position.x, cam.position.z) + 1);
  fov = camInit ? wantFov : lerp(fov, wantFov, 1 - Math.exp(-real * 6)); if (cam.aspect < 1 && inside) wantFov = Math.min(95, wantFov * 1.35); cam.fov = fov; cam.near = inside ? 0.05 : 0.6; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); camInit = false;
  // interiors replace the hull when we are inside it
  const cab = view1 === 'cabin' || view1 === 'window', seat = view1 === 'cockpit' && mode !== 'menu' && mode !== 'crash'; cabin.root.visible = cab; deck.root.visible = seat; ext.root.visible = !seat; ext.nonWing.forEach(o => (o.visible = !cab));
  const sc = env.sun.shadow.camera, half = inside ? 16 : mode === 'menu' ? 42 : a.agl > 400 ? 34 : 110; if (sc.right !== half) { sc.left = sc.bottom = -half; sc.right = sc.top = half; sc.updateProjectionMatrix(); env.sun.shadow.normalBias = half < 20 ? 0.012 : 0.05; }
}

// ---------- frame ----------
const sunS = new THREE.Vector3(), ray = new THREE.Raycaster(); let sunVis = 0, sunWant = 1, tick = 0, gearWas = 1;
function frame(real: number, render = true) {
  time += real; input.update(real); const dt = paused ? 0 : Math.min(real, 0.05) * slow;
  if (mode === 'intro') introShots(real);
  if (mode === 'fly' && !paused) {
    // pilot → aircraft
    const man = !ap.on; a.pitchIn = man ? input.pitch : 0; a.rollIn = man || a.onGround ? input.roll : 0; a.yawIn = input.yaw; a.brake = input.brake;
    if (ap.on && (Math.abs(input.pitch) > 0.6 || Math.abs(input.roll) > 0.6)) { ap.disengage(a); ap.athr = false; snd.apDisc(); warp = 1; dir.talk('Maya', 'Autopilot off. You have control.', 'fo'); }
    if (input.thr) { a.throttle = clamp(a.throttle + input.thr * 0.52 * dt, 0, 1); if (!ap.on) ap.athr = false; } a.reverse = a.onGround && a.throttle < 0.02 && a.touchdowns.length > 0 && a.gs > 9 && (input.has('f', 'pagedown', '-') || input.tRev || input.thr < -0.5); if (input.tRev && a.onGround && a.touchdowns.length) a.throttle = 0;
    if (ap.on && ap.s > S_END - 5000 && a.agl < 75) { ap.disengage(a); ap.athr = false; snd.apDisc(); dir.talk('Maya', 'Autopilot off. You have control.', 'fo'); }
    if (warp > 1 && (ap.s > S_END - 26000 || !ap.on)) warp = 1;
    for (let i = 0; i < warp && !a.crashed; i++) { ap.update(a, dt); a.update(dt); dir.update(dt); }
    while (gateIdx < fx.gateS.length && fx.gateS[gateIdx] < ap.s) { if (!a.onGround) { const s = fx.gateS[gateIdx], r = S_END - s < 17000 ? 60 : 135; dir.gatesSeen++; if (Math.hypot(ap.xte, a.pos.y - altAt(s) * FT) < r) { dir.gatesHit++; if (opt.gates) snd.gate(); } } gateIdx++; }
    if (a.gearPos > 0.03 !== gearWas > 0.03) gearWas = a.gearPos;
    if (a.crashed) crash(); else if (dir.done) landed();
  } else if (mode === 'crash') { endT += real; if (endT > 2.4) slow = lerp(slow, 0.8, real); view.grade.uniforms.uDead.value = smooth(0.4, 3.2, endT) * 0.86; if (endT > 4) crashScreen(); }
  else if (mode === 'end') { endT += real; if (!a.crashed) { a.throttle = 0; a.brake = 1; a.parking = true; a.reverse = false; a.update(dt); } }
  else if (mode === 'menu') { a.n1 = [0.24, 0.24]; }

  craft.position.copy(a.pos); craft.quaternion.copy(a.quat); craft.updateMatrixWorld(); camera(dt, real);
  if (mode !== 'menu' && mode !== 'intro') env.setTime(lerp(0.08, 1, smooth(0, S_END - 9000, ap.s)));
  env.update(time, cam.position, a.pos); ports.forEach(p => p.update(time, cam.position)); scenery.cull(cam.position); if (tick % 2 === 0) scenery.boats(time); clouds.update(cam.position); fx.update(a, dt, ap.s, cam.position);
  if (ext.root.visible) ext.update(a, time, Math.max(dt, 0.001)); if (deck.root.visible) deck.update(a, ap, time, dt, true); if (cabin.root.visible) cabin.update(time, a.nz, a.phi);
  if (!$('#hud').hidden) hud.update(a, ap, dir, cam, dt, mode === 'fly' && !paused && (view1 === 'cockpit' || view1 === 'chase') && !document.body.classList.contains('nohud'), warp);
  if (document.body.classList.contains('touch') && tick % 10 === 0) { $('#thr i').style.height = a.throttle * 100 + '%'; const want = mode === 'fly' ? dir.card().keys.map(k => KEYMAP[k[0]]) : []; document.querySelectorAll<HTMLElement>('#tb button').forEach(b => b.classList.toggle('hot', want.includes(b.dataset.t!))); }
  snd.update(a, real, cam.position.distanceTo(a.pos));
  // sun flare with a cheap occlusion ray against the airframe
  if (tick++ % 6 === 0) { sunS.copy(cam.position).addScaledVector(env.sunDir, 1000).project(cam); sunWant = sunS.z < 1 && sunS.z > -1 && Math.abs(sunS.x) < 1.15 && Math.abs(sunS.y) < 1.15 ? 1 : 0; if (sunWant) { ray.set(cam.position, env.sunDir); ray.far = 60; ray.near = 0.02; const o = view1 === 'cockpit' && deck.root.visible ? [deck.root] : ext.root.visible && !cabin.root.visible ? ext.nonWing : []; if (o.length && ray.intersectObjects(o, true).some(h => !h.uv || !(h.object as any).material.alphaTest || !holed(h.uv))) sunWant = 0; if (cabin.root.visible) sunWant *= 0.25; } }
  sunS.copy(cam.position).addScaledVector(env.sunDir, 1000).project(cam); sunVis = lerp(sunVis, sunWant, 1 - Math.exp(-real * 9)); const u = view.grade.uniforms; u.uSun.value.set(sunS.x * 0.5 + 0.5, sunS.y * 0.5 + 0.5, sunVis * 0.85); u.uSunC.value.copy(env.sun.color); u.uT.value = time % 10; hit *= Math.exp(-real * 4); u.uHit.value = hit;
  if (render) view.composer.render(real);
  lastPos.copy(a.pos);
}
/** Cockpit window openings, matching the painted shell. */
function holed(uv: THREE.Vector2) { const d = Math.abs((uv.x - 0.5) * 220), y = 1 - uv.y; return y > 0.15 && y < 0.78 && ((d > 1.8 && d < 45) || (d > 49 && d < 97)); }

let last = 0, slowF = 0, fastF = 0;
function loop(now: number) {
  const real = Math.min(0.1, (now - last) / 1000); last = now; frame(Math.max(real, 0.001)); requestAnimationFrame(loop);
  // drop resolution before dropping frames
  if (mode === 'fly' && !paused && real < 0.099) { if (real > 1 / 38) slowF++; else if (real < 1 / 56) fastF++; if (slowF + fastF > 150) { const max = Math.min(devicePixelRatio, { low: 1, med: 1.5, high: 2 }[opt.q as 'low'] ?? 1.5); if (slowF > 90 && view.ratio > 0.65) { view.resize(Math.max(0.65, view.ratio * 0.85)); fx.resize(innerHeight * view.ratio); } else if (fastF > 145 && view.ratio < max - 0.05) { view.resize(Math.min(max, view.ratio * 1.08)); fx.resize(innerHeight * view.ratio); } slowF = fastF = 0; } }
}
boot().catch(e => { console.error(e); $('#loadT').textContent = 'This browser could not start 3D graphics. Try Chrome, Edge or Safari with hardware acceleration on.'; });
