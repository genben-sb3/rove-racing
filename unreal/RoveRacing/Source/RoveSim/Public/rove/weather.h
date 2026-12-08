// Weather: rain intensity over the race and the wetness of every track sample, with a racing line that
// dries faster than the rest of the road. Ported from web/src/game/weather.js (deterministic).
#pragma once
#include <string>
#include <utility>
#include <vector>

#include "rove/api.h"

namespace rove {

class Race;
class Track;
struct TrackQuery;

struct Weather {
  std::string mode = "dry";            // dry | wet | rain | dynamic
  double rain = 0, target = 0;         // intensity now / heading to (0..1)
  double nextChange = 1e300;
  int phase = 0;
  double wetAvg = 0, ambient = 32;
  std::vector<std::pair<double, double>> plan;   // dynamic: (time, target intensity)
};

ROVESIM_API void initWeather(Race& race, const std::string& mode);
ROVESIM_API void updateWeather(Race& race, double dt);
/** Wetness under a track query: the racing line sheds water once the rain lets up. */
ROVESIM_API double wetAt(const Track& track, const TrackQuery& q);

}  // namespace rove
