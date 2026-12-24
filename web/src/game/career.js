// Career: you are driver and team boss of your own team and climb from karts to the Grand Prix
// (manager.js: money, sponsors, car development). Every season is a championship (with changing weather);
// the team target for each race and the results move your reputation, a top-3 finish earns the licence for
// the next series and the entry fee buys the place. Your car is as good as the parts you develop; the AI
// teams differ in driver pace and develop their cars through the season.
import { TRACKS, FORMULA_TRACKS } from './tracks.js';
import { TEAMS, DRIVERS } from './config.js';
import { seasonState, bookRound, addPoints, driverTable, teamTable, roundTrack } from './champ.js';
import { mulberry32 } from './util.js';
import { BUILDINGS, hqOf, buildPrice, buildRaces, runningCost } from './facilities.js';
import { sponsorSlots } from './manager.js';
import { LADDER, initManager, migrateManager, settleRace, settleSeason, newSeasonManager, aiPerf, aiLevels, moveUpCheck, objectiveText, fmtMoney } from './manager.js';
import { PART_TYPES, FOCUS, BUDGETS, AERO_SPECS, TRACK_CHARACTER, designPreview, fittedMap, perfFromParts, reliabilityCheck, repairPrice } from './parts.js';
import { projectSlots } from './facilities.js';
import { initStory, weekendPlan, weekendSettings, afterRace, seasonStory, rivalInfo, rivalTeam, goalText, eventInfo, bossOf, post, ENGINEER, CHAPTERS } from './story.js';

import { heatsOf, weekendOf, heatOf, isFinal, heatTyre, applyHeat, collect, bookHeat, JOBS, HEAT_LAPS, FLASHBACKS } from './heats.js';
import { POINTS } from './rules.js';
import { TYRE_INFO } from './tyres.js';

const STORE = 'rove.career.v1';

/** The series ladder: Kart -> Junior -> Formula 2 -> Grand Prix (manager.js LADDER). */
export const SERIES = LADDER;
const KART_TRACKS = TRACKS.filter((t) => t.vehicle === 'kart');

/** Team strength, best first: AI pace bonus and what the team expects from you. */
export const TEAM_RANK = ['aurum', 'vortex', 'crimson', 'solaris', 'nova', 'ironclad', 'verdant', 'phantom'];
const rankOf = (id) => Math.max(0, TEAM_RANK.indexOf(id));
/** AI skill bonus per team (top team +0.012 ... last -0.012). */
export const teamPace = () => Object.fromEntries(TEAM_RANK.map((id, k) => [id, +(0.012 - (k * 0.024) / (TEAM_RANK.length - 1)).toFixed(4)]));
/** Target finishing position for a race, by team strength and series. */
export const raceGoal = (teamId) => Math.min(8, 1 + Math.round(rankOf(teamId) * 0.85));

export const teamById = (id) => TEAMS.find((t) => t.id === id) || TEAMS[0];

export function loadCareer() {
  try {
    const c = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (c && c.v === 1) {
      const code = freeCode(c.code);
      if (code !== c.code) {   // careers from before the check: your points were booked together with an AI driver's
        const row = c.champ && c.champ.drivers[c.code];
        if (row) c.champ.drivers[code] = { ...row, name: c.name, player: true, team: teamById(c.teamId).name, color: teamById(c.teamId).color };
        if (row) row.player = false;
        c.code = code; saveCareer(c);
      }
      if (!c.story) { initStory(c); saveCareer(c); }   // careers from before the story
      if (!c.mgr) {
        // careers from before the manager: the karts come first now, the team gets a budget for its series
        c.tier = Math.min(LADDER.length - 1, (c.tier || 0) + 1);
        initManager(c, [60, 150, 500, 1600][c.tier]);
        c.license = false; c.offers = null;
        saveCareer(c);
      }
      if (c.mgr.parts && !c.mgr.inv) { migrateManager(c); saveCareer(c); }   // v0.14 upgrade levels -> designed parts
      return c;
    }
  } catch (e) { /* ignore */ }
  return null;
}
export function saveCareer(c) { try { localStorage.setItem(STORE, JSON.stringify(c)); } catch (e) { /* ignore */ } }
export function clearCareer() { try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ } }

/**
 * Calendar for a season: every circuit of the series' vehicle class in shuffled legs up to the series' number
 * of rounds, never the same one twice in a row (unless there is only one).
 */
