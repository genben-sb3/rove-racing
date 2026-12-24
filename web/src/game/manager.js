// Manager career: the player is driver AND team boss. Money comes from prize money and sponsors and goes
// into race costs, repairs and car development (parts.js: designed parts with ratings, reliability and
// wear). The fitted parts turn into settings.teamPerf factors on the simulated car (physics.js), the AI
// teams develop their cars through the season too. Pure data + functions on the career object (career.js).
import { mulberry32 } from './util.js';
import { initParts, advanceProjects, wearParts, perfFromParts } from './parts.js';
import { hqOf, advanceBuilding, runningCost, sponsorFactor, extraSponsorSlots } from './facilities.js';
/** Sponsor slots on the car: the series' plus the commercial office's. */
export const sponsorSlots = (c) => LADDER[c.tier].slots + extraSponsorSlots(c);

/** Money is counted in thousands; fmtMoney(1250) -> "$1.25M". */
export const fmtMoney = (k) => {
  const a = Math.abs(k), s = k < 0 ? '-' : '';
  return a >= 1000 ? `${s}$${(a / 1000).toFixed(a >= 10000 ? 1 : 2)}M` : `${s}$${Math.round(a)}k`;
};

/**
 * The ladder. vehicle: kart circuits or the formula circuits; raceCost: entry, travel, tyres and fuel per
 * race; prize: per finishing position; season: prize for the championship top 3; entry: one-off fee to
 * enter the series; part: base price of one development step; repair: cost of a fully wrecked car.
 */
export const LADDER = [
  { id: 'kart', name: 'Rove Kart Championship', short: 'KART', vehicle: 'kart', difficulty: 'easy', laps: 2, rounds: 4,
    raceCost: 4, prize: [14, 9, 6, 4, 3, 2, 1, 1], season: [60, 35, 20], entry: 0, part: 8, repair: 6, slots: 2 },
  { id: 'junior', name: 'Rove Junior Series', short: 'JUNIOR', vehicle: 'formula', difficulty: 'easy', laps: 2, rounds: 6,
    raceCost: 14, prize: [45, 30, 22, 15, 11, 8, 5, 3], season: [200, 120, 70], entry: 90, part: 28, repair: 25, slots: 2 },
  { id: 'f2', name: 'Rove Formula 2', short: 'F2', vehicle: 'formula', difficulty: 'normal', laps: 2, rounds: 6,
    raceCost: 40, prize: [120, 80, 58, 42, 30, 22, 15, 9], season: [600, 360, 210], entry: 320, part: 85, repair: 70, slots: 3 },
  { id: 'gp', name: 'Rove Grand Prix', short: 'GRAND PRIX', vehicle: 'formula', difficulty: 'hard', laps: 2, rounds: 6,
    raceCost: 120, prize: [380, 250, 180, 125, 90, 62, 42, 26], season: [2000, 1200, 700], entry: 1100, part: 260, repair: 220, slots: 3 },
];

// ------------------------------------------------------------------ AI car development
export const MAX_LEVEL = 5;
/** An AI team's development level -> simulation factors (a level is worth about 20 rating points). */
export const aiPerf = (lv) => perfFromParts({ engine: lv.engine * 20, aero: lv.chassis * 20, suspension: lv.chassis * 20, brakes: lv.brakes * 20 });

/**
 * The AI teams' car levels this round: by team strength (rank 0 = best), growing through the season.
 * Returns { teamId: { engine, chassis, brakes } }.
 */
export function aiLevels(rankIds, round, rounds) {
  const out = {};
  const prog = rounds > 1 ? round / (rounds - 1) : 0;
  rankIds.forEach((id, k) => {
    const base = 2.6 - (k * 2.6) / Math.max(1, rankIds.length - 1);   // best 2.6 .. worst 0
    const lv = Math.min(MAX_LEVEL, base + prog * 1.6);
    out[id] = { engine: +lv.toFixed(2), chassis: +(lv * 0.95).toFixed(2), brakes: +(lv * 0.8).toFixed(2) };
  });
  return out;
}

