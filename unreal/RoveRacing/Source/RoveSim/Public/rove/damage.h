// Component damage: front wing (left/right), rear wing, floor, suspension + punctures per wheel.
// Ported from web/src/game/damage.js. Wheel order: 0 FL, 1 FR, 2 RL, 3 RR; lateral + = right.
#pragma once
#include <array>
#include <string>
#include <vector>

#include "rove/api.h"
#include "rove/config.h"

namespace rove {

class Car;
struct RaceEvent;

struct Damage {
  double wingL = 0, wingR = 0, rear = 0, floor = 0;
  std::array<double, 4> susp{{0, 0, 0, 0}};
  std::array<double, 4> punct{{0, 0, 0, 0}};   // 0 = intact, >0 deflating .. 1 flat
  bool lostWingL = false, lostWingR = false, lostRear = false;
  std::array<bool, 4> lostWheel{{false, false, false, false}};
  int lostCount() const;
};

struct AeroFactors { double front, rear, drag; };

ROVESIM_API AeroFactors aeroFactors(const Damage& dm);
ROVESIM_API double severity(const Damage& dm);
// fixWing / fixRear: what the crew is told to repair (the player can leave damage on to save time)
ROVESIM_API bool needsRepair(const Damage& dm, bool fixWing = true, bool fixRear = true);
ROVESIM_API double repairTime(const Damage& dm, bool fixWing = true, bool fixRear = true);
ROVESIM_API void repairInPits(Damage& dm, bool fixWing = true, bool fixRear = true);
/** Impact at world point (x, z) with closing speed s (m/s). rand = race RNG. */
ROVESIM_API void applyImpact(Car& car, double x, double z, double s, Rng& rand, std::vector<RaceEvent>& events);
ROVESIM_API void retire(Car& car, const char* reason, std::vector<RaceEvent>& events);
ROVESIM_API void updateDamage(Car& car, double dt, std::vector<RaceEvent>* events);

}  // namespace rove
