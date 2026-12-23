import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '../node_modules/@fontsource/big-shoulders-display/latin-900.css';
import './style.css';
import * as THREE from 'three';
import { Aircraft, CrashKind, Touchdown } from './sim/aircraft';
import { Autopilot } from './sim/autopilot';
import { DEG, DEST, FROM, FT, GOA, HILL, KT, MUMBAI, PALM, PATH, S_END, altAt, spdAt, toRunway } from './sim/layout';
import { type Level, LEVELS, loadSave, startAgain, startLeg, storeSave, unlocked, TARGET, TRIES } from './levels';
import { clamp, ground, lerp, smooth } from './sim/terrain';
import { Environment } from './world/env';
import { buildScenery, buildTerrain } from './world/land';
import { Airport } from './world/airport';
import { Strip } from './world/strip';
import { Happenings } from './world/happen';
import { Clouds } from './world/clouds';
import { Rain } from './world/rain';
import { G, loadAssets } from './assets';
import { Effects } from './world/fx';
import { Exterior, parkedJet } from './craft/exterior';
import { Cabin, Cockpit } from './craft/interior';
import { PropPlane } from './craft/prop';
import { FIELDS, type Job, PAINTS, RANKS, SHOP, WRECK, board, jobLevel, loadCareer, rankOf, rupees, settle, storeCareer } from './career';
import { Director } from './director';
import { Hud } from './ui/hud';
import { Input } from './input';
import { Sound } from './audio';
import { View } from './render';

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
type Cam = 'cockpit' | 'chase' | 'window' | 'cabin' | 'flyby';
const CAMS: Cam[] = ['cockpit', 'chase', 'window', 'cabin', 'flyby'];
type Mode = 'load' | 'menu' | 'brief' | 'intro' | 'cut' | 'fly' | 'crash' | 'end';

const opt = { vol: 0.8, voice: true, boxes: false, help: true, shake: true, inv: false, q: 'med' };
try { Object.assign(opt, JSON.parse(localStorage.getItem('goa-bound') ?? '{}')); } catch { /* private mode */ }
const Q = { low: { r: 1, sh: 1024, dens: 0.55, ms: 2, cl: 0.6 }, med: { r: 1.5, sh: 2048, dens: 0.85, ms: 4, cl: 1 }, high: { r: 2, sh: 4096, dens: 1, ms: 4, cl: 1.25 } }[opt.q as 'low' | 'med' | 'high'] ?? { r: 1.5, sh: 2048, dens: 0.85, ms: 4, cl: 1 };

const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, 1, 0.05, 200000);
const view = new View($<HTMLCanvasElement>('#gl'), scene, cam, Q.ms);
const snd = new Sound(), input = new Input($('#gl')), a = new Aircraft(), ap = new Autopilot();
let hud: Hud, env: Environment, ext: Exterior, cabin: Cabin, deck: Cockpit, fx: Effects, clouds: Clouds, rain: Rain, dir: Director, scenery: ReturnType<typeof buildScenery>, ports: { update(t: number, cam: THREE.Vector3): void }[], prop: PropPlane, happen: Happenings;
const craft = new THREE.Group(); scene.add(craft);

let mode: Mode = 'load', paused = false, view1: Cam = 'cockpit', time = 0, introT = 0, slow = 1, endT = 0, shake = 0, hit = 0, cockpitCam: Cam = 'cockpit';
let lv = 0, leg = 0, cutT = 0; /** what is being flown: a story flight, or a job when `lv` is -1 */ let cur: Level = LEVELS[0]; const career = loadCareer(); let jobs: Job[] = board(career); const save = loadSave(); let check: { a: ReturnType<Aircraft['save']>; d: ReturnType<Director['save']>; s: [number, number]; name: string } | null = null; let apT = 0, buff = 0; const accel = new THREE.Vector3(), velWas = new THREE.Vector3(); const flyby = new THREE.Vector3(); let gateIdx = 0;

// ---------- loading, in slices so the bar moves ----------
async function boot() {
  const bar = $('#loadB'), txt = $('#loadT'); const step = (p: number, t: string) => new Promise<void>(r => { bar.style.width = p + '%'; txt.textContent = t; setTimeout(r, 30); });
  try { await Promise.race([Promise.all(['600 20px "Barlow Condensed"', '700 20px "Barlow Condensed"', '900 20px "Big Shoulders Display"'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 2500))]); } catch { /* fallback fonts */ }
  await step(4, 'Unpacking the scenery'); await loadAssets(view.renderer.capabilities.getMaxAnisotropy());
  await step(12, 'Filling the Arabian Sea'); env = new Environment(scene, view.renderer, Q.sh);
  await step(26, 'Building the Konkan coast'); buildTerrain(scene);
  await step(48, 'Raising Mumbai, planting palms in Goa'); scenery = buildScenery(scene, Q.dens); a.hitTest = scenery.hit;
  await step(68, 'Painting runways'); ports = [new Airport(scene, MUMBAI, parkedJet), new Airport(scene, GOA, i => parkedJet(i + 1)), new Strip(scene, PALM), new Strip(scene, HILL)];
  await step(74, 'Waking up the Firefly'); prop = new PropPlane(); craft.add(prop.root);
  await step(78, 'Rolling out the jet'); const an = view.renderer.capabilities.getMaxAnisotropy(); ext = new Exterior(an); craft.add(ext.root);
  await step(86, 'Boarding passengers'); cabin = new Cabin(); deck = new Cockpit(); craft.add(cabin.root, deck.root);
  await step(93, 'Stirring up clouds'); clouds = new Clouds(scene, env, Q.cl); rain = new Rain(scene, Math.round(5200 * Q.cl)); fx = new Effects(scene); happen = new Happenings(scene, fx); hud = new Hud();
  dir = new Director(a, ap, snd, (w, t, k) => { if (mode !== 'menu') hud.subtitle(w, t, k); }, (k, t, d) => { hud.feed(k, t, d); if (k === 'good') snd.good(); else if (k === 'bad') snd.bad(); }); a.onTouch = touched; fx.showGates = opt.boxes; ui();
  view.resize(Math.min(devicePixelRatio, Q.r)); fx.resize(innerHeight * view.ratio); menu(); await step(100, 'Ready');
  addEventListener('resize', () => { view.resize(); fx.resize(innerHeight * view.ratio); });
  (window as any).game = { get dest() { return DEST; }, get end() { return S_END; }, a, ap, dir, env, cam, view, scene, path: PATH, alt: altAt, spd: spdAt, cam1: setCam, frame, input, open: openLevel, career, prop, happen, drop: TARGET, get miss() { return hud.miss; }, get from() { return FROM; }, set free(v: [number, number, number][] | null) { free = v; }, get free() { return free; }, pay: () => { a.touchdowns.push({ fpm: 150, across: 1.2, along: 130, runway: DEST.name, crab: 0 } as Touchdown); landed(); }, job: (j: Partial<Job>) => { jobs = [{ ...board({ ...career, flown: Math.max(1, career.flown), at: j.from ?? career.at })[0], low: undefined, event: null, ...j }]; openJob(0); }, screen: { jobs: jobsScreen, hangar }, fly: startLevel, leg: startLegNow, LEVELS, get mode() { return mode; } };
  last = performance.now(); requestAnimationFrame(loop); document.body.classList.add('ready');
}

