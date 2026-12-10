#include "rove/tyres.h"

#include <algorithm>
#include <cmath>
#include <string>

namespace rove {

namespace {
struct CSpec { const char* id; double grip, wear, optLo, optHi, heat; };
// the five dry compounds, C1 (hardest) .. C5 (softest)
const CSpec C_COMPOUNDS[5] = {
    {"C1", 0.935, 0.42, 92, 120, 0.9}, {"C2", 0.962, 0.58, 88, 114, 0.94}, {"C3", 1.0, 1.0, 85, 108, 1.0},
    {"C4", 1.045, 1.75, 78, 100, 1.08}, {"C5", 1.075, 2.45, 72, 95, 1.14},
};
const CSpec& spec(const char* id) {
  for (const CSpec& c : C_COMPOUNDS) if (std::string(c.id) == id) return c;
  return C_COMPOUNDS[2];
}
CompoundInfo nominate(const char* id, const char* label, char s, unsigned color, const char* cId) {
  const CSpec& c = spec(cId);
  return {id, label, s, color, cId, c.grip, c.wear, c.optLo, c.optHi, c.heat};
}
TrackProfile g_profile = {"park", "Rove Park", "C4", "C3", "C2", 1.0, 32};
CompoundInfo COMPOUNDS[5] = {
    nominate("soft", "Soft", 'S', 0xff3b30, g_profile.soft),
    nominate("medium", "Medium", 'M', 0xffd21f, g_profile.medium),
    nominate("hard", "Hard", 'H', 0xf2f4f8, g_profile.hard),
    // rain tyres: the same on every circuit
    {"inter", "Intermediate", 'I', 0x2bd96a, "INT", 0.86, 1.4, 55, 82, 0.95},
    {"wet", "Wet", 'W', 0x3d8bff, "WET", 0.78, 1.1, 45, 75, 0.9},
};
constexpr double WEAR_BASE = 3.3e-4;
constexpr double THERMAL_RATE = 2.5;
}  // namespace

const CompoundInfo& compoundInfo(Compound c) { return COMPOUNDS[(int)c]; }

void setTrackProfile(const TrackProfile& p) {
  g_profile = p;
  COMPOUNDS[0] = nominate("soft", "Soft", 'S', 0xff3b30, p.soft);
  COMPOUNDS[1] = nominate("medium", "Medium", 'M', 0xffd21f, p.medium);
  COMPOUNDS[2] = nominate("hard", "Hard", 'H', 0xf2f4f8, p.hard);
}
const TrackProfile& trackProfile() { return g_profile; }

Compound compoundFromId(const std::string& id, Compound fallback) {
  for (int i = 0; i < 5; i++) if (id == COMPOUNDS[i].id) return (Compound)i;
  return fallback;
}

double wetGripFactor(Compound c, double w, double v) {
  if (w <= 0) return 1;
  double f;
  if (c == Compound::Wet) f = 1 + 0.14 * w;
  else if (c == Compound::Inter) f = 1 - 0.1 * w;
  else f = 1 - 0.62 * w;
  const double deep = w > 0.5 ? (w - 0.5) * 2 : 0;
  const double fast = v > 45 ? std::min(1.0, (v - 45) / 35) : 0;
  f *= 1 - (c == Compound::Wet ? 0.06 : c == Compound::Inter ? 0.12 : 0.22) * deep * fast;
  return f;
}

Tyres freshTyres(Compound c, double temp) {
  Tyres t;
  t.compound = c; t.wearF = t.wearR = 1; t.tempF = t.tempR = temp;
  return t;
}

double wearGrip(double w) {
  if (w >= 0.3) return 0.93 + 0.07 * ((w - 0.3) / 0.7);
  const double x = std::max(0.0, w) / 0.3;
  return 0.55 + 0.38 * x * std::sqrt(x);
}

double wobble(double w) { return w < 0.25 ? (0.25 - std::max(0.0, w)) / 0.25 : 0; }

double tempGrip(double T, const CompoundInfo& c) {
  double off = T < c.optLo ? c.optLo - T : T > c.optHi ? (T - c.optHi) * 1.4 : 0;
  return std::max(0.8, 1 - 0.0042 * off);
}

double axleGrip(const Tyres& t, bool front, double wet, double v) {
  const CompoundInfo& c = compoundInfo(t.compound);
  return c.grip * wearGrip(front ? t.wearF : t.wearR) * tempGrip(front ? t.tempF : t.tempR, c) * wetGripFactor(t.compound, wet, v);
}

void updateAxle(Tyres& t, bool front, double usage, double slide, double speed, double dt, double wearMult, double wet, double rain) {
  const CompoundInfo& c = compoundInfo(t.compound);
  double v = speed / 60;
  const double um = std::min(1.5, usage);
  const double u2 = um * um;
  double& T = front ? t.tempF : t.tempR;
  const double sat = std::min(1.0, std::max(0.0, (165 - T) / 45));
  const double heat = c.heat * (3.4 * u2 * v + 2.0 * v + 11 * slide) * sat * (1 - 0.35 * wet);
  const double ambient = g_profile.ambient - 10 * rain - 6 * wet;
  double cool = (T - ambient) * 0.022 * (1 + v * 0.8);
  T = T + (heat - cool) * THERMAL_RATE * dt;   // the tread follows heating / cooling within seconds
  if (wearMult > 0) {
    double over = T > c.optHi ? 1 + (T - c.optHi) * 0.02 : 1;
    const double dryK = t.compound == Compound::Inter ? 1 + 2.5 * std::max(0.0, 0.3 - wet) / 0.3 : t.compound == Compound::Wet ? 1 + 3.5 * std::max(0.0, 0.5 - wet) / 0.5 : 1 - 0.5 * wet;
    double dw = WEAR_BASE * wearMult * c.wear * g_profile.abrasion * over * dryK * (0.35 * v + 2.4 * u2 * v + 3.5 * slide) * dt;
    double& w = front ? t.wearF : t.wearR;
    w = std::max(0.0, w - dw);
  }
}

double wearMultiplier(const std::string& mode, double laps) {
  if (mode == "off") return 0;
  if (mode == "real") return 1;
  return std::min(5.0, std::max(1.0, MEDIUM_LIFE_1X / (1.6 * std::max(1.0, laps))));   // cliff at ~1.6 race distances, capped
}

}  // namespace rove
