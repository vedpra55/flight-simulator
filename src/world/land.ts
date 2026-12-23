import * as THREE from 'three';
import { G, T } from '../assets';
import { FT, GOA, HILL, MUMBAI, PALM, WORLD_PATH, Runway, fromRunway, toRunway } from '../sim/layout';
import { airportPad, cityMask, clamp, coastX, fbm, landDist, noise, rand2, rng, smooth, stripClear, terrain } from '../sim/terrain';

const c = (h: string) => new THREE.Color(h);
const PAL = {
  sand: c('#cdb892'), wet: c('#9d8a6c'), grass: c('#74793f'), lush: c('#556630'), dry: c('#9c8f62'), forest: c('#38472a'), deep: c('#33422b'),
  soil: c('#8f5b41'), rock: c('#7b7063'), city: c('#8d8880'), paddyA: c('#87923f'), paddyB: c('#67783a'), paddyC: c('#a8995c'), airport: c('#7d7c4c'),
};
const tmp = new THREE.Color();

/** Ground colour, plus which photo texture gives it detail: [grass, rock and soil, sand and streets, farmed fields]. */
function groundAt(x: number, z: number, h: number, slope: number, out: THREE.Color, w: number[]) {
  const d = landDist(x, z); w[0] = w[1] = w[2] = w[3] = 0;
  if (h < 0) { out.copy(PAL.wet).multiplyScalar(0.8); w[2] = 1; return; }
  const ap = airportPad(x, z), city = cityMask(x, z);
  if (d < 125 && ap < 0.4) { const k = smooth(80, 125, d); out.copy(PAL.wet).lerp(PAL.sand, smooth(4, 45, d)).lerp(PAL.dry, k * 0.7); w[2] = 1 - k; w[0] = k; return; }
  const m = fbm(x / 1700, z / 1700, 3) * 0.5 + 0.5; out.copy(PAL.dry).lerp(PAL.grass, smooth(0.25, 0.45, m)).lerp(PAL.lush, smooth(0.5, 0.75, m)); w[0] = 1;
  const farm = z > 21000 ? (1 - smooth(38, 70, h)) * (1 - smooth(0.10, 0.2, slope)) * (1 - ap) * smooth(250, 600, d) * smooth(-0.35, 0.05, noise(x / 2600 + 5, z / 2600)) : 0; if (farm > 0) w[3] = farm;
  const so = smooth(0.42, 0.62, noise(x / 420 + 9, z / 420)) * (1 - city) * (1 - farm) * 0.7; out.lerp(PAL.soil, so); w[1] = so;
  out.lerp(m > 0.5 ? PAL.forest : PAL.deep, smooth(60, 220, h) * 0.9); const rk = smooth(0.5, 0.95, slope); out.lerp(PAL.rock, rk); w[1] = Math.max(w[1], rk);
  const ct = city * (1 - smooth(45, 90, h)) * (1 - ap); out.lerp(PAL.city, ct * 0.92); w[2] = ct; out.lerp(PAL.airport, ap * 0.85);
  if (slope > 0.22 && d < 700) { const k = smooth(0.22, 0.5, slope); out.lerp(PAL.soil, k); w[1] = Math.max(w[1], k); }
  w[0] = Math.max(0, 1 - w[1] - w[2]);
}

const CHUNK = 3000;
function cellSize(cx: number, cz: number) {
  const da = Math.min(Math.hypot(cx - MUMBAI.cx, cz - MUMBAI.cz), Math.hypot(cx - GOA.cx, cz - GOA.cz));
  if (da < 5200 || Math.min(Math.hypot(cx - PALM.cx, cz - PALM.cz), Math.hypot(cx - HILL.cx, cz - HILL.cz)) < 2600) return 50;
  if (da < 9500) return 75;
  let dr = Infinity; for (let i = 0; i < WORLD_PATH.length; i += 12) dr = Math.min(dr, Math.hypot(WORLD_PATH[i].x - cx, WORLD_PATH[i].z - cz));
  return dr < 11000 ? 125 : dr < 20000 ? 250 : 500;
}