function calendar(seed, tier = 1) {
  const r = mulberry32(seed);
  const L = LADDER[tier];
  const pool = L.vehicle === 'kart' ? KART_TRACKS : FORMULA_TRACKS;
  const leg = () => { const ids = pool.map((t) => t.id); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; } return ids; };
  const list = [];
  while (list.length < L.rounds) {
    const l = leg();
    if (list.length && l.length > 1 && l[0] === list[list.length - 1]) l.push(l.shift());
    list.push(...l);
  }
  return list.slice(0, L.rounds).map((track) => { const x = r(); return { track, weather: x < 0.68 ? 'dry' : x < 0.86 ? 'dynamic' : 'rain' }; });
}

function startSeason(c) {
  const s = SERIES[c.tier];
  c.seed = (c.seed * 1103515245 + 12345) >>> 0;
  c.champ = seasonState({ teamId: c.teamId, difficulty: s.difficulty, laps: s.laps }, calendar(c.seed, c.tier));
  c.offers = null;
  c.license = false;
  c.last = null;
}

/** The standings are kept by driver code, so yours must differ from every AI driver's (Brandon -> BRX, not BRA). */
function freeCode(code) {
  const taken = (c) => DRIVERS.some((d) => d.code === c);
  if (!taken(code)) return code;
  return [...'XZQYABCDEFGHIJKLMNOPRSTUVW'].map((l) => code.slice(0, 2) + l).find((c) => !taken(c));
}

/** A new career: your own little kart team (in the colours of one of the two weakest teams), $60k in the bank. */
export function newCareer({ name, num }) {
  const clean = String(name || 'Driver').trim().slice(0, 16) || 'Driver';
  const code = freeCode((clean.toUpperCase().replace(/[^A-Z]/g, '') + 'XXX').slice(0, 3));
  const c = {
    v: 1, name: clean, code, num: Math.max(2, Math.min(99, Number(num) || 21)),
    tier: 0, year: 1, rep: 30, teamId: TEAM_RANK[TEAM_RANK.length - 1 - (Date.now() % 2)],
    seed: (Date.now() & 0x7fffffff) >>> 0, history: [], titles: 0, wins: 0, podiums: 0, races: 0,
  };
  startSeason(c);
  initStory(c);
  initManager(c, 60);
  saveCareer(c);
  return c;
}

/** Race settings for the next round (on top of the title-screen settings). */
export function careerRaceSettings(c) {
  const s = SERIES[c.tier], e = c.champ.calendar[c.champ.round];
  const plan = weekendPlan(c);
  const wk = weekendSettings(c, plan, driverTable(c.champ));
  // the rival is a little quicker than their team mates' level: they are the one to beat
  // (half the old driver-pace spread: the teams now also differ in their cars)
  const pace = Object.fromEntries(Object.entries(teamPace()).map(([id, v]) => [id, +(v / 2).toFixed(4)]));
  const rt = rivalTeam(c);
  pace[rt.id] = (pace[rt.id] || 0) + 0.006;
  // cars: your developed parts, the AI teams' development by strength and progress through the season
  const ranks = TEAM_RANK.filter((id) => id !== c.teamId);
  const lv = aiLevels(ranks, c.champ.round, c.champ.calendar.length);
  const teamPerf = Object.fromEntries(Object.entries(lv).map(([id, l]) => [id, aiPerf(l)]));
  // a worn part may give trouble in this race (deterministic for the round: the results screen tells why)
  teamPerf[c.teamId] = perfFromParts(fittedMap(c), reliabilityCheck(c));
  const out = {
    mode: 'race', teamId: c.teamId, difficulty: s.difficulty, laps: s.laps, weather: wk.weather || e.weather, track: e.track,
    playerName: c.name, playerCode: c.code, playerNum: c.num, aiPace: pace, teamPerf,
    sponsorNames: c.mgr.sponsors.map((s) => s.name),   // livery only
  };
  if (wk.gridOrder) out.gridOrder = wk.gridOrder;   // (a weekend event: the first heat)
  return applyHeat(c, out);
}

/**
 * Book a finished race: championship points, team target, reputation. Returns what to tell the player:
 * { pos, goal, delta, seasonOver, champPos }
 */
