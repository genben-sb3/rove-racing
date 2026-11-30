// Dev tool: can a human-like DIGITAL controller (keys only: -1/0/1) lap the track? + pit lane + respawn checks
import { buildTrack } from '../src/game/track.js';
import { Race } from '../src/game/race.js';
const track = buildTrack();
const race = new Race(track, { laps: 2, difficulty: 'normal', teamId: 'vortex', seed: 9 });
race.start();
const p = race.player;
const surf = {}; let walls = 0, t = 0;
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
  t += dt;
}
console.log('digital driver: finished', p.finished, 'time', p.finishTime.toFixed(1), 'laps', p.lapTimes.map((x) => x.toFixed(1)), 'walls', walls, surf);

// pit lane limiter + wall
const r2 = new Race(track, { laps: 3, difficulty: 'normal', teamId: 'vortex', seed: 3 });
r2.start();
const q = r2.player;
const pp = track.pointAt(-150, track.hw[0] + 8);
q.place(pp.x, pp.z, pp.heading, 60); q.hold = false;
let vmax = 0, minV = 999;
for (let i = 0; i < 60 * 8; i++) { r2.step(dt, { steer: 0, throttle: 1, brake: 0, handbrake: false }); vmax = Math.max(vmax, q.speed); minV = Math.min(minV, q.speed); }
console.log('pit lane: start 60 m/s -> after 8 s speed', q.speed.toFixed(1), 'limiter', q.limiter, 'surface', q.surface, 'd', q.q.d.toFixed(1));
// drive into the pit wall from the track side
const w = track.pointAt(-100, track.hw[0] - 1);
q.place(w.x, w.z, w.heading + 0.12, 50);
let hit = 0; for (let i = 0; i < 60 * 3; i++) { r2.step(dt, { steer: 0, throttle: 1, brake: 0, handbrake: false }); for (const e of r2.drainEvents()) if (e.type === 'wall') hit++; }
console.log('pit wall: hits', hit, 'd', q.q.d.toFixed(1), 'speed', q.speed.toFixed(1), 'finite', Number.isFinite(q.x));
// respawn
r2.respawn(q);
console.log('respawn ok: surface', q.surface, 'speed', q.speed.toFixed(1), 'd', q.q.d.toFixed(1));
