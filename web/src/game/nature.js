// Trees, bushes, grass and rocks around the circuit. Trees near the camera are real 3D models (trunk, branches,
// leaf sprays; models/trees.glb), the ones further away are pictures of the same trees, so a forest stays cheap.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import treesUrl from './models/trees.glb?url';
import { mulberry32 } from './util.js';

const wind = { value: 0 };
/** Leaves and grass sway: more towards the top, every plant with its own beat. */
function sway(mat, amount, height) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float beat = uWind + instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.21;
      #else
        float beat = uWind;
      #endif
      float up = clamp(position.y / ${height.toFixed(1)}, 0.0, 1.2);
      transformed.x += (sin(beat * 1.3) + 0.4 * sin(beat * 3.1 + position.z * 2.0)) * up * up * ${amount.toFixed(3)};
      transformed.z += cos(beat * 1.1 + position.x) * up * up * ${(amount * 0.6).toFixed(3)};`);
  };
  mat.customProgramCacheKey = () => `rove-sway-${amount}-${height}`;
  return mat;
}
/** Both sides of a leaf are lit alike (three.js would turn the normal round and leave half the crown black), and light shines through. */
function leafy(mat, glow = 0.16) {
  const before = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh, r) => {
    before.call(mat, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(2)};`);
  };
  mat.customProgramCacheKey = () => `${key}-leafy-${glow}`;
  return mat;
}

let kinds = null, loading = null;
function loadTrees() {
  if (!loading) {
    loading = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(treesUrl).then((g) => {
      const out = {};
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        const [kind, part] = o.name.split('_'), geo = new THREE.BufferGeometry();
        for (const n of ['position', 'normal', 'uv']) {   // plain floats: the file's quantised numbers need its node transform
          const a = o.geometry.getAttribute(n), arr = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
          geo.setAttribute(n, new THREE.BufferAttribute(arr, a.itemSize));
        }
        geo.setIndex(Array.from(o.geometry.index.array));
        geo.applyMatrix4(o.matrixWorld);
        geo.computeBoundingBox();
        (out[kind] = out[kind] || {})[part] = { geo, map: o.material.map };
      });
      kinds = out;
    });
  }
  return loading;
}

const lookUp = (g) => {   // light a flat card like the round crown it stands for
  const n = g.attributes.normal, p = g.attributes.position; g.computeBoundingBox();
  const h = g.boundingBox.max.y, v = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) { v.set(p.getX(i), Math.max(0.2, p.getY(i) / h) * h * 0.5, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return g;
};
/** The picture of a tree on two crossed cards. */
function farGeometry(card) {
  const b = card.boundingBox, w = b.max.x - b.min.x, h = b.max.y;
  const planes = [0, 1].map((k) => { const g = new THREE.PlaneGeometry(w, h); g.translate(0, h / 2, 0); g.rotateY((k * Math.PI) / 2); return g; });
  const uv = card.attributes.uv, p = card.attributes.position;   // the card's own top / bottom in texture space
  let top = 0, low = 0; for (let i = 0; i < p.count; i++) if (p.getY(i) > h / 2) top = uv.getY(i); else low = uv.getY(i);
  const g = mergeGeometries(planes);
  for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setY(i, g.attributes.uv.getY(i) > 0.5 ? top : low);
  return lookUp(g);
}

/** A palm: bent trunk with rings, and arching fronds cut from a painted leaf. */
function palmParts() {
  const trunk = new THREE.CylinderGeometry(0.16, 0.3, 8, 8, 10);
  const bend = (y) => 0.9 * (y / 8) * (y / 8);
  { const p = trunk.attributes.position; trunk.translate(0, 4, 0); for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.12 * (Math.round((y / 8) * 10) % 2); p.setXYZ(i, p.getX(i) * k + bend(y), y, p.getZ(i) * k); } trunk.computeVertexNormals(); }
  const fronds = [], N = 15;
  for (let f = 0; f < N; f++) {
    const len = 3.6 + (f % 3) * 0.35, lift = 0.75 - (f % 3) * 0.45;
    const g = new THREE.PlaneGeometry(1.5, len, 2, 5), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), t = p.getY(i) / len + 0.5;
      p.setXYZ(i, x, lift * len * t - (1.15 + lift * 0.5) * len * 0.62 * t * t - Math.abs(x) * 0.45, t * len * (1 - 0.18 * t));
    }
    g.rotateY((f / N) * Math.PI * 2 * 3.02); g.translate(bend(8), 8, 0);
    g.computeVertexNormals(); fronds.push(g);
  }
  const leaves = mergeGeometries(fronds); fronds.forEach((g) => g.dispose());
  { const n = leaves.attributes.normal; for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); }
  const c = document.createElement('canvas'); c.width = 128; c.height = 512;
  const x = c.getContext('2d'), rnd = mulberry32(5);
  x.strokeStyle = '#a8a659'; x.lineWidth = 5; x.beginPath(); x.moveTo(64, 512); x.lineTo(64, 14); x.stroke();
  for (let y = 500; y > 8; y -= 6) for (const s of [-1, 1]) {
    const w = 62 * Math.sin(Math.min(1, (520 - y) / 120) * 1.57) * Math.min(1, y / 150 + 0.25), l = 95 + rnd() * 60;
    x.strokeStyle = `rgb(${l * 0.62 | 0},${l | 0},${l * 0.34 | 0})`; x.lineWidth = 4;
    x.beginPath(); x.moveTo(64, y); x.quadraticCurveTo(64 + s * w * 0.6, y - 18, 64 + s * w, y - 14 + rnd() * 8); x.stroke();
  }
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  return { trunk, leaves, map };
}

