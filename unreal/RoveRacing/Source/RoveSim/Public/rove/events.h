// Race events produced by the simulation (sounds, effects, HUD messages are driven by these).
#pragma once
#include <string>

#include "rove/tyres.h"

namespace rove {

class Car;

struct RaceEvent {
  enum class Type { Wall, CarHit, Checkpoint, Lap, Finish, Respawn, PitIn, PitOut, Part, Retire, Puncture, Penalty, TrackLimits } type;
  explicit RaceEvent(Type t) : type(t) {}
  Car* car = nullptr;     // main car (Wall/Checkpoint/Lap/Finish/Respawn/Pit*) or car A (CarHit)
  Car* other = nullptr;   // car B (CarHit)
  double strength = 0, x = 0, z = 0;
  int index = 0, total = 0, lap = 0, position = 0;
  double time = 0, split = 0, delta = 0;
  bool hasDelta = false, personalBest = false, fastest = false, repaired = false;
  Compound compound = Compound::Medium, from = Compound::Medium;
  std::string part, reason;   // Part: wingL | wingR | rear | wheel0..3; Retire: reason
  double vx = 0, vz = 0;      // Part: velocity of the car when the part came off
  int wheel = 0;              // Puncture
  bool blowout = false;       // Puncture from a worn-out tyre
  bool invalid = false;       // Lap: deleted for track limits
  bool warning = false;       // TrackLimits: still a warning
  int count = 0;              // TrackLimits: offence number
  double seconds = 0;         // Penalty
};

}  // namespace rove
