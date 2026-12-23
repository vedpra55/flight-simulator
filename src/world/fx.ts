import * as THREE from 'three';
import type { Aircraft } from '../sim/aircraft';
import { GOA, MUMBAI, PATH, ROUTE, ROUTES, S_END, altAt, FT } from '../sim/layout';
import { clamp, ground, isWater, lerp } from '../sim/terrain';

const MAX = 1400;
interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; age: number; s0: number; s1: number; r: number; g: number; b: number; a: number; drag: number; up: number }

export class Effects {
  private p: P[] = []; private pts: THREE.Points; private aPos = new Float32Array(MAX * 3); private aCol = new Float32Array(MAX * 4); private aSize = new Float32Array(MAX);
  private trails: Trail[]; private debris: { m: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; r: number }[] = [];
  private big = 1; private fire: { p: THREE.Vector3; t: number; water: boolean } | null = null; private flash = new THREE.PointLight('#ffb36b', 0, 900, 1.2);
  gates: THREE.Mesh[] = []; private gateMat: THREE.MeshBasicMaterial[] = []; gateS: number[] = []; showGates = true;
  constructor(private scene: THREE.Scene) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.aPos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.aCol, 4)); g.setAttribute('aSize', new THREE.BufferAttribute(this.aSize, 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: true, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uH: { value: 800 } }]),
      vertexShader: `#include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 aCol; attribute float aSize; uniform float uH; varying vec4 vC;
        void main(){ vC=aCol; vec4 mvPosition=modelViewMatrix*vec4(position,1.); vC.a*=smoothstep(2.+aSize*.35, 7.+aSize*1.1, -mvPosition.z); gl_Position=projectionMatrix*mvPosition; gl_PointSize=min(900., aSize*uH*projectionMatrix[1][1]/max(.1,-mvPosition.z));
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        varying vec4 vC; void main(){
        #include <logdepthbuf_fragment>
        vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q); float a=vC.a*pow(max(0.,1.-r),1.6); if(a<.004) discard; gl_FragColor=vec4(vC.rgb*(1.08-.25*q.y),a);
        #include <fog_fragment>
        }` });
    this.pts = new THREE.Points(g, m); this.pts.frustumCulled = false; this.pts.renderOrder = 8; scene.add(this.pts, this.flash);
    this.trails = [new Trail(scene), new Trail(scene)];
    // flight-path gates
