// Tyre compounds, wear and temperature (per axle), plus fuel. Ported from web/src/game/tyres.js.
#pragma once
#include <array>
#include <cmath>
#include "rove/api.h"
#include <string>

namespace rove {

enum class Compound : int { Soft = 0, Medium = 1, Hard = 2, Inter = 3, Wet = 4 };
inline bool isRainTyre(Compound c) { return c == Compound::Inter || c == Compound::Wet; }

struct CompoundInfo {
  const char* id;
  const char* label;
  char shortName;
  unsigned color;     // 0xRRGGBB (sidewall marking)
  const char* cId;    // nominated C1..C5 compound
  double grip, wear;
  double optLo, optHi;  // temperature window (deg C)
  double heat;
};

ROVESIM_API const CompoundInfo& compoundInfo(Compound c);
inline constexpr std::array<Compound, 3> COMPOUND_ORDER = {Compound::Soft, Compound::Medium, Compound::Hard};
ROVESIM_API Compound compoundFromId(const std::string& id, Compound fallback = Compound::Medium);

inline constexpr double BLANKET_TEMP = 78;
/** Medium-tyre life (laps to the cliff) at 1x wear on this circuit at racing pace. */
inline constexpr double MEDIUM_LIFE_1X = 27;

/** Circuit profile: nominated compounds (C1..C5) and surface abrasion (see track.cpp for the table). */
struct TrackProfile { const char* id; const char* name; const char* soft; const char* medium; const char* hard; double abrasion; double ambient = 32; };
/** Circuit in use; Race sets it from its Track. Re-nominates Soft / Medium / Hard in place. */
ROVESIM_API void setTrackProfile(const TrackProfile& p);
ROVESIM_API const TrackProfile& trackProfile();
inline constexpr double FUEL_PER_LAP = 1.7;  // kg

struct Tyres {
  Compound compound = Compound::Medium;
  double wearF = 1, wearR = 1;      // 1 = new, 0 = destroyed
  double tempF = BLANKET_TEMP, tempR = BLANKET_TEMP;
};

ROVESIM_API Tyres freshTyres(Compound c = Compound::Medium, double temp = BLANKET_TEMP);
ROVESIM_API double wearGrip(double w);
/** 0..1: how badly worn tyres make the car twitch (below 25 % left). */
ROVESIM_API double wobble(double w);
/** Triangle wave in -1..1 (bit-identical in JS and C++, unlike sin). */
inline double tri(double cycles) { const double t = cycles - std::floor(cycles); return 4 * std::abs(t - 0.5) - 1; }
ROVESIM_API double tempGrip(double T, const CompoundInfo& c);
ROVESIM_API double axleGrip(const Tyres& t, bool front, double wet = 0, double v = 0);
/** Grip of a tyre type on a road with wetness w (0..1) at speed v. */
ROVESIM_API double wetGripFactor(Compound c, double w, double v);
ROVESIM_API void updateAxle(Tyres& t, bool front, double usage, double slide, double speed, double dt, double wearMult, double wet = 0, double rain = 0);
/** wear mode: "off" | "real" | "race" (scaled so a medium set lasts about half the race) */
ROVESIM_API double wearMultiplier(const std::string& mode, double laps);

}  // namespace rove