export function recordCareerRace(c, trackId, results, pole, extra = {}) {
  const me = results.find((r) => r.car.isPlayer);
  const last = isFinal(c), wk = collect(c, { ...extra, penalty: me ? me.penalty : 0 });
  if (!last) {   // a heat: points and the next grid, the rest is settled after the final
    const heat = bookHeat(c, results, (car, pts) => addPoints(c.champ, car, pts));
    saveCareer(c);
    return { heat, seasonOver: false };
  }
  const pos = me && me.finished ? me.pos : 9;
  const goal = raceGoal(c.teamId);
  const plan = weekendPlan(c);
  const rv = results.find((r) => r.car.code === c.story.rival);
  const fastest = results.filter((r) => isFinite(r.bestLap)).sort((a, b) => a.bestLap - b.bestLap)[0];
  const d = {
    pos, finished: !!(me && me.finished), goal, grid: extra.grid || 6, penalty: wk.penalty, tl: wk.tl,
    flashbacks: wk.used, tyreLeft: extra.tyreLeft == null ? 1 : extra.tyreLeft, wet: !!extra.wet, trackName: extra.trackName || trackId,
    fastest: !!(fastest && me && fastest.car === me.car), rivalPos: rv && rv.finished ? rv.pos : null,
    beatRival: !!(me && me.finished && (!rv || !rv.finished || me.pos < rv.pos)),
  };
  bookRound(c.champ, trackId, results, pole);
  const issue = reliabilityCheck(c);   // (before settleRace counts the race)
  const money = settleRace(c, d, wk.damage);
  const eng = fittedMap(c).engine;
  if (wk.wear && eng) eng.cond = +Math.max(0, eng.cond - wk.wear).toFixed(3);   // the opened-up engine
  money.issue = issue;
  if (money.built) post(c, 'boss', bossOf(c.teamId), `${money.built} finished`, 'The builders are gone, the new facility is working. Have a look in the HQ.');
  for (const p of money.delivered) post(c, 'eng', 'Design office', `${p.name} is ready`, `Rating ${p.rating}, reliability ${p.rel} %. Fit it in the team HQ before the next race.`);
  if (issue) {
    const what = { engine: ['We lost power', 'The engine was down on power all race'], aero: ['Aero trouble', 'A worn wing element cost us grip all race'], suspension: ['Suspension problem', 'A tired damper cost us grip all race'], brakes: ['Brake problem', 'The brakes were fading all race'] }[issue];
    post(c, 'eng', ENGINEER, what[0], `${what[1]}: the part is worn out. Rebuild it or fit a fresh one in the team HQ.`);
  }
  // reputation: beating the target counts more than missing it costs; a win is always worth something
  let delta = pos <= goal ? 2 + (goal - pos) * 2 : -(pos - goal) * 3;
  if (pos === 1) delta += 3;
  if (!me || !me.finished) delta -= 4;
  // the junior series counts less than the top series; a bad day costs at most 8, bonus goals come on top
  delta = Math.round(Math.max(-8, Math.min(7, delta)) * [0.5, 0.6, 0.8, 1][c.tier]);
  const story = afterRace(c, d, plan);
  delta += story.repBonus;
  c.rep = Math.max(0, Math.min(100, c.rep + delta));
  c.races++;
  if (pos === 1) c.wins++;
  if (pos <= 3) c.podiums++;
  c.last = { track: trackId, pos, goal, delta, goals: story.goals, fans: story.fans, badges: story.badges, event: plan && plan.event, h2h: story.h2h, rival: story.rival, money: money.total };
  let champPos = null;
  if (c.champ.done) {
    const table = driverTable(c.champ);
    champPos = table.findIndex((d) => d.player) + 1;
    const champion = champPos === 1;
    if (champion) c.titles++;
    c.history.push({ year: c.year, series: SERIES[c.tier].name, team: teamById(c.teamId).name, pos: champPos, pts: (table[champPos - 1] || {}).pts || 0 });
    c.license = champPos >= 1 && champPos <= 3 && c.tier < SERIES.length - 1;
    c.promoted = c.license;   // (story wording: a licence for the next series)
    c.rep = Math.max(0, Math.min(100, c.rep + (champion ? 8 : champPos <= 3 ? 4 : champPos >= 6 ? -6 : 0)));
    money.season = settleSeason(c, champPos);
    seasonStory(c, champPos);
  }
  saveCareer(c);
  return { pos, goal, delta, seasonOver: c.champ.done, champPos, goals: story.goals, fans: story.fans, badges: story.badges, h2h: story.h2h, rival: story.rival, money };
}

/** Start the next season: in the next series (licence + entry fee) when moveUp is set and allowed. */
export function nextSeason(c, moveUp) {
  const up = !!moveUp && moveUpCheck(c).ok;
  if (up) c.tier = Math.min(SERIES.length - 1, c.tier + 1);
  c.promoted = false;
  c.year++;
  startSeason(c);
  newSeasonManager(c, up);
  saveCareer(c);
  return c;
}

