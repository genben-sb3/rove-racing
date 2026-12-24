// Drive assist: a clumsy keyboard driver (full lock or nothing, brakes late, reacts 0.12 - 0.25 s late: average of four) with the assist off / light / strong.
// usage: node tools/assist-test.mjs [track...]
import { buildTrack } from '../src/game/track.js';
import { Race } from '../src/game/race.js';
import { trackById } from '../src/game/tracks.js';
import { DriveAssist, ASSIST_LEVELS } from '../src/game/driveAssist.js';
const T = 1 / 120;
for (const id of process.argv.length > 2 ? process.argv.slice(2) : ['park', 'coast', 'monte', 'kart']) for (const level of ASSIST_LEVELS) {
  const track = buildTrack(trackById(id)), sum = [0, 0, 0, 0], lags = [15, 20, 25, 30];
  for (const lag of lags) lap(track, level, lag).forEach((v, k) => { sum[k] += v / lags.length; });
  console.log(`${id.padEnd(6)} ${level.padEnd(7)} lap ${sum[0].toFixed(1)} s, off track ${sum[1].toFixed(1)} s, steering travel ${sum[2].toFixed(0)}, resets ${sum[3]}`);
}
function lap(track, level, lag) {
  const race = new Race(track, { mode: 'trial', teamId: 'vortex', seed: 7, weather: 'dry', wear: 'off', damage: false, physics: 'sim' });
  const car = race.player, A = new DriveAssist(); A.level = level; race.start();
  const line = track.line, N = track.N, ds = track.length / N, delay = [];
  let off = 0, jerk = 0, last = 0, stuck = 0, t = 0, raw = { steer: 0, throttle: 1, brake: 0 };
  for (; t < 240 && car.lapsDone < 1; t += T) {
    const q = car.q, v = Math.max(3, car.vf), j = (q.i + Math.round((10 + v * 0.4) / ds)) % N;
    const dx = track.cx[j] + track.nx[j] * line.off[j] - car.x, dz = track.cz[j] + track.nz[j] * line.off[j] - car.z;
    const right = dx * -Math.cos(car.heading) + dz * Math.sin(car.heading), ang = right / Math.hypot(dx, dz);
    const vt = line.speed[(q.i + Math.round((2 + v * 0.18) / ds)) % N];   // brakes too late
    delay.push({ steer: ang > 0.045 ? 1 : ang < -0.045 ? -1 : 0, throttle: v < vt * 1.03 ? 1 : 0, brake: v > vt * 1.08 ? 1 : 0, handbrake: false, drs: true });
    if (delay.length > lag) raw = delay.shift();
    race.step(T, A.apply(raw, car, track, T)); race.events.length = 0;
    if (Math.abs(q.d) > q.hw) off += T;
    jerk += Math.abs(car.steer - last); last = car.steer;
    if (car.stuckTimer > 2) { race.respawn(car); stuck++; }
  }
  return [t, off, jerk, stuck];
}
