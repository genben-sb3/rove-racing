// Car state + dynamics (simulation and arcade models) + collisions.
// Ported from web/src/game/physics.js. Same conventions as the track:
// heading t: forward = (sin t, cos t); right = (-cos t, sin t);
// positive yaw rate = heading increasing = turning LEFT; steer > 0 = steer RIGHT.
#pragma once
#include <memory>
#include <string>
#include <vector>

#include "rove/config.h"
#include "rove/damage.h"
#include "rove/track.h"
#include "rove/tyres.h"

namespace rove {

struct Controls {
  double steer = 0, throttle = 0, brake = 0;  // steer -1..1 (+ = right), pedals 0..1
  bool handbrake = false;
  bool drs = false;  // player: open DRS when available
  bool shiftUp = false, shiftDown = false;  // manual gearbox paddles (held state; the car edge-detects)
};

/** Car setup (see web/src/game/setup.js); defaults = baseline physics. */
struct CarSetup { int wing = 5, brakeBias = 60, gearing = 0, ride = 5; };
/** Physics factors of a non-default setup. */
struct SetupFactors { bool on = false; double down = 1, drag = 1, bias = 0.6, gearLo = 1, gearHi = 1, rough = 1, crest = 1; };
ROVESIM_API SetupFactors setupFactors(const CarSetup& s);
ROVESIM_API double setupPull(const SetupFactors& su, double u);

struct Assists {
  bool tc = true, abs = true, stab = true;
};

enum class PhysicsModel { Sim, Arcade };

struct PitBox {
  double s = 0, u = 0, lat = 0;
};

struct PitState {
  enum class Phase { None, Stop, Service } phase = Phase::None;
  Compound plan = Compound::Medium;
  bool want = false, decided = false, repair = false;
  double servedAt = -1e9;
  int stops = 0;
  double t = 0, total = 0;
  PitBox box;
  double s0 = 0, d0 = 0, dist = 0, v0 = 0, trav = 0;
  std::vector<Compound> history;
  double wxTimer = 0;       // AI: seconds the weather has been asking for other tyres
  bool fixWing = true, fixRear = true;   // what the crew repairs at the next stop (player choice)
};

class AIDriver;
struct RaceEvent;
class Car;

/** A place gained under yellow / VSC / SC that has to be handed back before `deadline` (race time). */
struct GiveBack {
  Car* car = nullptr;
  double deadline = 0;
  const char* reason = "";
};

class ROVESIM_API Car {
 public:
  Car();
  ~Car();
  Car(const Car&) = delete;
  Car& operator=(const Car&) = delete;

  // identity
  std::string id, name, code;
  int num = 0;
  int teamIndex = 0;
  bool isPlayer = false;
  int slot = 0;

  // kinematic state
  double x = 0, z = 0, heading = 0;
  double y = 0;   // road height under the car (hills; derived, for rendering / cameras)
  double wind = 0;   // crosswind acting on the car (m/s^2, track-right)
  double wet = 0, rain = 0;   // road wetness under the car, rain intensity
  SetupFactors su;            // setup (su.on = false: baseline physics)
  double vx = 0, vz = 0;
  double yawRate = 0, spin = 0;
  double steer = 0, throttle = 0, brake = 0, hb = 0;
  double speed = 0, vf = 0, vl = 0;
  int gear = 0;
  double rpmNorm = 0.05;
  bool manual = false;      // manual gearbox (player option)
  double liftR = 0;         // inside rear wheel unloaded (1 = in the air): telemetry + visuals
  double pPower = 1, pGrip = 1, pBrake = 1;   // team car development (career parts), 1 = baseline
  int manualGear = 1;
  bool shiftHeld = false;
  Surface surface = Surface::Asphalt;
  double slide = 0, yawCap = 1, latFactor = 1;
  double tow = 0;
  bool limiter = false, limitPit = false;
  double accelLong = 0, accelLat = 0, axF = 0;
  TrackQuery q;
  int hint = -1;
  double wallHit = 0;

  // simulation state
  PhysicsModel model = PhysicsModel::Sim;
  Assists assist;
  Tyres tyres;
  double wearMult = 0;
  double fuel = 0;      // kg
  double damage = 0;    // overall severity 0..1 (HUD / AI)
  Damage dmg;           // per component
  bool damageOn = true;
  int damageEvents = 0;
  bool retired = false, recovered = false, isSafetyCar = false;
  std::string retireReason;
  double drs = 0;       // DRS flap 0 closed .. 1 open
  bool drsOpen = false, drsAvail = false;
  bool drsEligible[2] = {false, false};
  double prevU = 0;
  bool noPass = false, yellowHere = false;
  double speedCap = 1e300;  // VSC / safety car limit (m/s), "infinite" by default
  double tyreClock = 0;     // drives the worn-tyre wobble
  // sporting rules
  double penalty = 0;       // time penalties (s)
  int tlCount = 0;
  bool tlOut = false, lapInvalid = false, blue = false;
  std::vector<GiveBack> giveBack;  // places gained illegally that are still to be handed back
  double noPenaltyUntil = 0;       // race time until which another collision is not punished again
  double troubleTimer = 0;         // > 0: was sliding / off the track within the last moment
  double lockF = 0, lockR = 0, slipF = 0, slipR = 0, tcCut = 0, absOn = 0;

  // race state (managed by Race)
  bool hold = false;
  double progress = 0, prevProgress = 0, prevS = 0;
  int lapsDone = 0, cpPassed = 0, pos = 0, finishOrder = 0;
  bool finished = false;
  double finishTime = 0, lapStart = 0, lastLap = 0, bestLap = 1e18;
  std::vector<double> lapTimes, curSplits, bestSplits;
  double gapAhead = 0, gapLeader = 0, gapBehind = 0;
  double stuckTimer = 0;
  bool inPitCrew = false;
  PitState pit;
  std::unique_ptr<AIDriver> ai;

  void place(double px, double pz, double h, double sp = 0);
  /** Average grip factor of the tyres (for AI pace and HUD). */
  double gripFactor() const;
};

/** Advance one car by dt. */
ROVESIM_API void stepCar(Car& car, double dt, const Track& track, const Controls& ctl, std::vector<RaceEvent>* events = nullptr);
ROVESIM_API void collideWalls(Car& car, const Track& track, std::vector<RaceEvent>& events, Rng& rand);
ROVESIM_API void collideCars(Car& a, Car& b, std::vector<RaceEvent>& events, Rng& rand);
ROVESIM_API void collideRocks(Car& car, const Track& track, std::vector<RaceEvent>& events, Rng& rand);

/** Lateral acceleration limit (m/s^2) of a fresh car at speed v. */
ROVESIM_API double latLimit(double v);

}  // namespace rove