// ---------- flow ----------
const SCREENS = ['menu', 'levels', 'jobs', 'hangar', 'brief', 'pause', 'controls', 'settings', 'end'];
const show = (id: string | null) => { for (const s of SCREENS) $('#' + s).hidden = s !== id; if (id) $('#' + id).scrollTop = 0; document.body.classList.toggle('ended', id === 'end'); if (id === 'end') document.body.classList.remove('cine'); };
const L = () => cur, small = () => a.p.id === 'prop', owns = (id: string) => career.owned.includes(id);
/** Line above the title: which story flight this is, or which job. */
const tag = (t: string) => (cur.job ? `${cur.name} <b>${t || rupees(cur.job.pay)}</b>` : `Story flight ${cur.n} <b>${t || cur.name}</b>`), away = (): [string, string] => (cur.job ? ['jobs', 'Job board'] : ['levels', 'All flights']);
/** Which landing this is (1 to TRIES), and what went wrong with the last one. */
let tryNo = 1, lesson = '';
function common() { stuck = false; a.tough = cur.job && owns('wheels') ? 1.4 : 1; a.boost = cur.job && owns('engine') ? 1.22 : 1; prop.paint(career.paint); prop.load(cur.job?.kind ?? null, career.seed); happen.reset(); fx.clear(); snd.hush(); hud.clearSubs(); hud.clearFeed(); slow = 1; endT = 0; hit = shake = buff = 0; paused = false; craft.visible = true; view.grade.uniforms.uDead.value = 0; $('#cut').hidden = true; document.body.classList.remove('crash', 'cine'); snd.duck(false); }
/** Sky, sea, rain and light for the current level. */
function weather(k = leg) { const w = L().wx, t = L().legs[k].time; env.setWeather(t === undefined ? w : { ...w, time: t }); clouds.setWeather(w); }
/** The Firefly on the runway where you last left her, with the evening coming on. */
function menu() {
  mode = 'menu'; lv = -1; leg = 0; jobs = board(career); cur = jobLevel(jobs[0], career); common(); startLeg(cur, 0, a, ap); dir.begin(cur, 0); happen.reset(); prop.load(null); a.engineOn = [true, true]; a.lights = true; $('#hud').hidden = true; setCam('chase'); const sky = { ...LEVELS[0].wx, time: 0.8 }; env.setWeather(sky); clouds.setWeather(sky);
  $('#mMark').innerHTML = career.flown ? purse() : 'A flying career in India'; $('#mGo').textContent = career.flown ? 'Find a job' : 'Fly'; show('menu'); snd.music(true);
}
const purse = () => `At ${FIELDS[career.at].label} · ${rupees(career.money)} <b>${RANKS[rankOf(career.rep)].name}</b>`;
const WORD = ['Easy', 'Normal', 'Risky'];
function jobsScreen() {
  if (mode !== 'menu') menu(); jobs = board(career); $('#jMark').innerHTML = purse();
  $('#jobl').innerHTML = jobs.map((j, i) => `<button data-job="${i}"><svg viewBox="0 0 48 48">${ICON[jobLevel(j, career).icon]}</svg><span><b>${j.title}</b><small>${WORD[j.risk]} · to ${FIELDS[j.to].label} · ${j.line}</small></span><span class="pay">${rupees(j.pay)}</span></button>`).join('');
  const k = rankOf(career.rep), up = RANKS[k + 1]; $('#jNext').textContent = !career.flown ? 'Land this one and the full board opens.' : up ? `${up.rep - career.rep} more stars to become ${up.name}.` : 'Top rank for now. The private jet is coming next.'; show('jobs');
}
function hangar() {
  if (mode !== 'menu') menu(); $('#hMark').innerHTML = purse(); const row = (id: string, name: string, line: string, right: string, on: boolean, off = false) => `<button data-buy="${id}" ${off ? 'disabled' : ''} ${on ? 'aria-pressed="true"' : ''}>${/paint/i.test(name) ? `<i style="--a:${PAINTS[id === 'amber' ? 0 : SHOP.find(s => s.id === id)!.paint!].body};--b:${PAINTS[id === 'amber' ? 0 : SHOP.find(s => s.id === id)!.paint!].trim}"></i>` : `<svg viewBox="0 0 48 48">${id === 'wheels' ? '<circle cx="24" cy="24" r="15"/><circle cx="24" cy="24" r="6"/>' : ICON.engine.replace(/M9 9l30 30/, '')}</svg>`}<span><b>${name}</b><small>${line}</small></span><span class="pay${on ? ' own' : ''}">${right}</span></button>`;
  $('#shop').innerHTML = row('amber', 'Amber paint', 'The colour she came in', career.paint ? 'Use' : 'On her now', !career.paint) + SHOP.map(s => { const have = owns(s.id), on = have && (s.paint === undefined || s.paint === career.paint); return row(s.id, s.name, s.line, on ? (s.paint ? 'On her now' : 'Fitted') : have ? 'Use' : rupees(s.cost), on, !have && career.money < s.cost); }).join(''); show('hangar');
}
let menuX = 0;
function buy(id: string) {
  const s = SHOP.find(x => x.id === id); if (id === 'amber') career.paint = 0; else if (s && owns(id)) { if (s.paint) career.paint = s.paint; } else if (s && career.money >= s.cost) { career.money -= s.cost; career.owned.push(id); if (s.paint) career.paint = s.paint; snd.good(); } storeCareer(career); prop.paint(career.paint); hangar();
}
const ICON: Record<string, string> = {
  sun: '<circle cx="24" cy="24" r="8"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.300 11.300l3.500 3.500M33.200 33.200l3.500 3.500M11.300 36.700l3.500-3.500M33.200 14.800l3.500-3.500"/>', rain: '<path d="M14 28a8 8 0 1 1 2-15.700A10 10 0 0 1 35 15a6.500 6.500 0 0 1-1 13zM16 34l-2 6M25 34l-2 6M34 34l-2 6"/>',
  wind: '<path d="M6 18h24a5 5 0 1 0-5-5M6 26h32a5 5 0 1 1-5 5M6 34h16a4 4 0 1 1-4 4"/>', engine: '<circle cx="24" cy="24" r="17"/><circle cx="24" cy="24" r="4"/><path d="M24 20V7M28 24h13M24 28v13M20 24H7M9 9l30 30"/>',
  storm: '<path d="M14 26a8 8 0 1 1 2-15.700A10 10 0 0 1 35 13a6.500 6.500 0 0 1-1 13M26 21l-7 11h8l-5 10"/>', glide: '<path d="M4 14l38 6-18 6-7 11-2-13zM24 26L42 20M30 40h12"/>' };
