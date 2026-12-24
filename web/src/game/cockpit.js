// Driver's-eye cockpit for the player's car: a real-world steering wheel (carbon body, suede grips, LCD with
// rev strip and flag LEDs, backlit buttons with labels, rotary dials with scales, shift and clutch paddles,
// quick-release boss), gloved hands with fingers and forearms in the race suit, the padded head surround,
// six-point harness, dash cowl with wind deflector, mirrors (live render target when available), the halo
// pillar and ring as the driver sees them, and the pitot tube on the nose.
// The camera sits at (0, 0.93, -0.12) looking forward; local +z is forward, +x is the driver's left.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shade } from './emblems.js';

const CARBON = '#15161a';
const BUTTONS = [            // [label, colour] laid out in two columns beside the display and a row below
  ['DRS', '#39e07a'], ['OT', '#ffd21f'], ['RADIO', '#3d8bff'], ['PIT', '#ff3b30'], ['N', '#f2f4f8'], ['DRINK', '#3d8bff'],
  ['+10', '#ff9a3c'], ['-1', '#ff9a3c'], ['OK', '#39e07a'], ['BRK-', '#c34bff'], ['BRK+', '#c34bff'], ['MARK', '#f2f4f8'],
];
const DIALS = ['BBAL', 'DIFF', 'STRAT', 'ENG', 'TYRE'];

const tint = (g, color) => {
  const c = new THREE.Color(color); const n = g.attributes.position.count; const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return g;
};
const mv = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; };
const put = (m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); return m; };
const merged = (list) => { const flat = list.map((g) => (g.index ? g.toNonIndexed() : g)); const m = mergeGeometries(flat, false); m.computeVertexNormals(); return m; };
const rounded = (w, h, t, r) => {
  const s = new THREE.Shape(); const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: t * 0.3, bevelSize: Math.min(r * 0.5, 0.004), bevelSegments: 2, curveSegments: 5 });
  g.translate(0, 0, -t / 2); return g;
};

const limb = (list, a, b, ra, rb, col, seg = 14) => {   // a tapered, rounded piece from a to b
  const A3 = new THREE.Vector3(...a), B3 = new THREE.Vector3(...b), d = B3.clone().sub(A3), len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1, true); g.applyQuaternion(q); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  const e = new THREE.SphereGeometry(rb, seg, 8); e.translate(...b); const e0 = new THREE.SphereGeometry(ra, seg, 8); e0.translate(...a);
  list.push(tint(g, col), tint(e, col), tint(e0, col));
};
const smooth = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));   // keeps the round normals

