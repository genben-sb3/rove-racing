// Dev tool: full steering lock at speed on the main straight - does the car grip, slide or spin?
// Compares physics modes for a keyboard / touch player who just holds the key.
// usage: node tools/lock-test.mjs [track] [speed m/s] [seconds]
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';
import { Race } from '../src/game/race.js';

const track = buildTrack(trackById(process.argv[2] || 'kart'));
const v0 = +(process.argv[3] || 25), secs = +(process.argv[4] || 1.2);
for (const physics of ['sim', 'arcade']) {
  for (const stab of [true, false]) {
    const race = new Race(track, { laps: 3, difficulty: 'normal', teamId: 'vortex', seed: 4, physics, mode: 'trial', stab });
    race.start();
    const p = race.player;
    const pt = track.pointAt(-track.length * 0.02, 0);
    p.place(pt.x, pt.z, pt.heading, v0); p.hold = false;
    race.state = 'racing';
    let maxSlip = 0, maxBeta = 0, maxLat = 0;
    const dt = 1 / 60;
    for (let i = 0; i < secs * 60; i++) {
      race.step(dt, { steer: 1, throttle: 0.6, brake: 0 });
      race.drainEvents();
      maxSlip = Math.max(maxSlip, Math.abs(p.slipR));
      maxBeta = Math.max(maxBeta, Math.abs(Math.atan2(p.vl, Math.max(1, Math.abs(p.vf)))));
      maxLat = Math.max(maxLat, Math.abs(p.accelLat));
    }
    console.log(`${track.id} ${physics.padEnd(3)} stab ${stab ? 'on ' : 'off'} @${v0} m/s: max rear slip ${(maxSlip * 57.3).toFixed(1)} deg, max body slip ${(maxBeta * 57.3).toFixed(1)} deg, max lat ${(maxLat / 9.81).toFixed(2)} g, end speed ${p.speed.toFixed(1)}`);
  }
}