const starSvg = (on: boolean, i = 0) => `<svg class="star${on ? ' on' : ''}" style="--i:${i}" viewBox="0 0 48 48"><path d="M24 3l6.500 13.700 15 2-11 10.300 2.800 14.800L24 36.500 10.700 43.800 13.500 29l-11-10.300 15-2z"/></svg>`;
function levels() { if (mode !== 'menu') menu(); $('#lvl').innerHTML = LEVELS.map((l, i) => `<button data-lv="${i}" ${unlocked(save, i) ? '' : 'disabled'}><span class="n">${l.n}</span><svg viewBox="0 0 48 48">${ICON[l.icon]}</svg><span><b>${l.name}</b><small>${unlocked(save, i) ? l.line : `Finish flight ${i} to unlock`}</small></span><span class="st">${unlocked(save, i) ? [0, 1, 2].map(k => starSvg(save.stars[i] > k)).join('') : 'Locked'}</span></button>`).join(''); show('levels'); }
/** Briefing: the plane is already out there in the weather while you read. */
function openLevel(i: number) { lv = i; cur = LEVELS[i]; brief(); }
function openJob(i: number) { lv = -1; cur = jobLevel(jobs[i], career); brief(); }
function brief() {
  leg = 0; check = null; mode = 'brief'; common(); place(); happen.reset(); weather(0); $('#hud').hidden = true; setCam('chase'); orbit = 0; const l = L(), w = l.wx;
  $('#bMark').innerHTML = l.job ? `${l.from} to ${l.to} <b>${rupees(l.job.pay)}</b>` : `Story flight ${l.n} <b>${l.from} to ${l.to}</b>`; $('#bTitle').textContent = l.name; $('#bTitle').className = l.name.length > 12 ? 'sm' : 'md'; $('#bLead').textContent = l.brief; $('#bBack').textContent = away()[1];
  const off = Math.abs(Math.sin((w.from - DEST.heading) * DEG)) > 0.7; $('#bWx').innerHTML = [['Wind', w.kt < 8 ? 'Light' : `${w.kt} kt${off ? ' sideways' : ''}`], ['Cloud', w.cover > 0.8 ? `Base ${w.base.toLocaleString('en-IN')} ft` : w.cover > 0.4 ? 'Broken' : 'Few'], ['You can see', w.vis > 20000 ? 'For miles' : `${(w.vis / 1000).toFixed(1)} km`], ['Runway', w.wet ? 'Wet' : l.job && DEST.small ? 'Short' : 'Dry'], ['Time', l.minutes]].map(([x, y]) => `<div><dt>${x}</dt><dd>${y}</dd></div>`).join('');
  $('#bTips').innerHTML = l.tips.map(t => `<li>${t}</li>`).join(''); show('brief'); snd.music(true, 0.2);
}
function place() { startLeg(L(), leg, a, ap); dir.begin(L(), leg); if (!a.onGround) ap.engage(a); }
function startLevel() { leg = 0; tryNo = 1; hud.fresh(); check = null; apT = 0; if (lv === 0) { intro(); return; } startLegNow(0); }
function intro() { mode = 'intro'; common(); startLeg(L(), 0, a, ap); dir.begin(L(), 0); weather(0); show(null); $('#hud').hidden = false; introT = 0; document.body.classList.add('cine'); snd.music(true, 0.26); setCam('cabin'); }
function introShots(dt: number) {
  const p = introT; introT += dt; const at = (t: number) => p <= t && introT > t;
  if (at(0.8)) snd.chime(); if (at(1.4)) dir.talk('Cabin crew', 'Welcome aboard Jazz 427 to Goa. Seat belts fastened, please.', 'crew');
  if (at(5.2)) setCam('chase'); if (at(10.5)) startLegNow(0);
}
function startLegNow(k: number) {
  leg = k; if (!k) tryNo = 1; mode = 'fly'; common(); startLeg(L(), k, a, ap); dir.begin(L(), k); if (!k) happen.reset(); weather(k); fx.layout(); show(null); $('#hud').hidden = false; snd.music(false); setCam(cockpitCam === 'window' || cockpitCam === 'cabin' || cockpitCam === 'flyby' ? 'cockpit' : cockpitCam); velWas.copy(a.vel); input.pitch = input.roll = 0; gateSync(); mark(k ? 'Approach' : 'Start', true);
}
const gateSync = () => { gateIdx = fx.gateS.findIndex(s => s > ap.s); if (gateIdx < 0) gateIdx = fx.gateS.length; };
/** Remember this moment, so a mistake costs seconds and not the whole flight. */
function mark(name: string, silent = false) { check = { a: a.save(), d: dir.save(), s: [ap.idx, ap.s], name }; if (!silent) hud.saved(); }
function reload() { if (!check) return startLegNow(leg); const c = check; black(() => { leg = c.d.leg; mode = 'fly'; common(); startLeg(L(), leg, a, ap); a.load(c.a); ap.idx = c.s[0]; ap.track(a); dir.load(c.d); weather(leg); fx.layout(); show(null); $('#hud').hidden = false; snd.music(false); setCam(cockpitCam); velWas.copy(a.vel); input.pitch = input.roll = 0; gateSync(); hud.feed('info', c.name, 'From the last checkpoint'); }); }
function around() { if (dir.leg !== leg || goingRound) return; goingRound = true; black(() => { goingRound = false; common(); const i = startAgain(L(), leg, a, ap); dir.resume(i); if (helping() && !a.dead) { ap.engage(a); ap.on = false; } velWas.copy(a.vel); input.pitch = input.roll = 0; gateSync(); mark('Approach', true); setCam(cockpitCam); hud.feed('info', 'Going around', 'Set up for another try'); }); }
let goingRound = false;
const black = (f: () => void) => { document.body.classList.add('black'); setTimeout(() => { f(); document.body.classList.remove('black'); }, 520); };
/** Level 1 jumps over the long cruise with one shot above the clouds. */
function cutaway() { mode = 'cut'; cutT = 0; black(() => { common(); a.resetAir(-10500, 24000, 9000, 176, 250); a.throttle = 0.55; ap.on = false; env.setWeather({ ...L().wx, time: 0.42 }); setCam('chase'); document.body.classList.add('cine'); $('#cut').hidden = false; $('#cut b').textContent = 'Fifty minutes later'; $('#cut span').textContent = 'Starting down towards Goa'; snd.music(true, 0.3); }); }
const late = () => (DEST.small ? DEST.length * 0.55 : 1500);
function touched(t: Touchdown) {
  const k = clamp(t.fpm / 700, 0.1, 1); snd.touchdown(k); if (a.touchdowns.length === 1 && t.runway) { const f = Math.round(t.fpm), side = Math.abs(t.crab) > 6; hud.feed(f > 560 || t.along > late() ? 'bad' : f < 330 && !side ? 'great' : 'good', f < 180 && !side ? 'Perfect landing' : f < 330 && !side ? 'Smooth landing' : f < 330 ? 'Down, a little sideways' : f <= 560 ? 'Good landing' : 'Hard landing', `${f} feet a minute${t.along > late() ? '. Too far down the runway: brake hard' : ''}`); (f > 560 ? snd.bad() : snd.good()); } shake = Math.max(shake, 0.25 + k); hit = k * 0.5; const v = new THREE.Vector3();
  for (const l of a.legs) if (!l.nose) { v.copy(l.p).applyQuaternion(a.quat).add(a.pos); fx.tyre(v.x, ground(v.x, v.z), v.z, a.vel, 0.7 + k, a.p.size); }
}
const CAUSE: Record<CrashKind, [string, string]> = {
  water: ['In the water', 'You were too low over the sea. Keep two white and two red lights on the way in.'], hard: ['Too hard', 'The wheels hit at over 1,200 feet a minute. Raise the nose a little when the wheels are at 30 feet.'], gearup: ['Wheels up', 'The landing gear was not down. Press G when Maya asks.'],
  wing: ['Wingtip strike', 'The bank was too steep near the ground. Level the wings before the runway.'], terrain: ['Off the runway', 'You ran out of runway or touched the ground early. Aim for the numbers and touch down in the first third.'], nose: ['Nose first', 'You pushed the nose down at touchdown. Hold it slightly up and let her settle.'], building: ['Hit a building', 'Stay over the runway line until you are above the city.'], blocked: ['Hit the tractor', 'Something was on the runway. Press J to go around, and it will be gone next time.'],
};
function crash() {
  mode = 'crash'; endT = 0; slow = 0.22; setCam('chase'); snd[a.crashed === 'water' ? 'splash' : 'boom'](); fx.crash(a, [], small() ? [PAINTS[career.paint].body, PAINTS[career.paint].trim] : undefined); craft.visible = false; shake = 2.2; hit = 1; ap.on = false; hud.clearSubs(); snd.hush(); document.body.classList.add('cine', 'crash');
}
function stats(rows: [string, string, string?][]) { $('#eStats').innerHTML = rows.map(([l, v, c]) => `<div class="${c ?? ''}"><dt>${l}</dt><dd>${v}</dd></div>`).join(''); }
const acts = (l: [string, string][]) => ($('#eActs').innerHTML = l.map(([d, t], i) => `<button ${i ? '' : 'class="go"'} data-do="${d}">${t}</button>`).join(''));
function crashScreen() {
  let [t, w] = CAUSE[a.crashed!]; if (small() && a.crashed === 'hard') w = `The wheels hit at over ${(Math.round(a.p.hard * a.tough * 3.937) * 50).toLocaleString('en-IN')} feet a minute. Close the throttle, then raise the nose just above the runway.`; if (small() && a.crashed === 'gearup') [t, w] = ['Broken wheels', 'She came down too steeply for her small wheels. Raise the nose just above the runway.']; const again = dir.landing, left = TRIES - tryNo; if (a.dead) w = 'You ran out of height. Keep the speed in the green band, and save the wheels, flaps and air brakes for late.'; else if (a.failed[1] && S_END - ap.s > 7000) w = 'One engine has little to spare. Keep full thrust, hold Q, and climb gently.'; else if (dir.shear > 0 && dir.shear < 3) w = 'The wind dropped out. Go to full thrust and raise the nose the moment the screen turns red.'; else if (a.stall || a.ias / KT < a.p.vmin - 3) w = 'The wing stopped lifting. When you see Stall, push the nose down with W and add full thrust with R.'; else if (a.crashed === 'water' && S_END - ap.s > 9000) w = 'You sank into the sea. Keep the marker inside the amber ring.'; $('#stars').innerHTML = ''; $('#eMark').innerHTML = tag(again ? `Landing ${tryNo} of ${TRIES}` : ''); $('#eTitle').textContent = t; $('#eLead').textContent = w + (again && !left ? lost() : '');
  stats([['Speed', `${Math.round(a.ias / KT)} <small>kt</small>`], ['Falling at', `${Math.max(0, Math.round(-a.vs / FT * 60))} <small>fpm</small>`]]); acts(again ? (left ? [['again', left > 1 ? `Land again: ${left} tries left` : 'Land again: last try'], ['restart', 'Start again'], away()] : over()) : [['check', check && check.name !== 'Start' ? 'Retry from checkpoint' : 'Try again'], ['restart', 'Start again'], away()]); show('end'); snd.music(true, 0.12); mode = 'end';
}
/** The last try is gone. A job is lost and the repair has to be paid; a story flight just starts over. */
function lost() { if (!cur.job) return ' That was your last try, so this one starts again from the top.'; if (!career.flown) return ' That was your last try. The first job is on us, so take it again.'; const fee = Math.min(WRECK, career.money); career.money -= fee; career.seed++; storeCareer(career); return ` That was your last try. The job is lost${fee ? ` and the repair cost ${rupees(fee)}` : ''}.`; }
const over = (): [string, string][] => (cur.job && career.flown ? [['jobs', 'Job board'], ['hangar', 'Hangar']] : [['restart', 'Start again'], away()]);
/** What Maya says as you line up again, from how the last landing went wrong. */
const LESSON: Record<CrashKind | 'long', string> = {
  hard: 'We came down too fast. Raise the nose when I call it.', water: 'We were too low. Stay up on the ring.', terrain: 'We touched outside the runway. Keep the marker on the numbers.', gearup: 'Wheels first this time. I will remind you.',
  wing: 'We were leaning at touchdown. Wings level near the ground.', nose: 'Nose first. Hold it slightly up and let her settle.', building: 'We drifted off the line. Stay with the ring.', blocked: 'If anything is on the runway, press J and go around.', long: 'We were too high and flew past. Get down to the ring early.',
};
/** A landing did not work out: line up again with more help, or end the flight after the last try. */
function reapproach(why: CrashKind | 'long') {
  if (goingRound) return; if (tryNo >= TRIES) { mode = 'end'; stuck = true; setCam('chase'); ap.on = false; snd.hush(); hud.clearSubs(); stats([]); $('#stars').innerHTML = ''; $('#eMark').innerHTML = tag(`Landing ${tryNo} of ${TRIES}`); $('#eTitle').textContent = 'Out of tries'; $('#eLead').textContent = 'You flew past the runway. Get down to the ring early, then make only small corrections.' + lost(); acts(over()); show('end'); snd.music(true, 0.12); return; }
  tryNo++; lesson = LESSON[why]; again();
}
let stuck = false, graceT = 0; // a thrust key still held from the crash must not take the speed back from Maya
/** Back on the approach. Try 2: Maya holds the speed. Try 3: she steadies the jet with you as well. */
function again() {
  goingRound = true; black(() => { goingRound = false; mode = 'fly'; common(); const i = startAgain(L(), leg, a, ap); dir.resume(i); weather(leg); fx.layout(); show(null); $('#hud').hidden = false; snd.music(false); velWas.copy(a.vel); input.pitch = input.roll = 0; gateSync(); mark('Approach', true); setCam(cockpitCam === 'window' || cockpitCam === 'cabin' || cockpitCam === 'flyby' ? 'cockpit' : cockpitCam);
    const h = helping(); if (h && !a.dead) ap.engage(a), ap.on = false; graceT = 2; hud.feed('info', `Landing ${tryNo} of ${TRIES}`, h > 1 ? (a.dead ? 'Maya steadies her with you' : 'Maya holds the speed and steadies her with you') : h && !a.dead ? 'Maya holds the speed for you' : ''); dir.talk('Maya', lesson, 'fo'); });
}
/** 0 advice only, 1 she holds the speed, 2 she steadies the jet too. */
const helping = () => (!opt.help || !dir.landing ? 0 : tryNo - 1);
function landed() {
  mode = 'end'; endT = 0; const td = a.touchdowns[0], fpm = Math.max(...a.touchdowns.map(t => t.fpm)), off = Math.abs(td.across), zone = td.along, spot = toRunway(DEST, a.pos.x, a.pos.z), home = td.runway === DEST.name || small() && Math.abs(spot.across) < DEST.width / 2 && Math.abs(spot.along) < DEST.length / 2, l = L();
  const aim = DEST.tdz ?? 480, R = DEST.small ? 0.45 : 1; const sc = (v: number, best: number, worst: number) => clamp(1 - (v - best) / (worst - best), 0, 1), gate = dir.gatesSeen ? dir.gatesHit / dir.gatesSeen : 1;
  let score = sc(fpm, 210, 780) * 40 + sc(off, 3, 22) * 20 + sc(Math.abs(zone - aim), 260 * R, 1100 * R) * 18 + dir.comfort * 0.1 + gate * 12; if (a.touchdowns.length > 1) score -= 4; if (a.tailstrike) score -= 10; score -= Math.min(27, (dir.retries + tryNo - 1) * 9) + Math.min(24, apT * 0.25) + Math.min(8, dir.bad > 2 ? (dir.bad - 2) * 1.5 : 0); score = Math.round(clamp(score, 0, 100)); if (!home) score = 0;
  if (l.job) return paid(l.job, home, fpm, score);
  const stars = !home ? 0 : score >= 82 ? 3 : score >= 58 ? 2 : 1, was = save.stars[lv], last = lv === LEVELS.length - 1; save.stars[lv] = Math.max(was, stars); save.score[lv] = Math.max(save.score[lv], score); storeSave(save);
  $('#stars').innerHTML = [0, 1, 2].map(i => starSvg(i < stars, i)).join(''); for (let i = 0; i < stars; i++) setTimeout(() => { if (mode === 'end') snd.star(i); }, 3700 + i * 420);
  $('#eMark').innerHTML = tag(''); $('#eTitle').textContent = !home ? 'Wrong field' : fpm < 180 ? 'Perfect' : fpm < 330 ? 'Smooth' : fpm < 560 ? 'Safe' : 'Hard';
  const tip = !home ? 'Everyone is safe, but this is not where we were going.' : fpm > 560 ? 'Everyone walked off. Raise the nose a little earlier next time.' : off > 12 ? 'Good touchdown. Stay closer to the centreline for another star.' : zone > 1200 ? 'Gentle, but long. Close the thrust a little sooner.' : tryNo > 1 ? `Down on try ${tryNo}. Do it first time for a better score.` : dir.retries ? 'Do it without a checkpoint for a better score.' : apT > 20 ? 'Hand-fly the approach for a better score.' : stars === 3 ? 'The whole cabin is clapping.' : 'Nicely done.'; const c = (g: boolean, b: boolean) => (g ? 'good' : b ? 'bad' : '');
  $('#eLead').textContent = tip + (home && !was && !last ? ` ${LEVELS[lv + 1].name} is unlocked.` : home && last && !was ? ' That was the last one. You can fly anything now.' : '');
  stats([['Score', `${score}`, c(score >= 82, score < 45)], ['Touchdown', `${Math.round(fpm)} <small>fpm</small>`, c(fpm < 330, fpm > 560)], ['Off centre', `${off.toFixed(1)} <small>m</small>`, c(off < 5, off > 14)], ['Past the start', `${Math.round(zone)} <small>m</small>`, c(Math.abs(zone - 480) < 300, zone > 1300)], ['Comfort', `${Math.round(dir.comfort)}<small>%</small>`, c(dir.comfort > 85, dir.comfort < 50)], ['Best', `${save.score[lv]}`]]);
  acts(home && !last ? [['next', `Next: ${LEVELS[lv + 1].name}`], ['restart', 'Fly it again'], away()] : [['restart', 'Fly it again'], away()]);
  finish();
}
function finish() {
  snd.applause(); snd.chime(); hud.clearSubs(); hud.clearFeed(); setCam('chase'); setTimeout(() => { if (mode === 'end' && !a.crashed) { show('end'); snd.music(true); } }, 3200);
}

