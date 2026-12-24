// Race control: debris, yellow flags per marshal sector, Virtual Safety Car, Safety Car, DRS.
// Runs inside Race.step (deterministic, uses the race RNG). Positions are in track "u" coordinates
// (metres from the start line, -L/2..L/2) so zones can span the line.
import { Car } from './physics.js';
import { AIDriver } from './ai.js';
import { CHECKPOINT_COUNT } from './config.js';
import { initPit } from './pit.js';
import { dcos, dhypot, dsin } from './detmath.js';

// DRS zones (detection point, activation start / end in u metres) come from the circuit profile.
const DRS_GAP = 1.0;                   // s
const SECTORS = CHECKPOINT_COUNT;      // marshal sectors
export const SAFETY_CAR_TEAM = { id: 'safety', name: 'Safety Car', short: 'SC', color: '#e8e8ec', accent: '#ffb000', emblem: 'star' };

export function initRaceControl(race) {
  race.rc = {
    yellow: new Float64Array(SECTORS),   // > 0 = yellow flag shown (seconds left)
    vsc: null,                           // { clearAt, ending }
    sc: null,                            // { car, clearAt, phase: 'out' | 'in' }
    debris: [],
    nextDebrisId: 1,
    drsEnabled: false,
    drsFromLap: 1,                       // DRS opens once the leader has completed this many laps
    messages: [],                        // { text, kind } for the HUD (drained by the UI)
  };
  for (const c of race.cars) { c.drsEligible = [false, false]; c.drsAvail = false; c.prevU = c.q.u ?? 0; c.noPass = false; c.yellowHere = false; }
}

export const sectorOf = (race, s) => Math.floor(((s % race.track.length) + race.track.length) % race.track.length / race.cpLen) % SECTORS;
const say = (rc, text, kind = '') => rc.messages.push({ text, kind });
const wrapDs = (ds, L) => (ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds);

/** React to events of this step (called by Race.step before the events are handed to the UI). */
export function handleIncidents(race, events) {
  const rc = race.rc;
  for (const e of events) {
    if (e.type === 'part') spawnDebris(race, e);
    if (e.type === 'retire' && race.state === 'racing') {
      const car = e.car;
      if (car.limiter || car.inPitCrew) continue;   // retired in the pit lane: no neutralisation
      const leader = race.order[0];
      const lapsLeft = race.laps - (leader ? leader.lapsDone : 0);
      if (rc.sc || lapsLeft <= 1) continue;
      const parts = Object.values(car.dmg.lost).filter(Boolean).length;
      if (parts >= 2 || rc.debris.length >= 3) deploySafetyCar(race);
      else if (!rc.vsc) { rc.vsc = { clearAt: race.time + 24, ending: false }; say(rc, 'VIRTUAL SAFETY CAR', 'vsc'); }
      else rc.vsc.clearAt = Math.max(rc.vsc.clearAt, race.time + 18);
    }
  }
}

function spawnDebris(race, e) {
  const rc = race.rc, r = race.rand;
  const wheel = e.part.startsWith('wheel');
  const k = wheel ? 0.75 : 0.45;
  const side = (r() - 0.5) * (wheel ? 10 : 6);
  const fx = dsin(e.car.heading), fz = dcos(e.car.heading);
  rc.debris.push({
    id: rc.nextDebrisId++, part: e.part, carId: e.car.id, team: e.car.team, x: e.x, z: e.z,
    vx: e.vx * k - fz * side, vz: e.vz * k + fx * side,
    rot: e.car.heading, spin: (r() - 0.5) * 14, age: 0, hit: new Set(),
  });
}

const DEBRIS_TIME = 25;   // s

