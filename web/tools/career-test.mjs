// Dev tool: plays manager careers headless (the player's car driven by its AI at a given skill) and prints
// the money, sponsors, car development and seasons - to balance prices, prize money and progression.
// usage: node tools/career-test.mjs [seasons] [driver skill] [strategy: spend | save]
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { buildTrack } = await import('../src/game/track.js');
const { trackById } = await import('../src/game/tracks.js');
const { Race } = await import('../src/game/race.js');
const { newCareer, loadCareer, saveCareer, careerRaceSettings, recordCareerRace, nextSeason, SERIES } = await import('../src/game/career.js');
const { signSponsor, upgradePart, partPrice, PARTS, fmtMoney, moveUpCheck } = await import('../src/game/manager.js');

const seasons = +(process.argv[2] || 3), skill = +(process.argv[3] || 0.95), strategy = process.argv[4] || 'spend';
let c = newCareer({ name: 'Tester', num: 21 });
const tracks = new Map();
const trackOf = (id) => { if (!tracks.has(id)) tracks.set(id, buildTrack(trackById(id))); return tracks.get(id); };

function manage() {
  // sign every sponsor offer we can (best first), then develop the cheapest part while money allows
  for (const o of (c.mgr.offers || []).slice()) signSponsor(c, o.id);
  if (strategy === 'spend') {
    for (let g = 0; g < 10; g++) {
      const cheapest = PARTS.map((p) => ({ id: p.id, lv: c.mgr.parts[p.id] })).filter((p) => p.lv < 5).sort((a, b) => a.lv - b.lv)[0];
      if (!cheapest) break;
      const price = partPrice(c.tier, cheapest.lv);
      if (c.mgr.money - price < SERIES[c.tier].raceCost * 3) break;   // keep a reserve for three races
      upgradePart(c, cheapest.id);
    }
  }
  saveCareer(c);
}

for (let s = 0; s < seasons; s++) {
  manage();
  console.log(`== season ${c.year} ${SERIES[c.tier].short}: money ${fmtMoney(c.mgr.money)}, rep ${c.rep}, sponsors ${c.mgr.sponsors.map((x) => x.name).join(', ') || '-'}`);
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
    c = loadCareer();
    const parts = PARTS.map((p) => c.mgr.parts[p.id]).join('/');
    console.log(`  R${c.champ.round} ${track.id.padEnd(5)} P${info.pos} money ${info.money.total >= 0 ? '+' : ''}${fmtMoney(info.money.total)} -> ${fmtMoney(c.mgr.money)} | parts ${parts} | rep ${c.rep}`);
    if (info.seasonOver) console.log(`  season over: championship P${info.champPos}, licence ${c.license}, prize ${fmtMoney(info.money.season || 0)}, move up: ${JSON.stringify(moveUpCheck(c))}`);
  }
  nextSeason(c, true);
  c = loadCareer();
}
console.log(`== after ${seasons} seasons: ${SERIES[c.tier].name}, money ${fmtMoney(c.mgr.money)}, wins ${c.wins}, titles ${c.titles}`);
