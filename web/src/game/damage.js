// Component damage: front wing (left/right), rear wing, floor, suspension + punctures per wheel.
// Impacts are classified by where they hit the car (local coordinates) and how hard (m/s).
// Wheel order everywhere: 0 FL, 1 FR, 2 RL, 3 RR. Lateral "lat" is + to the RIGHT.
import { dcos, dsin } from './detmath.js';

export const WHEEL_POS = [[1.6, -0.82], [1.6, 0.82], [-1.75, -0.8], [-1.75, 0.8]]; // [fwd, lat] (m)

export function freshDamage() {
  return { wingL: 0, wingR: 0, rear: 0, floor: 0, susp: [0, 0, 0, 0], punct: [0, 0, 0, 0], lost: {} };
}

const add = (v, x) => Math.min(1, v + Math.max(0, x));

/** Aero / drag multipliers from damage (1 = intact). */
export function aeroFactors(dm) {
  const wings = dm.wingL + dm.wingR;
  return {
    front: Math.max(0.25, 1 - 0.3 * wings - 0.25 * dm.floor),
    rear: Math.max(0.25, 1 - 0.65 * dm.rear - 0.25 * dm.floor),
    drag: 1 + 0.04 * wings + 0.08 * dm.floor - 0.2 * dm.rear,
  };
}

/** One number 0..1 for HUD / AI pace / legacy uses. */
export function severity(dm) {
  return Math.min(1, Math.max((dm.wingL + dm.wingR) / 2, dm.rear * 0.8, dm.floor * 0.7, ...dm.susp.map((s) => s * 0.9)));
}

/** True when the car must be repaired in the pits (wings) - floor and suspension can't be fixed there. */
/** fixWing / fixRear: what the crew is told to repair (the player can leave damage on to save time). */
export function needsRepair(dm, fixWing = true, fixRear = true) { return (fixWing && (dm.wingL > 0.05 || dm.wingR > 0.05)) || (fixRear && dm.rear > 0.1); }

/** Pit repair time (s) for the current damage. */
export function repairTime(dm, fixWing = true, fixRear = true) {
  let t = 0;
  if (fixWing && (dm.wingL > 0.05 || dm.wingR > 0.05)) t += 6.5 + 2 * Math.max(dm.wingL, dm.wingR);
  if (fixRear && dm.rear > 0.1) t += 9;
  return t;
}

export function repairInPits(dm, fixWing = true, fixRear = true) {
  if (fixWing) { dm.wingL = 0; dm.wingR = 0; dm.lost.wingL = false; dm.lost.wingR = false; }
  if (fixRear && dm.rear > 0.1) { dm.rear = 0; dm.lost.rear = false; }
  dm.punct = [0, 0, 0, 0];
}

function lose(car, part, events, x, z) {
  if (car.dmg.lost[part]) return;
  car.dmg.lost[part] = true;
  events.push({ type: 'part', car, part, x, z, vx: car.vx, vz: car.vz });
}

/**
 * Apply an impact at world point (x, z) with closing speed `s` (m/s).
 * `rand` is the race RNG (deterministic), `heavy` marks hard crashes that may end the race.
 */
export function applyImpact(car, x, z, s, rand, events) {
  if (!car.damageOn || s < 2.5 || car.retired) return;
  const fx = dsin(car.heading), fz = dcos(car.heading);
  const dx = x - car.x, dz = z - car.z;
  const fwd = dx * fx + dz * fz;
  const lat = dx * -fz + dz * fx;
  const dm = car.dmg;
  const before = severity(dm);

  if (fwd > 2.0) {
    // nose / front wing
    const k = 0.11 * (s - 2.5);
    if (lat < -0.25) dm.wingL = add(dm.wingL, k);
    else if (lat > 0.25) dm.wingR = add(dm.wingR, k);
    else { dm.wingL = add(dm.wingL, k * 0.8); dm.wingR = add(dm.wingR, k * 0.8); }
  } else if (Math.abs(lat) > 0.5 && (Math.abs(fwd - 1.6) < 0.7 || Math.abs(fwd + 1.75) < 0.7)) {
    // wheel / suspension corner
    const w = (fwd > 0 ? 0 : 2) + (lat > 0 ? 1 : 0);
    dm.susp[w] = add(dm.susp[w], 0.07 * (s - 5));
    if (!dm.punct[w] && s > 3 && rand() < Math.min(0.6, (s - 3) * 0.06)) dm.punct[w] = 0.05;
    if (w < 2 && s > 4) { if (lat < 0) dm.wingL = add(dm.wingL, 0.04 * (s - 4)); else dm.wingR = add(dm.wingR, 0.04 * (s - 4)); }
  } else if (fwd < -2.0) {
    dm.rear = add(dm.rear, 0.08 * (s - 4));
    dm.floor = add(dm.floor, 0.03 * (s - 6));
  } else {
    dm.floor = add(dm.floor, 0.035 * (s - 6));
  }

  if (dm.wingL >= 1) lose(car, 'wingL', events, x, z);
  if (dm.wingR >= 1) lose(car, 'wingR', events, x, z);
  if (dm.rear >= 1) lose(car, 'rear', events, x, z);
  for (let w = 0; w < 4; w++) {
    if (dm.susp[w] >= 1) {
      lose(car, 'wheel' + w, events, x, z);
      retire(car, 'Suspension', events);
    }
  }
  if (s > 26) retire(car, 'Accident', events);
  car.damage = severity(dm);
  if (car.damage - before > 0.05) car.damageEvent = (car.damageEvent || 0) + 1;
}

export function retire(car, reason, events) {
  if (car.retired) return;
  car.retired = true;
  car.retireReason = reason;
  events.push({ type: 'retire', car, reason, x: car.x, z: car.z });
}

/** Per-step evolution: punctured tyres go flat; a tyre worn down to the canvas blows. */
export function updateDamage(car, dt, events) {
  const p = car.dmg.punct;
  for (let w = 0; w < 4; w++) if (p[w] > 0 && p[w] < 1) p[w] = Math.min(1, p[w] + dt * 0.5);
  if (car.damageOn && car.speed > 15) {
    const w = car.tyres.wearF <= 0 && !p[0] ? 0 : car.tyres.wearR <= 0 && !p[2] ? 2 : -1;
    if (w >= 0) { p[w] = 0.05; if (events) events.push({ type: 'puncture', car, wheel: w, blowout: true }); }
  }
}
