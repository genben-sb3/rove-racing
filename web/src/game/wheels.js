// Wheels for the glTF cars, built from curves so they stay round and sharp up close: a tyre with lettering and the
// compound's colour on the sidewall (grooves on rain tyres), and a spoked rim. Axis along x, outer face at +x.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { COMPOUNDS, isRainTyre } from './tyres.js';

const cache = new Map();      // geometry per size, tyre material per compound, rim material per colour
const memo = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const SEG = 32;
const WALL = 0.5, TREAD = 0.42;   // share of the texture height: outer sidewall (top), tread, inner sidewall

/** Tyre cross-section from the inner bead over the tread to the outer bead: [radius, x, texture v]. */
function tyreGeometry(R, W, rim) {
  const h = W / 2, r0 = R * rim, s = Math.min(0.045, W * 0.16);   // s: shoulder radius
  const wall = [[r0, h * 0.8], [r0 + (R - r0) * 0.12, h * 0.96], [r0 + (R - r0) * 0.45, h], [R - s, h * 0.985], [R - s * 0.45, h - s * 0.35], [R - s * 0.08, h - s * 0.95]];
  const f = (r) => (r - r0) / (R - r0);
  const prof = [
    ...wall.map(([r, x]) => [r, -x, (1 - WALL - TREAD) * f(r)]),
    [R, 0, 1 - WALL - TREAD / 2],
    ...wall.slice().reverse().map(([r, x]) => [r, x, 1 - WALL * f(r)]),
  ];
  // the tread and the sidewalls own their edge of the texture
  const n = wall.length;
  prof[n - 1][2] = 1 - WALL - TREAD; prof[n + 1][2] = 1 - WALL;
  const g = new THREE.LatheGeometry(prof.map(([r, x]) => new THREE.Vector2(r, x)), SEG);
  const uv = g.attributes.uv, m = prof.length;
  for (let i = 0; i < uv.count; i++) uv.setY(i, prof[i % m][2]);
  g.rotateZ(-Math.PI / 2);   // the lathe's axis (y) -> x
  return g;
}

const paintGeo = (g, color) => {
  const c = new THREE.Color(color), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  return out;
};

function rimGeometry(R, W, rim, kart) {
  const r = R * rim, h = W / 2, parts = [];
  // barrel with a bright lip
  const barrel = new THREE.LatheGeometry([[r * 1.01, h * 0.82], [r * 0.95, h * 0.84], [r * 0.9, h * 0.7], [r * 0.86, h * 0.1], [r * 0.86, -h * 0.75]].map(([a, b]) => new THREE.Vector2(a, b)), 32);
  barrel.rotateZ(-Math.PI / 2);
  parts.push(paintGeo(barrel, '#9a9da4'));
  // brake disc behind the spokes
  const disc = new THREE.CylinderGeometry(r * 0.72, r * 0.72, h * 0.12, 28); disc.rotateZ(Math.PI / 2); disc.translate(h * 0.12, 0, 0);
  parts.push(paintGeo(disc, '#26282d'));
  const N = kart ? 3 : 7, len = r * 0.72;
  for (let k = 0; k < N; k++) for (const s of kart ? [0] : [-1, 1]) {
    // a slim spoke, dished towards the hub, in pairs that open to the rim
    const b = new THREE.BoxGeometry(h * 0.1, len, r * (kart ? 0.3 : 0.075));
    const p = b.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setX(i, p.getX(i) - h * 0.1);
    b.translate(0, r * 0.18 + len / 2, 0);
    b.rotateX(s * 0.13 + (k / N) * Math.PI * 2);
    b.translate(h * 0.56, 0, 0);
    b.computeVertexNormals();
    parts.push(paintGeo(b, '#ffffff'));
  }
  const hub = new THREE.CylinderGeometry(r * 0.2, r * 0.26, h * 0.26, 20); hub.rotateZ(-Math.PI / 2); hub.translate(h * 0.5, 0, 0);
  parts.push(paintGeo(hub, '#d9dbe0'));
  const nut = new THREE.CylinderGeometry(r * 0.1, r * 0.12, h * 0.2, 6); nut.rotateZ(-Math.PI / 2); nut.translate(h * 0.68, 0, 0);
  parts.push(paintGeo(nut, '#e8231a'));
  const g = mergeGeometries(parts, false);
  parts.forEach((q) => q.dispose());
  return g;
}