function deploySafetyCar(race) {
  const rc = race.rc, track = race.track;
  if (rc.vsc) rc.vsc = null;
  const leader = race.order.find((c) => !c.retired && !c.finished) || race.order[0];
  const s = leader.q.s + 140;
  const i = Math.floor((((s % track.length) + track.length) % track.length) / (track.length / track.N)) % track.N;
  const p = track.pointAt(s, track.line.off[i]);
  const car = new Car({ id: 'safety', name: 'Safety Car', code: 'SC', num: 0, team: SAFETY_CAR_TEAM, isPlayer: false, slot: 99, isSafetyCar: true });
  car.place(p.x, p.z, p.heading, Math.max(20, leader.speed * 0.7));
  car.model = race.cars[0].model;
  car.damageOn = false;
  car.q = track.query(car.x, car.z, -1, car.q);
  car.hint = car.q.i;
  car.ai = new AIDriver(car, track, { skill: 0.66, aggression: 0.2 });
  car.ai.time = 10;  // skip the grid-lane blend
  initPit(car);
  rc.sc = { car, clearAt: race.time + 50, phase: 'out' };
  say(rc, 'SAFETY CAR DEPLOYED', 'sc');
}

// Debris soon lies still: search the track again only after it moved (same result, no per-step full search).
const debrisQ = new WeakMap();
function debrisQuery(track, d) {
  let e = debrisQ.get(d);
  if (!e) debrisQ.set(d, e = { x: NaN, z: NaN, track: null, q: {} });
  if (e.x !== d.x || e.z !== d.z || e.track !== track) { e.x = d.x; e.z = d.z; e.track = track; track.query(d.x, d.z, -1, e.q); }
  return e.q;
}

