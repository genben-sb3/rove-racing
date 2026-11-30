// Arcade-leaning car dynamics with speed-sensitive grip, plus collisions.
// Heading t: forward = (sin t, cos t); right = (-cos t, sin t).
// Positive yaw rate = heading increasing = turning LEFT. steer > 0 = steer RIGHT.
import { CAR, PHYS, SURFACES, GEAR_LIMITS } from './config.js';
import { PIT } from './track.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (cur, target, rate, dt) => {
  const d = target - cur;
  const m = rate * dt;
  return Math.abs(d) <= m ? target : cur + Math.sign(d) * m;
};

export class Car {
  constructor(info) {
    Object.assign(this, info); // id, name, code, num, team, isPlayer, skill...
    this.x = 0; this.z = 0; this.heading = 0;
    this.vx = 0; this.vz = 0;
    this.yawRate = 0; this.spin = 0;
    this.steer = 0; this.throttle = 0; this.brake = 0; this.hb = 0;
    this.speed = 0; this.vf = 0; this.vl = 0;
    this.gear = 0; this.rpmNorm = 0.05;
    this.surface = 'asphalt';
    this.slide = 0; this.yawCap = 1; this.latFactor = 1;
    this.tow = 0; this.limiter = false;
    this.accelLong = 0; this.accelLat = 0;     // for body pitch/roll visuals
    this.q = {}; this.hint = -1;
    this.wallHit = 0;                           // timers for fx
    // race state (managed by race.js)
    this.progress = 0; this.prevProgress = 0; this.lapsDone = 0;
    this.finished = false; this.finishTime = 0; this.cpPassed = 0;
    this.lapTimes = []; this.bestLap = Infinity; this.lapStart = 0; this.lastLap = 0;
    this.cpSplits = [];
    this.stuckTimer = 0;
  }

  place(x, z, heading, speed = 0) {
    this.x = x; this.z = z; this.heading = heading;
    this.vx = Math.sin(heading) * speed; this.vz = Math.cos(heading) * speed;
    this.yawRate = 0; this.spin = 0; this.steer = 0; this.throttle = 0; this.brake = 0; this.hb = 0;
    this.speed = speed; this.vf = speed; this.vl = 0; this.slide = 0; this.surface = 'asphalt';
    this.hint = -1;
  }
}

