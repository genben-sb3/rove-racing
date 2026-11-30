#include "rove/tyres.h"

#include <algorithm>
#include <cmath>

namespace rove {

namespace {
const CompoundInfo COMPOUNDS[3] = {
    {"soft", "Soft", 'S', 0xff3b30, 1.045, 1.75, 78, 100, 1.08},
    {"medium", "Medium", 'M', 0xffd21f, 1.0, 1.0, 85, 108, 1.0},
    {"hard", "Hard", 'H', 0xf2f4f8, 0.962, 0.58, 88, 114, 0.94},
};
constexpr double AMBIENT = 32;
constexpr double WEAR_BASE = 1.45e-3;
}  // namespace

const CompoundInfo& compoundInfo(Compound c) { return COMPOUNDS[(int)c]; }

Compound compoundFromId(const std::string& id, Compound fallback) {
  for (int i = 0; i < 3; i++) if (id == COMPOUNDS[i].id) return (Compound)i;
  return fallback;
}

Tyres freshTyres(Compound c, double temp) {
  Tyres t;
  t.compound = c; t.wearF = t.wearR = 1; t.tempF = t.tempR = temp;
  return t;
}

double wearGrip(double w) {
  if (w >= 0.3) return 0.93 + 0.07 * ((w - 0.3) / 0.7);
  return 0.76 + 0.17 * (std::max(0.0, w) / 0.3);
}

double tempGrip(double T, const CompoundInfo& c) {
  double off = T < c.optLo ? c.optLo - T : T > c.optHi ? (T - c.optHi) * 1.4 : 0;
  return std::max(0.8, 1 - 0.0042 * off);
}

double axleGrip(const Tyres& t, bool front) {
  const CompoundInfo& c = compoundInfo(t.compound);
  return c.grip * wearGrip(front ? t.wearF : t.wearR) * tempGrip(front ? t.tempF : t.tempR, c);
}

void updateAxle(Tyres& t, bool front, double usage, double slide, double speed, double dt, double wearMult) {
  const CompoundInfo& c = compoundInfo(t.compound);
  double v = speed / 60;
  double u2 = std::pow(std::min(1.5, usage), 2);
  double heat = c.heat * (12.5 * u2 * v + 2.3 * v + 32 * slide);
  double& T = front ? t.tempF : t.tempR;
  double cool = (T - AMBIENT) * 0.022 * (1 + v * 0.8);
  T = T + (heat - cool) * dt;
  if (wearMult > 0) {
    double over = T > c.optHi ? 1 + (T - c.optHi) * 0.03 : 1;
    double dw = WEAR_BASE * wearMult * c.wear * over * (0.35 * v + 2.4 * u2 * v + 5 * slide) * dt;
    double& w = front ? t.wearF : t.wearR;
    w = std::max(0.0, w - dw);
  }
}

double wearMultiplier(const std::string& mode, double laps) {
  if (mode == "off") return 0;
  if (mode == "real") return 1;
  return std::max(1.0, 36 / std::max(1.0, laps));
}

}  // namespace rove
