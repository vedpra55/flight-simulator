import * as THREE from 'three';
import { FT, GOA, MUMBAI, PATH, Runway, fromRunway, toRunway } from '../sim/layout';
import { airportPad, cityMask, clamp, coastX, fbm, landDist, noise, rand2, rng, smooth, terrain } from '../sim/terrain';

const c = (h: string) => new THREE.Color(h);
const PAL = {
  sand: c('#f6d69a'), wet: c('#d9b27a'), grass: c('#6ea13e'), lush: c('#3f9438'), dry: c('#b5b04e'), forest: c('#1f6b35'), deep: c('#17522f'),
  soil: c('#c0623a'), rock: c('#8c7460'), city: c('#b7a794'), paddyA: c('#a6cf3f'), paddyB: c('#7dbb35'), paddyC: c('#d9c553'), airport: c('#7f9a48'),
};
const tmp = new THREE.Color();

function faceColor(x: number, z: number, h: number, slope: number, out: THREE.Color) {
  const d = landDist(x, z), j = rand2(Math.round(x), Math.round(z));
  if (h < 0) return out.copy(PAL.wet).multiplyScalar(0.8);
  const ap = airportPad(x, z), city = cityMask(x, z);
  if (d < 125 && ap < 0.4) out.copy(PAL.wet).lerp(PAL.sand, smooth(5, 50, d));
  else {
    const m = fbm(x / 1700, z / 1700, 3) * 0.5 + 0.5;
    out.copy(PAL.dry).lerp(PAL.grass, smooth(0.25, 0.45, m)).lerp(PAL.lush, smooth(0.5, 0.75, m));
    // paddy patchwork on the flats south of the city
    if (h < 45 && z > 24000 && m < 0.52) {
      const px = Math.floor((x + z * 0.3) / 230), pz = Math.floor((z - x * 0.3) / 170), k = rand2(px, pz);
      out.lerp(k < 0.4 ? PAL.paddyA : k < 0.75 ? PAL.paddyB : PAL.paddyC, 0.75);
    }
    if (noise(x / 420 + 9, z / 420) > 0.52 && city < 0.3) out.lerp(PAL.soil, 0.75);
    out.lerp(m > 0.5 ? PAL.forest : PAL.deep, smooth(60, 220, h) * 0.85);
    out.lerp(PAL.rock, smooth(0.55, 0.95, slope));
    out.lerp(PAL.city, city * (1 - smooth(45, 90, h)) * 0.92 * (1 - ap));
    out.lerp(PAL.airport, ap * 0.85);
    if (slope > 0.22 && d < 700) out.lerp(PAL.soil, smooth(0.22, 0.5, slope));
  }
  return out.multiplyScalar(0.9 + 0.2 * j);
}

const CHUNK = 3000;
function cellSize(cx: number, cz: number) {
  const da = Math.min(Math.hypot(cx - MUMBAI.cx, cz - MUMBAI.cz), Math.hypot(cx - GOA.cx, cz - GOA.cz));
  if (da < 5200) return 50;
  if (da < 9500) return 75;
  let dr = Infinity; for (let i = 0; i < PATH.length; i += 12) dr = Math.min(dr, Math.hypot(PATH[i].x - cx, PATH[i].z - cz));
  return dr < 11000 ? 125 : dr < 20000 ? 250 : 500;
}

