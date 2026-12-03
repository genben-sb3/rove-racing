// Procedural open-wheel car: merged vertex-coloured body, animated wheels,
// livery decals (numbers + original emblems), driver helmet, steering wheel.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { drawEmblemShape, shade } from './emblems.js';

const CARBON = '#15161a';
const METAL = '#8b919b';

let bodyMat, carbonMat, wheelMat, shadowTex, haloMat;
const wheelGeoCache = {};

function sharedMaterials() {
  if (!bodyMat) {
    bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.35 });
    wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 });
    haloMat = new THREE.MeshStandardMaterial({ color: '#202228', roughness: 0.4, metalness: 0.6 });
    carbonMat = new THREE.MeshStandardMaterial({ color: CARBON, roughness: 0.5, metalness: 0.3 });
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,0.7)'); g.addColorStop(0.6, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
  }
}

class PartBuilder {
  constructor() { this.geos = []; }
  paint(g, color) {
    const col = new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.geos.push(g);
  }
  place(g, x, y, z, rx = 0, ry = 0, rz = 0) {
    if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    return g;
  }
  box(w, h, l, x, y, z, color, rx, ry, rz) { this.paint(this.place(new THREE.BoxGeometry(w, h, l), x, y, z, rx, ry, rz), color); }
  /** Box that tapers from (w0,h0) at the rear to (w1,h1) at the front. */
  tbox(w0, h0, w1, h1, len, x, y, z, color) {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getZ(i) + 0.5;
      p.setXYZ(i, p.getX(i) * (w0 + (w1 - w0) * t), p.getY(i) * (h0 + (h1 - h0) * t), p.getZ(i) * len);
    }
    g.computeVertexNormals();
    this.paint(this.place(g, x, y, z), color);
  }
  /** Cone/cylinder along z, rTop at the front (+z). */
  cone(rTop, rBot, len, x, y, z, color, sy = 1) {
    const g = new THREE.CylinderGeometry(rTop, rBot, len, 16);
    g.rotateX(Math.PI / 2);
    g.scale(1, sy, 1);
    this.paint(this.place(g, x, y, z), color);
  }
  sphere(r, x, y, z, color, sx = 1, sy = 1, sz = 1) {
    const g = new THREE.SphereGeometry(r, 14, 10);
    g.scale(sx, sy, sz);
    this.paint(this.place(g, x, y, z), color);
  }
  build() { const m = mergeGeometries(this.geos, false); this.geos.forEach((g) => g.dispose()); return m; }
}

function wheelGeometry(kind, stripe) {
  const key = kind + stripe;
  if (wheelGeoCache[key]) return wheelGeoCache[key];
  const R = kind === 'front' ? 0.33 : 0.36;
  const W = kind === 'front' ? 0.4 : 0.5;
  const b = new PartBuilder();
  const tyre = new THREE.CylinderGeometry(R, R, W, 24);
  tyre.rotateZ(Math.PI / 2);
  b.paint(tyre, '#121214');
  for (const sgn of [-1, 1]) {
    const ring = new THREE.CylinderGeometry(R * 0.93, R * 0.93, 0.01, 24, 1, true);
    const ring2 = new THREE.RingGeometry(R * 0.72, R * 0.86, 24);
    ring2.rotateY(sgn * Math.PI / 2);
    ring2.translate(sgn * (W / 2 + 0.004), 0, 0);
    b.paint(ring2, stripe);
    ring.dispose();
    const rim = new THREE.CylinderGeometry(R * 0.62, R * 0.62, W * 0.96, 18);
    rim.rotateZ(Math.PI / 2);
    if (sgn === 1) b.paint(rim, '#2d3037'); else rim.dispose();
  }
  for (let k = 0; k < 3; k++) b.box(W * 1.0, R * 1.18, R * 0.13, 0, 0, 0, METAL, (k * Math.PI) / 3);
  const geo = b.build();
  wheelGeoCache[key] = { geo, R, W };
  return wheelGeoCache[key];
}