/** The pay slip: every line that earned or cost something, then your rank. */
function paid(j: Job, home: boolean, fpm: number, score: number) {
  const slip = settle(j, { fpm, tries: tryNo, comfort: dir.comfort, time: dir.t, par: S_END / 43 + 40, drop: dir.dropped, event: dir.ev < 2 || !dir.event ? 'none' : dir.evOk ? 'solved' : 'failed', score, checks: dir.retries }); const near = toRunway(DEST, a.pos.x, a.pos.z), field = !home && Math.hypot(near.along, near.across) < 2500; if (!home) { const n = field ? Math.round(j.pay * 0.004) * 100 : 0; Object.assign(slip, { rows: [[field ? 'Part pay' : 'Wrong runway', n]], total: n, stars: 0 }); }
  const was = rankOf(career.rep); career.money += slip.total; career.rep += slip.stars; career.flown++; career.at = j.to; career.seed++; career.best = Math.max(career.best, slip.total); if (j.event && dir.ev) career.seen.push(j.event); storeCareer(career); const now = rankOf(career.rep), up = RANKS[now + 1];
  $('#stars').innerHTML = [0, 1, 2].map(i => starSvg(i < slip.stars, i)).join(''); for (let i = 0; i < slip.stars; i++) setTimeout(() => { if (mode === 'end') snd.star(i); }, 3700 + i * 420);
  $('#eMark').innerHTML = `${j.title} <b>${rupees(career.money)} in the bank</b>`; $('#eTitle').textContent = field ? 'Short of it' : !home ? 'Wrong field' : now > was ? RANKS[now].name : rupees(slip.total);
  $('#eLead').textContent = field ? 'Everyone is safe, but we stopped off the runway and need a tow.' : !home ? 'Everyone is safe, but nobody was waiting for you here.' : now > was ? 'A new rank. People ask for you by name now.' : `${fpm < 180 ? 'Perfect landing.' : fpm < 330 ? 'Smooth landing.' : fpm < 560 ? 'Safe landing.' : 'Hard landing.'}${up ? ` ${up.rep - career.rep} more star${up.rep - career.rep > 1 ? 's' : ''} to become ${up.name}.` : ''}`;
  $('#eStats').innerHTML = slip.rows.map(([l, n], i) => `<div class="${n < 0 ? 'bad' : i ? 'good' : ''}"><dt>${l}</dt><dd>${n < 0 ? '−' + rupees(-n) : i ? '+' + rupees(n) : rupees(n)}</dd></div>`).join('') + (now > was ? `<div><dt>Paid</dt><dd>${rupees(slip.total)}</dd></div>` : ''); acts([['jobs', 'Next job'], ['hangar', 'Hangar'], ['menu', 'Menu']]); finish();
}