this.layout();
    const sh = new THREE.Shape(), hole = new THREE.Path(); const rr = (o: THREE.Path, w: number, h: number, r: number) => { o.moveTo(-w + r, -h); o.lineTo(w - r, -h); o.quadraticCurveTo(w, -h, w, -h + r); o.lineTo(w, h - r); o.quadraticCurveTo(w, h, w - r, h); o.lineTo(-w + r, h); o.quadraticCurveTo(-w, h, -w, h - r); o.lineTo(-w, -h + r); o.quadraticCurveTo(-w, -h, -w + r, -h); };
    rr(sh, 1, 0.62, 0.3); rr(hole, 0.965, 0.585, 0.27); sh.holes.push(hole); const gg = new THREE.ShapeGeometry(sh, 10);
    for (let i = 0; i < 7; i++) { const mt = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb52e').multiplyScalar(1.7), transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false }); const q = new THREE.Mesh(gg, mt); q.renderOrder = 7; scene.add(q); this.gates.push(q); this.gateMat.push(mt); }
  }
  /** Space the gates along whichever route is active. */
  layout() { this.gateS = []; if (ROUTE.start !== undefined) { for (let s = 700; s < S_END - 350; s += 700) this.gateS.push(s); return; } const run = ROUTE.gs || ROUTE === ROUTES.glide ? 6500 : 0; for (let s = ROUTE.pts[0].name === 'VABB' ? 4600 : 1100; s < S_END - run - 700; s += 1500) this.gateS.push(s); for (let s = S_END - run; run && s < S_END - 700; s += 1050) this.gateS.push(s); }
  resize(h: number) { (this.pts.material as THREE.ShaderMaterial).uniforms.uH.value = h / 2; }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, c: [number, number, number], a: number, drag = 1, up = 0) { if (this.p.length >= MAX) this.p.shift(); this.p.push({ x, y, z, vx, vy, vz, life, age: 0, s0, s1, r: c[0], g: c[1], b: c[2], a, drag, up }); }
  private r = (k = 1) => (Math.random() * 2 - 1) * k;

  tyre(x: number, y: number, z: number, v: THREE.Vector3, k: number, s = 1) { for (let i = 0; i < 10 * k; i++) this.emit(x + this.r(0.6) * s, y + 0.2 * s, z + this.r(0.6) * s, v.x * 0.28 + this.r(3) * s, (0.6 + Math.random() * 2.2) * s, v.z * 0.28 + this.r(3) * s, 1.6 + Math.random() * 1.6, 0.7 * s, (6 + Math.random() * 5) * s, [0.86, 0.86, 0.9], 0.34, 1.6, 0.4); }
  crash(a: Aircraft, tail: THREE.Object3D[], paint?: string[]) {
    const K = lerp(1, a.p.size, 0.75);
    const p = a.pos.clone(), water = a.crashed === 'water' || isWater(p.x, p.z); p.y = Math.max(p.y, water ? 0 : ground(p.x, p.z)); this.fire = { p, t: 0, water };
    const v = a.vel;
    if (water) for (let i = 0; i < 260; i++) { const an = Math.random() * 6.28, s = Math.random() * 26; this.emit(p.x + this.r(9), 0.5, p.z + this.r(9), Math.cos(an) * s + v.x * 0.35, 12 + Math.random() * 34, Math.sin(an) * s + v.z * 0.35, 2.2 + Math.random() * 1.8, 2 * K, 11 * K, [0.93, 0.98, 1], 0.6, 0.7, -14); }
    for (let i = 0; i < (water ? 60 : 170) * K; i++) { const an = Math.random() * 6.28, s = 6 + Math.random() * 34; this.emit(p.x + this.r(5), p.y + 2, p.z + this.r(5), Math.cos(an) * s + v.x * 0.3, 4 + Math.random() * 26, Math.sin(an) * s + v.z * 0.3, 0.7 + Math.random() * 1.1, 4 * K, 20 * K ** 1.6, [6 * K ** 2, (2.1 + Math.random() * 1.6) * K ** 2.4, 0.35 * K ** 3], 0.75, 2.2, 5); }
    for (let i = 0; i < 90; i++) this.emit(p.x, p.y + 2, p.z, this.r(48) + v.x * 0.4, 10 + Math.random() * 38, this.r(48) + v.z * 0.4, 1.4 + Math.random(), 0.5, 0.2, [9, 5, 1.4], 1, 0.4, -18);
    const cols = paint ? [paint[0], paint[1], '#d5d8da', paint[0], paint[1], '#2a2d33'] : ['#fbfaf6', '#ffab1f', '#e8297f', '#d5d8da', '#ff5a4a', '#2a2d33'];
    for (let i = 0; i < 26; i++) { const big = i < 6; const g = big ? new THREE.CylinderGeometry(1.5, 1.4, 3 + Math.random() * 5, 10, 1, true) : new THREE.BoxGeometry(0.4 + Math.random() * 3.4, 0.15 + Math.random() * 0.5, 0.5 + Math.random() * 3); const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: cols[i % 6], side: THREE.DoubleSide, flatShading: true })); m.scale.setScalar(K); m.castShadow = true; m.position.set(p.x + this.r(5), p.y + 1.5 + Math.random() * 2, p.z + this.r(5)); this.scene.add(m); this.debris.push({ m, v: new THREE.Vector3(v.x * (0.25 + Math.random() * 0.45) + this.r(16), 5 + Math.random() * 20, v.z * (0.25 + Math.random() * 0.45) + this.r(16)), w: new THREE.Vector3(this.r(6), this.r(6), this.r(6)), r: (big ? 1.3 : 0.4) * K }); }
    void tail; this.flash.position.copy(p).y += 12; this.flash.intensity = 60000 * K ** 9; this.big = K;
  }
  clear() { this.fire = null; this.flash.intensity = 0; this.debris.forEach(d => this.scene.remove(d.m)); this.debris = []; this.p = []; this.trails.forEach(t => t.reset()); }

  update(a: Aircraft, dt: number, s: number, cam: THREE.Vector3) {
    // particles
    if (this.fire) { const f = this.fire; f.t += dt; if (!f.water && f.t < 40) for (let i = 0; i < 2; i++) { if (Math.random() < 0.7) this.emit(f.p.x + this.r(7), f.p.y + 1, f.p.z + this.r(7), 2 + this.r(2), 9 + Math.random() * 6, this.r(2), 4.5, 4 * this.big, 26 * this.big, [0.09, 0.085, 0.09], 0.42, 0.3, 1.5); if (Math.random() < 0.6) this.emit(f.p.x + this.r(6), f.p.y + 1, f.p.z + this.r(6), this.r(2), 5 + Math.random() * 6, this.r(2), 0.8, 3.5 * this.big, 1.5 * this.big, [5 * this.big, 1.8 * this.big ** 1.5, 0.3 * this.big ** 2], 0.7, 0.5, 3); } this.flash.intensity = this.big ** 9 * (f.t < 0.6 ? 60000 * (1 - f.t / 0.6) + 4000 : f.water ? 0 : 3000 + Math.random() * 1500); }
    for (let i = this.p.length - 1; i >= 0; i--) { const q = this.p[i]; q.age += dt; if (q.age > q.life) { this.p.splice(i, 1); continue; } const d = Math.exp(-q.drag * dt); q.vx *= d; q.vz *= d; q.vy = q.vy * d + q.up * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; }
    const n = this.p.length; for (let i = 0; i < n; i++) { const q = this.p[i], t = q.age / q.life; this.aPos.set([q.x, q.y, q.z], i * 3); this.aCol.set([q.r, q.g, q.b, q.a * (1 - t) * Math.min(1, q.age * 14)], i * 4); this.aSize[i] = lerp(q.s0, q.s1, Math.sqrt(t)); }
    const g = this.pts.geometry; g.setDrawRange(0, n); for (const k of ['position', 'aCol', 'aSize']) (g.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    for (const d of this.debris) { d.v.y -= 9.8 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt; const gy = (this.fire?.water ? -3 : ground(d.m.position.x, d.m.position.z)) + d.r; if (d.m.position.y < gy) { d.m.position.y = gy; d.v.y = Math.abs(d.v.y) * 0.32; d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.6); } }
    // wingtip vapour when the wing works hard
    const load = a.onGround || a.crashed ? 0 : clamp((a.nz - 1.12) * 2.4, 0, 1) + clamp((a.alpha - 0.09) * 9, 0, 0.5) + (a.flapPos > 2.5 && !a.p.gearFixed ? 0.05 : 0);
    [-1, 1].forEach((k, i) => { const v = new THREE.Vector3(k * a.p.tips[0], a.p.tips[1], a.p.tips[2]).applyQuaternion(a.quat).add(a.pos); this.trails[i].push(v, clamp(load, 0, 0.85), dt, cam); });
    // gates
    let k = 0; const show = this.showGates && !a.crashed && !(a.onGround && a.touchdowns.length);
    if (show) for (const gs of this.gateS) { if (gs < s - 40 || k >= this.gates.length) continue; const j = Math.min(PATH.length - 1, Math.round((gs / S_END) * (PATH.length - 1))); let b = j; while (b > 0 && PATH[b].s > gs) b--; while (b < PATH.length - 1 && PATH[b].s < gs) b++; const p = PATH[b], q = this.gates[k]; const small = a.p.gearFixed, fin = S_END - gs < 12000, w = small ? lerp(24, 60, clamp((S_END - gs) / 4000, 0, 1)) : fin ? lerp(38, 95, clamp((S_END - gs) / 11000, 0, 1)) : 110; q.visible = true; q.position.set(p.x, altAt(gs) * FT + a.p.bias, p.z); q.scale.set(w, w, 1); q.rotation.set(0, Math.atan2(-p.tx, -p.tz), 0); const dist = gs - s; this.gateMat[k].opacity = clamp(1.05 - k * 0.15, 0.12, 1) * clamp(dist / 250, 0, 1); k++; }
    for (; k < this.gates.length; k++) this.gates[k].visible = false;
  }
}

