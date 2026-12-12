// Netcode test without a network: two clients run a 2-human race through RollbackSession with a simulated
// latency (inputs arrive late and out of order); the result must be bit-identical to a reference race that
// got every input on time. usage: node tools/rollback-test.mjs [latencyTicks] [seconds] [track] [weather]
import { buildTrack } from '../src/game/track.js';
import { Race } from '../src/game/race.js';
import { trackById } from '../src/game/tracks.js';
import { RollbackSession, TICK, packCtl, unpackCtl } from '../src/game/net/rollback.js';
import { hashRace } from '../src/game/net/snapshot.js';
import { AIDriver } from '../src/game/ai.js';

const latency = +(process.argv[2] || 12), seconds = +(process.argv[3] || 40);
const trackId = process.argv[4] || 'park', weather = process.argv[5] || 'dry';
const track = buildTrack(trackById(trackId));
const settings = { laps: 3, difficulty: 'normal', seed: 77, weather, wear: 'race', physics: process.env.PHYS || 'sim',
  humans: [{ id: 'h0', name: 'Anna', code: 'ANN', num: 3, teamId: 'vortex', slot: 5 }, { id: 'h1', name: 'Ben', code: 'BEN', num: 8, teamId: 'nova', slot: 6 }] };
const START = 60;   // tick at which the lights go out
const onTick = (race, t) => { if (t === START) race.start(); };

// scripted drivers: an AI per human, run on a private race copy so the inputs do not depend on the client
const ref = new Race(buildTrack(trackById(trackId)), { ...settings, localId: 'h0' });   // every client owns its track (wetness lives there)
const drivers = { h0: new AIDriver(ref.cars.find((c) => c.id === 'h0'), ref.track, { skill: 0.88, aggression: 0.6 }), h1: new AIDriver(ref.cars.find((c) => c.id === 'h1'), ref.track, { skill: 0.9, aggression: 0.7 }) };
const N = Math.round(seconds / TICK);
const inputs = { h0: [], h1: [] };
const refHashes = [];
for (let t = 0; t < N; t++) {
  onTick(ref, t);
  const byId = {};
  for (const id of ['h0', 'h1']) {
    const c = ref.state === 'racing' ? drivers[id].control(TICK, ref.cars, 'race') : { steer: 0, throttle: t % 50 < 25 ? 1 : 0, brake: 0, handbrake: false };
    const p = packCtl({ ...c, drs: true, shiftUp: false, shiftDown: false });
    inputs[id].push(p); byId[id] = unpackCtl(p);
  }
  ref.step(TICK, { byId }); ref.drainEvents();
  refHashes.push(hashRace(ref));
}

// two clients; each sends its local input (with input delay) to the other, which receives it `latency`
// ticks later with jitter
function client(localId) {
  const race = new Race(buildTrack(trackById(trackId)), { ...settings, localId });
  return new RollbackSession(race, ['h0', 'h1'], localId, { delay: 2, maxRollback: 60, onTick });
}
const A = client('h0'), B = client('h1');
const wire = [];   // { at, to, id, t, p }
let jitter = 12345;
const rnd = () => { jitter = (jitter * 1103515245 + 12345) >>> 0; return jitter / 4294967296; };
let steps = 0;
// browser-like mode (BURST=1): each client runs frames of 1-3 ticks, sends one message per frame repeating
// the last 10 ticks, and the channel is unordered and drops 10 % of the messages
const BURST = process.env.BURST === '1', DROP = +(process.env.DROP || 0);
while ((A.tick < N || B.tick < N) && steps < N * 3) {
  steps++;
  for (const [s, other, id] of [[A, B, 'h0'], [B, A, 'h1']]) {
    if (s.tick >= N) continue;
    if (BURST) {
      const n = 1 + Math.floor(rnd() * 3);
      let first = -1;
      for (let j = 0; j < n && s.tick < N; j++) {
        const t = s.tick + s.delay;
        if (t < N && !s.inputs.get(id).has(t)) { s.receive(id, t, inputs[id][t]); if (first < 0) first = t; }
        if (!s.advance()) break;
      }
      if (first >= 0) {
        const m = s.inputs.get(id); let from = first; while (from > first - 10 && m.has(from - 1)) from--;
        const list = []; for (let k = from; m.has(k); k++) list.push([k, m.get(k)]);
        if (rnd() >= DROP) wire.push({ at: steps + latency + Math.floor(rnd() * 8), to: other, id, list });
      }
      continue;
    }
    const t = s.tick + s.delay;
    if (t < N && !s.inputs.get(id).has(t)) {
      const p = inputs[id][t];
      s.receive(id, t, p);
      wire.push({ at: steps + latency + Math.floor(rnd() * 6), to: other, id, t, p });
    }
    s.advance();
  }
  for (let i = wire.length - 1; i >= 0; i--) if (wire[i].at <= steps) { const w = wire[i]; if (w.list) { for (const [k, p] of w.list) w.to.receive(w.id, k, p); } else w.to.receive(w.id, w.t, w.p); wire.splice(i, 1); }
}
// flush: deliver everything still in flight and catch up
for (const w of wire) { if (w.list) { for (const [k, p] of w.list) w.to.receive(w.id, k, p); } else w.to.receive(w.id, w.t, w.p); }
// (BURST: a dropped tail is never re-sent; fill it in from the reference inputs like a final redundant packet)
if (BURST) for (const [s, id] of [[A, 'h1'], [B, 'h0']]) for (let k = 0; k < N; k++) s.receive(id, k, inputs[id][k]);
for (const s of [A, B]) { s.settle(); }

const hA = hashRace(A.race), hB = hashRace(B.race), hR = refHashes[A.tick - 1];
console.log(`latency ${latency} ticks (${Math.round(latency * TICK * 1000)} ms), ${seconds} s, ${trackId}/${weather}`);
console.log(`A tick ${A.tick} rollbacks ${A.stats.rollbacks} resim ${A.stats.resimTicks} stalls ${A.stats.stalls} lost ${A.stats.lostRollback || 0}`);
// periodic hashes of both clients must agree with the reference wherever both have one
let hashBad = 0; for (const [t, h] of (A.hashes || new Map())) if (B.hashes.has(t) && B.hashes.get(t) !== h) hashBad++;
console.log(`hash mismatches A/B ${hashBad}`);
console.log(`B tick ${B.tick} rollbacks ${B.stats.rollbacks} resim ${B.stats.resimTicks} stalls ${B.stats.stalls}`);
const p0 = A.race.cars.find((c) => c.id === 'h0'), p1 = A.race.cars.find((c) => c.id === 'h1');
console.log(`h0 progress ${p0.progress.toFixed(1)} h1 ${p1.progress.toFixed(1)}`);
const ok = hA === hB && hA === hR;
console.log(ok ? `OK: both clients match the reference (hash ${hA.toString(16)})` : `FAIL: A ${hA.toString(16)} B ${hB.toString(16)} ref ${hR.toString(16)}`);
process.exit(ok ? 0 : 1);