/** The player has read the inbox. */
export function markRead(c) { let n = 0; for (const m of c.story.inbox) if (m.unread) { m.unread = false; n++; } if (n) saveCareer(c); }

const BADGES = { podium: 'First podium', win: 'First win', charge: 'Win from P6 or lower', rainmaster: 'Rain master', perfect: 'Perfect weekend', rival5: 'Rival beaten 5 times', flawless: 'Flawless win', fans50: '50k fans', wins10: '10 wins' };

/** Everything the career screen shows. */
export function careerView(c) {
  const ch = c.champ, s = SERIES[c.tier];
  const e = ch.done ? null : ch.calendar[ch.round];
  const tname = (id) => (TRACKS.find((t) => t.id === id) || {}).name || id;
  return {
    name: c.name, code: c.code, num: c.num, rep: c.rep, year: c.year, series: s.name, seriesShort: s.short, tier: c.tier,
    team: teamById(c.teamId), teamRank: rankOf(c.teamId) + 1, goal: raceGoal(c.teamId),
    round: ch.round, rounds: ch.calendar.length, done: ch.done,
    next: e ? { track: tname(e.track), trackId: e.track, weather: e.weather } : null,
    calendar: ch.calendar.map((x, k) => ({ track: tname(x.track), weather: x.weather, done: k < ch.round, podium: ch.rounds[k] ? ch.rounds[k].podium : null })),
    drivers: driverTable(ch), teams: teamTable(ch), last: c.last,
    hq: hqView(c), vehicle: SERIES[c.tier].vehicle,
    promoted: !!c.promoted, history: c.history, titles: c.titles, wins: c.wins, podiums: c.podiums, races: c.races,
    nextTrackId: roundTrack(ch), weekend: weekendView(c),
    ...storyView(c),
  };
}

/** The driver's choices for the next start: 'job' (one per break) or 'tyre'. */
export function weekendChoice(c, k, v) {
  const w = weekendOf(c);
  if (k === 'job' && w.heat > 0 && JOBS.some((j) => j.id === v)) w.job = v;
  if (k === 'tyre' && TYRE_INFO[v]) w.tyre = v;
  saveCareer(c);
}
/** The race weekend: heats, last result, the crew's job and the tyres. */
function weekendView(c) {
  if (c.champ.done) return null;
  const w = weekendOf(c), rs = careerRaceSettings(c), heats = heatsOf(c.tier), h = heatOf(c);
  const slot = rs.gridOrder ? rs.gridOrder.indexOf('player') + 1 : 6;
  return {
    heats: heats.map((x, k) => { const r = w.done[k] && w.done[k].rows.find((y) => y.me); return { name: x.name, text: x.text, done: k < w.heat, now: k === w.heat, pos: r ? (r.out ? 'OUT' : `P${r.pos}`) : '', pts: r ? r.pts : 0 }; }),
    heat: w.heat, name: h.name, final: isFinal(c), laps: HEAT_LAPS, slot, weather: rs.weather, flashbacks: Math.max(0, FLASHBACKS - w.used), flashMax: FLASHBACKS,
    last: w.done[w.heat - 1] || null, winPts: isFinal(c) ? POINTS[0] : 8,
    carry: Math.round(w.carry * 100), job: w.job, jobs: JOBS.map((j) => ({ ...j, off: j.id === 'repair' && w.carry < 0.03 })),
    tyre: heatTyre(c, rs.weather), tyres: Object.entries(TYRE_INFO).map(([id, t]) => ({ id, ...t })),
  };
}

/** Design office + garage: per part type the fitted part, spares, the project in the works, design previews. */
function partsView(c, sel = {}) {
  const m = c.mgr, base = LADDER[c.tier].part;
  const e = c.champ && !c.champ.done ? c.champ.calendar[c.champ.round] : null;
  const pv = (p) => ({ id: p.id, name: p.name, rating: p.rating, rel: p.rel, cond: Math.round(p.cond * 100), spec: p.spec ? AERO_SPECS.find((s) => s.id === p.spec).name : '',
    fitted: m.fitted[p.type] === p.id, repair: p.cond < 0.99 ? fmtMoney(repairPrice(c, base, p)) : '' });
  return {
    advice: e ? { track: (TRACKS.find((t) => t.id === e.track) || {}).name, aero: (AERO_SPECS.find((s) => s.id === TRACK_CHARACTER[e.track]) || { name: 'either aero' }).name } : null,
    types: PART_TYPES.map((t) => {
      const proj = m.projects.find((p) => p.type === t.id);
      return {
        id: t.id, name: t.name, what: t.what,
        parts: m.inv.filter((p) => p.type === t.id).sort((a, b) => b.rating - a.rating).map(pv),
        project: proj ? { racesLeft: proj.racesLeft, lo: proj.lo, hi: proj.hi, focus: FOCUS.find((f) => f.id === proj.focus).name, budget: BUDGETS.find((b) => b.id === proj.budget).name } : null,
        designs: FOCUS.map((f) => ({ focus: f.id, focusName: f.name, budgets: BUDGETS.map((b) => ({ budget: b.id, name: b.name, ...designPreview(c, base, t.id, f.id, b.id), priceText: fmtMoney(designPreview(c, base, t.id, f.id, b.id).price) })) })),
      };
    }),
    busy: m.projects.length >= projectSlots(c), specs: AERO_SPECS.map((s) => ({ id: s.id, name: s.name })),
  };
}