export function buildTerrain(scene: THREE.Scene) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uT: G.uT, uNight: G.uNight, uWet: G.uWet, uOv: G.uOv, uTex: { value: T.ground } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aDet; varying vec4 vDet;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDet = aDet;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uT,uNight,uWet,uOv; uniform highp sampler2DArray uTex; varying vec4 vDet; float lampGlow = 0.;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float nn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }
      vec3 tx(vec2 p, float l){ return texture(uTex, vec3(p, l)).rgb*2.; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 wp = vFogW.xz + cameraPosition.xz; float fd = length(vFogW);
      vec2 rp = mat2(.8,.6,-.6,.8)*wp; float n1 = nn(wp/410.), n2 = nn(rp/67.);
      // each ground type is photographed detail at three sizes, so it holds up from the runway edge to 5,000 feet
      vec3 gr = tx(wp/7., 0.)*.5 + tx(rp/61., 1.)*.5, so = tx(wp/11., 2.), sa = tx(wp/9., 3.);
      vec3 det = gr*vDet.x + so*vDet.y + sa*vDet.z; float tot = max(vDet.x+vDet.y+vDet.z, .01); det /= tot;
      vec3 far = mix(tx(rp/390., 1.), tx(wp/930., 2.), .45); det = mix(det, vec3(1.), smoothstep(700., 5000., fd)*.75) * mix(vec3(1.), far, .8);
      if (vDet.w > .02) { // small irregular fields with hedges between them
        vec2 q = mat2(.92,.39,-.39,.92)*wp; q += 26.*vec2(nn(wp/170.), nn(wp/170.+7.)); q /= vec2(96.,58.); q.x += hh(vec2(floor(q.y),3.))*5.; vec2 f = fract(q), id = floor(q); float t = hh(id), e = min(min(f.x,1.-f.x)*96., min(f.y,1.-f.y)*58.), aa = max(1., fd*.0012);
        vec3 fc = t<.3 ? vec3(.225,.262,.060) : t<.55 ? vec3(.128,.180,.050) : t<.78 ? vec3(.345,.290,.125) : vec3(.235,.150,.085); fc *= .85+.3*hh(id+9.); fc *= .93+.14*sin((t<.5?f.x*96.:f.y*58.)*1.3)*exp(-fd/500.);
        fc = mix(vec3(.060,.080,.030), fc, smoothstep(1.5-aa*.4, 3.2+aa, e)); diffuseColor.rgb = mix(diffuseColor.rgb, fc, vDet.w*.9); }
      diffuseColor.rgb *= det*(.80+.30*n1+.14*n2);
      if (vColor.a < 0.6) { // streets, lamps and headlights
        vec2 g = abs(fract(wp/110.0) - 0.5)*110.0; float r = min(g.x, g.y); float aa = max(fd*0.0016, 0.4);
        float road = 1.0 - smoothstep(7.0-aa, 7.0+aa, r), walk = (1.0 - smoothstep(10.-aa,10.+aa,r))*(1.-road); vec3 rc = vec3(.062,.062,.066)*tx(wp/12., 4.);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30,.285,.26), walk*.5*exp(-fd/3000.)); diffuseColor.rgb = mix(diffuseColor.rgb, rc, road*.9*exp(-fd/14000.));
        float al = g.x<g.y?wp.y:wp.x, ln = (1.0 - smoothstep(.12, .12+aa, r)) * step(.5, fract(al/9.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.6), ln*.7*exp(-fd/300.));
        vec2 lp = vec2(r-8., (fract(al/36.)-.5)*36.); float pool = exp(-dot(lp,lp)/90.); lampGlow = uNight*(mix(pool*1.1, .18, smoothstep(400.,2600.,fd)) + .02);
        float car = step(.72, hh(vec2(floor(al/22.-uT*.6*(r<3.5?1.:-1.)), floor(wp.x/110.)+floor(wp.y/110.)*7.)))*smoothstep(1.6,.2,abs(r-3.4)); lampGlow += uNight*car*.9*exp(-fd/2500.);
      }
      diffuseColor.rgb *= mix(mix(.62, 1.0, smoothstep(.34,.52, nn(wp/1500. + uT*.006)*.65 + nn(wp/520. + uT*.012)*.35)), 1., uOv);
      diffuseColor.rgb *= 1. - .34*uWet;`)
      .replace('#include <opaque_fragment>', 'outgoingLight += lampGlow*vec3(1.,.62,.28)*(diffuseColor.rgb*2.2+.05);\n#include <opaque_fragment>');
  };
  const col = new THREE.Color(), W = [0, 0, 0, 0];
  for (let cz = -24000; cz < 84000; cz += CHUNK) for (let cx = -15000; cx < 39000; cx += CHUNK) {
    const mx = cx + CHUNK / 2, mz = cz + CHUNK / 2; if (landDist(mx, mz) < -4200) continue;
    const size = cellSize(mx, mz), n = CHUNK / size, m = n + 3, H = new Float32Array(m * m); let any = false; // one cell of overlap, so light runs smoothly across chunks
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const h = terrain(cx + (i - 1) * size, cz + (j - 1) * size); H[j * m + i] = h; if (h > -1) any = true; }
    if (!any) continue;
    const V = (n + 1) ** 2, S = n * 4, pos = new Float32Array((V + S * 2) * 3), nor = new Int8Array((V + S * 2) * 4), cl = new Uint8Array((V + S * 2) * 4), dt = new Uint8Array((V + S * 2) * 4), I: number[] = [];
    const h = (i: number, j: number) => H[(j + 1) * m + i + 1]; let o = 0;
    const put = (i: number, j: number, drop: number) => {
      const y = h(i, j), x = cx + i * size, z = cz + j * size, dx = (h(i + 1, j) - h(i - 1, j)) / (2 * size), dz = (h(i, j + 1) - h(i, j - 1)) / (2 * size), l = Math.hypot(dx, 1, dz); pos[o * 3] = x - mx; pos[o * 3 + 1] = y - drop; pos[o * 3 + 2] = z - mz; nor[o * 4] = (-dx / l) * 127; nor[o * 4 + 1] = 127 / l; nor[o * 4 + 2] = (-dz / l) * 127;
      groundAt(x, z, y, Math.hypot(dx, dz) * 1.25, col, W); const a = cityMask(x, z) > 0.45 && airportPad(x, z) < 0.05 && landDist(x, z) > 190 && y < 60 ? 90 : 255; cl[o * 4] = clamp(col.r, 0, 1) * 255; cl[o * 4 + 1] = clamp(col.g, 0, 1) * 255; cl[o * 4 + 2] = clamp(col.b, 0, 1) * 255; cl[o * 4 + 3] = a; for (let k = 0; k < 4; k++) dt[o * 4 + k] = W[k] * 255; return o++;
    };
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) put(i, j, 0);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, d = a + n + 1, e = d + 1; if (pos[a * 3 + 1] < -8 && pos[b * 3 + 1] < -8 && pos[d * 3 + 1] < -8 && pos[e * 3 + 1] < -8) continue; ((i + j) & 1) ? I.push(a, d, b, b, d, e) : I.push(a, d, e, a, e, b); }
    const sk = size * 0.35, edge = (i: number, j: number, i2: number, j2: number) => { if (h(i, j) < 1 && h(i2, j2) < 1) return; const a = j * (n + 1) + i, b = j2 * (n + 1) + i2, d = put(i, j, sk), e = put(i2, j2, sk); I.push(a, d, b, b, d, e); };
    for (let i = 0; i < n; i++) { edge(i + 1, 0, i, 0); edge(i, n, i + 1, n); edge(0, i, 0, i + 1); edge(n, i + 1, n, i); }
    if (!I.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, o * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, o * 4), 4, true)); g.setAttribute('color', new THREE.BufferAttribute(cl.subarray(0, o * 4), 4, true)); g.setAttribute('aDet', new THREE.BufferAttribute(dt.subarray(0, o * 4), 4, true)); g.setIndex(I); g.computeBoundingSphere();
    const q = new THREE.Mesh(g, mat); q.position.set(mx, 0, mz); q.receiveShadow = size <= 75; q.matrixAutoUpdate = false; q.updateMatrix(); scene.add(q);
  }
}

// ---------- instanced scenery ----------
interface Inst { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; color: THREE.Color; k: number }
const TILE = 3000;
export class Scatter {
  private tiles = new Map<string, Inst[]>();
  meshes: { m: THREE.InstancedMesh; x: number; z: number; far: number }[] = [];
  count = 0;
  constructor(private geo: THREE.BufferGeometry, private mat: THREE.Material, private far: number, private shadow = true) {}
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, ry: number, color: THREE.Color, face = 0) {
    const k = Math.floor(x / TILE) + ',' + Math.floor(z / TILE);
    let t = this.tiles.get(k); if (!t) this.tiles.set(k, (t = []));
    t.push({ x, y, z, sx, sy, sz, ry, color: color.clone(), k: face }); this.count++;
  }
  build(scene: THREE.Scene) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (const t of this.tiles.values()) {
      const cx = t[0].x, cz = t[0].z;
      const g = new THREE.BufferGeometry(); for (const k in this.geo.attributes) g.setAttribute(k, this.geo.attributes[k]); g.setIndex(this.geo.index); g.setAttribute('aFace', new THREE.InstancedBufferAttribute(new Float32Array(t.map(o => o.k)), 1));
      const m = new THREE.InstancedMesh(g, this.mat, t.length);
      t.forEach((o, i) => { m.setMatrixAt(i, M.compose(p.set(o.x - cx, o.y, o.z - cz), q.setFromAxisAngle(up, o.ry), s.set(o.sx, o.sy, o.sz))); m.setColorAt(i, o.color); });
      m.position.set(cx, 0, cz); m.castShadow = this.shadow; m.receiveShadow = this.shadow; m.computeBoundingSphere(); m.updateMatrix(); m.matrixAutoUpdate = false;
      scene.add(m); this.meshes.push({ m, x: cx, z: cz, far: this.far });
    }
    this.tiles.clear(); return this;
  }
  cull(cam: THREE.Vector3) { for (const o of this.meshes) o.m.visible = Math.hypot(cam.x - o.x, cam.z - o.z, cam.y * 0.8) < o.far; }
}

/** Merge simple coloured parts into one geometry with vertex colours. */
export function merge(parts: { g: THREE.BufferGeometry; c: string | THREE.Color }[]) {
  const P: number[] = [], N: number[] = [], C: number[] = [], U: number[] = [];
  for (const { g, c: k } of parts) {
    const q = g.index ? g.toNonIndexed() : g; const col = tmp.set(k as THREE.ColorRepresentation);
    const p = q.getAttribute('position'), n = q.getAttribute('normal');
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); C.push(col.r, col.g, col.b); }
    for (let i = 0; i < p.count; i += 3) { const nx = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), ny = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), nz = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2)); for (let k = i; k < i + 3; k++) ny > nx && ny > nz ? U.push(p.getX(k), p.getZ(k)) : nx > nz ? U.push(p.getZ(k), p.getY(k)) : U.push(p.getX(k), p.getY(k)); }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return o;
}

/** Walls come from the facade photos, roofs from the roof photos; `aFace` = facade layer + 10 × roof layer. */
function buildingMaterial() {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uNight: G.uNight, uWet: G.uWet, uOv: G.uOv, uSkyH: G.uSkyH, uSkyZ: G.uSkyZ, uSunDir: G.uSunDir, uSunCol: G.uSunCol, uFac: { value: T.facades }, uRoof: { value: T.roofs } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFace; varying vec3 vB, vBN, vWN, vSz; varying float vR; flat varying float vF;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vB = position*sc; vSz = sc; vBN = normal; vF = aFace; vWN = mat3(instanceMatrix)*(normal/(sc*sc)); vR = fract(instanceMatrix[3].x*.173 + instanceMatrix[3].z*.311);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vB, vBN, vWN, vSz; varying float vR; flat varying float vF; uniform float uNight,uWet,uOv; uniform vec3 uSkyH,uSkyZ,uSunDir,uSunCol; uniform highp sampler2DArray uFac,uRoof; vec3 extra = vec3(0.);
      float hb(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fd = length(vFogW), roofL = floor(vF*.1+.01), fl = mod(vF,10.);
        if (vBN.y < .3) {
          vec2 size = fl<.5 ? vec2(24.,35.) : fl<1.5 ? vec2(20.,28.) : fl<2.5 ? vec2(30.,54.) : vec2(14.,12.8), n = fl<.5 ? vec2(16.,10.) : fl<1.5 ? vec2(14.,8.) : fl<2.5 ? vec2(16.) : vec2(4.);
          vec2 q = vec2(abs(vBN.x) > .5 ? vB.z : vB.x, vB.y)/size + vec2(floor(vR*n.x)/n.x + .5, 0.); q.y = -q.y; vec4 t = texture(uFac, vec3(q, fl)); float gl = smoothstep(.35,.65,t.a), tower = step(fl, 2.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(1.), diffuseColor.rgb, .4), tower) * mix(t.rgb*1.05, t.rgb, gl); if (tower < .5) diffuseColor.rgb = mix(diffuseColor.rgb, t.rgb*.9, gl);
          diffuseColor.rgb *= mix(.72, 1.0, smoothstep(0., 14., vB.y));
          vec3 N = normalize(vWN), V = normalize(vFogW), R = reflect(V, N); float fr = (.10+.12*tower) + .7*pow(1.-abs(dot(N,V)), 4.); vec3 sky = mix(uSkyH, uSkyZ, smoothstep(-.05,.5,R.y))*mix(.35,1.,smoothstep(-.25,.05,R.y));
          extra += gl*fr*sky*.85 + gl*uSunCol*pow(max(dot(R,uSunDir),0.),90.)*2.5*(1.-uOv);
          float lit = step(mix(.60,.72,tower), hb(floor(q*n)+floor(vR*97.))); vec3 lc = mix(vec3(1.,.60,.28), vec3(.85,.92,1.), step(.72, hb(floor(q*n)+3.7))*.8); extra += uNight*gl*lit*lc*(.35+.5*hb(floor(q*n)+8.1))*mix(1.,.7,smoothstep(1500.,6000.,fd));
        } else { vec3 rt = texture(uRoof, vec3(abs(vBN.y) > .95 ? vB.xz*.11 : vec2(abs(vBN.x)>abs(vBN.z)?vB.z:vB.x, vB.y*1.7)*.21, roofL)).rgb; diffuseColor.rgb = roofL < .5 ? rt*(.8+.4*vR) : roofL < 1.5 ? mix(vec3(.46,.44,.41), diffuseColor.rgb, .25)*rt*1.9 : mix(vec3(.42,.45,.50), diffuseColor.rgb, .5)*rt*1.5; }
        if (vBN.y > .95 && roofL > .5) { // parapet, its shadow, water stains and roof patches
          float e = min(vSz.x*.5-abs(vB.x), vSz.z*.5-abs(vB.z)), w = max(.7, fd*.0011); vec2 pc = floor(vB.xz/7.5+vR*31.); diffuseColor.rgb *= mix(1., .62+.55*hb(pc), .55); diffuseColor.rgb *= mix(.55, 1., smoothstep(w, w+2.6, e)); diffuseColor.rgb = mix(vec3(.60,.57,.53)*(.75+.4*vR), diffuseColor.rgb, step(w, e)); }
        diffuseColor.rgb *= 1.-.22*uWet;`)
      .replace('#include <opaque_fragment>', 'outgoingLight += extra;\n#include <opaque_fragment>');
  };
  return m;
}

