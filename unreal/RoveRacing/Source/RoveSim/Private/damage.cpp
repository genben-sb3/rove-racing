#include "rove/damage.h"

#include <algorithm>
#include <cmath>

#include "rove/car.h"
#include "rove/events.h"
#include "rove/detmath.h"

namespace rove {

namespace {
double addv(double v, double x) { return std::min(1.0, v + std::max(0.0, x)); }

void lose(Car& car, const char* part, std::vector<RaceEvent>& events, double x, double z) {
  Damage& dm = car.dmg;
  bool* flag = nullptr;
  std::string p = part;
  if (p == "wingL") flag = &dm.lostWingL;
  else if (p == "wingR") flag = &dm.lostWingR;
  else if (p == "rear") flag = &dm.lostRear;
  else flag = &dm.lostWheel[p.back() - '0'];
  if (*flag) return;
  *flag = true;
  RaceEvent e{RaceEvent::Type::Part};
  e.car = &car; e.part = p; e.x = x; e.z = z; e.vx = car.vx; e.vz = car.vz;
  events.push_back(e);
}
}  // namespace

int Damage::lostCount() const {
  int n = (lostWingL ? 1 : 0) + (lostWingR ? 1 : 0) + (lostRear ? 1 : 0);
  for (bool w : lostWheel) n += w ? 1 : 0;
  return n;
}

AeroFactors aeroFactors(const Damage& dm) {
  const double wings = dm.wingL + dm.wingR;
  return {std::max(0.25, 1 - 0.3 * wings - 0.25 * dm.floor), std::max(0.25, 1 - 0.65 * dm.rear - 0.25 * dm.floor),
          1 + 0.04 * wings + 0.08 * dm.floor - 0.2 * dm.rear};
}

double severity(const Damage& dm) {
  double m = std::max({(dm.wingL + dm.wingR) / 2, dm.rear * 0.8, dm.floor * 0.7});
  for (double s : dm.susp) m = std::max(m, s * 0.9);
  return std::min(1.0, m);
}

bool needsRepair(const Damage& dm, bool fixWing, bool fixRear) { return (fixWing && (dm.wingL > 0.05 || dm.wingR > 0.05)) || (fixRear && dm.rear > 0.1); }

double repairTime(const Damage& dm, bool fixWing, bool fixRear) {
  double t = 0;
  if (fixWing && (dm.wingL > 0.05 || dm.wingR > 0.05)) t += 6.5 + 2 * std::max(dm.wingL, dm.wingR);
  if (fixRear && dm.rear > 0.1) t += 9;
  return t;
}

void repairInPits(Damage& dm, bool fixWing, bool fixRear) {
  if (fixWing) { dm.wingL = 0; dm.wingR = 0; dm.lostWingL = false; dm.lostWingR = false; }
  if (fixRear && dm.rear > 0.1) { dm.rear = 0; dm.lostRear = false; }
  dm.punct = {{0, 0, 0, 0}};
}

void retire(Car& car, const char* reason, std::vector<RaceEvent>& events) {
  if (car.retired) return;
  car.retired = true;
  car.retireReason = reason;
  RaceEvent e{RaceEvent::Type::Retire};
  e.car = &car; e.reason = reason; e.x = car.x; e.z = car.z;
  events.push_back(e);
}

void applyImpact(Car& car, double x, double z, double s, Rng& rand, std::vector<RaceEvent>& events) {
  if (!car.damageOn || s < 2.5 || car.retired) return;
  const double fx = dsin(car.heading), fz = dcos(car.heading);
  const double dx = x - car.x, dz = z - car.z;
  const double fwd = dx * fx + dz * fz;
  const double lat = dx * -fz + dz * fx;
  Damage& dm = car.dmg;
  const double before = severity(dm);

  if (fwd > 2.0) {
    const double k = 0.11 * (s - 2.5);
    if (lat < -0.25) dm.wingL = addv(dm.wingL, k);
    else if (lat > 0.25) dm.wingR = addv(dm.wingR, k);
    else { dm.wingL = addv(dm.wingL, k * 0.8); dm.wingR = addv(dm.wingR, k * 0.8); }
  } else if (std::abs(lat) > 0.5 && (std::abs(fwd - 1.6) < 0.7 || std::abs(fwd + 1.75) < 0.7)) {
    const int w = (fwd > 0 ? 0 : 2) + (lat > 0 ? 1 : 0);
    dm.susp[w] = addv(dm.susp[w], 0.07 * (s - 5));
    if (!(dm.punct[w] != 0) && s > 3 && rand() < std::min(0.6, (s - 3) * 0.06)) dm.punct[w] = 0.05;
    if (w < 2 && s > 4) { if (lat < 0) dm.wingL = addv(dm.wingL, 0.04 * (s - 4)); else dm.wingR = addv(dm.wingR, 0.04 * (s - 4)); }
  } else if (fwd < -2.0) {
    dm.rear = addv(dm.rear, 0.08 * (s - 4));
    dm.floor = addv(dm.floor, 0.03 * (s - 6));
  } else {
    dm.floor = addv(dm.floor, 0.035 * (s - 6));
  }

  if (dm.wingL >= 1) lose(car, "wingL", events, x, z);
  if (dm.wingR >= 1) lose(car, "wingR", events, x, z);
  if (dm.rear >= 1) lose(car, "rear", events, x, z);
  for (int w = 0; w < 4; w++) {
    if (dm.susp[w] >= 1) {
      const char* names[4] = {"wheel0", "wheel1", "wheel2", "wheel3"};
      lose(car, names[w], events, x, z);
      retire(car, "Suspension", events);
    }
  }
  if (s > 26) retire(car, "Accident", events);
  car.damage = severity(dm);
  if (car.damage - before > 0.05) car.damageEvents++;
}

void updateDamage(Car& car, double dt, std::vector<RaceEvent>* events) {
  auto& p = car.dmg.punct;
  for (double& x : p)
    if (x > 0 && x < 1) x = std::min(1.0, x + dt * 0.5);
  if (car.damageOn && car.speed > 15) {
    const int w = car.tyres.wearF <= 0 && !(p[0] != 0) ? 0 : car.tyres.wearR <= 0 && !(p[2] != 0) ? 2 : -1;
    if (w >= 0) {
      p[w] = 0.05;
      if (events) {
        RaceEvent e{RaceEvent::Type::Puncture};
        e.car = &car; e.wheel = w; e.blowout = true;
        events->push_back(e);
      }
    }
  }
}

}  // namespace rove