/** Sidewall lettering + compound stripe + tread, once per compound. */
function tyreMaterial(compound, kart) {
  return memo(`mat:${compound}:${kart}`, () => {
    const C = COMPOUNDS[compound] || COMPOUNDS.medium, w = 2048, h = 512;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = '#17181b'; x.fillRect(0, 0, w, h);
    const wall = h * WALL, y1 = h * (WALL + TREAD);
    // tread: scrubbed, a little lighter; rain tyres get grooves
    x.fillStyle = '#222327'; x.fillRect(0, wall, w, y1 - wall);
    if (isRainTyre(compound)) {
      x.strokeStyle = '#08090a'; x.lineWidth = compound === 'wet' ? 11 : 7;
      const mid = (wall + y1) / 2, step = compound === 'wet' ? 64 : 42.6667;
      for (let i = -1; i < w / step + 1; i++) { x.beginPath(); x.moveTo(i * step, wall + 8); x.lineTo(i * step + 44, mid - 8); x.moveTo(i * step + 44, mid + 8); x.lineTo(i * step, y1 - 8); x.stroke(); }
      if (compound === 'wet') { x.fillStyle = '#08090a'; x.fillRect(0, mid - 5, w, 10); }
    }
    // fine moulded rings on the sidewall (top = bead, going down = towards the tread)
    x.fillStyle = '#2b2d32'; for (const f of [0.1, 0.92]) x.fillRect(0, wall * f, w, 3);
    // compound colour: two arcs between the words
    x.fillStyle = C.color;
    for (const u of [0.25, 0.75]) { x.fillRect((u - 0.115) * w, wall * 0.36, 0.23 * w, wall * 0.13); x.fillRect((u - 0.115) * w, wall * 0.56, 0.23 * w, 5); }
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const word = (t, u, size, color) => {
      // letters stand with their feet towards the axle
      x.save(); x.translate(u * w, wall * 0.5); x.rotate(Math.PI); x.scale(SX, 1);
      x.font = `italic 900 ${size}px "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
      x.fillStyle = color; x.fillText(t, 0, 4); x.restore();
    };
    const SX = kart ? 0.75 : 0.8;
    word('ROVE', 0, 132, '#f4f5f7'); word('ROVE', 1, 132, '#f4f5f7');
    word(C.label === 'Intermediate' ? 'INTER' : C.label.toUpperCase(), 0.5, 132, C.color);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.82, metalness: 0, envMapIntensity: 0.6 });
  });
}

const RIM = { satin: [0.5, 0.45], gloss: [0.25, 0.5], chrome: [0.08, 1] };
/** One wheel; the shared geometry and materials live as long as the game. */
export function createWheelMesh(R, W, vehicle, skin = null) {
  const kart = vehicle === 'kart', rim = kart ? 0.5 : 0.58, key = `${vehicle}:${R.toFixed(3)}:${W}`;
  const tyre = new THREE.Mesh(memo(`tyre:${key}`, () => tyreGeometry(R, W, rim)), tyreMaterial('medium', kart));
  const color = skin ? skin.rim : kart ? '#c9ccd2' : '#9298a3', fin = RIM[skin ? skin.rimFinish : 'satin'] || RIM.satin;
  const rimMat = memo(`rim:${color}:${fin}`, () => new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: fin[0], metalness: fin[1], side: THREE.DoubleSide }));
  tyre.castShadow = true;
  tyre.add(new THREE.Mesh(memo(`rim:${key}`, () => rimGeometry(R, W, rim, kart)), rimMat));
  tyre.userData.kart = kart;
  return tyre;
}
export function setCompound(mesh, compound) { mesh.material = tyreMaterial(compound, mesh.userData.kart); }
