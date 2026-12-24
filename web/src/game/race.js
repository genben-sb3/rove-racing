// Race logic: grid, laps, checkpoints, positions, results. No rendering here.
import { TEAMS, DRIVERS, PLAYER, DIFFICULTY, GRID_SIZE, PLAYER_GRID_SLOT, CHECKPOINT_COUNT, PHYS, useVehicle } from './config.js';
import { Car, stepCar, collideWalls, collideCars, collideRocks } from './physics.js';
import { AIDriver } from './ai.js';
import { mulberry32 } from './util.js';
import { freshTyres, wearMultiplier, COMPOUNDS, setTrackProfile } from './tyres.js';
import { initPit, updatePit, aiStrategy } from './pit.js';
import { initRaceControl, handleIncidents, updateRaceControl, trafficCars } from './raceControl.js';
import { initRules, updateRules, onFinish, POINTS } from './rules.js';
import { initWeather, updateWeather } from './weather.js';
import { setupFactors } from './setup.js';
import { dhypot } from './detmath.js';

const STUCK_AI_RESPAWN = 3.5;

export class Race {
  constructor(track, settings) {
    this.track = track;
    this.settings = settings;
    useVehicle(track.vehicle);   // the circuit's vehicle class (formula / kart), as in C++
    if (track.profile) setTrackProfile(track.profile);   // tyre nomination + abrasion of this circuit (as in C++)
    this.ambient = track.profile && track.profile.ambient != null ? track.profile.ambient : 32;
    this.trial = settings.mode === 'trial';   // time trial: player alone, endless laps
    this.laps = this.trial ? Infinity : settings.laps;
    this.state = 'grid';        // grid | racing
    this.time = 0;
    this.events = [];
    this.finishCount = 0;
    this.bestLap = { time: Infinity, car: null };
    this.cpLen = track.length / CHECKPOINT_COUNT;
    this.simTime = 0;

    const diff = DIFFICULTY[settings.difficulty] || DIFFICULTY.normal;
    const rand = mulberry32(settings.seed || 1337);
    this.rand = mulberry32((settings.seed || 1337) + 99);
    // realism settings
    const model = settings.physics === 'arcade' ? 'arcade' : 'sim';
    this.wearMult = this.trial ? 0 : wearMultiplier(settings.wear || 'race', this.laps);
    const fuel = this.trial ? PHYS.fuelReserve + 0.5 : this.laps * PHYS.fuelPerLap + PHYS.fuelReserve;
    const damageOn = settings.damage !== false;
    const setup = (car, compound) => {
      car.model = model;
      car.tyres = freshTyres(compound, car.human ? 74 : 72);
      car.wearMult = this.wearMult;
      car.fuel = fuel;
      car.damageOn = damageOn;
      car.limitPit = true;
      // career: the team's car development (engine, chassis, brakes) as factors on the baseline car
      const tp = settings.teamPerf && settings.teamPerf[car.team.id];
      if (tp) { car.pPower = tp.power || 1; car.pGrip = tp.grip || 1; car.pBrake = tp.brake || 1; }
      initPit(car);
    };
    // human drivers: one (single player, id 'player') or several (multiplayer: settings.humans, each with
    // { id, name, code, num, teamId, slot, tc, abs, stab, gearbox, startTyre }; settings.localId = this client)
    const humans = settings.humans && settings.humans.length
      ? settings.humans
      : [{ id: 'player', name: settings.playerName || PLAYER.name, code: settings.playerCode || PLAYER.code, num: settings.playerNum || PLAYER.num, teamId: settings.teamId, slot: this.trial ? 0 : PLAYER_GRID_SLOT,
        tc: settings.tc, abs: settings.abs, stab: settings.stab, gearbox: settings.gearbox, startTyre: settings.startTyre, setup: settings.setup, skin: settings.skin }];
    const humanTeams = humans.map((h) => TEAMS.find((t) => t.id === h.teamId) || TEAMS[0]);
    const freeTeams = TEAMS.filter((t) => !humanTeams.includes(t));
    const aiTeams = freeTeams.length ? freeTeams : TEAMS;

    // weather first: the grid may start on rain tyres
    this.weather = initWeather(this, settings.weather || 'dry');
    const wetStart = this.weather.wetAvg;
    const rainStart = (slick) => (wetStart > 0.65 ? 'wet' : wetStart > 0.28 ? 'inter' : slick);

    this.cars = [];
    this.drivers = [];
    const slots = [];
    const humanSlots = new Set(humans.map((h) => h.slot));
    for (let k = 0; k < GRID_SIZE; k++) if (!humanSlots.has(k)) slots.push(k);

    // AI
    if (!this.trial) slots.forEach((slot, i) => {
      const drv = DRIVERS[i % DRIVERS.length];
      const car = new Car({
        id: `ai${i}`, name: drv.name, code: drv.code, num: drv.num,
        team: aiTeams[i % aiTeams.length], isPlayer: false, slot,
      });
      // career: settings.aiPace gives each team's drivers a little more or less pace (no rand() drawn)
      const skill = diff.skill + (3.5 - slot) * 0.004 + (rand() - 0.5) * 2 * diff.spread + ((settings.aiPace && settings.aiPace[car.team.id]) || 0);
      const aggression = Math.min(1, Math.max(0.1, diff.aggression + (rand() - 0.5) * 0.4));
      const ai = new AIDriver(car, track, { skill, aggression, phase: rand() * 6.28 });
      car.ai = ai;
      setup(car, rainStart(this.wearMult > 0 && rand() < 0.4 ? 'soft' : 'medium'));
      this.cars.push(car);
    });

    // Humans. `isPlayer` marks the car this client views and drives (camera, HUD, sound); the simulation
    // itself only looks at `human`, so every client of a multiplayer race computes the same thing.
    const localId = settings.localId || humans[0].id;
    this.humans = [];
    humans.forEach((h, k) => {
      const car = new Car({
        id: h.id, name: h.name || PLAYER.name, code: h.code || PLAYER.code, num: h.num || PLAYER.num,
        team: humanTeams[k], isPlayer: h.id === localId, slot: h.slot,
      });
      car.human = true;
      car.ai = new AIDriver(car, track, { skill: 0.8, aggression: 0.3 }); // autopilot after finishing / disconnect
      car.assist = { tc: h.tc !== false, abs: h.abs !== false, stab: h.stab !== false };
      car.manual = h.gearbox === 'manual';
      car.manualGear = 1;
      car.su = setupFactors(h.setup);
      car.skin = h.skin || null;          // paint job: visual only, the simulation ignores it
      setup(car, COMPOUNDS[h.startTyre] ? h.startTyre : rainStart('medium'));
      car.pit.plan = car.tyres.compound === 'medium' ? 'hard' : 'medium';
      this.cars.push(car);
      this.humans.push(car);
      if (car.isPlayer) this.player = car;
    });

    // qualifying result: settings.gridOrder lists car ids from pole backwards (cars not listed keep their place)
    if (settings.gridOrder && settings.gridOrder.length) {
      const order = settings.gridOrder.filter((id) => this.cars.some((c) => c.id === id));
      const rest = this.cars.filter((c) => !order.includes(c.id)).sort((a, b) => a.slot - b.slot);
      [...order.map((id) => this.cars.find((c) => c.id === id)), ...rest].forEach((c, k) => { c.slot = k; });
    }
    this.cars.sort((a, b) => a.slot - b.slot);
    this.cars.forEach((c) => this.placeOnGrid(c));
    this.updatePositions();
    initRaceControl(this);
    initRules(this);
  }