/** Advance one car by dt. ctl = { steer(-1..1, + = right), throttle, brake, handbrake } */
export function stepCar(car, dt, track, ctl) {
  const h = car.heading;
  const fx = Math.sin(h), fz = Math.cos(h);
  const rx = -fz, rz = fx;
  let vf = car.vx * fx + car.vz * fz;
  const vl = car.vx * rx + car.vz * rz;
  const speed = Math.hypot(car.vx, car.vz);

  // where are we?
  const q = track.query(car.x, car.z, car.hint, car.q);
  car.q = q; car.hint = q.i;
  car.surface = track.surface(q);
  const surf = SURFACES[car.surface];
  car.limiter = car.isPlayer || car.limitPit ? track.inPitLane(q) : false;

  // grid hold (countdown): car stays put, engine can still rev
  if (car.hold) {
    car.vx = car.vz = 0; car.speed = car.vf = car.vl = 0;
    car.yawRate = car.spin = 0;
    car.steer = approach(car.steer, clamp(ctl.steer, -1, 1), 6, dt);
    car.throttle = approach(car.throttle, clamp(ctl.throttle, 0, 1), 7, dt);
    car.brake = approach(car.brake, clamp(ctl.brake, 0, 1), 9, dt);
    car.hb = 0; car.slide = 0; car.accelLong *= 0.9; car.accelLat *= 0.9;
    car.rpmNorm += (0.1 + 0.6 * car.throttle - car.rpmNorm) * Math.min(1, 10 * dt);
    car.gear = car.throttle > 0.05 ? 1 : 0;
    return;
  }

  // ---- input smoothing
  const steerTarget = clamp(ctl.steer, -1, 1);
  const releasing = steerTarget === 0 || Math.sign(steerTarget) !== Math.sign(car.steer);
  const steerRate = releasing ? 9 : 5.4 / (1 + speed / 55);
  car.steer = approach(car.steer, steerTarget, steerRate, dt);
  car.throttle = approach(car.throttle, clamp(ctl.throttle, 0, 1), ctl.throttle > car.throttle ? 7 : 12, dt);
  car.brake = approach(car.brake, clamp(ctl.brake, 0, 1), ctl.brake > car.brake ? 9 : 14, dt);
  car.hb = approach(car.hb, ctl.handbrake ? 1 : 0, 10, dt);
  const thr = car.throttle, brk = car.brake;

  // ---- grip
  const gripMax = (PHYS.gripBase + PHYS.gripAero * speed * speed) * surf.grip;

  // ---- longitudinal
  let engineA = 0, brakeA = 0;
  if (thr > 0.02) {
    if (vf < -0.8) brakeA = thr * gripMax * 0.6;
    else engineA = thr * Math.min(PHYS.accelMax, PHYS.power / Math.max(vf, 3)) * surf.power;
  }
  if (brk > 0.02) {
    if (vf > 0.8) brakeA = Math.max(brakeA, brk * (PHYS.brakeBase + PHYS.brakeAero * speed * speed) * surf.grip);
    else if (thr < 0.02) engineA = -brk * 7.5 * Math.max(0, 1 - Math.max(0, -vf) / PHYS.reverseMax) * surf.power;
  }
  engineA *= 1 - car.hb;
  brakeA += car.hb * 9;
  if (car.limiter && vf > PHYS.pitLimit - 1.5) {
    engineA *= vf > PHYS.pitLimit ? 0 : 0.25;
    if (vf > PHYS.pitLimit + 0.5) brakeA += 10;
  }

  // traction circle: braking/accelerating reduces what is left for cornering
  const used = Math.max(Math.abs(engineA) * 0.75, brakeA);
  const f = Math.min(0.88, used / (gripMax * 1.05));
  const latFactor = Math.sqrt(1 - f * f);
  car.latFactor = latFactor;

  let nvf = vf + engineA * dt;
  const dec = (brakeA + PHYS.rolling) * dt;
  if (Math.abs(nvf) <= dec) nvf = 0; else nvf -= Math.sign(nvf) * dec;

  // ---- yaw (steering is a fraction of available cornering grip)
  const absV = Math.abs(nvf);
  const sgn = nvf >= -0.05 ? 1 : -1;
  const gripLat = gripMax * latFactor;
  const kinMax = (absV * Math.tan(CAR.steerLock)) / CAR.wheelbase;
  const gripYaw = gripLat / Math.max(absV, 4);
  const yawMag = Math.min(kinMax, gripYaw);
  car.yawCap = Math.max(0.05, yawMag);
  let yawTarget = -car.steer * sgn * yawMag;
  if (car.hb > 0.05) yawTarget += -car.steer * car.hb * Math.min(1, absV / 12) * 1.5;
  car.yawRate += (yawTarget - car.yawRate) * (1 - Math.exp(-14 * dt));
  car.spin *= Math.exp(-2.0 * dt);
  car.heading += (car.yawRate + car.spin) * dt;

  // ---- re-project velocity on the new heading and apply lateral tyre grip
  const wvx = fx * nvf + rx * vl;
  const wvz = fz * nvf + rz * vl;
  const nfx = Math.sin(car.heading), nfz = Math.cos(car.heading);
  const nrx = -nfz, nrz = nfx;
  let vf2 = wvx * nfx + wvz * nfz;
  let vl2 = wvx * nrx + wvz * nrz;
  const rearGrip = gripMax * (1 - 0.74 * car.hb);
  const want = -vl2 * Math.min(1, PHYS.lateralStiff * dt);
  const cap = rearGrip * dt;
  vl2 += clamp(want, -cap, cap);
  // sliding scrubs speed
  const scrub = Math.max(0, Math.abs(vl2) - 2) * 0.6 * dt;
  vf2 = vf2 > 0 ? Math.max(0, vf2 - scrub) : Math.min(0, vf2 + scrub);

  let vx = nfx * vf2 + nrx * vl2;
  let vz = nfz * vf2 + nrz * vl2;
  const dragK = Math.max(0, 1 - (PHYS.drag * (1 - 0.45 * car.tow) * speed + surf.drag) * dt);
  vx *= dragK; vz *= dragK;

  // accelerations for visuals
  car.accelLong += ((vf2 - vf) / dt - car.accelLong) * Math.min(1, 8 * dt);
  car.accelLat += (((car.yawRate + car.spin) * -vf2) - car.accelLat) * Math.min(1, 8 * dt);

  car.vx = vx; car.vz = vz;
  car.x += vx * dt; car.z += vz * dt;

  car.vf = vf2 * dragK; car.vl = vl2 * dragK;
  car.speed = Math.hypot(vx, vz);
  car.slide = Math.min(1, Math.abs(vl2) / 4 + car.hb * (car.speed > 8 ? 0.8 : 0) + (brk > 0.9 && car.speed > 40 ? 0.3 : 0));
  car.wallHit = Math.max(0, car.wallHit - dt);

  // ---- gearbox / rpm (cosmetic + engine sound)
  const av = Math.abs(car.vf);
  let gear = 1;
  while (gear < GEAR_LIMITS.length && av > GEAR_LIMITS[gear - 1]) gear++;
  const hi = GEAR_LIMITS[gear - 1];
  const lo = gear === 1 ? 0 : GEAR_LIMITS[gear - 2] * 0.74;
  let target = gear === 1 ? 0.12 + 0.88 * (av / hi) : 0.58 + 0.42 * clamp((av - lo) / (hi - lo), 0, 1);
  if (av < 2) target = 0.1 + 0.55 * thr;
  else target *= 0.9 + 0.1 * thr;
  car.rpmNorm += (target - car.rpmNorm) * Math.min(1, 14 * dt);
  if (car.vf < -0.6) car.gear = -1;
  else if (av < 0.6 && thr < 0.05) car.gear = 0;
  else car.gear = gear;
}

