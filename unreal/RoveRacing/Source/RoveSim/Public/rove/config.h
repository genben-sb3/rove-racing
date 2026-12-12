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

namespace CAR {
inline constexpr double length = 5.4, width = 2.0, wheelbase = 3.4, mass = 800, inertia = 2100;
inline constexpr double circleR = 1.02;
inline constexpr std::array<double, 3> circleZ = {-1.85, 0.0, 1.85};
inline constexpr double steerLock = 0.52;
}  // namespace CAR

namespace PHYS {
inline constexpr double accelMax = 12.8, power = 640, drag = 0.00094, rolling = 0.32;
inline constexpr double gripBase = 19.5, gripAero = 0.0043, brakeBase = 23, brakeAero = 0.0036;
inline constexpr double lateralStiff = 11, reverseMax = 15, pitLimit = 22.2;
}  // namespace PHYS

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

inline constexpr std::array<double, 8> GEAR_LIMITS = {19, 32, 44, 56, 67, 77, 85, 95};

// Pit lane geometry (m along the track from the start line, laterally from the asphalt edge)
namespace PIT {
inline constexpr double u0 = -300, u1 = -185, u2 = 185, u3 = 300;
inline constexpr double width = 11.5, gap = 2.0, wallA = 0.5, wallB = 1.5;
inline constexpr double limiterU0 = -230, limiterU1 = 230;
}  // namespace PIT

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
