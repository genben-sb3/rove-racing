// The pit lane: open garages with everything in them, a glazed hospitality floor above, painted boxes with their
// own signal light, pit-wall stands and a crew of eight per team that runs out, changes the wheels and jacks the
// car up. Built in one straight frame (the pit straight): local x points away from the track, z along the race
// direction. Scenery only: where cars drive and stop is up to track.js and pit.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEAMS, PIT, PHYS } from './config.js';
import { drawEmblemShape } from './emblems.js';

const paint = (g, color) => {
  const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), a = new Float32Array(n.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  n.setAttribute('color', new THREE.BufferAttribute(a, 3)); return n;
};
const darker = (c, k) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const COMPOUND = ['#ff3b30', '#ffd21f', '#f2f4f7', '#2bd96a', '#3d8bff'];
const CREW = 8;   // per team: four at the wheels, two jacks, one with the board, one engineer at the garage

/** A crew member (~300 triangles) facing +z: white parts take the team colour. */
function memberGeometry() {
  const g = [];
  const add = (geo, color, x, y, z, rx = 0, rz = 0) => { geo.rotateX(rx); geo.rotateZ(rz); geo.translate(x, y, z); g.push(paint(geo, color)); };
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.095, 0.075, 0.82, 6, 1, true), '#24262d', s * 0.11, 0.45, 0);
    add(new THREE.BoxGeometry(0.12, 0.09, 0.28), '#0e0f12', s * 0.11, 0.045, 0.05);
    add(new THREE.CylinderGeometry(0.06, 0.055, 0.34, 5, 1, true), '#ffffff', s * 0.25, 1.26, 0.03, 0.25, s * 0.25);
    add(new THREE.CylinderGeometry(0.052, 0.045, 0.32, 5, 1, true), '#ffffff', s * 0.27, 1.07, 0.18, Math.PI / 2 - 0.35);
    add(new THREE.OctahedronGeometry(0.065, 0), '#15161a', s * 0.26, 1.13, 0.34);
  }
  const body = new THREE.CylinderGeometry(0.21, 0.17, 0.6, 9); body.scale(1, 1, 0.68); add(body, '#ffffff', 0, 1.13, 0);
  add(new THREE.BoxGeometry(0.34, 0.06, 0.25), '#15161a', 0, 0.86, 0);
  add(new THREE.SphereGeometry(0.155, 9, 6), '#ffffff', 0, 1.6, 0);
  const visor = new THREE.SphereGeometry(0.164, 7, 2, 0, Math.PI, Math.PI * 0.36, Math.PI * 0.24); add(visor, '#0c1420', 0, 1.6, 0.006);
  g.forEach((x) => x.deleteAttribute('uv'));
  return mergeGeometries(g);
}

function wheelGeometry() {
  const tyre = new THREE.CylinderGeometry(1, 1, 1, 22), rim = new THREE.CylinderGeometry(0.62, 0.62, 1.03, 14), nut = new THREE.CylinderGeometry(0.16, 0.16, 1.08, 8);
  const ring = new THREE.CylinderGeometry(0.8, 0.8, 1.01, 22);
  const inner = new THREE.CylinderGeometry(0.73, 0.73, 1.02, 22);
  const g = mergeGeometries([paint(tyre, '#17181b'), paint(ring, '#ffffff'), paint(inner, '#17181b'), paint(rim, '#8f959f'), paint(nut, '#d8dbe0')]);
  g.rotateZ(Math.PI / 2); return g;   // axle along x
}

