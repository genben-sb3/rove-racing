// Car dynamics (two models) plus collisions.
//  - 'sim':    planar bicycle model: slip-angle tyre forces (Pacejka-style curve), friction ellipse,
//              longitudinal load transfer, downforce, brake bias, wheel lock / wheelspin,
//              driver aids (traction control, ABS, stability control), tyre wear + temperature, fuel, damage.
//  - 'arcade': the original forgiving model (steering sets a target yaw rate).
// Heading t: forward = (sin t, cos t); right = (-cos t, sin t).
// Positive yaw rate = heading increasing = turning LEFT. steer > 0 = steer RIGHT.
import { CAR, PHYS, SIM, PIT, SURFACES, GEAR_LIMITS } from './config.js';
import { freshTyres, axleGrip, updateAxle, wobble, tri } from './tyres.js';
import { wetAt } from './weather.js';
import { setupPull } from './setup.js';
import { freshDamage, aeroFactors, severity, applyImpact, updateDamage } from './damage.js';
import { datan, datan2, dcos, dhypot, dsin, dtan } from './detmath.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (cur, target, rate, dt) => {
  const d = target - cur;
  const m = rate * dt;
  return Math.abs(d) <= m ? target : cur + Math.sign(d) * m;
};

const G = 9.81;
export { SIM };
const pac = (alpha, fmax) => fmax * dsin(SIM.C * datan(SIM.B * alpha));
// Simulator mode: the stricter tyre curve (peak slip ~6.5 deg, ~76 % grip when fully sliding)
const pacPro = (alpha, fmax) => fmax * dsin(1.45 * datan(17 * alpha));
/** Simulator mode: tyre load sensitivity - a wheel loaded above its static load grips less per newton. */
const loadMu = (fz, fz0) => clamp(1 - SIM.loadSens * (fz / fz0 - 1), 0.6, 1.25);
/** Lateral acceleration limit (m/s^2) of a fresh car at speed v. */
export const latLimit = (v) => SIM.mu * (G + SIM.down * v * v);

export class Car {
  constructor(info) {
    Object.assign(this, info); // id, name, code, num, team, isPlayer, skill...
    this.x = 0; this.z = 0; this.heading = 0;
    this.vx = 0; this.vz = 0;
    this.yawRate = 0; this.spin = 0;
    this.steer = 0; this.throttle = 0; this.brake = 0; this.hb = 0;
    this.speed = 0; this.vf = 0; this.vl = 0;
    this.gear = 0; this.rpmNorm = 0.05;
    this.manual = false; this.manualGear = 1; this.shiftHeld = false;   // manual gearbox (player option)
    this.y = 0;                                 // road height under the car (hills)
    this.wind = 0;                              // crosswind acting on the car (m/s^2, track-right)
    this.wet = 0; this.rain = 0;                // road wetness under the car, rain intensity
    this.su = null;                             // setup factors (setup.js); null = baseline physics
    this.surface = 'asphalt';
    this.slide = 0; this.yawCap = 1; this.latFactor = 1;
    this.tow = 0; this.limiter = false;
    this.accelLong = 0; this.accelLat = 0;     // for body pitch/roll visuals
    this.axF = 0;                               // filtered longitudinal accel for load transfer
    this.q = {}; this.hint = -1;
    this.wallHit = 0;                           // timers for fx
    // simulation state
    this.model = this.model || 'sim';
    this.assist = this.assist || { tc: true, abs: true, stab: true };
    this.tyres = freshTyres('medium');
    this.wearMult = 0;
    this.fuel = 0;                              // kg
    this.damage = 0;                            // overall severity 0..1 (HUD / AI)
    this.dmg = freshDamage();                   // per component
    this.damageOn = true;
    this.retired = false; this.retireReason = '';
    this.drs = 0; this.drsOpen = false;         // DRS flap (0 closed .. 1 open)
    this.speedCap = Infinity;                   // VSC / safety car limit (m/s)
    this.lockF = 0; this.lockR = 0; this.slipF = 0; this.slipR = 0; this.tcCut = 0; this.absOn = 0;
    // race state (managed by race.js)
    this.progress = 0; this.prevProgress = 0; this.lapsDone = 0;
    this.finished = false; this.finishTime = 0; this.cpPassed = 0;
    this.lapTimes = []; this.bestLap = Infinity; this.lapStart = 0; this.lastLap = 0;
    this.cpSplits = [];
    this.stuckTimer = 0; this.troubleTimer = 0;
  }