// ---------- input ----------
function setCam(c: Cam) { view1 = c; input.look.x = input.look.y = 0; input.zoom = 1; camInit = true; document.body.classList.toggle('calm', c === 'cabin' || c === 'window');  document.body.classList.toggle('deck', c === 'cockpit'); if (c === 'flyby') placeFlyby(); snd.setSeat(c === 'cockpit' ? 'in' : c === 'cabin' || c === 'window' ? 'cabin' : 'out'); if (mode === 'fly') cockpitCam = c; }
function placeFlyby() { const f = a.vel.lengthSq() > 25 ? a.vel.clone().setY(0).normalize() : new THREE.Vector3(0, 0, -1).applyQuaternion(a.quat); const s = Math.max(small() ? 26 : 60, a.gs * 3.2); flyby.copy(a.pos).addScaledVector(f, s).add(new THREE.Vector3(-f.z, 0, f.x).multiplyScalar((a.agl > 60 ? 45 : 48) * (small() ? 0.42 : 1))); flyby.y = Math.max(ground(flyby.x, flyby.z) + 2.2, a.agl > 60 ? a.pos.y + a.vel.y * 3 - 8 : 0); }
function command(k: string, shift = false) {
  if (mode === 'intro') { if (['enter', 'space', 'escape'].includes(k)) startLegNow(0); return; }
  if (mode === 'cut') { if (cutT > 0.8 && ['enter', 'space', 'escape'].includes(k)) cutT = 99; return; }
  if (mode !== 'fly') return; if (k === 'escape') { pause(!paused); return; } if (paused) return;
  switch (k) {
    case 'i': if (a.dead) { dir.relight(); break; } if (a.onGround) { const on = !a.engineOn[0]; if (!on && a.gs > 1) break; a.engineOn = [on, on]; snd.click(); } break;
    case 'v': case ']': if (shift) return command('x'); if (dir.mayFlap(1)) { a.flapIdx++; snd.click(); } break;
    case 'x': case '[': if (dir.mayFlap(-1)) { a.flapIdx--; snd.click(); } break;
    case 'g': if (!dir.mayGear()) break; if (a.dead && a.gearDown) { dir.oops('They stay down', 'No engines, no hydraulics', 1.5); break; } a.gearDown = !a.gearDown; snd.click(); if (!a.p.gearFixed) setTimeout(() => snd.thunk(), a.gearDown ? 5900 : 6100); break;
    case 'b': if (a.onGround || a.spoilerArmed || a.gearDown) a.spoilerArmed = !a.spoilerArmed; else a.speedbrake = !a.speedbrake; snd.click(); break;
    case 'p': if (a.onGround) { a.parking = !a.parking; snd.click(); } break;
    case 'l': a.lights = !a.lights; snd.click(); break;
    case 'z': if (ap.on) { ap.disengage(a); ap.athr = false; snd.apDisc(); } else if (a.failed[1]) dir.oops('Autopilot has dropped out', 'She needs your hands', 1.5); else if (!a.onGround && a.agl > (small() ? 60 : 150)) { ap.engage(a); snd.click(); hud.feed('info', 'Autopilot on', 'Press Z to take over'); } else snd.warn(); break;
    case 't': if (a.failed[1]) { snd.warn(); break; } ap.athr = !ap.athr; if (ap.athr) ap.hold(a); snd.click(); hud.feed('info', ap.athr ? 'Auto thrust on' : 'Auto thrust off'); break;
    case 'c': setCam(CAMS[(CAMS.indexOf(view1) + 1) % 5]); break;
    case '1': case '2': case '3': case '4': case '5': setCam(CAMS[+k - 1]); break;
    case 'h': document.body.classList.toggle('nohud'); break;
    case 'k': fx.showGates = opt.boxes = !opt.boxes; break;
    case 'enter': if (dir.drop()) snd.thunk(); break;
    case 'j': if (dir.canGoAround) around(); else snd.warn(); break;
  }
}
input.onKey = command;
function pause(p: boolean) { paused = p; snd.duck(p); show(p ? 'pause' : null); if (p) snd.hush(); }
let backTo = 'menu';
document.addEventListener('click', e => {
  const q = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-lv]'); if (q && !q.disabled) { snd.init(); snd.setVolume(opt.vol); snd.ui(); openLevel(+q.dataset.lv!); return; }
  const pick = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-job],[data-buy]'); if (pick) { if (pick.disabled) return; snd.init(); snd.setVolume(opt.vol); snd.ui(); if (pick.dataset.job) openJob(+pick.dataset.job); else buy(pick.dataset.buy!); return; }
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]'); if (!b) return; snd.init(); snd.setVolume(opt.vol); snd.ui(); b.blur(); const d = b.dataset.do!;
  if (d === 'continue') { if (career.flown) jobsScreen(); else { jobs = board(career); openJob(0); } } else if (d === 'jobs') jobsScreen(); else if (d === 'hangar') hangar(); else if (d === 'quit') { if (cur.job) { if (career.flown) jobsScreen(); else menu(); } else levels(); } else if (d === 'levels') levels(); else if (d === 'fly') startLevel(); else if (d === 'next') openLevel(Math.min(LEVELS.length - 1, lv + 1)); else if (d === 'restart') { if (lv === 0) startLegNow(0); else startLevel(); } else if (d === 'check') reload(); else if (d === 'again') reapproach(a.crashed ?? 'long'); else if (d === 'menu') menu(); else if (d === 'resume') pause(false); else if (d === 'controls' || d === 'settings') { backTo = mode === 'menu' ? 'menu' : 'pause'; show(d); } else if (d === 'back') show(backTo);
});
addEventListener('pointerdown', () => { if (mode === 'menu') { snd.init(); snd.setVolume(opt.vol); snd.music(true); } else if (mode === 'intro' && introT > 1) startLegNow(0); else if (mode === 'cut' && cutT > 1) cutT = 99; });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'fly' && !paused) pause(true); });

