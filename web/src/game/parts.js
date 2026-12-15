// Car parts for the manager career: the team designs parts instead of buying upgrade levels. Every part has
// a performance rating (0-100 within its series), a reliability and a condition that wears down race by
// race; the fitted parts become the simulation's teamPerf factors (power, grip, brake). Design projects
// take money and races to build; the result varies around what the budget and focus promise.
// Pure data + functions on the career's manager state (c.mgr); manager.js and career.js call them.
import { mulberry32 } from './util.js';
import { designSkill, aeroBonus, buildTimeCut, projectSlots, wearFactor, repairFactor } from './facilities.js';

const book = (c, text, amount) => { const l = c.mgr.ledger; l.unshift({ year: c.year, round: c.champ ? c.champ.round : 0, text, amount }); if (l.length > 30) l.length = 30; };

export const PART_TYPES = [
  { id: 'engine', name: 'Engine', what: 'power: straights and exits' },
  { id: 'aero', name: 'Aero', what: 'grip in fast corners' },
  { id: 'suspension', name: 'Suspension', what: 'grip in slow corners and over curbs' },
  { id: 'brakes', name: 'Brakes', what: 'shorter braking zones' },
];
export const FOCUS = [
  { id: 'performance', name: 'Performance', gain: 1.3, rel: -12 },
  { id: 'balanced', name: 'Balanced', gain: 1, rel: 0 },
  { id: 'reliability', name: 'Reliability', gain: 0.7, rel: 14 },
];
/** Design budgets: price factor (x series part price), races to build, rating gain over the team's best part. */
export const BUDGETS = [
  { id: 'basic', name: 'Basic', price: 0.6, races: 1, gain: 7 },
  { id: 'standard', name: 'Standard', price: 1.0, races: 2, gain: 13 },
  { id: 'premium', name: 'Premium', price: 1.7, races: 2, gain: 21 },
];
/** Aero specs: downforce for twisty circuits, low drag for fast ones. */
export const AERO_SPECS = [
  { id: 'downforce', name: 'High downforce', grip: 0.012, power: -0.008 },
  { id: 'lowdrag', name: 'Low drag', grip: -0.008, power: 0.01 },
];
/** What a circuit rewards (shown as advice; it is the aero spec that makes the difference). */
export const TRACK_CHARACTER = { park: 'balanced', coast: 'lowdrag', monte: 'downforce', kart: 'downforce' };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const typeName = (t) => (PART_TYPES.find((p) => p.id === t) || {}).name || t;

/** The four stock parts a team gets with a new car (rating 0, solid reliability). */
export function stockParts(c, rating = 0) {
  const out = {};
  for (const t of PART_TYPES) {
    const r = typeof rating === 'object' ? rating[t.id] || 0 : rating;
    out[t.id] = { id: `p${c.mgr.nextId++}`, type: t.id, name: `${typeName(t.id)} ${r ? `Mk${Math.round(r / 20)}` : 'stock'}`, rating: r, rel: 86, cond: 1, spec: t.id === 'aero' ? 'downforce' : null, tier: c.tier };
  }
  return out;
}

/** Parts state for a career (new, or converted from the old upgrade levels). */
export function initParts(c, levels = null) {
  const m = c.mgr;
  m.nextId = m.nextId || 1;
  m.inv = [];
  m.fitted = {};
  m.projects = [];
  const r = levels ? { engine: (levels.engine || 0) * 20, aero: (levels.chassis || 0) * 20, suspension: (levels.chassis || 0) * 20, brakes: (levels.brakes || 0) * 20 } : 0;
  const st = stockParts(c, r);
  for (const t of PART_TYPES) { m.inv.push(st[t.id]); m.fitted[t.id] = st[t.id].id; }
  delete m.parts;
}

export const designPrice = (partBase, budget) => Math.round(partBase * BUDGETS.find((b) => b.id === budget).price);
const best = (m, type) => Math.max(0, ...m.inv.filter((p) => p.type === type).map((p) => p.rating));
/** What a design would bring: { price, races, lo, hi, rel } (rating range over the best part of that type). */
export function designPreview(c, partBase, type, focus, budget) {
  const m = c.mgr, b = BUDGETS.find((x) => x.id === budget), f = FOCUS.find((x) => x.id === focus);
  const skill = designSkill(c);   // design centre (facilities.js); the wind tunnel adds to aero designs
  const centre = best(m, type) + b.gain * f.gain * (1 + skill * 0.3) + (type === 'aero' ? aeroBonus(c) : 0);
  const spread = 5 * (1 - skill * 0.5);
  return {
    price: designPrice(partBase, budget), races: Math.max(1, b.races - buildTimeCut(c)),
    lo: Math.round(clamp(centre - spread, 0, 100)), hi: Math.round(clamp(centre + spread, 0, 100)),
    rel: Math.round(clamp(72 + f.rel + BUDGETS.indexOf(b) * 4 + skill * 8, 40, 99)),
  };
}

