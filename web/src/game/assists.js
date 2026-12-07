// Driving aid: racing line on the asphalt, coloured by your speed vs. the target speed ahead.
// green = go, yellow = lift / at the limit, red = brake now.
import * as THREE from 'three';

const AHEAD = 150;   // samples (~3 m each) coloured dynamically in front of the car
const BEHIND = 6;
const HALF_W = 0.55;
const BASE = [0.85, 0.88, 0.95];
const GREEN = [0.2, 1.0, 0.35], YELLOW = [1.0, 0.82, 0.1], RED = [1.0, 0.16, 0.1];

export function createRacingLine(scene, track) {
  const { N, nx, nz } = track;
  const L = track.line;
  const n = N + 1;
  const pos = new Float32Array(n * 2 * 3);
  const col = new Float32Array(n * 2 * 3);
  for (let k = 0; k < n; k++) {
    const i = k % N;
    for (let s = 0; s < 2; s++) {
      const o = L.off[i] + (s ? HALF_W : -HALF_W);
      const v = (k * 2 + s) * 3;
      pos[v] = track.cx[i] + nx[i] * o; pos[v + 1] = 0.06 + track.h[i]; pos[v + 2] = track.cz[i] + nz[i] * o;
      col.set(BASE, v);
    }
  }
  const idx = new Uint32Array(N * 6);
  for (let k = 0; k < N; k++) { const a = 2 * k; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], k * 6); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const colAttr = new THREE.BufferAttribute(col, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('color', colAttr);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.visible = false;
  scene.add(mesh);

  const paint = (i, c) => {
    const write = (k) => { col.set(c, k * 6); col.set(c, k * 6 + 3); };
    write(i);
    if (i === 0) write(N); // closing duplicate vertex pair
  };
  let lastI = -1;

  return {
    mesh,
    setVisible(on) { mesh.visible = on; },
    /** Recolour the section in front of the car. */
    update(car) {
      if (!mesh.visible) return;
      const i0 = car.q.i;
      const v = car.speed;
      const target = L.fast || L.speed;
      // reset what is now behind us
      if (lastI >= 0) for (let k = -BEHIND - 30; k < -BEHIND; k++) paint((i0 + k + N * 4) % N, BASE);
      for (let k = -BEHIND; k <= AHEAD; k++) {
        const j = (i0 + k + N * 4) % N;
        // like the speed-dependent lines in racing games: compare against the car's real limits
        const over = v - target[j];
        let c = over > 3 ? RED : over > -4 ? YELLOW : GREEN;
        if (k > AHEAD - 25) c = BASE; // fade back into the neutral line
        paint(j, c);
      }
      lastI = i0;
      colAttr.needsUpdate = true;
    },
    reset() {
      for (let i = 0; i < N; i++) paint(i, BASE);
      colAttr.needsUpdate = true; lastI = -1;
    },
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}
