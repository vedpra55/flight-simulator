import * as THREE from 'three';
import { landDist, lerp, smooth } from '../sim/terrain';
import { FT } from '../sim/layout';
import { G, T } from '../assets';
import type { Weather } from '../levels';

// Sun stays in the west-south-west all afternoon; only its elevation drops during the flight.
export const SUN_AZ = 245 * (Math.PI / 180);
export const sunFlat = new THREE.Vector3(Math.sin(SUN_AZ), 0, -Math.cos(SUN_AZ));
const SF = `vec3(${sunFlat.x.toFixed(4)}, 0.0, ${sunFlat.z.toFixed(4)})`;

// ---- aerial perspective: height-aware haze that glows towards the sun, for every material at once ----
const hazeTint = `
vec3 hazeTint(vec3 base, vec3 dir, float plain){
  float s = max(dot(normalize(vec3(dir.x, 0.0001, dir.z)), ${SF}), 0.0);
  return base * mix(mix(vec3(0.97,0.97,1.04), vec3(1.22,1.04,0.84), pow(s, 3.0)), vec3(1.0), plain);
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
// in rain and cloud the murk is even; on a clear day it thins with height
float thick(){ return smoothstep(1.0/20000.0, 1.0/9000.0, fogDensity); }
float hazeAmount(vec3 w){
  float d = length(w), k = 1.0/1900.0, y0 = max(cameraPosition.y,0.0), y1 = max(y0 + w.y, 0.0), dy = y1 - y0;
  float a = abs(dy) < 2.0 ? exp(-k*y0) : (exp(-k*y0) - exp(-k*y1)) / (k*dy);
  return 1.0 - exp(-pow(d * fogDensity * mix(a*0.82+0.18, 1.0, thick()), 1.25));
}
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeTint(fogColor, vFogW, thick()), hazeAmount(vFogW));
#endif`;

const C = (h: string) => new THREE.Color(h);
const DAY = { zenith: C('#2f5fa6'), mid: C('#6d9ccf'), hor: C('#c9d9e4'), sun: C('#fff1dd'), skyL: C('#b9cfe8'), gndL: C('#8d8670'), cloud: C('#ffffff'), shade: C('#93a5bd'), el: 42, i: 4.0, h: 1.25 };
const GOLD = { zenith: C('#34558f'), mid: C('#8fa6c6'), hor: C('#f0cfa9'), sun: C('#ffc88c'), skyL: C('#aeb9d6'), gndL: C('#957a60'), cloud: C('#ffe6c9'), shade: C('#8f8fa8'), el: 13, i: 3.8, h: 1.1 };
const GREY = { zenith: C('#7e868d'), mid: C('#8d959b'), hor: C('#a3abb0'), sun: C('#eef0f2'), skyL: C('#c3cbd1'), gndL: C('#7f8078'), cloud: C('#b3babf'), shade: C('#767e85'), i: 0.45, h: 2.1 };
const DARK = { zenith: C('#05080f'), mid: C('#090d17'), hor: C('#121724'), sun: C('#9db4e0'), skyL: C('#5a6a8c'), gndL: C('#2a2723'), cloud: C('#171c28'), shade: C('#080a10'), i: 0.10, h: 0.20 };

