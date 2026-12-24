// Realistic car models from public-domain (CC0) glTF files (models/*.glb, made by tools/models/prepare-models.mjs):
// a modern formula car and a kart. Each file is one textured mesh; at load time the four wheels are found from
// the geometry and cut out (so they can spin and steer), and the paint is re-tinted per team / skin in the
// shader. Same interface as carModel.js createCarModel; carModel.js falls back to its own procedural cars
// until (or if) these are loaded.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import formulaUrl from './models/formula.glb?url';
import kartUrl from './models/kart.glb?url';

const MODELS = {};          // vehicle -> { body, wheels: [{ geo, x, y, z, r, front }], map, normalMap, roughMap }
let loading = null;

/** Load both models once; resolves when ready (or rejects: the game keeps its procedural cars). */
export function preloadCarModels() {
  if (loading) return loading;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const one = (vehicle, url) => loader.loadAsync(url).then((g) => { MODELS[vehicle] = prepare(g.scene, vehicle, (g.asset && g.asset.extras) || {}); });
  loading = Promise.all([one('formula', formulaUrl), one('kart', kartUrl)]);
  return loading;
}
export const gltfReady = (vehicle) => !!MODELS[vehicle];

/** Plain float geometry in model space (the file's quantised attributes and node transform baked in). */
function bakeGeometry(root) {
  let mesh = null;
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
  const src = mesh.geometry, out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.getComponent(i, k);
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  out.setIndex(src.index ? Array.from(src.index.array) : null);
  out.applyMatrix4(mesh.matrixWorld);
  return { geo: out, material: mesh.material };
}

/**
 * Find the wheels: per side, the outermost vertices (|x| > 75 % of the half width) form tall plateaus along z
 * at the axles; the run around the highest point at the front and at the rear is a wheel (it touches the
 * ground, so its radius is half its height). The wheel's width is where those vertices thin out going inwards.
 */
function findWheels(geo, widths = null) {
  const p = geo.getAttribute('position'), n = p.count;
  let minY = Infinity, maxAbsX = 0;
  for (let i = 0; i < n; i++) { minY = Math.min(minY, p.getY(i)); maxAbsX = Math.max(maxAbsX, Math.abs(p.getX(i))); }
  geo.translate(0, -minY, 0);   // the ground at y = 0
  const BIN = 0.02, wheels = [];
  for (const front of [true, false]) {
    // highest outer point per z bin (both sides together: the car is symmetric)
    const top = new Map();
    for (let i = 0; i < n; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (Math.abs(x) < 0.75 * maxAbsX || (z > 0) !== front) continue;
      const b = Math.round(z / BIN);
      top.set(b, Math.max(top.get(b) || 0, y));
    }
    const bins = [...top.keys()].sort((a, b) => a - b);
    let peakB = bins[0];
    for (const b of bins) if (top.get(b) > top.get(peakB)) peakB = b;
    const peak = top.get(peakB), lim = peak * 0.55;
    let lo = peakB, hi = peakB;
    while (top.has(lo - 1) && top.get(lo - 1) >= lim) lo--;
    while (top.has(hi + 1) && top.get(hi + 1) >= lim) hi++;
    const r = peak / 2, cz = ((lo + hi) / 2) * BIN;
    // width: count the vertices inside the wheel's circle per |x| bin from the outside in
    const cnt = new Map();
    for (let i = 0; i < n; i++) {
      const x = Math.abs(p.getX(i)), dy = p.getY(i) - r, dz = p.getZ(i) - cz;
      if (dy * dy + dz * dz > r * r) continue;
      const b = Math.round((maxAbsX - x) / 0.01);
      cnt.set(b, (cnt.get(b) || 0) + 1);
    }
    let dense = 0; for (let b = 0; b < 8; b++) dense += cnt.get(b) || 0; dense /= 8;
    let w = 8;
    for (let gap = 0; w < Math.round(r * 2.2 / 0.01); w++) { gap = (cnt.get(w) || 0) < dense * 0.12 ? gap + 1 : 0; if (gap >= 3) { w -= 2; break; } }
    const width = widths ? widths[front ? 'front' : 'rear'] : w * 0.01;   // the files carry measured widths
    for (const s of [1, -1]) wheels.push({ x: s * (maxAbsX - width / 2), y: r, z: cz, r, width, front });
  }
  return wheels;
}

