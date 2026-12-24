// Dev tool: plays manager careers headless (the player's car driven by its AI at a given skill) and prints
// the money, sponsors, car development and seasons - to balance prices, prize money and progression.
// usage: node tools/career-test.mjs [seasons] [driver skill] [strategy: spend | save]
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { buildTrack } = await import('../src/game/track.js');
const { trackById } = await import('../src/game/tracks.js');
const { Race } = await import('../src/game/race.js');
const { weekendChoice, newCareer, loadCareer, saveCareer, careerRaceSettings, recordCareerRace, nextSeason, SERIES } = await import('../src/game/career.js');
const { signSponsor, fmtMoney, moveUpCheck, LADDER } = await import('../src/game/manager.js');
const { startBuilding, hqOf, buildPrice } = await import('../src/game/facilities.js');
const { PART_TYPES, startDesign, designPreview, fitPart, repairPart, fittedParts, TRACK_CHARACTER } = await import('../src/game/parts.js');

const seasons = +(process.argv[2] || 3), skill = +(process.argv[3] || 0.95), strategy = process.argv[4] || 'spend';
let c = newCareer({ name: 'Tester', num: 21 });
const tracks = new Map();
const trackOf = (id) => { if (!tracks.has(id)) tracks.set(id, buildTrack(trackById(id))); return tracks.get(id); };

function manage() {
  // sign every sponsor offer we can (best first), then develop the cheapest part while money allows
  for (const o of (c.mgr.offers || []).slice()) signSponsor(c, o.id);
  const base = LADDER[c.tier].part, reserve = SERIES[c.tier].raceCost * 3;
  // fit the best part of every type (aero: the spec the next circuit wants), rebuild worn fitted parts
  const e = c.champ.done ? null : c.champ.calendar[c.champ.round];
  for (const t of PART_TYPES) {
    const mine = c.mgr.inv.filter((p) => p.type === t.id);
    const want = e && t.id === 'aero' ? TRACK_CHARACTER[e.track] : null;
    const score = (p) => p.rating * (p.cond >= 0.5 ? 1 : 0.6 + 0.8 * p.cond) + (want && p.spec === want ? 12 : 0);
    fitPart(c, mine.sort((a, b) => score(b) - score(a))[0].id);
  }
  for (const p of fittedParts(c)) if (p.cond < 0.5 && c.mgr.money > reserve) repairPart(c, base, p.id);
  if (strategy === 'spend') {
    // design the weakest part type, standard budget, while the money lasts
    const types = PART_TYPES.map((t) => ({ id: t.id, r: Math.max(...c.mgr.inv.filter((p) => p.type === t.id).map((p) => p.rating)) })).sort((a, b) => a.r - b.r);
    for (const t of types) {
      const pv = designPreview(c, base, t.id, 'balanced', 'standard');
      if (c.mgr.money - pv.price < reserve) break;
      startDesign(c, base, { type: t.id, focus: 'balanced', budget: 'standard', spec: 'downforce' });
    }
    // facilities when there is money to spare: commercial office and design centre first
    const hq = hqOf(c);
    for (const id of ['commercial', 'design', 'workshop', 'factory', 'tunnel']) {
      if (hq.building) break;
      if (c.mgr.money - buildPrice(hq.levels[id]) > reserve * 2) startBuilding(c, id);
    }
  }
  saveCareer(c);
}

for (let s = 0; s < seasons; s++) {
  manage();
  console.log(`== season ${c.year} ${SERIES[c.tier].short}: money ${fmtMoney(c.mgr.money)}, rep ${c.rep}, sponsors ${c.mgr.sponsors.map((x) => x.name).join(', ') || '-'}, HQ ${JSON.stringify(hqOf(c).levels)}`);
  while (!c.champ.done) {
    manage();
    const rs = careerRaceSettings(c);
    const track = trackOf(rs.track);
    const race = new Race(track, { ...rs, seed: 1000 + c.races });
    race.start();
    race.player.ai.skill = skill;
    let t = 0;
    while (!race.cars.every((x) => x.finished || x.retired) && t < 900) {
      race.step(1 / 60, race.player.finished ? { steer: 0, throttle: 0, brake: 0 } : race.player.ai.control(1 / 60, race.cars, 'race'));
      race.drainEvents(); t += 1 / 60;
    }
    const results = race.results();
    const info = recordCareerRace(c, track.id, results, null, { grid: race.player.slot + 1, damage: race.player.damage, trackName: track.name });
    if (info.heat) { c = loadCareer(); weekendChoice(c, "job", c.wk.carry > 0.15 ? "repair" : "setup"); console.log(`    ${info.heat.name} P${info.heat.pos} +${info.heat.pts} (grid ${race.player.slot + 1}, damage ${Math.round(info.heat.carry * 100)} %)`); continue; }
    c = loadCareer();
    const parts = fittedParts(c).map((p) => `${p.rating}@${Math.round(p.cond * 100)}`).join(' ');
    console.log(`  R${c.champ.round} ${track.id.padEnd(5)} P${info.pos}${info.money.issue ? ` (${info.money.issue} issue)` : ''} money ${info.money.total >= 0 ? '+' : ''}${fmtMoney(info.money.total)} -> ${fmtMoney(c.mgr.money)} | parts ${parts} | rep ${c.rep}`);
    if (info.seasonOver) console.log(`  season over: championship P${info.champPos}, licence ${c.license}, prize ${fmtMoney(info.money.season || 0)}, move up: ${JSON.stringify(moveUpCheck(c))}`);
  }
  nextSeason(c, true);
  c = loadCareer();
}
console.log(`== after ${seasons} seasons: ${SERIES[c.tier].name}, money ${fmtMoney(c.mgr.money)}, wins ${c.wins}, titles ${c.titles}`);
