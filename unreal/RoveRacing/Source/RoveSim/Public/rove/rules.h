// Sporting regulations (FIA-style): mandatory compound change, track limits, no overtaking under
// yellow / VSC / safety car, blue flags, time penalties, points. Ported from web/src/game/rules.js.
#pragma once
#include <array>

#include "rove/api.h"

namespace rove {

class Car;
class Race;

inline constexpr std::array<int, 10> POINTS = {{25, 18, 15, 12, 10, 8, 6, 4, 2, 1}};
inline constexpr int TL_FREE = 3;  // track-limit warnings before the first penalty

struct Rules { bool mandatoryCompounds = false; };

ROVESIM_API void initRules(Race& race);
ROVESIM_API void updateRules(Race& race);
ROVESIM_API void onFinish(Race& race, Car& car);
ROVESIM_API int compoundsUsed(const Car& car);

}  // namespace rove
