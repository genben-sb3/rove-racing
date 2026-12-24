// Auto-setup and lap simulation. A test lap is a real run of the simulation: one car alone on the circuit,
// driven by the AI at full commitment along a speed profile computed for that setup, on the chosen weather /
// wetness and tyres, with hills and hazards. The search keeps the fastest setup.
// Also used for the AI's qualifying laps.
import { buildTrack } from './track.js';
import { trackById } from './tracks.js';
import { Race } from './race.js';
import { AIDriver } from './ai.js';
import { PHYS, VEHICLE, useVehicle } from './config.js';
import { DEFAULT_SETUP, SETUP_FIELDS, clampSetup, setupFactors, setupPull } from './setup.js';

const TICK = 1 / 120;
const G_ACC = 9.81;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Wetness, rain and the tyre the conditions call for. */
export function conditionsFor(weather, slick = 'medium') {
  switch (weather) {
    case 'rain': return { wet: 0.85, rain: 0.7, tyre: 'wet', label: 'rain' };
    case 'wet': return { wet: 0.55, rain: 0, tyre: 'inter', label: 'wet track' };
    case 'dynamic': return { wet: 0.15, rain: 0, tyre: slick, label: 'changeable (mostly dry)' };
    default: return { wet: 0, rain: 0, tyre: slick, label: 'dry' };
  }
}

/**
 * Speed profile of the racing line for a setup (same model as the track's own profile, with the setup's
 * downforce, drag, gearing and the grip of the tyres on the given wetness).
 */
export function setupProfile(track, su, gripK = 1, SAFE = 0.95) {
  const L = track.line, N = track.N;
  const k = L.curv, seg = L.seg, off = L.off, slp = track.slope, vkk = track.vk;
  const down = su ? su.down : 1, drag = su ? su.drag : 1;
  const gB = PHYS.gripBase * gripK, gA = PHYS.gripAero * down * gripK;
  const vTop = 94 * Math.cbrt(1 / drag);
  const hz = track.hazards ? track.hazards.grip : [];
  const hzF = new Float64Array(N).fill(1);
  for (let i = 0; i < N; i++) for (const z of hz) if (track.S[i] >= z.s0 && track.S[i] <= z.s1 && off[i] >= z.lat0 && off[i] <= z.lat1 && z.factor < hzF[i]) hzF[i] = z.factor;
  const crest = su ? su.crest : 1;
  const loadAt = (i, v) => clamp(1 + ((v * v * vkk[i]) / G_ACC) * crest, 0.55, 1.45);
  const prof = new Float64Array(N).fill(vTop);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const lk = loadAt(i, prof[i]) * hzF[i];
      const denom = k[i] - gA * SAFE * lk;
      const vlim = denom <= 1e-7 ? vTop : Math.min(vTop, Math.sqrt((gB * SAFE * lk) / denom));
      if (vlim < prof[i]) prof[i] = vlim;
    }
    for (let n = 0; n < N; n++) {
      const i = (N - 1 - n) % N, j = (i + 1) % N, vj = prof[j];
      const grip = gB + gA * vj * vj;
      const lat = Math.min(0.8, (k[i] * vj * vj) / grip);
      const aB = Math.max(2, 0.84 * hzF[i] * grip * 1.12 * Math.sqrt(1 - lat * lat) + G_ACC * slp[i]);
      const vmax = Math.sqrt(vj * vj + 2 * aB * seg[i]);
      if (vmax < prof[i]) prof[i] = vmax;
    }
    for (let n = 0; n < N; n++) {
      const i = n % N, j = (i + 1) % N, vi = prof[i];
      const pull = su ? setupPull(su, vi) : 1;
      const aA = Math.max(1.5, Math.min(PHYS.accelMax, PHYS.power / Math.max(vi, 5)) * 0.92 * pull - PHYS.drag * drag * vi * vi - G_ACC * slp[i]);
      const vmax = Math.sqrt(vi * vi + 2 * aA * seg[i]);
      if (vmax < prof[j]) prof[j] = vmax;
    }
  }
  return prof;
}

const tracksCache = new Map();
/** A private copy of a circuit (the test laps set their own wetness on it). */
function evalTrack(id) {
  if (!tracksCache.has(id)) tracksCache.set(id, buildTrack(trackById(id)));
  return tracksCache.get(id);
}

/**
 * Simulate one flying lap. opts: { trackId, setup, tyre, wet, rain, teamId, aids, skill, seed }
 * Returns { time, ok } (ok = false when the car spun / crashed: the time then contains the loss).
 */
export function simulateLap(opts) {
  // the test driver commits to a margin; a setup is judged by its best lap over a few margins, so a
  // driver error at one margin does not decide the setup
  if (!opts.margin && opts.margins !== false) {
    let best = null;
    for (const margin of [0.96, 0.92, 0.88]) {
      const r = simulateLap({ ...opts, margin });
      if (!best || r.time + (r.ok ? 0 : 1.5) < best.time + (best.ok ? 0 : 1.5)) best = r;
    }
    return best;
  }
  return lapOnce(opts);
}

// a test lap may run on another circuit than the one loaded (setup screen): put the vehicle class back after it
function lapOnce(opts) {
  const prev = VEHICLE;
  try { return lapOnceOn(opts); } finally { useVehicle(prev); }
}

