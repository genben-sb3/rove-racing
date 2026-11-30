// AI driver: pure pursuit along the racing line, grip-based speed profile, overtaking,
// collision avoidance and pit lane driving. Ported from web/src/game/ai.js.
#pragma once
#include <vector>

#include "rove/car.h"

namespace rove {

class ROVESIM_API AIDriver {
 public:
  enum class Mode { Race, Cooldown };
  AIDriver(Car& car, const Track& track, double skill_ = 0.9, double aggression_ = 0.5, double phase_ = 0);
  const Controls& control(double dt, const std::vector<Car*>& cars, Mode mode = Mode::Race);

  double skill, aggression, phase;
  double extra = 0;
  int passSide = 0;
  double passTimer = 0, clearTimer = 0, time = 0;
  bool following = false;

 private:
  Car& car_;
  const Track& track_;
  Controls ctl_;
  bool hasStartD_ = false;
  double startD_ = 0;
};

}  // namespace rove
