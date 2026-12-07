// Procedural open-wheel car, built from lofted hulls, extruded aerofoils and tubes: monocoque with nose,
// sidepods with undercut, airbox and shark fin, halo, wishbones, two-element front wing, rear wing with
// DRS flap and endplates, detailed wheels (tyre, rim spokes, brake disc, caliper), driver helmet, steering
// wheel, a per-team livery texture (stripes, sponsors) with clear-coat paint, plus a detailed cockpit view.
// Geometry is shared between all cars; only materials and decals are per team.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { drawEmblemShape, shade } from './emblems.js';

const CARBON = '#15161a';
const SPONSORS = ['VOLTARA', 'KINETIX', 'HELIX', 'ARCLIGHT', 'NORDMARK', 'PARALLAX', 'SOLENNE', 'ZENITH-9'];

let shared = null;   // materials + geometry shared by every car

// ------------------------------------------------------------------ geometry helpers
/**
 * Lofts a smooth hull through cross-sections along z. Section: { z, w, h, y, k } = half width, half
 * height, centre height, squareness (2 = ellipse, 4 = rounded box). Closed ends. UV: u around, v along.
 */
function loft(sections, around = 28, { capStart = true, capEnd = true } = {}) {
  const pos = [], nor = [], uv = [], idx = [];
  const n = sections.length;
  const zMin = sections[0].z, zMax = sections[n - 1].z;
  const superE = (c, k) => Math.sign(c) * Math.pow(Math.abs(c), 2 / k);
  for (let s = 0; s < n; s++) {
    const S = sections[s];
    for (let a = 0; a <= around; a++) {
      const t = (a / around) * Math.PI * 2;
      const cx = superE(Math.cos(t), S.k || 2.6), cy = superE(Math.sin(t), S.k || 2.6);
      pos.push(S.w * cx, S.y + S.h * cy, S.z);
      nor.push(0, 0, 0);
      uv.push(a / around, (S.z - zMin) / (zMax - zMin || 1));
    }
  }
  const row = around + 1;
  for (let s = 0; s < n - 1; s++) for (let a = 0; a < around; a++) {
    const i0 = s * row + a, i1 = i0 + 1, i2 = i0 + row, i3 = i2 + 1;
    idx.push(i0, i2, i1, i1, i2, i3);
  }
  const cap = (S, first) => {
    const c = pos.length / 3;
    pos.push(0, S.y, S.z); nor.push(0, 0, 0); uv.push(0.5, first ? 0 : 1);
    const base = first ? 0 : (n - 1) * row;
    for (let a = 0; a < around; a++) {
      if (first) idx.push(c, base + a, base + a + 1); else idx.push(c, base + a + 1, base + a);
    }
  };
  if (capStart) cap(sections[0], true);
  if (capEnd) cap(sections[n - 1], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Cambered aerofoil shape (chord along +x of the shape, thickness along +y), tip at the origin. */
function aerofoilShape(chord, thick, camber = 0.06) {
  const sh = new THREE.Shape();
  const pts = [];
  const N = 18;
  for (let i = 0; i <= N; i++) { const t = i / N; const x = t * chord; const yc = camber * chord * Math.sin(Math.PI * t) ; const yt = thick * chord * (1 - t) * Math.sqrt(Math.max(0, t)) * 2.2; pts.push([x, yc + yt]); }
  for (let i = N; i >= 0; i--) { const t = i / N; const x = t * chord; const yc = camber * chord * Math.sin(Math.PI * t); const yt = thick * chord * (1 - t) * Math.sqrt(Math.max(0, t)) * 2.2; pts.push([x, yc - yt * 0.45]); }
  sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
  sh.closePath();
  return sh;
}

/** Wing element: aerofoil extruded across x (span), leading edge at z = zLead, pitched nose-up by `aoa`. */
function wingElement(span, chord, thick, aoa, x0, y, zLead, camber = 0.06) {
  const g = new THREE.ExtrudeGeometry(aerofoilShape(chord, thick, camber), { depth: span, bevelEnabled: false, curveSegments: 6 });
  // extrude goes along +z of the shape; rotate so the chord runs along -z (trailing edge behind) and span along x
  g.rotateY(-Math.PI / 2);       // shape x -> -z, extrude z -> x... (x, y, z) -> (z, y, -x)
  g.rotateX(0);
  g.translate(0, 0, 0);
  // after rotateY(-90): point (x,y,z) -> (-z, y, x): span (z) -> -x, chord (x) -> z
  g.scale(-1, 1, -1);            // span -> +x, chord -> -z (trailing edge towards the rear)
  g.rotateX(aoa);
  g.translate(x0, y, zLead);
  g.computeVertexNormals();
  return g;
}

/** Rounded plate (endplate, fence, bargeboard): box with bevelled corners via extruded rounded rect. */
function plate(w, h, t, r = 0.03) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -t / 2);
  return g;
}

