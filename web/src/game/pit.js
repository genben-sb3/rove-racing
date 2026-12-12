// Pit stops: team boxes, the automated stop/service/release sequence, and AI strategy.
import { TEAMS } from './config.js';
import { PIT } from './config.js';
import { COMPOUNDS, COMPOUND_ORDER, freshTyres, MEDIUM_LIFE_1X } from './tyres.js';
import { needsRepair, repairTime, repairInPits, severity } from './damage.js';
import { compoundsUsed, usedRainTyres } from './rules.js';
import { isRainTyre } from './tyres.js';
import { dcos, dsin } from './detmath.js';

const WEAR_PER_LAP_1X = 0.7 / MEDIUM_LIFE_1X;  // medium wear per lap at 1x (cliff at 30 % left)
const CLIFF = 0.3;
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export function initPit(car) {
  car.pit = { state: 'none', plan: 'medium', want: false, decided: false, servedAt: -1e9, stops: 0, t: 0, total: 0, history: [car.tyres.compound], wxTimer: 0, fixWing: true, fixRear: true };
}

/** Pit box of the car's team (painted boxes in front of the garages). */
export function boxFor(track, car) {
  const k = Math.max(0, TEAMS.findIndex((t) => t.id === car.team.id));
  const bayLen = (2 * PIT.boxU) / TEAMS.length;
  const u = -PIT.boxU + bayLen * (k + 0.5);
  const s = u < 0 ? u + track.length : u;
  const q = track.query(track.pointAt(s, 0).x, track.pointAt(s, 0).z, -1, {});
  return { s, u, lat: q.hw + PIT.gap + PIT.width - 2.2 };
}

/** Lateral position of the pit lane's fast lane at sample i. */
/**
 * Lateral position to drive in the pit lane at sample i. In the entry funnel the pit road still overlaps
 * the track, so the lane never pulls a car back towards the centre: it stays near the right edge until
 * the road has moved out beside the asphalt.
 */
export const fastLane = (track, i) => Math.min(track.pitOuter[i] - 2.0, Math.max(track.pitE[i] + 3.2, track.hw[i] - 3.5));

function wrapDs(ds, L) { if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L; return ds; }

/**
 * Advance a car's pit sequence. Returns true while the car is moved by the pit crew
 * (the physics step and wall collisions are skipped for it).
 */
export function updatePit(race, car, dt) {
  const p = car.pit, track = race.track, L = track.length;
  if (!p) return false;
  switch (p.state) {
    case 'none': {
      if (car.finished || race.state !== 'racing' || car.hold) return false;
      if (!track.inPitLane(car.q) || car.progress - p.servedAt < L * 0.5) return false;
      const box = boxFor(track, car);
      const ds = wrapDs(box.s - car.q.s, L);
      if (ds <= 0 || ds > 45) return false;
      p.state = 'stop';
      p.box = box; p.s0 = car.q.s; p.d0 = car.q.d; p.dist = ds; p.v0 = Math.max(3, Math.min(car.vf, 22.5)); p.trav = 0;
      if (!p.plan || !COMPOUNDS[p.plan]) p.plan = car.tyres.compound;
      race.events.push({ type: 'pitIn', car });
      return true;
    }
    case 'stop': {
      // decelerate evenly into the box while sliding sideways onto the painted rectangle
      const k = p.trav / p.dist;
      const v = Math.max(1.2, p.v0 * Math.sqrt(Math.max(0, 1 - k)));
      p.trav = Math.min(p.dist, p.trav + v * dt);
      const lat = p.d0 + (p.box.lat - p.d0) * smooth(p.trav / p.dist);
      const pt = track.pointAt(p.s0 + p.trav, lat);
      car.x = pt.x; car.z = pt.z; car.heading = pt.heading;
      const sp = p.trav >= p.dist ? 0 : v;
      car.vx = dsin(pt.heading) * sp; car.vz = dcos(pt.heading) * sp;
      car.speed = car.vf = sp; car.vl = 0; car.yawRate = 0; car.spin = 0; car.slide = 0;
      car.accelLong = -6; car.steer = 0;
      if (p.trav >= p.dist) {
        p.state = 'service';
        p.repair = needsRepair(car.dmg, p.fixWing, p.fixRear);
        p.t = p.total = 2.2 + race.rand() * 0.6 + repairTime(car.dmg, p.fixWing, p.fixRear);
      }
      return true;
    }
    case 'service': {
      car.vx = car.vz = 0; car.speed = car.vf = car.vl = 0; car.yawRate = 0; car.spin = 0;
      car.throttle = 0; car.accelLong *= 0.8; car.stuckTimer = 0;
      p.t -= dt;
      if (p.t <= 0) {
        const old = car.tyres.compound;
        car.tyres = freshTyres(p.plan);
        repairInPits(car.dmg, p.fixWing, p.fixRear);
        car.damage = severity(car.dmg);
        p.state = 'none'; p.want = false; p.servedAt = car.progress; p.stops++;
        p.history.push(p.plan);
        if (car.ai) car.ai.passSide = 0;
        race.events.push({ type: 'pitOut', car, compound: p.plan, from: old, time: p.total, repaired: p.repair });
      }
      return true;
    }
    default: return false;
  }
}

