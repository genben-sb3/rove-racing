// Dev tool: how forgiving is a physics mode? The player's AI drives too fast for the line (skill > 1)
// and we count seconds sliding / off the asphalt and spins per lap.
// usage: node tools/overdrive-test.mjs [track] [physics: sim | pro | arcade] [skill]
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';
import { Race } from '../src/game/race.js';

const track = buildTrack(trackById(process.argv[2] || 'park'));
const physics = process.argv[3] || 'sim', skill = +(process.argv[4] || 1.08);
const race = new Race(track, { laps: 3, difficulty: 'normal', teamId: 'vortex', seed: 4, physics, mode: 'trial' });
race.start();
const p = race.player;
p.ai.skill = skill;
let t = 0, slide = 0, off = 0, spins = 0, wasSpin = false, lift = 0;
const dt = 1 / 60;
while (p.lapsDone < 3 && t < 600) {
  race.step(dt, p.ai.control(dt, race.cars, 'race'));
  race.drainEvents();
  if (p.slide > 0.35) slide += dt;
  if (p.surface === 'grass' || p.surface === 'gravel') off += dt;
  const spin = Math.abs(p.vl) > Math.max(4, Math.abs(p.vf));
  if (spin && !wasSpin) spins++;
  wasSpin = spin;
  if (p.liftR > 0.999) lift += dt;
  t += dt;
}
const n = Math.max(1, p.lapsDone);
console.log(`${track.id} ${physics} skill ${skill}: laps ${p.lapTimes.map((x) => x.toFixed(2)).join(' ')} | per lap: sliding ${(slide / n).toFixed(1)} s, off ${(off / n).toFixed(1)} s, spins ${(spins / n).toFixed(1)}, inside rear up ${(lift / n).toFixed(1)} s`);
