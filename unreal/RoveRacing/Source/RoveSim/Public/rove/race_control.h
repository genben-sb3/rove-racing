// Race control: debris, yellow flags per marshal sector, Virtual Safety Car, Safety Car, DRS.
// Ported from web/src/game/raceControl.js (runs inside Race::step, deterministic).
#pragma once
#include <array>
#include <memory>
#include <string>
#include <vector>

#include "rove/api.h"
#include "rove/config.h"

namespace rove {

class Car;
class Race;
struct RaceEvent;

struct DrsZone { double det, a, b; };  // detection point, activation start/end (u, metres)
inline constexpr std::array<DrsZone, 2> DRS_ZONES = {{{-1750, -1600, -1360}, {-430, -130, 620}}};

struct Debris {
  int id = 0;
  std::string part;
  const Car* car = nullptr;  // owner (for the visual copy of the part)
  int teamIndex = 0;
  double x = 0, z = 0, vx = 0, vz = 0, rot = 0, spin = 0, age = 0;
  std::vector<const Car*> hit;
};

struct RaceMessage { std::string text, kind; };  // kind: yellow | vsc | sc | green

struct ROVESIM_API RaceControl {
  std::array<double, CHECKPOINT_COUNT> yellow{};  // > 0 = yellow flag in that marshal sector (s left)
  bool vsc = false, vscEnding = false;
  double vscClearAt = 0;
  std::unique_ptr<Car> scCar;   // safety car (not part of the classification)
  bool scIn = false;            // "safety car in this lap"
  double scClearAt = 0;
  std::vector<Debris> debris;
  int nextDebrisId = 1;
  bool drsEnabled = false;
  int drsFromLap = 1;
  std::vector<RaceMessage> messages;
  RaceControl();
  ~RaceControl();
  RaceControl(RaceControl&&) noexcept;
  RaceControl& operator=(RaceControl&&) noexcept;
  RaceControl(const RaceControl&) = delete;
  RaceControl& operator=(const RaceControl&) = delete;
};

ROVESIM_API void initRaceControl(Race& race);
ROVESIM_API void handleIncidents(Race& race, const std::vector<RaceEvent>& events, size_t from);
ROVESIM_API void updateRaceControl(Race& race, double dt, bool playerDrs);
ROVESIM_API double gapToCarAhead(const Race& race, const Car& car);
ROVESIM_API int sectorOf(const Race& race, double s);

}  // namespace rove