/** Trees: one camera-facing card each, cut from renders of scanned trees, lit as if round. Columns: broad, spreading, tall, palm. */
const KIND = [{ size: 5.33, h: 5.03, gain: 2.5 }, { size: 4.46, h: 3.41, gain: 2.5 }, { size: 4.83, h: 4.56, gain: 2.3 }, { size: 11.88, h: 11.21, gain: 0.85 }];
class Trees {
  private tiles = new Map<string, number[]>(); meshes: { m: THREE.Mesh; s: THREE.Mesh; x: number; z: number }[] = []; count = 0;
  constructor(private far: number) {}
  /** k = species, s = size in metres of the whole card */
  add(x: number, y: number, z: number, k: number, s: number, tint: number) { const id = Math.floor(x / 1500) + ',' + Math.floor(z / 1500); let t = this.tiles.get(id); if (!t) this.tiles.set(id, (t = [])); t.push(x, y, z, k, s, tint); this.count++; }
  build(scene: THREE.Scene) {
    const quad = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), idx = [0, 1, 2, 0, 2, 3];
    const inst = 'attribute vec4 iP; attribute vec3 iK;';
    const mat = new THREE.ShaderMaterial({ fog: true, side: THREE.DoubleSide, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uMap: { value: T.trees }, uSunDir: G.uSunDir, uSunCol: G.uSunCol, uAmb: G.uAmb, uAmbG: G.uAmbG, uWet: G.uWet, uT: G.uT, uOv: G.uOv }, vertexShader: `#include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      ${inst} uniform float uT; varying vec2 vUv, vC; varying vec3 vX,vY,vZ; varying float vG;
      void main(){ vec3 P = iP.xyz; float s = iP.w; vec3 to = normalize(cameraPosition - P - vec3(0.,s*.5,0.)); vec3 r = normalize(cross(vec3(0.,1.,0.), to)), pu = cross(to, r); float top = step(.46 + iK.z*.12, to.y); vec3 u = mix(normalize(mix(vec3(0.,1.,0.), pu, smoothstep(.12,.6,to.y)*.6)), pu, top);
        float hk = iK.x < .5 ? .944 : iK.x < 1.5 ? .765 : .944; vec2 q = position.xy; float sway = sin(uT*1.3 + P.x*.13 + P.z*.11)*.012*q.y*q.y; vec3 w = P + r*(q.x + sway)*s + mix(u*(q.y-.015), vec3(0.,hk*.5,0.) + u*(q.y-.5), top)*s;
        float fx = iK.z > .5 ? -q.x : q.x; vUv = vec2((iK.x + fx + .5)/4., (q.y + (1.-top))*.5); vC = vec2(q.x*2., q.y*2.-1.); vX = r; vY = u; vZ = to; vG = iK.y;
        vec4 mvPosition = viewMatrix*vec4(w,1.); gl_Position = projectionMatrix*mvPosition;
      #include <logdepthbuf_vertex>
      #include <fog_vertex>
      }`, fragmentShader: `#include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uMap; uniform vec3 uSunDir,uSunCol,uAmb,uAmbG; uniform float uWet,uOv; varying vec2 vUv, vC; varying vec3 vX,vY,vZ; varying float vG;
      void main(){
      #include <logdepthbuf_fragment>
      vec4 t = texture2D(uMap, vUv); vec2 dx = dFdx(vUv)*vec2(2048.,1024.), dy = dFdy(vUv)*vec2(2048.,1024.); float lod = max(0., .5*log2(max(dot(dx,dx),dot(dy,dy)))); if (t.a*(1.+lod*.32) < .42) discard;
      vec3 N = normalize(vX*vC.x + vY*(vC.y*.8+.25) + vZ*sqrt(max(.05,1.-dot(vC,vC)*.6))); float l = dot(N,uSunDir)*.5+.5; l = l*l; vec3 a = t.rgb*vG; a *= 1.-.2*uWet;
      vec3 c = a*(uSunCol*l*1.05 + mix(uAmbG,uAmb,N.y*.5+.5)); c += a*vec3(1.1,1.2,.5)*uSunCol*pow(max(0.,dot(-vZ,uSunDir)),4.)*.35*(1.-uOv); gl_FragColor = vec4(c,1.);
      #include <fog_fragment>
      }` });
    const sh = new THREE.ShaderMaterial({ fog: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, uniforms: { uSunDir: G.uSunDir, uOv: G.uOv, uNight: G.uNight, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) }, vertexShader: `#include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      ${inst} uniform vec3 uSunDir; varying vec2 vC; varying float vD; void main(){ float s = iP.w; vec2 q = vec2(position.x*2., position.y*2.-1.); vec2 d = -uSunDir.xz/max(uSunDir.y,.3); vec2 f = normalize(d+1e-4), r = vec2(-f.y,f.x); vec3 w = iP.xyz + vec3(0.,.55,0.); vec2 o = f*(q.y*(.42+.3*length(d))+.32*length(d)) + r*q.x*.44; w.xz += o*s; vC = q; vec4 mvPosition = viewMatrix*vec4(w,1.); vD = length(mvPosition.xyz); gl_Position = projectionMatrix*mvPosition;
      #include <logdepthbuf_vertex>
      #include <fog_vertex>
      }`, fragmentShader: `#include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform float uOv,uNight; varying vec2 vC; varying float vD; void main(){
      #include <logdepthbuf_fragment>
      float a = smoothstep(1.,.35,length(vC))*mix(.62,.35,uOv)*(1.-uNight*.7)*(1.-smoothstep(1600.,2600.,vD)); if (a<.01) discard; gl_FragColor = vec4(0.,0.,0.,a*(1.-hazeAmount(vFogW))); }` });
    for (const t of this.tiles.values()) {
      const n = t.length / 6, P = new Float32Array(n * 4), K = new Float32Array(n * 3), cx = t[0], cz = t[2]; let R2 = 0;
      for (let i = 0; i < n; i++) { const o = i * 6, k = t[o + 3]; P.set([t[o], t[o + 1], t[o + 2], t[o + 4]], i * 4); K.set([k, KIND[k].gain * t[o + 5], rand2(i, k)], i * 3); R2 = Math.max(R2, Math.hypot(t[o] - cx, t[o + 2] - cz)); }
      const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(quad, 3)); g.setIndex(idx); g.instanceCount = n; g.setAttribute('iP', new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iK', new THREE.InstancedBufferAttribute(K, 3)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, t[1] + 10, cz), R2 + 60);
      const m = new THREE.Mesh(g, mat), s = new THREE.Mesh(g, sh); s.renderOrder = -5; scene.add(m, s); this.meshes.push({ m, s, x: cx, z: cz });
    }
    this.tiles.clear(); return this;
  }
  cull(cam: THREE.Vector3) { for (const o of this.meshes) { const d = Math.hypot(cam.x - o.x, cam.z - o.z, cam.y * 0.8); o.m.visible = d < this.far; o.s.visible = d < 4200; } }
}
function houseGeo() {
  const b = new THREE.BoxGeometry(1, 1, 1); b.translate(0, 0.5, 0); // hipped roof with a ridge and wide eaves
  const e = 0.6, y0 = 0.94, y1 = 1.5, r = 0.22, v = [[-e, y0, -e], [e, y0, -e], [e, y0, e], [-e, y0, e], [0, y1, -r], [0, y1, r]], f = [[0, 4, 1], [2, 5, 3], [1, 4, 5], [1, 5, 2], [3, 5, 4], [3, 4, 0], [0, 1, 2], [0, 2, 3]];
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(f.flatMap(t => t.flatMap(i => v[i])), 3)); q.computeVertexNormals(); return merge([{ g: b, c: '#ffffff' }, { g: q, c: '#ffffff' }]);
}