// ---------------------------------------------------------------------------
// Collisions
// ---------------------------------------------------------------------------
const tmpQ = {};
const WALL_E = 0.14, WALL_MU = 0.22;
const CAR_E = 0.2, CAR_MU = 0.18;

export function collideWalls(car, track, events) {
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const r = CAR.circleR;
  for (let k = 0; k < CAR.circleZ.length; k++) {
    const oz = CAR.circleZ[k];
    const px = car.x + fx * oz, pz = car.z + fz * oz;
    const q = track.query(px, pz, car.hint, tmpQ);
    const d = q.d;
    let pen = 0, ns = 0;
    if (d + r > q.barR) { pen = d + r - q.barR; ns = -1; }
    else if (d - r < -q.barL) { pen = -q.barL - (d - r); ns = 1; }
    else if (q.wall) {
      const wa = q.hw + PIT.wallA, wb = q.hw + PIT.wallB;
      if (d + r > wa && d - r < wb) {
        if (d < (wa + wb) / 2) { pen = d + r - wa; ns = -1; } else { pen = wb - (d - r); ns = 1; }
      }
    }
    if (pen > 0) wallImpulse(car, px, pz, q.nx * ns, q.nz * ns, pen, events);
  }
}

function wallImpulse(car, px, pz, nx, nz, pen, events) {
  car.x += nx * pen; car.z += nz * pen;
  const r = CAR.circleR;
  const cpx = px + nx * pen - nx * r, cpz = pz + nz * pen - nz * r;
  const rx = cpx - car.x, rz = cpz - car.z;
  const w = car.yawRate + car.spin;
  const vcx = car.vx + w * rz, vcz = car.vz - w * rx;
  const vn = vcx * nx + vcz * nz;
  if (vn >= 0) return;
  const invM = 1 / CAR.mass, invI = 1 / CAR.inertia;
  const rn = rz * nx - rx * nz;
  let j = (-(1 + WALL_E) * vn) / (invM + rn * rn * invI);
  const tx = -nz, tz = nx;
  const vt = vcx * tx + vcz * tz;
  const rt = rz * tx - rx * tz;
  let jt = -vt / (invM + rt * rt * invI);
  const mj = WALL_MU * j;
  jt = clamp(jt, -mj, mj);
  const Jx = j * nx + jt * tx, Jz = j * nz + jt * tz;
  car.vx += Jx * invM; car.vz += Jz * invM;
  car.spin = clamp(car.spin + (rz * Jx - rx * Jz) * invI, -4, 4);
  // crunch: crashing into a wall bleeds extra energy
  const loss = clamp(-vn / 90, 0, 0.35);
  car.vx *= 1 - loss; car.vz *= 1 - loss;
  car.wallHit = 0.3;
  const strength = -vn;
  if (strength > 1.5) events.push({ type: 'wall', car, strength, x: cpx, z: cpz });
}