/** Cut the wheels out of the body: triangles whose three corners lie inside a wheel's cylinder. */
function splitWheels(geo, wheels) {
  const p = geo.getAttribute('position'), idx = geo.index.array;
  const inside = (i, w) => {
    const dx = Math.abs(p.getX(i) - w.x), dy = p.getY(i) - w.y, dz = p.getZ(i) - w.z;
    return dx <= w.width / 2 + 0.012 && dy * dy + dz * dz <= w.r * w.r * 1.04;
  };
  const bodyIdx = [], wheelIdx = wheels.map(() => []);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const k = wheels.findIndex((w) => inside(a, w) && inside(b, w) && inside(c, w));
    (k >= 0 ? wheelIdx[k] : bodyIdx).push(a, b, c);
  }
  const sub = (list, w) => {
    const g = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) g.setAttribute(name, geo.getAttribute(name));
    g.setIndex(list);
    const out = g.toNonIndexed();   // own copy of the used vertices
    if (w) out.translate(-w.x, -w.y, -w.z);   // pivot at the wheel centre
    out.computeBoundingSphere();
    return out;
  };
  return { body: sub(bodyIdx, null), wheels: wheels.map((w, k) => ({ ...w, geo: sub(wheelIdx[k], w) })) };
}

function prepare(root, vehicle, extras) {
  const { geo, material } = bakeGeometry(root);
  const wheels = findWheels(geo, extras.wheelWidth || null);
  const split = splitWheels(geo, wheels);
  if (typeof window !== "undefined" && window.__roveDebugModels) console.info("car model", vehicle, JSON.stringify(split.wheels.map((w) => ({ x: +w.x.toFixed(3), y: +w.y.toFixed(3), z: +w.z.toFixed(3), r: +w.r.toFixed(3), width: +w.width.toFixed(3), tris: w.geo.attributes.position.count / 3 }))));
  return { vehicle, body: split.body, wheels: split.wheels, map: material.map, normalMap: material.normalMap, ormMap: material.roughnessMap || material.metalnessMap };
}

// ------------------------------------------------------------------ paint: team colours in the shader
/**
 * The files are painted dark grey with red (formula) or all red (kart). The shader keeps the light and dark
 * of the original and swaps the hue: red -> the main colour (kart) / the accent (formula), the formula car's
 * grey bodywork -> the main colour. Near-black (carbon, tyres) and light grey / silver stay as they are.
 */
function paintMaterial(m, main, accent, vehicle, finish) {
  const mat = new THREE.MeshPhysicalMaterial({
    map: m.map, normalMap: m.normalMap, roughnessMap: m.ormMap, metalnessMap: m.ormMap,
    roughness: 1, metalness: 1, clearcoat: finish === 'matte' ? 0 : 0.8, clearcoatRoughness: 0.12, envMapIntensity: 1,
  });
  mat.userData.uMain = { value: new THREE.Color(main) };
  mat.userData.uAccent = { value: new THREE.Color(accent) };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMain = mat.userData.uMain; sh.uniforms.uAccent = mat.userData.uAccent;
    sh.fragmentShader = 'uniform vec3 uMain;\nuniform vec3 uAccent;\n' + sh.fragmentShader;
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec4 texel = texture2D( map, vMapUv );
        vec3 c = texel.rgb;
        float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
        float sat = mx > 0.0 ? (mx - mn) / mx : 0.0;
        float lum = dot(c, vec3(0.299, 0.587, 0.114));
        float red = smoothstep(0.25, 0.5, sat) * smoothstep(0.05, 0.2, c.r - max(c.g, c.b));
        ${vehicle === 'formula'
    ? `// all painted bodywork (grey and the red airbrush alike) in the main colour; only the light and dark of
        // the texture are kept, squeezed so the airbrush smudges do not show; carbon black and silver stay
        float body = smoothstep(0.03, 0.075, lum) * (1.0 - smoothstep(0.55, 0.75, lum)) * (1.0 - smoothstep(0.5, 0.8, lum - sat));
        vec3 shade = uMain * clamp(0.62 + 0.38 * lum / 0.2, 0.45, 1.3);
        c = mix(c, shade, body);`
    : `vec3 shadeM = clamp(lum / 0.42, 0.0, 1.5) * uMain;
        c = mix(c, shadeM, red);`}
        diffuseColor *= vec4(c, texel.a);
      #endif`);
  };
  mat.customProgramCacheKey = () => `rove-paint-${vehicle}`;
  return mat;
}