/** Expected tyre life in laps (until the wear cliff) for a fresh set of `compound`. */
export function stintLaps(compound, wearMult) {
  if (wearMult <= 0) return Infinity;
  return (1 - CLIFF) / (COMPOUNDS[compound].wear * wearMult * WEAR_PER_LAP_1X);
}

/** AI: decide once per lap, before the pit entry, whether to box and on which tyres. */
export function aiStrategy(race, car) {
  const p = car.pit;
  if (!p || (car.human && !car.autopilot) || car.finished || car.retired || car.isSafetyCar || p.state !== 'none') return;
  const u = car.q.u;
  // puncture or broken wing: box as soon as the pit entry comes up
  const dmUrgent = car.dmg && (car.dmg.punct.some((x) => x > 0) || car.dmg.wingL > 0.4 || car.dmg.wingR > 0.4 || car.dmg.rear > 0.4);
  if (dmUrgent && !p.want && race.laps - car.lapsDone >= 1 && (u < -350 || u > 0)) { p.want = true; p.plan = p.plan || car.tyres.compound; return; }
  // ---- weather: slicks on a wet road, or rain tyres on a drying one, get swapped at the next entry
  const wx = race.weather, w = car.wet || 0, rain = wx ? wx.rain : 0, onRain = isRainTyre(car.tyres.compound);
  const wantRain = !onRain && (w > 0.35 || (rain > 0.5 && w > 0.2));
  const wantSlick = onRain && w < 0.2 && rain < 0.1;
  const wantWet = car.tyres.compound === 'inter' && w > 0.8 && rain > 0.6;
  const wantInter = !wantSlick && car.tyres.compound === 'wet' && w < 0.45 && rain < 0.2;
  const bestSlick = () => { let plan = 'medium'; for (const c of COMPOUND_ORDER) { if (stintLaps(c, car.wearMult) >= race.laps - car.lapsDone + 0.6) { plan = c; break; } } return plan; };
  const wxPlan = wantRain ? ((w > 0.75 && rain > 0.4) ? 'wet' : 'inter') : wantWet ? 'wet' : wantInter ? 'inter' : wantSlick ? bestSlick() : null;
  p.wxTimer = wxPlan ? p.wxTimer + (race.dt || 0) : 0;
  if (p.want) {
    // a stop is already on the way: fit the tyres the weather asks for
    if (wxPlan && p.plan !== wxPlan && (isRainTyre(wxPlan) || isRainTyre(p.plan))) p.plan = wxPlan;
    return;
  }
  if (p.wxTimer > 5 && race.laps - car.lapsDone >= 1) {
    p.plan = wxPlan; p.want = true; p.wxTimer = 0;
    return;
  }
  if (onRain) return;   // on rain tyres: no dry-compound strategy
  if (u < -950 || u > -430) { if (u > 0) p.decided = false; return; }
  if (p.decided) return;
  p.decided = true;
  const lapsAfter = race.laps - car.lapsDone - 1;  // laps still to run after crossing the line ahead
  if (lapsAfter < 1) return;
  const wm = car.wearMult;
  const wMin = Math.min(car.tyres.wearF, car.tyres.wearR);
  const left = wm > 0 ? (wMin - CLIFF) / (COMPOUNDS[car.tyres.compound].wear * wm * WEAR_PER_LAP_1X) : Infinity;
  const damaged = car.damage > 0.35 && needsRepair(car.dmg);
  // FIA: two different dry compounds - make the mandatory stop by half distance at the latest
  if (race.rules && race.rules.mandatoryCompounds && compoundsUsed(car) < 2 && !usedRainTyres(car) && lapsAfter <= Math.max(1, Math.floor(race.laps / 2))) {
    let mplan = null;
    for (const c of COMPOUND_ORDER) { if (c !== car.tyres.compound && stintLaps(c, wm) >= lapsAfter + 0.6) { mplan = c; break; } }
    if (!mplan) mplan = car.tyres.compound === 'hard' ? 'medium' : 'hard';
    p.plan = mplan; p.want = true;
    return;
  }
  // stay out while the tyres reach the flag, or at least survive another lap
  if (!damaged && (left >= lapsAfter + 0.4 || left >= 1.5)) return;
  // softest compound that reaches the flag, otherwise the hardest (and stop again later)
  let plan = 'hard';
  for (const c of COMPOUND_ORDER) { if (stintLaps(c, wm) >= lapsAfter + 0.6) { plan = c; break; } }
  if (damaged && left >= lapsAfter + 0.15) plan = car.tyres.compound;
  p.plan = plan; p.want = true;
}