/** One texture for all lettering: a strip per team (fascia), then the painted boxes. */
function atlas(limit) {
  const S = 128, W = 1024, c = document.createElement('canvas'); c.width = W; c.height = S * 18;
  const x = c.getContext('2d'); x.textBaseline = 'middle';
  TEAMS.forEach((t, k) => {
    const y = k * S;
    x.fillStyle = t.color; x.fillRect(0, y, W, S);
    x.fillStyle = t.accent; x.beginPath(); x.moveTo(W - 210, y + S); x.lineTo(W - 170, y); x.lineTo(W - 130, y); x.lineTo(W - 170, y + S); x.fill();
    const e = document.createElement('canvas'); e.width = e.height = 96; const ec = e.getContext('2d'); ec.fillStyle = '#fff'; drawEmblemShape(ec, t.emblem, 48, 48, 36);
    x.drawImage(e, 18, y + 16);
    x.fillStyle = '#fff'; x.font = 'italic 900 58px "Arial Black", Arial, sans-serif'; x.textAlign = 'left'; x.fillText(t.name.toUpperCase(), 130, y + S / 2 + 4, 650);
    x.textAlign = 'center'; x.font = '900 78px Arial'; x.fillText(String(k + 1), W - 64, y + S / 2 + 6);
    // painted box: outline, team field, name, stop line at the front end
    const b = (8 + k) * S;
    x.fillStyle = '#f4f5f7'; x.fillRect(0, b, W, S); x.fillStyle = darker(t.color, 0.82); x.fillRect(12, b + 10, W - 24, S - 20);
    x.fillStyle = 'rgba(255,255,255,.92)'; x.font = 'italic 900 62px "Arial Black", Arial, sans-serif'; x.fillText(t.short, W * 0.2, b + S / 2 + 4); x.font = '900 84px Arial'; x.fillText(String(k + 1), W * 0.78, b + S / 2 + 6);
    x.fillStyle = '#ffd21f'; x.fillRect(W - 46, b, 22, S);
  });
  // the sign boards
  x.fillStyle = '#10131a'; x.fillRect(0, 16 * S, W, S); x.fillStyle = '#fff'; x.font = '900 74px Arial'; x.textAlign = 'left'; x.fillText('PIT LANE', 60, 16.5 * S + 4);
  x.fillStyle = '#fff'; x.beginPath(); x.arc(W - 120, 16.5 * S, 56, 0, 7); x.fill(); x.lineWidth = 14; x.strokeStyle = '#e8231a'; x.beginPath(); x.arc(W - 120, 16.5 * S, 50, 0, 7); x.stroke();
  x.fillStyle = '#10131a'; x.textAlign = 'center'; x.font = '900 56px Arial'; x.fillText(String(limit), W - 120, 16.5 * S + 4);
  x.fillStyle = '#0a0d13'; x.fillRect(0, 17 * S, W, S);   // timing screens
  for (let s = 0; s < 4; s++) {
    const px = s * 256; x.fillStyle = '#101826'; x.fillRect(px + 6, 17 * S + 6, 244, S - 12);
    for (let r = 0; r < 6; r++) { x.fillStyle = TEAMS[(r + s) % 8].color; x.fillRect(px + 14, 17 * S + 14 + r * 17, 8, 12); x.fillStyle = r === s ? '#ffd21f' : '#c8d2e4'; x.fillRect(px + 30, 17 * S + 16 + r * 17, 60 + ((r * 37 + s * 23) % 50), 7); x.fillStyle = '#5d7394'; x.fillRect(px + 160, 17 * S + 16 + r * 17, 70, 7); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const atlasUV = (g, row, u0 = 0, u1 = 1) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), 1 - (row + 1 - uv.getY(i)) / 18); return g; };

export class PitLane {
  constructor(parent, track, { theme, kart }) {
    const root = this.root = new THREE.Group(); parent.add(root);
    const o = track.pointAt(0, 0); root.position.set(o.x, o.y, o.z); root.rotation.y = o.heading;
    this.track = track; this.kart = kart; this.time = 0;
    const hw = track.hw[0], laneOut = hw + PIT.gap + PIT.width, F = laneOut + 1.5, H = kart ? 3 : 4.3, D = kart ? 6 : 9.5, UP = kart ? 0 : 3.4;
    const bay = (2 * PIT.boxU) / TEAMS.length, boxX = laneOut - 2.2, wallX = hw + (PIT.wallA + PIT.wallB) / 2;
    // the frame's +x is the left of the driving direction, the pits are on the right: X() mirrors
    const X = (lat) => -lat;
    const solid = [], inside = [], glow = [], glass = [], print = [], floor = [];
    const box = (w, h, d, lat, y, z, color, list = solid, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); g.translate(X(lat), y, z); list.push(color ? paint(g, color) : g); return g; };
    /** A lettered plate facing the track (readable from the lane). */
    const plate = (w, h, lat, y, z, row, u0, u1, list = print) => { const g = new THREE.PlaneGeometry(w, h); atlasUV(g, row, u0, u1); g.rotateY(Math.PI / 2); g.translate(X(lat), y, z); list.push(g); };
    const cyl = (r, h, lat, y, z, color, seg = 14) => { const g = new THREE.CylinderGeometry(r, r, h, seg); g.translate(X(lat), y, z); solid.push(paint(g, color)); };

