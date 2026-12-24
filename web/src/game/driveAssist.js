// Drive assist: makes the player's inputs forgiving and fluid. It only changes the controls before they reach the
// simulation (which stays the same for everybody), so it works in multiplayer and can be switched at any time.
//  - steering: key presses become smooth arcs; the car follows the bend of the road a little by itself and
//    straightens up when the driver lets go
//  - brakes: too fast for the next corner -> it lifts, then brakes softly, before the driver has to
//  - edges: near the grass it leans back towards the road
import { clamp } from './util.js';

const LEVELS = {
  light: { follow: 0.55, held: 0.35, pull: 0.35, ease: 11, brakeFrom: 1.03, brakeMax: 0.8, edge: 0.25 },
  strong: { follow: 0.9, held: 0.65, pull: 0.7, ease: 9, brakeFrom: 0.98, brakeMax: 1, edge: 0.4 },
};
export const ASSIST_LEVELS = ['off', 'light', 'strong'];

export class DriveAssist {
  constructor() { this.level = 'light'; this.out = {}; this.reset(); }
  reset() { this.steer = 0; this.lane = null; this.brake = 0; }

  /** Controls for this frame from the driver's raw ones. */
  apply(raw, car, track, dt) {
    const A = LEVELS[this.level], q = car.q;
    if (!A || !q || q.i === undefined) { this.reset(); return raw; }
    const ctl = Object.assign(this.out, raw), v = Math.max(0, car.vf), N = track.N, ds = track.length / N;
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    // backwards, sliding on the handbrake, in the pit lane or crawling: the driver is on their own
    const alongT = sin * -track.nz[q.i] + cos * track.nx[q.i];   // 1 = along the road (either sign convention)
    const active = v > 8 && !raw.handbrake && Math.abs(alongT) > 0.6 && !car.limiter && !(car.pit && car.pit.state !== 'none') && Math.abs(q.d) < q.hw + 6;

    let want = raw.steer;
    if (active) {
      // follow the road at the distance from the middle the driver has chosen
      const hands = Math.abs(raw.steer);
      if (this.lane === null || hands > 0.15) this.lane = q.d;
      const j = (q.i + Math.max(1, Math.round((6 + v * 0.32) / ds))) % N;
      const lim = Math.max(1, q.hw - 1), lane = clamp(this.lane + (track.line.off[j] - this.lane) * A.pull, -lim, lim);
      const dx = track.cx[j] + track.nx[j] * lane - car.x, dz = track.cz[j] + track.nz[j] * lane - car.z;
      const right = dx * -cos + dz * sin, L2 = Math.max(1, dx * dx + dz * dz);
      const road = clamp(((2 * right) / L2) * v / Math.max(0.05, car.yawCap || 1), -1, 1);
      want = raw.steer + (road - raw.steer) * (hands < 0.05 ? A.follow : A.held);
      // leaving the road: lean back
      const over = Math.abs(q.d) - (q.hw - (q.hw > 5 ? 1.4 : 0.7));   // (kart circuits are narrow)
      if (over > 0) want -= Math.sign(q.d) * Math.min(1, over / 2.5) * A.edge;
      want = clamp(want, -1, 1);
    } else this.lane = null;
    // fluid hands: quick for small corrections, never a jerk
    const near = this.steer * want < 0 ? 1.5 : 1;
    this.steer += (want - this.steer) * (1 - Math.exp(-A.ease * near * dt * (1 + 8 / (4 + v))));
    ctl.steer = active ? this.steer : raw.steer;
    if (!active) this.steer = raw.steer;

    // speed for the corner ahead (the line's profile already contains the braking distance)
    let help = 0;
    if (active && track.line.speed) {
      const i = (q.i + Math.round((5 + v * 0.3) / ds)) % N, grip = Math.sqrt(clamp(car.gripFactor || 1, 0.3, 1.05));
      help = clamp((v - track.line.speed[i] * 0.97 * grip * A.brakeFrom) / 5, 0, 1);
    }
    this.brake += (help - this.brake) * Math.min(1, dt * 9);
    if (this.brake > 0.02) {
      ctl.throttle = raw.throttle * (1 - Math.min(1, this.brake * 2.5));
      ctl.brake = Math.max(raw.brake, this.brake * A.brakeMax);
    }
    return ctl;
  }
}