export function buildScenery(scene: THREE.Scene, density: number) {
  const R = rng(11), col = new THREE.Color();
  const cube = new THREE.BoxGeometry(1, 1, 1); cube.translate(0, 0.5, 0);
  const bMat = buildingMaterial();
  const low = new Scatter(cube, bMat, 24000), tall = new Scatter(cube, bMat, 90000);
  const hash = new Map<number, number[]>(); // obstacle grid
  const obstacle = (x: number, z: number, hw: number, top: number) => { const k = Math.floor(x / 220) * 4096 + Math.floor(z / 220); const a = hash.get(k) ?? []; a.push(x, z, hw, top); hash.set(k, a); };
  const warm = ['#e2dcd0', '#d2c8b6', '#bfb09c', '#cfc6c0', '#c4c9ca', '#dcd9d2', '#c6b4a6', '#aeb6b8', '#e6e2da', '#b5a290', '#b9c0b5', '#d6ccb0'];
  const street: number[] = [];
  const roofs = ['#4d6f93', '#8a6a58', '#977058', '#77838a', '#b39f82', '#5c8a92', '#8a5a4a', '#bdb39f'];
  const tank = new Scatter(new THREE.CylinderGeometry(0.5, 0.5, 1, 10).translate(0, 0.5, 0), new THREE.MeshLambertMaterial(), 3500, false);
  const G = 110;
  const hubs = [[-1300, 10400, 1500, 210], [900, 5300, 1000, 105], [-1700, 14600, 1700, 170], [-1500, -7600, 2100, 120], [2600, -4600, 1500, 75], [700, 12400, 1300, 135]];
  for (let gx = -60; gx < 74; gx++) for (let gz = -122; gz < 186; gz++) {
    const x = gx * G, z = gz * G; // cell centres line up with the street shader
    const d = landDist(x, z);
    if (d < 230 || cityMask(x, z) < 0.45 || airportPad(x, z) > 0.03) continue;
    const y = terrain(x, z); if (y > 55 || y < 1) continue;
    const rel = toRunway(MUMBAI, x, z);
    const cone = Math.abs(rel.across) < 420 + Math.max(0, Math.abs(rel.along) - 1700) * 0.18;
    const park = noise(x / 900, z / 900) > 0.58; if (park) continue;
    let hub = 0; for (const [hx, hz, hr, hh] of hubs) hub = Math.max(hub, hh * Math.exp(-(((x - hx) ** 2 + (z - hz) ** 2) / (hr * hr))));
    const near = Math.hypot(x, z) < 5200;
    const lots = near ? 4 : z > 9000 && x > 3000 ? 1 : 2;
    for (let k = 0; k < lots; k++) {
      if (R() > density && lots > 1) continue;
      const ox = lots === 1 ? 0 : (k & 1 ? 23 : -23), oz = lots < 3 ? 0 : (k & 2 ? 23 : -23);
      const w = lots === 1 ? 46 + R() * 24 : 24 + R() * 14, l = lots === 4 ? 24 + R() * 14 : 40 + R() * 30;
      const slum = noise(x / 700 + 40, z / 700) > 0.25 && hub < 20;
      let h = slum ? 5 + R() * 5 : 11 + R() * 22 + (R() < 0.1 ? 30 : 0);
      h += hub * (0.35 + R() ** 2 * 0.95);
      if (cone) h = Math.min(h, 9 + Math.max(0, Math.abs(rel.along) - 2300) * 0.022);
      col.set(slum ? roofs[(R() * roofs.length) | 0] : hub > 60 && R() < 0.5 ? ['#9fb6bf', '#b9c7cc', '#dfe3e4', '#8aa2b0'][(R() * 4) | 0] : warm[(R() * warm.length) | 0]);
      const glassy = hub > 60 && h > 60 && R() < 0.55, face = slum ? 25 : (glassy ? (R() * 3) | 0 : 3 + ((R() * 3) | 0)) + 10; (h > 55 ? tall : low).add(x + ox, y - 1, z + oz, w, h, l, 0, col, face);
      if (near && !slum && h < 70) { const c2 = col.clone(); low.add(x + ox + (R() - 0.5) * w * 0.5, y + h - 1, z + oz + (R() - 0.5) * l * 0.5, 5, 3.2, 4, 0, c2, 13); for (let q = 0; q < 2 + R() * 3; q++) tank.add(x + ox + (R() - 0.5) * w * 0.7, y + h - 1, z + oz + (R() - 0.5) * l * 0.7, 2, 2.1, 2, 0, tmp.set(R() < 0.7 ? '#17181a' : '#d9d9d4')); }
      if (near && !slum && lots === 4) { // a lower wing, a shed or a shop front beside the block, and trees in the compound
        const sx = k & 1 ? 1 : -1, sz = k & 2 ? 1 : -1; if (R() < 0.75) { const a = R() < 0.5, hh = Math.min(h, 4 + R() * 9); low.add(x + ox + (a ? -sx * (w * 0.5 + 3) : 0), y - 1, z + oz + (a ? 0 : -sz * (l * 0.5 + 3)), a ? 9 : w * (0.4 + R() * 0.5), hh, a ? l * (0.4 + R() * 0.5) : 9, 0, col.clone().multiplyScalar(0.85 + R() * 0.25), 13 + ((R() * 3) | 0)); }
        for (let q = 0; q < 4; q++) if (R() < 0.62) { const side = R() < 0.5, r = R() * 44; street.push(x + sx * (side ? 45 : 4 + r), y, z + sz * (side ? 4 + r : 45)); }
      }
      if (h > 25) obstacle(x + ox, z + oz, Math.max(w, l) / 2, y + h);
      if (h > 60 && R() < 0.7) tall.add(x + ox, y + h - 1, z + oz, w * 0.62, h * (0.12 + R() * 0.2), l * 0.62, 0, col.multiplyScalar(0.96), face);
      if (h > 120) tall.add(x + ox, y + h, z + oz, 1.6, h * 0.42, 1.6, 0, col.set('#c8c8c8'), 13);
    }
  }
  low.build(scene); tall.build(scene); tank.build(scene);

  // Goa: villages, palms, forest
  const houses = new Scatter(houseGeo(), bMat, 11000), trees = new Trees(9000);
  const walls = ['#ece9e2', '#e8dcc0', '#dfc68f', '#a9c3c9', '#d9b0a2', '#efe9dc', '#e2cf9f'];
  const clear = (r: Runway, x: number, z: number, side: number) => { const p = toRunway(r, x, z); return Math.abs(p.across) > side + Math.max(0, Math.abs(p.along) - r.length / 2) * 0.02 || Math.abs(p.along) > r.length / 2 + 900; };
  const palm = (x: number, y: number, z: number) => trees.add(x, y - 0.3, z, 3, 11.9 * (0.85 + R() * 0.6), 0.8 + R() * 0.4), tree = (x: number, y: number, z: number, big = 1) => { const k = (R() * 3) | 0; trees.add(x, y - 0.3, z, k, (9 + R() * 8) * big, 0.75 + R() * 0.5); };
  const house = (x: number, y: number, z: number) => houses.add(x, y - 0.8, z, 11 + R() * 9, 4 + ((R() * 2) | 0) * 3.2, 10 + R() * 7, R() * 3, col.set(walls[(R() * walls.length) | 0]), 3 + (R() < 0.12 ? 20 : R() < 0.2 ? 10 : 0));
  const tries = 150000 * density;
  for (let i = 0; i < tries; i++) {
    const x = GOA.cx - 6500 + R() * 14000, z = GOA.cz - 10500 + R() * 20500;
    const d = landDist(x, z); if (d < 45) continue;
    const y = terrain(x, z); if (y < 1.2) continue;
    if (Math.hypot(x - GOA.cx, z - GOA.cz) < 4000 && airportPad(x, z) > 0.35 && !clear(GOA, x, z, 880)) continue;
    const pad = airportPad(x, z); if (!stripClear(x, z)) continue; const nearStrip = Math.min(Math.hypot(x - PALM.cx, z - PALM.cz), Math.hypot(x - HILL.cx, z - HILL.cz)) < 900; if (pad > 0.5 && !nearStrip) continue;
    const rel = toRunway(GOA, x, z); if (Math.abs(rel.across) < 130 && Math.abs(rel.along) < GOA.length / 2 + 1100) continue;
    const village = noise(x / 1300 + 3, z / 1300), wood = fbm(x / 620, z / 620, 3) + smooth(25, 90, y) * 0.5;
    if (d < 420) { if (R() < 0.55) palm(x, y, z); else if (d > 150 && R() < 0.16) house(x, y, z); }
    else if (village > 0.22 && R() < 0.16) house(x, y, z);
    else if (R() < 0.05) palm(x, y, z);
    else if (wood > -0.05 ? R() < 0.95 : R() < 0.13) tree(x, y, z);
  }
  // Mumbai greenery and Juhu palms, and wooded hills along the way
  for (let i = 0; i < 26000 * density; i++) {
    const x = -5200 + R() * 9500, z = -5200 + R() * 10400, d = landDist(x, z); if (d < 60) continue;
    const y = terrain(x, z); if (y < 1.2 || airportPad(x, z) > 0.3) continue; const g = Math.min(Math.abs(((x / 110) % 1 + 1) % 1 - 0.5), Math.abs(((z / 110) % 1 + 1) % 1 - 0.5)) * 110; const park = noise(x / 900, z / 900) > 0.55 || cityMask(x, z) < 0.45;
    if (d < 230) palm(x, y, z); else if (park ? g > 9 : g > 9 && g < 13) tree(x, y, z, 0.85);
  }
  for (let i = 0; i < street.length; i += 3) if (R() < density) (R() < 0.18 ? palm : tree)(street[i], street[i + 1], street[i + 2], 0.8);
  houses.build(scene); trees.build(scene);

  seaLink(scene); landmarks(scene); const boats = fleet(scene, R);
  const sets = [low, tall, tank, houses, trees];
  return {
    cull: (cam: THREE.Vector3) => sets.forEach(s => s.cull(cam)), boats,
    hit: (x: number, y: number, z: number) => {
      if (y > 420) return false;
      const gx = Math.floor(x / 220), gz = Math.floor(z / 220);
      const a = hash.get(gx * 4096 + gz); if (!a) return false;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(x - a[i]) < a[i + 2] && Math.abs(z - a[i + 1]) < a[i + 2] && y < a[i + 3]) return true;
      return false;
    },
  };
}

