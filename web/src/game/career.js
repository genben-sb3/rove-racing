// Career: your own driver climbs three series. Every season is a championship over the circuits (with
// changing weather); the team sets a target for each race, results move your reputation, and at the end of
// a season the top 3 are promoted and teams make offers depending on your reputation.
// Teams differ in the pace of their (AI) drivers: a top team is a harder rival and a stronger seat
// to judge you by. The player's car is the same in every team (the simulation stays as it is).
import { TRACKS, FORMULA_TRACKS } from './tracks.js';
import { TEAMS } from './config.js';
import { seasonState, bookRound, driverTable, teamTable, roundTrack } from './champ.js';
import { mulberry32 } from './util.js';
import { initStory, weekendPlan, weekendSettings, afterRace, seasonStory, rivalInfo, rivalTeam, goalText, eventInfo, bossOf, ENGINEER, CHAPTERS } from './story.js';

const STORE = 'rove.career.v1';

export const SERIES = [
  { id: 'junior', name: 'Rove Junior Series', short: 'JUNIOR', difficulty: 'easy', laps: 3 },
  { id: 'f2', name: 'Rove Formula 2', short: 'F2', difficulty: 'normal', laps: 4 },
  { id: 'gp', name: 'Rove Grand Prix', short: 'GRAND PRIX', difficulty: 'hard', laps: 5 },
];

/** Team strength, best first: AI pace bonus and what the team expects from you. */
export const TEAM_RANK = ['aurum', 'vortex', 'crimson', 'solaris', 'nova', 'ironclad', 'verdant', 'phantom'];
const rankOf = (id) => Math.max(0, TEAM_RANK.indexOf(id));
/** AI skill bonus per team (top team +0.012 ... last -0.012). */
export const teamPace = () => Object.fromEntries(TEAM_RANK.map((id, k) => [id, +(0.012 - (k * 0.024) / (TEAM_RANK.length - 1)).toFixed(4)]));
/** Reputation a team wants before it makes an offer. */
const repNeeded = (id) => [88, 80, 70, 60, 50, 38, 25, 0][rankOf(id)];
/** Target finishing position for a race, by team strength and series. */
export const raceGoal = (teamId) => Math.min(8, 1 + Math.round(rankOf(teamId) * 0.85));

export const teamById = (id) => TEAMS.find((t) => t.id === id) || TEAMS[0];

export function loadCareer() {
  try {
    const c = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (c && c.v === 1) { if (!c.story) { initStory(c); saveCareer(c); } return c; }   // careers from before the story
  } catch (e) { /* ignore */ }
  return null;
}
export function saveCareer(c) { try { localStorage.setItem(STORE, JSON.stringify(c)); } catch (e) { /* ignore */ } }
export function clearCareer() { try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ } }

/** Calendar for a season: every circuit twice (6 rounds) in two shuffled legs, never the same one twice in a row. */
function calendar(seed) {
  const r = mulberry32(seed);
  const leg = () => { const ids = FORMULA_TRACKS.map((t) => t.id); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; } return ids; };
  const a = leg(), b = leg();
  if (b[0] === a[a.length - 1]) b.push(b.shift());
  return a.concat(b).map((track) => { const x = r(); return { track, weather: x < 0.68 ? 'dry' : x < 0.86 ? 'dynamic' : 'rain' }; });
}

function startSeason(c) {
  const s = SERIES[c.tier];
  c.seed = (c.seed * 1103515245 + 12345) >>> 0;
  c.champ = seasonState({ teamId: c.teamId, difficulty: s.difficulty, laps: s.laps }, calendar(c.seed));
  c.offers = null;
  c.last = null;
}

/** A new career: the driver starts in the junior series with one of the two weakest teams. */
export function newCareer({ name, num }) {
  const clean = String(name || 'Driver').trim().slice(0, 16) || 'Driver';
  const code = (clean.toUpperCase().replace(/[^A-Z]/g, '') + 'XXX').slice(0, 3);
  const c = {
    v: 1, name: clean, code, num: Math.max(2, Math.min(99, Number(num) || 21)),
    tier: 0, year: 1, rep: 30, teamId: TEAM_RANK[TEAM_RANK.length - 1 - (Date.now() % 2)],
    seed: (Date.now() & 0x7fffffff) >>> 0, history: [], titles: 0, wins: 0, podiums: 0, races: 0,
  };
  startSeason(c);
  initStory(c);
  saveCareer(c);
  return c;
}

