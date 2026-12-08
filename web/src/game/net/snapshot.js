// Race snapshots for rollback netcode: a deep copy of everything the simulation changes, and a hash of
// the state to detect desyncs between clients. The circuit (Track) is shared and read-only except for
// its wetness, which is copied explicitly.
import { mulberry32 } from '../util.js';

/** Deep copy keeping prototypes (Car, AIDriver) and the reference graph; the track is shared. */
function cloneGraph(root, shared) {
  const memo = new Map();
  const copy = (v) => {
    if (v === null || typeof v !== 'object') {
      if (typeof v === 'function' && v.isRng) {
        if (memo.has(v)) return memo.get(v);
        const r = mulberry32(0); r.s = v.s; memo.set(v, r); return r;
      }
      return v;   // primitives, ordinary functions
    }
    if (shared.has(v)) return v;
    if (memo.has(v)) return memo.get(v);
    if (ArrayBuffer.isView(v)) { const c = v.slice(); memo.set(v, c); return c; }
    if (Array.isArray(v)) { const c = new Array(v.length); memo.set(v, c); for (let i = 0; i < v.length; i++) c[i] = copy(v[i]); return c; }
    if (v instanceof Set) { const c = new Set(); memo.set(v, c); for (const x of v) c.add(copy(x)); return c; }
    if (v instanceof Map) { const c = new Map(); memo.set(v, c); for (const [k, x] of v) c.set(copy(k), copy(x)); return c; }
    const c = Object.create(Object.getPrototypeOf(v));
    memo.set(v, c);
    for (const k of Object.keys(v)) c[k] = copy(v[k]);
    return c;
  };
  return copy(root);
}

/** Snapshot of a race (cheap enough to take every tick for 8 cars). */
export function saveRace(race) {
  const track = race.track;
  const shared = new Set([track, race.settings]);
  if (track.hazards) shared.add(track.hazards);
  return { race: cloneGraph(race, shared), wet: track.wet ? track.wet.slice() : null, rainNow: track.rainNow || 0 };
}

/** A live race rebuilt from a snapshot (the snapshot itself stays reusable). */
export function loadRace(snap) {
  const race = cloneGraph(snap.race, new Set([snap.race.track, snap.race.settings, snap.race.track.hazards]));
  const track = race.track;
  if (snap.wet) track.wet.set(snap.wet);
  track.rainNow = snap.rainNow;
  return race;
}

// ---- hashing (FNV-1a over the bytes of the numbers that matter)
const buf = new DataView(new ArrayBuffer(8));
function mix(h, x) {
  buf.setFloat64(0, x);
  for (let i = 0; i < 8; i++) { h ^= buf.getUint8(i); h = Math.imul(h, 16777619) >>> 0; }
  return h;
}
/** 32-bit hash of the race state: positions, velocities, tyres, damage, progress, time, RNG. */
export function hashRace(race) {
  let h = 2166136261;
  h = mix(h, race.time); h = mix(h, race.rand.s);
  for (const c of race.cars) {
    for (const x of [c.x, c.z, c.vx, c.vz, c.heading, c.yawRate, c.progress, c.tyres.wearF, c.tyres.wearR, c.tyres.tempF, c.tyres.tempR, c.fuel, c.damage, c.penalty || 0]) h = mix(h, x);
  }
  if (race.track.wet) h = mix(h, race.weather ? race.weather.wetAvg : 0);
  return h >>> 0;
}
