// Grandstands: stepped tiers with coloured seats, aisles, railings, roof with girders, side walls, sponsor boards and
// flags. Near the camera the seats are filled with 3D spectators who wave and jump, further away with a picture.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './util.js';

const SHIRTS = ['#e8453c', '#f2b705', '#1f6bff', '#f5f5f5', '#12a05a', '#ff7a1a', '#8a4bff', '#2ec4d6', '#23262e', '#d94f8c', '#9aa3b2'];
const SKINS = ['#f0c8a4', '#d9a57c', '#a8734a', '#6d4630', '#f3d3b8'];
const ROW = 0.95, RISE = 0.46, FLOOR = 1.5;   // depth and height of a row, height of the first one above the ground

/** One spectator (~30 triangles): trousers, shirt with arms, head. White parts take the shirt colour. */
function fanGeometry() {
  const paint = (g, c) => { const n = g.index ? g.toNonIndexed() : g, k = new THREE.Color(c), a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = k.r; a[i + 1] = k.g; a[i + 2] = k.b; } n.setAttribute('color', new THREE.BufferAttribute(a, 3)); n.deleteAttribute('uv'); return n; };
  const legs = new THREE.CylinderGeometry(0.15, 0.13, 0.45, 5, 1, true); legs.translate(0, 0.22, 0);
  const body = new THREE.CylinderGeometry(0.2, 0.15, 0.55, 5, 1); body.scale(1, 1, 0.7); body.translate(0, 0.7, 0);
  const head = new THREE.OctahedronGeometry(0.125, 0); head.scale(1, 1.2, 1); head.translate(0, 1.13, 0);
  const arm = (s) => { const g = new THREE.CylinderGeometry(0.035, 0.055, 0.55, 3, 1, true); g.translate(0, 0.25, 0); g.rotateZ(-s * 0.55); g.translate(s * 0.19, 0.88, 0); return g; };
  const g = mergeGeometries([paint(legs, '#2b3040'), paint(body, '#ffffff'), paint(head, '#010203'), paint(arm(1), '#fffffe'), paint(arm(-1), '#fffffe')]);
  // part: 0 = clothes, 1 = head (skin colour), 2 = arm (only up while cheering)
  const p = g.attributes.position, part = new Float32Array(p.count);
  const n0 = legs.toNonIndexed().attributes.position.count + body.toNonIndexed().attributes.position.count, n1 = n0 + 24;
  for (let i = 0; i < p.count; i++) part[i] = i < n0 ? 0 : i < n1 ? 1 : 2;
  g.setAttribute('part', new THREE.BufferAttribute(part, 1));
  g.computeVertexNormals();
  return g;
}
function fanMaterial(clock) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uClock = clock;
    sh.vertexShader = 'uniform float uClock; attribute float part; attribute vec4 fan;\n' + sh.vertexShader
      .replace('#include <color_vertex>', `#include <color_vertex>
        if (part > 0.5) vColor.rgb = fan.rgb;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // each fan cheers now and then: arms up and a hop, in waves through the stand
        float mood = sin(uClock * 0.7 + fan.w * 6.28 + instanceMatrix[3][0] * 0.09 + instanceMatrix[3][2] * 0.09);
        float cheer = smoothstep(0.5, 0.75, mood);
        if (part > 1.5) { transformed.y = mix(1.5 - transformed.y, transformed.y, cheer); transformed.x += sin(uClock * 9.0 + fan.w * 40.0) * 0.12 * cheer * max(0.0, transformed.y - 0.9); }
        transformed.y += abs(sin(uClock * 6.0 + fan.w * 20.0)) * 0.13 * cheer;`);
  };
  m.customProgramCacheKey = () => 'rove-fan';
  return m;
}
const flagMaterial = (clock) => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uClock = clock;
    sh.vertexShader = 'uniform float uClock;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y += sin(uClock * 5.0 + position.x * 2.5 + position.z * 2.5) * 0.12 * uv.x;
      transformed += normal * sin(uClock * 6.0 + uv.x * 5.0 + position.x) * 0.22 * uv.x;`);
  };
  m.customProgramCacheKey = () => 'rove-flag';
  return m;
};

const tinted = (g, color) => {
  const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), a = new Float32Array(n.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  n.setAttribute('color', new THREE.BufferAttribute(a, 3)); return n;
};

export class Grandstands {
  /** o: { crowd (texture), board (textures), roof (colour), kart } */
  constructor(root, track, o) {
    this.root = new THREE.Group(); root.add(this.root);
    this.track = track; this.o = o; this.list = []; this.clock = { value: 0 }; this.rnd = mulberry32(99); this.seen = 1;
    this.solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });
    this.picture = new THREE.MeshStandardMaterial({ map: o.crowd, roughness: 0.95 });
    this.fan = fanGeometry(); this.fanMat = fanMaterial(this.clock); this.flagMat = flagMaterial(this.clock);
    this.boardMats = o.board.map((map) => new THREE.MeshStandardMaterial({ map, roughness: 0.6, side: THREE.DoubleSide }));
  }

  /**
   * A stand along the track: side -1 left / +1 right, `base` metres from the centre line to its front.
   * Built in bays of ~10 m that follow the bend. big: roof, more rows.
   */
  add(s, side, len, base, { rows = 9, roof = true } = {}) {
    const { track, rnd, o } = this, bays = Math.max(2, Math.round(len / 10)), bay = len / bays;
    const solid = [], pics = [], flags = [], fans = [], centres = [];
    const depth = rows * ROW, seatA = SHIRTS[Math.floor(rnd() * 5)], seatB = '#e9ecf1';
    const top = FLOOR + rows * RISE, roofY = top + 3.1;
    const at = new THREE.Matrix4(), e = new THREE.Euler();
    for (let b = 0; b < bays; b++) {
      const bs = s - len / 2 + (b + 0.5) * bay, mid = track.pointAt(bs, side * (base + depth / 2));
      centres.push([mid.x, mid.z]);
      // the outside of a bend is longer than its inside: stretch the bay to meet its neighbours
      const p0 = track.pointAt(bs - bay / 2, side * (base + depth / 2)), p1 = track.pointAt(bs + bay / 2, side * (base + depth / 2));
      const w = Math.hypot(p1.x - p0.x, p1.z - p0.z) + 0.08;
      // local frame: +x away from the track, z along it
      at.makeRotationFromEuler(e.set(0, mid.heading, 0)); at.setPosition(mid.x, mid.y, mid.z);
      const flip = this.outward(mid, bs);
      const box = (bw, bh, bd, x, y, z, color, rz = 0, list = solid) => {
        const g = new THREE.BoxGeometry(bw, bh, bd); if (rz) g.rotateZ(rz * flip);
        g.translate(x * flip, y, z); g.applyMatrix4(at); list.push(color ? tinted(g, color) : g); return g;
      };
      const x0 = -depth / 2, aisle = b % 2 === 0 ? 1.3 : 0;   // a staircase in every second bay
      for (let r = 0; r < rows; r++) {
        const y = FLOOR + r * RISE, x = x0 + (r + 0.5) * ROW;
        box(ROW + 0.02, RISE + 0.12, w, x, y - RISE / 2, 0, r % 2 ? '#a5aab2' : '#b3b8bf');
        // seats: a coloured bench with backs, broken by the aisle
        for (const [z, l] of aisle ? [[-(w + aisle) / 4, (w - aisle) / 2], [(w + aisle) / 4, (w - aisle) / 2]] : [[0, w - 0.1]]) {
          box(0.4, 0.08, l - 0.12, x + 0.18, y + 0.36, z, (r + b) % 5 === 0 ? seatB : seatA);
          box(0.07, 0.36, l - 0.12, x + 0.4, y + 0.56, z, (r + b) % 5 === 0 ? seatB : seatA);
        }
        if (aisle) { box(ROW / 2, RISE / 2, aisle * 0.9, x + ROW / 4, y + RISE / 4, 0, '#d8b63a'); }
        // the crowd: people for near, a picture on the seats for far away
        const g = new THREE.PlaneGeometry(w, 0.95); g.rotateY(flip > 0 ? -Math.PI / 2 : Math.PI / 2); g.rotateZ(-0.25 * flip);
        const uv = g.attributes.uv, u0 = rnd(), v0 = rnd(); for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (uv.getX(i) * w) / 7, v0 + uv.getY(i) * 0.22);
        g.translate((x + 0.12) * flip, y + 0.62, 0); g.applyMatrix4(at); pics.push(g);
        for (let z = -w / 2 + 0.35; z < w / 2 - 0.2; z += 0.62) {
          if (Math.abs(z) < aisle / 2 + 0.1 || rnd() < 0.16) continue;
          fans.push([(x + 0.02) * flip, y, z + (rnd() - 0.5) * 0.14, 0.88 + rnd() * 0.24, rnd(), at]);
        }
      }
      // front wall with a sponsor strip, railing
      box(0.18, FLOOR + 0.5, w, x0 - 0.1, (FLOOR - 0.3) / 2, 0, '#8d939c');
      for (const y of [0.75, 1.15]) box(0.05, 0.05, w, x0 - 0.05, FLOOR - 0.4 + y, 0, '#dfe3e8');
      for (let k = 0; k < 4; k++) box(0.06, 1.0, 0.06, x0 - 0.05, FLOOR + 0.25, -w / 2 + (k + 0.5) * (w / 4), '#dfe3e8');
      const strip = new THREE.PlaneGeometry(w * 0.8, 0.9); strip.rotateY(flip > 0 ? -Math.PI / 2 : Math.PI / 2); strip.translate((x0 - 0.22) * flip, 0.75, 0); strip.applyMatrix4(at);
      (this.strips = this.strips || this.boardMats.map(() => []))[(b + this.list.length) % this.boardMats.length].push(strip);
      // back: supports and wall
      box(0.2, roof ? roofY : top + 0.9, w, -x0 + 0.1, (roof ? roofY : top + 0.9) / 2, 0, '#c3c8cf');
      for (const z of [-w / 2 + 0.3, w / 2 - 0.3]) box(0.3, top, 0.3, -x0 + 0.4, top / 2, z, '#59606b');
      if (roof) {
        const t = 0.09;   // roof rises towards the track; girders below, light strip and boards at the front
        box(depth + 2.6, 0.16, w + 0.06, -0.9, roofY + 0.35, 0, o.roof, -t);
        for (const z of [-w / 2 + 0.3, 0.2]) { box(depth + 2, 0.22, 0.14, -0.8, roofY + 0.12, z, '#59606b', -t); box(0.16, 2.4, 0.16, -x0 - 1.3, roofY - 1.0, z, '#59606b', -0.9); }
        box(0.14, 0.75, w + 0.04, x0 - 2.1, roofY + 0.75, 0, seatA);
        box(0.1, 0.07, w * 0.9, x0 - 1.6, roofY + 0.5, 0, '#fff6dc');
      }
      if (b % 2 === 0) {   // flags above the back wall / the roof edge
        const fy = (roof ? roofY + 0.1 : top + 0.6), fx = -x0 + 0.1;
        box(0.06, 2.6, 0.06, fx, fy + 1.3, 0, '#e6e9ee');
        const f = new THREE.PlaneGeometry(1.7, 1.0, 6, 1); f.translate(0.87, fy + 2.05, 0); f.rotateY(Math.PI / 2); f.translate(fx * flip, 0, 0); f.applyMatrix4(at); flags.push(tinted(f, SHIRTS[Math.floor(rnd() * 8)]));
      }
      if (b === 0 || b === bays - 1) {   // side walls: a stepped cheek
        const z = (b === 0 ? -1 : 1) * (w / 2);
        for (let r = 0; r < rows; r++) box(ROW + 0.02, FLOOR + r * RISE + 0.75, 0.16, x0 + (r + 0.5) * ROW, (FLOOR + r * RISE + 0.75) / 2 - 0.1, z, '#c3c8cf');
        if (roof) for (const x of [x0 + 0.3, 0]) box(0.2, roofY + 0.4 - x * 0.09, 0.2, x, (roofY + 0.4 - x * 0.09) / 2, z, '#59606b');
      }
      for (const f of fans) if (f[5] === at) f[5] = at.clone();
    }
    const mesh = (list, mat, shadow) => { const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = shadow; m.receiveShadow = shadow; this.root.add(m); list.forEach((g) => g.dispose()); return m; };
    mesh(solid, this.solid, true); mesh(flags, this.flagMat, false);
    const pic = mesh(pics, this.picture, false);
    // spectators
    const geo = this.fan.clone(), look = new Float32Array(fans.length * 4), people = new THREE.InstancedMesh(geo, this.fanMat, fans.length);
    const m = new THREE.Matrix4(), c = new THREE.Color(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    fans.forEach(([x, y, z, k, r, frame], i) => {
      m.compose(pos.set(x, y, z), q.setFromEuler(e.set(0, Math.PI / 2 + (r - 0.5) * 0.9, 0)), scl.set(k, k, k)).premultiply(frame);
      people.setMatrixAt(i, m);
      people.setColorAt(i, c.set(r < 0.35 ? seatA : SHIRTS[Math.floor(rnd() * SHIRTS.length)]));
      c.set(SKINS[Math.floor(rnd() * SKINS.length)]); look.set([c.r, c.g, c.b, r], i * 4);
    });
    geo.setAttribute('fan', new THREE.InstancedBufferAttribute(look, 4));
    people.computeBoundingSphere(); people.visible = false; this.root.add(people);
    this.list.push({ s, side, len, centres, people, pic, x: people.boundingSphere.center.x, z: people.boundingSphere.center.z, r: len / 2 });
  }
  /** +1 when local +x of a point's frame leads away from the track, else -1. */
  outward(p, s) {
    const c = this.track.pointAt(s, 0);
    return (p.x - c.x) * Math.cos(p.heading) - (p.z - c.z) * Math.sin(p.heading) > 0 ? 1 : -1;
  }
  finish() {
    (this.strips || []).forEach((list, k) => { if (list.length) this.root.add(new THREE.Mesh(mergeGeometries(list), this.boardMats[k])); });
  }
  /** Is a spot within `gap` metres of a stand? */
  near(x, z, gap) { return this.list.some((st) => st.centres.some(([cx, cz]) => (x - cx) ** 2 + (z - cz) ** 2 < gap * gap)); }
  update(dt, camera, detail) {
    this.clock.value += dt; this.seen += dt;
    if (this.seen < 0.15) return;
    this.seen = 0;
    for (const st of this.list) {
      const near = Math.hypot(camera.position.x - st.x, camera.position.z - st.z) < st.r + 85 * detail;
      if (near !== st.people.visible) { st.people.visible = near; st.pic.visible = !near; }
    }
  }
  dispose() { this.fan.dispose(); this.list.forEach((st) => st.people.dispose()); }
}
