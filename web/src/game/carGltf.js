// Realistic car models from public-domain (CC0) glTF files (models/*.glb, made by tools/models/prepare-models.mjs):
// a modern formula car and a kart. Each file is one textured mesh; at load time the four wheels are found from
// the geometry and cut out (so they can spin and steer), and the paint is re-tinted per team / skin in the
// shader. Same interface as carModel.js createCarModel; carModel.js falls back to its own procedural cars
// until (or if) these are loaded.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createWheelMesh, setCompound } from './wheels.js';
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
function findWheels(geo, widths = null, rearMax = 0) {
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
      if (Math.abs(x) < 0.75 * maxAbsX || (z > 0) !== front || (!front && z > rearMax)) continue;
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

/** Cut the wheels out of the body: triangles whose centre lies inside a wheel's cylinder. */
function splitWheels(geo, wheels) {
  const p = geo.getAttribute('position'), idx = geo.index.array;
  const inside = (a, b, c, w) => {
    const mid = (g) => (g.call(p, a) + g.call(p, b) + g.call(p, c)) / 3;
    const dx = Math.abs(mid(p.getX) - w.x), dy = mid(p.getY) - w.y, dz = mid(p.getZ) - w.z;
    return dx <= w.width / 2 + 0.012 && dy * dy + dz * dz <= w.r * w.r * 1.04;
  };
  const bodyIdx = [], wheelIdx = wheels.map(() => []);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const k = wheels.findIndex((w) => inside(a, b, c, w));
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
  const wheels = findWheels(geo, extras.wheelWidth || null, vehicle === 'kart' ? -0.64 : 0);   // the kart's side pods reach as far out as its rear wheels
  const split = splitWheels(geo, wheels);
  if (typeof window !== "undefined" && window.__roveDebugModels) console.info("car model", vehicle, JSON.stringify(split.wheels.map((w) => ({ x: +w.x.toFixed(3), y: +w.y.toFixed(3), z: +w.z.toFixed(3), r: +w.r.toFixed(3), width: +w.width.toFixed(3), tris: w.geo.attributes.position.count / 3 }))));
  return { vehicle, body: split.body, edges: featureLines(split.body, wheels), wheels: split.wheels, map: material.map, normalMap: material.normalMap, ormMap: material.roughnessMap || material.metalnessMap };
}

/** Fine dark lines along the sharp creases of the bodywork, a hair outside the surface. */
function featureLines(geo, wheels) {
  const e = new THREE.EdgesGeometry(geo, 42), a = e.attributes.position.array, keep = [];
  for (let i = 0; i < a.length; i += 6) {
    const x = (a[i] + a[i + 3]) / 2, y = (a[i + 1] + a[i + 4]) / 2, z = (a[i + 2] + a[i + 5]) / 2;
    // not around the wheels: there the edges are only the rim of the cut
    if (wheels.some((w) => Math.abs(x - w.x) < w.width / 2 + 0.05 && (y - w.y) ** 2 + (z - w.z) ** 2 < w.r * w.r * 1.35)) continue;
    for (let k = 0; k < 6; k++) keep.push(a[i + k]);
  }
  e.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------ paint: team colours in the shader
/**
 * The files are painted dark grey with red (formula) or all red (kart). The shader keeps the light and dark
 * of the original and swaps the hue: red -> the main colour (kart) / the accent (formula), the formula car's
 * grey bodywork -> the main colour. Near-black (carbon, tyres) and light grey / silver stay as they are.
 */
const LABEL_FONT = '"Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
/** Lettering atlas of one car: the team name (upper half) and the start number (lower left). */
function labelTexture(name, num, ink) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle';
  // transparent pixels carry the ink colour too: no dark fringe when the texture is minified
  x.fillStyle = ink; x.globalAlpha = 0.004; x.fillRect(0, 0, 1024, 512); x.globalAlpha = 1;
  const text = String(name).toUpperCase();
  let px = 200;
  do { px -= 6; x.font = `italic 900 ${px}px ${LABEL_FONT}`; } while (x.measureText(text).width > 960 && px > 60);
  x.fillText(text, 512, 134);
  x.font = `italic 900 ${num > 9 ? 200 : 240}px ${LABEL_FONT}`;
  x.fillText(String(num || ''), 122, 392);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const luma = (hex) => { const c = new THREE.Color(hex); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; };

/**
 * Graphics drawn from the position on the car (metres), so their edges stay sharp at any distance:
 * accent areas with a pinstripe, panel gaps, the team name on both flanks and the number.
 */
const GRAPHICS = {
  formula: `
    float side = step(0.45, abs(vObjN.x));
    float ax = abs(vObj.x);
    // accent: a rising sweep along the flank, the nose stripe, both wings' end plates
    float sweep = vObj.y - (0.30 + 0.10 * clamp(-vObj.z, -0.4, 2.2));
    float zone = band(-sweep) * band(0.75 - vObj.z) * band(vObj.z + 1.95);
    float pin = line(sweep, 0.011) * band(0.75 - vObj.z) * band(vObj.z + 1.95);
    float nose = band(0.055 - ax) * band(vObj.z - 0.75) * band(vObjN.y - 0.2);
    pin = max(pin, line(ax - 0.066, 0.006) * band(vObj.z - 0.75) * band(vObjN.y - 0.2));
    zone = max(zone, nose);
    zone = max(zone, band(-2.1 - vObj.z) * band(vObj.y - 0.5) * band(ax - 0.44));
    zone = max(zone, band(vObj.z - 1.95) * band(ax - 0.9));
    paintC = mix(paintC, uAccent, zone * paintA);
    paintC = mix(paintC, uInk, pin * paintA);
    // panel gaps
    float gap = max(line(vObj.z + 0.62, 0.005), line(vObj.z + 1.42, 0.005)) * band(vObj.y - 0.3);
    gap = max(gap, line(vObj.z - 1.02, 0.005) * band(vObj.y - 0.2));
    gap = max(gap, line(vObj.z - 1.98, 0.005) * band(0.2 - ax));
    paintC *= 1.0 - 0.85 * gap * paintA;
    vec2 nameUv = vec2((vObj.x > 0.0 ? -1.0 : 1.0) * (vObj.z + 0.80) / 1.10 + 0.5, (vObj.y - 0.555) / 0.275 + 0.5);
    lab = label(nameUv, vec4(0.0, 0.5, 1.0, 0.5)) * side;
    vec2 numUv = vec2((vObj.x > 0.0 ? -1.0 : 1.0) * (vObj.z + 1.08) / 0.24 + 0.5, (vObj.y - 0.83) / 0.24 + 0.5);
    lab = max(lab, label(numUv, vec4(0.0, 0.0, 0.25, 0.5)) * side);
  `,
  kart: `
    float side = step(0.6, abs(vObjN.x));
    float ax = abs(vObj.x);
    float pod = band(ax - 0.40) * band(0.10 - vObj.z) * band(vObj.z + 0.64);
    float cut = vObj.z + 0.44 - (vObj.y - 0.15) * 0.5;
    float zone = pod * band(-cut);
    float pin = pod * line(cut - 0.012, 0.005);
    float nose = band(vObj.z - 0.6);
    float wing = ax - 0.30 - (vObj.y - 0.1) * 0.4;
    zone = max(zone, nose * band(wing));
    pin = max(pin, nose * line(wing + 0.012, 0.004));
    paintC = mix(paintC, uAccent, zone * paintA);
    paintC = mix(paintC, uInk, pin * paintA);
    vec2 nameUv = vec2((vObj.x > 0.0 ? -1.0 : 1.0) * (vObj.z + 0.185) / 0.44 + 0.5, (vObj.y - 0.145) / 0.11 + 0.5);
    lab = label(nameUv, vec4(0.0, 0.5, 1.0, 0.5)) * side * pod;
    vec2 numUv = vec2(-vObj.x / 0.2 + 0.5, (vObj.y - 0.415) / 0.17 + 0.5);
    lab = max(lab, label(numUv, vec4(0.0, 0.0, 0.25, 0.5)) * band(vObj.z - 0.3) * band(vObjN.y));
  `,
};
const GRAPHICS_LIB = `
  uniform vec3 uMain; uniform vec3 uAccent; uniform vec3 uInk; uniform sampler2D uLabel;
  varying vec3 vObj; varying vec3 vObjN;
  float band(float d) { float w = max(fwidth(d), 1e-5); return clamp(d / w + 0.5, 0.0, 1.0); }
  // a line keeps its strength but never gets thinner than a pixel; far away it fades instead of flickering
  float line(float d, float h) { float w = max(fwidth(d), 1e-5); return clamp((h - abs(d)) / w + 0.5, 0.0, 1.0) * clamp(4.0 * h / w, 0.0, 1.0); }
  float label(vec2 uv, vec4 r) { vec2 c = clamp(uv, 0.0, 1.0); float a = texture2D(uLabel, r.xy + c * r.zw).a; return uv == c ? a : 0.0; }
`;

function paintMaterial(m, main, accent, vehicle, finish, label, ink) {
  const mat = new THREE.MeshPhysicalMaterial({
    map: m.map, normalMap: m.normalMap, roughnessMap: m.ormMap, metalnessMap: m.ormMap,
    roughness: 1, metalness: 1, clearcoat: finish === 'matte' ? 0 : 0.8, clearcoatRoughness: 0.12, envMapIntensity: 1,
  });
  mat.userData.uMain = { value: new THREE.Color(main) };
  mat.userData.uAccent = { value: new THREE.Color(accent) };
  const uInk = { value: new THREE.Color(ink) }, uLabel = { value: label };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMain = mat.userData.uMain; sh.uniforms.uAccent = mat.userData.uAccent;
    sh.uniforms.uInk = uInk; sh.uniforms.uLabel = uLabel;
    sh.vertexShader = 'varying vec3 vObj; varying vec3 vObjN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vObj = position; vObjN = normal;');
    sh.fragmentShader = GRAPHICS_LIB + sh.fragmentShader;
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
        // clean flanks: the paint ends in a smooth line above the floor (no soot, no ragged seam from the texture)
        float inMid = step(-1.65, vObj.z) * step(vObj.z, 0.42) * step(abs(vObj.x), 0.78);
        float rise = vObj.y - (0.225 + 0.16 * clamp(-vObj.z - 0.7, 0.0, 1.2));
        float cockpitHole = step(abs(vObj.x), 0.27) * step(-0.42, vObj.z);
        float inlet = step(0.0, vObj.z) * step(0.45, vObjN.z);
        float flank = inMid * band(rise) * (1.0 - cockpitHole) * (1.0 - inlet);
        float floorC = inMid * band(-rise);
        body = max(body, flank);   // clean flanks: no soot from the texture
        vec3 shade = uMain * clamp(0.62 + 0.38 * lum / 0.2, 0.7, 1.25);
        c = mix(c, shade, body);
        c = mix(c, vec3(0.012, 0.013, 0.016), floorC);
        float paintA = max(flank, smoothstep(0.02, 0.05, lum) * smoothstep(0.16, 0.18, vObj.y) * (1.0 - floorC));`
    : `vec3 shadeM = clamp(lum / 0.42, 0.0, 1.5) * uMain;
        c = mix(c, shadeM, red);
        float paintA = red;`}
        vec3 paintC = c; float lab = 0.0;
        ${GRAPHICS[vehicle]}
        c = mix(paintC, uInk, lab * paintA);
        diffuseColor *= vec4(c, texel.a);
      #endif`);
  };
  mat.customProgramCacheKey = () => `rove-paint2-${vehicle}`;
  return mat;
}

