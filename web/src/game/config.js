// Shared constants: teams, drivers, physics tuning, difficulty presets.
// All names, colours and emblems are original creations.

export const GAME_TITLE = 'ROVE RACING';

export const TEAMS = [
  { id: 'vortex',  name: 'Vortex Racing',      short: 'VOR', color: '#1f6bff', accent: '#ffffff', emblem: 'vortex' },
  { id: 'solaris', name: 'Solaris GP',         short: 'SOL', color: '#ff7a1a', accent: '#1b1b1f', emblem: 'sun' },
  { id: 'nova',    name: 'Nova Apex',          short: 'NOV', color: '#e6197d', accent: '#ffffff', emblem: 'star' },
  { id: 'ironclad',name: 'Ironclad Motorsport',short: 'IRN', color: '#aab3c0', accent: '#ff3b30', emblem: 'shield' },
  { id: 'verdant', name: 'Verdant Works',      short: 'VER', color: '#12b35a', accent: '#f4f4f4', emblem: 'leaf' },
  { id: 'crimson', name: 'Crimson Arrow',      short: 'CRA', color: '#e11d2e', accent: '#f4f4f4', emblem: 'arrow' },
  { id: 'aurum',   name: 'Aurum Dynamics',     short: 'AUR', color: '#ffc81f', accent: '#1b1b1f', emblem: 'bolt' },
  { id: 'phantom', name: 'Phantom Lux',        short: 'PHX', color: '#7b3dff', accent: '#2ee6d6', emblem: 'ghost' },
];

// Fictional drivers (any resemblance to real people is coincidental).
export const DRIVERS = [
  { name: 'Arlo Voss',      code: 'VOS', num: 11 },
  { name: 'Rene Delacroix', code: 'DEL', num: 23 },
  { name: 'Mika Okafor',    code: 'OKA', num: 5 },
  { name: 'Jonas Lindqvist',code: 'LIN', num: 18 },
  { name: 'Tomas Navarro',  code: 'NAV', num: 44 },
  { name: 'Sasha Kowal',    code: 'KOW', num: 27 },
  { name: 'Elias Brandt',   code: 'BRA', num: 9 },
  { name: 'Hana Castell',   code: 'CAS', num: 31 },
];

export const PLAYER = { name: 'You', code: 'YOU', num: 7 };

export const DIFFICULTY = {
  easy:   { label: 'Rookie',   skill: 0.86, spread: 0.025, aggression: 0.45 },
  normal: { label: 'Pro',      skill: 0.92, spread: 0.015, aggression: 0.65 },
  hard:   { label: 'Champion', skill: 0.955, spread: 0.008, aggression: 0.85 },
  // the fastest the AI drives cleanly: about 0.5-1 s a lap quicker than Champion, the whole grid close together
  world:  { label: 'World Class', skill: 0.975, spread: 0.004, aggression: 0.92 },
};

export const GRID_SIZE = 8;          // player + 7 AI
export const PLAYER_GRID_SLOT = 5;   // zero-based -> starts P6
export const CHECKPOINT_COUNT = 8;

