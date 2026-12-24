// Career story: the people around the player (team boss, race engineer, a rival who climbs the series with
// them, the press), three goals per race weekend, special weekend events and milestones. Everything here only
// shapes race *settings* (grid order, weather, team pace) and the career screens; the simulation is untouched.
import { DRIVERS, TEAMS } from './config.js';
import { mulberry32 } from './util.js';

/** Team principals (fictional). */
const BOSSES = {
  aurum: 'Livia Strand', vortex: 'Henrik Maas', crimson: 'Dario Benedetti', solaris: 'Yusuf Arslan',
  nova: 'Claire Dumont', ironclad: 'Bruno Kessler', verdant: 'Aiko Mori', phantom: 'Felix Ortmann',
};
export const ENGINEER = 'Ines Varga';
export const bossOf = (teamId) => BOSSES[teamId] || 'The team boss';

/** The chapters: one per series. */
export const CHAPTERS = [
  { title: 'Chapter 1 · The Kart Kid', text: 'A borrowed trailer, one kart, sixty thousand in the bank and your name on the side. Win, find sponsors, build the team.' },
  { title: 'Chapter 2 · The Outsider', text: 'Nobody in the Junior paddock knows your name. Your own team, a real racing car, and one season to change that.' },
  { title: 'Chapter 3 · The Rivalry', text: 'Formula 2. Faster cars, bigger budgets, sharper elbows, and a familiar face who has not forgotten you.' },
  { title: 'Chapter 4 · The Crown', text: 'The Grand Prix grid. Everything you built was for this. Now it counts.' },
];

/** AI driver codes that actually race (the grid has 7 AI cars). */
const RACING = DRIVERS.slice(0, 7);
export const rivalInfo = (code) => RACING.find((d) => d.code === code) || RACING[0];
/** The team the rival drives for this season (the AI line-up depends on the player's team, see race.js). */
export function rivalTeam(c) {
  const free = TEAMS.filter((t) => t.id !== c.teamId);
  const i = Math.max(0, RACING.findIndex((d) => d.code === c.story.rival));
  return free[i % free.length];
}

/** Story state for a new (or an old, pre-story) career. */
export function initStory(c) {
  const r = mulberry32((c.seed ^ 0x5bd1e995) >>> 0);
  const rival = RACING[Math.floor(r() * RACING.length)];
  c.story = { rival: rival.code, h2h: { me: 0, them: 0 }, inbox: [], badges: [], fans: 1200, chapterSeen: -1, streak: 0 };
  const boss = bossOf(c.teamId);
  post(c, 'boss', boss, `It is your team now, ${c.name}.`, `One kart, a trailer and sixty thousand in the bank. I run the workshop, you drive and you sign the cheques. Prize money and sponsors pay the bills; every crash comes out of the budget. Spend it on the engine, the chassis and the brakes, and win us a licence for the Junior Series.`);
  post(c, 'eng', ENGINEER, 'Your race engineer', `I will be in your ear every lap. Three things per weekend: the target, and two bonus goals I pick for you. Hit them and the reputation follows, and the big sponsors only talk to drivers with a name. If you bin it, you have three flashbacks per weekend. Use them wisely.`);
  post(c, 'rival', rival.name, `${rival.name} has a word for you`, `They gave the seat to a nobody? Enjoy the view of my rear wing, ${c.name}.`);
  return c.story;
}

/** A message into the inbox (newest first, the last 40 kept). kind: boss | eng | rival | press | fans | sponsor */
export function post(c, kind, from, title, text) {
  const s = c.story;
  s.inbox.unshift({ kind, from, title, text, year: c.year, round: c.champ ? c.champ.round : 0, unread: true });
  if (s.inbox.length > 40) s.inbox.length = 40;
}

// ------------------------------------------------------------------ weekend: event + goals
/**
 * Special events, drawn for some rounds. Each may change the race settings (grid order, weather, rewards).
 *  grid: 'back' | 'front' | 'rival' | 'reverse'
 */
