// Dev tool: time series of a full-lock steering input at speed (body slip, lateral offset, surface).
// usage: node tools/lock-trace.mjs [track] [physics] [speed] [stab 0|1] [steer] [throttle]
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';
import { Race } from '../src/game/race.js';

const track = buildTrack(trackById(process.argv[2] || 'kart'));
const physics = process.argv[3] || 'sim', v0 = +(process.argv[4] || 25), stab = process.argv[5] !== '0';
const steer = +(process.argv[6] || 1), thr = +(process.argv[7] || 0.6);
const race = new Race(track, { laps: 3, difficulty: 'normal', teamId: 'vortex', seed: 4, physics, mode: 'trial', stab });
race.start();
const p = race.player;
const pt = track.pointAt(-track.length * 0.02, -track.hw[0] + 1.5);
p.place(pt.x, pt.z, pt.heading, v0); p.hold = false;
race.state = 'racing';
const dt = 1 / 60;
for (let i = 1; i <= 60; i++) {
  race.step(dt, { steer, throttle: thr, brake: 0 });
  race.drainEvents();
  if (i % 4 === 0) {
    const beta = Math.atan2(p.vl, Math.max(1, Math.abs(p.vf))) * 57.3;
    console.log(`t ${(i * dt).toFixed(2)} v ${p.speed.toFixed(1)} beta ${beta.toFixed(1)} slipF ${(p.slipF * 57.3).toFixed(1)} slipR ${(p.slipR * 57.3).toFixed(1)} yaw ${p.yawRate.toFixed(2)} lat ${(p.accelLat / 9.81).toFixed(2)}g d ${p.q.d.toFixed(1)} ${p.surface}`);
  }
}
