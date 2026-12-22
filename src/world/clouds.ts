import * as THREE from 'three';
import { GOA, MUMBAI, WORLD_PATH } from '../sim/layout';
import { fbm, rng } from '../sim/terrain';
import type { Environment } from './env';
import { FT } from '../sim/layout';
import { G } from '../assets';
import type { Weather } from '../levels';

/** Fair-weather cumulus made of soft, sun-lit puffs, depth-sorted so they layer properly. */
export class Clouds {
  mesh: THREE.InstancedMesh; mat: THREE.ShaderMaterial;
  private n: number; private pos: Float32Array; private data: Float32Array; private order: number[]; private dist: Float32Array;
  private aPos: THREE.InstancedBufferAttribute; private aDat: THREE.InstancedBufferAttribute; private tick = 0; private group: Float32Array; private lift = 0; private share = 0.4; private list: number[] = [];
  constructor(scene: THREE.Scene, private env: Environment, amount: number) {
    const R = rng(77), P: number[] = [], D: number[] = [];
    const N = Math.round(300 * amount), K: number[] = [];
    for (let i = 0; i < N; i++) {
      const p = WORLD_PATH[Math.floor(((i + R()) / N) * (WORLD_PATH.length - 1))];
      const off = (R() - 0.5) * 2; const lat = Math.sign(off) * (Math.abs(off) ** 0.8) * 17000;
      const x = p.x - p.tz * lat + (R() - 0.5) * 5000, z = p.z + p.tx * lat + (R() - 0.5) * 5000;
      if (Math.min(Math.hypot(x - MUMBAI.cx, z - MUMBAI.cz), Math.hypot(x - GOA.cx + 4000, z - GOA.cz)) < 5500) continue;
      const base = 980 + R() * 330, size = 420 + R() ** 2 * 1400, k = 11 + Math.round(size / 60), ang = R() * 3.1, grp = R();
      for (let j = 0; j < k; j++) {
        const a = R() * 6.283, r = Math.sqrt(R()), core = 1 - r;
        const ex = Math.cos(a) * r * size * 1.05, ez = Math.sin(a) * r * size * 0.62;
        const y = base + (0.1 + R() * 0.9) * core * size * 0.62;
        const s = size * (0.24 + 0.34 * core + R() * 0.12); K.push(grp);
        P.push(x + ex * Math.cos(ang) - ez * Math.sin(ang), y + s * 0.3, z + ex * Math.sin(ang) + ez * Math.cos(ang));
        D.push(s, (R() * 4) | 0, (y - base) / (size * 0.62), R() * 6.28);
      }
    }
    this.n = P.length / 3; this.pos = new Float32Array(P); this.data = new Float32Array(D); this.order = Array.from({ length: this.n }, (_, i) => i); this.dist = new Float32Array(this.n); this.group = new Float32Array(K);
    const g = new THREE.PlaneGeometry(2, 2);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(P), 3); this.aDat = new THREE.InstancedBufferAttribute(new Float32Array(D), 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage); this.aDat.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.aPos); g.setAttribute('aDat', this.aDat);
    const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uFade: { value: 1 }, uLift: { value: 0 } }]); u.uFlash = G.uFlash; u.uNight = G.uNight; u.uOv = G.uOv;
    u.uTex = { value: this.puffs() };
    this.mat = new THREE.ShaderMaterial({
      uniforms: u, fog: true, transparent: true, depthWrite: false,
      vertexShader: `#include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 aPos; attribute vec4 aDat; uniform float uLift; varying vec2 vUv; varying vec2 vQ; varying vec3 vR, vU, vF; varying float vH, vA;
        void main(){
          vec3 P = aPos + vec3(0.,uLift,0.); vec4 mvPosition = viewMatrix*vec4(P,1.0); float d = length(mvPosition.xyz);
          vec3 f = normalize(P - cameraPosition), r = normalize(cross(f, vec3(0.,1.,0.))), u = cross(r, f);
          vQ = position.xy; float cs = cos(aDat.w), sn = sin(aDat.w); vec2 q = mat2(cs,sn,-sn,cs)*position.xy*.5+.5;
          vUv = (q + vec2(mod(aDat.y,2.), floor(aDat.y*.5)))*.5;
          vec3 w = P + (r*position.x*1.12 + u*position.y*.92)*aDat.x;
          vR = r; vU = u; vF = f; vH = aDat.z; vA = smoothstep(aDat.x*.35, aDat.x*1.7, d);
          mvPosition = viewMatrix*vec4(w,1.0); gl_Position = projectionMatrix*mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D uTex; uniform vec3 uLit,uShade,uSun; uniform float uFade,uFlash,uNight,uOv; varying vec2 vUv,vQ; varying vec3 vR,vU,vF; varying float vH,vA;
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(uTex, vUv); float a = t.a*vA*uFade; if (a < .01) discard;
          a *= smoothstep(1.0,.72,dot(vQ,vQ)); if (a < .01) discard; float r2 = min(dot(vQ,vQ),1.); vec3 N = normalize(vR*(vQ.x+(t.r-.5)*.9) + vU*(vQ.y+(t.g-.5)*.9) - vF*sqrt(1.-r2*.8));
          float l = dot(N, uSun)*.5+.5; l = smoothstep(.10,.95,l)*(.42+.58*clamp(vH*1.15+vQ.y*.32+.2,0.,1.))*(.82+.36*t.b);
          vec3 c = mix(uShade*(.78+.3*t.b), uLit*mix(1.28,1.,uOv), l);
          float s = max(dot(normalize(vFogW), uSun), 0.); c += uFlash*vec3(.5,.56,.8)*(.4+.6*l); c += uLit*(1.-uOv)*(1.-uNight)*(pow(s,7.)*.5*(1.-t.a*.6) + pow(s,40.)*.8*(1.-t.a*.7));
          gl_FragColor = vec4(c, a);
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, this.n); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; scene.add(this.mesh);
  }
  private puffs() {
    // 2×2 atlas: rg = surface bumps, a = soft density
    const H = 256, S = H * 2, c = new Uint8Array(S * S * 4), R = rng(5);
    for (let k = 0; k < 4; k++) {
      const b: number[][] = []; for (let i = 0; i < 54; i++) { const a = R() * 6.28, r = Math.sqrt(R()) * 0.66; b.push([Math.cos(a) * r, Math.sin(a) * r, 0.12 + R() * 0.22 * (1.2 - r)]); }
      const den = new Float32Array(H * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) { const u = (x / (H - 1)) * 2 - 1, v = (y / (H - 1)) * 2 - 1; let d = 0; for (const [bx, by, br] of b) { const q = 1 - ((u - bx) ** 2 + (v - by) ** 2) / (br * br); if (q > 0) d += q * q * 0.5; } const n = fbm(u * 3.4 + k * 9, v * 3.4, 5), n2 = fbm(u * 9 + k * 5, v * 9 + 3, 3); den[y * H + x] = Math.max(0, Math.min(1.6, d * (1.05 + n * 0.9 + n2 * 0.35)) - 0.10 - Math.max(0, -n) * 0.35); }
      for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) {
        const at = (i: number, j: number) => den[Math.max(0, Math.min(H - 1, j)) * H + Math.max(0, Math.min(H - 1, i))]; const u = (x / (H - 1)) * 2 - 1, v = (y / (H - 1)) * 2 - 1, d = at(x, y), nx = (at(x - 3, y) - at(x + 3, y)) * 1.5, ny = (at(x, y - 3) - at(x, y + 3)) * 1.5;
        const edge = 1 - Math.min(1, Math.max(0, (Math.hypot(u, v) - 0.5) / 0.48)), i = ((y + (k >> 1) * H) * S + x + (k & 1) * H) * 4; const q = (z: number) => 128 + Math.max(-127, Math.min(127, z * 127));
        c[i] = q(nx); c[i + 1] = q(ny); c[i + 2] = 255 * Math.min(1, d * 0.7); c[i + 3] = 255 * Math.min(1, d * 1.05) * edge * edge * (3 - 2 * edge);
      }
    }
    const t = new THREE.DataTexture(c, S, S); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  }
  /** How many clouds, and how high. Under a solid deck the same puffs become low rags of scud. */
  setWeather(w: Weather) {
    const deck = w.cover > 0.9; this.share = deck ? 0.75 : w.cover * 1.15; this.lift = (w.base * FT) - (deck ? 1010 : 1100); this.mat.uniforms.uLift.value = this.lift; this.mat.uniforms.uFade.value = deck ? 0.7 : 1; this.list = this.order.slice().filter(i => this.group[i] < this.share); this.mesh.count = this.list.length; this.tick = 0;
  }
  update(cam: THREE.Vector3) {
    this.mat.uniforms.uLit.value.copy(this.env.cloudLit); this.mat.uniforms.uShade.value.copy(this.env.cloudShade); this.mat.uniforms.uSun.value.copy(this.env.sunDir);
    if (this.tick++ % 12) return;
    const { pos, dist, data, lift } = this, order = this.list, n = order.length;
    for (const i of order) dist[i] = (pos[i * 3] - cam.x) ** 2 + (pos[i * 3 + 1] + lift - cam.y) ** 2 + (pos[i * 3 + 2] - cam.z) ** 2;
    order.sort((a, b) => dist[b] - dist[a]);
    const A = this.aPos.array as Float32Array, B = this.aDat.array as Float32Array;
    for (let k = 0; k < n; k++) { const i = order[k]; A[k * 3] = pos[i * 3]; A[k * 3 + 1] = pos[i * 3 + 1]; A[k * 3 + 2] = pos[i * 3 + 2]; for (let j = 0; j < 4; j++) B[k * 4 + j] = data[i * 4 + j]; }
    this.aPos.needsUpdate = this.aDat.needsUpdate = true;
  }
}