/** Per-step update: debris, flags, neutralisation, DRS. `playerDrs` = player pressed DRS this step. */
/** drsOf(car): whether a human car's driver wants DRS this step (boolean = the single player's choice). */
export function updateRaceControl(race, dt, drsOf) {
  const humanDrs = typeof drsOf === 'function' ? drsOf : () => !!drsOf;
  const rc = race.rc, track = race.track, L = track.length;
  const cars = race.cars;
  // ---- debris slides to a stop and can puncture tyres
  for (const d of rc.debris) {
    d.age += dt;
    const sp = dhypot(d.vx, d.vz);
    if (sp > 0) {
      const dec = Math.min(sp, 7 * dt);
      d.vx -= (d.vx / sp) * dec; d.vz -= (d.vz / sp) * dec;
      d.x += d.vx * dt; d.z += d.vz * dt;
      d.rot += d.spin * dt; d.spin /= 1 + 2 * dt;  // decay without exp(): bit-identical in JS and C++
    }
    for (const c of cars) {
      if (c.retired || c.recovered || c.speed < 12 || d.hit.has(c.id)) continue;
      if (dhypot(c.x - d.x, c.z - d.z) > 1.4) continue;
      d.hit.add(c.id);
      if (c.damageOn && race.rand() < 0.14) {
        const w = Math.floor(race.rand() * 4);
        if (!c.dmg.punct[w]) { c.dmg.punct[w] = 0.05; race.events.push({ type: 'puncture', car: c, wheel: w }); }
      }
    }
  }

  // marshals sweep up a piece after a while (the sector would stay yellow until the end of the race)
  for (let k = rc.debris.length - 1; k >= 0; k--) if (rc.debris[k].age > DEBRIS_TIME) rc.debris.splice(k, 1);

  // ---- yellow flags where cars are stopped / retired or debris lies on the track
  const incident = new Uint8Array(SECTORS);
  for (const c of cars) {
    if (c.recovered || c.finished || c.inPitCrew || c.limiter || c.hold) continue;
    const onTrack = Math.abs(c.q.d) < Math.max(c.q.barL, c.q.barR);
    if ((c.retired && onTrack) || (c.stuckTimer > 1 && c.speed < 6)) incident[sectorOf(race, c.q.s)] = 1;
  }
  for (const d of rc.debris) {
    const q = debrisQuery(track, d);
    if (Math.abs(q.d) < q.hw + 2) incident[sectorOf(race, q.s)] = 1;
  }
  for (let k = 0; k < SECTORS; k++) {
    const was = rc.yellow[k] > 0;
    rc.yellow[k] = incident[k] ? 4 : Math.max(0, rc.yellow[k] - dt);
    if (!was && rc.yellow[k] > 0 && race.state === 'racing') say(rc, `YELLOW FLAG  -  SECTOR ${k + 1}`, 'yellow');
  }

  // ---- virtual safety car
  if (rc.vsc && race.time > rc.vsc.clearAt) {
    if (!rc.vsc.ending) { rc.vsc.ending = true; rc.vsc.clearAt = race.time + 4; say(rc, 'VSC ENDING', 'vsc'); }
    else { rc.vsc = null; clearIncidents(race); say(rc, 'GREEN FLAG', 'green'); }
  }

  // ---- safety car
  const sc = rc.sc;
  if (sc) {
    const scCar = sc.car, scK = Math.min(1, L / 3000);   // short circuits (kart): the window before the pit entry shrinks
    if (sc.phase === 'out' && race.time > sc.clearAt && scCar.q.u > -1500 * scK && scCar.q.u < -700 * scK) {
      sc.phase = 'in'; scCar.pit.want = true;
      clearIncidents(race);
      say(rc, 'SAFETY CAR IN THIS LAP', 'sc');
    }
    if (sc.phase === 'in' && track.inPitLane(scCar.q)) {
      rc.sc = null;
      rc.drsFromLap = Math.max(rc.drsFromLap, (race.order[0] ? race.order[0].lapsDone : 0) + 2);
      say(rc, 'GREEN FLAG  -  RACE RESUMES', 'green');
    }
  }

  // ---- caps + overtaking rules for every car
  const neutral = !!(rc.vsc || rc.sc);
  for (const c of cars) {
    const sector = sectorOf(race, c.q.s ?? 0);
    c.yellowHere = rc.yellow[sector] > 0;
    c.noPass = neutral || c.yellowHere;
    if (rc.vsc && !c.finished) {
      const i = c.q.i >= 0 ? c.q.i : 0;
      c.speedCap = Math.max(16, track.line.speed[i] * 0.6);
    } else c.speedCap = Infinity;
  }

  // ---- DRS
  const leader = race.order[0];
  rc.drsEnabled = race.state === 'racing' && !race.trial && !neutral && !!leader && leader.lapsDone >= rc.drsFromLap;
  for (const c of cars) {
    const u = c.q.u ?? 0, pu = c.prevU ?? u;
    c.prevU = u;
    if (c.retired || c.recovered) { c.drsOpen = false; c.drsAvail = false; continue; }
    const DRS_ZONES = track.drsZones;
    DRS_ZONES.forEach((z, k) => {
      if (pu < z.det && u >= z.det && u - pu < 50) c.drsEligible[k] = gapToCarAhead(race, c) < DRS_GAP;
    });
    const zi = DRS_ZONES.findIndex((z) => u >= z.a && u <= z.b);
    c.drsAvail = rc.drsEnabled && zi >= 0 && c.drsEligible[zi] && !c.yellowHere && !c.limiter;
    if (!c.drsAvail || c.brake > 0.05) c.drsOpen = false;
    else if (c.human ? humanDrs(c) : Math.abs(c.steer) < 0.25) c.drsOpen = true;
  }
}

/** Time gap (s) to the nearest car physically ahead on track (any car, lapped or not). */
export function gapToCarAhead(race, car) {
  const L = race.track.length;
  let best = Infinity;
  for (const o of race.cars) {
    if (o === car || o.retired || o.recovered || o.inPitCrew) continue;
    const ds = wrapDs(o.q.s - car.q.s, L);
    if (ds > 0 && ds < best) best = ds;
  }
  return best / Math.max(car.speed, 10);
}

/** Retired cars are craned away and debris is swept up. */
function clearIncidents(race) {
  for (const c of race.cars) if (c.retired && !c.recovered) { c.recovered = true; c.vx = c.vz = 0; }
  race.rc.debris.length = 0;
}

/** Cars the AI must see as traffic (includes the safety car). */
export function trafficCars(race) {
  return race.rc && race.rc.sc ? [...race.cars, race.rc.sc.car] : race.cars;
}