export class Environment {
  sun = new THREE.DirectionalLight(0xffffff, 3);
  hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  sunDir = new THREE.Vector3();
  sky: THREE.Mesh; skyMat: THREE.ShaderMaterial;
  ocean: THREE.Mesh; oceanMat: THREE.ShaderMaterial;
  cloudLit = new THREE.Color(); cloudShade = new THREE.Color();
  /** Set to a loudness when a thunderclap is due. */ thunder = 0;
  /** 0 to 1: how much of the sky the fog hides */ bank = 0;
  /** 1 is the weather as set; higher closes fog in around you */ haze = 1;
  private wx: Weather | null = null; private dens = 1 / 30000; private clear = 1 / 30000; private boltT = 4; private clap: { t: number; k: number }[] = []; private bolt: THREE.Mesh; private base = { hemi: 1, sun: 1 }; private white = 0;
  private pmrem: THREE.PMREMGenerator; private envRT: THREE.WebGLRenderTarget | null = null; 
  private envScene = new THREE.Scene();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, shadow: number) {
    scene.fog = new THREE.FogExp2(0xffffff, 1 / 30000);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { uZen: { value: C('#fff') }, uMid: { value: C('#fff') }, uHor: { value: C('#fff') }, uSunC: { value: C('#fff') }, uSun: { value: this.sunDir }, uT: { value: 0 }, uDisc: { value: 1 }, uAlt: { value: 0 }, uOv: G.uOv, uNight: G.uNight, uFlash: G.uFlash, uFogC: { value: C('#fff') }, uWhite: { value: 0 } },
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); }`,
      fragmentShader: `
        varying vec3 vD; uniform vec3 uZen,uMid,uHor,uSunC,uSun; uniform float uT,uDisc,uAlt,uOv,uNight,uFlash,uWhite; uniform vec3 uFogC;
        ${hazeTint}
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fb(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
        void main(){
          vec3 d = normalize(vD); float y = d.y + uAlt;
          vec3 hz = hazeTint(uHor, d, max(uOv,uNight));
          vec3 c = mix(hz, uMid, smoothstep(0.0, 0.26, y));
          c = mix(c, uZen, smoothstep(0.12, 0.85, y));
          float s = max(dot(d, uSun), 0.0);
          // high cirrus
          if (d.y > 0.02) {
            vec2 p = d.xz / (d.y + 0.12);
            float ci = fb(vec2(p.x*0.9 + p.y*0.35, p.y*2.6 - p.x*0.8) + uT*0.004);
            ci = smoothstep(0.50, 0.95, ci) * smoothstep(0.03, 0.25, d.y) * 0.42 * (1.-uNight);
            c = mix(c, mix(vec3(1.0), uSunC, 0.45) * (1.0 + 0.7*pow(s, 6.0)), ci);
          }
          c += uSunC * (1.-uOv) * mix(1., .04, uNight) * (0.13*pow(s, 5.0) + 0.38*pow(s, 48.0) + 1.1*pow(s, 700.0));
          c += uSunC * uDisc * (1.-uOv) * mix(34.0, 2.0, uNight) * smoothstep(0.99990, 0.99996, s);
          if (uNight > .01) { vec2 g = vec2(atan(d.z,d.x)*160., d.y*220.); float st = step(.9965, h(floor(g))) * smoothstep(.5,.0,length(fract(g)-.5)); c += st*uNight*(1.-uOv)*.6*smoothstep(.02,.3,d.y); }
          if (uOv > .001) { // the underside of a solid cloud deck
            vec2 p = d.xz/(max(d.y,0.)+.10); float n1 = fb(p*.55+uT*.012), n2 = fb(p*1.7-uT*.02+n1*2.); float k = .55+.62*n1+.34*(n2-.5);
            vec3 o = mix(uHor, mix(uZen,uMid,n2)*k*1.12, smoothstep(.0,.16,d.y)); c = mix(c, o, uOv); }
          c += uFlash*vec3(.62,.70,.95)*(.35+.65*fb(d.xz*3.+uT))*smoothstep(-.1,.4,d.y);
          c = mix(c, uFogC + uFlash*vec3(.4,.45,.6), uWhite);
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
    // one jagged lightning bolt, moved and re-rolled for every strike
    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 10, 14), side: THREE.DoubleSide, fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); this.bolt.frustumCulled = false; this.bolt.visible = false; scene.add(this.bolt);
  }
  private strike(cam: THREE.Vector3) {
    const az = Math.random() * 6.283, d = 2600 + Math.random() * 6500, near = 1 - (d - 2600) / 6500, top = Math.max(500, (this.wx?.base ?? 1500) * FT + 60), P: number[] = []; const X = Math.cos(az) * d, Z = Math.sin(az) * d, sx = -Math.sin(az), sz = Math.cos(az);
    const limb = (x: number, y: number, w: number, n: number, lean: number) => { for (let i = 0; i < n && y > 0; i++) { const nx = x + (Math.random() - 0.5) * 62 + lean, ny = y - 18 - Math.random() * 34, w2 = w * 0.965; P.push(x - w, y, 0, x + w, y, 0, nx + w2, ny, 0, x - w, y, 0, nx + w2, ny, 0, nx - w2, ny, 0); if (w > 1.6 && Math.random() < 0.2) limb(nx, ny, w * 0.42, 5 + Math.random() * 9, (Math.random() - 0.5) * 46); x = nx; y = ny; w = w2; } };
    limb(0, top, 2.6 + d / 3400, 60, 0); for (let i = 0; i < P.length; i += 3) { const u = P[i]; P[i] = X + sx * u; P[i + 2] = Z + sz * u; }
    this.bolt.geometry.dispose(); this.bolt.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); this.bolt.position.set(cam.x, 0, cam.z); this.flashT = 0; this.flashK = 0.45 + near * 0.9; this.clap.push({ t: 0.35 + d / 2400, k: 0.35 + near * 0.65 });
  }
  private flashT = 9; private flashK = 0;

  private makeOcean() {
    // shoreline distance field, sampled by the water for shallows and surf
    const W = 640, H = 1000, X0 = -30000, Z0 = -26000, SX = 70000, SZ = 112000;
    const data = new Uint16Array(W * H);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) data[j * W + i] = THREE.DataUtils.toHalfFloat(Math.max(-9000, Math.min(500, landDist(X0 + ((i + 0.5) / W) * SX, Z0 + ((j + 0.5) / H) * SZ))));
    const shore = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.HalfFloatType);
    shore.magFilter = shore.minFilter = THREE.LinearFilter; shore.needsUpdate = true;
    const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uSun: { value: new THREE.Vector3() }, uSunC: { value: C('#fff') }, uZen: { value: C('#fff') }, uMid: { value: C('#fff') }, uHor: { value: C('#fff') } }]);
    u.uShore = { value: shore }; u.uN = { value: T.waterN }; u.uOv = G.uOv; u.uNight = G.uNight; u.uFlash = G.uFlash; u.uWind = { value: 0.2 };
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
        varying vec3 vW; uniform sampler2D uShore,uN; uniform float uT,uOv,uNight,uFlash,uWind; uniform vec3 uSun,uSunC,uZen,uMid,uHor;
        void main(){
          #include <logdepthbuf_fragment>
          vec3 V = normalize(cameraPosition - vW); float dist = length(cameraPosition - vW);
          vec2 p = vW.xz;
          float sh = texture2D(uShore, (p - vec2(${X0}.,${Z0}.)) / vec2(${SX}.,${SZ}.)).r;
          vec2 n0 = texture2D(uN, mat2(.96,.28,-.28,.96)*p/21.0 + uT*vec2(.05,.032)).xy*2.-1.;
          vec2 n1 = texture2D(uN, mat2(.83,.557,-.557,.83)*p/83.0 + uT*vec2(.021,.013)).xy*2.-1.;
          vec2 n2 = texture2D(uN, mat2(.31,-.95,.95,.31)*p/367.0 - uT*vec2(.006,.009)).xy*2.-1.;
          vec2 n3 = texture2D(uN, p/2130.0 + uT*vec2(.0016,.001)).xy*2.-1.;
          float f0 = exp(-dist/260.), f1 = exp(-dist/1100.), f2 = exp(-dist/8000.);
          vec2 nn = n0*.55*f0 + n1*.8*f1 + n2*.6*mix(.3,1.,f2) + n3*.35;
          vec3 N = normalize(vec3(nn.x, 1.0/(.20+.42*uWind), nn.y));
          float depth = max(-sh, 0.0);
          vec3 lite = mix(uMid, uHor, .5)*.62 + uSunC*.55*max(uSun.y,0.)*(1.-uOv)*(1.-uNight);
          vec3 col = mix(vec3(.215,.330,.270), vec3(.050,.165,.180), smoothstep(0., 420., depth + n3.x*160.));
          col = mix(col, vec3(.010,.048,.080), smoothstep(300., 3600., depth + n3.y*700.)) * lite;
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          float plain = max(uOv,uNight);
          vec3 sky = mix(hazeTint(uHor,R,plain), uMid, smoothstep(0.0,.30,R.y)); sky = mix(sky, uZen, smoothstep(.15,.9,R.y));
          float fr = .02 + .72*pow(1.0 - max(dot(N,V),0.0), 5.0);
          col = mix(col, sky*(.9+.25*n2.x), fr);
          float s = max(dot(R, uSun), 0.0), day = (1.-uOv)*mix(1.,.05,uNight);
          col += uSunC * day * (pow(s, 380.)*5.*(.35+f2) + pow(s, 70.)*.42 + pow(s, 10.)*.035);
          col += uFlash*.22*vec3(.6,.7,1.)*fr;
          // surf: three sets rolling in
          float wob = n3.x*26. + n2.y*12.;
          float ph = fract((depth + wob)/64. + uT*.055);
          float foam = smoothstep(.80,.98,ph) * smoothstep(170., 25., depth + wob) * (.45+.8*abs(n1.x+n2.y));
          foam += smoothstep(34., 4., depth + wob*.6) * .75;
          foam += smoothstep(.62-.45*uWind,.95-.35*uWind, n1.x*n2.y*2.6 + n0.x*.45*f0 + n3.x*.4) * (f1*.8+f2*.2) * (.25+uWind);
          col = mix(col, (uHor*.55 + uSunC*.55*(1.-uOv)*(1.-uNight)) * (.8+.3*n0.y), clamp(foam,0.,1.)*.82);
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
  }

  /** One call sets sky, sun, haze, sea and every shader's lighting. */
  setWeather(w: Weather) {
    this.wx = w; const t = w.time, ov = smooth(0.72, 1, w.cover), n = w.night; const el = lerp(DAY.el, GOLD.el, t) * (Math.PI / 180); this.sunDir.copy(sunFlat).multiplyScalar(Math.cos(el)); this.sunDir.y = Math.sin(el); if (n) this.sunDir.set(0.35, 0.8, 0.45).normalize();
    const col = (k: 'zenith' | 'mid' | 'hor' | 'sun' | 'skyL' | 'gndL' | 'cloud' | 'shade', o: THREE.Color) => o.copy(DAY[k]).lerp(GOLD[k], t).lerp(GREY[k], ov).lerp(DARK[k], n), num = (k: 'i' | 'h') => lerp(lerp(lerp(DAY[k], GOLD[k], t), GREY[k], ov), DARK[k], n);
    const su = this.skyMat.uniforms, ou = this.oceanMat.uniforms; col('zenith', su.uZen.value); col('mid', su.uMid.value); col('hor', su.uHor.value); col('sun', su.uSunC.value); for (const k of ['uZen', 'uMid', 'uHor', 'uSunC']) ou[k].value.copy(su[k].value); ou.uSun.value.copy(this.sunDir); ou.uWind.value = Math.min(1, 0.12 + w.kt / 34);
    G.uOv.value = ov; G.uNight.value = n; G.uWet.value = w.wet; G.uFlash.value = 0; su.uWhite.value = 0;
    this.sun.color.copy(su.uSunC.value); this.base.sun = this.sun.intensity = num('i'); col('skyL', this.hemi.color); col('gndL', this.hemi.groundColor); this.base.hemi = this.hemi.intensity = num('h');
    G.uSunDir.value.copy(this.sunDir); G.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity / Math.PI); G.uAmb.value.copy(this.hemi.color).multiplyScalar(this.hemi.intensity / Math.PI); G.uAmbG.value.copy(this.hemi.groundColor).multiplyScalar(this.hemi.intensity / Math.PI); G.uSkyH.value.copy(su.uHor.value); G.uSkyZ.value.copy(su.uMid.value);
    this.fog.color.copy(su.uHor.value); su.uFogC.value.copy(su.uHor.value); this.haze = 1; this.bank = 0; this.clear = this.dens = w.vis > 15000 ? 1 / (30000 * Math.sqrt(w.vis / 38000)) : 1.9 / w.vis; this.fog.density = this.dens; col('cloud', this.cloudLit); col('shade', this.cloudShade);
    su.uDisc.value = 0; const rt = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 100); su.uDisc.value = 1; this.scene.environment = rt.texture; this.envRT?.dispose(); this.envRT = rt; this.scene.environmentIntensity = 0.85; this.boltT = 3; this.clap = []; this.thunder = 0; this.flashT = 9; this.bolt.visible = false;
  }
  /** How much haze it takes to see only `m` metres. */
  need(m: number) { return 1.9 / m / this.clear; }
  private get fog() { return this.scene.fog as THREE.FogExp2; }
  private last = 0;

  private basis = new THREE.Matrix4(); private inv = new THREE.Matrix4(); private v = new THREE.Vector3();
  update(time: number, cam: THREE.Vector3, focus: THREE.Vector3, inside = false) {
    this.dens = this.clear * this.haze; const dt = Math.min(0.1, Math.max(0, time - this.last)); this.last = time; G.uT.value = time; this.skyMat.uniforms.uT.value = time; this.oceanMat.uniforms.uT.value = time; this.skyMat.uniforms.uAlt.value = 0.012; void inside;
    this.ocean.position.set(Math.round(cam.x / 1000) * 1000, 0, Math.round(cam.z / 1000) * 1000);
    const w = this.wx; if (w) {
      // climbing into a solid deck wraps the aircraft in cloud, thicker and thinner as it goes by
      const b = w.base * FT, cloud = w.cover > 0.9 ? smooth(b - 90, b + 35, cam.y) : 0, gap = 0.5 + 0.5 * Math.sin(time * 0.33 + Math.sin(time * 0.13) * 3); this.white += (cloud - this.white) * Math.min(1, dt * 2.5 + (dt ? 0 : 1)); this.fog.density = lerp(this.dens, 1 / lerp(130, 420, gap), this.white); this.skyMat.uniforms.uWhite.value = Math.max(this.white * lerp(1, 0.86, gap), this.bank);
      if (w.storm && dt) { this.boltT -= dt; if (this.boltT < 0) { this.boltT = 4 + Math.random() * 8; this.strike(cam); } }
      this.flashT += dt; const f = this.flashT < 0.09 ? 1 : this.flashT < 0.15 ? 0.15 : this.flashT < 0.24 ? 0.8 : this.flashT < 0.6 ? 0.45 * (1 - (this.flashT - 0.24) / 0.36) : 0; G.uFlash.value = f * this.flashK; this.bolt.visible = f > 0.1 && this.white < 0.6;
      this.hemi.intensity = this.base.hemi + G.uFlash.value * 1.5; G.uAmb.value.copy(this.hemi.color).multiplyScalar(this.hemi.intensity / Math.PI); for (const c of this.clap) { c.t -= dt; if (c.t <= 0) { this.thunder = c.k; } } if (this.clap.length) this.clap = this.clap.filter(c => c.t > 0);
    }
    // shadow box follows the aircraft, snapped to texels so edges do not crawl
    const texel = 220 / this.sun.shadow.mapSize.x;
    this.basis.lookAt(this.sunDir, this.v.set(0, 0, 0), THREE.Object3D.DEFAULT_UP); this.inv.copy(this.basis).invert();
    const f = this.v.copy(focus).applyMatrix4(this.inv); f.x = Math.round(f.x / texel) * texel; f.y = Math.round(f.y / texel) * texel;
    f.applyMatrix4(this.basis);
    this.sun.target.position.copy(f); this.sun.position.copy(f).addScaledVector(this.sunDir, 600);
    this.sun.target.updateMatrixWorld();
  }
}
