// Tyre compounds, wear and temperature (per axle), plus fuel.
// Grip factor = compound base x wear curve x temperature window.

export const COMPOUNDS = {
  soft:   { id: 'soft',   label: 'Soft',   short: 'S', color: '#ff3b30', grip: 1.045, wear: 1.75, opt: [78, 100],  heat: 1.08 },
  medium: { id: 'medium', label: 'Medium', short: 'M', color: '#ffd21f', grip: 1.0,   wear: 1.0,  opt: [85, 108],  heat: 1.0 },
  hard:   { id: 'hard',   label: 'Hard',   short: 'H', color: '#f2f4f8', grip: 0.962, wear: 0.58, opt: [88, 114],  heat: 0.94 },
};
export const COMPOUND_ORDER = ['soft', 'medium', 'hard'];

const AMBIENT = 32;          // °C track/air
export const BLANKET_TEMP = 78; // fresh tyres from the warmers
// Wear per second at 1x for a typical racing load. Medium lasts ~25 laps (~30 min) at 1x.
const WEAR_BASE = 1.45e-3;

/** Fresh set of tyres. */
export function freshTyres(compound = 'medium', temp = BLANKET_TEMP) {
  return { compound, wearF: 1, wearR: 1, tempF: temp, tempR: temp, laps: 0 };
}

/** Grip multiplier for wear w (1 = new, 0 = destroyed): gentle fade, then a cliff below ~30 %. */
export function wearGrip(w) {
  if (w >= 0.3) return 0.93 + 0.07 * ((w - 0.3) / 0.7);
  return 0.76 + 0.17 * (Math.max(0, w) / 0.3);
}

/** Grip multiplier for tyre temperature T relative to the compound's window. */
export function tempGrip(T, c) {
  const [lo, hi] = c.opt;
  const off = T < lo ? lo - T : T > hi ? (T - hi) * 1.4 : 0;
  return Math.max(0.8, 1 - 0.0042 * off);
}

/** Combined grip factor for one axle. */
export function axleGrip(ty, front) {
  const c = COMPOUNDS[ty.compound] || COMPOUNDS.medium;
  return c.grip * wearGrip(front ? ty.wearF : ty.wearR) * tempGrip(front ? ty.tempF : ty.tempR, c);
}

/**
 * Advance wear + temperature of one axle.
 * usage: fraction of the axle's grip in use (0..1+), slide: sliding / locking / spinning amount (0..1).
 */
export function updateAxle(ty, front, usage, slide, speed, dt, wearMult) {
  const c = COMPOUNDS[ty.compound] || COMPOUNDS.medium;
  const v = speed / 60;
  const u2 = Math.min(1.5, usage) ** 2;
  // temperature: heated by tyre work, cooled by airflow
  const heat = c.heat * (12.5 * u2 * v + 2.3 * v + 32 * slide);
  const tKey = front ? 'tempF' : 'tempR';
  const T = ty[tKey];
  const cool = (T - AMBIENT) * 0.022 * (1 + v * 0.8);
  ty[tKey] = T + (heat - cool) * dt;
  // wear: rolling + load + sliding, faster when overheated
  if (wearMult > 0) {
    const over = ty[tKey] > c.opt[1] ? 1 + (ty[tKey] - c.opt[1]) * 0.03 : 1;
    const dw = WEAR_BASE * wearMult * c.wear * over * (0.35 * v + 2.4 * u2 * v + 5 * slide) * dt;
    const wKey = front ? 'wearF' : 'wearR';
    ty[wKey] = Math.max(0, ty[wKey] - dw);
  }
}

/** Scaled wear so that a medium set lasts roughly 60 % of the race distance. */
export function wearMultiplier(mode, laps) {
  if (mode === 'off') return 0;
  if (mode === 'real') return 1;
  return Math.max(1, 36 / Math.max(1, laps)); // medium reaches the cliff after ~half the race
}

export const FUEL_PER_LAP = 1.7; // kg