export function collideCars(a, b, events) {
  const dx0 = a.x - b.x, dz0 = a.z - b.z;
  if (dx0 * dx0 + dz0 * dz0 > 49) return;
  const r2 = CAR.circleR * 2;
  const afx = Math.sin(a.heading), afz = Math.cos(a.heading);
  const bfx = Math.sin(b.heading), bfz = Math.cos(b.heading);
  const invM = 1 / CAR.mass, invI = 1 / CAR.inertia;
  let maxStrength = 0, hx = 0, hz = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const pax = a.x + afx * CAR.circleZ[i], paz = a.z + afz * CAR.circleZ[i];
      const pbx = b.x + bfx * CAR.circleZ[j], pbz = b.z + bfz * CAR.circleZ[j];
      let dx = pax - pbx, dz = paz - pbz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r2 * r2) continue;
      const dist = Math.sqrt(d2);
      let nx, nz;
      if (dist < 1e-4) { nx = 1; nz = 0; } else { nx = dx / dist; nz = dz / dist; }
      const pen = r2 - dist;
      a.x += nx * pen * 0.5; a.z += nz * pen * 0.5;
      b.x -= nx * pen * 0.5; b.z -= nz * pen * 0.5;
      const cx = (pax + pbx) * 0.5, cz = (paz + pbz) * 0.5;
      const rax = cx - a.x, raz = cz - a.z, rbx = cx - b.x, rbz = cz - b.z;
      const wa = a.yawRate + a.spin, wb = b.yawRate + b.spin;
      const vax = a.vx + wa * raz, vaz = a.vz - wa * rax;
      const vbx = b.vx + wb * rbz, vbz = b.vz - wb * rbx;
      const rvx = vax - vbx, rvz = vaz - vbz;
      const vn = rvx * nx + rvz * nz;
      if (vn >= 0) continue;
      const rna = raz * nx - rax * nz, rnb = rbz * nx - rbx * nz;
      const j0 = (-(1 + CAR_E) * vn) / (invM + invM + rna * rna * invI + rnb * rnb * invI);
      const tx = -nz, tz = nx;
      const vt = rvx * tx + rvz * tz;
      const rta = raz * tx - rax * tz, rtb = rbz * tx - rbx * tz;
      let jt = -vt / (invM + invM + rta * rta * invI + rtb * rtb * invI);
      const mj = CAR_MU * j0;
      jt = clamp(jt, -mj, mj);
      const Jx = j0 * nx + jt * tx, Jz = j0 * nz + jt * tz;
      a.vx += Jx * invM; a.vz += Jz * invM;
      b.vx -= Jx * invM; b.vz -= Jz * invM;
      a.spin = clamp(a.spin + (raz * Jx - rax * Jz) * invI, -3.5, 3.5);
      b.spin = clamp(b.spin - (rbz * Jx - rbx * Jz) * invI, -3.5, 3.5);
      if (-vn > maxStrength) { maxStrength = -vn; hx = cx; hz = cz; }
    }
  }
  if (maxStrength > 1.2) events.push({ type: 'car', a, b, strength: maxStrength, x: hx, z: hz });
}
