// Dev tool: how does the car react to steering input at speed? (spins, slip, lateral g)
// usage: node tools/steer-test.mjs
import { buildTrack } from '../src/game/track.js';
import { Car, stepCar } from '../src/game/physics.js';
import { freshTyres } from '../src/game/tyres.js';

const track = buildTrack();
function run(speed, steer, secs = 2, ramp = 0.15) {
  const car = new Car({ id: 't', isPlayer: false, team: {} });
  car.tyres = freshTyres('medium', 95);
  const p = track.pointAt(-300, 0); // main straight
  car.place(p.x, p.z, p.heading, speed);
  car.q = track.query(car.x, car.z, -1, car.q);
  const dt = 1 / 120;
  let maxSlip = 0, maxYaw = 0, maxLat = 0, spun = false;
  const h0 = car.heading;
  for (let t = 0; t < secs; t += dt) {
    const s = Math.min(1, t / ramp) * steer;
    stepCar(car, dt, { ...track, surface: () => 'asphalt', inPitLane: () => false }, { steer: s, throttle: 0.6, brake: 0 });
    const beta = Math.abs(Math.atan2(car.vl, Math.max(1, Math.abs(car.vf))));
    maxSlip = Math.max(maxSlip, beta); maxYaw = Math.max(maxYaw, Math.abs(car.yawRate)); maxLat = Math.max(maxLat, Math.abs(car.accelLat));
    if (beta > 0.35) spun = true;
  }
  return `v=${(speed * 3.6).toFixed(0)}km/h steer=${steer}: slip ${(maxSlip * 57.3).toFixed(1)}deg yaw ${maxYaw.toFixed(2)}rad/s lat ${(maxLat / 9.81).toFixed(2)}g turn ${((car.heading - h0) * 57.3).toFixed(0)}deg ${spun ? 'SPIN' : ''}`;
}
for (const v of [30, 55, 80]) for (const s of [0.15, 0.35, 0.6, 1]) console.log(run(v, s));
