// Dev tool: forces a heavy crash and logs damage, debris, flags, VSC/SC and DRS usage.
// usage: node tools/crash-test.mjs [laps] [crashAt s] [steer] [seed]
import { buildTrack } from '../src/game/track.js';
import { Race } from '../src/game/race.js';

const laps = +(process.argv[2] || 5), crashAt = +(process.argv[3] || 30), crashSteer = +(process.argv[4] || 1), seed = +(process.argv[5] || 11);
const manual = process.argv[6] === 'manual';   // player drives a manual gearbox (fixed shift policy)
const trackId = process.argv[7] || 'park';
const weather = process.argv[8] || 'dry';
const setupArg = process.argv[9] && process.argv[9] !== '-' ? process.argv[9].split(',').map(Number) : null;   // '-' = none
const physics = process.argv[10] || 'sim';   // sim | arcade
// 'perf': three teams with developed / weaker cars (career parts)
const teamPerf = process.argv[11] === 'perf' ? { aurum: { power: 1.04, grip: 1.03, brake: 1.05 }, vortex: { power: 1.02, grip: 1.04, brake: 1.0 }, phantom: { power: 0.97, grip: 0.98, brake: 0.96 } } : undefined;
const { trackById } = await import('../src/game/tracks.js');
const track = buildTrack(trackById(trackId));
const race = new Race(track, { laps, difficulty: 'normal', teamId: 'vortex', seed, wear: 'race', gearbox: manual ? 'manual' : 'auto', weather, physics, teamPerf, setup: setupArg ? { wing: setupArg[0], brakeBias: setupArg[1], gearing: setupArg[2], ride: setupArg[3] } : undefined });
race.start();
const dt = 1 / 120;
let t = 0;
const victim = race.cars.find((c) => c.code === 'OKA');
const origControl = victim.ai.control.bind(victim.ai);
victim.ai.control = (d, cars, mode) => {
  const c = origControl(d, cars, mode);
  if (t > crashAt && t < crashAt + 1.5) { c.steer = crashSteer; c.throttle = 1; c.brake = 0; }
  return c;
};
const drsSteps = {};
let scSeen = 0, vscSeen = 0, maxDebris = 0;
const P = race.player;
while (t < laps * 120 && race.cars.some((c) => !c.finished && !c.retired)) {
  let pc = P.finished || P.retired ? { steer: 0, throttle: 0, brake: 0 } : P.ai.control(dt, race.cars, 'race');
  if (manual) pc = { ...pc, shiftUp: P.rpmNorm > 0.95, shiftDown: P.rpmNorm < 0.45 && P.manualGear > 1 && P.brake > 0.3 };
  race.step(dt, pc);
  t += dt;
  for (const c of race.cars) if (c.drsOpen) drsSteps[c.code] = (drsSteps[c.code] || 0) + 1;
  if (race.rc.sc) scSeen += dt;
  if (race.rc.vsc) vscSeen += dt;
  maxDebris = Math.max(maxDebris, race.rc.debris.length);
  for (const m of race.rc.messages.splice(0)) console.log(`${t.toFixed(1)}s RC: ${m.text}`);
  for (const e of race.drainEvents()) {
    const c = e.car;
    if (e.type === 'part') console.log(`${t.toFixed(1)}s ${c.code} LOST ${e.part}`);
    if (e.type === 'retire') console.log(`${t.toFixed(1)}s ${c.code} RETIRED (${e.reason})`);
    if (e.type === 'puncture') console.log(`${t.toFixed(1)}s ${c.code} PUNCTURE wheel ${e.wheel} (debris)`);
    if (e.type === 'wall' && e.strength > 8) console.log(`${t.toFixed(1)}s ${c.code} hits wall ${e.strength.toFixed(1)} m/s  dmg ${JSON.stringify({ wl: c.dmg.wingL.toFixed(2), wr: c.dmg.wingR.toFixed(2), r: c.dmg.rear.toFixed(2), f: c.dmg.floor.toFixed(2), s: c.dmg.susp.map((x) => x.toFixed(2)), p: c.dmg.punct.map((x) => +x.toFixed(2)) })}`);
    if (e.type === 'car' && e.strength > 6) console.log(`${t.toFixed(1)}s contact ${e.a.code}-${e.b.code} ${e.strength.toFixed(1)} m/s (${e.culprit.code} ${e.blame.toFixed(1)})`);
    if (e.type === 'penalty') console.log(`${t.toFixed(1)}s ${c.code} PENALTY ${e.seconds}s ${e.reason}`);
    if (e.type === 'giveBack') console.log(`${t.toFixed(1)}s ${c.code} GIVE BACK ${e.other.code}`);
    if (e.type === 'placeReturned') console.log(`${t.toFixed(1)}s ${c.code} RETURNED ${e.other.code}`);
    if (e.type === 'pitIn') console.log(`${t.toFixed(1)}s ${c.code} PIT IN  dmg ${c.damage.toFixed(2)} punct ${c.dmg.punct.some((x) => x > 0)}`);
    if (e.type === 'pitOut') console.log(`${t.toFixed(1)}s ${c.code} PIT OUT ${e.compound} ${e.time.toFixed(1)}s ${e.repaired ? '+repair' : ''}`);
  }
}
console.log(`time ${t.toFixed(1)}  SC ${scSeen.toFixed(1)}s  VSC ${vscSeen.toFixed(1)}s  maxDebris ${maxDebris}`);
console.log('DRS open seconds { ' + Object.entries(drsSteps).map(([k, v]) => `${k}: ${+(v * dt).toFixed(1)}`).join(', ') + ' }');   // one line, like the C++ tool
for (const r of race.results()) console.log(r.pos, r.car.code, r.finished ? r.time.toFixed(2) : `DNF (${r.reason})`, 'stops', r.stops, r.tyres.join('>'), 'dmg', r.car.damage.toFixed(2));
if (manual) console.log('player gear', P.manualGear, 'best', P.bestLap.toFixed(3));
