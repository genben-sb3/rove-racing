// Sporting regulations (FIA-style): mandatory compound change, track limits, no overtaking under
// yellow / VSC / safety car, blue flags, time penalties and championship points.
// Runs inside Race.step after progress / race control (deterministic).

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const TL_FREE = 3;          // warnings before the first penalty
const TL_MARGIN = 0.9;             // all four wheels over the line: centre beyond line + half track
const MANDATORY_PENALTY = 30;

export function initRules(race) {
  race.rules = {
    mandatoryCompounds: !race.trial && race.wearMult > 0 && race.laps >= 2,
  };
  for (const c of race.cars) { c.penalty = 0; c.tlCount = 0; c.tlOut = false; c.lapInvalid = false; c.blue = false; }
}

const wrapDs = (ds, L) => (ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds);

function penalise(race, car, seconds, reason) {
  car.penalty += seconds;
  race.events.push({ type: 'penalty', car, seconds, reason });
}

/** Distinct dry compounds a car has used so far. */
export const compoundsUsed = (car) => new Set(car.pit ? car.pit.history : []).size;

export function updateRules(race) {
  if (race.state !== 'racing') return;
  const L = race.track.length;
  const player = race.player;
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

  // ---- no overtaking under yellow / VSC / safety car (player; the AI never passes there)
  if (player && player.noPass && !player.finished && !player.retired && !player.inPitCrew && !player.limiter) {
    for (const o of race.cars) {
      if (o === player || o.retired || o.recovered || o.inPitCrew || o.limiter || o.finished || o.speed < 8) continue;
      if (player.prevProgress <= o.prevProgress && player.progress > o.progress && player.progress - o.progress < 30) {
        penalise(race, player, 5, race.rc && (race.rc.sc || race.rc.vsc) ? 'Overtaking under safety car' : 'Overtaking under yellow flags');
      }
    }
  }
}

/** At the flag: mandatory use of two different dry compounds. */
export function onFinish(race, car) {
  if (race.rules && race.rules.mandatoryCompounds && compoundsUsed(car) < 2) {
    penalise(race, car, MANDATORY_PENALTY, 'Did not use two tyre compounds');
  }
}
