#include "rove/rules.h"

#include <cmath>
#include <set>

#include "rove/race.h"

namespace rove {

namespace {
constexpr double TL_MARGIN = 0.9;
constexpr double MANDATORY_PENALTY = 30;
double wrapDs(double ds, double L) { return ds > L / 2 ? ds - L : ds < -L / 2 ? ds + L : ds; }

void penalise(Race& race, Car& car, double seconds, const char* reason) {
  car.penalty += seconds;
  RaceEvent e{RaceEvent::Type::Penalty};
  e.car = &car; e.seconds = seconds; e.reason = reason;
  race.events.push_back(e);
}
}  // namespace

int compoundsUsed(const Car& car) {
  std::set<int> s;
  for (Compound c : car.pit.history) s.insert((int)c);
  return (int)s.size();
}

void initRules(Race& race) {
  race.rules.mandatoryCompounds = !race.trial && race.wearMult > 0 && race.laps >= 2;
  for (Car* c : race.cars) { c->penalty = 0; c->tlCount = 0; c->tlOut = false; c->lapInvalid = false; c->blue = false; }
}

void updateRules(Race& race) {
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

  if (player && player->noPass && !player->finished && !player->retired && !player->inPitCrew && !player->limiter) {
    for (Car* o : race.cars) {
      if (o == player || o->retired || o->recovered || o->inPitCrew || o->limiter || o->finished || o->speed < 8) continue;
      if (player->prevProgress <= o->prevProgress && player->progress > o->progress && player->progress - o->progress < 30) {
        penalise(race, *player, 5, (race.rc.scCar || race.rc.vsc) ? "Overtaking under safety car" : "Overtaking under yellow flags");
      }
    }
  }
}

void onFinish(Race& race, Car& car) {
  if (race.rules.mandatoryCompounds && compoundsUsed(car) < 2) penalise(race, car, MANDATORY_PENALTY, "Did not use two tyre compounds");
}

}  // namespace rove
