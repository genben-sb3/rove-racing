// Dev tool: tune kart parameters - full-lock stability (max body slip, steer 0.7 / 1.0 at 25 m/s, no
// stability aid) and AI lap time, per physics mode.
// usage: node tools/kart-tune.mjs
import { VEHICLES, useVehicle } from '../src/game/config.js';
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';
import { Race } from '../src/game/race.js';

const base = JSON.parse(JSON.stringify(VEHICLES.kart));
function lock(track, physics, steer) {
  const r = new Race(track, { laps: 3, teamId: 'vortex', seed: 4, mode: 'trial', stab: false, physics });
  r.start();
  const p = r.player;
  const pt = track.pointAt(-track.length * 0.02, -track.hw[0] + 1.5);
  p.place(pt.x, pt.z, pt.heading, 25); p.hold = false; r.state = 'racing';
  let maxB = 0;
  for (let i = 0; i < 48; i++) { r.step(1 / 60, { steer, throttle: 0.3, brake: 0 }); r.drainEvents(); maxB = Math.max(maxB, Math.abs(Math.atan2(p.vl, Math.max(1, Math.abs(p.vf))) * 57.3)); }
  return maxB;
}
function lap(track, physics) {
  const r = new Race(track, { laps: 3, teamId: 'vortex', seed: 4, mode: 'trial', physics });
  r.start();
  const p = r.player; p.ai.skill = 1;
  let t = 0;
  while (p.lapsDone < 2 && t < 300) { r.step(1 / 60, p.ai.control(1 / 60, r.cars, 'race')); r.drainEvents(); t += 1 / 60; }
  return p.lapTimes[1] || NaN;
}
function run(label, mut) {
  VEHICLES.kart = JSON.parse(JSON.stringify(base)); mut(VEHICLES.kart);
  useVehicle('formula');                          // force a re-apply of the kart class
  const track = buildTrack(trackById('kart'));
  const out = ['sim', 'arcade'].map((ph) => `${ph}: slip ${lock(track, ph, 0.7).toFixed(0)}/${lock(track, ph, 1).toFixed(0)} deg, lap ${lap(track, ph).toFixed(2)}`);
  console.log(label.padEnd(16), out.join(' | '));
}
for (const [f, r] of [[1, 1], [0.97, 1.06], [0.95, 1.1], [0.93, 1.14], [0.9, 1.18]]) run(`grip ${f}/${r}`, (c) => { c.sim.gripF = f; c.sim.gripR = r; });