class Trail {
  private N = 70; private pts: { p: THREE.Vector3; a: number }[] = []; private mesh: THREE.Mesh; private pos: Float32Array; private al: Float32Array; private acc = 0;
  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry(); this.pos = new Float32Array(this.N * 6); this.al = new Float32Array(this.N * 2); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('al', new THREE.BufferAttribute(this.al, 1));
    const I: number[] = []; for (let i = 0; i < this.N - 1; i++) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(I);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float al; varying float vA; void main(){ vA=al; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      #include <logdepthbuf_vertex>
      }`, fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying float vA; void main(){
      #include <logdepthbuf_fragment>
      gl_FragColor=vec4(1.,.99,.97,vA); }` })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; scene.add(this.mesh);
  }
  reset() { this.pts = []; }
  private d = new THREE.Vector3(); private s = new THREE.Vector3();
  push(p: THREE.Vector3, a: number, dt: number, cam: THREE.Vector3) {
    this.acc += dt; if (this.acc > 0.03 || !this.pts.length) { this.acc = 0; this.pts.unshift({ p: p.clone(), a }); if (this.pts.length > this.N) this.pts.pop(); } else { this.pts[0].p.copy(p); }
    this.mesh.visible = this.pts.some(q => q.a > 0.02); if (!this.mesh.visible) return;
    for (let i = 0; i < this.N; i++) { const q = this.pts[Math.min(i, this.pts.length - 1)], n = this.pts[Math.min(i + 1, this.pts.length - 1)]; this.d.subVectors(q.p, n.p); this.s.subVectors(cam, q.p).cross(this.d).normalize().multiplyScalar(0.07 + i * 0.012); if (!isFinite(this.s.x)) this.s.set(0, 0.1, 0); this.pos.set([q.p.x + this.s.x, q.p.y + this.s.y, q.p.z + this.s.z, q.p.x - this.s.x, q.p.y - this.s.y, q.p.z - this.s.z], i * 6); const f = i < this.pts.length ? q.a * (1 - i / this.N) * 0.7 : 0; this.al[i * 2] = this.al[i * 2 + 1] = f; }
    this.mesh.geometry.getAttribute('position').needsUpdate = true; this.mesh.geometry.getAttribute('al').needsUpdate = true;
  }
}
export { MUMBAI, GOA };