export function buildTerrain(scene: THREE.Scene, uT: { value: number }) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.onBeforeCompile = s => {
    s.uniforms.uT = uT;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uT;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float nn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 wp = vFogW.xz + cameraPosition.xz; float fd = length(vFogW);
      if (vColor.a < 0.6) { // street grid
        vec2 g = abs(fract(wp/110.0) - 0.5)*110.0; float r = min(g.x, g.y); float aa = max(fd*0.0016, 0.4);
        float road = 1.0 - smoothstep(7.0-aa, 7.0+aa, r);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.115,.115,.13), road*.85*exp(-fd/9000.));
        float ln = (1.0 - smoothstep(.25, .25+aa, r)) * step(.5, fract((g.x<g.y?wp.y:wp.x)/9.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.85), ln*exp(-fd/500.));
      }
      diffuseColor.rgb *= 0.93 + 0.14*nn(wp/6.0)*exp(-fd/900.) + .06*nn(wp/37.0);
      diffuseColor.rgb *= mix(0.58, 1.0, smoothstep(.34,.52, nn(wp/1500. + uT*.006)*.65 + nn(wp/520. + uT*.012)*.35));`);
  };
  const col = new THREE.Color();
  const pos: number[] = []; const cols: number[] = [];
  for (let cz = -24000; cz < 84000; cz += CHUNK) for (let cx = -15000; cx < 39000; cx += CHUNK) {
    const mx = cx + CHUNK / 2, mz = cz + CHUNK / 2;
    if (landDist(mx, mz) < -4200) continue;
    const size = cellSize(mx, mz), n = CHUNK / size;
    const H = new Float32Array((n + 1) ** 2);
    let any = false;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const h = terrain(cx + i * size, cz + j * size); H[j * (n + 1) + i] = h; if (h > -1) any = true; }
    if (!any) continue;
    pos.length = 0; cols.length = 0;
    const tri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, dx: number, dy: number, dz: number) => {
      if (ay < -8 && by < -8 && dy < -8) return;
      pos.push(ax - mx, ay, az - mz, bx - mx, by, bz - mz, dx - mx, dy, dz - mz);
      const x = (ax + bx + dx) / 3, z = (az + bz + dz) / 3;
      const slope = (Math.max(ay, by, dy) - Math.min(ay, by, dy)) / size;
      faceColor(x, z, (ay + by + dy) / 3, slope, col);
      const a = cityMask(x, z) > 0.45 && airportPad(x, z) < 0.05 && landDist(x, z) > 190 && ay < 60 ? 90 : 255;
      const r = clamp(col.r, 0, 1) * 255, g = clamp(col.g, 0, 1) * 255, b = clamp(col.b, 0, 1) * 255;
      for (let k = 0; k < 3; k++) cols.push(r, g, b, a);
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x0 = cx + i * size, x1 = x0 + size, z0 = cz + j * size, z1 = z0 + size;
      const a = H[j * (n + 1) + i], b = H[j * (n + 1) + i + 1], d = H[(j + 1) * (n + 1) + i], e = H[(j + 1) * (n + 1) + i + 1];
      if ((i + j) & 1) { tri(x0, a, z0, x0, d, z1, x1, b, z0); tri(x1, b, z0, x0, d, z1, x1, e, z1); }
      else { tri(x0, a, z0, x0, d, z1, x1, e, z1); tri(x0, a, z0, x1, e, z1, x1, b, z0); }
    }
    // skirts hide cracks between detail levels
    const sk = size * 0.35;
    for (let i = 0; i < n; i++) {
      const edge = (ix: number, iz: number, jx: number, jz: number) => {
        const h0 = H[iz * (n + 1) + ix], h1 = H[jz * (n + 1) + jx]; if (h0 < 1 && h1 < 1) return;
        const ax = cx + ix * size, az = cz + iz * size, bx = cx + jx * size, bz = cz + jz * size;
        tri(ax, h0, az, ax, h0 - sk, az, bx, h1, bz); tri(bx, h1, bz, ax, h0 - sk, az, bx, h1 - sk, bz);
      };
      edge(i + 1, 0, i, 0); edge(i, n, i + 1, n); edge(0, i, 0, i + 1); edge(n, i + 1, n, i);
    }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(cols), 4, true));
    // flat shading takes its normal from derivatives; this keeps lambert happy
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 127 : 0)), 3, true));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.position.set(mx, 0, mz); m.receiveShadow = size <= 75; m.matrixAutoUpdate = false; m.updateMatrix();
    scene.add(m);
  }
}

// ---------- instanced scenery ----------
interface Inst { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; color: THREE.Color }
const TILE = 3000;
export class Scatter {
  private tiles = new Map<string, Inst[]>();
  meshes: { m: THREE.InstancedMesh; x: number; z: number; far: number }[] = [];
  count = 0;
  constructor(private geo: THREE.BufferGeometry, private mat: THREE.Material, private far: number, private shadow = true) {}
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, ry: number, color: THREE.Color) {
    const k = Math.floor(x / TILE) + ',' + Math.floor(z / TILE);
    let t = this.tiles.get(k); if (!t) this.tiles.set(k, (t = []));
    t.push({ x, y, z, sx, sy, sz, ry, color: color.clone() }); this.count++;
  }
  build(scene: THREE.Scene) {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (const t of this.tiles.values()) {
      const cx = t[0].x, cz = t[0].z;
      const m = new THREE.InstancedMesh(this.geo, this.mat, t.length);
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
  const P: number[] = [], N: number[] = [], C: number[] = [];
  for (const { g, c: k } of parts) {
    const q = g.index ? g.toNonIndexed() : g; const col = tmp.set(k as THREE.ColorRepresentation);
    const p = q.getAttribute('position'), n = q.getAttribute('normal');
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); C.push(col.r, col.g, col.b); }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return o;
}

function buildingMaterial() {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vBN; varying float vR;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vB = position*sc; vBN = normal; vR = fract(instanceMatrix[3].x*.173 + instanceMatrix[3].z*.311);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vB; varying vec3 vBN; varying float vR;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fd = length(vFogW); float wv = 0.0;
        if (abs(vBN.y) < .5) {
          vec2 uvw = vec2(abs(vBN.x) > .5 ? vB.z : vB.x, vB.y);
          vec2 cell = vec2(mix(3.4,5.2,vR), 3.6); vec2 f = fract(uvw/cell);
          float k = clamp(fd*.0011, .02, .5);
          float wx = vR > .62 ? 1.0 : smoothstep(.18-k,.18+k,f.x)*(1.-smoothstep(.82-k,.82+k,f.x));
          float wy = smoothstep(.28-k,.28+k,f.y)*(1.-smoothstep(.80-k,.80+k,f.y));
          wv = wx*wy*step(4.0, vB.y);
          vec3 glass = mix(vec3(.07,.17,.27), vec3(.20,.42,.55), fract(sin(dot(floor(uvw/cell), vec2(12.9,78.2)))*43758.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, wv*.88);
          diffuseColor.rgb *= mix(.62, 1.0, smoothstep(0., 22., vB.y));
        } else diffuseColor.rgb *= .92;`)
      .replace('#include <opaque_fragment>', `outgoingLight += wv * vec3(.9,.62,.34) * pow(max(dot(normalize(vFogW - 2.0*dot(vFogW, vec3(vBN))*vec3(vBN)), normalize(vec3(-.8,.35,.4))),0.), 24.) * 1.1;
        #include <opaque_fragment>`);
  };
  return m;
}

