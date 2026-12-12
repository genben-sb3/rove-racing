import { PHYS } from './config.js';
// Sporting regulations (FIA-style): mandatory compound change, track limits, no overtaking under
// yellow / VSC / safety car (with a window to hand the place back), causing a collision, blue flags,
// time penalties and championship points.
// Runs inside Race.step after progress / race control (deterministic).

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const TL_FREE = 5;          // warnings before the first penalty
export const GIVE_BACK_TIME = 8;   // seconds to hand back a place gained under yellow before it is punished
const TL_MARGIN = 1.8;             // clearly off: centre a car width beyond the line (a wheel or two over is fine)
const MANDATORY_PENALTY = 30;
const COLLISION_MIN = 4;           // m/s closing speed: softer contacts are racing incidents
const COLLISION_BLAME = 1.5;       // m/s: the culprit must have closed in clearly faster than the victim
const COLLISION_BIG = 10;          // m/s: from here on the penalty doubles
const COLLISION_COOLDOWN = 3;      // s: one crash = one penalty, however many contacts it produces
const TROUBLE_MEMORY = 2;          // s: a car counts as in trouble this long after its last slide / excursion

export function initRules(race) {
  race.rules = {
    mandatoryCompounds: PHYS.twoCompounds && !race.trial && race.wearMult > 0 && race.laps >= 2 && !(race.weather && (race.weather.mode === 'wet' || race.weather.mode === 'rain')),
  };
  for (const c of race.cars) {
    c.penalty = 0; c.tlCount = 0; c.tlOut = false; c.lapInvalid = false; c.blue = false;
    c.giveBack = []; c.noPenaltyUntil = 0; c.troubleTimer = 0;
  }
}

const wrapDs = (ds, L) => (ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds);

function penalise(race, car, seconds, reason) {
  car.penalty += seconds;
  race.events.push({ type: 'penalty', car, seconds, reason });
}

/** Distinct dry compounds a car has used so far (rain tyres do not count). */
export const compoundsUsed = (car) => new Set((car.pit ? car.pit.history : []).filter((c) => c !== 'inter' && c !== 'wet')).size;
export const usedRainTyres = (car) => !!(car.pit && car.pit.history.some((c) => c === 'inter' || c === 'wet'));

/**
 * A car that is clearly in trouble: off the track, on the grass or gravel, crawling, sliding or spinning.
 * Passing it under yellow is no offence, hitting it is a racing incident, and the AI may go round it.
 */
export function inTrouble(o) {
  return o.troubleTimer > 0 || troubleNow(o);
}
function troubleNow(o) {
  const q = o.q;
  if (o.limiter || o.inPitCrew || o.hold) return false;      // the pit lane is beside the track, not off it
  const offTrack = Math.abs(q.d) > q.hw && !(q.pit && q.d > 0);
  return o.retired || o.recovered || offTrack
    || o.surface === 'grass' || o.surface === 'gravel'
    || Math.abs(o.vl) > 6 || Math.abs(o.yawRate) > 1.8 || o.stuckTimer > 0.5;
}

/**
 * @param dt step length (s)
 * @param evStart index of the first event produced in this step (collisions of this step live from here)
 */