  place(x, z, heading, speed = 0) {
    this.x = x; this.z = z; this.heading = heading;
    this.vx = dsin(heading) * speed; this.vz = dcos(heading) * speed;
    this.yawRate = 0; this.spin = 0; this.steer = 0; this.throttle = 0; this.brake = 0; this.hb = 0;
    this.speed = speed; this.vf = speed; this.vl = 0; this.slide = 0; this.surface = 'asphalt';
    this.axF = 0;
    this.hint = -1;
  }

  /** Average grip factor of the tyres (for AI pace and HUD). */
  get gripFactor() { return (axleGrip(this.tyres, true, this.wet, this.speed) + axleGrip(this.tyres, false, this.wet, this.speed)) / 2; }
}

/** Advance one car by dt. ctl = { steer(-1..1, + = right), throttle, brake, handbrake } */
export function stepCar(car, dt, track, ctl, events) {
  // where are we?
  const q = track.query(car.x, car.z, car.hint, car.q);
  car.q = q; car.hint = q.i;
  car.surface = track.surface(q);
  car.y = q.h || 0;
  // surface hazards (oil, dirt, bumps) scale the grip; crosswind zones push sideways
  const hzGrip = track.hazardGrip ? track.hazardGrip(q) : 1;
  const surf0 = SURFACES[car.surface];
  let surf = hzGrip === 1 ? surf0 : { grip: surf0.grip * hzGrip, drag: surf0.drag, power: surf0.power };
  if (car.su && (hzGrip === 0.9 || car.surface === 'curb')) {
    // bumps and curbs: a stiff car loses more grip there, a soft one less
    const loss = (car.surface === 'curb' ? 1 - surf0.grip : 0) + (hzGrip === 0.9 ? 0.1 : 0);
    surf = { grip: Math.max(0.3, surf.grip - loss * (car.su.rough - 1)), drag: surf0.drag, power: surf0.power };
  }
  car.wind = track.windAt ? track.windAt(q.s) : 0;
  car.wet = wetAt(track, q); car.rain = track.rainNow || 0;
  car.limiter = car.human || car.limitPit ? track.inPitLane(q) : false;
  car.drs += ((car.drsOpen ? 1 : 0) - car.drs) * Math.min(1, 9 * dt);
  updateDamage(car, dt, events);

  // grid hold (countdown): car stays put, engine can still rev
  if (car.hold) {
    car.vx = car.vz = 0; car.speed = car.vf = car.vl = 0;
    car.yawRate = car.spin = 0;
    car.steer = approach(car.steer, clamp(ctl.steer, -1, 1), 6, dt);
    car.throttle = approach(car.throttle, clamp(ctl.throttle, 0, 1), 7, dt);
    car.brake = approach(car.brake, clamp(ctl.brake, 0, 1), 9, dt);
    car.hb = 0; car.slide = 0; car.accelLong *= 0.9; car.accelLat *= 0.9;
    car.rpmNorm += (0.1 + 0.6 * car.throttle - car.rpmNorm) * Math.min(1, 10 * dt);
    car.gear = car.manual ? car.manualGear : car.throttle > 0.05 ? 1 : 0;
    return;
  }

  // ---- manual gearbox: paddles / keys shift once per press; a downshift that would over-rev is refused
  if (car.manual) {
    const up = !!ctl.shiftUp, down = !!ctl.shiftDown;
    if (up && !car.shiftHeld && car.manualGear < GEAR_LIMITS.length) car.manualGear++;
    else if (down && !car.shiftHeld && car.manualGear > 1 && Math.abs(car.vf) < GEAR_LIMITS[car.manualGear - 2] * 1.06) car.manualGear--;
    car.shiftHeld = up || down;
  }

  // ---- input smoothing
  const speed0 = dhypot(car.vx, car.vz);
  const steerTarget = clamp(ctl.steer, -1, 1);
  const releasing = steerTarget === 0 || Math.sign(steerTarget) !== Math.sign(car.steer);
  const steerRate = releasing ? 9 : 5.4 / (1 + speed0 / 55);
  car.steer = approach(car.steer, steerTarget, steerRate, dt);
  car.throttle = approach(car.throttle, clamp(ctl.throttle, 0, 1), ctl.throttle > car.throttle ? 7 : 12, dt);
  car.brake = approach(car.brake, clamp(ctl.brake, 0, 1), ctl.brake > car.brake ? 9 : 14, dt);
  car.hb = approach(car.hb, ctl.handbrake ? 1 : 0, 10, dt);

  if (car.model === 'sim') stepSim(car, dt, surf);
  else stepArcade(car, dt, surf);
  car.wallHit = Math.max(0, car.wallHit - dt);
  updateGearbox(car, dt);
}

