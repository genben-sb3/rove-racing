// Rain streaks around the camera and spray behind the cars (presentation only).
import * as THREE from 'three';

const COUNT = 2600;
const BOX = 36;     // metres around the camera

export function createRain(scene) {
  const pos = new Float32Array(COUNT * 6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color: '#d9e6f2', transparent: true, opacity: 0.0, depthWrite: false, fog: true });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false; lines.visible = false; lines.renderOrder = 5;
  scene.add(lines);
  const drops = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) { drops[i * 3] = Math.random() * BOX; drops[i * 3 + 1] = Math.random() * BOX; drops[i * 3 + 2] = Math.random() * BOX; }
  const tmp = new THREE.Vector3();
  return {
    /** intensity 0..1; camera + the player's velocity give the streaks their slant. */
    update(dt, intensity, camera, vx, vz) {
      if (intensity < 0.02) { if (lines.visible) { lines.visible = false; mat.opacity = 0; } return; }
      lines.visible = true;
      mat.opacity = Math.min(0.55, 0.18 + 0.4 * intensity);
      const n = Math.floor(COUNT * Math.min(1, 0.25 + intensity));
      const fall = 14 + 10 * intensity;
      const cx = camera.position.x - BOX / 2 + vx * 0.4, cy = camera.position.y - BOX / 2 + 4, cz = camera.position.z - BOX / 2 + vz * 0.4;
      const sx = -vx * 0.012, sz = -vz * 0.012;   // streak slant from the car's speed
      for (let i = 0; i < COUNT; i++) {
        const k = i * 3;
        drops[k + 1] -= fall * dt;
        if (drops[k + 1] < 0) { drops[k + 1] += BOX; drops[k] = Math.random() * BOX; drops[k + 2] = Math.random() * BOX; }
        const o = i * 6;
        if (i >= n) { pos[o] = pos[o + 1] = pos[o + 2] = pos[o + 3] = pos[o + 4] = pos[o + 5] = 0; continue; }
        const x = cx + drops[k], y = cy + drops[k + 1], z = cz + drops[k + 2];
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
        pos[o + 3] = x + sx; pos[o + 4] = y - 0.9 - 0.4 * intensity; pos[o + 5] = z + sz;
      }
      geo.attributes.position.needsUpdate = true;
      void tmp;
    },
    dispose() { scene.remove(lines); geo.dispose(); mat.dispose(); },
  };
}