export function palmGeo() {
  const parts: { g: THREE.BufferGeometry; c: string }[] = [];
  const t1 = new THREE.CylinderGeometry(0.16, 0.26, 5, 5); t1.translate(0, 2.5, 0); t1.rotateZ(0.05);
  const t2 = new THREE.CylinderGeometry(0.12, 0.16, 5, 5); t2.translate(0, 2.4, 0); t2.rotateZ(-0.1); t2.translate(-0.25, 4.9, 0);
  parts.push({ g: t1, c: '#9b7a52' }, { g: t2, c: '#a88860' });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, up = i % 2 ? 0.5 : 0.1;
    const mk = (l: number, w0: number, w1: number, x0: number, y0: number, dy: number) => { const s = new THREE.BufferGeometry(); const x1 = x0 + l, y1 = y0 + dy;
      s.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, 0, x1, y1 - 0.25, w1, x1, y1, 0, x0, y0, 0, x0, y0 - 0.2, w0, x1, y1 - 0.25, w1, x0, y0, 0, x1, y1, 0, x1, y1 - 0.25, -w1, x0, y0, 0, x1, y1 - 0.25, -w1, x0, y0 - 0.2, -w0], 3)); s.computeVertexNormals(); return s; };
    for (const g of [mk(1.8, 0.15, 0.6, 0, 0, up), mk(1.9, 0.6, 0.05, 1.8, up, -1.2)]) { g.rotateY(a); g.translate(0.25, 9.7, 0); parts.push({ g, c: i % 3 ? '#3fae3f' : '#6cc63f' }); }
  }
  return merge(parts);
}
function treeGeo() {
  const tr = new THREE.CylinderGeometry(0.25, 0.4, 3, 5); tr.translate(0, 1.5, 0);
  const a = new THREE.IcosahedronGeometry(2.7, 1); a.scale(1, 0.85, 1); a.translate(0, 4.8, 0);
  const b = new THREE.IcosahedronGeometry(1.9, 0); b.translate(1.6, 3.9, 0.8);
  const d = new THREE.IcosahedronGeometry(1.7, 0); d.translate(-1.3, 4.1, -1.1);
  return merge([{ g: tr, c: '#7a5636' }, { g: a, c: '#ffffff' }, { g: b, c: '#dfe8cf' }, { g: d, c: '#eef3dd' }]);
}
function houseGeo() {
  const b = new THREE.BoxGeometry(1, 1, 1); b.translate(0, 0.5, 0);
  const r = new THREE.CylinderGeometry(0.01, 0.86, 0.62, 4, 1); r.rotateY(Math.PI / 4); r.translate(0, 1.3, 0);
  return merge([{ g: b, c: '#ffffff' }, { g: r, c: '#d9512c' }]);
}

