// Dev tool: prints the full state of every car each step (compare with sim/build/trace for C++/JS parity).
const { buildTrack } = await import('../src/game/track.js');
const { Race } = await import('../src/game/race.js');
const race = new Race(buildTrack(), { laps: 5, difficulty: 'normal', teamId: 'vortex', seed: 11, wear: 'race' });
race.start(); const dt = 1 / 120; let t = 0, n = 0;
const P = race.player;
while (t < 600) {
  race.step(dt, P.finished ? { steer: 0, throttle: 0, brake: 0, handbrake: false } : P.ai.control(dt, race.cars, 'race')); t += dt; n++;
  race.drainEvents(); race.rc.messages.length = 0;
  console.log(n, race.cars.map((c) => `${c.code} ${c.x.toPrecision(17)} ${c.vx.toPrecision(17)} ${c.yawRate.toPrecision(17)} ${c.tyres.wearR.toPrecision(17)} ${c.tyres.tempR.toPrecision(17)} ${c.throttle.toPrecision(17)} ${c.brake.toPrecision(17)} ${c.steer.toPrecision(17)}`).join(" | "));
}