    const cylIn = (r, h, lat, y, z, color, seg) => { cyl(r, h, lat, y, z, color, seg); inside.push(solid.pop()); };

    // ---- pit wall with a rail and catch posts, the building's shell
    const wl = PIT.u2 - PIT.u1, wm = (PIT.u1 + PIT.u2) / 2, wt = PIT.wallB - PIT.wallA;
    box(wt, 1.0, wl, wallX, 0.5, wm, '#d9dce1'); box(wt + 0.1, 0.12, wl, wallX, 1.04, wm, '#f3f4f6'); box(wt + 0.02, 0.22, wl, wallX, 0.72, wm, '#c22a22');
    const len = bay * TEAMS.length, back = F + D;
    box(D, 0.1, len, F + D / 2, 0.05, 0, '#d3d6db', inside);                                  // polished garage floor
    box(1.5, 0.06, len, F - 0.75, 0.04, 0, '#8f959e');                               // apron in front of the doors
    box(0.25, H + 0.6, len, back, (H + 0.6) / 2, 0, theme.building);
    box(D + 0.4, 0.35, len + 0.4, F + D / 2, H + 0.75, 0, '#dfe3e8', inside);                 // ceiling
    if (UP) {
      const y = H + 0.95;
      box(D - 2.6, UP, len, F + 1.3 + D / 2, y + UP / 2, 0, theme.building);          // hospitality floor, set back behind a terrace
      box(0.08, UP - 0.9, len - 1, F + 2.52, y + UP / 2, 0, null, glass);
      for (let z = -len / 2 + 0.5; z < len / 2; z += bay / 6) box(0.12, UP - 0.8, 0.1, F + 2.46, y + UP / 2, z, '#2b2f38');
      box(D + 1.6, 0.28, len + 1.2, F + D / 2 + 0.1, y + UP + 0.14, 0, theme.roof); box(0.3, 0.5, len + 1.2, F - 0.75, y + UP + 0.1, 0, '#e8231a');
      for (const ry of [0.45, 0.75, 1.05]) box(0.05, 0.05, len, F + 0.1, y + ry, 0, '#eef1f5');
      for (let z = -len / 2 + 1; z < len / 2; z += 3) box(0.05, 1.05, 0.05, F + 0.1, y + 0.52, z, '#eef1f5');
      for (let k = 0; k < TEAMS.length * 2; k++) {   // terrace tables under parasols
        const z = -len / 2 + (k + 0.5) * (len / (TEAMS.length * 2));
        cyl(0.45, 0.06, F + 1.3, y + 0.75, z, '#f4f4f4', 10); cyl(0.04, 2.3, F + 1.3, y + 1.15, z, '#9aa1ab', 6);
        const p = new THREE.ConeGeometry(1.15, 0.45, 8); p.translate(X(F + 1.3), y + 2.4, z); solid.push(paint(p, k % 2 ? '#ffffff' : TEAMS[k >> 1].color));
      }
    } else box(D + 1.4, 0.2, len + 0.8, F + D / 2 - 0.3, H + 1.0, 0, theme.roof);