export const EVENTS = {
  gearbox: { title: 'Gearbox change', text: 'A new gearbox overnight: you start the first heat from the back of the grid.', grid: 'back' },
  frontrow: { title: 'Sponsor showcase', text: 'The title sponsor wants you on camera: you start the first heat from the front row.', grid: 'front' },
  duel: { title: 'Grudge match', text: 'The rival lines up right next to you. The press smells blood.', grid: 'rival' },
  reverse: { title: 'Reverse grid', text: 'Championship order reversed: the leaders start at the back.', grid: 'reverse' },
  storm: { title: 'Storm warning', text: 'Heavy rain is on the radar for the whole weekend.', weather: 'rain' },
  bonus: { title: 'Big crowd', text: 'A sell-out crowd: every goal you hit counts double today.', double: true },
};

/** Goals besides the team target. check(d) gets the race data (see recordCareerRace). */
const GOALS = {
  rival: { text: (c) => `Finish ahead of ${rivalInfo(c.story.rival).name}`, check: (d) => d.beatRival },
  gain: { text: () => 'Gain 3 places in the final (or win it)', check: (d) => d.finished && (d.pos === 1 || d.grid - d.pos >= 3) },
  fastest: { text: () => 'Set the fastest lap of the final', check: (d) => d.fastest },
  clean: { text: () => 'Clean race: no penalties, at most 2 track-limit warnings', check: (d) => d.finished && d.penalty === 0 && d.tl <= 2 },
  noflash: { text: () => 'No flashbacks', check: (d) => d.finished && d.flashbacks === 0 },
  podium: { text: () => 'Finish the final on the podium', check: (d) => d.finished && d.pos <= 3 },
  tyres: { text: () => 'Finish with at least 35 % tyre left', check: (d) => d.finished && d.tyreLeft >= 0.35 },
};

/** Event and two bonus goals for the next round (deterministic: same career, same weekend). */
export function weekendPlan(c) {
  const ch = c.champ;
  if (!ch || ch.done) return null;
  const r = mulberry32(((c.seed + ch.round * 7919 + c.year * 104729) ^ 0x9e3779b9) >>> 0);
  let event = null;
  // no special event in the first race of a career; later about every other round
  if (!(c.year === 1 && ch.round === 0) && r() < 0.5) {
    const keys = Object.keys(EVENTS).filter((k) => !(k === 'reverse' && ch.round === 0));
    event = keys[Math.floor(r() * keys.length)];
  }
  const ev = event ? EVENTS[event] : null;
  const pool = Object.keys(GOALS).filter((k) => !GOALS[k].when || GOALS[k].when(ev));
  const goals = [];
  if (r() < 0.55 || event === 'duel') goals.push('rival');
  while (goals.length < 2) { const k = pool[Math.floor(r() * pool.length)]; if (!goals.includes(k)) goals.push(k); }
  return { event, goals };
}
export const goalText = (c, k) => GOALS[k].text(c);
export const eventInfo = (k) => (k ? { id: k, ...EVENTS[k] } : null);

/**
 * Race settings the weekend adds: grid order (from pole backwards, car ids), weather, the rival's pace.
 * ids: AI cars are 'ai0'..'ai6' in DRIVERS order, the player is 'player'.
 */
export function weekendSettings(c, plan, standings) {
  const out = {};
  const rivalIdx = Math.max(0, RACING.findIndex((d) => d.code === c.story.rival));
  const rivalId = `ai${rivalIdx}`;
  const ev = plan && plan.event ? EVENTS[plan.event] : null;
  // default grid: AI cars on slots 0-4 and 6-7, the player on slot 5 (see race.js)
  const base = [0, 1, 2, 3, 4].map((k) => `ai${k}`).concat(['player', 'ai5', 'ai6']);
  if (ev && ev.grid === 'back') out.gridOrder = base.filter((id) => id !== 'player').concat('player');
  if (ev && ev.grid === 'front') out.gridOrder = ['ai0', 'player'].concat(base.filter((id) => id !== 'ai0' && id !== 'player'));
  if (ev && ev.grid === 'rival') {
    const rest = base.filter((id) => id !== 'player' && id !== rivalId);
    out.gridOrder = rest.slice(0, 3).concat([rivalId, 'player']).concat(rest.slice(3));
  }
  if (ev && ev.grid === 'reverse' && standings && standings.length) {
    // championship order reversed: codes -> ids
    const idOf = (d) => (d.player ? 'player' : RACING.some((x) => x.code === d.code) ? `ai${RACING.findIndex((x) => x.code === d.code)}` : null);
    const known = standings.map(idOf).filter(Boolean);
    const rev = known.slice().reverse();
    out.gridOrder = rev.concat(base.filter((id) => !rev.includes(id)));
  }
  if (ev && ev.weather) out.weather = ev.weather;
  out.rivalId = rivalId;
  return out;
}

