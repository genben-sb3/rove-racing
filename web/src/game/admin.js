// Admin panel with cheats for testing (web version). Add-on module: everything goes through the
// game api (frame hooks, cheated flag); nothing in the simulation is modified.
// Owner only (see owner.js). Open with F8 or the "Admin" button in the pause menu. Any cheat marks the session as cheated,
// which keeps it out of records, ghosts and career stats.
import { COMPOUNDS } from './tyres.js';
import { freshDamage } from './damage.js';
import { CAR, CHECKPOINT_COUNT } from './config.js';
import { formatTime } from './util.js';
import './admin.css';
import { isOwner, onOwner } from './owner.js';

const LOG_MAX = 400;
const TELE_HZ = 10;
const TELE_MAX = 1800;        // 3 minutes at 10 Hz
const TIME_SCALES = [0.1, 0.25, 0.5, 1, 1.5, 2, 3];
const wrapS = (d, L) => (d > L / 2 ? d - L : d < -L / 2 ? d + L : d);

export function initAdmin(api) {
  if (typeof window === 'undefined' || !api || !api.ui) return null;
  const root = api.ui.root;

  // ------------------------------------------------------------------ cheat state
  const cheat = {
    fly: false, flySpeed: 45, flyAlt: 0,
    superSpeed: 1,
    light: false, lightMass: 450,
    tyres: false,
    invincible: false,
    aiPace: 1, aiFrozen: false,
    timeScale: 1,
  };
  const fly = { x: 0, z: 0, heading: 0, v: 0, alt: 0 };
  const keys = new Set();
  const flyTouch = { up: 0 };            // on-screen climb / sink buttons (touch)
  const baseSkill = new WeakMap();      // AI car -> skill before the pace factor
  const lightCars = new WeakMap();      // car -> original fuel while the light-car property is installed
  let race = null;                      // race the per-race bookkeeping belongs to
  let teleS = 0, teleD = 0;
  let page = 'cheats';
  let logDirty = true;
  let lastRefresh = 0;

  const log = [];
  const tele = [];
  let teleAcc = 0;
  let watch = new Map();                // car -> last observed fields
  let rcWatch = null;

  const markCheated = (what) => {
    if (!api.flags.cheated) addLog('admin', null, 'Session marked as cheated (no records)');
    api.flags.cheated = true;
    if (what) addLog('admin', null, what);
    refresh(true);
  };

  // ------------------------------------------------------------------ time scale
  // The game derives its frame time from the requestAnimationFrame timestamp. A wrapper hands out
  // a virtual clock that runs slower/faster; at 1x it simply keeps a constant offset.
  let rafPatched = false, rafLastReal = null, rafOffset = 0;
  function patchRaf() {
    if (rafPatched) return;
    rafPatched = true;
    const orig = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => orig((t) => {
      if (rafLastReal === null) rafLastReal = t;
      if (t !== rafLastReal) { rafOffset += (t - rafLastReal) * (1 - cheat.timeScale); rafLastReal = t; }
      cb(t - rafOffset);
    });
  }

  // ------------------------------------------------------------------ helpers on cars
  const player = () => (api.race ? api.race.player : null);
  const opponents = () => (api.race ? api.race.cars.filter((c) => !c.isPlayer) : []);

  /** Put a car at track position s (lateral d), keeping progress/lap bookkeeping consistent. */
  function teleport(car, s, d = 0, speed = null) {
    const r = api.race, track = api.track;
    if (!r || !car) return;
    const p = track.pointAt(s, d);
    const oldS = car.q && car.q.s !== undefined ? car.q.s : s;
    const v = speed === null ? Math.max(0, car.vf || 0) : speed;
    car.place(p.x, p.z, p.heading, v);
    car.q = track.query(car.x, car.z, -1, car.q);
    car.hint = car.q.i;
    car.progress += wrapS(car.q.s - oldS, track.length);
    car.prevS = car.q.s;
    car.stuckTimer = 0;
    if (car.ai) { car.ai.extra = 0; car.ai.passSide = 0; }
    if (car.isPlayer && cheat.fly) { fly.x = p.x; fly.z = p.z; fly.heading = p.heading; }
  }

  function setLight(car, on) {
    if (on && !lightCars.has(car)) {
      lightCars.set(car, car.fuel);
      // physics: m = CAR.mass + fuel. A fixed negative "fuel" makes the car lighter; burning is ignored.
      Object.defineProperty(car, 'fuel', { configurable: true, enumerable: true, get: () => cheat.lightMass - CAR.mass, set: () => {} });
    } else if (!on && lightCars.has(car)) {
      const fuel = lightCars.get(car);
      lightCars.delete(car);
      Object.defineProperty(car, 'fuel', { configurable: true, enumerable: true, writable: true, value: fuel });
    }
  }

  function setFly(on) {
    const p = player();
    cheat.fly = on;
    if (!p) return;
    if (on) {
      fly.x = p.x; fly.z = p.z; fly.heading = p.heading; fly.v = Math.max(0, p.vf || 0); fly.alt = Math.max(cheat.flyAlt, 2);
      p.hold = true;           // the simulation leaves a held car alone; we move it ourselves
    } else {
      p.hold = api.race.state !== 'racing';
      teleportHere(p, Math.max(0, fly.v));
    }
  }
  /** Land the player where it is flying (projected onto the track frame). */
  function teleportHere(p, speed) {
    const track = api.track;
    const oldS = p.q.s;
    p.place(fly.x, fly.z, fly.heading, speed);
    p.q = track.query(p.x, p.z, -1, p.q);
    p.hint = p.q.i;
    p.progress += wrapS(p.q.s - oldS, track.length);
    p.prevS = p.q.s;
    p.stuckTimer = 0;
  }

  function applyAiPace() {
    for (const c of opponents()) {
      if (!c.ai) continue;
      if (!baseSkill.has(c)) baseSkill.set(c, c.ai.skill);
      c.ai.skill = baseSkill.get(c) * cheat.aiPace;
    }
  }
  function applyFreeze() {
    const r = api.race;
    if (!r) return;
    for (const c of opponents()) {
      if (cheat.aiFrozen) { c.hold = true; c.stuckTimer = 0; }
      else c.hold = r.state !== 'racing';
    }
  }
  function retireAll() {
    const r = api.race;
    let n = 0;
    for (const c of opponents()) {
      if (c.retired || c.finished) continue;
      c.retired = true; c.retireReason = 'Admin';
      r.events.push({ type: 'retire', car: c, reason: 'Admin', x: c.x, z: c.z });
      n++;
    }
    markCheated(`Retired ${n} opponents`);
  }
  function reviveAll() {
    const r = api.race;
    let n = 0;
    for (const c of opponents()) {
      if (!c.retired) continue;
      c.retired = false; c.recovered = false; c.retireReason = '';
      c.dmg = freshDamage(); c.damage = 0;
      r.respawn(c);
      n++;
    }
    markCheated(`Revived ${n} opponents`);
  }
  function opponentsToGrid() {
    const r = api.race;
    for (const c of opponents()) {
      c.retired = false; c.recovered = false; c.retireReason = '';
      r.placeOnGrid(c);
      c.lapStart = r.time;
      c.hold = cheat.aiFrozen || r.state !== 'racing';
      if (c.ai) { c.ai.extra = 0; c.ai.passSide = 0; }
    }
    r.updatePositions();
    markCheated('Opponents reset to the grid');
  }
  /** Line all opponents up behind the player, same lap, current running order kept. */
  function opponentsBehindMe() {
    const r = api.race, p = player();
    const list = r.order.filter((c) => !c.isPlayer);
    list.forEach((c, i) => {
      const gap = 14 * (i + 1);
      c.retired = false; c.recovered = false; c.retireReason = '';
      const prog = p.progress - gap;
      teleport(c, p.q.s - gap, (i & 1) ? 2.5 : -2.5, Math.max(0, p.vf || 0));
      c.progress = prog;
      c.prevProgress = prog;
      c.cpPassed = Math.max(0, Math.floor(prog / r.cpLen));
      c.lapsDone = Math.floor(c.cpPassed / CHECKPOINT_COUNT);
      c.lapStart = r.time; c.curSplits = [];
      c.hold = cheat.aiFrozen || r.state !== 'racing';
    });
    r.updatePositions();
    markCheated('Opponents lined up behind the player');
  }

  // ------------------------------------------------------------------ per-frame hook
  function onNewRace(r) {
    const first = race === null;   // the first race the panel sees: cheats chosen before it stay on
    race = r;
    watch = new Map();
    rcWatch = null;
    tele.length = 0;
    teleAcc = 0;
    addLog('race', null, `New session: ${api.track.profile ? api.track.profile.name : api.track.id}, ${r.trial ? 'time trial' : r.laps + ' laps'}`);
    if (cheat.fly && !first) { cheat.fly = false; syncControls(); }
  }

  function hook(dt) {
    const r = api.race;
    if (!r) return;
    // multiplayer: every client must compute the same race, so no cheat may touch it
    if (api.net) { cheat.timeScale = 1; if (!panel.hidden) toggle(false); return; }
    if (r !== race) onNewRace(r);
    const p = r.player;

    const showPad = cheat.fly && !!api.ui.touchMode;
    if (flyPad.hidden === showPad) { flyPad.hidden = !showPad; if (!showPad) flyTouch.up = 0; }
    if (cheat.fly) stepFly(p, dt);
    else if (cheat.superSpeed > 1 && !p.limiter && !p.hold && p.throttle > 0.05 && p.vf > -1) {
      // extra drive along the heading on top of the engine
      const a = (cheat.superSpeed - 1) * 14 * p.throttle;
      p.vx += Math.sin(p.heading) * a * dt;
      p.vz += Math.cos(p.heading) * a * dt;
      p.speed = Math.hypot(p.vx, p.vz);
    }
    setLight(p, cheat.light);
    if (cheat.tyres) {
      const ty = p.tyres, c = COMPOUNDS[ty.compound] || COMPOUNDS.medium;
      const mid = (c.opt[0] + c.opt[1]) / 2;
      ty.wearF = 1; ty.wearR = 1; ty.tempF = mid; ty.tempR = mid;
    }
    if (cheat.invincible) {
      p.damageOn = false;
      p.penalty = 0;
      if (p.giveBack && p.giveBack.length) p.giveBack.length = 0;
      p.lapInvalid = false;
      p.tlCount = 0;
      for (let w = 0; w < 4; w++) p.dmg.punct[w] = 0;
    }
    if (cheat.aiPace !== 1) applyAiPace();
    if (cheat.aiFrozen) for (const c of opponents()) { c.hold = true; c.stuckTimer = 0; }

    observe(r);
    teleAcc += dt;
    if (teleAcc >= 1 / TELE_HZ) { teleAcc = 0; sample(r); }
    refresh(false);
  }

  function stepFly(p, dt) {
    // keyboard, or the normal driving controls (touch, gamepad): throttle / brake = forward / back, steer = turn
    const c = api.controls || {};
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const fwd = cl((keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + (c.throttle || 0) - (c.brake || 0));
    const turn = cl((keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + (c.steer || 0));
    const up = cl((keys.has('Space') || keys.has('PageUp') ? 1 : 0) - (keys.has('ShiftLeft') || keys.has('PageDown') ? 1 : 0) + flyTouch.up);
    const vmax = cheat.flySpeed;
    const target = fwd * vmax;
    fly.v += Math.max(-vmax * 1.5 * dt, Math.min(vmax * 1.5 * dt, target - fly.v));
    if (!fwd) fly.v *= 1 / (1 + 1.5 * dt);
    fly.heading -= turn * 1.6 * dt;          // + steer = right = heading decreasing
    fly.alt = Math.max(0, Math.min(400, fly.alt + up * 25 * dt));
    fly.x += Math.sin(fly.heading) * fly.v * dt;
    fly.z += Math.cos(fly.heading) * fly.v * dt;
    p.hold = true;
    p.x = fly.x; p.z = fly.z; p.heading = fly.heading;
    p.q = api.track.query(p.x, p.z, p.hint, p.q);
    p.hint = p.q.i;
    p.y = (p.q.h || 0) + fly.alt;
    // the HUD, camera and engine sound see a moving car
    p.vx = Math.sin(fly.heading) * fly.v; p.vz = Math.cos(fly.heading) * fly.v;
    p.speed = Math.abs(fly.v); p.vf = fly.v; p.vl = 0; p.yawRate = -turn * 1.6;
    p.throttle = fwd > 0 ? 1 : 0; p.stuckTimer = 0;
  }

  // ------------------------------------------------------------------ log (field observation)
  function addLog(type, car, text) {
    const r = api.race;
    log.push({ t: r ? +r.time.toFixed(3) : 0, wall: new Date().toISOString(), type, car: car ? car.code : null, text });
    if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
    logDirty = true;
  }

  function snap(c) {
    return {
      lapsDone: c.lapsDone, retired: !!c.retired, finished: !!c.finished, penalty: c.penalty || 0,
      stops: c.pit ? c.pit.stops : 0, pitState: c.pit ? c.pit.state : 'none', compound: c.tyres.compound,
      dmgEv: c.damageEvent || 0, wall: c.wallHit > 0, tl: c.tlCount || 0, pos: c.pos,
      punct: c.dmg.punct.some((x) => x > 0), lost: Object.keys(c.dmg.lost).filter((k) => c.dmg.lost[k]).length,
      bestLap: c.bestLap, giveBack: c.giveBack ? c.giveBack.length : 0, recovered: !!c.recovered,
    };
  }

  function observe(r) {
    for (const c of r.cars) {
      const now = snap(c), was = watch.get(c);
      watch.set(c, now);
      if (!was) continue;
      if (now.lapsDone > was.lapsDone) {
        const last = c.lapTimes[c.lapTimes.length - 1];
        const tag = r.bestLap.car === c && r.bestLap.time === last ? ' (fastest)' : now.bestLap < was.bestLap ? ' (PB)' : '';
        addLog('lap', c, `Lap ${now.lapsDone} ${formatTime(last)}${tag}`);
      }
      if (now.finished && !was.finished) addLog('finish', c, `Finished P${c.finishOrder}`);
      if (now.retired && !was.retired) addLog('retire', c, `Retired: ${c.retireReason}`);
      if (!now.retired && was.retired) addLog('retire', c, 'Back in the race');
      if (now.recovered && !was.recovered) addLog('retire', c, 'Car recovered from the track');
      if (now.penalty > was.penalty) addLog('penalty', c, `+${(now.penalty - was.penalty).toFixed(0)}s penalty (total ${now.penalty}s)`);
      if (now.pitState !== was.pitState) addLog('pit', c, `Pit: ${was.pitState} → ${now.pitState}`);
      if (now.stops > was.stops) addLog('pit', c, `Pit stop ${now.stops} done, ${COMPOUNDS[now.compound] ? COMPOUNDS[now.compound].label : now.compound} tyres`);
      if (now.dmgEv > was.dmgEv) addLog('damage', c, `Damage ${(c.damage * 100).toFixed(0)}%`);
      if (now.lost > was.lost) addLog('damage', c, 'Lost a part');
      if (now.punct && !was.punct) addLog('damage', c, 'Puncture');
      if (now.wall && !was.wall && c.isPlayer) addLog('contact', c, `Contact at ${(c.speed * 3.6).toFixed(0)} km/h`);
      if (now.tl > was.tl) addLog('rules', c, `Track limits (${now.tl})`);
      if (now.giveBack > was.giveBack) addLog('rules', c, 'Must give a place back');
      if (c.isPlayer && now.pos !== was.pos && r.state === 'racing') addLog('position', c, `P${was.pos} → P${now.pos}`);
    }
    const rc = r.rc;
    if (rc) {
      const now = { sc: rc.sc ? rc.sc.phase || 'out' : null, vsc: rc.vsc ? (rc.vsc.ending ? 'ending' : 'on') : null, drs: !!rc.drsEnabled };
      if (rcWatch) {
        if (now.sc !== rcWatch.sc) addLog('control', null, now.sc ? `Safety car: ${now.sc}` : 'Safety car in');
        if (now.vsc !== rcWatch.vsc) addLog('control', null, now.vsc ? `VSC ${now.vsc}` : 'VSC over');
        if (now.drs !== rcWatch.drs) addLog('control', null, now.drs ? 'DRS enabled' : 'DRS disabled');
      }
      rcWatch = now;
    }
  }

  // ------------------------------------------------------------------ telemetry
  function sample(r) {
    const p = r.player;
    tele.push({
      t: +r.time.toFixed(2), lap: p.lapsDone + 1, s: +(p.q.s || 0).toFixed(1), pos: p.pos,
      x: +p.x.toFixed(2), y: +(p.y || 0).toFixed(2), z: +p.z.toFixed(2),
      kmh: +(p.speed * 3.6).toFixed(1), gear: p.gear, rpm: +p.rpmNorm.toFixed(3),
      thr: +p.throttle.toFixed(2), brk: +p.brake.toFixed(2), steer: +p.steer.toFixed(3),
      slide: +p.slide.toFixed(2), surface: p.surface,
      wearF: +p.tyres.wearF.toFixed(4), wearR: +p.tyres.wearR.toFixed(4),
      tempF: +p.tyres.tempF.toFixed(1), tempR: +p.tyres.tempR.toFixed(1),
      fuel: +p.fuel.toFixed(2), mass: +(CAR.mass + p.fuel).toFixed(1), damage: +p.damage.toFixed(3),
    });
    if (tele.length > TELE_MAX) tele.splice(0, tele.length - TELE_MAX);
  }

  function activeCheats() {
    const a = [];
    if (cheat.fly) a.push('fly');
    if (cheat.superSpeed > 1) a.push(`superSpeed x${cheat.superSpeed}`);
    if (cheat.light) a.push(`light ${cheat.lightMass} kg`);
    if (cheat.tyres) a.push('perfectTyres');
    if (cheat.invincible) a.push('invincible');
    if (cheat.aiPace !== 1) a.push(`aiPace x${cheat.aiPace}`);
    if (cheat.aiFrozen) a.push('aiFrozen');
    if (cheat.timeScale !== 1) a.push(`time x${cheat.timeScale}`);
    return a;
  }

  function exportJson() {
    const r = api.race, track = api.track, s = api.settings;
    const data = {
      game: 'Rove Racing', kind: 'admin-export', exportedAt: new Date().toISOString(),
      track: { id: track.id || (track.profile && track.profile.id), name: track.profile ? track.profile.name : '', length: track.length },
      settings: { mode: s.mode, laps: s.laps, difficulty: s.difficulty, physics: s.physics, wear: s.wear, damage: s.damage, teamId: s.teamId },
      state: api.state, cheated: !!api.flags.cheated, activeCheats: activeCheats(),
      race: r ? {
        time: r.time, state: r.state, bestLap: { time: r.bestLap.time, car: r.bestLap.car ? r.bestLap.car.code : null },
        standings: r.order.map((c) => ({
          pos: c.pos, code: c.code, name: c.name, team: c.team.id, laps: c.lapsDone, best: c.bestLap, last: c.lastLap,
          gap: c.gapLeader, finished: c.finished, retired: !!c.retired, reason: c.retireReason || '', penalty: c.penalty || 0,
          stops: c.pit ? c.pit.stops : 0, compound: c.tyres.compound, damage: c.damage, skill: c.ai ? c.ai.skill : null,
        })),
      } : null,
      events: log.slice(),
      telemetry: { hz: TELE_HZ, samples: tele.slice() },
    };
    const json = JSON.stringify(data, (k, v) => (v === Infinity ? null : v), 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rove-admin-${data.track.id || 'track'}-${Date.now()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    addLog('admin', null, `Exported ${log.length} events, ${tele.length} telemetry samples`);
  }

  // ------------------------------------------------------------------ DOM
  const panel = document.createElement('div');
  panel.className = 'adm';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Admin panel');
  panel.innerHTML = `
  <header class="adm-head">
    <b>ADMIN</b><span class="adm-cheated" hidden>CHEATS USED</span>
    <span class="adm-tabs">
      <button type="button" data-adm-tab="cheats" class="on">Cheats</button>
      <button type="button" data-adm-tab="ai">Opponents</button>
      <button type="button" data-adm-tab="log">Log</button>
      <button type="button" data-adm-tab="tele">Telemetry</button>
    </span>
    <button type="button" class="adm-x" data-adm="close" title="Close (F8)" aria-label="Close">✕</button>
  </header>
  <div class="adm-body">
    <section data-adm-page="cheats">
      <div class="adm-row"><label><input type="checkbox" data-adm-chk="fly"> Fly</label>
        <span class="adm-hint">W/S ↑/↓ move · A/D ←/→ turn · Space/PgUp up · Shift/PgDn down</span></div>
      <div class="adm-row"><span>Fly speed</span><input type="range" min="10" max="150" step="5" data-adm-rng="flySpeed"><output data-adm-out="flySpeed"></output></div>
      <div class="adm-row"><span>Super speed</span><input type="range" min="1" max="4" step="0.25" data-adm-rng="superSpeed"><output data-adm-out="superSpeed"></output></div>
      <div class="adm-row"><label><input type="checkbox" data-adm-chk="light"> Light car</label>
        <input type="range" min="300" max="800" step="10" data-adm-rng="lightMass"><output data-adm-out="lightMass"></output></div>
      <div class="adm-row"><label><input type="checkbox" data-adm-chk="tyres"> Perfect tyres</label><span class="adm-hint">wear 100 %, temperature in the window</span></div>
      <div class="adm-row"><label><input type="checkbox" data-adm-chk="invincible"> Invincible</label>
        <button type="button" data-adm="repair">Repair now</button></div>
      <div class="adm-row"><span>Time</span><span class="adm-seg" data-adm-seg="timeScale">${TIME_SCALES.map((v) => `<button type="button" data-adm-val="${v}">${v}×</button>`).join('')}</span></div>
      <h4>Teleport</h4>
      <div class="adm-row"><span>Position</span><input type="range" min="0" max="1000" step="1" data-adm-tele="s"><output data-adm-out="teleS"></output></div>
      <div class="adm-row"><span>Lateral</span><input type="range" min="-8" max="8" step="0.5" data-adm-tele="d"><output data-adm-out="teleD"></output></div>
      <div class="adm-row adm-btns">
        <button type="button" data-adm="tele">Teleport</button>
        <button type="button" data-adm="tele-here">Use my position</button>
        <button type="button" data-adm="tele-back">−200 m</button>
        <button type="button" data-adm="tele-fwd">+200 m</button>
        <button type="button" data-adm="tele-line">Finish line</button>
        <button type="button" data-adm="tele-leader">To the leader</button>
      </div>
    </section>
    <section data-adm-page="ai" hidden>
      <div class="adm-row"><span>Pace factor</span><input type="range" min="0.5" max="1.3" step="0.01" data-adm-rng="aiPace"><output data-adm-out="aiPace"></output></div>
      <div class="adm-row"><label><input type="checkbox" data-adm-chk="aiFrozen"> Freeze opponents</label></div>
      <div class="adm-row adm-btns">
        <button type="button" data-adm="ai-retire">Retire all</button>
        <button type="button" data-adm="ai-revive">Revive retired</button>
        <button type="button" data-adm="ai-grid">Back to grid</button>
        <button type="button" data-adm="ai-behind">Line up behind me</button>
      </div>
      <table class="adm-table"><thead><tr><th>P</th><th>Car</th><th>Lap</th><th>km/h</th><th>Skill</th><th>State</th></tr></thead><tbody data-adm-ai></tbody></table>
    </section>
    <section data-adm-page="log" hidden>
      <div class="adm-row adm-btns"><button type="button" data-adm="export">Export JSON</button><button type="button" data-adm="log-clear">Clear log</button></div>
      <ol class="adm-log" data-adm-log></ol>
    </section>
    <section data-adm-page="tele" hidden>
      <div class="adm-row adm-btns"><button type="button" data-adm="export">Export JSON</button><span class="adm-hint" data-adm-tcount></span></div>
      <dl class="adm-tele" data-adm-tele-live></dl>
    </section>
  </div>`;
  root.appendChild(panel);
  const $ = (s) => panel.querySelector(s);
  const $$ = (s) => Array.from(panel.querySelectorAll(s));

  // climb / sink buttons for touch screens while flying (keyboard: Space / Shift)
  const flyPad = document.createElement('div');
  flyPad.className = 'adm-flypad';
  flyPad.hidden = true;
  flyPad.innerHTML = '<button type="button" data-fly="1" aria-label="Climb">▲</button><button type="button" data-fly="-1" aria-label="Sink">▼</button>';
  for (const b of flyPad.querySelectorAll('button')) {
    const dir = +b.dataset.fly;
    const on = (e) => { e.preventDefault(); e.stopPropagation(); flyTouch.up = dir; b.classList.add('on'); };
    const off = (e) => { e.stopPropagation(); if (flyTouch.up === dir) flyTouch.up = 0; b.classList.remove('on'); };
    b.addEventListener('pointerdown', on);
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, off);
  }
  root.appendChild(flyPad);

  // pause-menu button (bottom right of the pause screen)
  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'adm-pausebtn';
  pauseBtn.textContent = 'Admin';
  pauseBtn.title = 'Admin panel (F8)';
  pauseBtn.addEventListener('click', (e) => { e.stopPropagation(); toggle(true); });
  pauseBtn.hidden = true;   // only on the owner's device
  onOwner((on) => { pauseBtn.hidden = !on; });
  if (api.ui.el && api.ui.el.pause) api.ui.el.pause.appendChild(pauseBtn);

  function toggle(on = panel.hidden) {
    if (on && !isOwner()) return;
    if (on && api.net) { api.ui.toast('Admin panel is off in multiplayer', 'bad', 1800); return; }
    panel.hidden = !on;
    if (on) {
      const p = player();
      if (p && p.q && p.q.s !== undefined) { const L = api.track.length; teleS = Math.round(((p.q.s % L) + L) % L); }
      syncControls(); refresh(true);
    }
  }

  function fmt(key) {
    switch (key) {
      case 'flySpeed': return `${Math.round(cheat.flySpeed * 3.6)} km/h`;
      case 'superSpeed': return `${cheat.superSpeed}×`;
      case 'lightMass': return `${cheat.lightMass} kg`;
      case 'aiPace': return `${cheat.aiPace.toFixed(2)}×`;
      case 'teleS': return `${Math.round(teleS)} m`;
      case 'teleD': return `${teleD} m`;
      default: return '';
    }
  }
  function syncControls() {
    $$('[data-adm-chk]').forEach((el) => { el.checked = !!cheat[el.dataset.admChk]; });
    $$('[data-adm-rng]').forEach((el) => { el.value = cheat[el.dataset.admRng]; });
    $$('[data-adm-seg="timeScale"] button').forEach((b) => b.classList.toggle('on', +b.dataset.admVal === cheat.timeScale));
    const L = api.track ? api.track.length : 1000;
    const ts = $('[data-adm-tele="s"]');
    ts.max = String(Math.floor(L));
    ts.value = teleS; $('[data-adm-tele="d"]').value = teleD;
    $$('[data-adm-out]').forEach((o) => { o.textContent = fmt(o.dataset.admOut); });
  }

  panel.addEventListener('change', (e) => {
    const t = e.target;
    // give the keyboard back to the game (fly keys, Space) once a control has been used
    if (t.blur) t.blur();
    if (t.dataset.admChk) {
      const k = t.dataset.admChk, on = t.checked;
      if (k === 'fly') setFly(on);
      else cheat[k] = on;
      if (k === 'aiFrozen') applyFreeze();
      if (k === 'invincible' && !on && api.race) api.race.player.damageOn = api.settings.damage !== false;
      if (k === 'light' && api.race) setLight(api.race.player, on);
      if (on) markCheated(`${k} on`); else addLog('admin', null, `${k} off`);
    }
  });
  panel.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.admRng) {
      const k = t.dataset.admRng;
      cheat[k] = +t.value;
      if (k === 'aiPace') applyAiPace();
      if ((k === 'superSpeed' && cheat.superSpeed > 1) || (k === 'aiPace' && cheat.aiPace !== 1)) markCheated();
    }
    if (t.dataset.admTele === 's') teleS = +t.value;
    if (t.dataset.admTele === 'd') teleD = +t.value;
    $$('[data-adm-out]').forEach((o) => { o.textContent = fmt(o.dataset.admOut); });
  });
  panel.addEventListener('click', (e) => {
    e.stopPropagation();           // keep the game UI's button handler out of it
    const b = e.target.closest('button');
    if (!b) return;
    b.blur();
    if (b.dataset.admTab) {
      page = b.dataset.admTab;
      $$('[data-adm-tab]').forEach((x) => x.classList.toggle('on', x === b));
      $$('[data-adm-page]').forEach((s) => { s.hidden = s.dataset.admPage !== page; });
      logDirty = true; refresh(true);
      return;
    }
    if (b.dataset.admVal && b.closest('[data-adm-seg="timeScale"]')) {
      cheat.timeScale = +b.dataset.admVal;
      patchRaf();
      if (cheat.timeScale !== 1) markCheated(`Time ×${cheat.timeScale}`); else addLog('admin', null, 'Time ×1');
      syncControls();
      return;
    }
    const r = api.race, p = player();
    const L = api.track.length;
    switch (b.dataset.adm) {
      case 'close': toggle(false); break;
      case 'repair':
        if (p) { p.dmg = freshDamage(); p.damage = 0; markCheated('Player car repaired'); }
        break;
      case 'tele': if (p) { teleport(p, teleS, teleD); markCheated(`Teleport to ${Math.round(teleS)} m`); } break;
      case 'tele-here': if (p) { teleS = ((p.q.s % L) + L) % L; teleD = Math.round((p.q.d || 0) * 2) / 2; syncControls(); } break;
      case 'tele-back':
      case 'tele-fwd':
        if (p) { const s = p.q.s + (b.dataset.adm === 'tele-fwd' ? 200 : -200); teleport(p, s, 0); markCheated(`Teleport ${b.dataset.adm === 'tele-fwd' ? '+' : '−'}200 m`); }
        break;
      case 'tele-line': if (p) { teleport(p, -15, 0); markCheated('Teleport to the finish line'); } break;
      case 'tele-leader': {
        const lead = r && r.order.find((c) => !c.isPlayer && !c.retired);
        if (p && lead) { teleport(p, lead.q.s - 12, lead.q.d || 0, Math.max(0, lead.vf || 0)); markCheated(`Teleport behind ${lead.code}`); }
        break;
      }
      case 'ai-retire': if (r) retireAll(); break;
      case 'ai-revive': if (r) reviveAll(); break;
      case 'ai-grid': if (r) opponentsToGrid(); break;
      case 'ai-behind': if (r) opponentsBehindMe(); break;
      case 'export': exportJson(); break;
      case 'log-clear': log.length = 0; logDirty = true; break;
      default: break;
    }
    refresh(true);
  });
  // typing / sliding inside the panel must not drive the car or trigger game shortcuts
  panel.addEventListener('keydown', (e) => { if (e.code !== 'F8') e.stopPropagation(); });
  panel.addEventListener('keyup', (e) => { if (e.code !== 'F8') e.stopPropagation(); });

  const onKeyDown = (e) => {
    if (e.code === 'F8') { e.preventDefault(); toggle(); return; }
    keys.add(e.code);
    if (cheat.fly && (e.code === 'Space' || e.code === 'PageUp' || e.code === 'PageDown')) e.preventDefault();
  };
  const onKeyUp = (e) => { keys.delete(e.code); };
  const onBlur = () => keys.clear();
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  // ------------------------------------------------------------------ panel refresh (~6 Hz)
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  function refresh(force) {
    if (panel.hidden) return;
    const now = performance.now();
    if (!force && now - lastRefresh < 160) return;
    lastRefresh = now;
    $('.adm-cheated').hidden = !api.flags.cheated;
    const r = api.race;
    if (!r) return;
    if (page === 'ai') {
      $('[data-adm-ai]').innerHTML = r.order.map((c) => {
        const st = c.retired ? `OUT ${c.retireReason}` : c.finished ? 'finished' : c.hold ? 'held' : c.inPitCrew || c.limiter ? 'pit' : '';
        return `<tr class="${c.isPlayer ? 'me' : ''}"><td>${c.pos}</td><td><i style="background:${esc(c.team.color)}"></i>${esc(c.code)}</td><td>${c.lapsDone + 1}</td><td>${Math.round(c.speed * 3.6)}</td><td>${c.ai && !c.isPlayer ? c.ai.skill.toFixed(3) : '–'}</td><td>${esc(st)}</td></tr>`;
      }).join('');
    } else if (page === 'log' && logDirty) {
      logDirty = false;
      $('[data-adm-log]').innerHTML = log.slice(-120).reverse().map((l) =>
        `<li class="t-${l.type}"><span>${l.t.toFixed(1)}s</span><b>${esc(l.car || '—')}</b>${esc(l.text)}</li>`).join('');
    } else if (page === 'tele') {
      const p = r.player, ty = p.tyres;
      const rows = [
        ['Speed', `${(p.speed * 3.6).toFixed(0)} km/h`], ['Gear / RPM', `${p.gear} / ${(p.rpmNorm * 100).toFixed(0)} %`],
        ['Throttle / Brake', `${(p.throttle * 100).toFixed(0)} % / ${(p.brake * 100).toFixed(0)} %`], ['Steer', p.steer.toFixed(3)],
        ['Position', `P${p.pos} · lap ${p.lapsDone + 1}${isFinite(r.laps) ? '/' + r.laps : ''}`], ['Track s / d', `${(p.q.s || 0).toFixed(0)} m / ${(p.q.d || 0).toFixed(1)} m`],
        ['Height', `${(p.y || 0).toFixed(1)} m`], ['Surface', p.surface],
        ['Tyres', `${ty.compound} · F ${(ty.wearF * 100).toFixed(1)} % ${ty.tempF.toFixed(0)}° · R ${(ty.wearR * 100).toFixed(1)} % ${ty.tempR.toFixed(0)}°`],
        ['Fuel / Mass', `${p.fuel.toFixed(1)} kg / ${(CAR.mass + p.fuel).toFixed(0)} kg`], ['Damage', `${(p.damage * 100).toFixed(0)} %`],
        ['Slide / Yaw', `${p.slide.toFixed(2)} / ${p.yawRate.toFixed(2)} rad/s`], ['Penalty', `${p.penalty || 0} s`],
        ['Last / Best', `${p.lastLap ? formatTime(p.lastLap) : '–'} / ${isFinite(p.bestLap) ? formatTime(p.bestLap) : '–'}`],
        ['Race time', formatTime(Math.max(0, r.time))], ['Cheats', activeCheats().join(', ') || '–'],
      ];
      $('[data-adm-tele-live]').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
      $('[data-adm-tcount]').textContent = `${tele.length} samples (${TELE_HZ} Hz, last ${TELE_MAX / TELE_HZ} s)`;
    }
  }

  api.frameHooks.push(hook);
  const admin = {
    cheat, log, telemetry: tele, toggle, teleport, exportJson,
    dispose() {
      const i = api.frameHooks.indexOf(hook);
      if (i >= 0) api.frameHooks.splice(i, 1);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      cheat.timeScale = 1;
      panel.remove(); pauseBtn.remove();
    },
  };
  // the game's dispose() clears the container; drop our listeners with it
  const baseDispose = api.dispose;
  api.dispose = () => { admin.dispose(); baseDispose(); };
  api.admin = admin;
  return admin;
}
