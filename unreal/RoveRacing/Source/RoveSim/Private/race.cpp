#include "rove/race.h"

#include <algorithm>
#include <cmath>
#include <limits>

#include "rove/pit.h"
#include "rove/race_control.h"
#include "rove/rules.h"
#include "rove/detmath.h"

namespace rove {

namespace {
constexpr double STUCK_AI_RESPAWN = 3.5;
const Controls IDLE{};
const Controls RETIRED_CTL{0, 0, 0.7, false, false};

const Difficulty& findDifficulty(const std::string& id) {
  for (const auto& d : DIFFICULTIES) if (id == d.id) return d;
  return DIFFICULTIES[1];
}
}  // namespace

Race::Race(const Track& tr, const RaceSettings& s)
    : track(tr), settings(s), rand((s.seed ? s.seed : 1337u) + 99u) {
  useVehicle(track.vehicle);   // the circuit's vehicle class (formula / kart), as in race.js
  setTrackProfile(track.profile);
  ambient = track.profile.ambient;
  trial = s.mode == "trial";
  laps = trial ? std::numeric_limits<double>::infinity() : s.laps;
  cpLen = track.length / CHECKPOINT_COUNT;

  const Difficulty& diff = findDifficulty(s.difficulty);
  Rng rnd(s.seed ? s.seed : 1337u);
  const PhysicsModel model = s.physics == "arcade" ? PhysicsModel::Arcade : PhysicsModel::Sim;
  wearMult = trial ? 0 : wearMultiplier(s.wear, laps);
  const double fuel = trial ? PHYS.fuelReserve + 0.5 : laps * PHYS.fuelPerLap + PHYS.fuelReserve;
  auto setup = [&](Car& car, Compound c) {
    car.model = model;
    car.tyres = freshTyres(c, car.isPlayer ? 74 : 72);
    car.wearMult = wearMult;
    car.fuel = fuel;
    car.damageOn = s.damage;
    car.limitPit = true;
    for (const TeamPerf& tp : s.teamPerf) {
      if (tp.team != TEAMS[car.teamIndex].id) continue;
      car.pPower = tp.power ? tp.power : 1; car.pGrip = tp.grip ? tp.grip : 1; car.pBrake = tp.brake ? tp.brake : 1;
    }
    initPit(car);
  };

  int playerTeam = 0;
  for (int i = 0; i < (int)TEAMS.size(); i++) if (s.teamId == TEAMS[i].id) playerTeam = i;
  std::vector<int> aiTeams;
  for (int i = 0; i < (int)TEAMS.size(); i++) if (i != playerTeam) aiTeams.push_back(i);
  std::vector<int> slots;
  for (int k = 0; k < GRID_SIZE; k++) if (k != PLAYER_GRID_SLOT) slots.push_back(k);
  // weather first: the grid may start on rain tyres
  initWeather(*this, s.weather);
  const double wetStart = weather.wetAvg;
  auto rainStart = [&](Compound slick) { return wetStart > 0.65 ? Compound::Wet : wetStart > 0.28 ? Compound::Inter : slick; };

  if (!trial) {
    for (int i = 0; i < (int)slots.size(); i++) {
      const int slot = slots[i];
      const Driver& drv = DRIVERS[i % DRIVERS.size()];
      auto car = std::make_unique<Car>();
      car->id = "ai" + std::to_string(i); car->name = drv.name; car->code = drv.code; car->num = drv.num;
      car->teamIndex = aiTeams[i % aiTeams.size()]; car->isPlayer = false; car->slot = slot;
      const double skill = diff.skill + (3.5 - slot) * 0.004 + (rnd() - 0.5) * 2 * diff.spread;
      const double aggression = std::min(1.0, std::max(0.1, diff.aggression + (rnd() - 0.5) * 0.4));
      const double phase = rnd() * 6.28;
      car->ai = std::make_unique<AIDriver>(*car, track, skill, aggression, phase);
      setup(*car, rainStart(wearMult > 0 && rnd() < 0.4 ? Compound::Soft : Compound::Medium));
      cars.push_back(car.get());
      carStore.push_back(std::move(car));
    }
  }

  auto pl = std::make_unique<Car>();
  pl->id = "player"; pl->name = PLAYER_DRIVER.name; pl->code = PLAYER_DRIVER.code; pl->num = PLAYER_DRIVER.num;
  pl->teamIndex = playerTeam; pl->isPlayer = true; pl->slot = trial ? 0 : PLAYER_GRID_SLOT;
  pl->ai = std::make_unique<AIDriver>(*pl, track, 0.8, 0.3, 0);  // autopilot after finishing
  pl->assist = {s.tc, s.abs, s.stab};
  pl->manual = s.gearbox == "manual";
  pl->su = setupFactors(s.setup);
  pl->manualGear = 1;
  setup(*pl, compoundFromId(s.startTyre, rainStart(Compound::Medium)));
  pl->pit.plan = pl->tyres.compound == Compound::Medium ? Compound::Hard : Compound::Medium;
  player = pl.get();
  cars.push_back(pl.get());
  carStore.push_back(std::move(pl));

  std::stable_sort(cars.begin(), cars.end(), [](Car* a, Car* b) { return a->slot < b->slot; });
  for (Car* c : cars) placeOnGrid(*c);
  updatePositions();
  initRaceControl(*this);
  initRules(*this);
}

std::vector<Car*> Race::traffic() const {
  std::vector<Car*> t = cars;
  if (rc.scCar) t.push_back(rc.scCar.get());
  return t;
}

void Race::placeOnGrid(Car& car) {
  Track::GridSlot g = track.gridSlot(car.slot);
  car.place(g.x, g.z, g.heading, 0);
  car.hold = true;
  track.query(car.x, car.z, -1, car.q);
  car.hint = car.q.i;
  car.progress = g.s;
  car.prevS = car.q.s;
  car.lapsDone = 0; car.cpPassed = 0; car.finished = false; car.lapStart = 0;
  car.curSplits.clear(); car.bestSplits.clear();
}

void Race::start() {
  state = State::Racing;
  time = 0;
  for (Car* c : cars) { c->hold = false; c->lapStart = 0; }
}

std::vector<RaceEvent> Race::drainEvents() {
  std::vector<RaceEvent> e;
  e.swap(events);
  return e;
}

void Race::step(double dt, const Controls& playerCtl) {
  const bool racing = state == State::Racing;
  if (racing) time += dt;
  simTime += dt;
  const size_t evStart = events.size();
  const std::vector<Car*> traf = traffic();
  this->dt = dt;
  updateWeather(*this, dt);

  for (Car* car : cars) {
    if (car->recovered) continue;
    if (updatePit(*this, *car, dt)) { car->inPitCrew = true; continue; }
    car->inPitCrew = false;
    if (racing && !car->isPlayer) aiStrategy(*this, *car);
    Controls ctl;
    if (car->retired) ctl = RETIRED_CTL;
    else if (car->hold) ctl = car->isPlayer ? playerCtl : IDLE;
    else if (car->finished) ctl = car->ai->control(dt, traf, AIDriver::Mode::Cooldown);
    else if (car->isPlayer) ctl = playerCtl;
    else {
      ctl = car->ai->control(dt, traf, AIDriver::Mode::Race);
      if (aiControlHook) aiControlHook(*car, ctl);
    }
    stepCar(*car, dt, track, ctl, &events);
  }
  Car* sc = rc.scCar.get();
  if (sc) stepCar(*sc, dt, track, sc->ai->control(dt, traf, AIDriver::Mode::Race));
  std::vector<Car*> solid;
  for (Car* c : traf) if (!c->recovered) solid.push_back(c);
  for (Car* c : solid) if (!c->inPitCrew) { collideWalls(*c, track, events, rand); collideRocks(*c, track, events, rand); }
  for (size_t i = 0; i < solid.size(); i++)
    for (size_t j = i + 1; j < solid.size(); j++) collideCars(*solid[i], *solid[j], events, rand);
  for (Car* c : solid) if (!c->inPitCrew) collideWalls(*c, track, events, rand);
  if (sc) { track.query(sc->x, sc->z, sc->hint, sc->q); sc->hint = sc->q.i; }

  for (Car* c : cars) updateProgress(*c, dt);
  if (racing) { updateSlipstream(dt); updateStuck(dt); }
  updatePositions();
  handleIncidents(*this, events, evStart);
  updateRaceControl(*this, dt, playerCtl.drs);
  updateRules(*this, dt, evStart);
}

void Race::updateProgress(Car& car, double dt) {
  const double L = track.length;
  track.query(car.x, car.z, car.hint, car.q);
  car.hint = car.q.i;
  double d = car.q.s - car.prevS;
  if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
  car.prevProgress = car.progress;
  car.progress += d;
  car.prevS = car.q.s;
  if (state != State::Racing || car.hold) return;
  if (d > 0) car.fuel = std::max(0.0, car.fuel - (PHYS.fuelPerLap / L) * d);

  const int gates = car.progress > 0 ? (int)std::floor(car.progress / cpLen) : 0;
  while (car.cpPassed < gates) {
    car.cpPassed++;
    const double gateProg = car.cpPassed * cpLen;
    const double frac = (gateProg - car.prevProgress) / std::max(1e-6, car.progress - car.prevProgress);
    const double tCross = time - dt + dt * std::min(1.0, std::max(0.0, frac));
    const int idx = car.cpPassed % CHECKPOINT_COUNT;
    if (idx != 0) {
      const double split = tCross - car.lapStart;
      if ((int)car.curSplits.size() <= idx) car.curSplits.resize(idx + 1, -1);
      car.curSplits[idx] = split;
      RaceEvent e{RaceEvent::Type::Checkpoint};
      e.car = &car; e.index = idx; e.total = CHECKPOINT_COUNT; e.split = split;
      if ((int)car.bestSplits.size() > idx && car.bestSplits[idx] >= 0) { e.hasDelta = true; e.delta = split - car.bestSplits[idx]; }
      events.push_back(e);
    } else {
      const double lapTime = tCross - car.lapStart;
      car.lapsDone++;
      car.lapTimes.push_back(lapTime);
      car.lastLap = lapTime;
      car.lapStart = tCross;
      bool personalBest = false;
      const bool invalid = car.lapInvalid;  // track limits: lap time deleted
      car.lapInvalid = false;
      if (!invalid && lapTime < car.bestLap) { car.bestLap = lapTime; personalBest = true; car.bestSplits = car.curSplits; }
      car.curSplits.clear();
      bool fastest = false;
      if (!invalid && lapTime < bestLapTime) { bestLapTime = lapTime; bestLapCar = &car; fastest = true; }
      RaceEvent e{RaceEvent::Type::Lap};
      e.car = &car; e.lap = car.lapsDone; e.time = lapTime; e.personalBest = personalBest; e.fastest = fastest; e.invalid = invalid;
      events.push_back(e);
      if (car.lapsDone >= laps && !car.finished) {
        car.finished = true;
        car.finishTime = tCross;
        car.finishOrder = ++finishCount;
        RaceEvent f{RaceEvent::Type::Finish};
        f.car = &car; f.time = tCross; f.position = car.finishOrder;
        events.push_back(f);
        onFinish(*this, car);
      }
    }
  }
}

void Race::updatePositions() {
  order = cars;
  std::stable_sort(order.begin(), order.end(), [](Car* a, Car* b) {
    if (a->finished && b->finished) return a->finishTime < b->finishTime;
    if (a->finished != b->finished) return a->finished;
    if (a->retired != b->retired) return b->retired;
    return b->progress < a->progress;
  });
  for (size_t i = 0; i < order.size(); i++) {
    Car* c = order[i];
    c->pos = (int)i + 1;
    Car* ahead = i > 0 ? order[i - 1] : nullptr;
    c->gapAhead = ahead ? (ahead->finished && c->finished ? c->finishTime - ahead->finishTime
                                                          : std::max(0.0, ahead->progress - c->progress) / std::max(c->speed, 28.0))
                        : 0;
    c->gapLeader = i == 0 ? 0 : (order[0]->finished && c->finished ? c->finishTime - order[0]->finishTime
                                                                  : std::max(0.0, order[0]->progress - c->progress) / std::max(c->speed, 28.0));
  }
  for (size_t i = 0; i < order.size(); i++) order[i]->gapBehind = i + 1 < order.size() ? order[i + 1]->gapAhead : 0;
}

void Race::updateSlipstream(double dt) {
  const double L = track.length;
  for (Car* car : cars) {
    double best = 0;
    if (car->speed > 30) {
      for (Car* o : cars) {
        if (o == car || o->recovered) continue;
        double dso = o->q.s - car->q.s;
        if (dso > L / 2) dso -= L; else if (dso < -L / 2) dso += L;
        if (dso > 4 && dso < 30 && std::abs(o->q.d - car->q.d) < 2.6) best = std::max(best, 1 - (dso - 4) / 26);
      }
    }
    car->tow += (best - car->tow) * std::min(1.0, 5 * dt);
  }
}

void Race::updateStuck(double dt) {
  for (Car* car : cars) {
    if (car->finished || car->retired || car->inPitCrew || car->limiter) { car->stuckTimer = 0; continue; }
    const bool offRoad = car->surface == Surface::Grass || car->surface == Surface::Gravel;
    if (car->speed < 2.2 || (offRoad && car->speed < 5)) car->stuckTimer += dt; else car->stuckTimer = 0;
    if (!car->isPlayer && car->stuckTimer > STUCK_AI_RESPAWN) respawn(*car);
  }
}

void Race::respawn(Car& car) {
  const double L = track.length;
  const double oldS = car.q.s;
  double s = oldS;
  int tries = 0;
  TrackPoint p{};
  do {
    const int idx = (int)std::floor(std::fmod(std::fmod(s, L) + L, L) / (L / track.N)) % track.N;
    p = track.pointAt(s, track.line.off[idx] * 0.5);
    bool clear = true;
    for (Car* o : cars) {
      if (o == &car) continue;
      if (dhypot(o->x - p.x, o->z - p.z) < 7) { clear = false; break; }
    }
    if (clear) break;
    s -= 8; tries++;
  } while (tries < 8);
  car.place(p.x, p.z, p.heading, 10);
  track.query(car.x, car.z, -1, car.q);
  car.hint = car.q.i;
  double d = car.q.s - oldS;
  if (d > L / 2) d -= L; else if (d < -L / 2) d += L;
  car.progress += d;
  car.prevS = car.q.s;
  car.stuckTimer = 0;
  if (car.ai) { car.ai->extra = 0; car.ai->passSide = 0; }
  RaceEvent e{RaceEvent::Type::Respawn};
  e.car = &car;
  events.push_back(e);
}

void Race::finishAll(double maxSeconds) {
  // long enough for the whole distance: even a slow lap in the rain stays well below 200 s
  if (maxSeconds <= 0) maxSeconds = std::max(150.0, std::isfinite(laps) ? laps * 200 : 0.0);
  const double dt = 1.0 / 60;
  double t = 0;
  auto anyRunning = [&] { for (Car* c : cars) if (!c->finished && !c->retired) return true; return false; };
  while (t < maxSeconds && anyRunning()) { step(dt, IDLE); t += dt; }
  events.clear();
}

std::vector<RaceResult> Race::results() const {
  // classification: time penalties are added to the race time
  std::vector<Car*> ordered = order;
  std::stable_sort(ordered.begin(), ordered.end(), [&](Car* a, Car* b) {
    if (a->finished && b->finished) return (a->finishTime + a->penalty) < (b->finishTime + b->penalty);
    return std::find(order.begin(), order.end(), a) < std::find(order.begin(), order.end(), b);
  });
  std::vector<RaceResult> out;
  for (size_t i = 0; i < ordered.size(); i++) {
    Car* c = ordered[i];
    const int pts = c->finished && !trial && i < POINTS.size() ? POINTS[i] : 0;
    RaceResult r{c, (int)i + 1, c->finished, c->finished ? c->finishTime + c->penalty : std::numeric_limits<double>::infinity(),
                 0, c->bestLap, false, c->lapsDone, c->pit.stops, c->pit.history, c->retired, c->retireReason, c->penalty, pts};
    out.push_back(r);
  }
  if (!out.empty()) {
    const RaceResult& w = out[0];
    for (auto& r : out) { r.hasGap = r.finished && w.finished; r.gap = r.hasGap ? r.time - w.time : 0; }
  }
  return out;
}

}  // namespace rove
