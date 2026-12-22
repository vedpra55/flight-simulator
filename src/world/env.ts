import * as THREE from 'three';
import { landDist, lerp } from '../sim/terrain';

// Sun stays in the west-south-west all afternoon; only its elevation drops during the flight.
export const SUN_AZ = 245 * (Math.PI / 180);
export const sunFlat = new THREE.Vector3(Math.sin(SUN_AZ), 0, -Math.cos(SUN_AZ));
const SF = `vec3(${sunFlat.x.toFixed(4)}, 0.0, ${sunFlat.z.toFixed(4)})`;

// ---- aerial perspective: height-aware haze that glows towards the sun, for every material at once ----
const hazeTint = `
vec3 hazeTint(vec3 base, vec3 dir){
  float s = max(dot(normalize(vec3(dir.x, 0.0001, dir.z)), ${SF}), 0.0);
  return base * mix(vec3(0.98,0.94,1.09), vec3(1.28,1.05,0.80), pow(s, 3.0));
}`;
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
varying vec3 vFogW;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
vFogW = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogW;
${hazeTint}
float hazeAmount(vec3 w){
  float d = length(w), k = 1.0/1900.0, y0 = max(cameraPosition.y,0.0), y1 = max(y0 + w.y, 0.0), dy = y1 - y0;
  float a = abs(dy) < 2.0 ? exp(-k*y0) : (exp(-k*y0) - exp(-k*y1)) / (k*dy);
  return 1.0 - exp(-pow(d * fogDensity * (a*0.82+0.18), 1.25));
}
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeTint(fogColor, vFogW), hazeAmount(vFogW));
#endif`;

const C = (h: string) => new THREE.Color(h);
const DAY = { zenith: C('#0d4bc4'), mid: C('#3f9df0'), hor: C('#bfe2f7'), sun: C('#fff0d6'), skyL: C('#a9d2ff'), gndL: C('#b7a27c'), cloud: C('#ffffff'), shade: C('#8fb0dc'), el: 40, i: 3.5, h: 1.25 };
const GOLD = { zenith: C('#1c4fb8'), mid: C('#7fa3ee'), hor: C('#ffcaa6'), sun: C('#ffc27a'), skyL: C('#a8b8f5'), gndL: C('#c98a63'), cloud: C('#ffe2c0'), shade: C('#b58fc4'), el: 15, i: 3.7, h: 1.15 };

