// Rove Racing simulation core - shared constants (teams, drivers, physics tuning).
// Engine independent: no Unreal types in here. Ported 1:1 from web/src/game/config.js.
#pragma once
#include "rove/api.h"
#include <array>
#include <cstdint>
#include <string>

namespace rove {

struct Team {
  const char* id;
  const char* name;
  const char* shortName;
  uint32_t color;   // 0xRRGGBB
  uint32_t accent;  // 0xRRGGBB
  const char* emblem;
};

inline constexpr std::array<Team, 8> TEAMS = {{
    {"vortex", "Vortex Racing", "VOR", 0x1f6bff, 0xffffff, "vortex"},
    {"solaris", "Solaris GP", "SOL", 0xff7a1a, 0x1b1b1f, "sun"},
    {"nova", "Nova Apex", "NOV", 0xe6197d, 0xffffff, "star"},
    {"ironclad", "Ironclad Motorsport", "IRN", 0xaab3c0, 0xff3b30, "shield"},
    {"verdant", "Verdant Works", "VER", 0x12b35a, 0xf4f4f4, "leaf"},
    {"crimson", "Crimson Arrow", "CRA", 0xe11d2e, 0xf4f4f4, "arrow"},
    {"aurum", "Aurum Dynamics", "AUR", 0xffc81f, 0x1b1b1f, "bolt"},
    {"phantom", "Phantom Lux", "PHX", 0x7b3dff, 0x2ee6d6, "ghost"},
}};

struct Driver {
  const char* name;
  const char* code;
  int num;
};

inline constexpr std::array<Driver, 8> DRIVERS = {{
    {"Arlo Voss", "VOS", 11}, {"Rene Delacroix", "DEL", 23}, {"Mika Okafor", "OKA", 5},
    {"Jonas Lindqvist", "LIN", 18}, {"Tomas Navarro", "NAV", 44}, {"Sasha Kowal", "KOW", 27},
    {"Elias Brandt", "BRA", 9}, {"Hana Castell", "CAS", 31},
}};
inline constexpr Driver PLAYER_DRIVER = {"You", "YOU", 7};

struct Difficulty {
  const char* id;
  const char* label;
  double skill, spread, aggression;
};
inline constexpr std::array<Difficulty, 4> DIFFICULTIES = {{
    {"easy", "Rookie", 0.86, 0.025, 0.45},
    {"normal", "Pro", 0.92, 0.015, 0.65},
    {"hard", "Champion", 0.955, 0.008, 0.85},
    {"world", "World Class", 0.975, 0.004, 0.92},
}};

inline constexpr int GRID_SIZE = 8;
inline constexpr int PLAYER_GRID_SLOT = 5;
inline constexpr int CHECKPOINT_COUNT = 8;

// ---- Vehicle classes: a race runs with one class, the circuit decides it (TrackDef::vehicle).
// useVehicle() copies a class into the live tables below, which the car model, the AI and the track
// builder read. Ported 1:1 from web/src/game/config.js (VEHICLES / useVehicle).
struct CarDims {
  double length, width, wheelbase, mass, inertia;
  double circleR;
  std::array<double, 3> circleZ;
  double steerLock;  // rad, low-speed kinematic limit
};
struct PhysTuning {
  double accelMax, power, drag, rolling;
  double gripBase, gripAero, brakeBase, brakeAero;
  double lateralStiff, reverseMax, pitLimit;
  double vTop;                     // speed profile ceiling (m/s)
  double fuelPerLap, fuelReserve;  // kg
  bool twoCompounds;               // FIA rule: two different dry compounds in a race (karts: no)
};
/** Pit lane geometry (m along the track from the start line, laterally from the asphalt edge). */
struct PitGeometry { double u0, u1, u2, u3, width, gap, wallA, wallB, limiterU0, limiterU1, boxU; };
/** Circuit dimensions for the track builder and the AI. */
struct TrackGeometry {
  double hw, hwMain, mainU, mainBlend;
  double curbK, gravelK, gravelKw, gravel, runoff, runoffExtra;
  double lineMargin, gridFront, gridRow, gridStagger, gridLat, passCurv;
  double aiSep, aheadMin, followBuf;  // AI: lateral room next to a car, who counts as ahead, gap kept
};
/** Bicycle model: CG -> front / rear axle, wheelbase, CG height, aero balance, brake bias. */
struct SimGeometry {
  double a, b, L, h, aeroF, brakeBias;
  double gripF, gripR;  // axle grip factors (tyre widths)
  // lateral load transfer (all modes for a solid axle, else Simulator mode only): wheel tracks, front share
  // of the transfer, CG height for it; Simulator mode: tyre load sensitivity, brake bias without a setup
  double trackF, trackR, rollF, hLat, loadSens;
  int solidAxle;        // solid rear axle without a differential (kart)
  double axleK;         // its scrub stiffness
  double proBias;
};
struct VehicleClass {
  const char* id;
  CarDims car;
  PhysTuning phys;
  SimGeometry sim;
  std::array<double, 8> gears;  // upper speed limit (m/s) of each gear
  int gearCount;
  PitGeometry pit;
  TrackGeometry geo;
};

// live tables of the active class
ROVESIM_API extern CarDims CAR;
ROVESIM_API extern PhysTuning PHYS;
ROVESIM_API extern PitGeometry PIT;
ROVESIM_API extern TrackGeometry GEO;
ROVESIM_API extern std::array<double, 8> GEAR_LIMITS;
ROVESIM_API extern int GEAR_COUNT;
/** Switch the live tables to a vehicle class ("formula" | "kart"; unknown -> formula). */
ROVESIM_API void useVehicle(const std::string& id);
ROVESIM_API const std::string& activeVehicle();

enum class Surface : uint8_t { Asphalt, Pit, Curb, Grass, Gravel };
struct SurfaceInfo { double grip, drag, power; };
inline constexpr SurfaceInfo surfaceInfo(Surface s) {
  switch (s) {
    case Surface::Asphalt: return {1.0, 0.0, 1.0};
    case Surface::Pit: return {1.0, 0.0, 1.0};
    case Surface::Curb: return {0.93, 0.02, 1.0};
    case Surface::Grass: return {0.58, 0.32, 0.75};
    case Surface::Gravel: return {0.40, 0.85, 0.55};
  }
  return {1, 0, 1};
}
ROVESIM_API const char* surfaceName(Surface s);


/** mulberry32 PRNG - identical sequence to the web version. */
struct Rng {
  uint32_t a;
  explicit Rng(uint32_t seed) : a(seed) {}
  double operator()() {
    a += 0x6d2b79f5u;
    uint32_t t = a;
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + (t ^ (t >> 7)) * (t | 61u);
    return double(t ^ (t >> 14)) / 4294967296.0;
  }
};

inline double clampd(double v, double a, double b) { return v < a ? a : v > b ? b : v; }

}  // namespace rove
