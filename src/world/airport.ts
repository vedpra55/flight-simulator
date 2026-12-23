import * as THREE from 'three';
import { DEG, GOA, MUMBAI, Runway, TDZ } from '../sim/layout';
import { rng } from '../sim/terrain';
import { concrete, merge } from './land';
import { G as GL, T } from '../assets';

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };

/** Photographed asphalt, with cracks, patches and seams, laid down before any paint. `len` metres run up the canvas. */
export function asphaltBase(g: CanvasRenderingContext2D, cw: number, ch: number, W: number, len: number, R: () => number) {
  const w = cw / W, m = ch / len; for (let y = 0; y < len; y += 28) for (let x = 0; x < W; x += 28) { g.save(); g.translate((x + 14) * w, (y + 14) * m); g.rotate(((R() * 2) | 0) * Math.PI); g.drawImage(T.asphaltImg, -14 * w - 1, -14 * m - 1, 28 * w + 2, 28 * m + 2); g.restore(); }
  g.fillStyle = 'rgba(52,50,50,.52)'; g.fillRect(0, 0, cw, ch);
  for (let i = 0; i < len / 9; i++) { g.fillStyle = R() < 0.6 ? `rgba(24,24,27,${0.08 + R() * 0.16})` : `rgba(150,148,142,${0.04 + R() * 0.07})`; const lw = 3 + R() * 11; g.fillRect(((R() * (W / 7)) | 0) * 7 * w, R() * ch, lw * w, (4 + R() * 36) * m); }
  g.strokeStyle = 'rgba(14,14,16,.55)'; g.lineWidth = 0.09 * w; for (let x = 7; x < W; x += 7) { g.beginPath(); g.moveTo(x * w, 0); g.lineTo(x * w, ch); g.stroke(); }
  for (let i = 0; i < len / 6; i++) { let x = R() * cw, y = R() * ch; g.strokeStyle = `rgba(10,10,12,${0.3 + R() * 0.4})`; g.lineWidth = (0.05 + R() * 0.09) * w; g.beginPath(); g.moveTo(x, y); const v = R() < 0.6; for (let k = 0; k < 7; k++) { x += (v ? (R() - 0.5) * 1.2 : (R() - 0.3) * 4) * w; y += (v ? R() * 6 : (R() - 0.5) * 3) * m; g.lineTo(x, y); } g.stroke(); }
}
/** Chip and scuff the fresh paint. */
export function wear(g: CanvasRenderingContext2D, cw: number, ch: number, w: number, m: number, R: () => number, n: number) { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(62,60,60,${0.12 + R() * 0.3})`; g.fillRect(R() * cw, R() * ch, (0.1 + R() * 0.9) * w, (0.2 + R() * 3.5) * m); } }
export const finish = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };
/** Paint one end of the runway: 900 m of real ICAO-style markings. */
function endTexture(ident: string, W: number, used: number) {
  const cw = 1024, ch = 4096, [c, g] = canvas(cw, ch), m = ch / 900, w = cw / W, R = rng(ident.charCodeAt(0)), white = 'rgba(226,224,214,.93)', C = W / 2; asphaltBase(g, cw, ch, W, 900, R);
  const base = (x: number, y: number, ww: number, h: number, f: string) => { g.fillStyle = f; g.fillRect(x * w, ch - (y + h) * m, ww * w, h * m); };
  base(1.2, 0, 0.9, 900, white); base(W - 2.1, 0, 0.9, 900, white);
  for (let i = 0; i < 6; i++) { base(C - 3.2 - 1.8 - i * 3.6, 6, 1.8, 30, white); base(C + 3.2 + i * 3.6, 6, 1.8, 30, white); }
  g.save(); g.translate(cw / 2, ch - 58 * m); g.scale(1, m / w); g.fillStyle = white; g.font = `700 ${13 * w}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.scale(1, 1.25); g.fillText(ident, 0, 0); g.restore();
  for (let y = 90; y < 900; y += 50) base(C - 0.45, y, 0.9, 30, white);
  const bars = (y: number, n: number) => { for (let i = 0; i < n; i++) { base(C - 9 - 1.8 - i * 3.3, y, 1.8, 22, white); base(C + 9 + i * 3.3, y, 1.8, 22, white); } };
  bars(150, 3); base(C - 17, 300, 8, 50, white); base(C + 9, 300, 8, 50, white); bars(450, 2); bars(600, 1); bars(750, 1); wear(g, cw, ch, w, m, R, 2600);
  // thousands of landings' worth of rubber, thickest where everyone touches down
  for (let i = 0; i < 1500 * used; i++) { const y = 170 + (R() + R() + R()) * 190, q = R() < 0.5 ? -1 : 1, near = R() < 0.75; g.fillStyle = `rgba(13,13,15,${0.035 + R() * 0.06})`; g.fillRect((C + q * (near ? 3.2 + (R() - 0.5) * 3 : R() * 10)) * w, ch - y * m, (0.25 + R() * 0.4) * w, (18 + R() * 90) * m); }
  return finish(c);
}
function midTexture(W: number) {
  const cw = 1024, ch = 2048, len = 300, [c, g] = canvas(cw, ch), w = cw / W, m = ch / len, R = rng(4); asphaltBase(g, cw, ch, W, len, R); g.fillStyle = 'rgba(226,224,214,.93)'; g.fillRect(1.2 * w, 0, 0.9 * w, ch); g.fillRect((W - 2.1) * w, 0, 0.9 * w, ch); for (let y = 0; y < len; y += 50) g.fillRect((W / 2 - 0.45) * w, y * m, 0.9 * w, 30 * m); wear(g, cw, ch, w, m, R, 900);
  for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(13,13,15,${0.03 + R() * 0.05})`; g.fillRect((W / 2 + (R() < 0.5 ? -1 : 1) * (3.2 + (R() - 0.5) * 3)) * w, R() * ch, 0.35 * w, (20 + R() * 90) * m); } const t = finish(c); t.wrapT = THREE.RepeatWrapping; return t;
}
/** Paving that turns dark and mirror-like in the wet, with puddles where the surface dips. */
export function paved(o: THREE.MeshStandardMaterialParameters, grain = 9) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, ...o }); mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uWet: GL.uWet, uGr: { value: T.asphalt }, uGn: { value: T.asphaltN } });
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uWet; uniform sampler2D uGr,uGn; float pud = 0.; float hp(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); } float np(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hp(i),hp(i+vec2(1,0)),f.x),mix(hp(i+vec2(0,1)),hp(i+vec2(1,1)),f.x),f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 wp = vFogW.xz + cameraPosition.xz; float fd = length(vFogW); diffuseColor.rgb *= mix(1., texture2D(uGr, wp/${grain.toFixed(1)}).r*2., .75*exp(-fd/220.)+.12); diffuseColor.rgb *= .88+.24*np(wp/37.);
      pud = uWet*smoothstep(.40,.72, np(wp/19.)*.55 + np(wp/5.3)*.3 + np(wp/61.)*.25); diffuseColor.rgb *= 1.-.45*uWet-.25*pud;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, mix(.34,.05,pud), uWet);')
      .replace('#include <normal_fragment_maps>', 'vec3 gn = texture2D(uGn, wp/3.1).xyz*2.-1.; normal = normalize(normal + (viewMatrix*vec4(gn.x,0.,gn.y,0.)).xyz*(1.-pud)*.55*exp(-fd/90.));')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= mix(.25, 1.15, uWet);');
  }; return mat;
}

/** Runway lights: soft glowing dots that never shrink to nothing. */
export function points(p: number[], c: number[], size: number) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const [cv, x] = canvas(32, 32); const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(0.3, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
  const m = new THREE.PointsMaterial({ size, sizeAttenuation: true, vertexColors: true, map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = clamp(gl_PointSize, 2.0, 26.0);\n#include <logdepthbuf_vertex>'); };
  m.color.setScalar(1.7);
  return new THREE.Points(g, m);
}
export class Airport {
  group = new THREE.Group();
  private papi: { m: THREE.Mesh[]; p: { x: number; z: number } }[] = []; private sock: THREE.Object3D; private lamps!: THREE.PointsMaterial;
  private strobes: THREE.Points[] = [];
  constructor(scene: THREE.Scene, public r: Runway, parked: (i: number) => THREE.Object3D) {
    const G = this.group; G.position.set(r.cx, r.elev, r.cz); G.rotation.y = -r.heading * DEG; // local -z = landing direction, +x = right
    const L = r.length, W = r.width, H = L / 2;
    const lam = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(o);
    const flat = (w: number, l: number, x: number, z: number, y: number, mat: THREE.Material) => { const g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); if (!(mat as any).map) { const u = g.getAttribute('uv'); for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * w, u.getY(i) * l); } m.position.set(x, y, z); m.receiveShadow = true; G.add(m); return m; };
    // --- runway: two painted ends and a repeating middle ---
    const e1 = flat(W, 900, 0, H - 450, 0, paved({ map: endTexture(r.ident, W, 1) }));
    const e2 = flat(W, 900, 0, -H + 450, 0, paved({ map: endTexture(r.otherEnd, W, 0.5) })); e2.rotation.y = Math.PI; void e1;
    const mt = midTexture(W); mt.repeat.set(1, (L - 1800) / 300); flat(W, L - 1800, 0, 0, 0, paved({ map: mt }));
    const asphalt = paved({ color: '#4e4c4b' }), taxi = paved({ color: '#5a5856' }), conc = paved({ color: '#8e8b84' }, 14), yellow = paved({ color: '#c99a2e' });
    flat(W, 60, 0, H + 30, -0.02, asphalt); flat(W, 60, 0, -H - 30, -0.02, asphalt);
    // --- taxiways (left side) ---
    const tx = -190; flat(26, L, tx, 0, -0.2, taxi); flat(0.5, L, tx, 0, -0.14, yellow);
    for (const z of [H - 14, H * 0.45, -H * 0.1, -H * 0.55, -H + 14]) { flat(190, 26, tx / 2, z, -0.22, taxi); flat(150, 0.5, tx / 2 - 14, z, -0.15, yellow); flat(1, 26, -W / 2 - 60, z, -0.14, yellow); }
    const ax = -370; flat(300, 1500, ax - 5, 0, -0.24, conc);
    for (let z = -690; z <= 690; z += 60) flat(300, 0.35, ax - 5, z, -0.17, paved({ color: '#5d5b56' }));
    for (let x = -505; x <= -240; x += 53) flat(0.3, 1500, x, 0, -0.17, paved({ color: '#5d5b56' })); for (let i = 0; i < 7; i++) { const z = -250 + i * 87 + 11; if (i < 6) { flat(0.45, 80, -440, z, -0.13, yellow).rotation.y = Math.PI / 2; } } flat(0.6, 1200, -300, 0, -0.13, yellow);
    // grass worn away beside the paving
    for (const q of [-1, 1]) flat(7, L, q * (W / 2 + 3.5), 0, -0.06, asphalt);
    // --- buildings ---
    const parts: { g: THREE.BufferGeometry; c: string }[] = [], glass: { g: THREE.BufferGeometry; c: string }[] = [];
    const box = (x: number, y: number, z: number, w: number, h: number, l: number, c: string, to = parts, rot = 0) => { const g = new THREE.BoxGeometry(w, h, l); if (rot) g.rotateY(rot); g.translate(x, y + h / 2, z); to.push({ g, c }); };
    const goa = r === GOA, trim = goa ? '#e9d3b4' : '#ffffff', wall = goa ? '#f3e6cf' : '#eef1f3';
    box(-575, 0, 0, 74, 13, 640, wall); box(-537, 2, 0, 3, 10, 636, '#5fa6c4', glass); box(-575, 13, 0, 96, 2.2, 668, trim);
    // sculpted roof canopy
    for (let i = 0; i < 9; i++) { const g = new THREE.CylinderGeometry(38, 38, 70, 14, 1, false, -0.62, 1.24); g.rotateX(Math.PI / 2); g.rotateZ(Math.PI / 2); g.rotateY(0); const q = new THREE.SphereGeometry(36, 12, 6, 0, Math.PI * 2, 0, 0.75); q.scale(1.25, 0.6, 0.98); q.translate(-575, -1 - 0 + 0, -280 + i * 70); q.translate(0, 0.5, 0); parts.push({ g: q, c: i % 2 ? '#ffffff' : goa ? '#e8d6b8' : '#d3dbe0' }); g.dispose(); }
    for (let i = 0; i < 7; i++) { const z = -260 + i * 87; box(-505, 4.2, z, 62, 4, 4.5, '#dfe5ea'); box(-478, 4.0, z, 6.5, 4.6, 7, trim); box(-505, 0, z, 1.4, 4.2, 1.4, '#9aa3aa'); }
    // control tower
    const T = (rt: number, rb: number, h: number, y: number, c: string, to = parts) => { const g = new THREE.CylinderGeometry(rt, rb, h, 12); g.translate(-470, y + h / 2, 430); to.push({ g, c }); };
    T(4.5, 7, 52, 0, '#f7f4ec'); T(11, 6, 6, 52, trim); T(12, 10.5, 6.5, 58, '#3f88ab', glass); T(12.8, 12.8, 1.6, 64.5, '#ffffff'); T(0.3, 0.3, 12, 66, '#ff4f3c');
    // hangars
    for (let i = 0; i < 3; i++) { const g = new THREE.CylinderGeometry(33, 33, 76, 18, 1, false, 0, Math.PI); g.rotateZ(0); g.rotateX(Math.PI / 2); g.rotateY(Math.PI / 2); g.scale(1, 0.72, 1); g.rotateY(Math.PI / 2); g.translate(-540, 0, -480 - i * 76); void g; const s = new THREE.CylinderGeometry(33, 33, 76, 18); s.rotateZ(Math.PI / 2); s.scale(1, 0.75, 1); s.translate(-560, 0, -480 - i * 76); parts.push({ g: s, c: ['#d9b26a', '#f2f0ea', '#9fb7c2'][i] }); box(-521, 0, -480 - i * 76, 1, 17, 46, '#6d7880'); }
    // service vehicles
    const R = rng(3); for (let i = 0; i < 34; i++) { const x = -500 + R() * 150, z = -420 + R() * 800, rot = R() * 3; box(x, 0.3, z, 2.4, 1.9, 5 + R() * 3, ['#d9b23c', '#ffffff', '#c26a4a', '#5a8ea3'][(R() * 4) | 0], parts, rot); }
    const mk = (p: typeof parts, mat: THREE.Material) => { const m = new THREE.Mesh(merge(p), mat); m.castShadow = m.receiveShadow = true; G.add(m); };
    mk(parts, new THREE.MeshStandardMaterial({ vertexColors: true, map: concrete(11), roughness: 0.8, color: new THREE.Color(1.7, 1.7, 1.7), emissive: '#000' }));
    // curtain wall: panes, mullions, floors; lit from inside after dark
    const [gc, gg] = canvas(256, 256); gg.fillStyle = '#31434c'; gg.fillRect(0, 0, 256, 256); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { gg.fillStyle = ['#2d3f49', '#3a4f5a', '#263740', '#425a66'][(x * 3 + y * 5) % 4]; gg.fillRect(x * 64 + 3, y * 64 + 3, 58, 58); } gg.fillStyle = '#c9cdd0'; for (let k = 0; k < 4; k++) { gg.fillRect(k * 64, 0, 3, 256); gg.fillRect(0, k * 64, 256, 4); } const gt = finish(gc); gt.wrapS = gt.wrapT = THREE.RepeatWrapping; gt.repeat.set(1 / 10, 1 / 10);
    const gm = new THREE.MeshStandardMaterial({ map: gt, metalness: 0.55, roughness: 0.12, emissive: '#ffd9a0', emissiveMap: gt }); gm.onBeforeCompile = q => { q.uniforms.uNight = GL.uNight; q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= uNight*9.;'); }; mk(glass, gm);
    // apron floodlights
    const poles: typeof parts = []; for (let i = 0; i < 8; i++) { const g = new THREE.CylinderGeometry(0.25, 0.4, 24, 8); g.translate(-512, 12, -300 + i * 87); poles.push({ g, c: '#9aa0a4' }); const h = new THREE.BoxGeometry(1, 0.8, 5); h.translate(-512, 24, -300 + i * 87); poles.push({ g: h, c: '#d8dadc' }); } mk(poles, lam({ vertexColors: true }));
    // terminal name
    const [sc, sg] = canvas(1024, 128); sg.font = '700 118px "Barlow Condensed", sans-serif'; sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.fillStyle = goa ? '#c8401f' : '#1d3b63'; (sg as any).letterSpacing = '18px'; sg.fillText(goa ? 'GOA INTERNATIONAL' : 'MUMBAI', 512, 68);
    const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace; const sign = new THREE.Mesh(new THREE.PlaneGeometry(130, 16), new THREE.MeshBasicMaterial({ map: st, transparent: true, side: THREE.DoubleSide })); sign.rotation.y = Math.PI / 2; sign.position.set(-526, 23.5, 0); G.add(sign);
    // parked traffic
    for (let i = 0; i < 6; i++) { const p = parked(i); p.position.set(-456, 2.95, -250 + i * 87 + 11); p.rotation.y = Math.PI / 2; G.add(p); }

    // --- lights ---
    const lp: number[] = [], lc: number[] = []; const add = (x: number, z: number, c: string, y = 0.5) => { lp.push(x, y, z); const k = new THREE.Color(c); lc.push(k.r, k.g, k.b); };
    for (let z = -H; z <= H; z += 60) { const c = z < -H + 600 ? '#ffc24a' : '#fff6da'; add(-W / 2 - 1.5, z, c); add(W / 2 + 1.5, z, c); }
    for (let x = -W / 2; x <= W / 2; x += 3) { add(x, H + 2, '#3dff7e'); add(x, -H - 2, '#ff3b30'); }
    for (let z = -H; z < H; z += 120) { add(tx - 14, z, '#3f8cff'); add(tx + 14, z, '#3f8cff'); }
    const ends = goa ? [1] : [1, -1], sp: number[][] = []; // which ends have approach lights and PAPI
    for (const e of ends) { for (let i = 1; i <= 12; i++) for (let k = -2; k <= 2; k++) { add(k * 2, e * (H + 60 + i * 30), '#fff1c4', 1); if (i === 10) { add(k * 2 - 12, e * (H + 360), '#fff1c4', 1); add(k * 2 + 12, e * (H + 360), '#fff1c4', 1); } } const q: number[] = []; for (let i = 0; i < 10; i++) q.push(0, 1.4, e * (H + 90 + i * 33)); sp.push(q); }
    for (let z = -H + 30; z < H; z += 30) add(0, z, z < -H + 900 && Math.round(z / 30) % 2 ? '#ff5a4a' : '#fff2dc', 0.12); for (const e of ends) for (let z = 40; z < 900; z += 40) for (const q of [-1, 1]) for (let k = 0; k < 3; k++) add(q * (10 + k * 1.5), e * (H - z), '#fff2dc', 0.12); // centreline and touchdown zone
    for (let i = 0; i < 8; i++) for (let k = -2; k <= 2; k++) add(-511, -300 + i * 87 + k, '#ffe9c4', 24);
    const pt = points(lp, lc, 3.4); G.add(pt); this.lamps = pt.material as THREE.PointsMaterial;
    for (const q of sp) { const s = points(q, q.map(() => 1), 11); G.add(s); this.strobes.push(s); }
    const box4 = new THREE.BoxGeometry(1.6, 1, 1.2); for (const e of ends) { const l: THREE.Mesh[] = []; for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(1.5, 10, 8), new THREE.MeshBasicMaterial({ fog: false })); m.position.set(e * (-W / 2 - 16 - (3 - i) * 9), 1.2, e * (H - TDZ)); G.add(m); l.push(m); const b = new THREE.Mesh(box4, lam({ color: '#e07a3a' })); b.position.copy(m.position); b.position.y = 0.6; b.position.z += -e * 1.4; G.add(b); } const p = l[0].position, h = r.heading * DEG; this.papi.push({ m: l, p: { x: r.cx - p.z * Math.sin(h) + 0 * p.x, z: r.cz + p.z * Math.cos(h) } }); }
    // windsock
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), lam({ color: '#ffffff' })); pole.position.set(W / 2 + 45, 3.5, H - 380); G.add(pole);
    this.sock = new THREE.Group(); for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.75 - i * 0.09, 0.66 - i * 0.09, 1.3, 10, 1, true), lam({ color: i % 2 ? '#ffffff' : '#ff6a2b', side: THREE.DoubleSide })); s.rotation.x = Math.PI / 2; s.position.z = 0.65 + i * 1.3; this.sock.add(s); } this.sock.position.set(W / 2 + 45, 7, H - 380); G.add(this.sock);
    scene.add(G);
  }
  private v = new THREE.Vector3();
  update(t: number, cam: THREE.Vector3) {
    this.group.visible = Math.hypot(cam.x - this.r.cx, cam.z - this.r.cz) < 30000;
    if (!this.group.visible) return;
    // PAPI: each lamp flips from red to white at its own angle, 2.5° … 3.5°
    const lit = Math.max(GL.uNight.value, GL.uOv.value * 0.8); this.lamps.color.setScalar(0.9 + 1.5 * lit); this.lamps.size = 1.1 + 2.3 * lit;
    for (const { m: lamps, p } of this.papi) {
    const a = Math.atan2(cam.y - this.r.elev, Math.hypot(cam.x - p.x, cam.z - p.z)) / DEG;
    [3.5, 3.17, 2.83, 2.5].forEach((lim, i) => (lamps[i].material as THREE.MeshBasicMaterial).color.setRGB(...(a > lim ? [5, 4.8, 4.2] : [6, 0.25, 0.12]) as [number, number, number]));
    const d = lamps[0].getWorldPosition(this.v).distanceTo(cam); lamps.forEach(m => (m.material as THREE.MeshBasicMaterial).color.multiplyScalar(0.25 + 0.75 * Math.min(1, d / 700))); lamps.forEach(m => m.scale.setScalar(Math.min(7, 0.55 + d / 900))); }
    const k = Math.floor((t * 14) % 16); for (const s of this.strobes) { const c = s.geometry.getAttribute('color') as THREE.BufferAttribute; for (let i = 0; i < 10; i++) { const on = 9 - i === k ? 1.6 : 0; c.setXYZ(i, on, on, on); } c.needsUpdate = true; }
    this.sock.rotation.set(0.35 + Math.sin(t * 2.2) * 0.06, Math.sin(t * 0.7) * 0.25, 0);
  }
}
export { MUMBAI };