/** Team HQ: budget, car parts, sponsors, the next series. */
function hqView(c) {
  const m = c.mgr;
  const L = SERIES[c.tier];
  return {
    money: m.money, moneyText: fmtMoney(m.money),
    parts: partsView(c),
    sponsors: m.sponsors.map((s) => ({ ...s, goal: objectiveText(s), perRaceText: fmtMoney(s.perRace), bonusText: fmtMoney(s.bonus) })),
    offers: (m.offers || []).map((s) => ({ ...s, goal: objectiveText(s), perRaceText: fmtMoney(s.perRace), bonusText: fmtMoney(s.bonus), locked: c.rep < s.rep })),
    slots: sponsorSlots(c), raceCost: fmtMoney(L.raceCost), prizeWin: fmtMoney(L.prize[0]),
    buildings: BUILDINGS.map((b) => { const hq = hqOf(c), lv = hq.levels[b.id]; return { id: b.id, name: b.name, what: b.what, level: lv, max: b.max, effect: lv ? b.effect(lv) : 'not built yet',
      next: lv < b.max ? { price: buildPrice(lv), priceText: fmtMoney(buildPrice(lv)), races: buildRaces(lv), effect: b.effect(lv + 1) } : null,
      building: hq.building && hq.building.id === b.id ? hq.building.racesLeft : 0 }; }),
    builders: !!hqOf(c).building, running: fmtMoney(runningCost(hqOf(c), c.tier)),
    ledger: m.ledger.slice(0, 6).map((l) => ({ ...l, amountText: `${l.amount >= 0 ? '+' : ''}${fmtMoney(l.amount)}` })),
    license: !!c.license, moveUp: moveUpCheck(c), nextSeries: SERIES[c.tier + 1] ? SERIES[c.tier + 1].name : null,
  };
}

function storyView(c) {
  const st = c.story, ch = c.champ;
  const plan = weekendPlan(c);
  const rv = rivalInfo(st.rival), rt = rivalTeam(c);
  const table = driverTable(ch);
  const rIdx = table.findIndex((d) => d.code === st.rival);
  const e = ch.done ? null : ch.calendar[ch.round];
  const tname = (id) => (TRACKS.find((t) => t.id === id) || {}).name || id;
  // the engineer's briefing for the next race
  let brief = '';
  if (plan && e) {
    const ev = eventInfo(plan.event);
    const wx = (ev && ev.weather) || e.weather;
    brief = `${tname(e.track)}${wx === 'rain' ? ', and it will be wet: intermediates or wets at the start' : wx === 'dynamic' ? ', with rain around: watch the radio for the call' : ', dry all race'}. ${ev && ev.grid === 'back' ? 'We start at the back, so pick them off one by one, no heroics in turn one.' : ev && ev.grid === 'rival' ? `${rv.name} is right beside you on the grid. Do not get dragged into a fight that costs us the result.` : 'Bring it home in the target and the rest will come.'}`;
  }
  return {
    fans: st.fans, chapter: CHAPTERS[c.tier], boss: bossOf(c.teamId), engineer: ENGINEER,
    plan: plan ? { event: eventInfo(plan.event), goals: [`Team target: P${raceGoal(c.teamId)} or better`].concat(plan.goals.map((k) => goalText(c, k))), brief } : null,
    rival: { name: rv.name, code: rv.code, num: rv.num, team: rt, h2h: st.h2h, pos: rIdx >= 0 ? rIdx + 1 : null, pts: rIdx >= 0 ? table[rIdx].pts : 0 },
    inbox: st.inbox.slice(0, 8), unread: st.inbox.filter((m) => m.unread).length,
    badges: st.badges.map((id) => BADGES[id] || id),
  };
}