// ------------------------------------------------------------------ sponsors
const SPONSOR_NAMES = ['Voltara Energy', 'Kinetix Tools', 'Helix Telecom', 'Arclight Lenses', 'Nordmark Bank', 'Parallax Games',
  'Solenne Water', 'Zenith-9 Watches', 'Brightline Rail', 'Copperleaf Coffee', 'Orbis Freight', 'Tidewater Tyres'];
/** Sponsor objectives: check(d) on the race data of career.js recordCareerRace. */
export const OBJECTIVES = {
  finish: { text: () => 'Finish the race', check: (d) => d.finished, value: 0.6 },
  top: { text: (n) => `Finish P${n} or better`, check: (d, n) => d.finished && d.pos <= n, value: 1 },
  podium: { text: () => 'Finish on the podium', check: (d) => d.finished && d.pos <= 3, value: 1.6 },
  rival: { text: () => 'Beat your rival', check: (d) => d.beatRival, value: 1.2 },
  clean: { text: () => 'Clean race (no penalties)', check: (d) => d.finished && d.penalty === 0, value: 0.8 },
  gain: { text: () => 'Gain 2 places in the final (or win it)', check: (d) => d.finished && (d.pos === 1 || d.grid - d.pos >= 2), value: 1.1 },
};

/**
 * Sponsor offers for a season: deterministic per career and season. Each pays `perRace` for every race and
 * `bonus` when the objective is met; better offers need more reputation.
 */
export function sponsorOffers(c) {
  const r = mulberry32(((c.seed ^ 0x2f6b) + c.year * 7907 + c.tier * 131) >>> 0);
  const L = LADDER[c.tier];
  const scale = L.raceCost;
  const taken = new Set((c.mgr.sponsors || []).map((s) => s.name));
  const out = [];
  const keys = Object.keys(OBJECTIVES);
  for (let k = 0; k < 4; k++) {
    let name = SPONSOR_NAMES[Math.floor(r() * SPONSOR_NAMES.length)];
    for (let g = 0; taken.has(name) && g < 20; g++) name = SPONSOR_NAMES[Math.floor(r() * SPONSOR_NAMES.length)];
    taken.add(name);
    const obj = keys[Math.floor(r() * keys.length)];
    const n = obj === 'top' ? 2 + Math.floor(r() * 5) : 0;
    const big = k === 0 ? 1.6 : k === 1 ? 1.15 : 0.8 + r() * 0.3;   // the first offers are the big (and demanding) ones
    const need = Math.round(Math.max(0, Math.min(95, (big - 0.7) * 60 + c.tier * 8 - 6)));
    const hard = obj === 'top' ? (9 - n) / 6 : OBJECTIVES[obj].value;
    out.push({
      id: `${c.year}-${k}`, name, objective: obj, n,
      perRace: Math.max(1, Math.round(scale * 0.35 * big)),
      bonus: Math.max(1, Math.round(scale * 0.6 * big * hard)),
      rep: need,
    });
  }
  return out;
}
export const objectiveText = (s) => OBJECTIVES[s.objective].text(s.n);

// ------------------------------------------------------------------ career state
/** Manager state for a career (new or migrated). */
export function initManager(c, money = 60, levels = null) {
  c.mgr = { money, sponsors: [], offers: null, ledger: [], debtWarned: false, nextId: 1 };
  initParts(c, levels);
  c.mgr.offers = sponsorOffers(c);
  return c.mgr;
}
/** Careers from v0.14 kept upgrade levels: they become designed parts of the same strength. */
export function migrateManager(c) {
  if (c.mgr && c.mgr.parts && !c.mgr.inv) { c.mgr.nextId = 1; initParts(c, c.mgr.parts); }
}
export const ledger = (c, text, amount) => {
  const m = c.mgr;
  m.ledger.unshift({ year: c.year, round: c.champ ? c.champ.round : 0, text, amount });
  if (m.ledger.length > 30) m.ledger.length = 30;
};

