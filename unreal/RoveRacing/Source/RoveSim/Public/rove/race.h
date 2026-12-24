// Race logic: grid, laps, checkpoints, positions, slipstream, pit stops, results.
// No rendering. Ported from web/src/game/race.js.
#pragma once
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "rove/ai.h"
#include "rove/car.h"
#include "rove/events.h"
#include "rove/race_control.h"
#include "rove/rules.h"
#include "rove/track.h"
#include "rove/weather.h"

namespace rove {

/** Career: a team's car development as factors on the baseline car (see race.js settings.teamPerf). */
struct TeamPerf { std::string team; double power = 1, grip = 1, brake = 1; };

struct RaceSettings {
  int laps = 3;
  std::string difficulty = "normal";   // easy | normal | hard
  std::string teamId = "vortex";
  std::string mode = "race";           // race | trial
  uint32_t seed = 1337;
  std::string physics = "sim";         // sim | arcade
  bool tc = true, abs = true, stab = true, damage = true;
  std::string wear = "race";           // off | real | race
  std::string startTyre = "";          // soft | medium | hard | inter | wet; empty = medium, or rain tyres on a wet track
  std::string gearbox = "auto";        // auto | manual (player only)
  std::string weather = "dry";         // dry | dynamic | rain | wet
  CarSetup setup;                      // player car setup
  std::vector<TeamPerf> teamPerf;      // career car development per team (empty = baseline cars)
};

struct RaceResult {
  Car* car;
  int pos;
  bool finished;
  double time, gap, bestLap;
  bool hasGap;
  int laps, stops;
  std::vector<Compound> tyres;
  bool retired;
  std::string reason;
  double penalty;
  int points;
};

class ROVESIM_API Race {
 public:
  enum class State { Grid, Racing };

  Race(const Track& tr, const RaceSettings& s);
  Race(const Race&) = delete;
  Race& operator=(const Race&) = delete;

  const Track& track;
  RaceSettings settings;
  bool trial = false;
  double laps = 3;          // +inf in time trial
  State state = State::Grid;
  double time = 0, simTime = 0;
  std::vector<RaceEvent> events;
  int finishCount = 0;
  double bestLapTime = 1e18;
  Car* bestLapCar = nullptr;
  double cpLen = 0;
  double wearMult = 0;
  Rng rand;

  std::vector<std::unique_ptr<Car>> carStore;
  std::vector<Car*> cars;   // sorted by grid slot
  std::vector<Car*> order;  // current race order
  Car* player = nullptr;
  RaceControl rc;
  Rules rules;
  Weather weather;
  double ambient = 32;      // track / air temperature of the circuit (deg C)
  double dt = 0;            // length of the current step (s)
  /** Test hook: lets tools override AI controls after the AI decided (nullptr in the game). */
  std::function<void(Car&, Controls&)> aiControlHook;

  /** Cars the AI must see as traffic (includes the safety car). */
  std::vector<Car*> traffic() const;

  void start();
  std::vector<RaceEvent> drainEvents();
  void step(double dt, const Controls& playerCtl);
  void respawn(Car& car);
  void finishAll(double maxSeconds = 0);  // 0: as long as the distance needs
  std::vector<RaceResult> results() const;

 private:
  void placeOnGrid(Car& car);
  void updateProgress(Car& car, double dt);
  void updatePositions();
  void updateSlipstream(double dt);
  void updateStuck(double dt);
};

}  // namespace rove