function decalTexture(draw, w = 128, h = 128) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export function createCarModel(team, num, { isPlayer = false } = {}) {
  sharedMaterials();
  const P = team.color, A = team.accent, D = shade(team.color, -0.45);
  const b = new PartBuilder();

  // floor / diffuser / crash structure
  b.box(1.5, 0.05, 3.9, 0, 0.13, -0.1, CARBON);
  b.box(1.1, 0.12, 0.8, 0, 0.18, -2.25, CARBON, -0.18);
  b.box(0.3, 0.2, 0.7, 0, 0.36, -2.3, CARBON);
  // tub, nose, sidepods
  b.tbox(0.72, 0.56, 0.5, 0.38, 2.6, 0, 0.42, 0.25, P);
  b.cone(0.07, 0.21, 1.7, 0, 0.3, 1.95, P, 0.78);
  b.cone(0.075, 0.075, 0.12, 0, 0.3, 2.78, A, 0.78);
  b.box(0.3, 0.05, 1.1, 0, 0.62, 1.85, A);                 // nose stripe
  for (const s of [-1, 1]) {
    b.tbox(0.3, 0.26, 0.6, 0.5, 2.1, s * 0.6, 0.36, -0.3, P);
    b.box(0.5, 0.3, 0.04, s * 0.6, 0.39, 0.77, CARBON);       // inlet
    b.box(0.04, 0.08, 1.1, s * 0.82, 0.22, -0.2, A);         // pod accent
    b.box(0.03, 0.1, 0.18, s * 0.5, 0.78, 0.5, CARBON);      // mirror stalk
    b.box(0.16, 0.08, 0.06, s * 0.56, 0.84, 0.5, A);         // mirror
  }
  // engine cover, airbox, fin
  b.tbox(0.18, 0.2, 0.5, 0.42, 2.3, 0, 0.62, -1.15, P);
  b.box(0.36, 0.4, 0.5, 0, 0.93, -0.38, P);
  b.box(0.26, 0.26, 0.04, 0, 0.96, -0.12, CARBON);
  b.box(0.035, 0.36, 1.5, 0, 0.82, -1.5, A);
  // cockpit rim + driver torso
  b.box(0.5, 0.05, 0.95, 0, 0.7, 0.02, CARBON);
  b.box(0.34, 0.16, 0.22, 0, 0.7, -0.14, D);
  // front wing pylons stay on the nose; the two wing halves are separate (they can break off)
  for (const s of [-1, 1]) b.box(0.07, 0.14, 0.1, s * 0.14, 0.18, 2.3, CARBON);
  const wingHalf = (s) => {
    const w = new PartBuilder();
    w.box(1.0, 0.04, 0.55, s * 0.5, 0.1, 2.58, CARBON);
    w.box(0.97, 0.035, 0.36, s * 0.485, 0.2, 2.52, A, -0.18);
    w.box(0.95, 0.03, 0.2, s * 0.475, 0.29, 2.44, P, -0.3);
    w.box(0.04, 0.3, 0.85, s * 1.0, 0.2, 2.5, P);
    return w.build();
  };
  // rear wing: main plane + endplates + pylon; the DRS flap is a separate hinged part
  const rw = new PartBuilder();
  rw.box(1.1, 0.05, 0.5, 0, 0.98, -2.45, CARBON);
  rw.box(0.08, 0.5, 0.22, 0, 0.74, -2.4, CARBON);
  for (const s of [-1, 1]) rw.box(0.04, 0.58, 0.85, s * 0.57, 0.86, -2.46, P);
  const flap = new PartBuilder();
  flap.box(1.1, 0.04, 0.34, 0, 0, -0.17, A, 0.22);   // hinge at the leading edge
  // suspension
  for (const s of [-1, 1]) {
    b.box(0.6, 0.025, 0.035, s * 0.55, 0.27, 1.66, METAL, 0, 0, s * 0.18);
    b.box(0.6, 0.025, 0.035, s * 0.55, 0.17, 1.5, METAL, 0, 0, -s * 0.12);
    b.box(0.6, 0.025, 0.04, s * 0.55, 0.3, -1.76, METAL, 0, 0, s * 0.2);
    b.box(0.6, 0.025, 0.04, s * 0.55, 0.2, -1.6, METAL, 0, 0, -s * 0.14);
  }
  const bodyGeo = b.build();

  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  visual.add(body);
  const partGeos = { wingL: wingHalf(1), wingR: wingHalf(-1), rear: rw.build(), flap: flap.build() };
  const parts = {};
  for (const k of ['wingL', 'wingR', 'rear']) {
    parts[k] = new THREE.Mesh(partGeos[k], bodyMat);
    parts[k].castShadow = true;
    visual.add(parts[k]);
  }
  const flapPivot = new THREE.Group();
  flapPivot.position.set(0, 1.13, -2.35);
  const flapMesh = new THREE.Mesh(partGeos.flap, bodyMat);
  flapMesh.castShadow = true;
  flapPivot.add(flapMesh);
  parts.rear.add(flapPivot);

  // halo
  const haloGroup = new THREE.Group();
  const arc = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.022, 8, 18, Math.PI), haloMat);
  arc.rotation.y = Math.PI / 2;
  arc.scale.set(1, 1, 1.25);
  arc.position.set(0, 0.7, -0.02);
  const strut = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.034, 0.5), haloMat);
  strut.position.set(0, 0.96, 0.4);
  strut.rotation.x = 0.55;
  const strut2 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.22, 0.035), haloMat);
  strut2.position.set(0, 0.83, 0.58);
  haloGroup.add(arc, strut, strut2);
  visual.add(haloGroup);

  // helmet
  const helmet = new THREE.Group();
  const hm = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ color: A === '#ffffff' || A === '#f4f4f4' ? P : A, roughness: 0.25, metalness: 0.3 }));
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.152, 16, 8, -0.9, 1.8, 1.1, 0.5), new THREE.MeshStandardMaterial({ color: '#0a0a0c', roughness: 0.1, metalness: 0.8 }));
  visor.rotation.y = Math.PI / 2 - 0.0;
  visor.rotation.y = 0;
  helmet.add(hm);
  helmet.position.set(0, 0.84, -0.06);
  helmet.scale.set(1, 1.05, 1.15);
  const visorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: '#08090b', roughness: 0.1, metalness: 0.9 }));
  visorMesh.position.set(0, 0.015, 0.12);
  helmet.add(visorMesh);
  visual.add(helmet);

  // steering wheel
  const steerGroup = new THREE.Group();
  steerGroup.position.set(0, 0.7, 0.44);
  steerGroup.rotation.x = -1.0;
  const swInner = new THREE.Group();
  swInner.add(new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.11, 0.025), carbonMat));
  for (const s of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.14, 0.04), new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.9 }));
    grip.position.x = s * 0.15; swInner.add(grip);
  }
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.005), new THREE.MeshBasicMaterial({ color: P }));
  screen.position.z = 0.015; swInner.add(screen);
  steerGroup.add(swInner);
  visual.add(steerGroup);

  // ---- cockpit view details (player only, shown only from the driver's eyes)
  const cockpitGroup = new THREE.Group();
  cockpitGroup.visible = false;
  let dash = null;
  if (isPlayer) {
    const dark = new THREE.MeshStandardMaterial({ color: '#1a1c22', roughness: 0.75, metalness: 0.2 });
    const rubber = new THREE.MeshStandardMaterial({ color: '#2a2c32', roughness: 0.95 });
    const glove = new THREE.MeshStandardMaterial({ color: A === '#ffffff' || A === '#f4f4f4' ? P : A, roughness: 0.85 });
    // the simple wheel of the exterior model makes way for a detailed one
    swInner.visible = false;
    // the real wheel sits at chest height, well above the chassis top the eye looks over
    // face (local +z) turned towards the driver's eyes at (0, 0.93, -0.12)
    const wheel = new THREE.Group();
    wheel.position.set(0, 0.84, 0.4);
    wheel.rotation.set(Math.PI + 0.17, 0, Math.PI);
    const rim = new THREE.Group();
    const bar = (w, h, d, x, y, z, mat, rz = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.z = rz; rim.add(m); return m; };
    bar(0.26, 0.05, 0.04, 0, 0.1, 0, rubber);                 // top rim
    bar(0.05, 0.22, 0.045, -0.17, 0.0, 0, rubber, 0.08);       // left grip
    bar(0.05, 0.22, 0.045, 0.17, 0.0, 0, rubber, -0.08);       // right grip
    bar(0.18, 0.04, 0.04, 0, -0.115, 0, rubber);               // bottom bar
    bar(0.3, 0.17, 0.03, 0, 0.0, -0.012, carbonMat);           // carbon body
    // display: dynamic canvas (gear, speed, rev LEDs, lap)
    const dc = document.createElement('canvas'); dc.width = 256; dc.height = 112;
    const dtex = new THREE.CanvasTexture(dc); dtex.colorSpace = THREE.SRGBColorSpace;
    const display = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.07), new THREE.MeshBasicMaterial({ map: dtex, toneMapped: false }));
    display.position.set(0, 0.02, 0.016); rim.add(display);
    dash = { canvas: dc, ctx: dc.getContext('2d'), tex: dtex, last: '' };
    // buttons and rotaries
    const btnCols = ['#ff3b30', '#39e07a', '#3d8bff', '#ffd21f', '#ff9a3c', '#f2f4f8'];
    btnCols.forEach((c, i) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 10), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
      b.rotation.x = Math.PI / 2; b.position.set((i % 3 - 1) * 0.04 + (i < 3 ? -0.09 : 0.09), i < 3 ? -0.045 : -0.045, 0.02); rim.add(b);
    });
    for (const sx of [-1, 1]) {
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 14), new THREE.MeshStandardMaterial({ color: '#c3c7cf', roughness: 0.4, metalness: 0.7 }));
      k.rotation.x = Math.PI / 2; k.position.set(sx * 0.055, -0.085, 0.02); rim.add(k);
      // paddles behind the rim
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.035, 0.008), carbonMat);
      pad.position.set(sx * 0.1, -0.03, -0.04); rim.add(pad);
      // gloved hands on the grips, thumbs over the rim
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.07), glove);
      hand.position.set(sx * 0.17, 0.0, 0.035); rim.add(hand);
      const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.03), glove);
      thumb.position.set(sx * 0.135, 0.045, 0.045); rim.add(thumb);
    }
    wheel.add(rim);
    cockpitGroup.add(wheel);
    // dash cowling in front of the wheel and the padded cockpit opening around the helmet
    const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.1, 0.42), carbonMat);
    cowl.position.set(0, 0.8, 0.74); cowl.rotation.x = 0.28; cockpitGroup.add(cowl);
    const cowlTop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.3), bodyMat);
    cowlTop.position.set(0, 0.855, 0.76); cowlTop.rotation.x = 0.28; cockpitGroup.add(cowlTop);
    for (const sx of [-1, 1]) {
      // mirrors large enough to be useful from inside
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.05), dark);
      mir.position.set(sx * 0.6, 0.9, 0.6); mir.rotation.y = sx * 0.35; cockpitGroup.add(mir);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.07), new THREE.MeshStandardMaterial({ color: '#8fa0b8', roughness: 0.05, metalness: 1.0 }));
      glass.position.set(sx * 0.6 + sx * 0.0, 0.9, 0.574); glass.rotation.y = sx * 0.35 + Math.PI; mir.add(glass); glass.position.set(0, 0, -0.026); glass.rotation.set(0, Math.PI, 0);
    }
    // halo: the central pillar as the driver sees it (the ring itself passes over the camera)
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.3, 0.05), haloMat);
    pillar.position.set(0, 1.0, 0.56); pillar.rotation.x = 0.5; cockpitGroup.add(pillar);
    cockpitGroup.userData.wheel = rim;
    visual.add(cockpitGroup);
  }

  /** Steering-wheel display (cockpit view): gear, speed, rev LEDs, DRS / limiter flags. */
  function drawDash(car) {
    const d = dash; if (!d) return;
    const gear = car.gear < 0 ? 'R' : car.gear === 0 ? 'N' : String(car.gear);
    const kmh = Math.round(car.speed * 3.6);
    const leds = Math.round(Math.max(0, Math.min(1, car.rpmNorm)) * 15);
    const key = `${gear}|${kmh}|${leds}|${car.drs > 0.5 ? 1 : 0}|${car.limiter ? 1 : 0}`;
    if (key === d.last) return;
    d.last = key;
    const c = d.ctx, w = d.canvas.width, h = d.canvas.height;
    c.fillStyle = '#07080b'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 15; i++) {
      c.fillStyle = i < leds ? (i < 5 ? '#39e07a' : i < 10 ? '#ff3b30' : '#3d8bff') : '#1c1f26';
      c.beginPath(); c.arc(14 + i * 16.4, 14, 6, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#ffffff'; c.font = '900 64px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(gear, 52, 68);
    c.font = '700 34px Arial, sans-serif'; c.textAlign = 'right';
    c.fillText(String(kmh), 232, 60);
    c.font = '600 16px Arial, sans-serif'; c.fillStyle = '#9aa3b2'; c.fillText('KM/H', 232, 88);
    c.textAlign = 'left'; c.font = '700 16px Arial, sans-serif';
    if (car.drs > 0.5) { c.fillStyle = '#39e07a'; c.fillText('DRS', 92, 88); }
    if (car.limiter) { c.fillStyle = '#ffd21f'; c.fillText('LIMITER', 92, 88 + (car.drs > 0.5 ? -18 : 0)); }
    d.tex.needsUpdate = true;
  }

  // wheels
  const wheels = [];
  const stripe = '#ffd21f';
  const defs = [
    ['front', 0.82, 1.6, true], ['front', -0.82, 1.6, true],
    ['rear', 0.8, -1.75, false], ['rear', -0.8, -1.75, false],
  ];
  for (const [kind, x, z, front] of defs) {
    const { geo, R } = wheelGeometry(kind, stripe);
    const pivot = new THREE.Group();
    pivot.position.set(x, R, z);
    const spin = new THREE.Group();
    const mesh = new THREE.Mesh(geo, wheelMat);
    mesh.castShadow = true;
    spin.add(mesh);
    pivot.add(spin);
    visual.add(pivot);
    wheels.push({ pivot, spin, R, front, x, z });
  }

  // decals
  const numTex = decalTexture((ctx, w, h) => {
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#101216';
    ctx.font = `900 ${num > 9 ? 62 : 78}px "Arial Black", Arial, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(num), w / 2, h / 2 + 4);
  });
  const logoTex = decalTexture((ctx, w, h) => {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2); ctx.fill();
    const layer = document.createElement('canvas'); layer.width = w; layer.height = h;
    const lc = layer.getContext('2d');
    lc.fillStyle = P;
    drawEmblemShape(lc, team.emblem, w / 2, h / 2, w * 0.32);
    ctx.drawImage(layer, 0, 0);
  });
  const decalMat = (tex) => new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false });
  const numMat = decalMat(numTex), logoMat = decalMat(logoTex);
  const plane = (mat, size, x, y, z, ry, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0, 'YXZ');
    visual.add(m);
  };
  plane(numMat, 0.34, 0, 0.455, 1.55, 0, -Math.PI / 2);
  for (const s of [-1, 1]) {
    plane(numMat, 0.36, s * 0.842, 0.4, 0.15, s * Math.PI / 2);
    plane(logoMat, 0.34, s * 0.795, 0.38, -0.72, s * Math.PI / 2);
  }
  // engine cover top logo
  plane(logoMat, 0.26, 0, 0.84, -0.7, 0, -Math.PI / 2 + 0.08);

  // soft blob shadow
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.6), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, opacity: 0.8 }));
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.03;
  root.add(blob);

  let cockpit = false;
  const api = {
    root, visual, isPlayer,
    setCockpit(on) {
      cockpit = on;
      helmet.visible = !on;
      haloGroup.visible = !on;
      cockpitGroup.visible = on && isPlayer;
      if (isPlayer) swInner.visible = !on;
    },
    /** Sync mesh with the physics car. */
    update(car, dt, time) {
      root.position.set(car.x, 0, car.z);
      root.rotation.y = car.heading;
      const pitch = Math.max(-0.05, Math.min(0.05, -car.accelLong * 0.0013));
      const roll = Math.max(-0.045, Math.min(0.045, -car.accelLat * 0.0011));
      visual.rotation.x += (pitch - visual.rotation.x) * Math.min(1, 10 * dt);
      visual.rotation.z += (roll - visual.rotation.z) * Math.min(1, 10 * dt);
      const rough = car.surface === 'curb' ? 0.012 : car.surface === 'grass' || car.surface === 'gravel' ? 0.02 : 0;
      visual.position.y = rough * Math.sin(time * 90 + car.num) * Math.min(1, car.speed / 30);
      const steerVis = -car.steer * Math.max(0.12, 0.42 - car.speed * 0.004) + (car.yawRate * 0.02);
      for (const w of wheels) {
        w.spin.rotation.x += (car.vf / w.R) * dt;
        if (w.front) w.pivot.rotation.y = steerVis;
      }
      swInner.rotation.z = -car.steer * 1.3;
      if (cockpit && isPlayer) { cockpitGroup.userData.wheel.rotation.z = car.steer * 1.3; drawDash(car); }
      // DRS flap opens upwards around its leading edge
      flapPivot.rotation.x = -0.62 * (car.drs || 0);
      // damage: lost parts disappear (they fly off as debris), bent / flat wheels
      const dm = car.dmg;
      if (dm) {
        parts.wingL.visible = !dm.lost.wingL;
        parts.wingR.visible = !dm.lost.wingR;
        parts.rear.visible = !dm.lost.rear;
        wheels.forEach((w, i) => {
          w.pivot.visible = !dm.lost['wheel' + i];
          const side = w.x > 0 ? 1 : -1;
          w.pivot.rotation.z = side * 0.22 * dm.susp[i];
          if (!w.front) w.pivot.rotation.y = side * 0.12 * dm.susp[i];
          const flat = dm.punct[i] || 0;
          w.spin.scale.set(1, 1 - 0.14 * flat, 1 - 0.14 * flat);
          w.pivot.position.y = w.R * (1 - 0.14 * flat);
        });
      }
    },
    /** A detached copy of a part for flying debris ('wingL' | 'wingR' | 'rear' | 'wheel0'..'wheel3'). */
    partMesh(part) {
      if (part.startsWith('wheel')) {
        const w = wheels[+part.slice(5)];
        const m = w.spin.children[0].clone();
        const g = new THREE.Group(); g.add(m); m.position.set(0, 0, 0);
        return g;
      }
      const g = new THREE.Group();
      const m = new THREE.Mesh(partGeos[part], bodyMat);
      m.castShadow = true;
      // centre the part on its own origin so it can tumble
      const box = new THREE.Box3().setFromObject(m);
      const c = box.getCenter(new THREE.Vector3());
      m.position.sub(c);
      g.add(m);
      return g;
    },
    dispose() {
      bodyGeo.dispose();
      Object.values(partGeos).forEach((g) => g.dispose());
      numTex.dispose(); logoTex.dispose(); numMat.dispose(); logoMat.dispose();
      root.traverse((o) => { if (o.isMesh && o !== body && !wheels.some((w) => w.spin.children[0] === o)) o.geometry && o.geometry.dispose(); });
    },
  };
  return api;
}
