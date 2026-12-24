// Tyre compounds, wear and temperature (per axle), plus fuel.
// Grip factor = compound base x wear curve x temperature window.

// The five dry compounds, C1 (hardest) .. C5 (softest).
export const C_COMPOUNDS = {
  C1: { grip: 0.935, wear: 0.42, opt: [92, 120], heat: 0.9 },
  C2: { grip: 0.962, wear: 0.58, opt: [88, 114], heat: 0.94 },
  C3: { grip: 1.0,   wear: 1.0,  opt: [85, 108], heat: 1.0 },
  C4: { grip: 1.045, wear: 1.75, opt: [78, 100], heat: 1.08 },
  C5: { grip: 1.075, wear: 2.45, opt: [72, 95],  heat: 1.14 },
};

/** Circuit profile in use: nominated compounds, abrasion and ambient / track temperature (deg C). */
export const TRACK_PROFILE = {
  name: 'Rove Park',
  allocation: { soft: 'C4', medium: 'C3', hard: 'C2' },
  abrasion: 1.0,
  ambient: 32,
};

const ROLES = { soft: ['Soft', 'S', '#ff3b30'], medium: ['Medium', 'M', '#ffd21f'], hard: ['Hard', 'H', '#f2f4f8'] };
const nominate = (role) => ({ id: role, label: ROLES[role][0], short: ROLES[role][1], color: ROLES[role][2], cId: TRACK_PROFILE.allocation[role], ...C_COMPOUNDS[TRACK_PROFILE.allocation[role]] });
export const COMPOUNDS = {
  soft: nominate('soft'), medium: nominate('medium'), hard: nominate('hard'),
  // rain tyres: the same on every circuit
  inter: { id: 'inter', label: 'Intermediate', short: 'I', color: '#2bd96a', cId: 'INT', grip: 0.86, wear: 1.4, opt: [55, 82], heat: 0.95 },
  wet: { id: 'wet', label: 'Wet', short: 'W', color: '#3d8bff', cId: 'WET', grip: 0.78, wear: 1.1, opt: [45, 75], heat: 0.9 },
};
export const ALL_COMPOUNDS = ['soft', 'medium', 'hard', 'inter', 'wet'];
export const isRainTyre = (id) => id === 'inter' || id === 'wet';
/** Switch circuit: re-nominates the slicks in place (everyone holds references to COMPOUNDS). */
export function setTrackProfile(p) {
  TRACK_PROFILE.name = p.name; TRACK_PROFILE.allocation = { ...p.allocation }; TRACK_PROFILE.abrasion = p.abrasion;
  TRACK_PROFILE.ambient = p.ambient == null ? 32 : p.ambient;
  for (const role of Object.keys(ROLES)) Object.assign(COMPOUNDS[role], nominate(role));
}

/**
 * Grip of a tyre type on a road with wetness w (0 dry .. 1 standing water), at speed v (m/s):
 * slicks lose most of it, intermediates like a damp track, wets want it soaked; everything aquaplanes
 * a little at speed in deep water.
 */
export function wetGripFactor(id, w, v) {
  if (w <= 0) return 1;
  let f;
  if (id === 'wet') f = 1 + 0.14 * w;
  else if (id === 'inter') f = 1 - 0.1 * w;
  else f = 1 - 0.62 * w;
  const deep = w > 0.5 ? (w - 0.5) * 2 : 0;
  const fast = v > 45 ? Math.min(1, (v - 45) / 35) : 0;
  f *= 1 - (id === 'wet' ? 0.06 : id === 'inter' ? 0.12 : 0.22) * deep * fast;
  return f;
}
export const COMPOUND_ORDER = ['soft', 'medium', 'hard'];

export const BLANKET_TEMP = 78; // fresh tyres from the warmers
const THERMAL_RATE = 2.5;       // how fast the tread temperature follows heating and cooling
// Wear per second at 1x for a typical racing load. Medium lasts ~25 laps (~30 min) at 1x.
const WEAR_BASE = 3.3e-4;

