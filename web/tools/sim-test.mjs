// Dev tool: headless race simulation to validate physics + AI + race logic.
import { buildTrack } from '../src/game/track.js';
import { Race } from '../src/game/race.js';
import { trackById } from '../src/game/tracks.js';

const diff = process.argv[2] || 'normal';
const laps = Number(process.argv[3] || 3);
const track = buildTrack(trackById(process.argv[4] || 'park'));
const weather = process.argv[5] || 'dry';
const race = new Race(track, { laps, difficulty: diff, teamId: 'vortex', seed: 5, weather, physics: process.env.PHYS || 'sim' });
race.start();
const counts = { wall: 0, car: 0, respawn: 0, wallStrong: 0, carStrong: 0 };
const surf = {};
const dt = 1 / 60;
let t = 0;
const t0 = Date.now();
const log = (e) => {
  if (e.type === 'lap') console.log(`  ${e.car.code} lap ${e.lap} ${e.time.toFixed(2)}s${e.fastest ? ' FASTEST' : ''}`);
};
while (t < 400 && race.cars.some((c) => !c.finished)) {
  const pctl = race.player.finished ? null : race.player.ai.control(dt, race.cars, 'race');
  race.step(dt, pctl || { steer: 0, throttle: 0, brake: 0 });
  for (const e of race.drainEvents()) {
    if (e.type === 'wall') { counts.wall++; if (e.strength > 8) counts.wallStrong++; if (e.strength > 8 && counts.wallStrong < 8) console.log(`  WALL ${e.car.code} t=${t.toFixed(1)} s=${e.car.q.s.toFixed(0)} str=${e.strength.toFixed(1)} v=${e.car.speed.toFixed(0)} d=${e.car.q.d.toFixed(1)}`); }
    if (e.type === 'car') { counts.car++; if (e.strength > 5) counts.carStrong++; if (e.strength > 5 && counts.carStrong < 8) console.log(`  CAR ${e.a.code}-${e.b.code} t=${t.toFixed(1)} s=${e.a.q.s.toFixed(0)} str=${e.strength.toFixed(1)}`); }
    if (e.type === 'respawn') { counts.respawn++; console.log(`  RESPAWN ${e.car.code} t=${t.toFixed(1)} s=${e.car.q.s.toFixed(0)}`); }
    if (e.type === 'pitOut') console.log(`  PIT ${e.car.code} t=${t.toFixed(1)} -> ${e.compound} (wet ${e.car.wet.toFixed(2)} rain ${race.weather.rain.toFixed(2)})`);
    log(e);
  }
  for (const c of race.cars) surf[c.surface] = (surf[c.surface] || 0) + 1;
  t += dt;
}
console.log('sim time', t.toFixed(1), 's, wall time', Date.now() - t0, 'ms');
console.log(counts, surf);
for (const r of race.results()) console.log(r.pos, r.car.code, r.car.team.id.padEnd(8), r.finished ? r.time.toFixed(2) : 'DNF', 'best', r.bestLap.toFixed(2), 'skill', r.car.ai.skill.toFixed(3));