/** Sign a sponsor offer (needs a free slot and the reputation). Returns an error text or ''. */
export function signSponsor(c, id) {
  const m = c.mgr, o = (m.offers || []).find((x) => x.id === id);
  if (!o) return 'That offer is gone.';
  if (m.sponsors.length >= sponsorSlots(c)) return 'No free sponsor space on the car.';
  if (c.rep < o.rep) return `${o.name} wants a reputation of ${o.rep}.`;
  m.sponsors.push({ ...o, earned: 0 });
  m.offers = m.offers.filter((x) => x.id !== id);
  return '';
}


/**
 * Money after a race. d: race data (career.js), damage: the player's car damage 0..1.
 * Returns { lines: [{ text, amount }], total }.
 */
export function settleRace(c, d, damage) {
  const m = c.mgr, L = LADDER[c.tier];
  const lines = [];
  const prize = d.finished ? L.prize[Math.min(L.prize.length, d.pos) - 1] || 0 : 0;
  if (prize) lines.push({ text: `Prize money P${d.pos}`, amount: prize });
  for (const s of m.sponsors) {
    let pay = s.perRace;
    const ok = OBJECTIVES[s.objective].check(d, s.n);
    if (ok) pay += s.bonus;
    pay = Math.round(pay * sponsorFactor(c));   // the commercial office negotiates more
    s.earned += pay;
    lines.push({ text: `${s.name}${ok ? ' + bonus' : ''}`, amount: pay });
  }
  lines.push({ text: 'Race costs', amount: -L.raceCost });
  const run = runningCost(hqOf(c), c.tier);
  if (run > 0) lines.push({ text: 'HQ running costs', amount: -run });
  const repair = Math.round(L.repair * Math.min(1, Math.max(0, damage || 0)) + (d.finished ? 0 : L.repair * 0.3));
  if (repair > 0) lines.push({ text: 'Repairs', amount: -repair });
  const total = lines.reduce((a, l) => a + l.amount, 0);
  m.money += total;
  // the parts wear, the design office delivers what is finished
  wearParts(c, damage);
  const delivered = advanceProjects(c);
  const built = advanceBuilding(c);
  m.ledger.unshift({ year: c.year, round: c.champ ? c.champ.round : 0, text: `Race at ${d.trackName}`, amount: total });
  if (m.ledger.length > 30) m.ledger.length = 30;
  return { lines, total, delivered, built };
}

/** End of season: championship prize money, sponsor contracts end. Returns the prize. */
export function settleSeason(c, champPos) {
  const m = c.mgr, L = LADDER[c.tier];
  const prize = champPos >= 1 && champPos <= 3 ? L.season[champPos - 1] : 0;
  if (prize) {
    m.money += prize;
    m.ledger.unshift({ year: c.year, round: 99, text: `Championship P${champPos}`, amount: prize });
  }
  return prize;
}

/** Can the team enter the next series? { ok, why, fee } */
export function moveUpCheck(c) {
  if (c.tier >= LADDER.length - 1) return { ok: false, why: 'You are at the top.', fee: 0 };
  const fee = LADDER[c.tier + 1].entry;
  if (!c.license) return { ok: false, why: 'Finish the championship in the top 3 for a licence.', fee };
  if (c.mgr.money < fee) return { ok: false, why: `The entry fee is ${fmtMoney(fee)}.`, fee };
  return { ok: true, why: '', fee };
}

/** New season: sponsor contracts are renewed as offers, a new series means a new car (parts back to 0). */
export function newSeasonManager(c, movedUp) {
  const m = c.mgr;
  if (movedUp) {
    const fee = LADDER[c.tier].entry;
    m.money -= fee;
    m.ledger.unshift({ year: c.year, round: 0, text: `Entry fee ${LADDER[c.tier].short}`, amount: -fee });
    initParts(c);   // a new car: stock parts, the design office starts over
  }
  m.sponsors = [];
  m.offers = sponsorOffers(c);
}