/** Weathered grey detail for anything built with `merge`, whose uv is in metres. */
export function concrete(size = 9, k = 1.9) { const t = T.asphalt.clone(); t.repeat.set(1 / size, 1 / size); t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; void k; return t; }
function seaLink(scene: THREE.Scene) {
  // Bandra–Worli Sea Link, sweeping across Mahim bay
  const parts: { g: THREE.BufferGeometry; c: string }[] = [];
  const z0 = 3300, z1 = 8600, x = (z: number) => { const t = (z - z0) / (z1 - z0); return (coastX(z0) + 250) * (1 - t) + (coastX(z1) + 250) * t - Math.sin(t * Math.PI) * 900; };
  const N = 60;
  for (let i = 0; i < N; i++) {
    const a = z0 + ((z1 - z0) * i) / N, b = z0 + ((z1 - z0) * (i + 1)) / N, xa = x(a), xb = x(b), len = Math.hypot(b - a, xb - xa), ang = Math.atan2(xb - xa, b - a);
    const deck = new THREE.BoxGeometry(34, 3, len + 1); deck.rotateY(ang); deck.translate((xa + xb) / 2, 24, (a + b) / 2); parts.push({ g: deck, c: '#ffffff' });
    const road = new THREE.BoxGeometry(29, 0.4, len + 1); road.rotateY(ang); road.translate((xa + xb) / 2, 25.8, (a + b) / 2); parts.push({ g: road, c: '#4a4d55' });
    if (i % 2 === 0) { const p = new THREE.BoxGeometry(16, 26, 5); p.rotateY(ang); p.translate(xa, 11, a); parts.push({ g: p, c: '#ffffff' }); }
  }
  for (const zt of [5000, 6100]) {
    const X = x(zt);
    for (const s of [-1, 1]) { const leg = new THREE.CylinderGeometry(3, 6, 128, 6); leg.rotateZ(s * 0.13); leg.translate(X + s * 12, 62, zt); parts.push({ g: leg, c: '#f4efe4' }); }
    const top = new THREE.BoxGeometry(12, 16, 9); top.translate(X, 128, zt); parts.push({ g: top, c: '#f4efe4' });
    for (let k = 1; k <= 11; k++) for (const dir of [-1, 1]) {
      const zz = zt + dir * k * 25, xx = x(zz), h = 122 - k * 1.5 - 26, dx = xx - X, dz = zz - zt, L = Math.hypot(dx, h, dz);
      const cab = new THREE.CylinderGeometry(0.4, 0.4, L, 3); cab.translate(0, -L / 2, 0);
      cab.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(dx, -h, dz).normalize())); cab.translate(X, 122 - k * 1.5, zt); parts.push({ g: cab, c: '#ffffff' });
    }
  }
  const m = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, map: concrete() })); scene.add(m);
}

