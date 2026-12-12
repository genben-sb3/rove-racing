// Dev tool: can a human-like DIGITAL controller (keys only: -1/0/1) lap the track? + pit lane + respawn checks
// usage: node tools/digital-test.mjs [track] [physics: sim | pro | arcade]
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';
import { Race } from '../src/game/race.js';
import { PIT } from '../src/game/config.js';
const track = buildTrack(trackById(process.argv[2] || 'park'));
const physics = process.argv[3] || 'sim';
const race = new Race(track, { laps: 2, difficulty: 'normal', teamId: 'vortex', seed: 9, physics });
race.start();
const p = race.player;
const surf = {}; let walls = 0, t = 0, lift = 0;
const dt = 1 / 60;
const ctl = { steer: 0, throttle: 0, brake: 0, handbrake: false };
while (!p.finished && t < 400) {
  const a = p.ai.control(dt, race.cars, 'race');
  // quantise to keyboard-like inputs, slightly sloppy
  ctl.steer = Math.abs(a.steer) > 0.25 ? Math.sign(a.steer) : 0;
  ctl.throttle = a.throttle > 0.6 ? 1 : 0;
  ctl.brake = a.brake > 0.3 ? 1 : 0;
  race.step(dt, ctl);
  for (const e of race.drainEvents()) if (e.type === 'wall' && e.car === p) walls++;
  surf[p.surface] = (surf[p.surface] || 0) + 1;
  if (p.liftR > 0.999) lift += dt;
  t += dt;
}
console.log(`digital driver (${physics}): finished`, p.finished, 'time', p.finishTime.toFixed(1), 'laps', p.lapTimes.map((x) => x.toFixed(1)), 'walls', walls, 'inside rear in the air', lift.toFixed(1) + ' s', surf);

// pit lane limiter + wall (positions relative to this class's pit lane)
const r2 = new Race(track, { laps: 3, difficulty: 'normal', teamId: 'vortex', seed: 3, physics });
r2.start();
const q = r2.player;
const pp = track.pointAt(PIT.u0 + 0.5 * (PIT.u1 - PIT.u0), track.hw[0] + PIT.gap + PIT.width / 2);
q.place(pp.x, pp.z, pp.heading, 60); q.hold = false;
let vmax = 0, minV = 999;
for (let i = 0; i < 480; i++) {
  r2.step(dt, { steer: 0, throttle: 1, brake: 0 });
  r2.drainEvents();
  if (i > 240) { vmax = Math.max(vmax, q.speed); minV = Math.min(minV, q.speed); }
}
console.log('pit lane: after 8 s speed', q.speed.toFixed(1), 'limit', +PIT.pitLimit || '', 'limiter', q.limiter, 'surface', q.surface, 'd', q.q.d.toFixed(1));
