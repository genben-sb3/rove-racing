// Car setup: four integer settings the player can change (and the auto-setup optimises). A car without a
// setup (all AI cars, and every car by default) keeps the exact baseline physics; the factors below are
// built so that the default values give exactly 1 (bit-identical to "no setup").
// Mirrored in RoveSim (car.h: CarSetup / SetupFactors).

export const SETUP_FIELDS = {
  wing: { min: 0, max: 10, def: 5, label: 'Wing level', lo: 'less drag, higher top speed', hi: 'more downforce, faster corners' },
  brakeBias: { min: 52, max: 66, def: 60, label: 'Brake bias (front %)', lo: 'rear brakes more: rotates, can spin', hi: 'front brakes more: stable, can lock the fronts' },
  gearing: { min: -3, max: 3, def: 0, label: 'Gearing', lo: 'long: higher top speed', hi: 'short: stronger out of corners' },
  ride: { min: 1, max: 10, def: 5, label: 'Suspension', lo: 'soft: copes with bumps, curbs and crests', hi: 'stiff: better aero platform on smooth asphalt' },
};
export const DEFAULT_SETUP = Object.freeze({ wing: 5, brakeBias: 60, gearing: 0, ride: 5 });

export const clampSetup = (s) => {
  const out = {};
  for (const [k, f] of Object.entries(SETUP_FIELDS)) {
    const v = Math.round(Number(s && s[k]));
    out[k] = Number.isFinite(v) ? Math.min(f.max, Math.max(f.min, v)) : f.def;
  }
  return out;
};
export const isDefaultSetup = (s) => !s || Object.keys(DEFAULT_SETUP).every((k) => s[k] === DEFAULT_SETUP[k]);

/** Physics factors of a setup (null for the default: the simulation then runs its baseline code path). */
export function setupFactors(s) {
  if (!s || isDefaultSetup(s)) return null;
  const w = s.wing - 5, g = s.gearing, r = s.ride - 5;
  return {
    down: (1 + 0.03 * w) * (1 + 0.008 * r),   // downforce: +-15 % over the wing range (stiff suspension keeps the floor working)
    drag: 1 + 0.05 * w,                       // aero drag: +-25 %
    bias: s.brakeBias / 100,                  // front share of the brake force
    gearLo: 1 + 0.035 * g,                    // pull at low speed (short gears)
    gearHi: 1 - 0.03 * g,                     // pull at high speed (long gears)
    rough: 1 + 0.25 * r,                      // grip lost on bumps / curbs scales with stiffness
    crest: 1 + 0.05 * r,                      // stiffer cars unload more over crests
  };
}

/** Engine pull multiplier of a setup at forward speed u (m/s): short gears help low, cost high. */
export function setupPull(su, u) {
  const t = u <= 40 ? 0 : u >= 70 ? 1 : (u - 40) / 30;
  return su.gearLo + (su.gearHi - su.gearLo) * t;
}