function ui() {
  const keys: [string, string][] = [['Nose down / up', 'W S'], ['Bank left / right', 'A D'], ['Rudder', 'Q E'], ['Thrust up / down', 'R F'], ['Reverse, on the ground', 'F'], ['Wheel brakes', 'Space'], ['Flaps down / up', 'V X'], ['Landing gear', 'G'], ['Spoilers', 'B'], ['Parking brake', 'P'], ['Drop the box', 'Enter'], ['Engines', 'I'], ['Lights', 'L'], ['Autopilot', 'Z'], ['Autothrottle', 'T'], ['Next camera', 'C'], ['Cockpit, chase, window, cabin, flyby', '1–5'], ['Look around', 'Drag'], ['Zoom', 'Wheel'], ['Go around', 'J'], ['Gates on / off', 'K'], ['Hide the display', 'H'], ['Pause', 'Esc']];
  $('#keylist').innerHTML = keys.map(([l, k]) => `<p>${l}<span>${k.split(' ').map(x => `<kbd>${x}</kbd>`).join('')}</span></p>`).join('');
  const save_ = () => { try { localStorage.setItem('goa-bound', JSON.stringify(opt)); } catch { /* fine */ } }; const el = <T extends HTMLElement>(i: string) => $<T>('#' + i);
  const v = el<HTMLInputElement>('oVol'), vo = el<HTMLInputElement>('oVoice'), g = el<HTMLInputElement>('oGates'), sh = el<HTMLInputElement>('oShake'), n = el<HTMLInputElement>('oInv'), q = el<HTMLSelectElement>('oQ'); v.value = String(opt.vol); vo.checked = opt.voice; const hp = el<HTMLInputElement>('oHelp'); hp.checked = opt.help; hp.onchange = () => { opt.help = hp.checked; save_(); }; g.checked = opt.boxes; n.checked = opt.inv; sh.checked = opt.shake; q.value = opt.q; snd.volume = opt.vol; snd.voices = opt.voice; input.invert = opt.inv;
  v.oninput = () => { opt.vol = +v.value; snd.setVolume(opt.vol); save_(); }; vo.onchange = () => { opt.voice = snd.voices = vo.checked; save_(); }; g.onchange = () => { opt.boxes = fx.showGates = g.checked; save_(); }; sh.onchange = () => { opt.shake = sh.checked; save_(); }; n.onchange = () => { opt.inv = input.invert = n.checked; save_(); }; q.onchange = () => { opt.q = q.value as 'low'; save_(); view.resize(Math.min(devicePixelRatio, { low: 1, med: 1.5, high: 2 }[opt.q as 'low'])); fx.resize(innerHeight * view.ratio); };
  $('#menuBtn').onclick = () => command('escape');
}