/** Race settings for the next round (on top of the title-screen settings). */
export function careerRaceSettings(c) {
  const s = SERIES[c.tier], e = c.champ.calendar[c.champ.round];
  const plan = weekendPlan(c);
  const wk = weekendSettings(c, plan, driverTable(c.champ));
  // the rival is a little quicker than their team mates' level: they are the one to beat
  const pace = teamPace();
  const rt = rivalTeam(c);
  pace[rt.id] = (pace[rt.id] || 0) + 0.006;
  const out = {
    mode: 'race', teamId: c.teamId, difficulty: s.difficulty, laps: s.laps, weather: wk.weather || e.weather, track: e.track,
    playerName: c.name, playerCode: c.code, playerNum: c.num, aiPace: pace, flashbacks: 3,
  };
  if (wk.gridOrder) out.gridOrder = wk.gridOrder;
  return out;
}

/**
 * Book a finished race: championship points, team target, reputation. Returns what to tell the player:
 * { pos, goal, delta, seasonOver, champPos }
 */
export function recordCareerRace(c, trackId, results, pole, extra = {}) {
  const me = results.find((r) => r.car.isPlayer);
  const pos = me && me.finished ? me.pos : 9;
  const goal = raceGoal(c.teamId);
  const plan = weekendPlan(c);
  const rv = results.find((r) => r.car.code === c.story.rival);
  const fastest = results.filter((r) => isFinite(r.bestLap)).sort((a, b) => a.bestLap - b.bestLap)[0];
  const d = {
    pos, finished: !!(me && me.finished), goal, grid: extra.grid || 6, penalty: me ? me.penalty : 0, tl: extra.tl || 0,
    flashbacks: extra.flashbacks || 0, tyreLeft: extra.tyreLeft == null ? 1 : extra.tyreLeft, wet: !!extra.wet, trackName: extra.trackName || trackId,
    fastest: !!(fastest && me && fastest.car === me.car), rivalPos: rv && rv.finished ? rv.pos : null,
    beatRival: !!(me && me.finished && (!rv || !rv.finished || me.pos < rv.pos)),
  };
  bookRound(c.champ, trackId, results, pole);
  // reputation: beating the target counts more than missing it costs; a win is always worth something
  let delta = pos <= goal ? 2 + (goal - pos) * 2 : -(pos - goal) * 3;
  if (pos === 1) delta += 3;
  if (!me || !me.finished) delta -= 4;
  // the junior series counts less than the top series; a bad day costs at most 8, bonus goals come on top
  delta = Math.round(Math.max(-8, Math.min(12, delta)) * [0.6, 0.8, 1][c.tier]);
  const story = afterRace(c, d, plan);
  delta += story.repBonus;
  c.rep = Math.max(0, Math.min(100, c.rep + delta));
  c.races++;
  if (pos === 1) c.wins++;
  if (pos <= 3) c.podiums++;
  c.last = { track: trackId, pos, goal, delta, goals: story.goals, fans: story.fans, badges: story.badges, event: plan && plan.event, h2h: story.h2h, rival: story.rival };
  let champPos = null;
  if (c.champ.done) {
    const table = driverTable(c.champ);
    champPos = table.findIndex((d) => d.player) + 1;
    const champion = champPos === 1;
    if (champion) c.titles++;
    c.history.push({ year: c.year, series: SERIES[c.tier].name, team: teamById(c.teamId).name, pos: champPos, pts: (table[champPos - 1] || {}).pts || 0 });
    c.promoted = champPos <= 3 && c.tier < SERIES.length - 1;
    c.rep = Math.max(0, Math.min(100, c.rep + (champion ? 12 : champPos <= 3 ? 6 : champPos >= 6 ? -6 : 0)));
    c.offers = makeOffers(c);
    seasonStory(c, champPos);
  }
  saveCareer(c);
  return { pos, goal, delta, seasonOver: c.champ.done, champPos, goals: story.goals, fans: story.fans, badges: story.badges, h2h: story.h2h, rival: story.rival };
}

/** Teams that want you next season: everyone whose bar your reputation clears (your team always keeps you). */
function makeOffers(c) {
  const out = TEAM_RANK.filter((id) => c.rep >= repNeeded(id) && id !== c.teamId).slice(0, 3);
  return [c.teamId, ...out];
}

/** Sign for a team and start the next season (promoted if earned). */
export function nextSeason(c, teamId) {
  if (c.offers && c.offers.includes(teamId)) c.teamId = teamId;
  if (c.promoted) c.tier = Math.min(SERIES.length - 1, c.tier + 1);
  c.promoted = false;
  c.year++;
  startSeason(c);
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
    offers: c.offers ? c.offers.map((id) => ({ team: teamById(id), rank: rankOf(id) + 1, goal: raceGoal(id), current: id === c.teamId })) : null,
    promoted: !!c.promoted, history: c.history, titles: c.titles, wins: c.wins, podiums: c.podiums, races: c.races,
    nextTrackId: roundTrack(ch),
    ...storyView(c),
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
