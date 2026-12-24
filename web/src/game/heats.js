// The career race weekend: short heats of two laps with a service break in the pits in between. A heat pays
// championship points and its result is the grid of the next one; in the break the crew has time for one job
// and the driver picks the tyres. The state lives in c.wk (saved with the career, so a weekend can be left and
// continued). Only race settings change here, the simulation is untouched.
export const HEAT_LAPS = 2;
export const HEAT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1];
export const FLASHBACKS = 3;   // for the whole weekend

const KART = [
  { id: 'heat1', name: 'Heat 1', short: 'H1', text: 'Points for everyone' },
  { id: 'heat2', name: 'Heat 2', short: 'H2', text: 'Reversed grid', reverse: true },
  { id: 'final', name: 'Final', short: 'FINAL', text: 'Full points and the prize money' },
];
const CAR = [
  { id: 'sprint', name: 'Sprint', short: 'SPRINT', text: 'Points, and the grid for the main race' },
  { id: 'final', name: 'Main race', short: 'MAIN', text: 'Full points and the prize money' },
];
/** The heats of a weekend in a series (tier 0 = karts). */
export const heatsOf = (tier) => (tier === 0 ? KART : CAR);

/** One job for the crew in the break. perf: factors on the car for the next heat. */
export const JOBS = [
  { id: 'repair', name: 'Repair the car', text: 'Damage from the last heat is gone', perf: {} },
  { id: 'engine', name: 'Open up the engine', text: '+1.5 % power, but the engine wears faster', perf: { power: 1.015 }, wear: 0.05 },
  { id: 'setup', name: 'Grip set-up', text: '+1.2 % grip in every corner', perf: { grip: 1.012 } },
];
const CARRY = { power: 0.03, grip: 0.06 };   // what an unrepaired wreck loses in the next heat

/** The running weekend (a fresh one when the round has changed). */
export function weekendOf(c) {
  const id = `${c.year}-${c.tier}-${c.champ.round}`;
  if (!c.wk || c.wk.id !== id) c.wk = { id, heat: 0, pts: {}, order: null, done: [], carry: 0, damage: 0, used: 0, tl: 0, penalty: 0, job: null, tyre: null, wear: 0 };
  return c.wk;
}
export const heatOf = (c) => heatsOf(c.tier)[weekendOf(c).heat];
export const isFinal = (c) => weekendOf(c).heat >= heatsOf(c.tier).length - 1;

/** The tyre for the next heat: the driver's choice, else what suits the weather. */
export const heatTyre = (c, weather) => weekendOf(c).tyre || (weather === 'rain' ? 'wet' : 'medium');

/** Put the weekend on top of the career's race settings. */
export function applyHeat(c, out) {
  const w = weekendOf(c), h = heatOf(c);
  out.laps = HEAT_LAPS;
  out.flashbacks = Math.max(0, FLASHBACKS - w.used);
  out.startTyre = heatTyre(c, out.weather);
  if (w.order) out.gridOrder = h.reverse ? w.order.slice().reverse() : w.order.slice();
  const job = JOBS.find((j) => j.id === w.job), carry = w.job === 'repair' ? 0 : w.carry;
  const p = { power: 1, grip: 1, brake: 1, ...(out.teamPerf[c.teamId] || {}) };
  if (job) for (const k of Object.keys(job.perf)) p[k] *= job.perf[k];
  p.power *= 1 - CARRY.power * carry; p.grip *= 1 - CARRY.grip * carry;
  out.teamPerf = { ...out.teamPerf, [c.teamId]: p };
  return out;
}

/** What every heat adds to the weekend, the final included. */
export function collect(c, extra) {
  const w = weekendOf(c), job = JOBS.find((j) => j.id === w.job);
  w.used += extra.flashbacks || 0; w.tl += extra.tl || 0; w.penalty += extra.penalty || 0;
  w.damage = Math.min(1, w.damage + (extra.damage || 0));
  w.wear += (job && job.wear) || 0;
  return w;
}

/** Book a heat that is not the final: points into the season, grid for the next one. */
export function bookHeat(c, results, addPoints) {
  const w = weekendOf(c), h = heatOf(c), rows = [];
  results.forEach((r, k) => {
    const pts = r.finished ? HEAT_POINTS[k] || 0 : 0;
    w.pts[r.car.id] = (w.pts[r.car.id] || 0) + pts;
    addPoints(r.car, pts);
    rows.push({ pos: k + 1, code: r.car.code, name: r.car.name, color: r.car.team.color, me: !!r.car.isPlayer, pts, out: !r.finished });
  });
  // the next grid: the weekend's points, the last heat decides a tie
  w.order = results.map((r) => r.car.id).sort((a, b) => w.pts[b] - w.pts[a]);
  const me = results.find((r) => r.car.isPlayer);
  w.carry = me ? Math.min(1, me.car.damage || 0) : 0;
  w.done.push({ id: h.id, name: h.name, rows });
  w.heat++; w.job = null;
  return { name: h.name, pos: results.indexOf(me) + 1, finished: !!(me && me.finished), pts: rows.find((r) => r.me).pts, next: heatOf(c).name, carry: w.carry };
}
