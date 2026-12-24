#include "rove/race_control.h"

#include <algorithm>
#include <cmath>

#include "rove/ai.h"
#include "rove/pit.h"
#include "rove/race.h"
#include "rove/detmath.h"

namespace rove {

RaceControl::RaceControl() = default;
RaceControl::~RaceControl() = default;
RaceControl::RaceControl(RaceControl&&) noexcept = default;
RaceControl& RaceControl::operator=(RaceControl&&) noexcept = default;

namespace {
constexpr double DRS_GAP = 1.0;
constexpr int SECTORS = CHECKPOINT_COUNT;
constexpr double INF_CAP = 1e300;

void say(RaceControl& rc, const std::string& text, const char* kind) { rc.messages.push_back({text, kind}); }
double wrapDs(double ds, double L) { return ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds; }

void spawnDebris(Race& race, const RaceEvent& e) {
  RaceControl& rc = race.rc;
  const bool wheel = e.part.rfind("wheel", 0) == 0;
  const double k = wheel ? 0.75 : 0.45;
  const double side = (race.rand() - 0.5) * (wheel ? 10 : 6);
  const double fx = dsin(e.car->heading), fz = dcos(e.car->heading);
  Debris d;
  d.id = rc.nextDebrisId++;
  d.part = e.part; d.car = e.car; d.teamIndex = e.car->teamIndex;
  d.x = e.x; d.z = e.z;
  d.vx = e.vx * k - fz * side; d.vz = e.vz * k + fx * side;
  d.rot = e.car->heading;
  d.spin = (race.rand() - 0.5) * 14;
  rc.debris.push_back(d);
}

void deploySafetyCar(Race& race) {
  RaceControl& rc = race.rc;
  const Track& track = race.track;
  rc.vsc = false; rc.vscEnding = false;
  Car* leader = nullptr;
  for (Car* c : race.order) if (!c->retired && !c->finished) { leader = c; break; }
  if (!leader) leader = race.order[0];
  const double s = leader->q.s + 140;
  const int i = (int)std::floor(std::fmod(std::fmod(s, track.length) + track.length, track.length) / (track.length / track.N)) % track.N;
  const TrackPoint p = track.pointAt(s, track.line.off[i]);
  auto car = std::make_unique<Car>();
  car->id = "safety"; car->name = "Safety Car"; car->code = "SC"; car->num = 0;
  car->teamIndex = -1; car->isPlayer = false; car->slot = 99; car->isSafetyCar = true;
  car->place(p.x, p.z, p.heading, std::max(20.0, leader->speed * 0.7));
  car->model = race.cars[0]->model;
  car->damageOn = false;
  track.query(car->x, car->z, -1, car->q);
  car->hint = car->q.i;
  car->ai = std::make_unique<AIDriver>(*car, track, 0.66, 0.2, 0);
  car->ai->time = 10;
  initPit(*car);
  rc.scCar = std::move(car);
  rc.scIn = false;
  rc.scClearAt = race.time + 50;
  say(rc, "SAFETY CAR DEPLOYED", "sc");
}

void clearIncidents(Race& race) {
  for (Car* c : race.cars) if (c->retired && !c->recovered) { c->recovered = true; c->vx = c->vz = 0; }
  race.rc.debris.clear();
}
}  // namespace

int sectorOf(const Race& race, double s) {
  const double L = race.track.length;
  return (int)std::floor(std::fmod(std::fmod(s, L) + L, L) / race.cpLen) % SECTORS;
}

void initRaceControl(Race& race) {
  race.rc = RaceControl();
  for (Car* c : race.cars) {
    c->drsEligible[0] = c->drsEligible[1] = false;
    c->drsAvail = false; c->prevU = c->q.u; c->noPass = false; c->yellowHere = false;
  }
}

void handleIncidents(Race& race, const std::vector<RaceEvent>& events, size_t from) {
  RaceControl& rc = race.rc;
  for (size_t n = from; n < events.size(); n++) {
    const RaceEvent e = events[n];
    if (e.type == RaceEvent::Type::Part) spawnDebris(race, e);
    if (e.type == RaceEvent::Type::Retire && race.state == Race::State::Racing) {
      Car* car = e.car;
      if (car->limiter || car->inPitCrew) continue;
      const Car* leader = race.order.empty() ? nullptr : race.order[0];
      const double lapsLeft = race.laps - (leader ? leader->lapsDone : 0);
      if (rc.scCar || lapsLeft <= 1) continue;
      const int parts = car->dmg.lostCount();
      if (parts >= 2 || rc.debris.size() >= 3) deploySafetyCar(race);
      else if (!rc.vsc) { rc.vsc = true; rc.vscEnding = false; rc.vscClearAt = race.time + 24; say(rc, "VIRTUAL SAFETY CAR", "vsc"); }
      else rc.vscClearAt = std::max(rc.vscClearAt, race.time + 18);
    }
  }
}

double gapToCarAhead(const Race& race, const Car& car) {
  const double L = race.track.length;
  double best = 1e300;
  for (const Car* o : race.cars) {
    if (o == &car || o->retired || o->recovered || o->inPitCrew) continue;
    const double ds = wrapDs(o->q.s - car.q.s, L);
    if (ds > 0 && ds < best) best = ds;
  }
  return best / std::max(car.speed, 10.0);
}

void updateRaceControl(Race& race, double dt, bool playerDrs) {
  RaceControl& rc = race.rc;
  const Track& track = race.track;

  // ---- debris slides to a stop and can puncture tyres
  for (Debris& d : rc.debris) {
    d.age += dt;
    const double sp = dhypot(d.vx, d.vz);
    if (sp > 0) {
      const double dec = std::min(sp, 7 * dt);
      d.vx -= (d.vx / sp) * dec; d.vz -= (d.vz / sp) * dec;
      d.x += d.vx * dt; d.z += d.vz * dt;
      d.rot += d.spin * dt; d.spin /= 1 + 2 * dt;  // decay without exp(): bit-identical in JS and C++
    }
    for (Car* c : race.cars) {
      if (c->retired || c->recovered || c->speed < 12 || std::find(d.hit.begin(), d.hit.end(), c) != d.hit.end()) continue;
      if (dhypot(c->x - d.x, c->z - d.z) > 1.4) continue;
      d.hit.push_back(c);
      if (c->damageOn && race.rand() < 0.14) {
        const int w = (int)std::floor(race.rand() * 4);
        if (!(c->dmg.punct[w] != 0)) {
          c->dmg.punct[w] = 0.05;
          RaceEvent e{RaceEvent::Type::Puncture};
          e.car = c; e.wheel = w;
          race.events.push_back(e);
        }
      }
    }
  }

  // marshals sweep up a piece after a while (the sector would stay yellow until the end of the race)
  rc.debris.erase(std::remove_if(rc.debris.begin(), rc.debris.end(), [](const Debris& d) { return d.age > 25; }), rc.debris.end());

  // ---- yellow flags
  std::array<bool, SECTORS> incident{};
  for (const Car* c : race.cars) {
    if (c->recovered || c->finished || c->inPitCrew || c->limiter || c->hold) continue;
    const bool onTrack = std::abs(c->q.d) < std::max(c->q.barL, c->q.barR);
    if ((c->retired && onTrack) || (c->stuckTimer > 1 && c->speed < 6)) incident[sectorOf(race, c->q.s)] = true;
  }
  for (const Debris& d : rc.debris) {
    const TrackQuery q = track.query(d.x, d.z, -1);
    if (std::abs(q.d) < q.hw + 2) incident[sectorOf(race, q.s)] = true;
  }
  for (int k = 0; k < SECTORS; k++) {
    const bool was = rc.yellow[k] > 0;
    rc.yellow[k] = incident[k] ? 4 : std::max(0.0, rc.yellow[k] - dt);
    if (!was && rc.yellow[k] > 0 && race.state == Race::State::Racing) say(rc, "YELLOW FLAG  -  SECTOR " + std::to_string(k + 1), "yellow");
  }

  // ---- virtual safety car
  if (rc.vsc && race.time > rc.vscClearAt) {
    if (!rc.vscEnding) { rc.vscEnding = true; rc.vscClearAt = race.time + 4; say(rc, "VSC ENDING", "vsc"); }
    else { rc.vsc = false; rc.vscEnding = false; clearIncidents(race); say(rc, "GREEN FLAG", "green"); }
  }

  // ---- safety car
  if (rc.scCar) {
    Car& sc = *rc.scCar;
    const double scK = std::min(1.0, track.length / 3000);  // short circuits (kart): the window before the pit entry shrinks
    if (!rc.scIn && race.time > rc.scClearAt && sc.q.u > -1500 * scK && sc.q.u < -700 * scK) {
      rc.scIn = true; sc.pit.want = true;
      clearIncidents(race);
      say(rc, "SAFETY CAR IN THIS LAP", "sc");
    }
    if (rc.scIn && track.inPitLane(sc.q)) {
      rc.scCar.reset();
      rc.scIn = false;
      rc.drsFromLap = std::max(rc.drsFromLap, (race.order.empty() ? 0 : race.order[0]->lapsDone) + 2);
      say(rc, "GREEN FLAG  -  RACE RESUMES", "green");
    }
  }

  // ---- caps + overtaking rules
  const bool neutral = rc.vsc || rc.scCar != nullptr;
  for (Car* c : race.cars) {
    const int sector = sectorOf(race, c->q.s);
    c->yellowHere = rc.yellow[sector] > 0;
    c->noPass = neutral || c->yellowHere;
    if (rc.vsc && !c->finished) {
      const int i = c->q.i >= 0 ? c->q.i : 0;
      c->speedCap = std::max(16.0, track.line.speed[i] * 0.6);
    } else {
      c->speedCap = INF_CAP;
    }
  }

  // ---- DRS
  const Car* leader = race.order.empty() ? nullptr : race.order[0];
  rc.drsEnabled = race.state == Race::State::Racing && !race.trial && !neutral && leader && leader->lapsDone >= rc.drsFromLap;
  for (Car* c : race.cars) {
    const double u = c->q.u, pu = c->prevU;
    c->prevU = u;
    if (c->retired || c->recovered) { c->drsOpen = false; c->drsAvail = false; continue; }
    const std::vector<DrsZone>& DRS_ZONES = track.drsZones;
    for (int k = 0; k < (int)DRS_ZONES.size(); k++) {
      const DrsZone& z = DRS_ZONES[k];
      if (pu < z.det && u >= z.det && u - pu < 50) c->drsEligible[k] = gapToCarAhead(race, *c) < DRS_GAP;
    }
    int zi = -1;
    for (int k = 0; k < (int)DRS_ZONES.size(); k++) if (u >= DRS_ZONES[k].a && u <= DRS_ZONES[k].b) { zi = k; break; }
    c->drsAvail = rc.drsEnabled && zi >= 0 && c->drsEligible[zi] && !c->yellowHere && !c->limiter;
    if (!c->drsAvail || c->brake > 0.05) c->drsOpen = false;
    else if (c->isPlayer ? playerDrs : std::abs(c->steer) < 0.25) c->drsOpen = true;
  }
}

}  // namespace rove