/** Thin rod between two points (suspension arms, pushrods). */
function rod(a, b, r = 0.014) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const g = new THREE.CylinderGeometry(r, r, len, 6);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  g.applyQuaternion(q);
  g.translate(va.x, va.y, va.z);
  return g;
}

/** Flat vertex colour on a geometry, so parts with different colours can share one material / draw call. */
function tint(g, color) {
  const c = new THREE.Color(color); const n = g.attributes.position.count; const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); return g;
}
const mv = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); g.translate(x, y, z); return g; };
// extruded shapes are non-indexed, lofts / primitives are indexed: unify before merging
const merged = (list) => {
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const m = mergeGeometries(flat, false);
  list.forEach((g) => g.dispose()); flat.forEach((g) => { if (!list.includes(g)) g.dispose(); });
  m.computeVertexNormals();
  return m;
};

// ------------------------------------------------------------------ shared geometry
function buildShared() {
  const paint = [], accent = [], carbon = [], metal = [];

  // monocoque + nose (one hull, livery-mapped)
  paint.push(loft([
    { z: -1.95, w: 0.17, h: 0.12, y: 0.40, k: 2.4 }, { z: -1.6, w: 0.24, h: 0.2, y: 0.48, k: 2.6 },
    { z: -1.2, w: 0.31, h: 0.28, y: 0.56, k: 2.8 }, { z: -0.8, w: 0.35, h: 0.3, y: 0.58, k: 3.0 },
    { z: -0.4, w: 0.37, h: 0.3, y: 0.55, k: 3.2 }, { z: 0.0, w: 0.38, h: 0.27, y: 0.5, k: 3.2 },
    { z: 0.4, w: 0.36, h: 0.25, y: 0.47, k: 3.0 }, { z: 0.85, w: 0.3, h: 0.21, y: 0.43, k: 2.8 },
    { z: 1.3, w: 0.2, h: 0.15, y: 0.38, k: 2.4 }, { z: 1.85, w: 0.13, h: 0.11, y: 0.33, k: 2.2 },
    { z: 2.4, w: 0.075, h: 0.075, y: 0.29, k: 2 }, { z: 2.78, w: 0.03, h: 0.03, y: 0.27, k: 2 },
  ]));
  // airbox + engine cover
  paint.push(loft([
    { z: -2.0, w: 0.04, h: 0.08, y: 0.78, k: 2.2 }, { z: -1.6, w: 0.1, h: 0.13, y: 0.8, k: 2.4 },
    { z: -1.15, w: 0.16, h: 0.17, y: 0.82, k: 2.6 }, { z: -0.75, w: 0.19, h: 0.17, y: 0.85, k: 2.6 },
    { z: -0.45, w: 0.2, h: 0.15, y: 0.88, k: 2.8 }, { z: -0.3, w: 0.17, h: 0.12, y: 0.9, k: 2.8 },
  ]));
  // sidepods (undercut: lower edge rises towards the rear)
  for (const s of [-1, 1]) {
    const sp = loft([
      { z: -1.55, w: 0.09, h: 0.07, y: 0.26, k: 2.4 }, { z: -1.15, w: 0.2, h: 0.13, y: 0.31, k: 2.8 },
      { z: -0.6, w: 0.27, h: 0.18, y: 0.37, k: 3.2 }, { z: 0.0, w: 0.28, h: 0.2, y: 0.4, k: 3.4 },
      { z: 0.55, w: 0.27, h: 0.2, y: 0.42, k: 3.4 }, { z: 0.8, w: 0.26, h: 0.19, y: 0.43, k: 3.2 },
    ], 24, { capEnd: false });
    sp.translate(s * 0.56, 0, 0);
    paint.push(sp);
    // dark inlet mouth
    const mouth = new THREE.CircleGeometry(1, 24); mouth.scale(0.24, 0.17, 1); mv(mouth, s * 0.56, 0.43, 0.8);
    carbon.push(mouth);
  }
  // shark fin + roll hoop blade
  carbon.push(mv(plate(1.0, 0.26, 0.03, 0.04), 0, 0.98, -1.35, 0, Math.PI / 2));
  // floor (plan-view polygon) and plank
  const fl = new THREE.Shape();
  fl.moveTo(-0.5, 1.1); fl.lineTo(0.5, 1.1); fl.lineTo(0.8, 0.5); fl.lineTo(0.8, -1.55); fl.lineTo(0.55, -2.15); fl.lineTo(-0.55, -2.15); fl.lineTo(-0.8, -1.55); fl.lineTo(-0.8, 0.5); fl.closePath();
  const floor = new THREE.ExtrudeGeometry(fl, { depth: 0.045, bevelEnabled: false });
  floor.rotateX(Math.PI / 2); floor.translate(0, 0.105, 0);   // shape y -> -z ... keep the polygon's z sense
  floor.scale(1, 1, -1); floor.computeVertexNormals();
  carbon.push(floor);
  // bargeboards + floor fences
  for (const s of [-1, 1]) {
    carbon.push(mv(plate(0.55, 0.28, 0.02, 0.05), s * 0.72, 0.26, 0.95, 0, Math.PI / 2 + s * 0.35));
    carbon.push(mv(plate(0.3, 0.14, 0.015, 0.03), s * 0.84, 0.19, 0.55, 0, Math.PI / 2 + s * 0.2));
    // mirror on a stalk
    carbon.push(mv(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6), s * 0.48, 0.76, 0.5, 0, 0, s * 0.9));
    accent.push(mv(new THREE.BoxGeometry(0.17, 0.08, 0.06), s * 0.58, 0.84, 0.5));
  }
  // diffuser + rear crash structure + rain light
  carbon.push(mv(new THREE.BoxGeometry(1.0, 0.04, 0.6), 0, 0.2, -2.25, -0.3));
  for (const s of [-1, 0, 1]) carbon.push(mv(plate(0.5, 0.18, 0.015, 0.02), s * 0.4, 0.22, -2.25, 0, Math.PI / 2));
  carbon.push(mv(new THREE.BoxGeometry(0.22, 0.14, 0.55), 0, 0.36, -2.3));
  // onboard camera pod + T-cam
  carbon.push(mv(new THREE.BoxGeometry(0.1, 0.06, 0.3), 0, 0.99, -0.42));
  // suspension: wishbones + pushrods to each wheel
  const hubs = [[0.78, 0.33, 1.62], [-0.78, 0.33, 1.62], [0.76, 0.36, -1.72], [-0.76, 0.36, -1.72]];
  for (const [hx, hy, hz] of hubs) {
    const s = Math.sign(hx), front = hz > 0;
    const bx = s * (front ? 0.2 : 0.32), bz0 = hz + (front ? -0.12 : 0.14), bz1 = hz + (front ? 0.14 : -0.1);
    const top = front ? 0.5 : 0.56, bot = front ? 0.26 : 0.28;
    metal.push(rod([bx, top, bz0], [hx - s * 0.1, hy + 0.08, hz]), rod([bx, top, bz1], [hx - s * 0.1, hy + 0.08, hz]));
    metal.push(rod([bx, bot, bz0], [hx - s * 0.1, hy - 0.1, hz]), rod([bx, bot, bz1], [hx - s * 0.1, hy - 0.1, hz]));
    metal.push(rod([bx * 0.9, top + 0.1, hz], [hx - s * 0.08, hy - 0.06, hz + (front ? 0.02 : 0)], 0.012));   // pushrod
    metal.push(rod([bx, bot + 0.03, hz - 0.02], [hx - s * 0.12, hy, hz + (front ? 0.12 : -0.12)], 0.01));      // track rod / toe link
  }
  // halo: ring around the cockpit + centre pillar
  const ring = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.36, 0.84, -0.5), new THREE.Vector3(-0.41, 0.95, -0.1), new THREE.Vector3(-0.28, 0.99, 0.3),
    new THREE.Vector3(0, 1.0, 0.44), new THREE.Vector3(0.28, 0.99, 0.3), new THREE.Vector3(0.41, 0.95, -0.1), new THREE.Vector3(0.36, 0.84, -0.5),
  ]);
  const halo = merged([new THREE.TubeGeometry(ring, 40, 0.034, 8, false), rod([0, 1.0, 0.44], [0, 0.78, 0.72], 0.03)]);

  // front wing half (span 0.9 from x0 outwards), two elements + endplate + fence
  const fwHalf = (s) => {
    const x0 = s < 0 ? -1.0 : 0.1;
    const main = wingElement(0.9, 0.5, 0.12, 0.1, x0, 0.12, 2.75, 0.05);
    const flap = wingElement(0.9, 0.3, 0.1, 0.42, x0, 0.22, 2.42, 0.08);
    const ep = mv(plate(0.62, 0.3, 0.02, 0.05), s * 1.0, 0.22, 2.45, 0, Math.PI / 2);
    const fence = mv(plate(0.25, 0.12, 0.012, 0.02), s * 0.55, 0.3, 2.55, 0, Math.PI / 2);
    const pylon = mv(new THREE.BoxGeometry(0.07, 0.16, 0.14), s * 0.14, 0.2, 2.3);
    return { paint: merged([main, flap]), carbon: merged([ep, fence, pylon]) };
  };
  // rear wing: main plane + endplates + swan-neck pylons; the flap is separate (DRS)
  const rwMain = wingElement(1.04, 0.42, 0.14, 0.32, -0.52, 0.92, -2.3, 0.08);
  const rwCarbon = merged([
    mv(plate(0.64, 0.46, 0.02, 0.08), -0.53, 0.9, -2.46, 0, Math.PI / 2), mv(plate(0.64, 0.46, 0.02, 0.08), 0.53, 0.9, -2.46, 0, Math.PI / 2),
    rod([-0.1, 0.7, -1.95], [-0.1, 1.08, -2.4], 0.02), rod([0.1, 0.7, -1.95], [0.1, 1.08, -2.4], 0.02),
    mv(new THREE.BoxGeometry(1.0, 0.03, 0.22), 0, 0.6, -2.55),   // beam wing
  ]);
  const flap = wingElement(1.02, 0.3, 0.12, 0.62, -0.51, 0, 0, 0.1);   // hinged at its leading edge (pivot placed by the car)

  // wheels
  const wheel = (R, W) => {
    const prof = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {   // half tyre profile from inner bead to outer bead
      const t = i / steps;
      const x = -W / 2 + W * t;
      const edge = Math.min(t, 1 - t) / 0.18;
      const r = R * (0.72 + 0.28 * Math.min(1, Math.pow(Math.min(1, edge), 0.55)));
      prof.push(new THREE.Vector2(r, x));
    }
    const tyre = new THREE.LatheGeometry(prof, 36); tyre.rotateZ(-Math.PI / 2);   // lathe axis y -> x
    const rim = new THREE.CylinderGeometry(R * 0.68, R * 0.68, W * 0.9, 24, 1, true); rim.rotateZ(Math.PI / 2);
    const dish = new THREE.CircleGeometry(R * 0.68, 24); const dishB = dish.clone();
    dish.rotateY(Math.PI / 2); dish.translate(W * 0.3, 0, 0); dishB.rotateY(-Math.PI / 2); dishB.translate(-W * 0.3, 0, 0);
    const spokes = [];
    for (let k = 0; k < 10; k++) { const sp = new THREE.BoxGeometry(0.03, R * 1.25, 0.05); sp.rotateX((k / 10) * Math.PI); sp.translate(W * 0.36, 0, 0); spokes.push(sp); }
    const nut = new THREE.CylinderGeometry(0.06, 0.07, 0.06, 6); nut.rotateZ(Math.PI / 2); nut.translate(W / 2 - 0.0, 0, 0);
    const disc = new THREE.CylinderGeometry(R * 0.55, R * 0.55, 0.035, 24); disc.rotateZ(Math.PI / 2); disc.translate(-W * 0.05, 0, 0);
    const caliper = new THREE.BoxGeometry(0.06, 0.16, 0.3); caliper.translate(-W * 0.05, R * 0.38, 0);
    tint(tyre, '#141416'); [rim, dish, dishB, ...spokes, nut].forEach((g) => tint(g, '#30343b'));
    return { wheelGeo: merged([tyre, rim, dish, dishB, ...spokes, nut]), brake: merged([disc, caliper]), R, W };
  };

  const texShadow = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,0.7)'); g.addColorStop(0.6, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();

  const wheelExt = merged([new THREE.BoxGeometry(0.27, 0.11, 0.025), mv(new THREE.BoxGeometry(0.045, 0.14, 0.04), -0.15), mv(new THREE.BoxGeometry(0.045, 0.14, 0.04), 0.15)]);
  return {
    paint: merged(paint), accent: merged(accent), carbon: merged(carbon), metal: merged(metal), halo, wheelExt,
    fwL: fwHalf(1), fwR: fwHalf(-1), rwMain, rwCarbon, flap,
    wheelF: wheel(0.33, 0.37), wheelR: wheel(0.36, 0.46),
    shadowTex: texShadow,
    carbonMat: new THREE.MeshStandardMaterial({ color: CARBON, roughness: 0.42, metalness: 0.45 }),
    metalMat: new THREE.MeshStandardMaterial({ color: '#9aa0a8', roughness: 0.35, metalness: 0.9 }),
    wheelMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.45 }),
    discMat: new THREE.MeshStandardMaterial({ color: '#4a4f58', roughness: 0.45, metalness: 0.8 }),
    haloMat: new THREE.MeshStandardMaterial({ color: '#202228', roughness: 0.4, metalness: 0.6 }),
  };
}

