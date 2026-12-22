import * as THREE from 'three';
import { GOA, MUMBAI, PATH } from '../sim/layout';
import { rng } from '../sim/terrain';
import type { Environment } from './env';

/** Fair-weather cumulus made of soft, sun-lit puffs, depth-sorted so they layer properly. */
export class Clouds {
  mesh: THREE.InstancedMesh; mat: THREE.ShaderMaterial;
  private n: number; private pos: Float32Array; private data: Float32Array; private order: number[]; private dist: Float32Array;
  private aPos: THREE.InstancedBufferAttribute; private aDat: THREE.InstancedBufferAttribute; private tick = 0;
  constructor(scene: THREE.Scene, private env: Environment, amount: number) {
    const R = rng(77), P: number[] = [], D: number[] = [];
    const N = Math.round(170 * amount);
    for (let i = 0; i < N; i++) {
      const p = PATH[Math.floor(((i + R()) / N) * (PATH.length - 1))];
      const off = (R() - 0.5) * 2; const lat = Math.sign(off) * (Math.abs(off) ** 0.8) * 17000;
      const x = p.x - p.tz * lat + (R() - 0.5) * 5000, z = p.z + p.tx * lat + (R() - 0.5) * 5000;
      if (Math.min(Math.hypot(x - MUMBAI.cx, z - MUMBAI.cz), Math.hypot(x - GOA.cx + 4000, z - GOA.cz)) < 5500) continue;
      const base = 980 + R() * 330, size = 420 + R() ** 2 * 1300, k = 9 + Math.round(size / 75), ang = R() * 3.1;
      for (let j = 0; j < k; j++) {
        const a = R() * 6.283, r = Math.sqrt(R()), core = 1 - r;
        const ex = Math.cos(a) * r * size * 1.05, ez = Math.sin(a) * r * size * 0.62;
        const y = base + (0.1 + R() * 0.9) * core * size * 0.62;
        const s = size * (0.30 + 0.36 * core + R() * 0.12);
        P.push(x + ex * Math.cos(ang) - ez * Math.sin(ang), y + s * 0.3, z + ex * Math.sin(ang) + ez * Math.cos(ang));
        D.push(s, (R() * 4) | 0, (y - base) / (size * 0.62), R() * 6.28);
      }
    }
    this.n = P.length / 3; this.pos = new Float32Array(P); this.data = new Float32Array(D); this.order = Array.from({ length: this.n }, (_, i) => i); this.dist = new Float32Array(this.n);
    const g = new THREE.PlaneGeometry(2, 2);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(P), 3); this.aDat = new THREE.InstancedBufferAttribute(new Float32Array(D), 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage); this.aDat.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.aPos); g.setAttribute('aDat', this.aDat);
    const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uFade: { value: 1 } }]);
    u.uTex = { value: this.puffs() };
    this.mat = new THREE.ShaderMaterial({
      uniforms: u, fog: true, transparent: true, depthWrite: false,
      vertexShader: `#include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 aPos; attribute vec4 aDat; varying vec2 vUv; varying vec2 vQ; varying vec3 vR, vU, vF; varying float vH, vA;
        void main(){
          vec4 mvPosition = viewMatrix*vec4(aPos,1.0); float d = length(mvPosition.xyz);
          vec3 f = normalize(aPos - cameraPosition), r = normalize(cross(f, vec3(0.,1.,0.))), u = cross(r, f);
          vQ = position.xy; float cs = cos(aDat.w), sn = sin(aDat.w); vec2 q = mat2(cs,sn,-sn,cs)*position.xy*.5+.5;
          vUv = (q + vec2(mod(aDat.y,2.), floor(aDat.y*.5)))*.5;
          vec3 w = aPos + (r*position.x*1.12 + u*position.y*.92)*aDat.x;
          vR = r; vU = u; vF = f; vH = aDat.z; vA = smoothstep(aDat.x*.35, aDat.x*1.7, d);
          mvPosition = viewMatrix*vec4(w,1.0); gl_Position = projectionMatrix*mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D uTex; uniform vec3 uLit,uShade,uSun; uniform float uFade; varying vec2 vUv,vQ; varying vec3 vR,vU,vF; varying float vH,vA;
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(uTex, vUv); float a = t.a*vA*uFade; if (a < .01) discard;
          a *= smoothstep(1.0,.72,dot(vQ,vQ)); if (a < .01) discard; float r2 = min(dot(vQ,vQ),1.); vec3 N = normalize(vR*(vQ.x+(t.r-.5)*.9) + vU*(vQ.y+(t.g-.5)*.9) - vF*sqrt(1.-r2*.8));
          float l = dot(N, uSun)*.5+.5; l = smoothstep(.12,.92,l)*(.52+.48*clamp(vH*1.1+vQ.y*.3+.25,0.,1.));
          vec3 c = mix(uShade*.92, uLit*1.32, l);
          float s = max(dot(normalize(vFogW), uSun), 0.); c += uLit*(pow(s,7.)*.55*(1.-t.a*.6) + pow(s,40.)*.8*(1.-t.a*.7));
          gl_FragColor = vec4(c, a);
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(g, this.mat, this.n); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; scene.add(this.mesh);
  }
  private puffs() {
    // 2×2 atlas: rg = surface bumps, a = soft density
    const S = 256, c = new Uint8Array(S * S * 4), R = rng(5);
    for (let k = 0; k < 4; k++) {
      const b: number[][] = []; for (let i = 0; i < 70; i++) { const a = R() * 6.28, r = Math.sqrt(R()) * 0.72; b.push([Math.cos(a) * r, Math.sin(a) * r, 0.10 + R() * 0.2 * (1.2 - r)]); }
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const u = (x / 127) * 2 - 1, v = (y / 127) * 2 - 1; let d = 0, nx = 0, ny = 0, top = 0;
        for (const [bx, by, br] of b) { const q = 1 - ((u - bx) ** 2 + (v - by) ** 2) / (br * br); if (q > 0) { d += q * q * 0.55; if (q > top) { top = q; nx = (u - bx) / br; ny = (v - by) / br; } } }
        const edge = 1 - Math.min(1, Math.max(0, (Math.hypot(u, v) - 0.55) / 0.43)); const i = ((y + (k >> 1) * 128) * S + x + (k & 1) * 128) * 4;
        c[i] = 128 + nx * 90 * top; c[i + 1] = 128 + ny * 90 * top; c[i + 2] = 255; c[i + 3] = 255 * Math.min(1, d * 1.15) * edge * edge * (3 - 2 * edge);
      }
    }
    const t = new THREE.DataTexture(c, S, S); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  }
  update(cam: THREE.Vector3) {
    this.mat.uniforms.uLit.value.copy(this.env.cloudLit); this.mat.uniforms.uShade.value.copy(this.env.cloudShade); this.mat.uniforms.uSun.value.copy(this.env.sunDir);
    if (this.tick++ % 12) return;
    const { pos, dist, order, data } = this;
    for (let i = 0; i < this.n; i++) dist[i] = (pos[i * 3] - cam.x) ** 2 + (pos[i * 3 + 1] - cam.y) ** 2 + (pos[i * 3 + 2] - cam.z) ** 2;
    order.sort((a, b) => dist[b] - dist[a]);
    const A = this.aPos.array as Float32Array, B = this.aDat.array as Float32Array;
    for (let k = 0; k < this.n; k++) { const i = order[k]; A[k * 3] = pos[i * 3]; A[k * 3 + 1] = pos[i * 3 + 1]; A[k * 3 + 2] = pos[i * 3 + 2]; for (let j = 0; j < 4; j++) B[k * 4 + j] = data[i * 4 + j]; }
    this.aPos.needsUpdate = this.aDat.needsUpdate = true;
  }
}