function landmarks(scene: THREE.Scene) {
  const parts: { g: THREE.BufferGeometry; c: string }[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, l: number, c: string) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(x, y + h / 2, z); parts.push({ g, c }); };
  const cone = (x: number, y: number, z: number, r: number, h: number, c: string, n = 4) => { const g = new THREE.ConeGeometry(r, h, n); if (n === 4) g.rotateY(Math.PI / 4); g.translate(x, y + h / 2, z); parts.push({ g, c }); };
  // whitewashed church on the headland beside the Goa approach
  const p = fromRunway(GOA, -GOA.length / 2 - 420, -760), y = terrain(p.x, p.z) - 1;
  box(p.x, y, p.z, 40, 17, 17, '#fffaf0'); box(p.x - 22, y, p.z - 9, 9, 29, 9, '#ffffff'); box(p.x - 22, y, p.z + 9, 9, 29, 9, '#ffffff'); cone(p.x - 22, y + 29, p.z - 9, 6.5, 9, '#d9512c'); cone(p.x - 22, y + 29, p.z + 9, 6.5, 9, '#d9512c'); box(p.x - 22, y, p.z, 7, 23, 10, '#fff3dc');
  // lighthouse to the north
  const lx = coastX(GOA.cz - 3600) + 160, lz = GOA.cz - 3600, ly = terrain(lx, lz) - 1;
  for (let i = 0; i < 5; i++) { const g = new THREE.CylinderGeometry(4 - i * 0.35, 4.4 - i * 0.35, 8, 12); g.translate(lx, ly + 4 + i * 8, lz); parts.push({ g, c: i % 2 ? '#e8432e' : '#ffffff' }); }
  cone(lx, ly + 44, lz, 3.4, 4, '#e8432e', 12); box(lx, ly + 40, lz, 4, 4, 4, '#ffe28a');
  // beach shacks and umbrellas under the approach
  const R = rng(5);
  for (let i = 0; i < 90; i++) {
    const z = GOA.cz - 3000 + R() * 6200; let x = coastX(z); for (let k = 0; k < 30 && landDist(x, z) < 45; k++) x += 8;
    const yy = terrain(x, z); if (yy < 0.5 || yy > 9) continue;
    if (i % 4 === 0) { box(x + 35, yy - 0.5, z, 12, 4, 9, '#e8c088'); cone(x + 35, yy + 3.5, z, 9, 4, '#c98f4e'); }
    else { const c = ['#c9707c', '#d9a54e', '#5fa0a3', '#ffffff', '#c97a55'][i % 5]; cone(x, yy + 2, z, 2.4, 1.1, c, 8); box(x, yy, z, 0.15, 2.2, 0.15, '#ffffff'); }
  }
  const m = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, map: concrete() })); m.castShadow = true; scene.add(m);
}