// ------------------------------------------------------------------ livery + decals
function liveryTexture(team) {
  // canvas x = around the section (0 left flank, 256 spine, 512 right flank, 768 belly), canvas y = along the car
  // (v = 0 at the rear is the bottom row, so the nose is at the top of the canvas)
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const ctx = c.getContext('2d');
  const P = team.color, A = team.accent, D = shade(team.color, -0.35);
  ctx.fillStyle = P; ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = D; ctx.fillRect(600, 0, 340, 512);                 // lower flanks darker
  ctx.fillStyle = CARBON; ctx.fillRect(660, 0, 220, 512);            // carbon belly
  ctx.fillStyle = A; ctx.fillRect(232, 0, 48, 512);                  // accent stripe along the spine
  ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(280, 0, 8, 512);
  ctx.fillStyle = A; ctx.fillRect(590, 0, 10, 512); ctx.fillRect(20, 0, 10, 512);   // trim lines above the floor
  // sponsor names along both flanks, reading from the rear to the front
  const names = [SPONSORS[(team.num || 1) % 8], SPONSORS[((team.num || 1) + 3) % 8]];
  const flank = (x, mirror) => {
    ctx.save();
    ctx.translate(x, 0);
    if (mirror) ctx.scale(-1, 1);
    ctx.rotate(-Math.PI / 2);                 // text runs along -y (towards the nose)
    ctx.translate(-512, 0);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.font = 'italic 900 46px "Arial Black", Arial, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.93)';
    ctx.fillText(names[0], 300, 0); ctx.fillText(names[1], 150, 0);
    ctx.font = '700 24px Arial, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText(team.name.toUpperCase(), 420, 0);
    ctx.restore();
  };
  flank(100, false); flank(440, true);
  // emblem on the engine cover (spine, rear third)
  const layer = document.createElement('canvas'); layer.width = layer.height = 96;
  const lc = layer.getContext('2d'); lc.fillStyle = 'rgba(255,255,255,0.95)';
  drawEmblemShape(lc, team.emblem, 48, 48, 34);
  ctx.save(); ctx.translate(256, 400); ctx.rotate(-Math.PI / 2); ctx.drawImage(layer, -48, -48); ctx.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function decalTexture(draw, w = 128, h = 128) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ car
export function createCarModel(team, num, { isPlayer = false } = {}) {
  if (!shared) shared = buildShared();
  const S = shared;
  const P = team.color, A = team.accent;
  const livery = liveryTexture({ ...team, num: num || 1 });
  const paintMat = new THREE.MeshPhysicalMaterial({ map: livery, roughness: 0.38, metalness: 0.15, clearcoat: 1.0, clearcoatRoughness: 0.12 });
  const wingMat = new THREE.MeshPhysicalMaterial({ color: P, roughness: 0.4, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const accentMat = new THREE.MeshStandardMaterial({ color: A, roughness: 0.45, metalness: 0.2 });
  const ownMats = [paintMat, wingMat, accentMat];
  // (helmetMat joins the list below once it exists)

  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);
  const mesh = (g, m, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = false; return o; };
  const body = mesh(S.paint, paintMat);
  visual.add(body, mesh(S.accent, accentMat, false), mesh(S.carbon, S.carbonMat, false), mesh(S.metal, S.metalMat, false));
  const haloGroup = new THREE.Group();
  haloGroup.add(mesh(S.halo, S.haloMat, false));
  visual.add(haloGroup);

  // wings (detachable parts)
  const parts = {};
  const wingPart = (def) => { const g = new THREE.Group(); g.add(mesh(def.paint, wingMat), mesh(def.carbon, S.carbonMat, false)); return g; };
  parts.wingL = wingPart(S.fwL); parts.wingR = wingPart(S.fwR);
  parts.rear = new THREE.Group();
  parts.rear.add(mesh(S.rwMain, wingMat), mesh(S.rwCarbon, S.carbonMat, false));
  const flapPivot = new THREE.Group();
  flapPivot.position.set(0, 1.08, -2.42);
  flapPivot.add(mesh(S.flap, wingMat));
  parts.rear.add(flapPivot);
  visual.add(parts.wingL, parts.wingR, parts.rear);

  // helmet
  const helmet = new THREE.Group();
  const helmetCol = A === '#ffffff' || A === '#f4f4f4' ? P : A;
  const helmetGeo = merged([
    tint(new THREE.SphereGeometry(0.15, 18, 14), helmetCol),
    tint(new THREE.SphereGeometry(0.152, 18, 10, Math.PI * 0.75, Math.PI * 0.5, Math.PI * 0.35, Math.PI * 0.22), '#08090b'),
    tint(mv(new THREE.TorusGeometry(0.151, 0.012, 6, 24, Math.PI), 0, 0, 0, 0, Math.PI / 2), helmetCol === P ? A : P),
    tint(mv(new THREE.BoxGeometry(0.42, 0.14, 0.3), 0, -0.14, -0.06), shade(P, -0.5)),
  ]);
  const helmetMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.2, clearcoat: 0.8 });
  helmet.add(new THREE.Mesh(helmetGeo, helmetMat));
  helmet.position.set(0, 0.86, -0.1);
  helmet.scale.set(1, 1.05, 1.15);
  visual.add(helmet);

  ownMats.push(helmetMat);
  // exterior steering wheel (visible from outside; AI cars do without, nobody looks into their cockpits)
  const steerGroup = new THREE.Group();
  steerGroup.position.set(0, 0.74, 0.42);
  steerGroup.rotation.x = -1.0;
  const swInner = new THREE.Group();
  if (isPlayer) swInner.add(new THREE.Mesh(S.wheelExt, S.carbonMat));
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
    const wheel = new THREE.Group();
    wheel.position.set(0, 0.84, 0.4);
    wheel.rotation.set(Math.PI + 0.17, 0, Math.PI);
    const rim = new THREE.Group();
    const bar = (w, h, d, x, y, z, mat, rz = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.z = rz; rim.add(m); return m; };
    bar(0.26, 0.05, 0.04, 0, 0.1, 0, rubber);
    bar(0.05, 0.22, 0.045, -0.17, 0.0, 0, rubber, 0.08);
    bar(0.05, 0.22, 0.045, 0.17, 0.0, 0, rubber, -0.08);
    bar(0.18, 0.04, 0.04, 0, -0.115, 0, rubber);
    bar(0.3, 0.17, 0.03, 0, 0.0, -0.012, S.carbonMat);
    const dc = document.createElement('canvas'); dc.width = 256; dc.height = 112;
    const dtex = new THREE.CanvasTexture(dc); dtex.colorSpace = THREE.SRGBColorSpace;
    const display = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.07), new THREE.MeshBasicMaterial({ map: dtex, toneMapped: false }));
    display.position.set(0, 0.02, 0.016); rim.add(display);
    dash = { canvas: dc, ctx: dc.getContext('2d'), tex: dtex, last: '' };
    const btnCols = ['#ff3b30', '#39e07a', '#3d8bff', '#ffd21f', '#ff9a3c', '#f2f4f8'];
    btnCols.forEach((c, i) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 10), new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
      b.rotation.x = Math.PI / 2; b.position.set((i % 3 - 1) * 0.04 + (i < 3 ? -0.09 : 0.09), -0.045, 0.02); rim.add(b);
    });
    for (const sx of [-1, 1]) {
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.012, 14), new THREE.MeshStandardMaterial({ color: '#c3c7cf', roughness: 0.4, metalness: 0.7 }));
      k.rotation.x = Math.PI / 2; k.position.set(sx * 0.055, -0.085, 0.02); rim.add(k);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.035, 0.008), S.carbonMat);
      pad.position.set(sx * 0.1, -0.03, -0.04); rim.add(pad);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.07), glove);
      hand.position.set(sx * 0.17, 0.0, 0.035); rim.add(hand);
      const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.03), glove);
      thumb.position.set(sx * 0.135, 0.045, 0.045); rim.add(thumb);
    }
    wheel.add(rim);
    cockpitGroup.add(wheel);
    const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.1, 0.42), S.carbonMat);
    cowl.position.set(0, 0.8, 0.74); cowl.rotation.x = 0.28; cockpitGroup.add(cowl);
    const cowlTop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.3), wingMat);
    cowlTop.position.set(0, 0.855, 0.76); cowlTop.rotation.x = 0.28; cockpitGroup.add(cowlTop);
    for (const sx of [-1, 1]) {
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.05), dark);
      mir.position.set(sx * 0.6, 0.9, 0.6); mir.rotation.y = sx * 0.35; cockpitGroup.add(mir);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.07), new THREE.MeshStandardMaterial({ color: '#8fa0b8', roughness: 0.05, metalness: 1.0 }));
      glass.position.set(0, 0, -0.026); glass.rotation.set(0, Math.PI, 0); mir.add(glass);
    }
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.3, 0.05), S.haloMat);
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

  // wheels: tyre + rim spin, disc / caliper stay with the upright
  const wheels = [];
  const defs = [['F', 0.78, 1.62, true], ['F', -0.78, 1.62, true], ['R', 0.76, -1.72, false], ['R', -0.76, -1.72, false]];
  for (const [kind, x, z, front] of defs) {
    const W = kind === 'F' ? S.wheelF : S.wheelR;
    const pivot = new THREE.Group();
    pivot.position.set(x, W.R, z);
    const spin = new THREE.Group();
    const tyre = mesh(W.wheelGeo, S.wheelMat);
    if (x < 0) tyre.rotation.y = Math.PI;   // spokes face outwards on both sides
    spin.add(tyre);
    const brake = mesh(W.brake, S.discMat, false);
    if (x < 0) brake.rotation.y = Math.PI;
    pivot.add(spin, brake);
    visual.add(pivot);
    wheels.push({ pivot, spin, R: W.R, front, x, z, tyre });
  }

  // decals: numbers + emblem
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
  const planeGeo = (size, x, y, z, ry, rx = 0) => {
    const g = new THREE.PlaneGeometry(size, size);
    const e = new THREE.Euler(rx, ry, 0, 'YXZ'); g.applyQuaternion(new THREE.Quaternion().setFromEuler(e)); g.translate(x, y, z);
    return g;
  };
  const numGeo = merged([planeGeo(0.3, 0, 0.47, 1.35, 0, -Math.PI / 2 + 0.12), planeGeo(0.3, 0.85, 0.42, 0.2, Math.PI / 2), planeGeo(0.3, -0.85, 0.42, 0.2, -Math.PI / 2)]);
  const logoGeo = merged([planeGeo(0.26, 0.835, 0.4, -0.55, Math.PI / 2), planeGeo(0.26, -0.835, 0.4, -0.55, -Math.PI / 2)]);
  const numMesh = new THREE.Mesh(numGeo, numMat), logoMesh = new THREE.Mesh(logoGeo, logoMat);
  visual.add(numMesh, logoMesh);

  // soft blob shadow
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 6.6), new THREE.MeshBasicMaterial({ map: S.shadowTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, opacity: 0.8 }));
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
      const g = new THREE.Group();
      if (part.startsWith('wheel')) {
        const w = wheels[+part.slice(5)];
        const m = w.spin.clone(); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0);
        g.add(m);
        return g;
      }
      const m = parts[part].clone();
      // centre the part on its own origin so it can tumble
      const box = new THREE.Box3().setFromObject(m);
      const c = box.getCenter(new THREE.Vector3());
      m.position.sub(c);
      g.add(m);
      return g;
    },
    dispose() {
      ownMats.forEach((m) => m.dispose());
      livery.dispose();
      numTex.dispose(); logoTex.dispose(); numMat.dispose(); logoMat.dispose(); numGeo.dispose(); logoGeo.dispose(); helmetGeo.dispose();
      if (dash) dash.tex.dispose();
      // shared geometry stays alive for the other cars; only per-car meshes (decals, cockpit, helmet) go
      cockpitGroup.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== S.carbonMat && o.material !== S.haloMat && o.material !== wingMat) o.material.dispose(); } });
    },
  };
  return api;
}
