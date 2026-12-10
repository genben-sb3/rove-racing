// Sporting regulations (FIA-style): mandatory compound change, track limits, no overtaking under
// yellow / VSC / safety car (with a window to hand the place back), causing a collision, blue flags,
// time penalties, points. Ported from web/src/game/rules.js.
#pragma once
#include <array>
#include <cstddef>

#include "rove/api.h"

namespace rove {

class Car;
class Race;

inline constexpr std::array<int, 10> POINTS = {{25, 18, 15, 12, 10, 8, 6, 4, 2, 1}};
inline constexpr int TL_FREE = 5;           // track-limit warnings before the first penalty
inline constexpr double GIVE_BACK_TIME = 8; // seconds to hand back a place gained under yellow

struct Rules { bool mandatoryCompounds = false; };

ROVESIM_API void initRules(Race& race);
/** dt: step length; evStart: index of the first event produced in this step. */
ROVESIM_API void updateRules(Race& race, double dt, size_t evStart);
ROVESIM_API void onFinish(Race& race, Car& car);
ROVESIM_API int compoundsUsed(const Car& car);
ROVESIM_API bool usedRainTyres(const Car& car);
/**
 * A car that is clearly in trouble: off the track, on the grass or gravel, sliding or spinning (or was,
 * a moment ago). Passing it under yellow is no offence, hitting it is a racing incident, the AI may go round it.
 */
ROVESIM_API bool inTrouble(const Car& o);

}  // namespace rove