  placeOnGrid(car) {
    const g = this.track.gridSlot(car.slot);
    car.place(g.x, g.z, g.heading, 0);
    car.hold = true;
    car.q = this.track.query(car.x, car.z, -1, car.q);
    car.hint = car.q.i;
    car.progress = g.s;
    car.prevS = car.q.s;
    car.lapsDone = 0; car.cpPassed = 0; car.finished = false; car.lapStart = 0;
    car.curSplits = []; car.bestSplits = null;
  }

  start() {
    this.state = 'racing';
    this.time = 0;
    this.cars.forEach((c) => { c.hold = false; c.lapStart = 0; });
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * Advance the simulation by dt. controls: the Control State of the (single) human driver, or
   * { byId: { carId: ctl } } for several humans; a human without input keeps idling.
   * A human car flagged `autopilot` (finished, or disconnected in multiplayer) is driven by its AI.
   */
  step(dt, controls) {
    const byId = controls && controls.byId;
    const ctlOf = (car) => (byId ? byId[car.id] || IDLE : controls || IDLE);
    const { cars, track } = this;
    const racing = this.state === 'racing';
    if (racing) this.time += dt;
    this.simTime += dt;
    const evStart = this.events.length;
    const traffic = trafficCars(this);
    const rand = this.rand;
    this.dt = dt;
    updateWeather(this, dt);

    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.recovered) continue;
      if (updatePit(this, car, dt)) { car.inPitCrew = true; continue; }
      car.inPitCrew = false;
      if (racing && (!car.human || car.autopilot)) aiStrategy(this, car);
      let ctl;
      if (car.retired) ctl = RETIRED;
      else if (car.hold) ctl = car.human ? ctlOf(car) : IDLE;
      else if (car.finished) ctl = car.ai.control(dt, traffic, 'cooldown');
      else if (car.human && !car.autopilot) ctl = ctlOf(car);
      else ctl = car.ai.control(dt, traffic, 'race');
      stepCar(car, dt, track, ctl, this.events);
    }
    const sc = this.rc.sc && this.rc.sc.car;
    if (sc) stepCar(sc, dt, track, sc.ai.control(dt, traffic, 'race'));
    const solid = traffic.filter((c) => !c.recovered);
    for (const c of solid) if (!c.inPitCrew) { collideWalls(c, track, this.events, rand); collideRocks(c, track, this.events, rand); }
    for (let i = 0; i < solid.length; i++) {
      for (let j = i + 1; j < solid.length; j++) collideCars(solid[i], solid[j], this.events, rand);
    }
    for (const c of solid) if (!c.inPitCrew) collideWalls(c, track, this.events, rand);
    if (sc) { track.query(sc.x, sc.z, sc.hint, sc.q); sc.hint = sc.q.i; }

