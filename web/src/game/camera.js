// Camera rig: chase, far chase, hood and cockpit views plus a title-screen orbit.
import * as THREE from 'three';
import { clamp } from './util.js';
import { VEHICLES, VEHICLE } from './config.js';

export const CAMERA_MODES = ['Chase', 'Far chase', 'Hood', 'Cockpit'];

const angDiff = (a, b) => {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 0;
    this.heading = 0;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.desired = new THREE.Vector3();
    this.desiredLook = new THREE.Vector3();
    this.shake = 0;
    this.blend = 0;
    this.orbitAngle = 0.6;
    this.time = 0;
    this.near = 0.3;
  }

  get modeName() { return CAMERA_MODES[this.mode]; }
  get isCockpit() { return this.mode === 3; }

  cycle() {
    this.mode = (this.mode + 1) % CAMERA_MODES.length;
    this.blend = 0.35;
    return this.modeName;
  }
  setMode(m) { this.mode = m % CAMERA_MODES.length; }

  addShake(a) { this.shake = Math.min(1, this.shake + a); }

  /** Smoothly fly from wherever the camera is into the chase view. */
  beginTransition(seconds = 2.4) { this.blend = seconds; }

  snapTo(car) {
    this.heading = car.heading;
    this.blend = 0;
    this.update(0.016, car, 0, true);
  }

  updateOrbit(dt, center, radius = 38, height = 9) {
    this.time += dt;
    this.orbitAngle += dt * 0.1;
    const a = this.orbitAngle;
    const cy = center.y || 0;
    this.desired.set(center.x + Math.cos(a) * radius, cy + height + Math.sin(this.time * 0.25) * height * 0.28, center.z + Math.sin(a) * radius);
    this.desiredLook.set(center.x, cy + 1.2, center.z);
    const k = 1 - Math.exp(-4 * dt);
    this.pos.lerp(this.desired, this.pos.lengthSq() === 0 ? 1 : k);
    this.look.lerp(this.desiredLook, k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    this.setFov(48, dt);
    this.setNear(0.3);
  }

  /** Career garage: in front of the pit box, a slow drift; the car sits right of the centre, beside the menu. */
  updateGarage(dt, at, kart) {
    this.time += dt;
    const k = kart ? 0.62 : 1, sway = Math.sin(this.time * 0.12), fx = Math.sin(at.heading), fz = Math.cos(at.heading);   // forward; left of it = (fz, -fx)
    const wide = this.camera.aspect > 1.3, ahead = (6.6 + sway * 0.8) * k, side = (5.4 + sway * 0.5) * k;
    this.desired.set(at.x + fx * ahead + fz * side, at.y + (1.75 + Math.sin(this.time * 0.2) * 0.15) * (kart ? 0.8 : 1), at.z + fz * ahead - fx * side);
    // the look point moves off the car so the car is shown in the free part of the screen
    const dx = at.x - this.desired.x, dz = at.z - this.desired.z, off = (wide ? 0.42 : 0) , lift = wide ? 0.9 : -0.6;
    this.desiredLook.set(at.x + dz * off, at.y + lift * k, at.z - dx * off);
    const s = this.pos.lengthSq() === 0 ? 1 : 1 - Math.exp(-3 * dt);
    this.pos.lerp(this.desired, s); this.look.lerp(this.desiredLook, s);
    this.camera.position.copy(this.pos); this.camera.lookAt(this.look);
    this.setFov(46, dt); this.setNear(0.2);
  }

  setFov(fov, dt) {
    const cam = this.camera;
    // widen the vertical FOV on portrait / narrow screens so the horizontal view stays usable
    if (cam.aspect < 1.3) fov = Math.min(100, fov * (1 + (1.3 - cam.aspect) * 0.5));
    const f = dt > 0 ? cam.fov + (fov - cam.fov) * (1 - Math.exp(-6 * dt)) : fov;
    if (Math.abs(f - cam.fov) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); }
  }
  setNear(n) {
    if (this.camera.near !== n) { this.camera.near = n; this.camera.updateProjectionMatrix(); }
  }

  update(dt, car, time, snap = false) {
    this.time += dt;
    const cam = this.camera;
    const speed = car.speed;
    const view = (VEHICLES[VEHICLE] || VEHICLES.formula).view;   // karts: closer, lower, slower speed effect
    const sp = clamp(speed / view.vRef, 0, 1);
    const mode = this.mode;

    // smoothed heading: mostly the car's heading with a bit of velocity direction
    let target = car.heading;
    if (speed > 12 && mode < 2) target = car.heading + angDiff(Math.atan2(car.vx, car.vz), car.heading) * 0.4;
    const kHead = mode === 0 ? 5.5 : mode === 1 ? 4 : 18;
    this.heading += angDiff(target, this.heading) * (snap ? 1 : 1 - Math.exp(-kHead * dt));
    const sx = Math.sin(this.heading), cz = Math.cos(this.heading);

    let fov, lookDist, lookH;
    if (mode === 0 || mode === 1) {
      const dist = (mode === 0 ? 7.3 + sp * 1.4 : 12.5 + sp * 2) * view.chase;
      const height = (mode === 0 ? 2.45 + sp * 0.35 : 4.8 + sp * 0.6) * (0.3 + 0.7 * view.chase);
      const cy = car.y || 0;
      this.desired.set(car.x - sx * dist, height + cy, car.z - cz * dist);
      lookDist = (mode === 0 ? 7 : 9) * view.chase; lookH = (mode === 0 ? 0.85 : 0.6) * view.chase;
      fov = (mode === 0 ? 62 : 58) + sp * 16;
      this.desiredLook.set(car.x + sx * lookDist, lookH + cy, car.z + cz * lookDist);
      this.setNear(0.3);
    } else {
      // locked to the car: hood or driver's eyes
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      const off = mode === 2 ? view.hood : view.eye;   // driver's eyes: high enough to see the road over the wheel and cowl
      // slight yaw lead so the view looks into corners
      const lead = clamp(-(car.yawRate + car.spin) * 0.08, -0.12, 0.12);
      const ch = this.heading + lead;
      const cy = car.y || 0;
      // the view pitches with the road so crests and dips read like they do from the seat
      const slope = car.q ? car.q.slope || 0 : 0;
      this.desired.set(car.x + fx * off[1], off[0] + cy, car.z + fz * off[1]);
      this.desiredLook.set(this.desired.x + Math.sin(ch) * 30, off[0] + cy - off[2] + slope * 30, this.desired.z + Math.cos(ch) * 30);
      fov = (mode === 2 ? 74 : 82) + sp * 10;
      this.setNear(mode === 3 ? 0.08 : 0.15);
    }

    // position smoothing (only meaningful for chase views / transitions)
    this.blend = Math.max(0, this.blend - dt);
    const smooth = this.blend > 0 ? 1 - Math.exp(-3.2 * dt) : mode < 2 ? 1 - Math.exp(-60 * dt) : 1;
    if (snap || this.pos.lengthSq() === 0) { this.pos.copy(this.desired); this.look.copy(this.desiredLook); }
    else { this.pos.lerp(this.desired, smooth); this.look.lerp(this.desiredLook, this.blend > 0 ? smooth : 1 - Math.exp(-40 * dt)); }

    // shake: curbs/off-road, speed buzz, impacts
    this.shake = Math.max(0, this.shake - dt * 2.2);
    let amp = this.shake * 0.35 + sp * sp * 0.004;
    if (car.surface === 'curb') amp += 0.012 * sp;
    else if (car.surface === 'grass' || car.surface === 'gravel') amp += 0.022 * sp;
    if (mode >= 2) amp *= 0.7;
    // a rolling movement instead of a new random place every frame: a buzz, not a flicker
    const w = this.time * 38;
    cam.position.set(
      this.pos.x + amp * 0.5 * Math.sin(w) * Math.cos(w * 0.37),
      this.pos.y + amp * 0.5 * Math.sin(w * 1.31 + 1) * Math.cos(w * 0.23),
      this.pos.z + amp * 0.5 * Math.sin(w * 0.83 + 2) * Math.cos(w * 0.41),
    );
    cam.lookAt(this.look);
    if (mode >= 2) cam.rotateZ(clamp(car.accelLat * 0.0007, -0.035, 0.035));
    this.setFov(fov, snap ? 0 : dt);
  }
}
