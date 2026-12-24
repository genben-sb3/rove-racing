// Netcode test without a network: a host and two guests; one guest falls silent and is handed to the AI while its last
// inputs reached the others only in part, and the drivers make pit choices. Both remaining races must stay identical.
// usage: node tools/net-drop-test.mjs [runs]
import { buildTrack } from '../src/game/track.js';
import { Race } from '../src/game/race.js';
import { trackById } from '../src/game/tracks.js';
import { RollbackSession, TICK, CMD } from '../src/game/net/rollback.js';
import { AIDriver } from '../src/game/ai.js';

const ids = ['h0', 'h1', 'h2'], N = 1500, runs = +(process.argv[2] || 6);
const run = (seed) => {
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
  const settings = { laps: 3, difficulty: 'normal', seed, weather: 'dry', wear: 'race', physics: 'sim', humans: ids.map((id, k) => ({ id, name: id, code: 'AB' + k, num: k + 3, teamId: 'vortex', slot: 5 + k })) };
  const C = {};
  for (const id of ids) {
    const race = new Race(buildTrack(trackById('park')), { ...settings, localId: id }), drops = [];
    C[id] = { drops, ok: true, s: new RollbackSession(race, ids, id, { delay: 3, maxRollback: 60, onTick: (r, t) => { if (t === 60) r.start(); for (const [d, k] of drops) if (k === t) r.cars.find((c) => c.id === d).autopilot = true; } }) };
    C[id].ai = new AIDriver(race.cars.find((c) => c.id === id), race.track, { skill: 0.88, aggression: 0.6 });
  }
  const wire = [], quiet = 500 + Math.floor(rnd() * 100);
  const send = (to, at, f) => wire.push({ to, at, f });
  let dropped = false;
  for (let step = 0; step < N * 2 && Math.min(C.h0.s.tick, C.h1.s.tick) < N; step++) {
    for (const id of ids) {
      const c = C[id], t = c.s.tick;
      if (t >= N || (id === 'h2' && step > quiet)) continue;
      if (!c.s.inputs.get(id).has(t + 3) && t + 3 > c.s.confirmed.get(id)) {
        c.ai.car = c.s.race.cars.find((x) => x.id === id);
        const [k, p] = c.s.localInput(c.s.race.state === 'racing' ? c.ai.control(TICK, c.s.race.cars, 'race') : { steer: 0, throttle: 0, brake: 0 }, rnd() < 0.01 ? (rnd() < 0.3 ? CMD.reset() : rnd() < 0.3 ? CMD.aids({ tc: rnd() < 0.5, abs: true, stab: rnd() < 0.5, manual: false }) : CMD.pit({ plan: rnd() < 0.5 ? 'soft' : 'hard', fixWing: rnd() < 0.5, fixRear: true, want: false })) : null);
        const relay = (from) => { for (const o of ids) if (o !== id && o !== 'h0') send(o, from + 4 + rnd() * 30, () => { if (!C[o].s.dropped.has(id)) C[o].s.receive(id, k, p); }); };
        if (id === 'h0') relay(step);
        else send('h0', step + 4 + rnd() * 30, (now) => { if (C.h0.s.dropped.has(id)) return; C.h0.s.receive(id, k, p); relay(now); });
      }
      c.s.advance();
    }
    if (!dropped && step === quiet + 25) {   // the last inputs are still on their way
      dropped = true;
      const h = C.h0.s, c = h.confirmed.get('h2'), at = Math.max(h.tick + 30, c + 1), tail = h.tail('h2', c);
      C.h0.drops.push(['h2', at]); C.h0.ok = h.dropHuman('h2', at, c, tail);
      send('h1', step + 5 + rnd() * 70, () => { C.h1.drops.push(['h2', at]); C.h1.ok = C.h1.s.dropHuman('h2', at, c, tail); });
    }
    for (let i = wire.length - 1; i >= 0; i--) if (wire[i].at <= step) { const w = wire[i]; wire.splice(i, 1); w.f(step); }
  }
  for (const w of wire) w.f(1e9);
  C.h0.s.settle(); C.h1.s.settle();
  let n = 0, bad = 0;
  const a = C.h0.s.hashes, b = C.h1.s.hashes; for (const [t, h] of a) if (b.has(t)) { n++; if (b.get(t) !== h) bad++; }
  const pits = ids.map((id) => [C.h0, C.h1].map((c) => { const q = c.s.race.cars.find((x) => x.id === id).pit; return CMD.pit(q); }));
  const ok = C.h0.ok && C.h1.ok && n > 3 && !bad && pits.every(([x, y]) => x === y) && C.h0.s.race.cars.find((c) => c.id === 'h2').autopilot && C.h1.s.race.cars.find((c) => c.id === 'h2').autopilot;
  console.log(`${ok ? 'OK  ' : 'FAIL'} seed ${seed}: ${n} hashes, ${bad} differ, lost ${C.h0.s.stats.lostRollback || 0}/${C.h1.s.stats.lostRollback || 0}, pit ${pits.map((x) => x.join('=')).join(' ')}`);
  return ok;
};
let ok = true; for (let k = 1; k <= runs; k++) ok = run(k * 7919) && ok;
process.exit(ok ? 0 : 1);
