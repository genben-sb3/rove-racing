// Runs in the browser page opened by make-trees.mjs: grows the trees and draws their far-away pictures.
import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';

const KINDS = {
  oak: { preset: 'Oak Medium', height: 11, leaf: 'oak', bark: 'oak', set: (o) => { o.branch.levels = 2; o.branch.children = { 0: 9, 1: 5, 2: 0 }; o.branch.sections = { 0: 6, 1: 4, 2: 2, 3: 1 }; o.branch.segments = { 0: 7, 1: 4, 2: 3, 3: 3 }; o.branch.start[1] = 0.35; o.leaves.count = 9; o.leaves.size = 6.2; o.leaves.start = 0; } },
  ash: { preset: 'Ash Medium', height: 13, leaf: 'ash', bark: 'oak', set: (o) => { o.branch.levels = 2; o.branch.children = { 0: 10, 1: 5, 2: 0 }; o.branch.sections = { 0: 6, 1: 4, 2: 2, 3: 1 }; o.branch.segments = { 0: 7, 1: 4, 2: 3, 3: 3 }; o.leaves.count = 9; o.leaves.size = 6; o.leaves.start = 0; } },
  pine: { preset: 'Pine Medium', height: 15, leaf: 'pine', bark: 'pine', set: (o) => { o.branch.children = { 0: 62, 1: 0, 2: 0 }; o.branch.sections = { 0: 7, 1: 3, 2: 1, 3: 1 }; o.branch.segments = { 0: 7, 1: 3, 2: 3, 3: 3 }; o.branch.start[1] = 0.12; o.leaves.count = 8; o.leaves.size = 4.6; o.leaves.start = 0.02; } },
  bush: { preset: 'Bush 1', height: 2.2, leaf: 'ash', bark: 'oak', set: (o) => { o.branch.sections = { 0: 2, 1: 2, 2: 2, 3: 1 }; o.branch.segments = { 0: 3, 1: 3, 2: 3, 3: 3 }; o.branch.levels = Math.min(2, o.branch.levels); o.leaves.count = 4; o.leaves.size = 5; } },
};

const webp = (c, q) => c.toDataURL('image/webp', q);
function shrink(img, w, h, q) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h); return webp(c, q); }
/** Transparent pixels take the colour of their neighbours, so small far-away leaves get no dark fringe. */
function bleed(c) {
  const x = c.getContext('2d'), w = c.width, h = c.height, d = x.getImageData(0, 0, w, h);
  let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] > 200) { r += d.data[i]; g += d.data[i + 1]; b += d.data[i + 2]; n++; }
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 100) { d.data[i] = r / n; d.data[i + 1] = g / n; d.data[i + 2] = b / n; if (d.data[i + 3] < 3) d.data[i + 3] = 3; }
  x.putImageData(d, 0, 0); return c;
}

window.make = async () => {
  const out = {}; const R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  await new Promise((r) => setTimeout(r, 1500));   // the library decodes its textures in the background
  for (const [name, k] of Object.entries(KINDS)) {
    const t = new Tree(); t.loadPreset(k.preset); k.set(t.options); t.generate();
    await new Promise((r) => setTimeout(r, 400));
    const box = new THREE.Box3().setFromObject(t), s = k.height / box.max.y;
    const grab = (m, crown) => {
      const g = m.geometry, p = Float32Array.from(g.attributes.position.array, (v) => v * s), n = Float32Array.from(g.attributes.normal.array);
      // leaves are lit like the crown they belong to, not like single flat cards
      if (crown) for (let i = 0; i < p.length; i += 3) { const v = new THREE.Vector3(p[i], (p[i + 1] - k.height * 0.5) * 0.9 + k.height * 0.12, p[i + 2]).normalize(); n[i] = v.x; n[i + 1] = v.y; n[i + 2] = v.z; }
      return { p: [...p], n: [...n], uv: [...g.attributes.uv.array], i: [...g.index.array] };
    };
    const leaf = t.leavesMesh.material.map.image, bark = t.branchesMesh.material.map.image;
    const c = document.createElement('canvas'); c.width = c.height = 512; c.getContext('2d').drawImage(leaf, 0, 0, 512, 512);
    // far-away picture: the tree from the side
    const W = Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z) * s, w = 256, h = Math.round((w * k.height) / (2 * W));
    const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight('#ffffff', '#6d7a55', 2.6)); const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(1, 2, 1.2); scene.add(sun);
    const mk = (d, map, o) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(d.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2)); g.setIndex(d.i); const tx = map.clone(); tx.needsUpdate = true; return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tx, roughness: 1, side: THREE.DoubleSide, ...o })); };
    const L = grab(t.leavesMesh, true), B = grab(t.branchesMesh, false);
    scene.add(mk(L, t.leavesMesh.material.map, { alphaTest: 0.4 }), mk(B, t.branchesMesh.material.map, {}));
    const cam = new THREE.OrthographicCamera(-W, W, k.height, 0, 0.1, 100); cam.position.set(0, 0, 50);
    R.setSize(w * 2, h * 2, false); R.outputColorSpace = THREE.SRGBColorSpace; R.render(scene, cam);
    const f = document.createElement('canvas'); f.width = w; f.height = h; f.getContext('2d').drawImage(R.domElement, 0, 0, w, h);
    out[name] = { height: k.height, half: W, leaves: L, wood: B, leafName: k.leaf, barkName: k.bark, leafImg: webp(bleed(c), 0.85), barkImg: shrink(bark, 256, 512, 0.75), far: webp(bleed(f), 0.88), tris: [L.i.length / 3, B.i.length / 3] };
  }
  return out;
};
window.ready = true;