/** Tufts of tall grass, some with a flower. */
function grassGeometry() {
  const rnd = mulberry32(3), pos = [], col = [], nor = [];
  for (let b = 0; b < 11; b++) {
    const a = rnd() * 6.28, r = rnd() * 0.24, h = 0.3 + rnd() * 0.42, lean = 0.1 + rnd() * 0.22, w = 0.02 + rnd() * 0.015;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, dx = Math.cos(a) * lean, dz = Math.sin(a) * lean, sx = -Math.sin(a) * w, sz = Math.cos(a) * w;
    const mid = [x + dx * 0.35, h * 0.6, z + dz * 0.35], tip = [x + dx, h, z + dz];
    pos.push(x - sx, 0, z - sz, x + sx, 0, z + sz, mid[0] + sx * 0.7, mid[1], mid[2] + sz * 0.7);
    pos.push(x - sx, 0, z - sz, mid[0] + sx * 0.7, mid[1], mid[2] + sz * 0.7, mid[0] - sx * 0.7, mid[1], mid[2] - sz * 0.7);
    pos.push(mid[0] - sx * 0.7, mid[1], mid[2] - sz * 0.7, mid[0] + sx * 0.7, mid[1], mid[2] + sz * 0.7, ...tip);
    for (const k of [0.45, 0.45, 0.8, 0.45, 0.8, 0.8, 0.8, 0.8, 1.15]) { col.push(k, k, k); nor.push(dx, 1, dz); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.normalizeNormals();
  return g;
}

/** Many plants of one kind: those near the camera are drawn with `near` parts, the others with `far` (or not at all). */
class Patch {
  constructor(root, spots, { near, far = null, radius, max, tint, all = false }) {
    this.all = all;   // no far picture: always draw every plant
    this.radius = radius; this.n = spots.length;
    this.mat = new Float32Array(this.n * 16); this.col = new Float32Array(this.n * 3);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    spots.forEach((s, k) => {
      e.set((s.r - 0.5) * (s.tilt ?? 0.06), s.r * 6283, (0.5 - s.r) * (s.tilt ?? 0.06));
      m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromEuler(e), new THREE.Vector3(s.s, s.s * (0.9 + ((s.r * 37) % 1) * 0.25), s.s));
      m.toArray(this.mat, k * 16); tint(c, (s.r * 91) % 1); c.toArray(this.col, k * 3);
    });
    const make = (p, cap) => {
      const o = new THREE.InstancedMesh(p.geo, p.mat, cap);
      o.instanceColor = p.plain ? null : new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      o.frustumCulled = false; o.count = 0; o.castShadow = false; o.receiveShadow = !!p.shadow; root.add(o); return o;
    };
    this.max = Math.min(max, this.n);
    this.near = near.map((p) => make(p, this.max));
    this.far = far ? make(far, this.n) : null;
  }
  update(cam, dir, detail) {
    const R = this.radius * detail, cap = this.all ? this.max : Math.ceil(this.max * Math.min(1, detail)), M = this.mat; let a = 0, b = 0;
    const put = (o, j, k) => { o.instanceMatrix.array.set(M.subarray(k * 16, k * 16 + 16), j * 16); if (o.instanceColor) o.instanceColor.array.set(this.col.subarray(k * 3, k * 3 + 3), j * 3); };
    for (let k = 0; k < this.n; k++) {
      const dx = M[k * 16 + 12] - cam.x, dz = M[k * 16 + 14] - cam.z, d = Math.hypot(dx, dz);
      if (d < R && a < cap && (d < 18 || dx * dir.x + dz * dir.z > d * 0.1)) { for (const o of this.near) put(o, a, k); a++; }
      else if (this.far) put(this.far, b++, k);
    }
    const flush = (o, n) => { o.count = n; o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true; };
    this.near.forEach((o) => flush(o, a)); if (this.far) flush(this.far, b);
  }
}

/**
 * @param o.trees   [{ x, y, z, s, r }]   o.kinds: names of the tree models to mix, or ['palm']
 * @param o.bushes, o.grass, o.rocks      the same kind of list
 */
export function createNature(root, o) {
  const patches = [], group = new THREE.Group(); root.add(group);
  let gone = false, age = 1, lastX = 1e9, lastZ = 1e9; const dir = new THREE.Vector3(), lastDir = new THREE.Vector3();
  const greens = (h, s, l) => (c, r) => c.setHSL(h + (r - 0.5) * 0.07, s, l + r * 0.18);
  const add = (spots, spec) => { if (spots.length) patches.push(new Patch(group, spots, spec)); };

  add(o.grass, { radius: 60, max: 900, tint: (c, r) => c.set(o.grassColor).multiplyScalar(0.75 + r * 0.5), near: [{ geo: grassGeometry(), shadow: true, mat: leafy(sway(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }), 0.08, 0.7), 0.05) }] });
  if (o.rocks.length) {
    const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 0.82 + 0.16 * Math.sin(v.x * 3.1 + v.y * 2) + 0.12 * Math.sin(v.z * 5.3 + v.x * 4); p.setXYZ(i, v.x * k * 1.25, Math.max(-0.3, v.y * k * 0.75), v.z * k); }
    g.computeVertexNormals();
    add(o.rocks, { radius: 260, max: 200, tint: (c, r) => c.set('#8b877f').multiplyScalar(0.75 + r * 0.4), near: [{ geo: g, mat: new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }) }] });
  }
  if (o.kinds[0] === 'palm') {
    const P = palmParts();
    add(o.trees, { radius: 1e6, max: 1e6, all: true, tint: greens(0.22, 0.25, 0.75), near: [{ geo: P.trunk, plain: true, mat: new THREE.MeshStandardMaterial({ color: '#8d765a', roughness: 1 }) }, { geo: P.leaves, mat: leafy(sway(new THREE.MeshStandardMaterial({ map: P.map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8 }), 0.12, 8)) }] });
  }
  loadTrees().then(() => {
    if (gone) return;
    const plant = (name, spots, radius, max, tint) => {
      const K = kinds[name], leaf = (map, h) => leafy(sway(new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }), h * 0.012, h));
      const h = K.far.geo.boundingBox.max.y, maps = [K.leaves.map.clone(), K.wood.map.clone(), K.far.map.clone()];
      maps[1].wrapS = maps[1].wrapT = THREE.RepeatWrapping; maps.forEach((t) => { t.anisotropy = 4; });
      add(spots, { radius, max, tint,
        near: [{ geo: K.leaves.geo.clone(), mat: leaf(maps[0], h) }, { geo: K.wood.geo.clone(), plain: true, mat: new THREE.MeshStandardMaterial({ map: maps[1], roughness: 1 }) }],
        far: { geo: farGeometry(K.far.geo), mat: leafy(new THREE.MeshStandardMaterial({ map: maps[2], alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 }), 0.3) } });
    };
    if (o.kinds[0] !== 'palm') o.kinds.forEach((name, j) => plant(name, o.trees.filter((_, k) => k % o.kinds.length === j), 95, Math.ceil(54 / o.kinds.length), name === 'pine' ? greens(0.27, 0.12, 0.78) : greens(0.24, 0.22, 0.78)));
    plant('bush', o.bushes, 60, 40, greens(0.25, 0.3, 0.66));
    age = 1;
  }).catch((e) => console.warn('trees', e));

  return {
    detail: 1,
    update(dt, camera) {
      wind.value += dt; age += dt;
      camera.getWorldDirection(dir);
      const p = camera.position;
      // the selection only changes when the camera has moved or turned a bit
      if (age < 0.12 || (age < 1 && Math.hypot(p.x - lastX, p.z - lastZ) < 3 && dir.dot(lastDir) > 0.985)) return;
      age = 0; lastX = p.x; lastZ = p.z; lastDir.copy(dir);
      for (const q of patches) q.update(p, dir, this.detail);
    },
    dispose() { gone = true; group.traverse((m) => { if (m.isInstancedMesh) m.dispose(); }); },
  };
}
