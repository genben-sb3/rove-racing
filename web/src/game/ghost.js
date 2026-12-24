// Time-trial ghost: records the player's lap and replays the best one as a translucent car.
import { createCarModel } from './carModel.js';

const STORE = 'rove.ghost.v1';
const DT = 0.05; // sample interval (s)

/** suffix: '' for the original circuit, '.<trackId>' for the others (one ghost per circuit). */
export function loadGhost(suffix = '') {
  try {
    const g = JSON.parse(localStorage.getItem(STORE + suffix) || 'null');
    if (g && isFinite(g.time) && Array.isArray(g.data) && g.data.length >= 8) return g;
  } catch (e) { /* ignore */ }
  return null;
}

export function saveGhost(g, suffix = '') {
  try {
    const data = g.data.map((v) => Math.round(v * 100) / 100);
    localStorage.setItem(STORE + suffix, JSON.stringify({ ...g, data }));
  } catch (e) { /* storage full / private mode: keep it in memory only */ }
}

/** Samples x, z, heading, steer every DT seconds of lap time. */
export class GhostRecorder {
  constructor() { this.reset(); }
  reset() { this.buf = []; this.next = 0; }
  sample(lapTime, car) {
    // guard against huge gaps (tab hidden etc.): never write more than a few samples per frame
    let n = 0;
    while (lapTime >= this.next && n++ < 6) {
      this.buf.push(car.x, car.z, car.heading, car.steer);
      this.next += DT;
    }
  }
  finish(time, teamId) { return { time, dt: DT, teamId, data: this.buf.slice() }; }
}

const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; };

/** Translucent replay car. */
export class GhostCar {
  constructor(scene, ghost, team, heightAt = () => 0) {
    this.scene = scene;
    this.ghost = ghost;
    this.heightAt = heightAt;
    this.model = createCarModel(team, 0, { isPlayer: false });
    this.clones = [];
    this.model.root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      o.castShadow = false; o.receiveShadow = false;
      const m = o.material.clone();
      m.onBeforeCompile = o.material.onBeforeCompile; m.customProgramCacheKey = o.material.customProgramCacheKey;   // clone() drops the team-colour shader
      m.transparent = true;
      m.opacity = (m.opacity ?? 1) * 0.38;
      m.depthWrite = false;
      o.material = m;
      o.renderOrder = 2;
      this.clones.push(m);
    });
    this.fake = { x: 0, z: 0, heading: 0, steer: 0, speed: 0, vf: 0, accelLong: 0, accelLat: 0, yawRate: 0, surface: 'asphalt', num: 0 };
    scene.add(this.model.root);
    this.model.root.visible = false;
  }

  /** t = current lap time of the player. */
  update(t, dt, time, player) {
    const g = this.ghost, d = g.data, n = d.length / 4;
    const f = t / g.dt;
    const i0 = Math.floor(f);
    if (t < 0 || i0 >= n - 1) { this.model.root.visible = false; return; }
    const k = f - i0, a = i0 * 4, b = a + 4;
    const c = this.fake;
    const nx = d[a] + (d[b] - d[a]) * k, nz = d[a + 1] + (d[b + 1] - d[a + 1]) * k;
    c.speed = c.vf = Math.hypot(d[b] - d[a], d[b + 1] - d[a + 1]) / g.dt;
    c.x = nx; c.z = nz; c.y = this.heightAt(nx, nz);
    c.heading = d[a + 2] + wrap(d[b + 2] - d[a + 2]) * k;
    c.steer = d[a + 3] + (d[b + 3] - d[a + 3]) * k;
    this.model.update(c, dt, time);
    // fade out when the ghost overlaps the player so it never blocks the view
    const dist = player ? Math.hypot(player.x - nx, player.z - nz) : 99;
    const op = 0.38 * Math.min(1, Math.max(0.15, (dist - 2) / 10));
    if (Math.abs(op - (this.lastOp ?? -1)) > 0.01) { this.lastOp = op; this.clones.forEach((m) => { m.opacity = op; }); }
    this.model.root.visible = true;
  }

  dispose() {
    this.scene.remove(this.model.root);
    this.model.dispose();
    this.clones.forEach((m) => m.dispose());
  }
}
