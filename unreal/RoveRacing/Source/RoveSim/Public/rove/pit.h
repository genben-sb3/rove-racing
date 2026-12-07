// Pit stops: team boxes, automated stop/service/release sequence, AI strategy.
// Ported from web/src/game/pit.js.
#pragma once
#include <algorithm>
#include "rove/car.h"

namespace rove {

class Race;

ROVESIM_API void initPit(Car& car);
ROVESIM_API PitBox boxFor(const Track& track, const Car& car);
/** Lateral position of the pit lane's fast lane at sample i. */
/** Pit-lane driving position; never pulls a car back towards the centre in the entry funnel (see pit.js). */
inline double fastLane(const Track& track, int i) { return std::min(track.pitOuter[i] - 2.0, std::max(track.pitE[i] + 3.2, track.hw[i] - 3.5)); }
/** Advance a car's pit sequence. Returns true while the pit crew moves the car (skip physics). */
ROVESIM_API bool updatePit(Race& race, Car& car, double dt);
/** Expected tyre life in laps (until the wear cliff) for a fresh set. */
ROVESIM_API double stintLaps(Compound c, double wearMult);
/** AI: decide once per lap, before the pit entry, whether to box and on which tyres. */
ROVESIM_API void aiStrategy(Race& race, Car& car);

}  // namespace rove