/** A car or kart from the glTF models. Interface: see carModel.js createCarModel. */
export function createGltfCarModel(team, num, { isPlayer = false, skin = null, vehicle = 'formula', extras = null } = {}) {
  const M = MODELS[vehicle];
  const main = skin ? (skin.pattern === 'blackout' ? '#1a1c21' : skin.color) : team.color;
  const accent = skin ? skin.accent : team.accent;
  const own = [];
  const paint = paintMaterial(M, main, accent, vehicle, skin ? skin.finish : 'gloss'); own.push(paint);
  const wheelMat = new THREE.MeshStandardMaterial({ map: M.map, normalMap: M.normalMap, roughnessMap: M.ormMap, metalnessMap: M.ormMap, roughness: 1, metalness: 1 });
  own.push(wheelMat);

  const root = new THREE.Group(), visual = new THREE.Group();
  root.add(visual);
  const body = new THREE.Mesh(M.body, paint); body.castShadow = true; visual.add(body);
  const wheels = M.wheels.map((w) => {
    const pivot = new THREE.Group(); pivot.position.set(w.x, w.y, w.z);
    const spin = new THREE.Group(); const m = new THREE.Mesh(w.geo, wheelMat); m.castShadow = true;
    spin.add(m); pivot.add(spin); visual.add(pivot);
    return { pivot, spin, R: w.r, front: w.front, x: w.x };
  });
  // extras from the procedural builder: the kart's driver + helmet, the cockpit rig, decals, the shadow blob
  if (extras) extras(visual, root, own);
  const blob = root.children.find((o) => o.userData && o.userData.blob);

  let cockpit = false;
  return {
    root, visual, isPlayer, gltf: true,
    setMirrorTexture(tex) { if (this.cockpitRig) this.cockpitRig.setMirrorTexture(tex); },
    setCockpit(on) {
      cockpit = on;
      body.visible = !on || vehicle === 'kart';
      if (this.onCockpit) this.onCockpit(on);
    },
    update(car, dt, time) {
      root.position.set(car.x, car.y || 0, car.z);
      root.rotation.y = car.heading;
      const slope = car.q ? car.q.slope || 0 : 0;
      const k = vehicle === 'kart';
      const pitch = Math.max(-0.04, Math.min(0.04, -car.accelLong * (k ? 0.002 : 0.0013))) - Math.atan(slope);
      const lean = car.accelLat > 0 ? 1 : car.accelLat < 0 ? -1 : 0;
      const roll = Math.max(-0.045, Math.min(0.045, -car.accelLat * (k ? 0.0012 : 0.0011))) - (k ? lean * (car.liftR || 0) * 0.07 : 0);
      visual.rotation.x += (pitch - visual.rotation.x) * Math.min(1, 10 * dt);
      visual.rotation.z += (roll - visual.rotation.z) * Math.min(1, 10 * dt);
      const rough = car.surface === 'curb' ? 0.012 : car.surface === 'grass' || car.surface === 'gravel' ? 0.02 : 0;
      visual.position.y = rough * Math.sin(time * 90 + car.num) * Math.min(1, car.speed / 30);
      const steerVis = -car.steer * Math.max(k ? 0.2 : 0.12, (k ? 0.5 : 0.42) - car.speed * (k ? 0.006 : 0.004));
      for (const w of wheels) {
        w.spin.rotation.x += (car.vf / w.R) * dt;
        if (w.front) w.pivot.rotation.y = steerVis;
      }
      if (this.onUpdate) this.onUpdate(car, dt, time, cockpit);
      const dm = car.dmg;
      if (dm) wheels.forEach((w, i) => {
        w.pivot.visible = !dm.lost['wheel' + i];
        w.pivot.rotation.z = (w.x > 0 ? 1 : -1) * 0.22 * dm.susp[i];
        const flat = dm.punct[i] || 0;
        w.spin.scale.set(1, 1 - 0.14 * flat, 1 - 0.14 * flat);
      });
      void blob;
    },
    partMesh(part) {
      const g = new THREE.Group();
      if (part.startsWith('wheel')) { const s = wheels[+part.slice(5)].spin.clone(); s.position.set(0, 0, 0); s.rotation.set(0, 0, 0); g.add(s); return g; }
      // a broken wing / bodywork piece: a dark carbon plate in the team colour
      const m = new THREE.Mesh(new THREE.BoxGeometry(vehicle === 'kart' ? 0.4 : 0.9, 0.04, vehicle === 'kart' ? 0.25 : 0.4), new THREE.MeshStandardMaterial({ color: main, roughness: 0.4 }));
      m.userData.own = true;   // made for this piece only: freed with it
      g.add(m); return g;
    },
    dispose() { own.forEach((m) => m.dispose()); if (blob) { blob.geometry.dispose(); blob.material.dispose(); } if (this.onDispose) this.onDispose(); },
  };
}