// ------------------------------------------------------------------ after the race
const pick = (r, list) => list[Math.floor(r() * list.length)];

/**
 * Story reaction to a finished race: goals, fans, rival duel, messages, milestones.
 * d: { pos, finished, goal, grid, fastest, penalty, tl, flashbacks, tyreLeft, beatRival, rivalPos, wet, retired }
 * Returns { goals: [{ text, ok, main }], fans, repBonus, badges: [new badge titles] }
 */
export function afterRace(c, d, plan) {
  const s = c.story;
  const r = mulberry32((c.seed + c.races * 31337 + 17) >>> 0);
  const ev = plan && plan.event ? EVENTS[plan.event] : null;
  const mult = ev && ev.double ? 2 : 1;
  const goals = [{ text: `Team target: P${d.goal} or better`, ok: d.finished && d.pos <= d.goal, main: true }];
  let hit = 0;
  for (const k of (plan ? plan.goals : [])) { const ok = !!GOALS[k].check(d); goals.push({ text: GOALS[k].text(c), ok }); if (ok) hit++; }
  const repBonus = hit * mult;
  // fans: results, goals, and a little for a fighting drive
  let fans = (d.finished ? [0, 6000, 3500, 2500, 1200, 800, 500, 300, 200][Math.min(8, d.pos)] : 0) + hit * 900 * mult;
  if (d.finished && d.grid - d.pos >= 3) fans += 700;
  fans = Math.round(fans * [0.3, 0.5, 1, 2][c.tier]);
  s.fans += fans;

  // rival duel
  const rv = rivalInfo(s.rival);
  if (d.beatRival) { s.h2h.me++; } else { s.h2h.them++; }
  const boss = bossOf(c.teamId);
  // ---- messages
  if (d.finished && d.pos === 1) {
    post(c, 'press', 'Paddock Daily', pick(r, [`${c.name} wins at ${d.trackName}!`, `Masterclass from ${c.name}`, `${c.name} takes the chequered flag first`]), pick(r, ['A drive nobody saw coming. The paddock is talking.', 'Controlled from the front, ruthless in traffic.', 'The team was on the pit wall fence before the car crossed the line.']));
  } else if (d.finished && d.pos <= 3) {
    post(c, 'press', 'Paddock Daily', `Podium for ${c.name} at ${d.trackName}`, `P${d.pos} and the champagne. ${boss}: "That is what we hired you for."`);
  } else if (!d.finished) {
    post(c, 'press', 'Paddock Daily', `Heartbreak for ${c.name}`, `Out of the race at ${d.trackName}. A long flight home.`);
  }
  if (d.finished && d.pos <= d.goal) {
    post(c, 'boss', boss, pick(r, ['Good job.', 'That is the standard.', 'Exactly what we needed.']), `P${d.pos} against a target of P${d.goal}. ${hit === (plan ? plan.goals.length : 0) && hit > 0 ? 'And every bonus goal on top. Perfect weekend.' : 'Keep doing that.'}`);
  } else {
    post(c, 'boss', boss, pick(r, ['We need more.', 'Not good enough.', 'Talk to me.']), `The target was P${d.goal}, we got ${d.finished ? `P${d.pos}` : 'nothing'}. ${d.flashbacks >= 3 ? 'Three flashbacks and still off the pace? Focus.' : 'Next weekend I want to see a reaction.'}`);
  }
  if (d.beatRival) {
    if (r() < 0.6) post(c, 'rival', rv.name, pick(r, ['Lucky.', 'Enjoy it while it lasts.', 'One race.']), pick(r, [`You got me today, ${c.name}. It will not happen twice.`, 'My car was terrible. You know that, right?', 'Next weekend I will be the one celebrating.']));
  } else if (d.rivalPos) {
    post(c, 'rival', rv.name, pick(r, ['Too easy.', 'See you at the next one.', 'Did you see my rear wing?']), pick(r, [`P${d.rivalPos} for me. Where were you, ${c.name}?`, 'Maybe the junior series would suit you better.', 'I almost feel sorry for your team.']));
  }
  if (fans >= 2000 && r() < 0.5) post(c, 'fans', 'Fan club', `${(s.fans / 1000).toFixed(1)}k fans and counting`, pick(r, ['Your flags are everywhere in the grandstands now.', 'Kids are wearing your number at the track.', 'The fan forum crashed after the race.']));

  // ---- milestones
  const earned = [];
  const badge = (id, title) => { if (!s.badges.includes(id)) { s.badges.push(id); earned.push(title); } };
  if (d.finished && d.pos <= 3) badge('podium', 'First podium');
  if (d.finished && d.pos === 1) badge('win', 'First win');
  if (d.finished && d.pos === 1 && d.grid >= 6) badge('charge', 'Win from P6 or lower');
  if (d.finished && d.pos === 1 && d.wet) badge('rainmaster', 'Rain master: win in the wet');
  if (plan && hit === plan.goals.length && d.finished && d.pos <= d.goal) badge('perfect', 'Perfect weekend');
  if (s.h2h.me >= 5) badge('rival5', `Beat ${rv.name} 5 times`);
  if (d.finished && d.pos === 1 && d.flashbacks === 0 && d.penalty === 0) badge('flawless', 'Flawless win');
  if (s.fans >= 50000) badge('fans50', '50k fans');
  if (c.wins + (d.pos === 1 && d.finished ? 1 : 0) >= 10) badge('wins10', '10 wins');
  for (const b of earned) post(c, 'fans', 'Milestone', b, 'Added to your career card.');
  return { goals, fans, repBonus, badges: earned, h2h: { ...s.h2h }, rival: rv.name };
}

