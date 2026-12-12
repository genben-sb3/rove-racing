#include "rove/rules.h"

#include <algorithm>
#include <cmath>
#include <set>

#include "rove/race.h"

namespace rove {

namespace {
constexpr double TL_MARGIN = 1.8;   // clearly off: centre a car width beyond the line
constexpr double MANDATORY_PENALTY = 30;
constexpr double COLLISION_MIN = 4;        // m/s closing speed: softer contacts are racing incidents
constexpr double COLLISION_BLAME = 1.5;    // m/s: the culprit must have closed in clearly faster than the victim
constexpr double COLLISION_BIG = 10;       // m/s: from here on the penalty doubles
constexpr double COLLISION_COOLDOWN = 3;   // s: one crash = one penalty, however many contacts it produces
constexpr double TROUBLE_MEMORY = 2;       // s: a car counts as in trouble this long after its last slide / excursion
double wrapDs(double ds, double L) { return ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds; }

void penalise(Race& race, Car& car, double seconds, const char* reason) {
  car.penalty += seconds;
  RaceEvent e{RaceEvent::Type::Penalty};
  e.car = &car; e.seconds = seconds; e.reason = reason;
  race.events.push_back(e);
}

bool troubleNow(const Car& o) {
  const TrackQuery& q = o.q;
  if (o.limiter || o.inPitCrew || o.hold) return false;      // the pit lane is beside the track, not off it
  const bool offTrack = std::abs(q.d) > q.hw && !(q.pit && q.d > 0);
  return o.retired || o.recovered || offTrack
    || o.surface == Surface::Grass || o.surface == Surface::Gravel
    || std::abs(o.vl) > 6 || std::abs(o.yawRate) > 1.8 || o.stuckTimer > 0.5;
}
}  // namespace

bool inTrouble(const Car& o) { return o.troubleTimer > 0 || troubleNow(o); }

int compoundsUsed(const Car& car) {
  std::set<int> s;
  for (Compound c : car.pit.history) if (!isRainTyre(c)) s.insert((int)c);
  return (int)s.size();
}
bool usedRainTyres(const Car& car) {
  for (Compound c : car.pit.history) if (isRainTyre(c)) return true;
  return false;
}

void initRules(Race& race) {
  race.rules.mandatoryCompounds = PHYS.twoCompounds && !race.trial && race.wearMult > 0 && race.laps >= 2 && !(race.weather.mode == "wet" || race.weather.mode == "rain");
  for (Car* c : race.cars) {
    c->penalty = 0; c->tlCount = 0; c->tlOut = false; c->lapInvalid = false; c->blue = false;
    c->giveBack.clear(); c->noPenaltyUntil = 0; c->troubleTimer = 0;
  }
}

void updateRules(Race& race, double dt, size_t evStart) {
  // a car stays "in trouble" for a moment after it stopped sliding: it may still be gathering itself up
  for (Car* c : race.cars) c->troubleTimer = troubleNow(*c) ? TROUBLE_MEMORY : std::max(0.0, c->troubleTimer - dt);
  if (race.state != Race::State::Racing) return;
  const double L = race.track.length;
  Car* player = race.player;
  for (Car* c : race.cars) {
    if (c->finished || c->retired || c->recovered || c->hold) { c->blue = false; continue; }
    const TrackQuery& q = c->q;
    const bool pitSide = q.pit && q.d > 0;
    const bool out = !pitSide && !c->limiter && !c->inPitCrew && std::abs(q.d) > q.hw + TL_MARGIN;
    if (out && !c->tlOut && c->speed > 20) {
      c->tlCount++;
      c->lapInvalid = true;
      if (c->tlCount <= TL_FREE) {
        RaceEvent e{RaceEvent::Type::TrackLimits};
        e.car = c; e.count = c->tlCount; e.warning = true;
        race.events.push_back(e);
      } else if ((c->tlCount - TL_FREE - 1) % 3 == 0) {
        penalise(race, *c, 5, "Track limits");
      } else {
        RaceEvent e{RaceEvent::Type::TrackLimits};
        e.car = c; e.count = c->tlCount; e.warning = false;
        race.events.push_back(e);
      }
    }
    if (std::abs(q.d) < q.hw) c->tlOut = false; else if (out) c->tlOut = true;

    c->blue = false;
    for (const Car* o : race.cars) {
      if (o == c || o->retired || o->recovered || o->finished) continue;
      if (o->progress - c->progress < L * 0.6) continue;
      const double behind = wrapDs(c->q.s - o->q.s, L);
      if (behind > 0 && behind < 70) { c->blue = true; break; }
    }
  }

  // ---- causing a collision: the car that drove into the other one is punished (any car, AI included)
  const size_t n = race.events.size();
  for (size_t i = evStart; i < n; i++) {
    const RaceEvent e = race.events[i];   // copy: penalise() may grow the vector
    if (e.type != RaceEvent::Type::CarHit || !e.culprit || e.strength < COLLISION_MIN || e.blame < COLLISION_BLAME) continue;
    Car* c = e.culprit;
    const Car* v = c == e.car ? e.other : e.car;
    if (c->isSafetyCar || c->finished || c->retired || c->hold || race.time < c->noPenaltyUntil) continue;
    if (v->hold || v->speed < 8 || inTrouble(*v)) continue;   // hitting a spinning / stranded car is a racing incident
    c->noPenaltyUntil = race.time + COLLISION_COOLDOWN;
    penalise(race, *c, e.strength >= COLLISION_BIG ? 10 : 5, "Causing a collision");
  }

  // ---- no overtaking under yellow / VSC / safety car (player; the AI never passes a healthy car there)
  if (player && !player->finished && !player->retired) {
    // places gained illegally: handed back in time -> no further action, otherwise 5 s
    for (int i = (int)player->giveBack.size() - 1; i >= 0; i--) {
      const GiveBack g = player->giveBack[i];
      const Car* o = g.car;
      const bool returned = player->progress < o->progress || o->retired || o->recovered || o->inPitCrew || o->limiter || o->finished;
      if (returned) {
        player->giveBack.erase(player->giveBack.begin() + i);
        RaceEvent e{RaceEvent::Type::PlaceReturned};
        e.car = player; e.other = g.car;
        race.events.push_back(e);
      } else if (race.time >= g.deadline) {
        player->giveBack.erase(player->giveBack.begin() + i);
        penalise(race, *player, 5, g.reason);
      }
    }
    if (player->noPass && !player->inPitCrew && !player->limiter) {
      for (Car* o : race.cars) {
        if (o == player || o->retired || o->recovered || o->inPitCrew || o->limiter || o->finished) continue;
        if (o->speed < 8 || o->speed < player->speed * 0.5 || inTrouble(*o)) continue;   // passing a car in trouble is fine
        if (player->prevProgress <= o->prevProgress && player->progress > o->progress && player->progress - o->progress < 30) {
          bool pending = false;
          for (const GiveBack& g : player->giveBack) if (g.car == o) pending = true;
          if (pending) continue;
          const char* reason = (race.rc.scCar || race.rc.vsc) ? "Overtaking under safety car" : "Overtaking under yellow flags";
          player->giveBack.push_back(GiveBack{o, race.time + GIVE_BACK_TIME, reason});
          RaceEvent e{RaceEvent::Type::GiveBack};
          e.car = player; e.other = o; e.seconds = GIVE_BACK_TIME;
          race.events.push_back(e);
        }
      }
    }
  }
}

void onFinish(Race& race, Car& car) {
  if (race.rules.mandatoryCompounds && compoundsUsed(car) < 2 && !usedRainTyres(car)) penalise(race, car, MANDATORY_PENALTY, "Did not use two tyre compounds");
}

}  // namespace rove