/** Split a longitudinal force request against the remaining tyre force (friction ellipse). */
function combine(req, fy, fmax, assist, out, minFrac = 0.22, roomFrac = 0.96) {
  if (fmax < 1) { out.fx = 0; out.fy = 0; out.slip = 0; out.cut = 0; return out; }
  out.cut = 0;
  if (assist) {
    // ABS / TC: only use what the ellipse has left, never lock or spin
    const room = Math.sqrt(Math.max(0, fmax * fmax - fy * fy));
    const lim = Math.max(minFrac * fmax, roomFrac * room);
    if (Math.abs(req) > lim) { out.cut = 1 - lim / Math.abs(req); req = Math.sign(req) * lim; }
  }
  const ra = Math.abs(req);
  if (ra > fmax) {
    // locked wheel / wheelspin: sliding friction and very little side grip left
    out.fx = Math.sign(req) * 0.84 * fmax;
    out.fy = clamp(fy, -0.3 * fmax, 0.3 * fmax);
    out.slip = Math.min(1, 0.45 + (ra / fmax - 1) * 2);
    return out;
  }
  const fyMax = Math.sqrt(fmax * fmax - ra * ra);
  out.fx = req; out.fy = clamp(fy, -fyMax, fyMax); out.slip = 0;
  return out;
}
const CF = {}, CR = {};