/** Fresh set of tyres. */
export function freshTyres(compound = 'medium', temp = BLANKET_TEMP) {
  return { compound, wearF: 1, wearR: 1, tempF: temp, tempR: temp, laps: 0 };
}

/** Grip multiplier for wear w (1 = new, 0 = destroyed): gentle fade, then a cliff below ~30 %. */
export function wearGrip(w) {
  if (w >= 0.3) return 0.93 + 0.07 * ((w - 0.3) / 0.7);
  // past the cliff the tyre is finished: grip collapses towards 55 %
  const x = Math.max(0, w) / 0.3;
  return 0.55 + 0.38 * x * Math.sqrt(x);  // x^1.5, written so C++ and JS round identically
}

/** 0..1: how badly worn tyres make the car twitch (below 25 % wear left). */
export const wobble = (w) => (w < 0.25 ? (0.25 - Math.max(0, w)) / 0.25 : 0);

/** Triangle wave in -1..1 (bit-identical in JS and C++, unlike sin). */
export const tri = (cycles) => { const t = cycles - Math.floor(cycles); return 4 * Math.abs(t - 0.5) - 1; };

/** Medium-tyre life (laps to the cliff) at 1x wear, measured on this circuit at racing pace. */
export const MEDIUM_LIFE_1X = 27;

/** Grip multiplier for tyre temperature T relative to the compound's window. */
export function tempGrip(T, c) {
  const [lo, hi] = c.opt;
  const off = T < lo ? lo - T : T > hi ? (T - hi) * 1.4 : 0;
  return Math.max(0.8, 1 - 0.0042 * off);
}

/** Combined grip factor for one axle (wet = road wetness under the car, v = speed). */
export function axleGrip(ty, front, wet = 0, v = 0) {
  const c = COMPOUNDS[ty.compound] || COMPOUNDS.medium;
  return c.grip * wearGrip(front ? ty.wearF : ty.wearR) * tempGrip(front ? ty.tempF : ty.tempR, c) * wetGripFactor(ty.compound, wet, v);
}

/**
 * Advance wear + temperature of one axle.
 * usage: fraction of the axle's grip in use (0..1+), slide: sliding / locking / spinning amount (0..1).
 */
export function updateAxle(ty, front, usage, slide, speed, dt, wearMult, wet = 0, rain = 0) {
  const c = COMPOUNDS[ty.compound] || COMPOUNDS.medium;
  const v = speed / 60;
  const um = Math.min(1.5, usage);
  const u2 = um * um;
  // temperature: heated by tyre work (mostly cornering load and sliding, a little just from rolling), cooled
  // by airflow; the tread reacts within seconds (THERMAL_RATE), so a long straight cools the tyres by 10-25
  // deg C and the next corners bring them back. Water on the road and rain cool the tread
  // heat input fades out as the tread gets very hot (real tyres saturate around 140-160 deg C)
  const sat = Math.min(1, Math.max(0, (165 - ty[front ? 'tempF' : 'tempR']) / 45));
  const heat = c.heat * (3.4 * u2 * v + 2.0 * v + 11 * slide) * sat * (1 - 0.35 * wet);
  const tKey = front ? 'tempF' : 'tempR';
  const T = ty[tKey];
  const ambient = TRACK_PROFILE.ambient - 10 * rain - 6 * wet;
  const cool = (T - ambient) * 0.022 * (1 + v * 0.8);
  ty[tKey] = T + (heat - cool) * THERMAL_RATE * dt;
  // wear: rolling + load + sliding, faster when overheated; rain tyres shred on a dry road, slicks last
  // longer on a wet one
  if (wearMult > 0) {
    const over = ty[tKey] > c.opt[1] ? 1 + (ty[tKey] - c.opt[1]) * 0.02 : 1;
    const dryK = ty.compound === 'inter' ? 1 + 2.5 * Math.max(0, 0.3 - wet) / 0.3 : ty.compound === 'wet' ? 1 + 3.5 * Math.max(0, 0.5 - wet) / 0.5 : 1 - 0.5 * wet;
    const dw = WEAR_BASE * wearMult * c.wear * TRACK_PROFILE.abrasion * over * dryK * (0.35 * v + 2.4 * u2 * v + 3.5 * slide) * dt;
    const wKey = front ? 'wearF' : 'wearR';
    ty[wKey] = Math.max(0, ty[wKey] - dw);
  }
}