export function buildScenery(scene: THREE.Scene, density: number) {
  const R = rng(11), col = new THREE.Color();
  const cube = new THREE.BoxGeometry(1, 1, 1); cube.translate(0, 0.5, 0);
  const bMat = buildingMaterial();
  const low = new Scatter(cube, bMat, 24000), tall = new Scatter(cube, bMat, 90000);
  const hash = new Map<number, number[]>(); // obstacle grid
  const obstacle = (x: number, z: number, hw: number, top: number) => { const k = Math.floor(x / 220) * 4096 + Math.floor(z / 220); const a = hash.get(k) ?? []; a.push(x, z, hw, top); hash.set(k, a); };
  const warm = ['#f2e3cd', '#e9cfae', '#d9b28c', '#f0d9d0', '#cfd8dc', '#efe9dd', '#e6b89a', '#b9c7cc', '#f7efe2', '#dba67f', '#c9d6c4'];
  const roofs = ['#3e7fc4', '#8a5a44', '#a8683c', '#6b7f8c', '#c9a77f', '#2f9db0', '#9c4a34', '#d8c9ae'];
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
      col.set(slum ? roofs[(R() * roofs.length) | 0] : hub > 60 && R() < 0.5 ? ['#7fb3c8', '#a9c9d6', '#dfe9ee', '#5f93b5'][(R() * 4) | 0] : warm[(R() * warm.length) | 0]);
      (h > 55 ? tall : low).add(x + ox, y - 1, z + oz, w, h, l, 0, col);
      if (h > 25) obstacle(x + ox, z + oz, Math.max(w, l) / 2, y + h);
      if (h > 60 && R() < 0.7) tall.add(x + ox, y + h - 1, z + oz, w * 0.62, h * (0.12 + R() * 0.2), l * 0.62, 0, col.multiplyScalar(0.96));
      if (h > 120) tall.add(x + ox, y + h, z + oz, 1.6, h * 0.42, 1.6, 0, col.set('#e8e8e8'));
    }
  }
  low.build(scene); tall.build(scene);

  // Goa: villages, palms, forest
  const vc = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), vf = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const houses = new Scatter(houseGeo(), vf, 11000), palms = new Scatter(palmGeo(), vc, 6500), trees = new Scatter(treeGeo(), vf, 7000);
  const walls = ['#ffffff', '#fff3d6', '#ffd98a', '#9fd6e8', '#f7b7a3', '#fdf6ea', '#ffe9b8'];
  const greens = ['#4aa53c', '#6cbb3c', '#2f8c3f', '#8cc83f', '#3a9a5a', '#c2c94a'];
  const clear = (r: Runway, x: number, z: number, side: number) => { const p = toRunway(r, x, z); return Math.abs(p.across) > side + Math.max(0, Math.abs(p.along) - r.length / 2) * 0.02 || Math.abs(p.along) > r.length / 2 + 900; };
  const tries = 62000 * density;
  for (let i = 0; i < tries; i++) {
    const x = GOA.cx - 6000 + R() * 15000, z = GOA.cz - 11000 + R() * 21000;
    const d = landDist(x, z); if (d < 45) continue;
    const y = terrain(x, z); if (y < 1.2) continue;
    if (airportPad(x, z) > 0.35 && !clear(GOA, x, z, 880)) continue;
    const pad = airportPad(x, z); if (pad > 0.5) continue;
    const village = noise(x / 1300 + 3, z / 1300);
    if (d < 420) { if (R() < 0.8) palms.add(x, y - 0.2, z, 1 + R() * 0.5, 0.9 + R() * 0.6, 1 + R() * 0.5, R() * 6.3, col.setHSL(0.27, 0, 0.8 + R() * 0.25)); else if (d > 150 && R() < 0.6) houses.add(x, y - 0.5, z, 11 + R() * 9, 4.5 + R() * 4, 10 + R() * 7, R() * 3, col.set(walls[(R() * walls.length) | 0])); }
    else if (village > 0.22 && R() < 0.5) houses.add(x, y - 0.8, z, 11 + R() * 10, 5 + R() * 5, 10 + R() * 8, R() * 3, col.set(walls[(R() * walls.length) | 0]));
    else if (R() < 0.18) palms.add(x, y - 0.2, z, 1 + R() * 0.5, 0.9 + R() * 0.5, 1 + R() * 0.5, R() * 6.3, col.setScalar(0.85 + R() * 0.2));
    else if (y > 30 || R() < 0.55) { const s = 1 + R() * 1.3; trees.add(x, y - 0.4, z, s, s * (0.85 + R() * 0.4), s, R() * 6.3, col.set(greens[(R() * greens.length) | 0])); }
  }
  // Mumbai greenery and Juhu palms
  for (let i = 0; i < 15000 * density; i++) {
    const x = -5200 + R() * 9500, z = -5200 + R() * 10400, d = landDist(x, z); if (d < 60) continue;
    const y = terrain(x, z); if (y < 1.2 || airportPad(x, z) > 0.3) continue;
    const s = 0.9 + R();
    if (d < 230) palms.add(x, y - 0.2, z, 1.2, 1.1 + R() * 0.5, 1.2, R() * 6.3, col.setScalar(0.95));
    else if (noise(x / 900, z / 900) > 0.55 || R() < 0.12) trees.add(x, y - 0.4, z, s, s, s, R() * 6.3, col.set(greens[(R() * 5) | 0]));
  }
  houses.build(scene); palms.build(scene); trees.build(scene);

  seaLink(scene); landmarks(scene); const boats = fleet(scene, R);
  const sets = [low, tall, houses, palms, trees];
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

