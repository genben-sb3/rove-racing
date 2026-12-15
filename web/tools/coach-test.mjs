// Dev tool: where would the beginner coach call "BRAKE NOW"? The player steers with its AI but holds full
// throttle and never brakes; prints the first calls (same rule as main.js mustBrake).
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';
import { Race } from '../src/game/race.js';
import { PHYS } from '../src/game/config.js';

const track = buildTrack(trackById(process.argv[2] || 'park'));
const race = new Race(track, { laps: 2, difficulty: 'easy', teamId: 'vortex', seed: 3 });
race.start();
const p = race.player, dt = 1 / 60;
let calls = 0;
for (let k = 0; k < 60 * 40 && calls < 6; k++) {
  const a = p.ai.control(dt, race.cars, 'race');
  race.step(dt, { steer: a.steer, throttle: 1, brake: 0 });
  race.drainEvents();
  if (race.state !== 'racing' || p.speed <= 12) continue;
  const line = track.line, N = track.N, ds = track.length / N;
  const vl = line.speed[(p.q.i + Math.round((p.speed * 0.45) / ds)) % N];
  if (p.speed > vl * 1.04 + 1) { calls++; console.log(`t ${race.time.toFixed(1)} i ${p.q.i} v ${(p.speed * 3.6).toFixed(0)} km/h, line ${(vl * 3.6).toFixed(0)} km/h`); for (let s = 0; s < 120; s++) { const a2 = p.ai.control(dt, race.cars, 'race'); race.step(dt, a2); race.drainEvents(); } }
}
console.log('calls', calls, 'surface', p.surface, 'retired', p.retired);