/**
 * Scaled wear for short races. race: a medium set reaches the cliff at about 1.6 race distances (soft ~90 %,
 * hard ~2.8x), capped at 5x so a slide or a lock-up in a 2-3 lap race does not eat a whole set.
 */
export function wearMultiplier(mode, laps) {
  if (mode === 'off') return 0;
  if (mode === 'real') return 1;
  return Math.min(5, Math.max(1, MEDIUM_LIFE_1X / (1.6 * Math.max(1, laps))));
}


/**
 * Tyre guide for the menu: expected laps per compound in this race, pace difference and the
 * reasons, derived from the circuit (corner speeds, traction zones) and the race settings.
 */
export function tyreGuide(track, laps, wearMult) {
  const N = track.N, v = track.line.speed, k = track.line.curv;
  let fast = 0, slow = 0, straight = 0, zones = 0;
  for (let i = 0; i < N; i++) {
    if (k[i] > 0.004 && v[i] > 52) fast++;
    if (v[i] < 42) slow++;
    if (k[i] < 0.0016) straight++;
    // traction zones: apexes below ~145 km/h
    if (v[i] < 40 && v[i] <= v[(i + N - 1) % N] && v[i] <= v[(i + 1) % N]) zones++;
  }
  const share = (n) => Math.round((n / N) * 100);
  const refLap = 70;
  const rows = ['soft', 'medium', 'hard'].map((id) => {
    const c = COMPOUNDS[id];
    const life = wearMult > 0 ? (0.7 / (c.wear * TRACK_PROFILE.abrasion * wearMult * (0.7 / MEDIUM_LIFE_1X))) : Infinity;
    const delta = refLap * (1 / Math.sqrt(c.grip) - 1 / Math.sqrt(COMPOUNDS.medium.grip));
    return { id, label: c.label, cId: c.cId, color: c.color, laps: life, delta, window: c.opt };
  });
  const reasons = [
    `${zones} slow corners with hard traction (${share(slow)}% of the lap) wear the rear tyres faster than the fronts.`,
    `Fast sweepers (${share(fast)}% of the lap) load and heat the tyres; softer compounds overheat there first.`,
    `Long straights (${share(straight)}%) let the tyres cool, so hard compounds can drop below their window.`,
    TRACK_PROFILE.abrasion > 1.05 ? 'Abrasive asphalt: high wear.' : TRACK_PROFILE.abrasion < 0.95 ? 'Smooth asphalt: low wear.' : 'Medium-abrasive asphalt.',
    TRACK_PROFILE.ambient >= 36 ? `Hot track (${TRACK_PROFILE.ambient} °C): softer compounds overheat, hard ones come in quickly.` : TRACK_PROFILE.ambient <= 24 ? `Cold mountain air (${TRACK_PROFILE.ambient} °C): hard compounds struggle to reach their window; the track dries slowly.` : `Mild conditions (${TRACK_PROFILE.ambient} °C).`,
    'Rain: intermediates for a damp track, full wets for standing water; slicks lose up to 60 % grip.',
  ];
  return { track: TRACK_PROFILE.name, rows, reasons, laps };
}

/** Short tyre notes for a two-lap heat (career service break). */
export const TYRE_INFO = {
  soft: { label: 'Soft', color: '#ff3b30', text: 'Fastest, fades on lap 2' }, medium: { label: 'Medium', color: '#ffd21f', text: 'Fast to the flag' },
  hard: { label: 'Hard', color: '#f2f4f7', text: 'Slower, never fades' }, inter: { label: 'Inter', color: '#2bd96a', text: 'Damp track' }, wet: { label: 'Wet', color: '#3d8bff', text: 'Heavy rain' },
};