function stepSim(car, dt, surf) {
  const thr = car.throttle, brk = car.brake;
  const h = car.heading;
  const fx = dsin(h), fz = dcos(h);
  const rx = -fz, rz = fx;
  const u = car.vx * fx + car.vz * fz;      // forward speed
  const v = car.vx * rx + car.vz * rz;      // sideways speed (+ right)
  const speed = dhypot(u, v);
  const m = SIM.baseMass + car.fuel;
  // collisions write an angular impulse into `spin`; fold it into the yaw rate
  let r = car.yawRate + car.spin;
  car.spin = 0;

  // ---- steering: full input = a bit beyond the grip limit at this speed (pad/keyboard friendly)
  const vv = Math.max(Math.abs(u), 1);
  // full lock = geometric angle for the grip limit + a slip allowance that shrinks with speed,
  // so the same input is calm at 300 km/h and still lively in hairpins
  // (Simulator mode: more lock than the grip allows, so the car can be overdriven)
  const pro = !!car.pro;
  const dFull = pro
    ? Math.min(CAR.steerLock, (SIM.L * latLimit(vv) * 1.35) / (vv * vv) + 0.05 + 0.075 * clamp(1 - vv / 50, 0, 1))
    : Math.min(CAR.steerLock, (SIM.L * latLimit(vv) * 0.98) / (vv * vv) + 0.035 + 0.075 * clamp(1 - vv / 50, 0, 1));
  const dm = car.dmg;
  let delta = car.steer * dFull + 0.05 * (dm.susp[1] - dm.susp[0]);  // bent front suspension pulls

  const uAbs = Math.max(Math.abs(u), 5);
  const vFa = v - r * SIM.a, vRa = v + r * SIM.b;  // sideways speed at the axles
  const betaF = datan2(vFa, uAbs), betaR = datan2(vRa, uAbs);
  if (car.assist.stab && u > 3) delta = clamp(delta, betaF - 0.13, betaF + 0.13);
  // slip angles: direction of the tyre's sideways sliding relative to where it points
  const aF = betaF - delta * (u >= 0 ? 1 : -1);
  const aR = betaR;

  // ---- loads: static + downforce + longitudinal transfer
  const su = car.su;
  let down = SIM.baseMass * SIM.down * speed * speed;  // N  (SIM.down is m/s^2 per (m/s)^2)
  if (su) down *= su.down;
  const af = aeroFactors(dm);
  const downF = down * SIM.aeroF * af.front, downR = down * (1 - SIM.aeroF) * af.rear * (1 - 0.35 * car.drs);
  const dz = (m * car.axF * SIM.h) / SIM.L;
  // hills: a crest lightens the car, a compression presses it down; a slope pulls along the road
  const slope = car.q.slope || 0;
  const loadK = su ? clamp(1 + ((u * u * (car.q.vk || 0)) / G) * su.crest, 0.55, 1.45) : clamp(1 + (u * u * (car.q.vk || 0)) / G, 0.55, 1.45);
  const FzF = Math.max(0.15 * m * G, ((m * G * SIM.b) / SIM.L) * loadK + downF - dz);
  const FzR = Math.max(0.15 * m * G, ((m * G * SIM.a) / SIM.L) * loadK + downR + dz);
  // worn-out tyres: grip flickers and the car twitches
  car.tyreClock = (car.tyreClock || 0) + dt;
  const wbF = wobble(car.tyres.wearF), wbR = wobble(car.tyres.wearR), tck = car.tyreClock;
  const gF = axleGrip(car.tyres, true, car.wet, speed) * surf.grip * (1 - 0.14 * wbF * (0.5 + 0.5 * tri(tck * 1.8)));
  const gR = axleGrip(car.tyres, false, car.wet, speed) * surf.grip * (1 - 0.14 * wbR * (0.5 + 0.5 * tri(tck * 1.55 + 0.2)));
  // punctured / bent corners lose grip on their axle
  const pF = Math.max(dm.punct[0], dm.punct[1]), pR = Math.max(dm.punct[2], dm.punct[3]);
  // lateral load transfer onto the outside wheels (per axle by the roll stiffness share): a kart's inside
  // rear lifts in fast corners; Simulator mode adds load sensitivity - an unevenly loaded axle grips less
  let gzF = FzF, gzR = FzR, rIn = 0;
  if (pro || SIM.solidAxle) {
    const dLat = m * Math.abs(car.accelLat) * SIM.hLat;
    const tF = (dLat * SIM.rollF) / SIM.trackF, tR = (dLat * (1 - SIM.rollF)) / SIM.trackR;
    const f0 = (m * G * SIM.b) / SIM.L / 2, r0 = (m * G * SIM.a) / SIM.L / 2;
    const fIn = Math.max(0, FzF / 2 - tF), fOut = FzF - fIn;
    rIn = Math.max(0, FzR / 2 - tR);
    const rOut = FzR - rIn;
    if (pro) {
      gzF = fIn * loadMu(fIn, f0) + fOut * loadMu(fOut, f0);
      gzR = rIn * loadMu(rIn, r0) + rOut * loadMu(rOut, r0);
    }
    car.liftR = 1 - rIn / Math.max(1, FzR / 2);   // inside rear unloaded (1 = in the air): telemetry + visuals
  } else car.liftR = 0;   // inside rear unloaded (1 = in the air): telemetry + visuals
  const FmF = SIM.mu * SIM.gripF * gzF * gF * (1 - 0.45 * pF) * (1 - 0.15 * Math.max(dm.susp[0], dm.susp[1]));
  const FmR = SIM.mu * SIM.gripR * gzR * gR * (1 - 0.45 * pR) * (1 - 0.15 * Math.max(dm.susp[2], dm.susp[3]));

  // ---- pure lateral tyre forces (+ right)
  const FyF0 = pro ? -pacPro(aF, FmF) : -pac(aF, FmF);
  const FyR0 = pro ? -pacPro(aR, FmR) : -pac(aR, FmR);

  // ---- longitudinal requests
  const sgnU = u >= 0 ? 1 : -1;
  let drive = 0;
  if (thr > 0.02 && u > -0.8) drive = thr * Math.min(m * 15, (SIM.baseMass * PHYS.power) / Math.max(u, 3)) * surf.power * gearPower(car, u);
  if (su) drive *= setupPull(su, u);
  let cap = car.limiter ? Math.min(PHYS.pitLimit, car.speedCap) : car.speedCap;
  if (car.manual) cap = Math.min(cap, GEAR_LIMITS[car.manualGear - 1]);   // rev limiter
  if (u > cap - 1.5) drive *= u > cap ? 0 : 0.25;
  drive *= 1 - car.hb;
  let brakeTotal = 0;
  if (brk > 0.02 && u > 0.3) brakeTotal = brk * 1.12 * SIM.mu * (m * G + down);
  if (thr > 0.02 && u < -0.3) brakeTotal = Math.max(brakeTotal, thr * m * 8);
  if (u > cap + 0.5) brakeTotal += m * Math.min(10, (u - cap) * 4);
  if (brk > 0.02 && u <= 0.8 && thr < 0.02) drive = -brk * 7.5 * m * Math.max(0, 1 - Math.max(0, -u) / PHYS.reverseMax) * surf.power;
  const bias = su ? su.bias : pro ? SIM.proBias : SIM.brakeBias;
  const bF = brakeTotal * bias;
  const bR = brakeTotal * (1 - bias) + (car.hb > 0.05 && Math.abs(u) > 1 ? car.hb * m * 30 : 0);

  combine(-sgnU * bF, FyF0, FmF, car.assist.abs, CF);
  const rearReq = drive - sgnU * bR;
  const rearAssist = car.hb > 0.05 ? false : rearReq > 0 ? car.assist.tc : car.assist.abs;
  // rear: TC keeps almost no floor; ABS leaves extra room for side grip (the rear goes light under braking)
  combine(rearReq, FyR0, FmR, rearAssist, CR, rearReq > 0 ? 0.06 : 0.15, rearReq > 0 ? 0.96 : 0.85);
  car.tcCut = rearReq > 0 ? CR.cut : 0;
  car.absOn = Math.max(CF.cut, rearReq < 0 ? CR.cut : 0);

  // ---- body forces and yaw moment
  const cd = dcos(delta), sd = dsin(delta);
  const FfF = CF.fx * cd - CF.fy * sd, FrF = CF.fx * sd + CF.fy * cd;
  let Ff = FfF + CR.fx;
  const Fr = FrF + CR.fy;
  let Mr = SIM.a * FrF - SIM.b * CR.fy;                 // + = turning right
  // a flat tyre drags on its side; bent rear suspension steers the car
  if (u > 0.5) {
    for (let w = 0; w < 4; w++) {
      if (!dm.punct[w]) continue;
      const res = m * 0.8 * dm.punct[w];
      Ff -= res;
      Mr += (w & 1 ? 0.8 : -0.8) * res;
    }
    Mr += 9000 * (dm.susp[3] - dm.susp[2]) * Math.min(1, u / 30);
    Mr += 7000 * Math.max(wbF, wbR) * tri(tck * 1.13) * Math.min(1, u / 30);
  }
  // solid rear axle (kart): both rear wheels turn at the same speed, so in a corner the inside one scrubs
  // and holds the yaw back - until it lifts off the ground. This is what keeps a light, low-inertia kart
  // from spinning when it is turned in hard.
  if (SIM.solidAxle && rIn > 0 && u > 0.5) {
    const slipL = (Math.abs(r) * SIM.trackR) / Math.max(u, 3);
    const fs = Math.min(SIM.mu * rIn * gR, SIM.axleK * slipL * rIn);
    Mr += (r > 0 ? 1 : r < 0 ? -1 : 0) * fs * SIM.trackR;
    Ff -= 0.5 * fs;
  }
  if (car.assist.stab && u > 5) {
    const ex = aR - clamp(aR, -0.08, 0.08);            // rear sliding towards / beyond the peak
    Mr += 150000 * ex;
  }
  // rolling resistance (applied with the brakes below so it cannot reverse the car)
  const roll = m * PHYS.rolling;

  const ax = Ff / m - G * slope, ay = Fr / m;
  let nvx = car.vx + (fx * ax + rx * ay) * dt + car.q.nx * car.wind * dt;
  let nvz = car.vz + (fz * ax + rz * ay) * dt + car.q.nz * car.wind * dt;

  // ---- yaw
  let nr = r - (Mr / CAR.inertia) * dt;
  const kb = clamp((Math.abs(u) - 1.5) / 4.5, 0, 1);    // low speed: blend to kinematic steering
  const rKin = -(u * dtan(car.steer * CAR.steerLock)) / SIM.L;
  nr = rKin + (nr - rKin) * kb;
  nr = clamp(nr, -6, 6);
  car.yawRate = nr;
  car.heading += nr * dt;

  // ---- re-express velocity in the new heading frame
  const nfx = dsin(car.heading), nfz = dcos(car.heading);
  const nrx = -nfz, nrz = nfx;
  let nu = nvx * nfx + nvz * nfz;
  let nv = nvx * nrx + nvz * nrz;
  if (kb < 1) nv *= kb + (1 - kb) / (1 + 10 * dt);  // decay without exp(): bit-identical in JS and C++
  // braking must not push the car backwards; rolling resistance likewise
  if (brakeTotal > 0 && nu * u < 0) nu = 0;
  const rd = (roll / m) * dt;
  nu = Math.abs(nu) <= rd ? 0 : nu - Math.sign(nu) * rd;
  // aero drag (slipstream reduces it, a broken wing adds a little) + surface drag
  const dragC = su ? PHYS.drag * su.drag : PHYS.drag;
  const dragK = Math.max(0, 1 - (dragC * (1 - 0.45 * car.tow) * af.drag * (1 - 0.2 * car.drs) * (SIM.baseMass / m) * speed + surf.drag) * dt);
  nu *= dragK; nv *= dragK;
  const vx = nfx * nu + nrx * nv, vz = nfz * nu + nrz * nv;

  car.axF += ((nu - u) / dt - car.axF) * Math.min(1, 12 * dt);
  car.accelLong += ((nu - u) / dt - car.accelLong) * Math.min(1, 8 * dt);
  car.accelLat += (-nr * nu - car.accelLat) * Math.min(1, 8 * dt);
  car.vx = vx; car.vz = vz;
  car.x += vx * dt; car.z += vz * dt;
  car.vf = nu; car.vl = nv;
  car.speed = dhypot(vx, vz);

  // ---- tyre state, telemetry for AI / HUD / fx
  const slideF = CF.slip + Math.max(0, Math.abs(aF) - 0.13) * 4;
  const slideR = CR.slip + Math.max(0, Math.abs(aR) - 0.11) * 4;
  car.lockF = CF.slip; car.lockR = CR.slip;
  car.slipF = aF; car.slipR = aR;
  const onTyres = car.speed > 1;
  if (onTyres) {
    updateAxle(car.tyres, true, dhypot(CF.fx, CF.fy) / Math.max(1, FmF), Math.min(1, slideF), car.speed, dt, car.wearMult, car.wet, car.rain);
    updateAxle(car.tyres, false, dhypot(CR.fx, CR.fy) / Math.max(1, FmR), Math.min(1, slideR), car.speed, dt, car.wearMult, car.wet, car.rain);
  }
  car.slide = Math.min(1, Math.max(slideF, slideR) * 1.4 + Math.max(0, Math.abs(nv) - 2.5) / 5);
  car.yawCap = Math.max(0.05, (latLimit(Math.max(4, Math.abs(nu))) * Math.min(gF, gR)) / Math.max(4, Math.abs(nu)));
  const rx2 = CR.fx / Math.max(1, FmR);
  car.latFactor = Math.sqrt(Math.max(0, 1 - rx2 * rx2));
}

