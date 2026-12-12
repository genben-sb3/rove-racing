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

// ---- Car + physics -------------------------------------------------------
export const CAR = {
  length: 5.4,
  width: 2.0,
  wheelbase: 3.4,
  mass: 800,
  inertia: 2100,
  circleR: 1.02,
  circleZ: [-1.85, 0, 1.85],
  steerLock: 0.52,       // rad, low-speed kinematic limit
};

export const PHYS = {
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
};

export const SURFACES = {
  asphalt: { grip: 1.0,  drag: 0.0,  power: 1.0 },
  pit:     { grip: 1.0,  drag: 0.0,  power: 1.0 },
  curb:    { grip: 0.93, drag: 0.02, power: 1.0 },
  grass:   { grip: 0.58, drag: 0.32, power: 0.75 },
  gravel:  { grip: 0.40, drag: 0.85, power: 0.55 },
};

// Gearbox (display + engine sound only): upper speed limit (m/s) of each gear.
export const GEAR_LIMITS = [19, 32, 44, 56, 67, 77, 85, 95];
export const RPM_IDLE = 4200;
export const RPM_MAX = 12800;

// Time-trial medal times (s), simulation physics. Champion AI laps ~66-68 s, theoretical line ~63 s.
export const MEDALS = [
  { id: 'gold', label: 'Gold', time: 69.5 },
  { id: 'silver', label: 'Silver', time: 73.5 },
  { id: 'bronze', label: 'Bronze', time: 79.0 },
];
export const medalFor = (t) => MEDALS.find((m) => t <= m.time) || null;