export function updateRules(race, dt, evStart = 0) {
  // a car stays "in trouble" for a moment after it stopped sliding: it may still be gathering itself up
  for (const c of race.cars) c.troubleTimer = troubleNow(c) ? TROUBLE_MEMORY : Math.max(0, c.troubleTimer - dt);
  if (race.state !== 'racing') return;
  const L = race.track.length;
  for (const c of race.cars) {
    if (c.finished || c.retired || c.recovered || c.hold) { c.blue = false; continue; }
    const q = c.q;
    // ---- track limits (not in the pit lane, not when crawling after a crash)
    const pitSide = q.pit && q.d > 0;
    const out = !pitSide && !c.limiter && !c.inPitCrew && Math.abs(q.d) > q.hw + TL_MARGIN;
    if (out && !c.tlOut && c.speed > 20) {
      c.tlCount++;
      c.lapInvalid = true;
      if (c.tlCount <= TL_FREE) race.events.push({ type: 'trackLimits', car: c, count: c.tlCount, warning: true });
      else if ((c.tlCount - TL_FREE - 1) % 3 === 0) penalise(race, c, 5, 'Track limits');
      else race.events.push({ type: 'trackLimits', car: c, count: c.tlCount, warning: false });
    }
    if (Math.abs(q.d) < q.hw) c.tlOut = false; else if (out) c.tlOut = true;

    // ---- blue flag: a car at least a lap ahead is right behind
    c.blue = false;
    for (const o of race.cars) {
      if (o === c || o.retired || o.recovered || o.finished) continue;
      if (o.progress - c.progress < L * 0.6) continue;
      const behind = wrapDs(c.q.s - o.q.s, L);
      if (behind > 0 && behind < 70) { c.blue = true; break; }
    }
  }

  // ---- causing a collision: the car that drove into the other one is punished (any car, AI included)
  const n = race.events.length;
  for (let i = evStart; i < n; i++) {
    const e = race.events[i];
    if (e.type !== 'car' || !e.culprit || e.strength < COLLISION_MIN || e.blame < COLLISION_BLAME) continue;
    const c = e.culprit, v = c === e.a ? e.b : e.a;
    if (c.isSafetyCar || c.finished || c.retired || c.hold || race.time < c.noPenaltyUntil) continue;
    if (v.hold || v.speed < 8 || inTrouble(v)) continue;   // hitting a spinning / stranded car is a racing incident
    c.noPenaltyUntil = race.time + COLLISION_COOLDOWN;
    penalise(race, c, e.strength >= COLLISION_BIG ? 10 : 5, 'Causing a collision');
  }

  // ---- no overtaking under yellow / VSC / safety car (human drivers; the AI never passes a healthy car there)
  for (const player of race.cars) {
    if (!player.human || player.autopilot || player.finished || player.retired) continue;
    // places gained illegally: handed back in time -> no further action, otherwise 5 s
    for (let i = player.giveBack.length - 1; i >= 0; i--) {
      const g = player.giveBack[i], o = g.car;
      const returned = player.progress < o.progress || o.retired || o.recovered || o.inPitCrew || o.limiter || o.finished;
      if (returned) { player.giveBack.splice(i, 1); race.events.push({ type: 'placeReturned', car: player, other: o }); }
      else if (race.time >= g.deadline) { player.giveBack.splice(i, 1); penalise(race, player, 5, g.reason); }
    }
    if (player.noPass && !player.inPitCrew && !player.limiter) {
      for (const o of race.cars) {
        if (o === player || o.retired || o.recovered || o.inPitCrew || o.limiter || o.finished) continue;
        if (o.speed < 8 || o.speed < player.speed * 0.5 || inTrouble(o)) continue;   // passing a car in trouble is fine
        if (player.prevProgress <= o.prevProgress && player.progress > o.progress && player.progress - o.progress < 30) {
          if (player.giveBack.some((g) => g.car === o)) continue;
          const reason = race.rc && (race.rc.sc || race.rc.vsc) ? 'Overtaking under safety car' : 'Overtaking under yellow flags';
          player.giveBack.push({ car: o, deadline: race.time + GIVE_BACK_TIME, reason });
          race.events.push({ type: 'giveBack', car: player, other: o, seconds: GIVE_BACK_TIME });
        }
      }
    }
  }
}

/** At the flag: mandatory use of two different dry compounds. */
export function onFinish(race, car) {
  if (race.rules && race.rules.mandatoryCompounds && compoundsUsed(car) < 2 && !usedRainTyres(car)) {
    penalise(race, car, MANDATORY_PENALTY, 'Did not use two tyre compounds');
  }
}
