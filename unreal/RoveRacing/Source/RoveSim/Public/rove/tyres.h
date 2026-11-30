// Tyre compounds, wear and temperature (per axle), plus fuel. Ported from web/src/game/tyres.js.
#pragma once
#include <array>
#include "rove/api.h"
#include <string>

namespace rove {

enum class Compound : int { Soft = 0, Medium = 1, Hard = 2 };

struct CompoundInfo {
  const char* id;
  const char* label;
  char shortName;
  unsigned color;     // 0xRRGGBB (sidewall marking)
  double grip, wear;
  double optLo, optHi;  // temperature window (deg C)
  double heat;
};

ROVESIM_API const CompoundInfo& compoundInfo(Compound c);
inline constexpr std::array<Compound, 3> COMPOUND_ORDER = {Compound::Soft, Compound::Medium, Compound::Hard};
ROVESIM_API Compound compoundFromId(const std::string& id, Compound fallback = Compound::Medium);

inline constexpr double BLANKET_TEMP = 78;
inline constexpr double FUEL_PER_LAP = 1.7;  // kg

struct Tyres {
  Compound compound = Compound::Medium;
  double wearF = 1, wearR = 1;      // 1 = new, 0 = destroyed
  double tempF = BLANKET_TEMP, tempR = BLANKET_TEMP;
};

ROVESIM_API Tyres freshTyres(Compound c = Compound::Medium, double temp = BLANKET_TEMP);
ROVESIM_API double wearGrip(double w);
ROVESIM_API double tempGrip(double T, const CompoundInfo& c);
ROVESIM_API double axleGrip(const Tyres& t, bool front);
ROVESIM_API void updateAxle(Tyres& t, bool front, double usage, double slide, double speed, double dt, double wearMult);
/** wear mode: "off" | "real" | "race" (scaled so a medium set lasts about half the race) */
ROVESIM_API double wearMultiplier(const std::string& mode, double laps);

}  // namespace rove
