// Championship: every circuit once, points 25-18-15-12-10-8-6-4-2-1 (as in the race results), driver and team
// standings, saved in the browser. The player's team, the opponents' level and the race length are fixed when
// the season starts, so the AI line-up stays the same all season.
import { FORMULA_TRACKS } from './tracks.js';

const STORE = 'rove.champ.v1';

export function loadChamp() {
  try { const c = JSON.parse(localStorage.getItem(STORE) || 'null'); if (c && Array.isArray(c.calendar)) return c; } catch (e) { /* ignore */ }
  return null;
}
const save = (c) => { try { localStorage.setItem(STORE, JSON.stringify(c)); } catch (e) { /* ignore */ } };
export function clearChamp() { try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ } }

/** A new season with the current title-screen settings. */
export function newChamp(settings) {
  const c = seasonState(settings);
  save(c);
  return c;
}
/** A season object (not saved): calendar = track ids, or [{ track, weather }] for the career. */
export function seasonState(settings, calendar = FORMULA_TRACKS.map((t) => t.id)) {
  return {
    round: 0, done: false,
    calendar,
    teamId: settings.teamId, difficulty: settings.difficulty, laps: settings.laps,
    drivers: {},        // code -> { name, team, color, pts, wins, podiums, best }
    teams: {},          // team name -> { color, pts }
    rounds: [],         // { track, podium: [code], pole, fastest }
  };
}

/** Book a finished race: results from Race.results(), grid pole (code) if there was a qualifying. */
export function recordRound(c, trackId, results, pole) {
  bookRound(c, trackId, results, pole);
  save(c);
  return c;
}
/** Points for a driver and their team (the first ones open the entry). Returns the driver's row. */
export function addPoints(c, car, pts) {
  const d = c.drivers[car.code] || (c.drivers[car.code] = { name: car.name, team: car.team.name, color: car.team.color, pts: 0, wins: 0, podiums: 0, best: 99, player: !!car.isPlayer });
  const t = c.teams[car.team.name] || (c.teams[car.team.name] = { color: car.team.color, pts: 0 });
  d.pts += pts; t.pts += pts;
  return d;
}
/** Book a round into a season object without saving it (the career saves its own). */
export function bookRound(c, trackId, results, pole) {
  const fastest = results.filter((r) => isFinite(r.bestLap)).sort((a, b) => a.bestLap - b.bestLap)[0];
  results.forEach((r, k) => {
    const d = addPoints(c, r.car, r.points || 0);
    if (r.finished && k === 0) d.wins++;
    if (r.finished && k < 3) d.podiums++;
    if (r.finished) d.best = Math.min(d.best, k + 1);
  });
  c.rounds.push({ track: trackId, podium: results.slice(0, 3).map((r) => r.car.code), pole: pole || null, fastest: fastest ? fastest.car.code : null });
  c.round++;
  c.done = c.round >= c.calendar.length;
  return c;
}

/** Standings sorted by points, then wins, then best finish. */
export function driverTable(c) {
  return Object.entries(c.drivers).map(([code, d]) => ({ code, ...d })).sort((a, b) => b.pts - a.pts || b.wins - a.wins || a.best - b.best);
}
export function teamTable(c) {
  return Object.entries(c.teams).map(([name, t]) => ({ name, ...t })).sort((a, b) => b.pts - a.pts);
}
const trackOf = (e) => (typeof e === 'string' ? e : e.track);
export const roundTrack = (c) => (c && !c.done ? trackOf(c.calendar[c.round]) : null);
