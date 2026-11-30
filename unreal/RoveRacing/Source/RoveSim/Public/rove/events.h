// Race events produced by the simulation (sounds, effects, HUD messages are driven by these).
#pragma once
#include "rove/tyres.h"

namespace rove {

class Car;

struct RaceEvent {
  enum class Type { Wall, CarHit, Checkpoint, Lap, Finish, Respawn, PitIn, PitOut } type;
  Car* car = nullptr;     // main car (Wall/Checkpoint/Lap/Finish/Respawn/Pit*) or car A (CarHit)
  Car* other = nullptr;   // car B (CarHit)
  double strength = 0, x = 0, z = 0;
  int index = 0, total = 0, lap = 0, position = 0;
  double time = 0, split = 0, delta = 0;
  bool hasDelta = false, personalBest = false, fastest = false, repaired = false;
  Compound compound = Compound::Medium, from = Compound::Medium;
};

}  // namespace rove