// ---- Vehicle classes -----------------------------------------------------
// A race is run with one class: the circuit decides it (tracks.js `vehicle`, default formula).
// useVehicle() copies a class into the live tables below (CAR, PHYS, SIM, GEAR_LIMITS, PIT, GEO), which
// the car model, the AI and the track builder read. Mirrored in RoveSim (config.h / car.cpp useVehicle).
const G0 = 9.81;
export const VEHICLES = {
  formula: {
    car: {
      length: 5.4, width: 2.0, wheelbase: 3.4, mass: 800, inertia: 2100,
      circleR: 1.02, circleZ: [-1.85, 0, 1.85],
      steerLock: 0.52,       // rad, low-speed kinematic limit
    },
    phys: {
      accelMax: 12.8,        // m/s^2 traction-limited acceleration
      power: 640,            // W/kg style power term (a = power / v)
      drag: 0.00094,         // aero drag coefficient (a = drag * v^2)
      rolling: 0.32,         // m/s^2
      gripBase: 19.5,        // lateral grip at standstill (m/s^2)
      gripAero: 0.0043,      // extra grip from downforce (per v^2)
      brakeBase: 23,         // m/s^2
      brakeAero: 0.0036,
      lateralStiff: 11,      // how quickly sideways slip is corrected
      reverseMax: 15,
      pitLimit: 22.2,        // 80 km/h
      vTop: 94,              // speed profile ceiling (m/s)
      fuelPerLap: 1.7, fuelReserve: 1.5,   // kg
      twoCompounds: true,    // FIA rule: two different dry compounds in a race (karts: no)
    },
    // bicycle model: CG -> front / rear axle, wheelbase, CG height, aero balance, brake bias
    sim: { a: 1.87, b: 1.53, L: 3.4, h: 0.27, aeroF: 0.40, brakeBias: 0.6, gripF: 1, gripR: 1,   // axle grip factors (tyre widths)
      // Simulator mode only: wheel tracks, front share of the lateral load transfer, CG height for it,
      // tyre load sensitivity, solid rear axle (no differential; all modes) and its scrub stiffness,
      // brake bias without a setup
      trackF: 1.6, trackR: 1.55, rollF: 0.52, hLat: 0.27, loadSens: 0.10, solidAxle: 0, axleK: 0, proBias: 0.57 },
    gears: [19, 32, 44, 56, 67, 77, 85, 95],   // upper speed limit (m/s) of each gear
    // pit lane (m along the track from the line / laterally from the asphalt edge); boxU: garages span +-boxU
    pit: { u0: -300, u1: -185, u2: 185, u3: 300, width: 11.5, gap: 2.0, wallA: 0.5, wallB: 1.5, limiterU0: -230, limiterU1: 230, boxU: 144 },
    // circuit dimensions for the track builder and the AI
    geo: {
      hw: 7.4, hwMain: 1.9, mainU: 420, mainBlend: 120,   // half width, extra on the main straight
      curbK: 0.0036, gravelK: 0.0050, gravelKw: 0.0030, gravel: 8.5, runoff: 9.5, runoffExtra: 5,
      lineMargin: 2.6, gridFront: 9, gridRow: 10.5, gridStagger: 5, gridLat: 3.5, passCurv: 0.0065,
      aiSep: 1.15, aheadMin: -1, followBuf: 5,   // AI: lateral room next to a car, who counts as ahead, gap kept
    },
    // presentation only (camera.js): speed for the full speed effect, chase distance scale,
    // hood / driver's-eye camera [height, forward offset, drop of the look point 30 m ahead]
    view: { vRef: 90, chase: 1, hood: [1.12, 0.35, 0.9], eye: [1.05, -0.12, 1.1] },
  },
  // racing kart: ~165 kg with the driver, no downforce, ~110 km/h, very direct steering
  kart: {
    car: {
      length: 1.9, width: 1.4, wheelbase: 1.06, mass: 165, inertia: 80,
      circleR: 0.62, circleZ: [-0.42, 0, 0.42],
      steerLock: 0.42,
    },
    phys: {
      accelMax: 9.0, power: 125, drag: 0.0042, rolling: 0.25,
      gripBase: 17.5, gripAero: 0, brakeBase: 13.5, brakeAero: 0,
      lateralStiff: 11, reverseMax: 4, pitLimit: 13.9,   // 50 km/h
      vTop: 31, fuelPerLap: 0.12, fuelReserve: 0.3, twoCompounds: false,
    },
    // a kart: stiff frame instead of springs, so the inside rear wheel lifts in fast corners and frees the
    // solid axle; weak front brakes
    sim: { a: 0.615, b: 0.445, L: 1.06, h: 0.2, aeroF: 0.40, brakeBias: 0.5, gripF: 0.93, gripR: 1.14,   // narrow fronts, wide rears: stable
      trackF: 1.1, trackR: 1.24, rollF: 0.3, hLat: 0.32, loadSens: 0.12, solidAxle: 1, axleK: 14, proBias: 0.25 },
    gears: [9, 14, 18.5, 22.5, 26.5, 31],
    pit: { u0: -110, u1: -70, u2: 70, u3: 110, width: 8, gap: 1.5, wallA: 0.4, wallB: 1.1, limiterU0: -90, limiterU1: 90, boxU: 62 },
    geo: {
      hw: 4.2, hwMain: 0.8, mainU: 150, mainBlend: 50,
      curbK: 0.012, gravelK: 0.025, gravelKw: 0.02, gravel: 4, runoff: 6, runoffExtra: 3,
      lineMargin: 1.6, gridFront: 5, gridRow: 5.5, gridStagger: 2.6, gridLat: 2.0, passCurv: 0.03,
      aiSep: 0.75, aheadMin: 0.3, followBuf: 1.5,
    },
    view: { vRef: 36, chase: 0.6, hood: [0.42, 0.95, 0.42], eye: [0.76, -0.12, 2.2] },
  },
};

// live tables of the active class (mutated in place by useVehicle)
export const CAR = {};
export const PHYS = {};
export const PIT = {};
export const GEO = {};
export const GEAR_LIMITS = [];
// Simulation constants. mu * (g + down * v^2) reproduces PHYS.gripBase + PHYS.gripAero * v^2,
// so the precomputed racing-line speed profile stays valid.
export const SIM = { B: 23.5, C: 1.3 };  // tyre curve: peak slip ~6.3 deg, ~89 % grip when fully sliding
export let VEHICLE = '';

/** Switch the live tables to a vehicle class ('formula' | 'kart'; unknown -> formula). */
export function useVehicle(id) {
  if (!VEHICLES[id]) id = 'formula';
  if (id === VEHICLE) return;
  const v = VEHICLES[id];
  VEHICLE = id;
  Object.assign(CAR, v.car, { circleZ: v.car.circleZ.slice() });
  Object.assign(PHYS, v.phys);
  Object.assign(PIT, v.pit);
  Object.assign(GEO, v.geo);
  GEAR_LIMITS.length = 0; GEAR_LIMITS.push(...v.gears);
  Object.assign(SIM, v.sim, { mu: PHYS.gripBase / G0, down: PHYS.gripAero / (PHYS.gripBase / G0), baseMass: CAR.mass });
}
useVehicle('formula');

export const SURFACES = {
  asphalt: { grip: 1.0,  drag: 0.0,  power: 1.0 },
  pit:     { grip: 1.0,  drag: 0.0,  power: 1.0 },
  curb:    { grip: 0.93, drag: 0.02, power: 1.0 },
  grass:   { grip: 0.58, drag: 0.32, power: 0.75 },
  gravel:  { grip: 0.40, drag: 0.85, power: 0.55 },
};

export const RPM_IDLE = 4200;
export const RPM_MAX = 12800;

// Time-trial medal times (s), simulation physics. Champion AI laps ~66-68 s, theoretical line ~63 s.
export const MEDALS = [
  { id: 'gold', label: 'Gold', time: 69.5 },
  { id: 'silver', label: 'Silver', time: 73.5 },
  { id: 'bronze', label: 'Bronze', time: 79.0 },
];
export const medalFor = (t) => MEDALS.find((m) => t <= m.time) || null;