function stepArcade(car, dt, surf) {
  const h = car.heading;
  const fx = dsin(h), fz = dcos(h);
  const rx = -fz, rz = fx;
  const vf = car.vx * fx + car.vz * fz;
  const vl = car.vx * rx + car.vz * rz;
  const speed = dhypot(car.vx, car.vz);
  const thr = car.throttle, brk = car.brake;

  // ---- grip
  const dmA = car.dmg;
  const gf = car.gripFactor * (1 - 0.12 * car.damage) * (1 - 0.3 * Math.max(...dmA.punct));
  const slopeA = car.q.slope || 0;
  const loadKA = clamp(1 + (vf * vf * (car.q.vk || 0)) / G, 0.55, 1.45);
  const suA = car.su;
  const gripMax = (PHYS.gripBase * loadKA + (suA ? PHYS.gripAero * suA.down : PHYS.gripAero) * speed * speed) * surf.grip * gf;

  // ---- longitudinal
  let engineA = 0, brakeA = 0;
  if (thr > 0.02) {
    if (vf < -0.8) brakeA = thr * gripMax * 0.6;
    else engineA = thr * Math.min(PHYS.accelMax, PHYS.power / Math.max(vf, 3)) * surf.power * gearPower(car, vf);
    if (suA) engineA *= setupPull(suA, vf);
  }
  if (brk > 0.02) {
    if (vf > 0.8) brakeA = Math.max(brakeA, brk * (PHYS.brakeBase + PHYS.brakeAero * speed * speed) * surf.grip);
    else if (thr < 0.02) engineA = -brk * 7.5 * Math.max(0, 1 - Math.max(0, -vf) / PHYS.reverseMax) * surf.power;
  }
  engineA *= 1 - car.hb;
  brakeA += car.hb * 9;
  let capA = car.limiter ? Math.min(PHYS.pitLimit, car.speedCap) : car.speedCap;
  if (car.manual) capA = Math.min(capA, GEAR_LIMITS[car.manualGear - 1]);   // rev limiter
  if (vf > capA - 1.5) {
    engineA *= vf > capA ? 0 : 0.25;
    if (vf > capA + 0.5) brakeA += Math.min(10, (vf - capA) * 4);
  }

  // traction circle: braking/accelerating reduces what is left for cornering
  const used = Math.max(Math.abs(engineA) * 0.75, brakeA);
  const f = Math.min(0.88, used / (gripMax * 1.05));
  const latFactor = Math.sqrt(1 - f * f);
  car.latFactor = latFactor;

  let nvf = vf + (engineA - G * slopeA) * dt;
  const dec = (brakeA + PHYS.rolling) * dt;
  if (Math.abs(nvf) <= dec) nvf = 0; else nvf -= Math.sign(nvf) * dec;

  // ---- yaw (steering is a fraction of available cornering grip)
  const absV = Math.abs(nvf);
  const sgn = nvf >= -0.05 ? 1 : -1;
  const gripLat = gripMax * latFactor;
  const kinMax = (absV * dtan(CAR.steerLock)) / CAR.wheelbase;
  const gripYaw = gripLat / Math.max(absV, 4);
  const yawMag = Math.min(kinMax, gripYaw);
  car.yawCap = Math.max(0.05, yawMag);
  let yawTarget = -car.steer * sgn * yawMag;
  if (car.hb > 0.05) yawTarget += -car.steer * car.hb * Math.min(1, absV / 12) * 1.5;
  car.yawRate += (yawTarget - car.yawRate) * ((14 * dt) / (1 + 14 * dt));
  car.spin /= 1 + 2 * dt;
  car.heading += (car.yawRate + car.spin) * dt;

  // ---- re-project velocity on the new heading and apply lateral tyre grip
  const wvx = fx * nvf + rx * vl;
  const wvz = fz * nvf + rz * vl;
  const nfx = dsin(car.heading), nfz = dcos(car.heading);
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

  let vx = nfx * vf2 + nrx * vl2 + car.q.nx * car.wind * dt;
  let vz = nfz * vf2 + nrz * vl2 + car.q.nz * car.wind * dt;
  const dragK = Math.max(0, 1 - ((suA ? PHYS.drag * suA.drag : PHYS.drag) * (1 - 0.45 * car.tow) * (1 - 0.2 * car.drs) * speed + surf.drag) * dt);
  vx *= dragK; vz *= dragK;

  // accelerations for visuals
  car.accelLong += ((vf2 - vf) / dt - car.accelLong) * Math.min(1, 8 * dt);
  car.accelLat += (((car.yawRate + car.spin) * -vf2) - car.accelLat) * Math.min(1, 8 * dt);

  car.vx = vx; car.vz = vz;
  car.x += vx * dt; car.z += vz * dt;

  car.vf = vf2 * dragK; car.vl = vl2 * dragK;
  car.speed = dhypot(vx, vz);
  // tyre wear / temperature (usage estimated from the traction circle)
  const usage = Math.min(1.2, dhypot(used, Math.abs(car.yawRate * vf2)) / Math.max(1, gripMax));
  const sl = Math.min(1, Math.max(0, Math.abs(vl2) - 1.5) / 4);
  updateAxle(car.tyres, true, usage, sl, car.speed, dt, car.wearMult, car.wet, car.rain);
  updateAxle(car.tyres, false, usage, sl, car.speed, dt, car.wearMult, car.wet, car.rain);
  car.slide = Math.min(1, Math.abs(vl2) / 4 + car.hb * (car.speed > 8 ? 0.8 : 0) + (brk > 0.9 && car.speed > 40 ? 0.3 : 0));

}

