#include "rove/weather.h"

#include <algorithm>
#include <cmath>

#include "rove/race.h"
#include "rove/track.h"

namespace rove {

namespace {
constexpr double RAIN_RATE = 0.018;
constexpr double RAIN_SLEW = 0.05;
constexpr double LINE_DRY = 0.4;
}  // namespace

void initWeather(Race& race, const std::string& modeIn) {
  const Track& track = race.track;
  const int N = track.N;
  Weather& wx = race.weather;
  const bool known = modeIn == "dry" || modeIn == "dynamic" || modeIn == "rain" || modeIn == "wet";
  wx = Weather();
  wx.mode = known ? modeIn : "dry";
  wx.ambient = race.ambient;
  track.wet.assign(N, 0);
  track.rainNow = 0;
  double w0 = 0;
  if (wx.mode == "wet") { w0 = 0.85; }
  else if (wx.mode == "rain") { w0 = 0.5; wx.rain = 0.7; wx.target = 0.7; }
  else if (wx.mode == "dynamic") {
    Rng& r = race.rand;
    const bool startWet = r() < 0.4;
    w0 = startWet ? 0.3 + r() * 0.5 : 0;
    wx.rain = startWet ? 0.5 + r() * 0.5 : 0;
    wx.target = wx.rain;
    double t = 50 + r() * 70;
    for (int k = 0; k < 6; k++) {
      const bool wet = k % 2 == 0 ? !startWet : startWet;
      wx.plan.push_back({t, wet ? 0.35 + r() * 0.65 : 0.0});
      t += 80 + r() * 160;
    }
    wx.nextChange = wx.plan[0].first;
  }
  for (int i = 0; i < N; i++) track.wet[i] = std::max(w0, track.baseWet.empty() ? 0.0 : track.baseWet[i]);
  track.rainNow = wx.rain;
  wx.wetAvg = w0;
}

void updateWeather(Race& race, double dt) {
  Weather& wx = race.weather;
  const Track& track = race.track;
  const int N = track.N;
  if (wx.mode == "dynamic" && race.time >= wx.nextChange) {
    if (wx.phase < (int)wx.plan.size()) {
      wx.target = wx.plan[wx.phase].second; wx.phase++;
      wx.nextChange = wx.phase < (int)wx.plan.size() ? wx.plan[wx.phase].first : 1e300;
    }
  }
  if (wx.rain < wx.target) wx.rain = std::min(wx.target, wx.rain + RAIN_SLEW * dt);
  else if (wx.rain > wx.target) wx.rain = std::max(wx.target, wx.rain - RAIN_SLEW * dt);
  const double dryRate = (0.0022 + 0.00012 * (wx.ambient - 20)) * (1 - wx.rain);
  const double gain = wx.rain * RAIN_RATE;
  const bool hasBase = !track.baseWet.empty();
  double sum = 0;
  for (int i = 0; i < N; i++) {
    double w = track.wet[i] + (gain - dryRate) * dt;
    if (w > 1) w = 1; else if (w < 0) w = 0;
    if (hasBase && w < track.baseWet[i]) w = track.baseWet[i];
    track.wet[i] = w;
    sum += w;
  }
  wx.wetAvg = sum / N;
  track.rainNow = wx.rain;
}

double wetAt(const Track& track, const TrackQuery& q) {
  if (track.wet.empty()) return 0;
  const int i = q.i >= 0 ? q.i : 0;
  double w = track.wet[i];
  if (w > 0 && std::abs(q.d - track.line.off[i]) < 1.8) w *= 1 - LINE_DRY * (1 - track.rainNow);
  return w;
}

}  // namespace rove