function seaLink(scene: THREE.Scene) {
  // Bandra–Worli Sea Link, sweeping across Mahim bay
  const parts: { g: THREE.BufferGeometry; c: string }[] = [];
  const z0 = 3300, z1 = 8600, x = (z: number) => { const t = (z - z0) / (z1 - z0); return (coastX(z0) + 250) * (1 - t) + (coastX(z1) + 250) * t - Math.sin(t * Math.PI) * 900; };
  const N = 60;
  for (let i = 0; i < N; i++) {
    const a = z0 + ((z1 - z0) * i) / N, b = z0 + ((z1 - z0) * (i + 1)) / N, xa = x(a), xb = x(b), len = Math.hypot(b - a, xb - xa), ang = Math.atan2(xb - xa, b - a);
    const deck = new THREE.BoxGeometry(34, 3, len + 1); deck.rotateY(ang); deck.translate((xa + xb) / 2, 24, (a + b) / 2); parts.push({ g: deck, c: '#d9d5cc' });
    const road = new THREE.BoxGeometry(29, 0.4, len + 1); road.rotateY(ang); road.translate((xa + xb) / 2, 25.8, (a + b) / 2); parts.push({ g: road, c: '#4a4d55' });
    if (i % 2 === 0) { const p = new THREE.BoxGeometry(16, 26, 5); p.rotateY(ang); p.translate(xa, 11, a); parts.push({ g: p, c: '#c4beb2' }); }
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
  const m = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true })); scene.add(m);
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
    else { const c = ['#ff5f7e', '#ffb23e', '#2fc4c9', '#ffffff', '#ff8147'][i % 5]; cone(x, yy + 2, z, 2.4, 1.1, c, 8); box(x, yy, z, 0.15, 2.2, 0.15, '#ffffff'); }
  }
  const m = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })); m.castShadow = true; scene.add(m);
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
    m.setColorAt(list.length, col.set(['#ff7a59', '#ffffff', '#3aa0d8', '#ffd25e', '#5ac18e'][(R() * 5) | 0]));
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
