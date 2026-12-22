import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/** Final grade: filmic curve, warm highlights / cool shadows, sun flare, vignette. */
const Grade = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector3(0.5, 0.5, 0) }, uSunC: { value: new THREE.Color() }, uAsp: { value: 1.6 }, uDead: { value: 0 }, uT: { value: 0 }, uHit: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec3 uSun,uSunC; uniform float uAsp,uDead,uT,uHit;
    float ring(vec2 p, vec2 c, float r, float w){ float d=length((p-c)*vec2(uAsp,1.)); return smoothstep(r,r-w,d)*(.35+.65*smoothstep(r-w*4.,r,d)); }
    vec3 film(vec3 x){ x*=.92; return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    void main(){
      vec2 uv=vUv; vec2 o=(uv-.5)*(.0007+uHit*.012);
      vec3 c=vec3(texture2D(tDiffuse,uv+o).r, texture2D(tDiffuse,uv).g, texture2D(tDiffuse,uv-o).b);
      if(uSun.z>.001){ vec2 s=uSun.xy, d=(uv-s)*vec2(uAsp,1.); float r=length(d), a=atan(d.y,d.x);
        float rays=pow(abs(sin(a*3.+.5)),40.)*.5+pow(abs(sin(a*7.+1.3)),60.)*.25;
        c+=uSunC*uSun.z*(.20*exp(-r*3.4)+rays*exp(-r*7.)*.55+.10*exp(-abs(d.y)*70.)*exp(-abs(d.x)*2.1));
        vec2 ax=vec2(.5)-s; c+=uSun.z*(vec3(1.,.55,.25)*ring(uv,s+ax*1.35,.045,.012)*.10+vec3(.35,.8,1.)*ring(uv,s+ax*1.7,.10,.02)*.055+vec3(1.,.4,.6)*ring(uv,s+ax*2.25,.17,.02)*.05+vec3(.6,1.,.7)*ring(uv,s+ax*.6,.022,.008)*.09); }
      c=film(c);
      c=pow(c,vec3(1./2.2));
      float l=dot(c,vec3(.3,.59,.11));
      c=mix(vec3(l),c,1.17);
      c+=vec3(.022,.004,-.022)*smoothstep(.45,1.,l)+vec3(-.010,.0,.022)*smoothstep(.45,0.,l);
      c=mix(c,c*c*(3.-2.*c),.22);
      c=mix(c,vec3(l)*vec3(1.05,.93,.90)*.86,uDead);
      vec2 v=uv-.5; c*=1.-dot(v,v)*(.42+uDead*.9);
      c+=(fract(sin(dot(uv+fract(uT),vec2(12.9898,78.233)))*43758.5453)-.5)*.012;
      gl_FragColor=vec4(c,1.);
    }`,
};

export class View {
  renderer: THREE.WebGLRenderer; composer: EffectComposer; bloom: UnrealBloomPass; grade: ShaderPass; ratio = 1;
  constructor(canvas: HTMLCanvasElement, public scene: THREE.Scene, public cam: THREE.PerspectiveCamera, samples: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping; this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples }); this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(scene, cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(16, 16), 0.32, 0.7, 1.05); const hp = (this.bloom as any).materialHighPassFilter as THREE.ShaderMaterial; hp.fragmentShader = hp.fragmentShader.replace('65504.0', '7.0'); hp.needsUpdate = true; /* one mirror-bright pixel must not white out the screen */ this.composer.addPass(this.bloom); this.grade = new ShaderPass(Grade); this.composer.addPass(this.grade);
  }
  resize(ratio = this.ratio) { this.ratio = ratio; const w = innerWidth, h = innerHeight; this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(ratio); this.composer.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.grade.uniforms.uAsp.value = w / h; }
}