// ---------- cameras ----------
/** a fixed camera, for test pictures */ let free: [number, number, number][] | null = null; let camInit = true; const cp = new THREE.Vector3(), cl = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), e1 = new THREE.Euler(0, 0, 0, 'YXZ'); let fov = 55, orbit = 0;
const chaseDir = new THREE.Vector3(); const lastPos = new THREE.Vector3();
function camera(dt: number, real: number) {
  const L = input.look, Z = a.p.size; if (view1 === 'chase' && !L.drag && L.idle > 3.5 && mode === 'fly') { const k = Math.exp(-real * 1.6); L.x = Math.atan2(Math.sin(L.x), Math.cos(L.x)) * k; L.y *= k; }
  shake *= Math.exp(-real * 3.2); const rum = a.onGround && !a.crashed ? clamp(a.gs / 75, 0, 1) * (0.5 + 0.35 * (Math.sin(ap.s * 0.21) > 0.93 ? 1 : 0)) : 0, buf = a.stall ? 1.5 : 0, sk = (shake + rum + buf + buff + (a.spoilerPos > 0.1 && !a.onGround ? 0.22 : 0)) * (paused || mode === 'menu' || mode === 'brief' ? 0 : opt.shake ? 1 : 0.15); const j = (n: number) => (Math.sin(time * 47 + n * 9) + Math.sin(time * 71 + n * 4) + (Math.random() - 0.5)) * 0.4;
  let wantFov = 55; const inside = view1 === 'cockpit' || view1 === 'window' || view1 === 'cabin';
  if (mode === 'brief' || mode === 'cut') {
    orbit += real * (mode === 'cut' ? 0.09 : 0.05); const an = mode === 'cut' ? -2.2 + orbit : a.onGround ? -0.6 + orbit * 0.4 : 2.45 + Math.sin(orbit * 0.8) * 0.5, R = mode === 'cut' ? 38 : 46 * (Z < 1 ? 0.33 : 1), yaw = a.psi + an; v1.set(a.pos.x + Math.sin(yaw) * R, a.pos.y + (a.onGround ? 0.5 : mode === 'cut' ? 5 : 8 * Z), a.pos.z - Math.cos(yaw) * R); v1.y = Math.max(v1.y, ground(v1.x, v1.z) + 1.5); cam.position.copy(v1); const wide = mode === 'brief' && innerWidth > innerHeight; cl.copy(a.pos); v2.set(cl.z - v1.z, 0, v1.x - cl.x).normalize(); cl.addScaledVector(v2, wide ? (Z < 1 ? 4.6 : 13) : 0); cl.y += mode === 'cut' ? -1 : wide ? Z : -7; cam.lookAt(cl); wantFov = wide ? 48 : 52;
  } else if (mode === 'menu') {
    orbit += real * 0.05; const an = -0.62 + Math.sin(orbit) * 0.2; const D = Z < 1 ? 0.34 : 1; v1.set(Math.sin(an) * 27 * D, Z < 1 ? -0.55 + Math.sin(orbit * 0.7) * 0.18 : -1.35 + Math.sin(orbit * 0.7) * 0.4, -Math.cos(an) * 29 * D).applyQuaternion(a.quat).add(a.pos); cam.position.copy(v1); const wide = innerWidth > innerHeight; const list = $('#jobs').hidden && $('#hangar').hidden ? 0 : 1; menuX = lerp(menuX, list, 1 - Math.exp(-real * 4)); v2.set(wide ? (9.5 - menuX * 1.6) * D : 0, wide ? (Z < 1 ? 0.75 : 1.6) : -5, -4 * D).applyQuaternion(a.quat).add(a.pos); cam.lookAt(v2); wantFov = wide ? 40 : 62;
  } else if (mode === 'intro' && view1 === 'chase') {
    const t = introT - 5.2; v1.set(lerp(-15, -10.5, t / 8), lerp(-1.7, 0.6, t / 8), lerp(-15, -27, smooth(0, 8, t))).applyQuaternion(a.quat).add(a.pos); cam.position.copy(v1); v2.set(-1, -0.4, lerp(-3, -8, t / 8)).applyQuaternion(a.quat).add(a.pos); cam.lookAt(v2); wantFov = 44;
  } else if (inside) {
    const s = 0.012 * sk;
    if (view1 === 'cockpit') { v1.copy(Z < 1 ? PropPlane.EYE : Cockpit.EYE); e1.set((Z < 1 ? -0.1 : -0.13) - L.y, -L.x, 0); wantFov = 66 * input.zoom; }
    else if (view1 === 'window') { if (Z < 1) v1.set(-0.24, 0.6, 0.86); else v1.set(-1.0, 0.44, 5.95); e1.set(-0.16 - L.y, (Z < 1 ? 1.25 : 0.92) - L.x, 0); wantFov = 62 * input.zoom; }
    else if (Z < 1) { v1.set(0.02, 0.62, 1.02); e1.set(-0.1 - L.y, -L.x, 0); wantFov = 68 * input.zoom; }
    else { v1.set(0, 0.6, -11.1); e1.set(-0.09 - L.y, Math.PI - L.x, 0); if (mode === 'intro') { v1.z = lerp(-11.3, -9.9, introT / 5.2); } wantFov = 60 * input.zoom; }
    v1.x += j(1) * s; v1.y += j(2) * s - clamp((a.nz - 1) * 0.045, -0.06, 0.06); v1.z += clamp(accel.z * 0.011, -0.05, 0.05); v1.x += clamp(-accel.x * 0.012, -0.03, 0.03); // your head has weight too
    cam.position.copy(v1).applyQuaternion(a.quat).add(a.pos); q1.setFromEuler(e1); cam.quaternion.copy(a.quat).multiply(q1); cam.rotateZ(j(3) * s * 0.35); cam.rotateX(j(4) * s * 0.35);
  } else if (view1 === 'flyby' && mode === 'fly') {
    cam.position.copy(flyby); cam.lookAt(a.pos); const d = flyby.distanceTo(a.pos); wantFov = clamp(2 * Math.atan(34 * Z / d) / DEG, 6, 60) * input.zoom; v2.copy(a.pos).sub(flyby); if (d > 520 * (Z < 1 ? 0.5 : 1) && v2.dot(a.vel) > 0) placeFlyby();
  } else {
    // chase: trails the velocity vector so banks and pitch changes read clearly
    if (mode === 'crash' || (mode === 'end' && a.crashed)) { orbit += dt * 0.12; const K = Z < 1 ? 0.5 : 1, R = (105 + endT * 4) * K; v1.set(Math.sin(orbit) * R, (34 + endT * 2) * K, Math.cos(orbit) * R).add(a.pos); v1.y = Math.max(v1.y, ground(v1.x, v1.z) + 12 * K); cam.position.lerpVectors(cam.position, v1, camInit ? 1 : 1 - Math.exp(-real * 1.5)); cl.copy(a.pos).y += 9 * K; cam.lookAt(cl); }
    else {
      v1.set(0, 0, -1).applyQuaternion(a.quat); if (a.gs > 20) v1.lerp(v2.copy(a.vel).normalize(), 0.55).normalize(); if (camInit) chaseDir.copy(v1); else chaseDir.lerp(v1, 1 - Math.exp(-dt * 2.6)).normalize();
      const yaw = Math.atan2(chaseDir.x, -chaseDir.z) + L.x + (mode === 'end' ? 2.5 + endT * 0.05 : 0), pit = clamp(Math.asin(clamp(chaseDir.y, -1, 1)) * 0.6 - 0.2 - L.y, -1.35, 0.6), D = 43 * Z * input.zoom * (mode === 'end' ? 1.1 : 1);
      cp.set(-Math.sin(yaw) * Math.cos(pit) * D, -Math.sin(pit) * D + 1.5 * Z, Math.cos(yaw) * Math.cos(pit) * D).add(a.pos); cp.y = Math.max(cp.y, ground(cp.x, cp.z) + 1.4); cam.position.copy(cp); cl.copy(a.pos).addScaledVector(chaseDir, 9 * Z); cl.y += 2.2 * Z; if (mode === 'end') { v2.set(cp.z - cl.z, 0, cl.x - cp.x).normalize(); cl.addScaledVector(v2, innerWidth > innerHeight ? -13 * Z : 0); cl.y -= 3 * Z; } cam.lookAt(cl); cam.rotateZ(-a.phi * 0.12); wantFov = 52 + clamp(a.gs / 130, 0, 1) * 7;
    }
    cam.position.x += j(1) * 0.07 * sk; cam.position.y += j(2) * 0.07 * sk;
  }
  if (!inside && mode !== 'menu') cam.position.y = Math.max(cam.position.y, ground(cam.position.x, cam.position.z) + 1);
  if (free) { cam.position.set(...free[0]); cam.lookAt(...free[1]); }
  fov = camInit ? wantFov : lerp(fov, wantFov, 1 - Math.exp(-real * 6)); if (cam.aspect < 1 && inside) wantFov = Math.min(95, wantFov * 1.35); cam.fov = fov; cam.near = inside ? 0.05 : 0.6; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); camInit = false;
  // interiors replace the hull when we are inside it
  const cab = view1 === 'cabin' || view1 === 'window', seat = view1 === 'cockpit' && mode !== 'menu' && mode !== 'brief' && mode !== 'crash'; const P = Z < 1; prop.root.visible = P; cabin.root.visible = cab && !P; deck.root.visible = seat && !P; ext.root.visible = !seat && !P; ext.nonWing.forEach(o => (o.visible = !cab));
  const sc = env.sun.shadow.camera, half = P ? (inside ? 7 : mode === 'menu' || mode === 'brief' ? 20 : a.agl > 400 ? 14 : 60) : inside ? 16 : mode === 'menu' ? 42 : a.agl > 400 ? 34 : 110; if (sc.right !== half) { sc.left = sc.bottom = -half; sc.right = sc.top = half; sc.updateProjectionMatrix(); env.sun.shadow.normalBias = half < 20 ? 0.012 : 0.05; }
}

/** Maya's hands on the controls: she corrects gently, and gives way the moment you push. */
function steady() {
  const g = ap.guidance(a); const h = a.p.settle; if (a.agl < h * 1.2 && ap.dist < 1800) { g.gamma = lerp((small() ? -1 : -1.3) * DEG, -3 * DEG, clamp((a.agl - h * 0.07) / (h * 0.86), 0, 1)); g.bank = clamp(g.bank, -3 * DEG, 3 * DEG); }
  const mix = (mine: number, e: number, k: number) => clamp(mine + clamp(e, -1, 1) * k * (1 - Math.abs(mine)), -1, 1);
  a.pitchIn = mix(a.pitchIn, (g.gamma - a.gamma) / DEG * 0.5, 0.45); a.rollIn = mix(a.rollIn, (g.bank - a.phi) / DEG * 0.12, 0.45);
}

