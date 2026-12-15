// Team headquarters for the manager career: buildings that the team owns for the whole career (they stay
// when the team moves up a series). Each one costs money and races to build and money every race to run,
// and makes something better: designs, build times, part wear, sponsor money, pit stops.
// Pure data + functions on c.mgr.hq; parts.js / manager.js ask for the effects.

export const BUILDINGS = [
  { id: 'design', name: 'Design centre', max: 4, what: 'Better designs: higher ratings, tighter results',
    effect: (lv) => `design skill +${lv * 15} %` },
  { id: 'tunnel', name: 'Wind tunnel', max: 3, what: 'Aero designs gain extra rating',
    effect: (lv) => `aero designs +${lv * 3} rating` },
  { id: 'factory', name: 'Factory', max: 3, what: 'Builds parts faster, more projects at once',
    effect: (lv) => `${lv >= 2 ? 'build time -1 race, ' : ''}${2 + (lv >= 3 ? 1 : 0)} projects at once` },
  { id: 'workshop', name: 'Workshop', max: 3, what: 'Parts wear slower, rebuilds cost less',
    effect: (lv) => `wear -${lv * 15} %, rebuilds -${lv * 20} %` },
  { id: 'commercial', name: 'Commercial office', max: 3, what: 'Sponsors pay more, room for one more',
    effect: (lv) => `sponsor money +${lv * 10} %${lv >= 2 ? ', +1 sponsor slot' : ''}` },
];
/** Price of the next level (thousands) and the races it takes to build. */
export const buildPrice = (lv) => [35, 110, 320, 850][lv] || 0;
export const buildRaces = (lv) => [1, 2, 2, 3][lv] || 1;
/** Running cost per race (thousands): every level costs a little, more in the big series. */
export const runningCost = (hq, tier) => Math.round(Object.values(hq.levels).reduce((a, l) => a + l, 0) * [0.4, 1.2, 3, 8][tier] * 10) / 10;

const book = (c, text, amount) => { const l = c.mgr.ledger; l.unshift({ year: c.year, round: c.champ ? c.champ.round : 0, text, amount }); if (l.length > 30) l.length = 30; };

export function initHQ() {
  return { levels: Object.fromEntries(BUILDINGS.map((b) => [b.id, 0])), building: null };   // building: { id, racesLeft }
}
export const hqOf = (c) => (c.mgr.hq || (c.mgr.hq = initHQ()));
export const lvl = (c, id) => hqOf(c).levels[id] || 0;

/** Start building the next level of a building (one construction at a time). Returns an error text or ''. */
export function startBuilding(c, id) {
  const hq = hqOf(c), b = BUILDINGS.find((x) => x.id === id);
  if (!b) return 'Unknown building.';
  if (hq.building) return `The builders are busy with the ${BUILDINGS.find((x) => x.id === hq.building.id).name.toLowerCase()}.`;
  const lv = hq.levels[id];
  if (lv >= b.max) return 'Fully built.';
  const price = buildPrice(lv);
  if (c.mgr.money < price) return 'Not enough money.';
  c.mgr.money -= price;
  book(c, `${b.name} level ${lv + 1}`, -price);
  hq.building = { id, racesLeft: buildRaces(lv) };
  return '';
}
/** After a race: construction goes on. Returns the finished building's name or null. */
export function advanceBuilding(c) {
  const hq = hqOf(c);
  if (!hq.building) return null;
  hq.building.racesLeft--;
  if (hq.building.racesLeft > 0) return null;
  const id = hq.building.id;
  hq.levels[id]++;
  hq.building = null;
  return BUILDINGS.find((b) => b.id === id).name;
}

// ---- effects
export const designSkill = (c) => lvl(c, 'design') * 0.15;
export const aeroBonus = (c) => lvl(c, 'tunnel') * 3;
export const buildTimeCut = (c) => (lvl(c, 'factory') >= 2 ? 1 : 0);
export const projectSlots = (c) => 2 + (lvl(c, 'factory') >= 3 ? 1 : 0);
export const wearFactor = (c) => 1 - lvl(c, 'workshop') * 0.15;
export const repairFactor = (c) => 1 - lvl(c, 'workshop') * 0.2;
export const sponsorFactor = (c) => 1 + lvl(c, 'commercial') * 0.1;
export const extraSponsorSlots = (c) => (lvl(c, 'commercial') >= 2 ? 1 : 0);