export class Environment {
  sun = new THREE.DirectionalLight(0xffffff, 3);
  hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  sunDir = new THREE.Vector3();
  sky: THREE.Mesh; skyMat: THREE.ShaderMaterial;
  ocean: THREE.Mesh; oceanMat: THREE.ShaderMaterial;
  cloudLit = new THREE.Color(); cloudShade = new THREE.Color();
  tod = -1;
  private pmrem: THREE.PMREMGenerator; private envRT: THREE.WebGLRenderTarget | null = null; private envTod = -1;
  private envScene = new THREE.Scene();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, shadow: number) {
    scene.fog = new THREE.FogExp2(0xffffff, 1 / 30000);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { uZen: { value: C('#fff') }, uMid: { value: C('#fff') }, uHor: { value: C('#fff') }, uSunC: { value: C('#fff') }, uSun: { value: this.sunDir }, uT: { value: 0 }, uDisc: { value: 1 }, uAlt: { value: 0 } },
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }`,
      fragmentShader: `
        varying vec3 vD; uniform vec3 uZen,uMid,uHor,uSunC,uSun; uniform float uT,uDisc,uAlt;
        ${hazeTint}
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fb(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
        void main(){
          vec3 d = normalize(vD); float y = d.y + uAlt;
          vec3 hz = hazeTint(uHor, d);
          vec3 c = mix(hz, uMid, smoothstep(0.0, 0.26, y));
          c = mix(c, uZen, smoothstep(0.12, 0.85, y));
          float s = max(dot(d, uSun), 0.0);
          // high cirrus
          if (d.y > 0.02) {
            vec2 p = d.xz / (d.y + 0.12);
            float ci = fb(vec2(p.x*0.9 + p.y*0.35, p.y*2.6 - p.x*0.8) + uT*0.004);
            ci = smoothstep(0.48, 0.86, ci) * smoothstep(0.03, 0.25, d.y) * 0.62;
            c = mix(c, mix(vec3(1.0), uSunC, 0.45) * (1.0 + 0.7*pow(s, 6.0)), ci);
          }
          c += uSunC * (0.16*pow(s, 5.0) + 0.38*pow(s, 48.0) + 1.1*pow(s, 700.0));
          c += uSunC * uDisc * 34.0 * smoothstep(0.99990, 0.99996, s);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), this.skyMat);
    this.sky.frustumCulled = false; this.sky.renderOrder = -100;
    scene.add(this.sky);
    this.envScene.add(new THREE.Mesh(this.sky.geometry, this.skyMat));
    this.pmrem = new THREE.PMREMGenerator(renderer);

    this.sun.castShadow = shadow > 0;
    this.sun.shadow.mapSize.set(shadow || 512, shadow || 512);
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -110; sc.right = sc.top = 110; sc.near = 10; sc.far = 9000;
    this.sun.shadow.bias = -0.00006; this.sun.shadow.normalBias = 0.06;
    scene.add(this.sun, this.sun.target, this.hemi);

    this.oceanMat = this.makeOcean();
    const g = new THREE.PlaneGeometry(1, 1, 1, 1); g.rotateX(-Math.PI / 2);
    this.ocean = new THREE.Mesh(g, this.oceanMat); this.ocean.scale.setScalar(260000); this.ocean.frustumCulled = false; this.ocean.renderOrder = -10;
    scene.add(this.ocean);
    this.setTime(0);
  }

  private makeOcean() {
    // shoreline distance field, sampled by the water for shallows and surf
    const W = 640, H = 1000, X0 = -30000, Z0 = -26000, SX = 70000, SZ = 112000;
    const data = new Uint16Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) data[j * W + i] = THREE.DataUtils.toHalfFloat(Math.max(-9000, Math.min(500, landDist(X0 + ((i + 0.5) / W) * SX, Z0 + ((j + 0.5) / H) * SZ))));
    const shore = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.HalfFloatType);
    shore.magFilter = shore.minFilter = THREE.LinearFilter; shore.needsUpdate = true;
    // tileable ripple normals
    const N = 256, hgt = new Float32Array(N * N), nd = new Uint8Array(N * N * 4);
    const waves: number[][] = []; let sd = 7; const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 46; k++) { const a = (r() - 0.5) * 2.6 + 0.6, f = 2 + Math.floor(r() ** 1.5 * 22); waves.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), r() * 6.28, 1 / (f + 2)]); }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0; for (const [a, b, p, m] of waves) s += Math.sin(((a * x + b * y) / N) * 6.28318 + p) * m; hgt[y * N + x] = s; }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = hgt[y * N + ((x + 1) % N)] - hgt[y * N + ((x + N - 1) % N)], dy = hgt[((y + 1) % N) * N + x] - hgt[((y + N - 1) % N) * N + x];
      const i = (y * N + x) * 4; nd[i] = 128 + Math.max(-127, Math.min(127, dx * 210)); nd[i + 1] = 128 + Math.max(-127, Math.min(127, dy * 210)); nd[i + 2] = 255; nd[i + 3] = 255;
    }
    const nrm = new THREE.DataTexture(nd, N, N); nrm.wrapS = nrm.wrapT = THREE.RepeatWrapping; nrm.magFilter = THREE.LinearFilter; nrm.minFilter = THREE.LinearMipmapLinearFilter; nrm.generateMipmaps = true; nrm.anisotropy = 8; nrm.needsUpdate = true;
    const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uSun: { value: new THREE.Vector3() }, uSunC: { value: C('#fff') }, uZen: { value: C('#fff') }, uMid: { value: C('#fff') }, uHor: { value: C('#fff') } }]);
    u.uShore = { value: shore }; u.uN = { value: nrm };
    return new THREE.ShaderMaterial({
      uniforms: u, fog: true,
      vertexShader: `#include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vW;
        void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vec4 mvPosition = viewMatrix*w; gl_Position = projectionMatrix*mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        varying vec3 vW; uniform sampler2D uShore,uN; uniform float uT; uniform vec3 uSun,uSunC,uZen,uMid,uHor;
        void main(){
          #include <logdepthbuf_fragment>
          vec3 V = normalize(cameraPosition - vW); float dist = length(cameraPosition - vW);
          vec2 p = vW.xz;
          float sh = texture2D(uShore, (p - vec2(${X0}.,${Z0}.)) / vec2(${SX}.,${SZ}.)).r;
          vec2 n1 = texture2D(uN, mat2(.83,.557,-.557,.83)*p/74.0 + uT*vec2(.017,.011)).xy*2.-1.;
          vec2 n2 = texture2D(uN, mat2(.31,-.95,.95,.31)*p/311.0 - uT*vec2(.005,.008)).xy*2.-1.;
          vec2 n3 = texture2D(uN, p/1730.0 + uT*vec2(.0016,.001)).xy*2.-1.;
          float f1 = exp(-dist/900.), f2 = exp(-dist/7000.);
          vec2 nn = n1*.42*f1 + n2*.42*mix(.35,1.,f2) + n3*.34;
          vec3 N = normalize(vec3(nn.x*.42, 1.0, nn.y*.42));
          float depth = max(-sh, 0.0);
          vec3 col = mix(vec3(.10,.74,.66), vec3(.012,.36,.52), smoothstep(20., 620., depth + n3.x*140.));
          col = mix(col, vec3(.006,.105,.29), smoothstep(450., 4200., depth + n3.y*500.));
          col *= .74 + .42*n2.x*f2 + .22*n3.x;
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 sky = mix(hazeTint(uHor,R), uMid, smoothstep(0.0,.30,R.y)); sky = mix(sky, uZen, smoothstep(.15,.9,R.y));
          float fr = .025 + .80*pow(1.0 - max(dot(N,V),0.0), 5.0);
          col = mix(col, sky, fr);
          float s = max(dot(R, uSun), 0.0);
          col += uSunC * (pow(s, 420.)*7.*(.35+f2) + pow(s, 60.)*.55 + pow(s, 9.)*.05);
          // surf: three sets rolling in
          float wob = n3.x*26. + n2.y*12.;
          float ph = fract((depth + wob)/64. + uT*.055);
          float foam = smoothstep(.80,.98,ph) * smoothstep(190., 25., depth + wob) * (.45+.8*abs(n1.x+n2.y));
          foam += smoothstep(34., 4., depth + wob*.6) * .75;
          foam += smoothstep(.55,.8, n2.x*n1.y*3.2 + n3.x*.5) * f1 * .35;
          col = mix(col, vec3(1.0,.985,.95)*mix(vec3(1.),uSunC,.3), clamp(foam,0.,1.)*.9);
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
  }

  /** 0 = bright afternoon over Mumbai, 1 = golden hour in Goa. */
  setTime(t: number) {
    if (Math.abs(t - this.tod) < 0.002) return;
    this.tod = t;
    const el = lerp(DAY.el, GOLD.el, t) * (Math.PI / 180);
    this.sunDir.copy(sunFlat).multiplyScalar(Math.cos(el)); this.sunDir.y = Math.sin(el);
    const m = (a: THREE.Color, b: THREE.Color, o: THREE.Color) => o.copy(a).lerp(b, t);
    const su = this.skyMat.uniforms, ou = this.oceanMat.uniforms;
    m(DAY.zenith, GOLD.zenith, su.uZen.value); m(DAY.mid, GOLD.mid, su.uMid.value); m(DAY.hor, GOLD.hor, su.uHor.value); m(DAY.sun, GOLD.sun, su.uSunC.value);
    for (const k of ['uZen', 'uMid', 'uHor', 'uSunC']) ou[k].value.copy(su[k].value);
    ou.uSun.value.copy(this.sunDir);
    (this.scene.fog as THREE.FogExp2).color.copy(su.uHor.value);
    this.sun.color.copy(su.uSunC.value); this.sun.intensity = lerp(DAY.i, GOLD.i, t);
    m(DAY.skyL, GOLD.skyL, this.hemi.color); m(DAY.gndL, GOLD.gndL, this.hemi.groundColor); this.hemi.intensity = lerp(DAY.h, GOLD.h, t);
    m(DAY.cloud, GOLD.cloud, this.cloudLit); m(DAY.shade, GOLD.shade, this.cloudShade);
    if (Math.abs(t - this.envTod) > 0.12 || this.envTod < 0) {
      this.envTod = t; su.uDisc.value = 0;
      const rt = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100);
      su.uDisc.value = 1;
      this.scene.environment = rt.texture; this.envRT?.dispose(); this.envRT = rt;
    }
    this.scene.environmentIntensity = 0.75;
  }

  private basis = new THREE.Matrix4(); private inv = new THREE.Matrix4(); private v = new THREE.Vector3();
  update(time: number, cam: THREE.Vector3, focus: THREE.Vector3) {
    this.skyMat.uniforms.uT.value = time; this.oceanMat.uniforms.uT.value = time;
    this.skyMat.uniforms.uAlt.value = 0.012;
    this.ocean.position.set(Math.round(cam.x / 1000) * 1000, 0, Math.round(cam.z / 1000) * 1000);
    // shadow box follows the aircraft, snapped to texels so edges do not crawl
    const texel = 220 / this.sun.shadow.mapSize.x;
    this.basis.lookAt(this.sunDir, this.v.set(0, 0, 0), THREE.Object3D.DEFAULT_UP); this.inv.copy(this.basis).invert();
    const f = this.v.copy(focus).applyMatrix4(this.inv); f.x = Math.round(f.x / texel) * texel; f.y = Math.round(f.y / texel) * texel;
    f.applyMatrix4(this.basis);
    this.sun.target.position.copy(f); this.sun.position.copy(f).addScaledVector(this.sunDir, 600);
    this.sun.target.updateMatrixWorld();
  }
}