function fleet(scene: THREE.Scene, R: () => number) {
  const hull = new THREE.CylinderGeometry(2.2, 1.3, 1.8, 6, 1); hull.scale(0.8, 1, 3.4); hull.translate(0, 0.6, 0);
  const cab = new THREE.BoxGeometry(2, 1.8, 3); cab.translate(0, 2.2, 2.6);
  const mast = new THREE.CylinderGeometry(0.08, 0.1, 8, 4); mast.translate(0, 5, -1);
  const sail = new THREE.BufferGeometry(); sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 9, -1, 0, 1.9, -1, 0, 2.2, 5.4, 0, 9, -1.1, 0, 2, -6, 0, 1.9, -1.1], 3)); sail.computeVertexNormals();
  const wake = new THREE.BufferGeometry(); wake.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.15, -6, -9, 0.12, 60, -5, 0.12, 60, 0, 0.15, -6, 5, 0.12, 60, 9, 0.12, 60], 3)); wake.computeVertexNormals();
  const geo = merge([{ g: hull, c: '#ffffff' }, { g: cab, c: '#fff4dd' }, { g: mast, c: '#7a5636' }, { g: sail, c: '#fffaf0' }, { g: wake, c: '#f4ffff' }]);
  const n = 150, m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), n);
  const list: { x: number; z: number; h: number; v: number; s: number }[] = [], col = new THREE.Color();
  while (list.length < n) {
    const near = list.length < 90; const z = near ? (list.length % 2 ? GOA.cz : 0) - 6000 + R() * 12000 : -6000 + R() * 70000, x = coastX(z) - 300 - R() * (near ? 4200 : 9000);
    if (landDist(x, z) > -250) continue;
    m.setColorAt(list.length, col.set(['#b8695a', '#e6e6e2', '#5d8fae', '#cfb068', '#6f9c86'][(R() * 5) | 0]));
    list.push({ x, z, h: R() * 6.3, v: 2 + R() * 4, s: 1.2 + R() * 1.6 });
  }
  m.frustumCulled = false; scene.add(m);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  return (t: number) => {
    list.forEach((b, i) => { const a = b.h + t * 0.012; e.set(Math.sin(t + i) * 0.03, a, Math.sin(t * 0.8 + i * 2) * 0.05); M.compose(p.set(b.x + Math.cos(a) * 220 * b.v / 5, 0, b.z - Math.sin(a) * 220 * b.v / 5), q.setFromEuler(e), s.setScalar(b.s)); m.setMatrixAt(i, M); });
    m.instanceMatrix.needsUpdate = true;
  };
}
export { FT };