function lapOnceOn(opts) {
  const track = evalTrack(opts.trackId);
  const setup = clampSetup(opts.setup || DEFAULT_SETUP);
  const aids = opts.aids || {};
  const race = new Race(track, {
    mode: 'trial', teamId: opts.teamId || 'vortex', seed: opts.seed || 7, weather: 'dry', wear: 'off', damage: true,
    physics: opts.physics || 'sim', tc: aids.tc, abs: aids.abs, stab: aids.stab, startTyre: opts.tyre || 'medium', setup, teamPerf: opts.teamPerf,
  });
  race.weather = null;                                 // fixed conditions for the whole lap
  track.wet.fill(opts.wet || 0);
  track.rainNow = opts.rain || 0;
  const car = race.player;
  car.tyres.tempF = car.tyres.tempR = (opts.tyre === 'wet' || opts.tyre === 'inter') ? 65 : 92;   // warmed up
  const su = car.su;
  // driver: the AI, flat out on a profile made for this setup and these tyres
  const gripK = car.gripFactor;
  const prof = opts.aiLine ? track.line.speed : setupProfile(track, opts.fixedProfile ? null : su, Math.min(1.1, gripK), opts.margin || 0.95);
  const drv = new AIDriver(car, track, { skill: opts.skill || 1, aggression: 0.5 });
  drv.profile = prof; drv.time = 10;
  // flying start 150 m before the line, at the profile's speed there
  race.start();
  const s0 = -150;
  const i0 = Math.floor((((s0 % track.length) + track.length) % track.length) / (track.length / track.N)) % track.N;
  const p = track.pointAt(s0, track.line.off[i0]);
  car.place(p.x, p.z, p.heading, prof[i0]);
  car.q = track.query(car.x, car.z, -1, car.q); car.hint = car.q.i;
  car.progress = s0; car.prevS = car.q.s; car.lapStart = 0; car.hold = false;
  drv.startD = car.q.d;
  let t = 0, worst = 0;
  const maxT = 240;
  while (car.lapsDone < 1 && t < maxT) {
    const ctl = drv.control(TICK, race.cars, 'race');
    race.step(TICK, { byId: { [car.id]: ctl } });
    race.events.length = 0;
    t += TICK;
    if (car.stuckTimer > 2) { race.respawn(car); worst += 5; }
  }
  const time = car.lapsDone >= 1 ? car.lastLap + worst : maxT;
  return { time, ok: worst === 0 && car.lapsDone >= 1 && car.tlCount === 0, tl: car.tlCount, respawns: worst / 5, maxSlide: 0 };
}

const STEPS = { wing: [3, 2, 1], brakeBias: [3, 2, 1], gearing: [1, 1], ride: [3, 2, 1] };

/**
 * Search the fastest setup. onProgress({ done, total, best, bestTime, baseTime, testing }) after each lap.
 * Runs asynchronously (yields between laps) so the menu stays responsive. Returns the result object.
 */
export async function autoSetup(opts, onProgress = () => {}, shouldStop = () => false) {
  const total = 26;
  let done = 0;
  const cache = new Map();
  const key = (s) => `${s.wing}|${s.brakeBias}|${s.gearing}|${s.ride}`;
  const evalSetup = async (s) => {
    const k = key(s);
    if (cache.has(k)) return cache.get(k);
    await new Promise((r) => setTimeout(r, 0));
    const r = simulateLap({ ...opts, setup: s });
    const score = r.time + (r.ok ? 0 : 1.5);          // a spin or track-limits lap counts as risky
    cache.set(k, score);
    done++;
    return score;
  };
  const base = clampSetup(DEFAULT_SETUP);
  const baseTime = await evalSetup(base);
  let best = { ...base }, bestTime = baseTime;
  onProgress({ done, total, best, bestTime, baseTime });
  // 1) wing first: the biggest lever (coarse scan)
  for (const w of [1, 3, 7, 9]) {
    if (shouldStop()) break;
    const s = { ...best, wing: w };
    const t = await evalSetup(s);
    if (t < bestTime) { best = s; bestTime = t; }
    onProgress({ done, total, best, bestTime, baseTime, testing: s });
  }
  // 2) coordinate descent with shrinking steps
  for (let round = 0; round < 3 && !shouldStop(); round++) {
    let improved = false;
    for (const field of ['wing', 'gearing', 'ride', 'brakeBias']) {
      const steps = STEPS[field]; const step = steps[Math.min(round, steps.length - 1)];
      for (const dir of [-1, 1]) {
        if (shouldStop() || done >= total + 6) break;
        const f = SETUP_FIELDS[field];
        const v = best[field] + dir * step;
        if (v < f.min || v > f.max) continue;
        const s = { ...best, [field]: v };
        const t = await evalSetup(s);
        if (t < bestTime - 0.005) { best = s; bestTime = t; improved = true; }
        onProgress({ done, total: Math.max(total, done), best, bestTime, baseTime, testing: s });
      }
    }
    if (!improved && round > 0) break;
  }
  const result = { setup: best, lap: bestTime, baseLap: baseTime, laps: done };
  onProgress({ done, total: done, best, bestTime, baseTime, finished: true });
  return result;
}

/**
 * AI qualifying: each AI car does a flying lap on its own (default setup, the line's speed profile, its own
 * skill and a little day-to-day form from the seed). Returns [{ id, time }].
 */
export async function aiQualifying(race, opts, onProgress = () => {}) {
  const out = [];
  const ais = race.cars.filter((c) => !c.human);
  let k = 0;
  for (const c of ais) {
    await new Promise((r) => setTimeout(r, 0));
    const form = 1 + (((opts.seed * 9301 + k * 49297) % 233280) / 233280 - 0.5) * 0.012;
    const r = simulateLap({ trackId: opts.trackId, tyre: opts.tyre, wet: opts.wet, rain: opts.rain, teamId: c.team.id, teamPerf: opts.teamPerf, skill: Math.min(1, c.ai.skill * 1.035), margins: false, margin: 0.94, aiLine: true });
    out.push({ id: c.id, code: c.code, time: r.time * form + (r.ok ? 0 : 0.8) });
    k++;
    onProgress(k, ais.length);
  }
  return out;
}