/** Start a design project. opts: { type, focus, budget, spec }. Returns an error text or ''. */
export function startDesign(c, partBase, opts) {
  const m = c.mgr;
  if (!PART_TYPES.some((t) => t.id === opts.type)) return 'Unknown part.';
  if (m.projects.length >= projectSlots(c)) return `The design office is busy (${projectSlots(c)} projects at a time).`;
  if (m.projects.some((p) => p.type === opts.type)) return `A new ${typeName(opts.type).toLowerCase()} is already in the works.`;
  const pv = designPreview(c, partBase, opts.type, opts.focus, opts.budget);
  if (m.money < pv.price) return 'Not enough money.';
  m.money -= pv.price;
  book(c, `Design: ${typeName(opts.type).toLowerCase()}`, -pv.price);
  m.projects.push({ type: opts.type, focus: opts.focus, budget: opts.budget, spec: opts.type === 'aero' ? opts.spec || 'downforce' : null, racesLeft: pv.races, lo: pv.lo, hi: pv.hi, rel: pv.rel, seed: (c.seed + m.nextId * 7717) >>> 0 });
  return '';
}

/** Projects advance one race; finished ones arrive in the inventory. Returns the new parts. */
export function advanceProjects(c) {
  const m = c.mgr, out = [];
  for (const p of m.projects) p.racesLeft--;
  for (const p of m.projects.filter((x) => x.racesLeft <= 0)) {
    const r = mulberry32(p.seed);
    const rating = Math.round(p.lo + (p.hi - p.lo) * r());
    const part = { id: `p${m.nextId++}`, type: p.type, name: `${typeName(p.type)} Mk${Math.max(1, Math.round(rating / 20))}${p.spec === 'lowdrag' ? ' LD' : p.spec === 'downforce' ? ' HD' : ''}`, rating, rel: p.rel, cond: 1, spec: p.spec, tier: c.tier };
    m.inv.push(part);
    out.push(part);
  }
  m.projects = m.projects.filter((x) => x.racesLeft > 0);
  return out;
}

export function fitPart(c, id) {
  const m = c.mgr, p = m.inv.find((x) => x.id === id);
  if (!p) return 'Unknown part.';
  m.fitted[p.type] = p.id;
  return '';
}
export const repairPrice = (c, partBase, p) => Math.max(1, Math.round(partBase * 0.35 * (1 - p.cond) * repairFactor(c)));
export function repairPart(c, partBase, id) {
  const m = c.mgr, p = m.inv.find((x) => x.id === id);
  if (!p) return 'Unknown part.';
  if (p.cond >= 0.99) return 'The part is as good as new.';
  const price = repairPrice(c, partBase, p);
  if (m.money < price) return 'Not enough money.';
  m.money -= price;
  book(c, `Rebuild: ${p.name}`, -price);
  p.cond = 1;
  return '';
}
/** Sell / scrap a spare part (not a fitted one) for a little money. */
export function scrapPart(c, partBase, id) {
  const m = c.mgr, p = m.inv.find((x) => x.id === id);
  if (!p) return { err: 'Unknown part.' };
  if (m.fitted[p.type] === p.id) return { err: 'Fit another part first.' };
  m.inv = m.inv.filter((x) => x !== p);
  const value = Math.round(partBase * 0.15 * (p.rating / 50) * p.cond);
  m.money += value;
  book(c, `Sold: ${p.name}`, value);
  return { err: '', value };
}

export const fittedParts = (c) => PART_TYPES.map((t) => c.mgr.inv.find((p) => p.id === c.mgr.fitted[t.id])).filter(Boolean);

/** A part's rating as it performs now: a worn-out part loses up to 40 %. */
const effective = (p) => p.rating * (p.cond >= 0.5 ? 1 : 0.6 + 0.8 * p.cond);
/** Parts -> simulation factors (settings.teamPerf). parts: { engine, aero, suspension, brakes } part objects or ratings. */
export function perfFromParts(parts, issue = null) {
  const r = (t) => { const p = parts[t]; return p == null ? 0 : typeof p === 'number' ? p : effective(p); };
  let power = 1 + 0.0008 * r('engine'), grip = 1 + 0.0006 * r('aero') + 0.0004 * r('suspension');
  const brake = 1 + 0.0015 * r('brakes');
  const spec = parts.aero && parts.aero.spec ? AERO_SPECS.find((s) => s.id === parts.aero.spec) : null;
  if (spec) { power += spec.power; grip += spec.grip; }
  let b = brake;
  // a reliability problem in the race: the worn part loses part of its function
  if (issue === 'engine') power -= 0.05;
  if (issue === 'aero' || issue === 'suspension') grip -= 0.015;
  if (issue === 'brakes') b -= 0.1;
  return { power: +power.toFixed(4), grip: +grip.toFixed(4), brake: +b.toFixed(4) };
}
export const fittedMap = (c) => Object.fromEntries(fittedParts(c).map((p) => [p.type, p]));

/**
 * Before a race: does a worn part give trouble? Deterministic per career and race. Returns the part type
 * with the problem (only the engine is modelled as a power loss) or null.
 */
export function reliabilityCheck(c) {
  const r = mulberry32((c.seed + c.races * 4099 + 91) >>> 0);
  for (const p of fittedParts(c)) {
    const risk = Math.max(0, (0.45 - p.cond) * 1.2) * (1.4 - p.rel / 100);
    if (r() < risk) return p.type;
  }
  return null;
}

/** After a race: the fitted parts wear (less with high reliability, more after a crash). */
export function wearParts(c, damage) {
  const r = mulberry32((c.seed + c.races * 2333 + 7) >>> 0);
  for (const p of fittedParts(c)) {
    p.cond = +clamp(p.cond - (0.07 + 0.05 * r()) * (1.35 - p.rel / 100) * wearFactor(c) - (p.type !== 'engine' ? (damage || 0) * 0.25 : 0), 0, 1).toFixed(3);
  }
}