/**
 * Manual gearbox: share of the engine's pull available in the chosen gear. 1 in automatic mode.
 * Below the gear's working band (previous gear's limit x 0.6) the engine lugs and the pull fades;
 * the rev limiter itself is a speed cap in the longitudinal model.
 */
export function gearPower(car, v) {
  if (!car.manual || car.manualGear <= 1) return 1;
  const low = GEAR_LIMITS[car.manualGear - 2] * 0.6;
  return clamp(Math.abs(v) / low, 0.25, 1);
}

function updateGearbox(car, dt) {
  // ---- gearbox / rpm (cosmetic + engine sound; in manual mode the gear is the driver's choice)
  const thr = car.throttle;
  const av = Math.abs(car.vf);
  let gear = 1;
  if (car.manual) gear = car.manualGear;
  else while (gear < GEAR_LIMITS.length && av > GEAR_LIMITS[gear - 1]) gear++;
  const hi = GEAR_LIMITS[gear - 1];
  const lo = gear === 1 ? 0 : GEAR_LIMITS[gear - 2] * 0.74;
  let target = gear === 1 ? 0.12 + 0.88 * (av / hi) : 0.58 + 0.42 * clamp((av - lo) / (hi - lo), 0, 1);
  if (av < 2) target = 0.1 + 0.55 * thr;
  else target *= 0.9 + 0.1 * thr;
  car.rpmNorm += (target - car.rpmNorm) * Math.min(1, 14 * dt);
  if (car.vf < -0.6) car.gear = -1;
  else if (av < 0.6 && thr < 0.05 && !car.manual) car.gear = 0;
  else car.gear = gear;
}