/** End of a season: story beats and the chapter of the next one. */
export function seasonStory(c, champPos) {
  const s = c.story;
  const boss = bossOf(c.teamId);
  const table = c.champ ? Object.entries(c.champ.drivers) : [];
  const rv = rivalInfo(s.rival);
  const rivalRow = table.find(([code]) => code === s.rival);
  const mine = table.find(([, d]) => d.player);
  const aheadOfRival = rivalRow && mine ? mine[1].pts >= rivalRow[1].pts : false;
  if (champPos === 1) {
    if (c.tier === CHAPTERS.length - 1) post(c, 'press', 'Paddock Daily', `${c.name} is Grand Prix champion!`, `From a back-of-the-grid junior seat to the top of the sport. ${rv.name}: "Fine. Next year."`);
    else post(c, 'press', 'Paddock Daily', `${c.name} takes the title`, 'A season of statements. Bigger teams are already calling.');
  } else {
    post(c, 'boss', boss, 'Season review', `Championship P${champPos}. ${champPos <= 3 ? 'Top three. We are proud of you.' : 'Not where we wanted to be, but we learned a lot.'}`);
  }
  post(c, 'rival', rv.name, aheadOfRival ? 'This is not over.' : 'Told you.', aheadOfRival ? `You beat me in the standings this year, ${c.name}. ${c.promoted ? 'See you one level up.' : 'Enjoy it.'}` : `Ahead of you in the standings. Again. ${c.promoted ? 'And yes, I am moving up too.' : ''}`);
  if (c.promoted) post(c, 'eng', ENGINEER, 'Licence earned!', `We may enter ${['', 'the Junior Series', 'Formula 2', 'the Grand Prix'][c.tier + 1]} next season, if we can pay the entry fee. ${rv.name} is moving up too. Of course.`);
}
