#include "rove/pit.h"

#include <cmath>
#include <limits>

#include "rove/ai.h"
#include "rove/damage.h"
#include "rove/race.h"
#include "rove/rules.h"
#include "rove/detmath.h"

namespace rove {

namespace {
constexpr double WEAR_PER_LAP_1X = 0.7 / MEDIUM_LIFE_1X;  // medium wear per lap at 1x (cliff at 30 % left)
constexpr double CLIFF = 0.3;
double smooth(double t) { t = clampd(t, 0, 1); return t * t * (3 - 2 * t); }
double wrapDs(double ds, double L) { if (ds > L / 2) ds -= L; else if (ds < -L / 2) ds += L; return ds; }
}  // namespace

void initPit(Car& car) {
  car.pit = PitState{};
  car.pit.plan = Compound::Medium;
  car.pit.history = {car.tyres.compound};
}

PitBox boxFor(const Track& track, const Car& car) {
  const int k = car.teamIndex;
  const double bayLen = (2 * PIT.boxU) / TEAMS.size();
  const double u = -PIT.boxU + bayLen * (k + 0.5);
  const double s = u < 0 ? u + track.length : u;
  TrackPoint p = track.pointAt(s, 0);
  TrackQuery q = track.query(p.x, p.z, -1);
  return {s, u, q.hw + PIT.gap + PIT.width - 2.2};
}

bool updatePit(Race& race, Car& car, double dt) {
  PitState& p = car.pit;
  const Track& track = race.track;
  const double L = track.length;
  switch (p.phase) {
    case PitState::Phase::None: {
      if (car.finished || race.state != Race::State::Racing || car.hold) return false;
      if (!track.inPitLane(car.q) || car.progress - p.servedAt < L * 0.5) return false;
      PitBox box = boxFor(track, car);
      double ds = wrapDs(box.s - car.q.s, L);
      if (ds <= 0 || ds > 45) return false;
      p.phase = PitState::Phase::Stop;
      p.box = box; p.s0 = car.q.s; p.d0 = car.q.d; p.dist = ds;
      p.v0 = std::max(3.0, std::min(car.vf, 22.5)); p.trav = 0;
      RaceEvent e{RaceEvent::Type::PitIn};
      e.car = &car;
      race.events.push_back(e);
      return true;
    }
    case PitState::Phase::Stop: {
      double k = p.trav / p.dist;
      double v = std::max(1.2, p.v0 * std::sqrt(std::max(0.0, 1 - k)));
      p.trav = std::min(p.dist, p.trav + v * dt);
      double lat = p.d0 + (p.box.lat - p.d0) * smooth(p.trav / p.dist);
      TrackPoint pt = track.pointAt(p.s0 + p.trav, lat);
      car.x = pt.x; car.z = pt.z; car.heading = pt.heading;
      double sp = p.trav >= p.dist ? 0 : v;
      car.vx = dsin(pt.heading) * sp; car.vz = dcos(pt.heading) * sp;
      car.speed = car.vf = sp; car.vl = 0; car.yawRate = 0; car.spin = 0; car.slide = 0;
      car.accelLong = -6; car.steer = 0;
      if (p.trav >= p.dist) {
        p.phase = PitState::Phase::Service;
        p.repair = needsRepair(car.dmg, p.fixWing, p.fixRear);
        p.t = p.total = 2.2 + race.rand() * 0.6 + repairTime(car.dmg, p.fixWing, p.fixRear);
      }
      return true;
    }
    case PitState::Phase::Service: {
      car.vx = car.vz = 0; car.speed = car.vf = car.vl = 0; car.yawRate = 0; car.spin = 0;
      car.throttle = 0; car.accelLong *= 0.8; car.stuckTimer = 0;
      p.t -= dt;
      if (p.t <= 0) {
        Compound old = car.tyres.compound;
        car.tyres = freshTyres(p.plan);
        repairInPits(car.dmg, p.fixWing, p.fixRear);
        car.damage = severity(car.dmg);
        p.phase = PitState::Phase::None; p.want = false; p.servedAt = car.progress; p.stops++;
        p.history.push_back(p.plan);
        if (car.ai) car.ai->passSide = 0;
        RaceEvent e{RaceEvent::Type::PitOut};
        e.car = &car; e.compound = p.plan; e.from = old; e.time = p.total; e.repaired = p.repair;
        race.events.push_back(e);
      }
      return true;
    }
  }
  return false;
}

double stintLaps(Compound c, double wearMult) {
  if (wearMult <= 0) return std::numeric_limits<double>::infinity();
  return (1 - CLIFF) / (compoundInfo(c).wear * wearMult * WEAR_PER_LAP_1X);
}

void aiStrategy(Race& race, Car& car) {
  PitState& p = car.pit;
  if (car.isPlayer || car.finished || car.retired || car.isSafetyCar || p.phase != PitState::Phase::None) return;
  const double u = car.q.u;
  const Damage& dm = car.dmg;
  const bool urgent = dm.punct[0] > 0 || dm.punct[1] > 0 || dm.punct[2] > 0 || dm.punct[3] > 0 || dm.wingL > 0.4 || dm.wingR > 0.4 || dm.rear > 0.4;
  if (urgent && !p.want && race.laps - car.lapsDone >= 1 && (u < -350 || u > 0)) { p.want = true; return; }
  // ---- weather: slicks on a wet road, or rain tyres on a drying one, get swapped at the next entry
  const double w = car.wet, rain = race.weather.rain;
  const bool onRain = isRainTyre(car.tyres.compound);
  const bool wantRain = !onRain && (w > 0.35 || (rain > 0.5 && w > 0.2));
  const bool wantSlick = onRain && w < 0.2 && rain < 0.1;
  const bool wantWet = car.tyres.compound == Compound::Inter && w > 0.8 && rain > 0.6;
  const bool wantInter = !wantSlick && car.tyres.compound == Compound::Wet && w < 0.45 && rain < 0.2;
  auto bestSlick = [&]() { Compound plan = Compound::Medium; for (Compound c : COMPOUND_ORDER) if (stintLaps(c, car.wearMult) >= race.laps - car.lapsDone + 0.6) { plan = c; break; } return plan; };
  const bool hasWx = wantRain || wantWet || wantInter || wantSlick;
  const Compound wxPlan = wantRain ? ((w > 0.75 && rain > 0.4) ? Compound::Wet : Compound::Inter) : wantWet ? Compound::Wet : wantInter ? Compound::Inter : wantSlick ? bestSlick() : Compound::Medium;
  p.wxTimer = hasWx ? p.wxTimer + race.dt : 0;
  if (p.want) {
    if (hasWx && p.plan != wxPlan && (isRainTyre(wxPlan) || isRainTyre(p.plan))) p.plan = wxPlan;
    return;
  }
  if (p.wxTimer > 5 && race.laps - car.lapsDone >= 1) {
    p.plan = wxPlan; p.want = true; p.wxTimer = 0;
    return;
  }
  if (onRain) return;
  if (u < -950 || u > -430) { if (u > 0) p.decided = false; return; }
  if (p.decided) return;
  p.decided = true;
  const double lapsAfter = race.laps - car.lapsDone - 1;
  if (lapsAfter < 1) return;
  const double wm = car.wearMult;
  const double wMin = std::min(car.tyres.wearF, car.tyres.wearR);
  const double left = wm > 0 ? (wMin - CLIFF) / (compoundInfo(car.tyres.compound).wear * wm * WEAR_PER_LAP_1X)
                             : std::numeric_limits<double>::infinity();
  const bool damaged = car.damage > 0.35 && needsRepair(car.dmg);
  // FIA: two different dry compounds - make the mandatory stop by half distance at the latest
  if (race.rules.mandatoryCompounds && compoundsUsed(car) < 2 && !usedRainTyres(car) && lapsAfter <= std::max(1.0, std::floor(race.laps / 2))) {
    int mplan = -1;
    for (Compound c : COMPOUND_ORDER) if (c != car.tyres.compound && stintLaps(c, wm) >= lapsAfter + 0.6) { mplan = (int)c; break; }
    if (mplan < 0) mplan = (int)(car.tyres.compound == Compound::Hard ? Compound::Medium : Compound::Hard);
    p.plan = (Compound)mplan; p.want = true;
    return;
  }
  if (!damaged && (left >= lapsAfter + 0.4 || left >= 1.5)) return;
  Compound plan = Compound::Hard;
  for (Compound c : COMPOUND_ORDER) if (stintLaps(c, wm) >= lapsAfter + 0.6) { plan = c; break; }
  if (damaged && left >= lapsAfter + 0.15) plan = car.tyres.compound;
  p.plan = plan; p.want = true;
}

}  // namespace rove