    // ---- the bays
    this.bays = TEAMS.map((team, k) => {
      const z = -PIT.boxU + bay * (k + 0.5), w = bay - 0.5, tc = team.color;
      box(D, H + 0.6, 0.3, F + D / 2, (H + 0.6) / 2, z - bay / 2, '#e7eaee', inside); if (k === TEAMS.length - 1) box(D, H + 0.6, 0.3, F + D / 2, (H + 0.6) / 2, z + bay / 2, '#e7eaee', inside);
      box(0.5, H + 0.6, 0.7, F, (H + 0.6) / 2, z - bay / 2, darker(tc, 0.8)); if (k === TEAMS.length - 1) box(0.5, H + 0.6, 0.7, F, (H + 0.6) / 2, z + bay / 2, darker(tc, 0.8));
      box(0.4, 1.15, w, F - 0.1, H + 0.35, z, darker(tc, 0.7)); plate(Math.min(w - 0.4, 10.5), 1.05, F - 0.32, H + 0.35, z, k);
      box(0.12, 0.35, w, F + 0.25, H - 0.15, z, '#3a3f49');                           // rolled-up door
      // back wall: team colour, big emblem plate, screens
      box(0.1, H - 0.5, w - 0.4, back - 0.2, H / 2 + 0.1, z, darker(tc, 0.55), inside); plate(Math.min(8, w * 0.62), Math.min(1, H * 0.28), back - 0.27, H - 0.85, z, k);
      for (const s of [-1, 1]) plate(1.6, 0.9, back - 0.28, 1.75, z + s * w * 0.12, 17, s < 0 ? 0 : 0.25, s < 0 ? 0.25 : 0.5, glow);
      box(0.7, 0.9, w * 0.42, back - 0.75, 0.55, z, '#2a2d35', inside); box(0.74, 0.05, w * 0.42, back - 0.75, 1.02, z, '#cfd4db', inside);   // workbench
      // drawers and tool chests along the dividers
      for (const s of [-1, 1]) for (let i = 0; i < (kart ? 2 : 4); i++) {
        const lat = F + 1.6 + i * 1.5, zz = z + s * (w / 2 - 0.55);
        if (s > 0 && i > 1) continue;
        box(1.3, 1.1, 0.7, lat, 0.65, zz, i % 2 ? darker(tc, 0.9) : '#33373f', inside); for (const y of [0.4, 0.65, 0.9]) box(1.1, 0.03, 0.03, lat, y, zz - s * 0.37, '#d5dae1', inside); box(1.3, 0.05, 0.72, lat, 1.22, zz, '#b9bfc8', inside);
      }
      // tyre racks: stacked sets with their colour ring
      for (let i = 0; i < (kart ? 2 : 3); i++) for (let y = 0; y < (kart ? 3 : 4); y++) {
        const r = kart ? 0.15 : 0.35, th = kart ? 0.16 : 0.34, lat = F + (kart ? 3.6 : 5) + i * (r * 2 + 0.12), zz = z + w / 2 - 0.65;
        cylIn(r, th, lat, 0.1 + th / 2 + y * (th + 0.02), zz, '#17181b', 16); cylIn(r * 0.62, th + 0.02, lat, 0.1 + th / 2 + y * (th + 0.02), zz, COMPOUND[i], 14); cylIn(r * 0.5, th + 0.03, lat, 0.1 + th / 2 + y * (th + 0.02), zz, '#7f858e', 12);
      }
      // a spare nose on its stand
      if (!kart) { box(1.5, 0.1, 0.5, F + 2.4, 1.0, z + w / 2 - 1.8, tc, inside, 0.3); box(0.5, 0.05, 1.7, F + 1.8, 0.95, z + w / 2 - 1.9, '#1a1c21', inside, 0.3); box(0.08, 0.9, 0.08, F + 2.3, 0.5, z + w / 2 - 1.8, '#8b919b', inside); }
      for (const s of [-1, 0, 1]) box(D * 0.75, 0.05, 0.22, F + D * 0.52, H + 0.52, z + s * w * 0.28, '#f4f8ff', glow);   // ceiling lights
      box(0.05, 0.02, w - 1, F + 0.6, 0.115, z, tc);                                   // team line on the floor
      // overhead arm with air lines and the signal light
      const reach = F - boxX + 0.6;
      box(reach, 0.16, 0.16, F - reach / 2, H - 0.55, z + (kart ? 1.2 : 3.4), '#c4c9d1'); box(0.3, kart ? 0.46 : 0.75, kart ? 0.3 : 0.5, F - reach, H - (kart ? 0.6 : 0.75), z + (kart ? 1.2 : 3.4), '#14161b');
      for (const i of [0.35, 0.65]) box(0.04, 1.3, 0.04, F - reach * i, H - 1.25, z + (kart ? 1.2 : 3.4), '#e8a21a');
      // painted box: reads from the car
      const bl = kart ? 3 : 7.4, bw = kart ? 1.7 : 2.7, g = new THREE.PlaneGeometry(bl, bw); atlasUV(g, 8 + k); { const uv = g.attributes.uv, y0 = 2 * (1 - (8.5 + k) / 18); for (let i = 0; i < uv.count; i++) uv.setY(i, y0 - uv.getY(i)); } g.rotateX(-Math.PI / 2); g.rotateY(-Math.PI / 2); g.translate(X(boxX), 0.052, z); floor.push(g);
      // pit-wall stand: desk, screens, canopy, stools with the strategists
      if (!kart || k % 2 === 0) {
        const lat = wallX + 0.95, n = kart ? 2 : 3;
        box(0.5, 0.08, n * 0.95, lat - 0.1, 1.15, z, '#20242c'); box(1.7, 0.1, n * 0.95 + 0.7, lat + 0.15, 2.75, z, tc); box(1.72, 0.05, n * 0.95 + 0.72, lat + 0.15, 2.68, z, '#f1f3f6');
        for (const s of [-1, 1]) box(0.08, 2.7, 0.08, lat - 0.25, 1.35, z + s * (n * 0.475 + 0.25), '#3a3f49');
        for (let i = 0; i < n; i++) {
          const zz = z + (i - (n - 1) / 2) * 0.95;
          const s = new THREE.PlaneGeometry(0.8, 0.45); atlasUV(s, 17, i * 0.25, i * 0.25 + 0.25); s.rotateY(-Math.PI / 2); s.translate(X(lat - 0.22), 1.55, zz); glow.push(s); box(0.05, 0.5, 0.84, lat - 0.26, 1.55, zz, '#14161b');
          cyl(0.17, 0.07, lat + 0.42, 0.78, zz, '#16181d', 10); cyl(0.035, 0.75, lat + 0.42, 0.4, zz, '#aab0ba', 6);
        }
      }
      return { z, team, f: 0, act: 0, car: null };
    });