const EDGE_MAT = new THREE.LineBasicMaterial({ color: '#05060a', transparent: true, opacity: 0.8, depthWrite: false });

/** The kart's body without its steering wheel (one piece with the rest in the file), for the driver's view. */
function withoutWheel(M) {
  if (M.open) return M.open;
  const src = M.body.index ? M.body.toNonIndexed() : M.body, p = src.getAttribute('position'), keep = [];
  const inside = (i) => Math.abs(p.getX(i)) < 0.23 && p.getY(i) > 0.33 && p.getZ(i) > -0.03 && p.getZ(i) < 0.42;
  for (let t = 0; t < p.count; t += 3) if (!(inside(t) && inside(t + 1) && inside(t + 2))) keep.push(t, t + 1, t + 2);
  M.open = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const out = new a.array.constructor(keep.length * a.itemSize);
    keep.forEach((v, n) => { for (let c = 0; c < a.itemSize; c++) out[n * a.itemSize + c] = a.array[v * a.itemSize + c]; });
    M.open.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, a.normalized));
  }
  return M.open;
}

/** A car or kart from the glTF models. Interface: see carModel.js createCarModel. */
export function createGltfCarModel(team, num, { isPlayer = false, skin = null, vehicle = 'formula', extras = null } = {}) {
  const M = MODELS[vehicle];
  const main = skin ? (skin.pattern === 'blackout' ? '#1a1c21' : skin.color) : team.color;
  const accent = skin ? skin.accent : team.accent;
  const own = [];
  const ink = luma(main) > 0.42 ? '#0c0d10' : '#ffffff';   // lettering that reads on the main colour
  const label = labelTexture(team.name, num, ink); own.push(label);
  const paint = paintMaterial(M, main, accent, vehicle, skin ? skin.finish : 'gloss', label, ink); own.push(paint);

  const root = new THREE.Group(), visual = new THREE.Group();
  root.add(visual);
  const body = new THREE.Mesh(M.body, paint); body.castShadow = true; visual.add(body);
  const lines = new THREE.LineSegments(M.edges, EDGE_MAT); body.add(lines);   // hidden with the body in the cockpit view
  const wheels = M.wheels.map((w) => {
    const pivot = new THREE.Group(); pivot.position.set(w.x, w.y, w.z);
    const spin = new THREE.Group(); const m = createWheelMesh(w.r, w.width, vehicle, skin);
    if (w.x < 0) m.rotation.y = Math.PI;   // the lettering faces outwards on both sides
    spin.add(m); pivot.add(spin); visual.add(pivot);
    return { pivot, spin, mesh: m, R: w.r, front: w.front, x: w.x };
  });
  // extras from the procedural builder: the kart's driver + helmet, the cockpit rig, decals, the shadow blob
  if (extras) extras(visual, root, own);
  const blob = root.children.find((o) => o.userData && o.userData.blob);

  let cockpit = false, compound = '';
  return {
    root, visual, isPlayer, gltf: true,
    setMirrorTexture(tex) { if (this.cockpitRig) this.cockpitRig.setMirrorTexture(tex); },
    setCockpit(on) {
      cockpit = on;
      body.visible = !on || vehicle === 'kart';
      if (vehicle === 'kart') { body.geometry = on ? withoutWheel(M) : M.body; lines.visible = !on; }   // the cockpit brings its own, turning wheel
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
      const cmp = car.tyres ? car.tyres.compound : 'medium';
      if (cmp !== compound) { compound = cmp; wheels.forEach((w) => setCompound(w.mesh, cmp)); }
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