/** Face plate texture of the wheel: labels, dial scales, logos (drawn once per team). */
function faceTexture(team) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 600;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#17181c'; ctx.fillRect(0, 0, c.width, c.height);
  // carbon weave
  for (let y = 0; y < c.height; y += 6) for (let x = 0; x < c.width; x += 6) { ctx.fillStyle = ((x + y) / 6) % 2 ? '#1c1d22' : '#121316'; ctx.fillRect(x, y, 6, 6); }
  ctx.fillStyle = team.color; ctx.fillRect(0, 0, c.width, 14); ctx.fillRect(0, c.height - 14, c.width, 14);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const label = (txt, x, y, col = '#dfe3ea', size = 20) => { ctx.fillStyle = col; ctx.font = `700 ${size}px Arial, sans-serif`; ctx.fillText(txt, x, y); };
  // button labels: 6 left, 6 right of the display (the buttons themselves are 3D)
  BUTTONS.forEach(([name], i) => {
    const col = i < 6 ? 0 : 1, row = i % 6;
    const x = col ? 888 : 136, y = 120 + row * 58;
    label(name, x + (col ? -58 : 58), y, '#c9ced8', 17);
  });
  // dial scales
  DIALS.forEach((name, i) => {
    const x = 160 + i * 176, y = 500;
    label(name, x, y - 52, '#dfe3ea', 18);
    for (let k = 0; k < 12; k++) { const a = -Math.PI * 0.8 + (k / 11) * Math.PI * 1.6; ctx.fillStyle = '#9aa3b2'; ctx.fillRect(x + Math.cos(a) * 38 - 1.5, y + Math.sin(a) * 38 - 1.5, 3, 3); }
    label(String(i === 0 ? 56 : i + 3), x, y + 56, '#ffd21f', 15);
  });
  label(team.short || team.name.slice(0, 3).toUpperCase(), 512, 352, team.accent === '#ffffff' ? '#ffffff' : team.accent, 26);
  label('ROVE', 512, 40, '#ffffff', 22);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function createCockpit(team, { carbonMat, haloMat, paintMat, suit: suitCol = null }) {
  const P = team.color, A = team.accent;
  const group = new THREE.Group();
  const disposables = [];
  const own = (m) => { disposables.push(m); return m; };
  const suede = own(new THREE.MeshStandardMaterial({ color: '#23252b', roughness: 1.0 }));
  const dark = own(new THREE.MeshStandardMaterial({ color: '#111216', roughness: 0.7, metalness: 0.2 }));
  const alu = own(new THREE.MeshStandardMaterial({ color: '#b9bec8', roughness: 0.3, metalness: 0.9 }));
  const foam = own(new THREE.MeshStandardMaterial({ color: '#2b2d33', roughness: 1.0 }));
  const gloveCol = A === '#ffffff' || A === '#f4f4f4' ? P : A;
  const glove = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  const suit = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  const belt = own(new THREE.MeshStandardMaterial({ color: shade(P, -0.1), roughness: 0.9 }));
  const shell = own(new THREE.MeshPhysicalMaterial({ color: P, roughness: 0.3, metalness: 0.2, clearcoat: 0.8 }));
  const small = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 }));
  const print = (w, h, draw, x = {}) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = own(new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return own(new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, ...x })); };
  const faceMat = own(new THREE.MeshStandardMaterial({ map: own(faceTexture(team)), roughness: 0.55, metalness: 0.15 }));

  // ------------------------------------------------------------------ steering wheel
  const wheel = new THREE.Group();
  wheel.position.set(0, 0.79, 0.38);
  wheel.rotation.set(Math.PI + 0.3, 0, Math.PI);   // face (local +z) turned up towards the eyes
  const rim = new THREE.Group();
  wheel.add(rim);
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); rim.add(m); return m; };
  // body plate with the printed face, raised bezel around the display
  add(rounded(0.31, 0.19, 0.03, 0.03), carbonMat, 0, 0, -0.034);
  add(new THREE.PlaneGeometry(0.3, 0.18), faceMat, 0, 0, -0.006);
  add(rounded(0.16, 0.078, 0.006, 0.006), dark, 0, 0.028, -0.001);
  // suede grips (left / right) with the top crossbar
  for (const sx of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.023, 0.17, 4, 10), suede, sx * 0.17, -0.005, 0.0, 0, 0, sx * 0.1);
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 10), suede, sx * 0.12, 0.085, 0.0, 0, 0, Math.PI / 2 + sx * 0.5);
  }
  add(new THREE.CylinderGeometry(0.019, 0.019, 0.12, 10), suede, 0, 0.1, 0, 0, 0, Math.PI / 2);
  // display: live canvas
  const dc = document.createElement('canvas'); dc.width = 512; dc.height = 224;
  const dtex = own(new THREE.CanvasTexture(dc)); dtex.colorSpace = THREE.SRGBColorSpace;
  const display = add(new THREE.PlaneGeometry(0.148, 0.064), own(new THREE.MeshBasicMaterial({ map: dtex, toneMapped: false })), 0, 0.028, 0.0045);
  const dash = { canvas: dc, ctx: dc.getContext('2d'), tex: dtex, last: '', at: 0 };
  // rev strip + flag LEDs above the display (canvas, so every LED can change colour cheaply)
  const lc = document.createElement('canvas'); lc.width = 512; lc.height = 48;
  const ltex = own(new THREE.CanvasTexture(lc)); ltex.colorSpace = THREE.SRGBColorSpace;
  add(new THREE.PlaneGeometry(0.2, 0.019), own(new THREE.MeshBasicMaterial({ map: ltex, toneMapped: false })), 0, 0.077, 0.0);
  const leds = { canvas: lc, ctx: lc.getContext('2d'), tex: ltex, last: '' };
  // backlit buttons (3D caps) in two columns + a thumb row, each with its colour
  const btnGeos = [];
  BUTTONS.forEach(([, col], i) => {
    const column = i < 6 ? -1 : 1, row = i % 6;
    const g = new THREE.CylinderGeometry(0.0075, 0.0075, 0.008, 12); g.rotateX(Math.PI / 2);
    g.translate(column * 0.112, 0.057 - row * 0.0175 * 1.0, 0.0);
    btnGeos.push(tint(g, col));
  });
  const buttonsMesh = new THREE.Mesh(merged(btnGeos), own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: '#ffffff', emissiveIntensity: 0.12 })));
  rim.add(buttonsMesh);
  // rotary dials with pointer lines, two thumb rotaries on the lower spokes
  const dialGeos = [], dialPtr = [];
  DIALS.forEach((_, i) => {
    const x = -0.105 + i * 0.0525, y = -0.047;
    const k = new THREE.CylinderGeometry(0.012, 0.0125, 0.012, 16); k.rotateX(Math.PI / 2); k.translate(x, y, 0.002);
    dialGeos.push(tint(k, i % 2 ? '#1f2126' : '#c3c7cf'));
    const p = new THREE.BoxGeometry(0.002, 0.009, 0.002); p.translate(x, y + 0.005, 0.0085); dialPtr.push(tint(p, '#ffffff'));
  });
  for (const sx of [-1, 1]) {
    const k = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 16); k.rotateZ(Math.PI / 2); k.translate(sx * 0.07, -0.088, -0.004);
    dialGeos.push(tint(k, '#e6e8ec'));
  }
  rim.add(new THREE.Mesh(merged([...dialGeos, ...dialPtr]), own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.6 }))));
  // quick-release boss behind the body, shift paddles (upper) and clutch paddles (lower) behind the rim
  add(new THREE.CylinderGeometry(0.03, 0.034, 0.05, 20), alu, 0, 0, -0.055, Math.PI / 2);
  for (const sx of [-1, 1]) {
    add(rounded(0.1, 0.04, 0.006, 0.012), carbonMat, sx * 0.1, 0.015, -0.045, 0, 0, sx * 0.08);
    add(rounded(0.11, 0.032, 0.006, 0.012), dark, sx * 0.09, -0.04, -0.05, 0, 0, sx * 0.14);
  }
  // racing gloves: back of the hand with a padded knuckle guard, four bent fingers round the grip, thumb on top,
  // seams, suede palm, cuff with strap; then the forearm in the race suit with folds and a sleeve stripe
  const handGeos = [], armGeos = [];
  const palm = '#1b1c21', seam = shade(gloveCol, -0.35), light = shade(gloveCol, 0.25);
  const suitA = suitCol ? shade(suitCol, -0.1) : shade(P, -0.45), suitB = suitCol ? shade(suitCol, 0.25) : A;
  for (const sx of [-1, 1]) {
    const X = (x) => sx * x;
    // back of the hand on the outside of the grip
    const back = new THREE.SphereGeometry(0.036, 20, 14); back.scale(0.72, 1.35, 0.95); back.translate(X(0.196), -0.008, 0.024); handGeos.push(tint(back, gloveCol));
    const pad = new THREE.SphereGeometry(0.03, 16, 10); pad.scale(0.6, 1.25, 0.75); pad.translate(X(0.184), -0.014, 0.004); handGeos.push(tint(pad, palm));
    const guard = new THREE.CapsuleGeometry(0.0105, 0.058, 4, 12); guard.translate(X(0.203), 0.0, 0.052); handGeos.push(tint(guard, seam));
    for (let f = 0; f < 4; f++) {
      const y = 0.034 - f * 0.0205, t = 0.0098 - (f === 3 ? 0.0014 : f === 0 ? 0.0004 : 0);
      const k = [X(0.2), y, 0.05], m = [X(0.176), y - 0.002, 0.0535], n = [X(0.15), y - 0.004, 0.036], e = [X(0.145), y - 0.005, 0.014];
      limb(handGeos, k, m, t * 1.06, t, gloveCol, 12); limb(handGeos, m, n, t, t * 0.94, gloveCol, 12); limb(handGeos, n, e, t * 0.92, t * 0.84, palm, 10);
      const ring = new THREE.TorusGeometry(t * 1.02, 0.0009, 4, 14); ring.rotateY(Math.PI / 2); ring.translate(X(0.183), y - 0.001, 0.053); handGeos.push(tint(ring, light));
    }
    limb(handGeos, [X(0.19), 0.03, 0.028], [X(0.165), 0.058, 0.034], 0.013, 0.0115, gloveCol, 12);   // thumb
    limb(handGeos, [X(0.165), 0.058, 0.034], [X(0.138), 0.066, 0.024], 0.0112, 0.0095, gloveCol, 12);
    // cuff and strap
    limb(handGeos, [X(0.2), -0.04, 0.03], [X(0.21), -0.085, 0.062], 0.03, 0.034, gloveCol, 18);
    const strap = new THREE.TorusGeometry(0.0335, 0.005, 6, 22); strap.rotateX(Math.PI / 2 - 0.55); strap.translate(X(0.206), -0.068, 0.05); handGeos.push(tint(strap, palm));
    // forearm to the elbow, well below the view, with a few folds
    const w0 = [X(0.211), -0.088, 0.064], el = [X(0.27), -0.3, 0.33];
    limb(armGeos, w0, el, 0.036, 0.052, suitA, 20);
    for (let k = 0; k < 6; k++) {
      const t = 0.05 + k * 0.1, at = w0.map((v, i) => v + (el[i] - v) * t), g = new THREE.TorusGeometry(0.0362 + 0.016 * t, k === 1 ? 0.0045 : 0.0022, 6, 24);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(el[0] - w0[0], el[1] - w0[1], el[2] - w0[2]).normalize()));
      g.translate(...at); armGeos.push(tint(g, k === 1 ? suitB : shade(suitA, k % 2 ? 0.08 : -0.12)));
    }
  }
  rim.add(new THREE.Mesh(smooth(handGeos), glove)); rim.add(new THREE.Mesh(smooth(armGeos), suit));
  group.add(wheel);

  // ------------------------------------------------------------------ cockpit surround
  // padded head surround (U shape) and the cockpit rim lip
  for (const sx of [-1, 1]) {
    // low and mostly behind the eyes: in view it only frames the edges, it must not hide the track
    group.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.4), foam), sx * 0.33, 0.83, -0.3));
    group.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.9), carbonMat), sx * 0.36, 0.78, 0.1));
  }
  group.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.12), foam), 0, 0.85, -0.42));
  // dash cowl with a small wind deflector; the chassis top the eye looks over
  const cowl = new THREE.Mesh(rounded(0.56, 0.1, 0.4, 0.04), carbonMat); cowl.rotation.set(0.28, 0, 0); cowl.position.set(0, 0.8, 0.78);   // flat lid sloping down to the nose
  group.add(cowl);
  const deflector = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.07), own(new THREE.MeshPhysicalMaterial({ color: '#cfe0f0', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide })));
  deflector.position.set(0, 0.885, 0.64); deflector.rotation.x = -0.5; group.add(deflector);
  group.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.26), paintMat), 0, 0.845, 0.8, 0.28));
  // six-point harness: shoulder straps over the shoulders down to the lap, with adjusters
  for (const sx of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.005, 0.5), belt);
    strap.position.set(sx * 0.13, 0.7, -0.08); strap.rotation.x = -0.4; strap.rotation.y = sx * 0.12; group.add(strap);
    const adj = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.012, 0.03), alu); adj.position.set(sx * 0.125, 0.645, 0.06); adj.rotation.x = -0.4; group.add(adj);
  }
  // mirrors on stalks, glass gets the live texture when the game provides one
  const mirrorGlass = [];
  let mirrorLive = null, mirrorPlain = null;
  for (const sx of [-1, 1]) {
    const housing = new THREE.Mesh(rounded(0.17, 0.085, 0.05, 0.02), dark); housing.position.set(sx * 0.63, 0.86, 0.64); housing.rotation.y = sx * 0.3; group.add(housing);
    housing.add(put(new THREE.Mesh(rounded(0.176, 0.02, 0.054, 0.008), shell), 0, 0.042, 0), put(new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.09, 0.06), shell), sx * 0.09, 0, 0.004));
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.24, 8), carbonMat); stalk.position.set(sx * 0.52, 0.78, 0.62); stalk.rotation.z = sx * 0.95; group.add(stalk);
    const gg = new THREE.PlaneGeometry(0.15, 0.068);
    const uv = gg.attributes.uv;   // left mirror = left half of the rear view, right mirror = right half
    for (let k = 0; k < uv.count; k++) uv.setX(k, (sx < 0 ? 0 : 0.5) + uv.getX(k) * 0.5);
    const glass = new THREE.Mesh(gg, own(new THREE.MeshStandardMaterial({ color: '#4a5666', roughness: 0.12, metalness: 1.0, envMapIntensity: 0.8 })));
    glass.position.set(0, 0, -0.0425); glass.rotation.y = Math.PI; housing.add(glass);
    mirrorGlass.push(glass);
  }
  // halo as seen from inside: centre pillar and the ring passing just above the eye line
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.4, 10), haloMat); pillar.position.set(0, 1.06, 0.6); pillar.rotation.x = 0.5; group.add(pillar);
  const ringCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.38, 1.0, -0.5), new THREE.Vector3(-0.45, 1.2, -0.1), new THREE.Vector3(-0.3, 1.27, 0.3),
    new THREE.Vector3(0, 1.29, 0.46), new THREE.Vector3(0.3, 1.27, 0.3), new THREE.Vector3(0.45, 1.2, -0.1), new THREE.Vector3(0.38, 1.0, -0.5),
  ]);
  group.add(new THREE.Mesh(new THREE.TubeGeometry(ringCurve, 40, 0.034, 8, false), haloMat));
  // ---- details of the tub
  // pillar fairing and labels on the halo
  const name = (team.name || 'ROVE').toUpperCase();
  const haloPrint = print(1024, 64, (c, w, h) => {
    c.fillStyle = '#0d0e12'; c.fillRect(0, 0, w, h); c.fillStyle = P; c.fillRect(0, 0, w, 6); c.fillRect(0, h - 6, w, 6);
    c.fillStyle = '#ffffff'; c.font = 'italic 900 34px "Arial Black", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name, w / 2, h / 2 + 2);
    c.fillStyle = A; c.font = '900 26px Arial, sans-serif'; c.fillText('ROVE', w * 0.1, h / 2 + 2); c.fillText('ROVE', w * 0.9, h / 2 + 2);
  });
  {
    const g = new THREE.CylinderGeometry(0.43, 0.43, 0.042, 40, 1, true, -0.62, 1.24);   // on the inside of the front bow
    haloPrint.side = THREE.DoubleSide; const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, 1 - uv.getX(k));
    group.add(put(new THREE.Mesh(g, haloPrint), 0, 1.268, -0.01));
  }
  // dash top: two small side displays, switches with guards, warning labels, bolts
  const bits = [];
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const x = sx * (0.2 + k * 0.022), z = 0.6;
      bits.push(tint(mv(new THREE.CylinderGeometry(0.006, 0.007, 0.008, 12), x, 0.872, z, 0.3), '#b9bec8'));
      bits.push(tint(mv(new THREE.CapsuleGeometry(0.0022, 0.014, 3, 8), x, 0.882, z + (k % 2 ? 0.003 : -0.003), k % 2 ? 0.5 : -0.3), k === 1 ? '#ff3b30' : '#e9ecf1'));
    }
    for (let k = 0; k < 6; k++) bits.push(tint(mv(new THREE.CylinderGeometry(0.0045, 0.0045, 0.004, 6), sx * 0.255, 0.875 - k * 0.0165, 0.62 + k * 0.058, 0.28), '#8b919c'));
    // padded knee / elbow rolls with stitching along the rim, cable loom, air duct
    bits.push(tint(mv(new THREE.CapsuleGeometry(0.02, 0.72, 6, 14), sx * 0.315, 0.795, 0.2, Math.PI / 2), '#24262c'));
    for (let k = 0; k < 16; k++) bits.push(tint(mv(new THREE.BoxGeometry(0.002, 0.002, 0.016), sx * 0.3, 0.8135, -0.12 + k * 0.042), A === '#ffffff' ? P : A));
    bits.push(tint(mv(new THREE.TorusGeometry(0.045, 0.005, 6, 18, Math.PI), sx * 0.24, 0.79, 0.52, 0, Math.PI / 2 + sx * 0.4), '#111216'));
  }
  // fire extinguisher and master switch: red ring with an E, blue lightning triangle on the cowl edge
  group.add(new THREE.Mesh(smooth(bits), small));
  const labels = print(256, 128, (c) => {
    c.fillStyle = '#14151a'; c.fillRect(0, 0, 256, 128);
    c.strokeStyle = '#ff3b30'; c.lineWidth = 9; c.beginPath(); c.arc(64, 64, 42, 0, 7); c.stroke(); c.fillStyle = '#ffffff'; c.font = '900 58px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('E', 64, 68);
    c.fillStyle = '#2b7bff'; c.beginPath(); c.moveTo(192, 18); c.lineTo(242, 108); c.lineTo(142, 108); c.fill(); c.fillStyle = '#ffffff'; c.beginPath(); c.moveTo(200, 42); c.lineTo(176, 76); c.lineTo(190, 76); c.lineTo(182, 102); c.lineTo(210, 66); c.lineTo(195, 66); c.fill();
  });
  group.add(put(new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.035), labels), -0.19, 0.868, 0.66, -Math.PI / 2 + 0.28, 0, Math.PI));
  // nose: the team's name, a centre stripe and the camera pod, running away from the driver
  const nosePrint = print(256, 512, (c, w, h) => {
    c.fillStyle = P; c.fillRect(0, 0, w, h); c.fillStyle = A; c.fillRect(w / 2 - 34, 0, 10, h); c.fillRect(w / 2 + 24, 0, 10, h);
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(w / 2, 150, 58, 0, 7); c.fill(); c.fillStyle = '#101216'; c.font = '900 72px "Arial Black", Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(team.num || 1), w / 2, 156);
  }, { roughness: 0.35, metalness: 0.15 });
  group.add(put(new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.32), nosePrint), 0, 0.861, 0.8, -Math.PI / 2 + 0.28, 0, Math.PI));
  // the inside of the tub: floor, walls and the driver's legs under the dash
  for (const sx of [-1, 1]) group.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.62, 1.5), carbonMat), sx * 0.36, 0.47, 0.25));
  group.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.03, 1.5), dark), 0, 0.2, 0.25), put(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.6, 0.03), dark), 0, 0.47, 0.98));
  const legs = [];
  for (const sx of [-1, 1]) {
    limb(legs, [sx * 0.12, 0.4, -0.15], [sx * 0.15, 0.56, 0.36], 0.095, 0.072, suitA, 20);
    limb(legs, [sx * 0.15, 0.56, 0.36], [sx * 0.12, 0.42, 0.95], 0.07, 0.05, suitA, 20);
    const band = new THREE.TorusGeometry(0.077, 0.006, 6, 26); band.rotateX(0.3); band.translate(sx * 0.148, 0.545, 0.31); legs.push(tint(band, suitB));
  }
  group.add(new THREE.Mesh(smooth(legs), suit));
  // pitot tube on the nose, far ahead
  group.add(put(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 6), alu), 0, 0.47, 2.0));
  group.add(put(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.08, 6), alu), 0, 0.56, 2.04, Math.PI / 2));

  // ------------------------------------------------------------------ live displays
  function drawLeds(car) {
    const n = Math.round(Math.max(0, Math.min(1, car.rpmNorm)) * 15);
    const flash = car.rpmNorm > 0.97 && Math.floor(performance.now() / 90) % 2 === 0;
    const key = `${n}|${flash ? 1 : 0}|${car.yellowHere ? 1 : 0}|${car.blue ? 1 : 0}`;
    if (key === leds.last) return;
    leds.last = key;
    const c = leds.ctx; c.clearRect(0, 0, 512, 48); c.fillStyle = '#0a0b0e'; c.fillRect(0, 0, 512, 48);
    for (let i = 0; i < 15; i++) {
      const on = flash || i < n;
      c.fillStyle = !on ? '#1a1d24' : i < 5 ? '#2bd96a' : i < 10 ? '#ff3b30' : '#4d8cff';
      c.beginPath(); c.arc(76 + i * 24, 24, 9, 0, Math.PI * 2); c.fill();
      if (on) { c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.arc(73 + i * 24, 20, 3, 0, Math.PI * 2); c.fill(); }
    }
    // flag LEDs at both ends
    c.fillStyle = car.yellowHere ? '#ffd21f' : '#2a2a16'; c.fillRect(8, 10, 40, 28);
    c.fillStyle = car.blue ? '#3d8bff' : '#161a2a'; c.fillRect(464, 10, 40, 28);
    leds.tex.needsUpdate = true;
  }
  const fmt = (t) => (!isFinite(t) || t <= 0 ? '--:--.---' : `${Math.floor(t / 60)}:${(t % 60).toFixed(3).padStart(6, '0')}`);
  function drawDash(car) {
    const gear = car.gear < 0 ? 'R' : car.gear === 0 ? 'N' : String(car.gear);
    const kmh = Math.round(car.speed * 3.6);
    const tF = Math.round(car.tyres ? car.tyres.tempF : 0), tR = Math.round(car.tyres ? car.tyres.tempR : 0);
    const key = `${gear}|${kmh}|${car.drsAvail ? 1 : 0}${car.drs > 0.5 ? 1 : 0}|${car.limiter ? 1 : 0}|${car.pos}|${car.lapsDone}|${Math.round(car.lastLap * 10)}|${Math.round(car.bestLap * 10)}|${tF}|${tR}|${car.penalty || 0}`;
    if (key === dash.last) return;
    dash.last = key;
    const c = dash.ctx, w = 512, h = 224;
    c.fillStyle = '#05060a'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#1e222c'; c.lineWidth = 2; c.strokeRect(1, 1, w - 2, h - 2);
    c.textBaseline = 'middle';
    // left column: position, lap, last / best
    c.textAlign = 'left'; c.fillStyle = '#9aa3b2'; c.font = '700 20px Arial, sans-serif';
    c.fillText('POS', 16, 26); c.fillText('LAP', 16, 74);
    c.fillStyle = '#ffffff'; c.font = '900 40px Arial, sans-serif';
    c.fillText(car.pos ? `P${car.pos}` : '--', 60, 26); c.fillText(String((car.lapsDone || 0) + 1), 60, 74);
    c.fillStyle = '#9aa3b2'; c.font = '700 18px Arial, sans-serif'; c.fillText('LAST', 16, 122); c.fillText('BEST', 16, 160);
    c.fillStyle = '#e8ecf4'; c.font = '700 24px "Courier New", monospace'; c.fillText(fmt(car.lastLap), 72, 122);
    c.fillStyle = '#c34bff'; c.fillText(fmt(car.bestLap), 72, 160);
    // centre: gear
    c.textAlign = 'center'; c.fillStyle = car.rpmNorm > 0.97 ? '#ff3b30' : '#ffffff'; c.font = '900 150px Arial, sans-serif';
    c.fillText(gear, 256, 100);
    // right column: speed, DRS, tyre temps
    c.textAlign = 'right'; c.fillStyle = '#ffffff'; c.font = '900 64px Arial, sans-serif'; c.fillText(String(kmh), 496, 40);
    c.fillStyle = '#9aa3b2'; c.font = '700 18px Arial, sans-serif'; c.fillText('KM/H', 496, 80);
    const drsCol = car.drs > 0.5 ? '#2bd96a' : car.drsAvail ? '#ffd21f' : '#2a2e38';
    c.fillStyle = drsCol; c.fillRect(392, 100, 104, 30); c.fillStyle = car.drsAvail || car.drs > 0.5 ? '#05060a' : '#6b7280'; c.font = '900 20px Arial, sans-serif'; c.textAlign = 'center'; c.fillText('DRS', 444, 115);
    c.textAlign = 'right'; c.fillStyle = '#9aa3b2'; c.font = '700 16px Arial, sans-serif'; c.fillText(`TYRE F ${tF}°  R ${tR}°`, 496, 150);
    const bar = (x, v) => { c.fillStyle = '#1e222c'; c.fillRect(x, 160, 100, 10); c.fillStyle = v < 70 ? '#3d8bff' : v > 110 ? '#ff3b30' : '#2bd96a'; c.fillRect(x, 160, Math.max(4, Math.min(100, v - 40)), 10); };
    bar(290, tF); bar(396, tR);
    // bottom banner: limiter / penalty / brake balance
    c.textAlign = 'left'; c.font = '700 20px Arial, sans-serif';
    if (car.limiter) { c.fillStyle = '#ffd21f'; c.fillRect(0, 190, w, 34); c.fillStyle = '#05060a'; c.textAlign = 'center'; c.fillText('PIT LIMITER  80 km/h', 256, 207); }
    else if (car.penalty) { c.fillStyle = '#ff3b30'; c.fillRect(0, 190, w, 34); c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.fillText(`PENALTY  +${car.penalty}s`, 256, 207); }
    else { c.fillStyle = '#9aa3b2'; c.fillText('BBAL 56.0', 16, 207); c.textAlign = 'right'; c.fillText('ENG 3   DIFF 5   STRAT 2', 496, 207); }
    dash.tex.needsUpdate = true;
  }

  return {
    group,
    /** Per-frame: wheel angle, displays. */
    update(car) {
      // the hands follow the wheel smoothly and tremble a little with speed and kerbs
      const v = Math.min(1, car.speed / 90), t = performance.now() / 1000;
      this.turn = (this.turn || 0) + (car.steer - (this.turn || 0)) * 0.35;
      const buzz = (car.surface === 'asphalt' ? 0.0012 : 0.006) * v;
      wheel.position.y = 0.79 + Math.sin(t * 71) * buzz * 0.35;
      rim.rotation.z = -this.turn * 1.3 + Math.sin(t * 57) * buzz;   // steer right = wheel turns clockwise as the driver sees it
      // the dash is a canvas texture: redrawing and re-uploading it every frame cost more than the whole
      // cockpit model. 12 updates a second read the same; the shift lights stay per frame (they change rarely).
      const now = performance.now();
      if (now - dash.at >= 80) { dash.at = now; drawDash(car); }
      drawLeds(car);
    },
    /** Live mirror image (render target texture, viewed from behind the driver); null restores the plain glass. */
    setMirrorTexture(tex) {
      if (tex) { tex.repeat.set(-1, 1); tex.offset.set(1, 0); }   // a mirror flips left and right
      // one live and one plain material, swapped on every camera change
      if (tex && !mirrorLive) mirrorLive = own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      if (tex) mirrorLive.map = tex;
      else if (!mirrorPlain) mirrorPlain = own(new THREE.MeshStandardMaterial({ color: '#4a5666', roughness: 0.12, metalness: 1.0, envMapIntensity: 0.8 }));
      mirrorGlass.forEach((g) => { g.material = tex ? mirrorLive : mirrorPlain; });
    },
    dispose() {
      disposables.forEach((m) => m.dispose());
      group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    },
  };
}