    // ---- speed limit: line across the lane, boards at both ends, the way out
    for (const [u, name] of [[PIT.limiterU0, 1], [PIT.limiterU1, 0]]) {
      const i = track.query(track.pointAt(u, hw + 3).x, track.pointAt(u, hw + 3).z, -1, {}), a = Math.max(hw + 0.4, i.pitE), b = i.pitOuter;
      const g = new THREE.PlaneGeometry(b - a, 0.5); atlasUV(g, 8, 0.001, 0.005); g.rotateX(-Math.PI / 2); g.translate(X((a + b) / 2), 0.05, u); floor.push(g);
      if (name) { box(0.12, 2.6, 0.12, b + 1.0, 1.3, u, '#3a3f49'); box(0.14, 0.55, 3.2, b + 1.0, 2.6, u, '#10131a', solid, Math.PI / 2 - 0.12); const p = new THREE.PlaneGeometry(4, 0.5); atlasUV(p, 16); p.rotateY(Math.PI); p.translate(X(b + 0.9), 2.6, u - 0.35); print.push(p); }
      else for (const c of [['#2bd96a', 1.35], ['#14161b', 1.7]]) { box(0.12, 2, 0.12, b + 0.9, 1, u, '#3a3f49'); box(0.3, 0.3, 0.3, b + 0.9, c[1], u, c[0], c[1] < 1.5 ? glow : solid); }
    }