// ---------------------------------------------------------------------------
// Collisions
// ---------------------------------------------------------------------------
const tmpQ = {};
const WALL_E = 0.14, WALL_MU = 0.22;
const CAR_E = 0.2, CAR_MU = 0.18;

export function collideWalls(car, track, events, rand = Math.random) {
  const fx = dsin(car.heading), fz = dcos(car.heading);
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
    if (pen > 0) wallImpulse(car, px, pz, q.nx * ns, q.nz * ns, pen, events, rand);
  }
}

function wallImpulse(car, px, pz, nx, nz, pen, events, rand) {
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
  applyImpact(car, cpx, cpz, strength, rand, events);
  if (strength > 1.5) events.push({ type: 'wall', car, strength, x: cpx, z: cpz });
}

/** Boulders and other fixed round obstacles on the circuit (track.hazards.rocks). */
export function collideRocks(car, track, events, rand = Math.random) {
  const rocks = track.hazards ? track.hazards.rocks : null;
  if (!rocks || !rocks.length) return;
  const fx = dsin(car.heading), fz = dcos(car.heading);
  const r = CAR.circleR;
  for (const rock of rocks) {
    const ddx = car.x - rock.x, ddz = car.z - rock.z;
    if (ddx * ddx + ddz * ddz > (rock.r + 4) * (rock.r + 4)) continue;
    for (let k = 0; k < CAR.circleZ.length; k++) {
      const px = car.x + fx * CAR.circleZ[k], pz = car.z + fz * CAR.circleZ[k];
      const dx = px - rock.x, dz = pz - rock.z;
      const dist = dhypot(dx, dz);
      const pen = rock.r + r - dist;
      if (pen <= 0) continue;
      const nx = dist > 1e-6 ? dx / dist : 1, nz = dist > 1e-6 ? dz / dist : 0;
      wallImpulse(car, px, pz, nx, nz, pen, events, rand);
    }
  }
}

export function collideCars(a, b, events, rand = Math.random) {
  const dx0 = a.x - b.x, dz0 = a.z - b.z;
  if (dx0 * dx0 + dz0 * dz0 > 49) return;
  const r2 = CAR.circleR * 2;
  const afx = dsin(a.heading), afz = dcos(a.heading);
  const bfx = dsin(b.heading), bfz = dcos(b.heading);
  const invM = 1 / CAR.mass, invI = 1 / CAR.inertia;
  let maxStrength = 0, hx = 0, hz = 0, appA = 0, appB = 0;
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
      applyImpact(a, cx, cz, -vn, rand, events);
      applyImpact(b, cx, cz, -vn, rand, events);
      if (-vn > maxStrength) {
        maxStrength = -vn; hx = cx; hz = cz;
        // who drove into whom: each car's speed towards the other along the contact normal (n points b -> a)
        appA = -(vax * nx + vaz * nz); appB = vbx * nx + vbz * nz;
      }
    }
  }
  if (maxStrength > 1.2) {
    events.push({ type: 'car', a, b, strength: maxStrength, x: hx, z: hz, culprit: appA > appB ? a : b, blame: Math.abs(appA - appB) });
  }
}
