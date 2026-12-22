import * as THREE from 'three';
import ground from './assets/ground.webp'; import facades from './assets/facades.webp'; import glass from './assets/glass.webp'; import roofs from './assets/roofs.webp'; import asphalt from './assets/asphalt.webp'; import asphaltN from './assets/asphalt_n.webp';
import waterN from './assets/water_n.webp'; import cloth from './assets/cloth.webp'; import leatherN from './assets/leather_n.webp'; import trees from './assets/trees.webp'; import people from './assets/people.json'; import peopleBin from './assets/people.bin?inline';
import p0 from './assets/person0.webp'; import p1 from './assets/person1.webp'; import p2 from './assets/person2.webp'; import p3 from './assets/person3.webp'; import p4 from './assets/person4.webp'; import p5 from './assets/person5.webp'; import p6 from './assets/person6.webp'; import p7 from './assets/person7.webp';

/** Lighting state shared by every hand-written shader. One object, so changing the weather changes the whole world. */
export const G = {
  uT: { value: 0 }, uNight: { value: 0 }, uWet: { value: 0 }, uOv: { value: 0 }, uFlash: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uAmbG: { value: new THREE.Color() }, uSkyH: { value: new THREE.Color() }, uSkyZ: { value: new THREE.Color() },
};
export const T = {} as { ground: THREE.DataArrayTexture; facades: THREE.DataArrayTexture; roofs: THREE.DataArrayTexture; asphalt: THREE.Texture; asphaltImg: HTMLImageElement; asphaltN: THREE.Texture; waterN: THREE.Texture; fabric: THREE.Texture; leather: THREE.Texture; carpet: THREE.Texture; leatherN: THREE.Texture; trees: THREE.Texture; people: { geo: THREE.BufferGeometry; map: THREE.Texture }[] };

const img = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('image')); i.src = u; });
const read = (i: HTMLImageElement) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
function layers(i: HTMLImageElement, aniso: number, srgb: boolean, mask?: HTMLImageElement) {
  const d = new Uint8Array(read(i).buffer), n = i.width; if (mask) { const m = read(mask); for (let k = 0; k < d.length; k += 4) d[k + 3] = m[k]; }
  const t = new THREE.DataArrayTexture(d, n, n, i.height / n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
function tex(i: HTMLImageElement | HTMLCanvasElement, aniso: number, srgb = true) { const t = new THREE.Texture(i); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }
const slice = (i: HTMLImageElement, k: number) => { const c = document.createElement('canvas'); c.width = c.height = i.width; c.getContext('2d')!.drawImage(i, 0, -k * i.width); return c; };

export async function loadAssets(aniso: number) {
  const a8 = Math.min(aniso, 8), [gr, fa, gl, ro, as, an, wn, cl, ln, tr, ...pp] = await Promise.all([ground, facades, glass, roofs, asphalt, asphaltN, waterN, cloth, leatherN, trees, p0, p1, p2, p3, p4, p5, p6, p7].map(img));
  T.ground = layers(gr, a8, false); T.facades = layers(fa, a8, true, gl); T.roofs = layers(ro, 4, true); T.asphalt = tex(as, aniso, false); T.asphaltImg = as; T.asphaltN = tex(an, a8, false); T.waterN = tex(wn, a8, false);
  T.fabric = tex(slice(cl, 0), a8, false); T.leather = tex(slice(cl, 1), a8, false); T.carpet = tex(slice(cl, 2), a8, false); T.leatherN = tex(ln, a8, false); T.trees = tex(tr, 4); T.trees.wrapS = T.trees.wrapT = THREE.ClampToEdgeWrapping;
  // seated people: quantised meshes, unpacked once
  const s = atob(peopleBin.slice(peopleBin.indexOf(',') + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); let o = 0; const pad = (x: number) => (x + 3) & ~3;
  T.people = people.map((j, k) => {
    const q = new Uint16Array(b.buffer, o, j.n * 3); o += pad(j.n * 6); const u = new Uint16Array(b.buffer, o, j.n * 2); o += pad(j.n * 4); const I = new Uint16Array(b.buffer, o, j.i); o += pad(j.i * 2);
    const p = new Float32Array(j.n * 3); for (let i = 0; i < p.length; i++) p[i] = j.lo[i % 3] + (q[i] / 65535) * (j.hi[i % 3] - j.lo[i % 3]); for (let i = 0; i < p.length; i += 3) { p[i] = -p[i]; p[i + 2] = -p[i + 2]; } // face -z, the way we fly
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(u, 2, true)); geo.setIndex(new THREE.BufferAttribute(I, 1)); geo.computeVertexNormals();
    const map = tex(pp[k], a8); map.flipY = false; return { geo, map };
  });
}