    const mats = this.mats = [];
    const own = (m) => { mats.push(m); return m; };
    const mesh = (list, mat, cast) => { list = list.map((g) => (g.index ? g.toNonIndexed() : g)); const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = !!cast; m.receiveShadow = true; root.add(m); return m; };
    const tex = this.tex = atlas(Math.round(PHYS.pitLimit * 3.6));
    solid.forEach((g) => g.deleteAttribute('uv')); inside.forEach((g) => g.deleteAttribute('uv'));
    const lit = (m, k) => { m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * vec3(1.0, 0.96, 0.88) * ${k.toFixed(2)};`); }; m.customProgramCacheKey = () => `rove-lit${k}`; return m; };
    mesh(inside, own(lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), 0.42)));   // lit by the garage lamps
    mesh(solid, own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 })), true);
    if (glass.length) { glass.forEach((g) => g.deleteAttribute('uv')); mesh(glass, own(new THREE.MeshStandardMaterial({ color: '#16283c', roughness: 0.08, metalness: 0.75, envMapIntensity: 1.6 }))); }
    mesh(print, own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.22 })));
    const lamps = glow.filter((g) => g.attributes.color), screens = glow.filter((g) => !g.attributes.color);
    lamps.forEach((g) => g.deleteAttribute('uv'));
    mesh(lamps, own(new THREE.MeshBasicMaterial({ vertexColors: true }))); mesh(screens, own(new THREE.MeshBasicMaterial({ map: tex })));
    mesh(floor, own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -24, polygonOffsetUnits: -24 })));

    // ---- crew, wheels, jacks and signal lights
    const n = TEAMS.length;
    const inst = (geo, count, mat) => { const m = new THREE.InstancedMesh(geo, mat, count); m.castShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); root.add(m); return m; };
    const vc = own(lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), 0.16));
    this.crew = inst(memberGeometry(), n * CREW + n * 3, vc);
    this.wheels = inst(wheelGeometry(), n * 4, vc);
    const jack = [new THREE.BoxGeometry(0.5, 0.08, 0.9), new THREE.BoxGeometry(0.06, 0.06, 1.3)]; jack[0].translate(0, 0.1, 0.1); jack[1].rotateX(-0.6); jack[1].translate(0, 0.5, -0.75);
    this.jacks = inst(mergeGeometries(jack.map((g, k) => { const p = paint(g, k ? '#d5dae1' : '#ffffff'); p.deleteAttribute('uv'); return p; })), n * 2, vc);
    this.lights = inst(new THREE.BoxGeometry(0.12, 0.26, 0.36), n * 2, own(new THREE.MeshBasicMaterial()));
    this.lights.castShadow = false;
    const col = new THREE.Color();
    TEAMS.forEach((t, k) => {
      for (let i = 0; i < CREW; i++) this.crew.setColorAt(k * CREW + i, col.set(i === 7 ? '#f3f4f6' : t.color));
      for (let i = 0; i < 3; i++) this.crew.setColorAt(n * CREW + k * 3 + i, col.set(t.color));
      for (let i = 0; i < 4; i++) this.wheels.setColorAt(k * 4 + i, col.set(COMPOUND[1]));
      for (let i = 0; i < 2; i++) this.jacks.setColorAt(k * 2 + i, col.set(t.color));
      for (let i = 0; i < 2; i++) this.lights.setColorAt(k * 2 + i, col.set('#2a0a0a'));
    });
    this.geo = { F, H, boxX, wallX, D, reach: F - boxX + 0.6 };
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.p = new THREE.Vector3(); this.s = new THREE.Vector3(); this.c = new THREE.Color();
    TEAMS.forEach((t, k) => { for (let i = 0; i < 3; i++) this.put(this.crew, n * CREW + k * 3 + i, wallX + 1.36, kart && k % 2 ? -5 : -0.12, this.bays[k].z + (i - 1) * 0.95, Math.PI / 2, i === 2 && kart ? 0 : 0.92); });
    this.still = false; this.update(0, null, null);
  }

  /** Instance at (lat, y, z), turned by ry, scaled (number or [x, y, z]), leaning forward by rx. */
  put(mesh, i, lat, y, z, ry, scale = 1, rx = 0) {
    const s = scale; if (Array.isArray(s)) this.s.set(...s); else this.s.setScalar(s);
    this.m.compose(this.p.set(-lat, y, z), this.q.setFromEuler(this.e.set(rx, ry, 0, 'YXZ')), this.s); mesh.setMatrixAt(i, this.m);
  }

  /** World position of a team's box: { x, y, z, heading } (the career garage parks the car there). */
  spot(teamId, dLat = 0, dz = 0) {
    const k = Math.max(0, TEAMS.findIndex((t) => t.id === teamId));
    return this.track.pointAt(this.bays[k].z + dz, this.geo.boxX + dLat);
  }

  /**
   * cars: race cars (null: nobody around), models: id -> car model (lifted on the jacks).
   * show: a team id whose crew works on the parked car (career garage).
   */
  update(dt, cars, models, show = null, eye = null) {
    this.time += dt;
    if (eye) {
      const o = this.root.position, far = Math.hypot(eye.x - o.x, eye.z - o.z) > PIT.boxU + 170;
      this.crew.visible = this.wheels.visible = this.jacks.visible = !far;
      if (far) return;
    }
    const { bays, geo, kart, time } = this, L = this.track.length;
    let busy = false;
    for (const b of bays) b.car = null;
    if (cars) for (const car of cars) {
      if (!car.pit || car.retired) continue;
      const b = bays.find((x) => x.team.id === car.team.id); if (!b) continue;
      const st = car.pit.state;
      if (st !== 'none') b.car = car;
      else if (!b.car && car.pit.want && !car.finished) { let d = b.z - car.q.u; if (d < 0) d += L; if (d < (kart ? 120 : 420)) b.car = car; }
    }
    for (const b of bays) {
      const demo = show === b.team.id, st = demo ? 'service' : b.car ? b.car.pit.state : 'none';
      const ready = b.car || demo ? 1 : 0, work = st === 'service' ? 1 : 0;
      b.f += (ready - b.f) * (1 - Math.exp(-dt * 3)); b.act += (work - b.act) * (1 - Math.exp(-dt * (work ? 9 : 14)));
      if (Math.abs(ready - b.f) < 0.002) b.f = ready;
      if (b.f > 0 || b.act > 0.002) busy = true;
      b.k = demo ? 0.5 : st === 'service' && b.car.pit.total ? 1 - b.car.pit.t / b.car.pit.total : b.k || 0;
      b.go = st === 'service' && !demo && b.k > 0.94;
      b.demo = demo; b.work = work;
    }
    if (!busy && this.still) return;   // everybody is where they were
    this.still = !busy;
    const wb = kart ? 0.6 : 1.7, tr = kart ? 0.62 : 1.0, nose = kart ? 1.15 : 3.15, R = kart ? 0.14 : 0.34, W = kart ? 0.15 : 0.34;
    bays.forEach((b, k) => {
      const f = smooth(b.f), a = b.act, z0 = b.z, nudge = (i) => Math.sin(time * 7 + i * 2 + k) * 0.02 * a;
      for (let i = 0; i < 4; i++) {   // wheel crew: kneel at the four corners, the outer pair waits beside the box
        const front = i < 2 ? 1 : -1, side = i % 2 ? 1 : -1;   // side +1 = garage side
        const f = b.demo && side < 0 ? 0 : smooth(b.f);        // career garage: nobody between the car and the camera
        const hx = geo.F + 0.5, hz = z0 + (i - 1.5) * (kart ? 0.8 : 1.5);
        const wx = geo.boxX + side * (tr + (kart ? 0.55 : 0.8) + (1 - a) * (side > 0 ? 0.5 : 0.9)), wz = z0 + front * wb;
        const lat = hx + (wx - hx) * f, z = hz + (wz - hz) * f, kneel = 1 - 0.3 * f;
        const face = f > 0.9 ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : f > 0.05 ? (side > 0 ? 0.6 : 1.2) : Math.PI / 2;
        this.put(this.crew, k * CREW + i, lat, f > 0.02 && f < 0.97 ? Math.abs(Math.sin(time * 11 + i)) * 0.06 : 0, z, face, [1, kneel, 1], 0.18 * f + nudge(i));
        // a fresh wheel goes on in the first half, the worn one comes back in the second
        const on = a * (b.demo ? 0.35 : b.k < 0.5 ? smooth(b.k * 3) : 1 - smooth((b.k - 0.55) * 3));
        this.put(this.wheels, k * 4 + i, lat - side * (0.42 + on * 0.25), f > 0.02 ? R + 0.05 + 0.18 * f * (1 - on) : R, z + (f > 0.5 ? 0 : 0.5), f > 0.5 ? 0 : Math.PI / 2, [W, R, R]);
        const comp = b.car && b.car.pit.plan ? { soft: 0, medium: 1, hard: 2, inter: 3, wet: 4 }[b.car.pit.plan] : 1;
        this.wheels.setColorAt(k * 4 + i, this.c.set(COMPOUND[comp == null ? 1 : comp]));
      }
      for (let i = 0; i < 2; i++) {   // jacks: the front man steps aside for the start
        const fr = i === 0 ? 1 : -1, off = fr > 0 ? (b.go || !b.work ? 1.9 : 0) : (1 - a) * 1.6;
        const hx = geo.F + 0.6, hz = z0 + (kart ? 2.2 : 4.4) * fr;
        const lat = hx + (geo.boxX + off - hx) * f, z = hz + (z0 + fr * (nose + 0.95) - hz) * f;
        b[`s${i}`] = b[`s${i}`] == null ? lat : b[`s${i}`] + (lat - b[`s${i}`]) * (dt ? 1 - Math.exp(-dt * 9) : 1);
        this.put(this.crew, k * CREW + 4 + i, b[`s${i}`], 0, z, f > 0.5 ? (fr > 0 ? Math.PI : 0) : Math.PI / 2, 1, 0.22 * a);
        this.put(this.jacks, k * 2 + i, b[`s${i}`], 0, z - fr * 0.85, fr > 0 ? Math.PI : 0, kart ? 0.7 : 1);
      }
      // the board man at the front corner, the engineer at the door with a tablet
      this.put(this.crew, k * CREW + 6, geo.F + 0.4 + (geo.boxX + tr + 1.1 - geo.F - 0.4) * f, 0, z0 + (nose + 0.2) * f + (kart ? 1.6 : 3) * (1 - f), f > 0.5 ? Math.PI * 0.75 : Math.PI / 2);
      this.put(this.crew, k * CREW + 7, geo.F + 1.2, 0, z0 - (kart ? 1.9 : 4.6), Math.PI / 2 + Math.sin(time * 0.4 + k) * 0.3);
      const y = geo.H - (kart ? 0.6 : 0.75), lz = z0 + (kart ? 1.2 : 3.4), lx = geo.F - geo.reach;
      const red = b.car && b.car.pit.state !== 'none' && !b.go, green = b.go || (!red && b.f > 0.1);
      for (let i = 0; i < 2; i++) { this.put(this.lights, k * 2 + i, lx, y + (i ? -1 : 1) * (kart ? 0.1 : 0.17), lz, 0, [kart ? 2.6 : 2.6, kart ? 0.6 : 1, kart ? 0.55 : 1]); this.lights.setColorAt(k * 2 + i, this.c.set(i ? (green ? '#2bff78' : '#0a2a14') : red ? '#ff2a1c' : '#2a0a0a')); }
      if (a > 0.02 && models && b.car) { const m = models.get(b.car.id); if (m) m.root.position.y += 0.09 * a * (b.go ? 0.2 : 1); }
    });
    for (const m of [this.crew, this.wheels, this.jacks, this.lights]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  dispose() { [this.crew, this.wheels, this.jacks, this.lights].forEach((m) => m.dispose()); this.tex.dispose(); }
}