/** The kart from the driver's eyes: small wheel with a lap display, gloves and arms, knees, front fairing. Eyes at (0, 0.76, -0.12). */
export function createKartCockpit(team, { carbonMat, suit: suitCol = null }) {
  const P = team.color, A = team.accent, group = new THREE.Group(), disposables = [];
  const own = (m) => { disposables.push(m); return m; };
  const cloth = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
  const plastic = own(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, clearcoat: 0.6 }));
  const gloveCol = A === '#ffffff' || A === '#f4f4f4' ? P : A, suitA = suitCol ? shade(suitCol, -0.1) : shade(P, -0.35), suitB = suitCol ? shade(suitCol, 0.25) : A;
  // wheel: flat-bottomed ring with three spokes, tilted towards the driver
  const column = new THREE.Group(); column.position.set(0, 0.54, 0.32); column.rotation.set(Math.PI + 0.62, 0, Math.PI); group.add(column);
  const rim = new THREE.Group(); column.add(rim);
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, k) => { const a = (k / 28) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * 0.155, Math.max(-0.118, Math.sin(a) * 0.15), 0); }), true);
  const parts = [tint(new THREE.TubeGeometry(curve, 72, 0.0155, 12, true), '#1c1d22')];
  for (const a of [0, Math.PI, -Math.PI / 2]) parts.push(tint(mv(new THREE.BoxGeometry(0.115, 0.026, 0.006), Math.cos(a) * 0.09, Math.sin(a) * 0.075, -0.008, 0, 0, a), '#c9ced6'));
  parts.push(tint(mv(new THREE.CylinderGeometry(0.036, 0.04, 0.03, 24), 0, 0, -0.014, Math.PI / 2), P));
  for (const y of [0.153]) parts.push(tint(mv(new THREE.CylinderGeometry(0.0165, 0.0165, 0.022, 14), 0, y, 0, 0, 0, Math.PI / 2), A));   // straight-ahead mark
  rim.add(new THREE.Mesh(smooth(parts), plastic));
  // lap display on the hub
  const dc = document.createElement('canvas'); dc.width = 320; dc.height = 192;
  const tex = own(new THREE.CanvasTexture(dc)); tex.colorSpace = THREE.SRGBColorSpace;
  rim.add(put(new THREE.Mesh(rounded(0.118, 0.076, 0.022, 0.01), carbonMat), 0, 0.042, 0.004));
  rim.add(put(new THREE.Mesh(new THREE.PlaneGeometry(0.104, 0.0624), own(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }))), 0, 0.042, 0.0225));
  // gloves and arms
  const hands = [];
  for (const sx of [-1, 1]) {
    const X = (x) => sx * x, y0 = 0.015;
    const back = new THREE.SphereGeometry(0.036, 20, 14); back.scale(0.75, 1.3, 0.95); back.translate(X(0.182), y0, 0.022); hands.push(tint(back, gloveCol));
    for (let f = 0; f < 4; f++) {
      const y = y0 + 0.04 - f * 0.021, t = 0.0098;
      limb(hands, [X(0.186), y, 0.046], [X(0.16), y, 0.05], t, t * 0.97, gloveCol, 12); limb(hands, [X(0.16), y, 0.05], [X(0.134), y, 0.03], t * 0.97, t * 0.88, shade(gloveCol, -0.12), 12);
    }
    limb(hands, [X(0.176), y0 + 0.035, 0.026], [X(0.142), y0 + 0.07, 0.026], 0.0125, 0.0095, gloveCol, 12);
    limb(hands, [X(0.188), y0 - 0.035, 0.03], [X(0.2), y0 - 0.075, 0.07], 0.03, 0.035, '#1b1c21', 18);
    limb(hands, [X(0.2), y0 - 0.075, 0.07], [X(0.27), y0 - 0.24, 0.36], 0.036, 0.052, suitA, 20);
  }
  rim.add(new THREE.Mesh(smooth(hands), cloth));
  // legs in the race suit, reaching for the pedals; steering column (bodywork and fairing are the kart model's own)
  const body = [];
  for (const sx of [-1, 1]) {
    limb(body, [sx * 0.15, 0.24, 0.02], [sx * 0.2, 0.38, 0.4], 0.085, 0.066, suitA, 20);
    limb(body, [sx * 0.2, 0.38, 0.4], [sx * 0.17, 0.17, 0.78], 0.064, 0.045, suitA, 20);
    limb(body, [sx * 0.17, 0.17, 0.78], [sx * 0.17, 0.2, 0.9], 0.043, 0.036, '#17181c', 14);
    const band = new THREE.TorusGeometry(0.0685, 0.006, 6, 26); band.rotateX(0.3); band.translate(sx * 0.2, 0.368, 0.37); body.push(tint(band, suitB));
  }
  limb(body, [0, 0.43, 0.4], [0, 0.2, 0.66], 0.012, 0.012, '#aeb4bd', 10);
  group.add(new THREE.Mesh(smooth(body), cloth));
  let last = '', at = 0, turn = 0;
  const time = (t) => (!isFinite(t) || t <= 0 ? '--.--' : `${t >= 60 ? `${Math.floor(t / 60)}:` : ''}${(t % 60).toFixed(2).padStart(5, '0')}`);
  return {
    group,
    update(car) {
      const v = Math.min(1, car.speed / 36), t = performance.now() / 1000, buzz = (car.surface === 'asphalt' ? 0.003 : 0.012) * v;
      turn += (car.steer - turn) * 0.35;
      rim.rotation.z = -turn * 1.1 + Math.sin(t * 61) * buzz;
      if (t - at < 0.1) return;
      at = t;
      const kmh = String(Math.round(car.speed * 3.6)), rev = Math.round(Math.max(0, Math.min(1, car.rpmNorm)) * 12), key = `${kmh}|${rev}|${car.lapsDone}|${car.lastLap}|${car.bestLap}|${car.pos}`;
      if (key === last) return;
      last = key;
      const d = dc.getContext('2d'); d.fillStyle = '#c9d6c0'; d.fillRect(0, 0, 320, 192);
      for (let k = 0; k < 12; k++) { d.fillStyle = k < rev ? (k > 9 ? '#e0261c' : '#1f9d4d') : '#9fae97'; d.fillRect(10 + k * 25.2, 8, 21, 14); }
      d.fillStyle = '#10140f'; d.textBaseline = 'middle'; d.textAlign = 'right'; d.font = '900 78px Arial'; d.fillText(kmh, 214, 72); d.font = '700 20px Arial'; d.textAlign = 'left'; d.fillText('km/h', 224, 92); d.fillText(`P${car.pos || '-'}   L${(car.lapsDone || 0) + 1}`, 224, 54);
      d.font = '700 22px Arial'; d.fillText('LAST', 12, 134); d.fillText('BEST', 12, 168); d.font = '900 30px "Courier New", monospace'; d.fillText(time(car.lastLap), 90, 134); d.fillText(time(car.bestLap), 90, 168);
      tex.needsUpdate = true;
    },
    setMirrorTexture() {},   // karts have no mirrors
    dispose() { disposables.forEach((m) => m.dispose()); group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); },
  };
}