    for (let i = 0; i < cars.length; i++) this.updateProgress(cars[i], dt);
    if (racing) {
      this.updateSlipstream(dt);
      this.updateStuck(dt);
    }
    this.updatePositions();
    handleIncidents(this, this.events.slice(evStart));
    updateRaceControl(this, dt, (car) => !!(car.autopilot ? Math.abs(car.steer) < 0.25 : ctlOf(car).drs));
    updateRules(this, dt, evStart);
  }

  updateProgress(car, dt) {
    const track = this.track, L = track.length;
    const q = track.query(car.x, car.z, car.hint, car.q);
    car.q = q; car.hint = q.i;
    let d = q.s - car.prevS;
    if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
    car.prevProgress = car.progress;
    car.progress += d;
    car.prevS = q.s;
    if (this.state !== 'racing' || car.hold) return;
    if (d > 0) car.fuel = Math.max(0, car.fuel - (PHYS.fuelPerLap / L) * d);

    // checkpoints (gates every L / CHECKPOINT_COUNT, gate 0 = start/finish line)
    const gates = car.progress > 0 ? Math.floor(car.progress / this.cpLen) : 0;
    while (car.cpPassed < gates) {
      car.cpPassed++;
      const gateProg = car.cpPassed * this.cpLen;
      const frac = (gateProg - car.prevProgress) / Math.max(1e-6, car.progress - car.prevProgress);
      const tCross = this.time - dt + dt * Math.min(1, Math.max(0, frac));
      const idx = car.cpPassed % CHECKPOINT_COUNT;
      if (idx !== 0) {
        const split = tCross - car.lapStart;
        car.curSplits[idx] = split;
        const delta = car.bestSplits && car.bestSplits[idx] != null ? split - car.bestSplits[idx] : null;
        this.events.push({ type: 'checkpoint', car, index: idx, total: CHECKPOINT_COUNT, split, delta });
      } else {
        // crossing the line: lap complete (all gates were passed in order)
        const lapTime = tCross - car.lapStart;
        car.lapsDone++;
        car.lapTimes.push(lapTime);
        car.lastLap = lapTime;
        car.lapStart = tCross;
        let personalBest = false;
        const invalid = !!car.lapInvalid;   // track limits: lap time deleted
        car.lapInvalid = false;
        if (!invalid && lapTime < car.bestLap) {
          car.bestLap = lapTime; personalBest = true;
          car.bestSplits = car.curSplits.slice();
        }
        car.curSplits = [];
        let fastest = false;
        if (!invalid && lapTime < this.bestLap.time) { this.bestLap = { time: lapTime, car }; fastest = true; }
        this.events.push({ type: 'lap', car, lap: car.lapsDone, time: lapTime, personalBest, fastest, invalid });
        if (car.lapsDone >= this.laps && !car.finished) {
          car.finished = true;
          car.finishTime = tCross;
          car.finishOrder = ++this.finishCount;
          this.events.push({ type: 'finish', car, time: tCross, position: car.finishOrder });
          onFinish(this, car);
        }
      }
    }
  }

  updatePositions() {
    const order = this.cars.slice().sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (a.retired !== b.retired) return a.retired ? 1 : -1;
      return b.progress - a.progress;
    });
    this.order = order;
    for (let i = 0; i < order.length; i++) {
      const c = order[i];
      c.pos = i + 1;
      const ahead = order[i - 1];
      c.gapAhead = ahead ? (ahead.finished && c.finished ? c.finishTime - ahead.finishTime : Math.max(0, ahead.progress - c.progress) / Math.max(c.speed, 28)) : 0;
      c.gapLeader = i === 0 ? 0 : (order[0].finished && c.finished ? c.finishTime - order[0].finishTime : Math.max(0, order[0].progress - c.progress) / Math.max(c.speed, 28));
    }
    for (let i = 0; i < order.length; i++) {
      const behind = order[i + 1];
      order[i].gapBehind = behind ? behind.gapAhead : 0;
    }
  }

  updateSlipstream(dt) {
    const L = this.track.length;
    for (const car of this.cars) {
      let best = 0;
      if (car.speed > 30) {
        for (const o of this.cars) {
          if (o === car || o.recovered) continue;
          let dso = o.q.s - car.q.s;
          if (dso > L / 2) dso -= L; else if (dso < -L / 2) dso += L;
          if (dso > 4 && dso < 30 && Math.abs(o.q.d - car.q.d) < 2.6) best = Math.max(best, 1 - (dso - 4) / 26);
        }
      }
      car.tow += (best - car.tow) * Math.min(1, 5 * dt);
    }
  }

  updateStuck(dt) {
    for (const car of this.cars) {
      if (car.finished || car.retired || car.inPitCrew || car.limiter) { car.stuckTimer = 0; continue; }
      const offRoad = car.surface === 'grass' || car.surface === 'gravel';
      if (car.speed < 2.2 || (offRoad && car.speed < 5)) car.stuckTimer += dt; else car.stuckTimer = 0;
      if ((!car.human || car.autopilot) && car.stuckTimer > STUCK_AI_RESPAWN) this.respawn(car);
    }
  }

  /** Put a car back on the racing surface, facing along the track. */
  /** May this driver ask to be put back on track? Not in the pit lane: that would skip the rest of it. */
  canReset(car) {
    return this.state === 'racing' && !car.finished && !car.retired && !(car.pit && car.pit.state !== 'none') && !this.track.inPitLane(car.q);
  }

  respawn(car) {
    const { track, cars } = this;
    const L = track.length;
    const oldS = car.q.s;
    let s = oldS;
    let tries = 0, p;
    do {
      p = track.pointAt(s, track.line.off[Math.floor(((s % L + L) % L) / (L / track.N)) % track.N] * 0.5);
      let clear = true;
      for (const o of cars) {
        if (o === car) continue;
        if (dhypot(o.x - p.x, o.z - p.z) < 7) { clear = false; break; }
      }
      if (clear) break;
      s -= 8; tries++;
    } while (tries < 8);
    car.place(p.x, p.z, p.heading, 10);
    car.q = track.query(car.x, car.z, -1, car.q);
    car.hint = car.q.i;
    let d = car.q.s - oldS;
    if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
    car.progress += d;
    car.prevS = car.q.s;
    car.stuckTimer = 0;
    car.ai && (car.ai.extra = 0, car.ai.passSide = 0);
    this.events.push({ type: 'respawn', car });
  }

  /** Longest time the rest of the race may take: even a slow lap in the rain stays well below 200 s. */
  finishCap() { return Math.max(150, isFinite(this.laps) ? this.laps * 200 : 0); }

  /** finishAll in slices, so a long rest of the race does not freeze the game. Returns true when done. */
  finishSome(ms) {
    const end = performance.now() + ms, idle = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.ffTime = this.ffTime || 0;
    while (this.ffTime < this.finishCap() && this.cars.some((c) => !c.finished && !c.retired)) {
      if (performance.now() > end) return false;
      this.step(1 / 60, idle); this.ffTime += 1 / 60; this.events.length = 0;
    }
    return true;
  }

  /** Quickly simulate until every car has finished (used when the player is done). */
  finishAll(maxSeconds = this.finishCap(), dt = 1 / 60) {
    let t = 0;
    const idle = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    while (t < maxSeconds && this.cars.some((c) => !c.finished && !c.retired)) {
      this.step(dt, idle);
      t += dt;
    }
    this.events.length = 0;
  }

  results() {
    // classification: time penalties are added to the race time
    const ordered = this.order.slice().sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime + a.penalty) - (b.finishTime + b.penalty);
      return this.order.indexOf(a) - this.order.indexOf(b);
    });
    const out = ordered.map((car, i) => ({
      car,
      pos: i + 1,
      finished: car.finished,
      time: car.finished ? car.finishTime + car.penalty : Infinity,
      penalty: car.penalty || 0,
      points: car.finished && !this.trial ? POINTS[i] || 0 : 0,
      bestLap: car.bestLap,
      laps: car.lapsDone,
      retired: !!car.retired,
      reason: car.retireReason || '',
      stops: car.pit ? car.pit.stops : 0,
      tyres: car.pit ? car.pit.history.slice() : [],
    }));
    const winner = out[0];
    out.forEach((r) => { r.gap = r.finished && winner.finished ? r.time - winner.time : null; });
    return out;
  }
}

const IDLE = { steer: 0, throttle: 0, brake: 0, handbrake: false };
const RETIRED = { steer: 0, throttle: 0, brake: 0.7, handbrake: false };

export { CHECKPOINT_COUNT };