// ---------- frame ----------
const sunS = new THREE.Vector3(), ray = new THREE.Raycaster(); let sunVis = 0, sunWant = 1, tick = 0, gearWas = 1;
function frame(real: number, render = true) {
  time += real; input.update(real); const dt = paused ? 0 : Math.min(real, 0.05) * slow;
  if (mode === 'intro') introShots(real);
  if (mode === 'cut') { cutT += real; a.update(dt); if (cutT > 7) { mode = 'load'; black(() => startLegNow(1)); } }
  if (mode === 'brief') { if (!a.onGround || a.agl > 5) { ap.update(a, dt); a.update(dt); if (ap.s > Math.min(6000, S_END - 7000) || a.crashed) place(); } }
  if (mode === 'fly' && !paused) {
    graceT = input.thr ? graceT - dt : Math.min(graceT, 0.3);
    // pilot → aircraft
    const man = !ap.on; a.pitchIn = man ? input.pitch : 0; a.rollIn = man || a.onGround ? input.roll : 0; a.yawIn = input.yaw; a.brake = input.brake;
    if (ap.on && (Math.abs(input.pitch) > 0.6 || Math.abs(input.roll) > 0.6)) { ap.disengage(a); ap.athr = false; snd.apDisc(); dir.talk('Maya', 'Autopilot off. You have control.', 'fo'); }
    if (input.thr && !(graceT > 0 && ap.athr)) { if (a.parking && input.thr > 0 && dir.id === 'park') dir.oops('Parking brake is still on', 'Press P first', 4); a.throttle = clamp(a.throttle + input.thr * 0.45 * dt, 0, 1); if (!ap.on && ap.athr) { ap.athr = false; hud.feed('info', 'Your thrust'); } }
    if (dir.id === 'roll' && input.pitch > 0.6 && a.ias / KT > a.p.vr * 0.3 && a.ias / KT < a.p.vr * 0.86) dir.oops('Too early', `Wait for ${a.p.vr} knots`, 6); a.reverse = a.onGround && a.throttle < 0.02 && a.touchdowns.length > 0 && a.gs > 9 && a.p.reverse && !a.dead && (input.has('f', 'pagedown', '-') || input.thr < -0.5);
    if (ap.on && ap.s > S_END - (small() ? 1500 : 5000) && a.agl < (small() ? 45 : 90)) { ap.disengage(a); ap.athr = false; snd.apDisc(); dir.talk('Maya', 'Autopilot off. You have control.', 'fo'); }
    if (helping() > 1 && !a.onGround && !ap.on && !(dir.shear > 0 && dir.shear < 3)) steady(); if (ap.athr && !ap.on && a.agl < a.p.settle * 0.64 && dir.landing) { a.throttle = 0; ap.athr = false; }
    ap.update(a, dt); a.update(dt); const stepWas = dir.id; dir.update(dt); if (ap.on) apT += dt;
    accel.lerp(v1.copy(a.vel).sub(velWas).divideScalar(Math.max(dt, 0.001)).applyQuaternion(q1.copy(a.quat).invert()), 1 - Math.exp(-dt * 5)); velWas.copy(a.vel);
    buff = lerp(buff, a.onGround ? 0 : (a.turb * 0.5 + Math.abs(a.downdraft) * 0.13) * (0.6 + 0.6 * Math.sin(time * 0.9) ** 2) + (a.gearPos > 0.05 && a.gearPos < 0.95 ? 0.3 : 0) + (a.flapPos > (small() ? 9 : 3.5) ? 0.12 : 0), 1 - Math.exp(-dt * 3));
    if (dir.id !== stepWas && ['climb', 'gear', 'final', 'circuit', 'glide', 'final6', 'cruise', 'setup'].includes(dir.id) && !dir.warning && !a.onGround && !(dir.shear > 0 && dir.shear < 3)) mark(dir.id === 'climb' || dir.id === 'circuit' ? 'Airborne' : dir.id === 'glide' ? 'Gliding' : dir.id === 'cruise' ? 'On the way' : dir.id === 'gear' || dir.id === 'setup' ? 'Approach' : 'Final approach');
    while (gateIdx < fx.gateS.length && fx.gateS[gateIdx] < ap.s) { if (!a.onGround) { const s = fx.gateS[gateIdx], r = small() ? 55 : S_END - s < 7000 ? 60 : 120; dir.gatesSeen++; if (Math.hypot(ap.xte, a.pos.y - altAt(s) * FT) < r) { dir.gatesHit++; if (opt.boxes) snd.gate(); } } gateIdx++; }
    if (a.gearPos > 0.03 !== gearWas > 0.03) gearWas = a.gearPos;
    if (a.crashed) crash(); else if (dir.again) reapproach('long'); else if (dir.done) { if (leg + 1 < L().legs.length) cutaway(); else landed(); }
  } else if (mode === 'crash') { endT += real; if (endT > 2.4) slow = lerp(slow, 0.8, real); view.grade.uniforms.uDead.value = smooth(0.4, 3.2, endT) * 0.86; if (endT > 4) crashScreen(); }
  else if (mode === 'end') { endT += real; if (!a.crashed && !stuck) { a.throttle = 0; a.brake = 1; a.parking = true; a.reverse = false; a.update(dt); } }
  else if (mode === 'menu') { a.n1 = [0.24, 0.24]; }
  // a fog bank rolls in, and thins out when the surprise is over
  if (dt) { const on = dir.event === 'fog' && dir.ev === 1 && mode === 'fly', k = 1 - Math.exp(-dt * 0.14); env.haze = lerp(env.haze, on ? Math.max(1, env.need(1300)) : 1, k); env.bank = lerp(env.bank, on ? 0.88 : 0, k); }

  craft.position.copy(a.pos); craft.quaternion.copy(a.quat); craft.updateMatrixWorld(); camera(dt, real);
  env.update(time, cam.position, a.pos, view1 === 'cabin' || view1 === 'window'); if (env.thunder > 0) { snd.thunder(env.thunder); env.thunder = 0; } ports.forEach(p => p.update(time, cam.position)); scenery.cull(cam.position); if (tick % 2 === 0) scenery.boats(time); clouds.update(cam.position); deck.rain = prop.rain = snd.rain = L().wx.rain; rain.update(L().wx.rain, paused ? 0 : dt, a.vel, a.wind, view1 === 'chase' || view1 === 'flyby' ? 1 : 3.2); fx.update(a, dt, ap.s, cam.position);
  happen.update(a, dir, dt, time); if (prop.root.visible) prop.update(a, ap, time, Math.max(dt, 0.001), view1 === 'cockpit' && mode !== 'menu' && mode !== 'brief', view1 === 'cockpit' || view1 === 'cabin' || view1 === 'window');
  if (ext.root.visible) ext.update(a, time, Math.max(dt, 0.001)); if (deck.root.visible) deck.update(a, ap, time, dt, true); if (cabin.root.visible) cabin.update(time, a.nz, a.phi);
  if (!$('#hud').hidden && mode !== 'cut') dir.talkDown = opt.help; hud.tryNo = tryNo; hud.update(a, ap, dir, cam, dt, mode === 'fly' && !paused && (view1 === 'cockpit' || view1 === 'chase') && !document.body.classList.contains('nohud'));
  if (mode === 'menu') snd.rain = 0; snd.update(a, real, cam.position.distanceTo(a.pos));
  // sun flare with a cheap occlusion ray against the airframe
  if (tick++ % 6 === 0) { sunS.copy(cam.position).addScaledVector(env.sunDir, 1000).project(cam); sunWant = sunS.z < 1 && sunS.z > -1 && Math.abs(sunS.x) < 1.15 && Math.abs(sunS.y) < 1.15 ? 1 : 0; if (sunWant) { ray.set(cam.position, env.sunDir); ray.far = 60; ray.near = 0.02; const o = prop.root.visible ? (view1 === 'chase' || view1 === 'flyby' ? prop.nonWing : []) : view1 === 'cockpit' && deck.root.visible ? [deck.root] : ext.root.visible && !cabin.root.visible ? ext.nonWing : []; if (o.length && ray.intersectObjects(o, true).some(h => prop.root.visible || !h.uv || !(h.object as any).material.alphaTest || !holed(h.uv))) sunWant = 0; if (cabin.root.visible) sunWant *= 0.25; } }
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
