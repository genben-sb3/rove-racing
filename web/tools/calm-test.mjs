// How much does the car swing and slide when it is driven with hard key presses by somebody who reacts 0.1 - 0.25 s late?
// usage: node tools/calm-test.mjs [track...]
import { buildTrack } from '../src/game/track.js';
import { Race } from '../src/game/race.js';
import { trackById } from '../src/game/tracks.js';
const T = 1 / 120, deg = 57.3;
const make = (track) => { const r = new Race(track, { mode: 'trial', teamId: 'vortex', seed: 7, weather: 'dry', wear: 'off', damage: false, physics: 'sim' }); r.start(); return r; };
function slalom(track, kmh) {   // left, right, let go, on an open field
  const race = make(track), car = race.player, p = track.pointAt(-300, 0); car.place(p.x, p.z, p.heading, kmh / 3.6);
  let slip = 0, yaw = 0, swings = 0, sign = 0, settle = 0;
  for (let t = 0; t < 4; t += T) {
    car.q = track.query(car.x, car.z, -1, car.q);
    const raw = { steer: t < 0.4 ? -1 : t < 0.8 ? 1 : 0, throttle: 1, brake: 0, handbrake: false };
    stepCar(car, T, open, raw);
    slip = Math.max(slip, Math.abs(Math.atan2(car.vl, Math.max(1, car.vf)))); yaw = Math.max(yaw, Math.abs(car.yawRate));
    if (t > 0.8) { if (Math.abs(car.yawRate) > 0.03) settle = t - 0.8; const s = Math.sign(car.yawRate); if (Math.abs(car.yawRate) > 0.03 && s !== sign) { swings++; sign = s; } }
  }
  return `slip ${(slip * deg).toFixed(1)} deg, yaw ${(yaw * deg).toFixed(0)} deg/s, calm after ${settle.toFixed(2)} s, swings ${swings}`;
}
function lap(track, lag) {
  const race = make(track), car = race.player, line = track.line, N = track.N, ds = track.length / N, delay = [];
  let t = 0, off = 0, slide = 0, push = 0, raw = { steer: 0, throttle: 1, brake: 0 };
  for (; t < 240 && car.lapsDone < 1; t += T) {
    const q = car.q, v = Math.max(3, car.vf), j = (q.i + Math.round((10 + v * 0.4) / ds)) % N;
    const dx = track.cx[j] + track.nx[j] * line.off[j] - car.x, dz = track.cz[j] + track.nz[j] * line.off[j] - car.z;
    const ang = (dx * -Math.cos(car.heading) + dz * Math.sin(car.heading)) / Math.hypot(dx, dz), vt = line.speed[(q.i + Math.round((5 + v * 0.25) / ds)) % N] * 0.96;
    delay.push({ steer: ang > 0.03 ? 1 : ang < -0.03 ? -1 : 0, throttle: v < vt ? 1 : 0, brake: v > vt * 1.03 ? 1 : 0, handbrake: false, drs: true });
    if (delay.length > lag) raw = delay.shift();
    race.step(T, raw); race.events.length = 0;
    if (Math.abs(q.d) > q.hw) off += T;
    if (car.vf > 8 && Math.abs(Math.atan2(car.vl, car.vf)) > 0.08) slide += T;
    if (Math.abs(car.slipF) > 0.1) push += T;
    if (car.stuckTimer > 2) race.respawn(car);
  }
  return [t, off, slide, push];
}
import { stepCar } from '../src/game/physics.js';
let open;
for (const id of process.argv.length > 2 ? process.argv.slice(2) : ['park', 'coast', 'monte', 'kart']) {
  const track = buildTrack(trackById(id)), out = []; open = { ...track, surface: () => 'asphalt', inPitLane: () => false };
  for (const kmh of id === 'kart' ? [60, 95] : [120, 200, 290]) out.push(`  ${kmh} km/h: ${slalom(track, kmh)}`);
  const L = [12, 18, 24, 30].map((lag) => lap(track, lag)), a = [0, 1, 2, 3].map((k) => (L.reduce((s, l) => s + l[k], 0) / L.length).toFixed(1));
  console.log(`${id} : lap ${a[0]} s, off track ${a[1]} s, rear sliding ${a[2]} s, front sliding ${a[3]} s\n${out.join('\n')}`);
}
