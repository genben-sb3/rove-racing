// AI driver: pure-pursuit along a precomputed racing line, following a
// grip-based speed profile, with overtaking and collision avoidance.
import { CAR, PHYS, SURFACES } from './config.js';
import { PIT } from './track.js';
import { fastLane } from './pit.js';
import { dcos, dsin } from './detmath.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class AIDriver {
  constructor(car, track, { skill = 0.9, aggression = 0.5, phase = 0 } = {}) {
    this.car = car;
    this.track = track;
    this.skill = skill;
    this.aggression = aggression;
    this.phase = phase;
    this.extra = 0;          // smoothed lateral deviation from the racing line (m)
    this.passSide = 0;       // -1 left, +1 right, 0 none
    this.passTimer = 0;
    this.clearTimer = 0;
    this.time = 0;
    this.ctl = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.following = false;
  }

  /** mode: 'race' | 'cooldown' */
  control(dt, cars, mode = 'race') {
    const { car, track, ctl } = this;
    const line = track.line;
    const N = track.N, L = track.length, ds = L / N;
    const q = car.q;
    ctl.handbrake = false;
    if (q.i === undefined) { ctl.steer = 0; ctl.throttle = 0; ctl.brake = 0; return ctl; }
    this.time += dt;

    const vf = Math.max(car.vf, 0);
    const iLook = (q.i + Math.max(1, Math.round((6 + vf * 0.32) / ds))) % N;
    // hold the grid lane for the first seconds, then blend onto the racing line
    if (this.startD === undefined) this.startD = q.d;
    const lineD = line.off[iLook];
    const bl = clamp((this.time - 3.2) / 5, 0, 1);
    let desired = bl >= 1 ? lineD : this.startD + (lineD - this.startD) * (bl * bl * (3 - 2 * bl));
    const minSep = CAR.width + 1.15 - 0.55 * this.aggression;
    let lim = Math.max(2, q.hw - 1.7);
    let limR = lim;
    // ---- pit lane: head for the entry when boxing, and stay in the lane until the exit
    const onPitRoad = q.pit && q.d > q.hw + 0.5;
    const pitting = mode === 'race' && car.pit && ((car.pit.want && q.u > PIT.u0 - 170 && q.u < PIT.u1) || onPitRoad);
    if (pitting) {
      if (track.pitActive[iLook]) { desired = fastLane(track, iLook); limR = track.pitOuter[iLook] - 1.4; }
      else desired = Math.min(q.hw - 2, Math.max(desired, q.hw - 3.5));
    }
    const lineCurv = line.curv[iLook];
    const canPass = (lineCurv < 0.0065 || vf < 20) && !car.noPass;

    // ---- traffic -------------------------------------------------------
    const range = 16 + vf * 0.55;
    let blocker = null, blockGap = Infinity, trafficLimit = Infinity;
    let target = desired;
    let guardLeft = false, guardRight = false;
    for (let k = 0; k < cars.length; k++) {
      const o = cars[k];
      if (o === car || o.q.i === undefined || o.recovered) continue;
      let dso = o.q.s - q.s;
      if (dso > L / 2) dso -= L; else if (dso < -L / 2) dso += L;
      const dLat = o.q.d - q.d;
      if (dso > -5.5 && dso < 5.5 && Math.abs(dLat) < minSep + 0.9) {
        if (dLat > 0) guardRight = true; else guardLeft = true;
      }
      if (dso > -1 && dso < range) {
        const gap = dso - CAR.length;
        const sepToTarget = Math.abs(o.q.d - target);
        const sepNow = Math.abs(dLat);
        if ((sepToTarget < minSep || sepNow < minSep) && gap < blockGap) { blocker = o; blockGap = gap; }
        // every car ahead in my lane limits my speed to what I can still shed by braking
        // much slower cars (spun, rejoining) get a wider berth since they may move across
        const margin = minSep + 0.3 + clamp((vf - Math.max(0, o.vf) - 12) * 0.12, 0, 5.5);
        if (sepNow < margin) {
          // watch the brake lights: expect the car ahead to keep slowing for a moment
          const ahead = Math.max(0, o.vf + Math.min(0, o.accelLong) * 0.45);
          const lim = ahead + Math.sqrt(2 * 14 * Math.max(0, gap - 5));
          if (lim < trafficLimit) trafficLimit = lim;
        }
      }
    }

    if (blocker && canPass && !pitting) {
      const od = blocker.q.d;
      if (this.passSide === 0 || this.passTimer <= 0) {
        const leftT = od - minSep - 0.2, rightT = od + minSep + 0.2;
        const leftOk = leftT > -lim, rightOk = rightT < lim;
        let side = 0;
        if (leftOk && rightOk) side = Math.abs(leftT - desired) <= Math.abs(rightT - desired) ? -1 : 1;
        else if (leftOk) side = -1;
        else if (rightOk) side = 1;
        this.passSide = side;
        this.passTimer = 1.6;
      }
      if (this.passSide !== 0) {
        target = this.passSide < 0 ? od - minSep - 0.2 : od + minSep + 0.2;
        target = clamp(target, -lim, lim);
      }
      this.clearTimer = 0;
    } else {
      this.clearTimer += dt;
      if (this.clearTimer > 0.7) this.passSide = 0;
    }
    this.passTimer -= dt;

    // never steer into a car that is alongside
    if (pitting) target = desired;
    if (guardRight) target = Math.min(target, q.d - 0.6);
    if (guardLeft) target = Math.max(target, q.d + 0.6);
    target = clamp(target, -lim, Math.max(lim, limR));

    const extraTarget = clamp(target - desired, -2 * lim, 2 * lim);
    const rate = 4.2 + 2.5 * this.aggression;
    this.extra += clamp(extraTarget - this.extra, -rate * dt, rate * dt);

    // ---- steering (pure pursuit) --------------------------------------
    const tx = track.cx[iLook] + track.nx[iLook] * (desired + this.extra);
    const tz = track.cz[iLook] + track.nz[iLook] * (desired + this.extra);
    const fx = dsin(car.heading), fz = dcos(car.heading);
    const rx = -fz, rz = fx;
    const dx = tx - car.x, dz = tz - car.z;
    const fwd = dx * fx + dz * fz;
    const right = dx * rx + dz * rz;
    const L2 = Math.max(1, dx * dx + dz * dz);
    let steer, kappa;
    if (fwd < 0.5 && L2 > 4) { steer = Math.sign(right) || 1; kappa = 0.06; }
    else { kappa = Math.abs((2 * right) / L2); steer = ((2 * right) / L2) * Math.max(vf, 2.5) / car.yawCap; }
    ctl.steer = clamp(steer, -1, 1);

    // ---- speed ----------------------------------------------------------
    const iSpd = (q.i + Math.round((4 + vf * 0.28) / ds)) % N;
    const wob = 1 + 0.012 * dsin(this.time * 0.35 + this.phase);
    // worn / cold tyres and a damaged wing lower the pace
    const gripK = car.gripFactor !== undefined ? car.gripFactor * (1 - 0.18 * (car.damage || 0)) : 1;
    let vt = line.speed[iSpd] * this.skill * wob * Math.sqrt(gripK);
    // cautious when away from the racing line (e.g. while overtaking)
    const offLine = Math.abs(q.d - line.off[q.i]);
    vt *= 1 - clamp((offLine - 1.0) * 0.05, 0, 0.3);
    // opening lap: everyone is bunched up and off line - brake a little earlier
    if (car.lapsDone === 0 && this.time < 30) vt *= 0.95;
    // grip-aware limit from the curvature we are actually commanding
    const sg = (SURFACES[car.surface] ? SURFACES[car.surface].grip : 1) * gripK;
    const dn = kappa - 0.84 * PHYS.gripAero * sg;
    if (dn > 1e-6) vt = Math.min(vt, Math.sqrt((0.84 * PHYS.gripBase * sg) / dn));
    if (car.surface === 'grass' || car.surface === 'gravel') vt = Math.min(vt, 38);
    if (mode === 'cooldown') vt = Math.min(vt, 42);
    if (car.yellowHere) vt *= 0.9;                                   // lift under yellow
    if (car.blue) vt *= 0.93;                                        // blue flag: let the leaders by
    if (car.speedCap < Infinity) vt = Math.min(vt, car.speedCap - 0.5); // VSC delta
    if (car.isSafetyCar) vt = Math.min(vt, 58);
    if (pitting) {
      // brake for the limiter line, then hold the limit
      const toLimiter = PIT.limiterU0 - q.u;
      if (q.u < PIT.limiterU1) vt = Math.min(vt, PHYS.pitLimit - 0.6 + Math.sqrt(2 * 11 * Math.max(0, toLimiter - 8)));
    }

    this.following = false;
    if (trafficLimit < vt) { vt = trafficLimit; this.following = true; }
    // alongside cars in a corner: don't carry too much extra speed
    if (Math.abs(car.vl) > 4) vt = Math.min(vt, Math.max(20, vf - 3));

    if (vf > vt + 0.6) { ctl.brake = clamp((vf - vt) / 2.6, 0, 1); ctl.throttle = 0; }
    else { ctl.brake = 0; ctl.throttle = clamp(0.35 + (vt - vf) * 0.45, 0, 1); }
    return ctl;
  }
}
