import * as THREE from 'three';
import { G } from '../assets';

/** Falling rain: streaks that wrap around the camera and lean with our own speed. */
export class Rain {
  private m: THREE.LineSegments; private u = { uFall: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uK: { value: 0 }, uC: G.uSkyH, uFlash: G.uFlash, uNear: { value: 3 } }; private fall = new THREE.Vector3();
  constructor(scene: THREE.Scene, n = 5200) {
    const p = new Float32Array(n * 6), e = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const a = [Math.random(), Math.random(), Math.random()]; p.set([...a, ...a], i * 6); e[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.u, vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float e; uniform vec3 uFall, uVel; uniform float uK, uNear; varying float vA;
      void main(){ vec3 B = vec3(56.,34.,56.); vec3 p = mod(position*B + uFall - cameraPosition, B) - B*.5; vec3 s = uVel*.016; float L = length(s); s *= min(1., 2.6/max(L,.001)); p += s*e; float d = length(p); vA = smoothstep(uNear, uNear+3., d)*(1.-smoothstep(17.,27.,d))*uK*(1.-.75*e);
        gl_Position = projectionMatrix*vec4((viewMatrix*vec4(p,0.)).xyz, 1.);
      #include <logdepthbuf_vertex>
      }`, fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uC; uniform float uFlash; varying float vA; void main(){
      #include <logdepthbuf_fragment>
      if (vA < .01) discard; gl_FragColor = vec4(uC*1.25 + .05 + uFlash*.6, vA*.42); }` });
    this.m = new THREE.LineSegments(g, mat); this.m.frustumCulled = false; this.m.renderOrder = 9; this.m.visible = false; scene.add(this.m);
  }
  update(k: number, dt: number, vel: THREE.Vector3, wind: THREE.Vector3, near: number) {
    this.m.visible = k > 0; if (!k) return; this.u.uK.value = Math.min(1, k); this.u.uNear.value = near; this.fall.set(wind.x, -10, wind.z); this.u.uFall.value.addScaledVector(this.fall, dt); this.u.uVel.value.copy(vel).sub(this.fall); }
}
