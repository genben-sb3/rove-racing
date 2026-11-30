// Deterministic math for the simulation.
// Built only from + - * / sqrt floor (exactly rounded per IEEE 754), so the C++ and the JavaScript
// simulation (web/src/game/detmath.js - keep the two in sync!) produce bit-identical results.
// libm / JS-engine versions of sin, atan2, hypot ... differ in the last bit.
#pragma once
#include <cmath>

namespace rove {
namespace detail {
constexpr double PI = 3.141592653589793;
constexpr double HALF_PI = 1.5707963267948966;
constexpr double TWO_PI = 6.283185307179586;
constexpr double SQRT3 = 1.7320508075688772;
constexpr double TAN_PI_12 = 0.2679491924311227;
constexpr double PI_6 = 0.5235987755982988;

inline double sinCore(double x) {
  const double x2 = x * x;
  double p = 6.446950284384474e-26;
  p = p * x2 - 3.868170170630684e-23;
  p = p * x2 + 1.9572941063391263e-20;
  p = p * x2 - 8.22063524662433e-18;
  p = p * x2 + 2.8114572543455206e-15;
  p = p * x2 - 7.647163731819816e-13;
  p = p * x2 + 1.6059043836821613e-10;
  p = p * x2 - 2.505210838544172e-8;
  p = p * x2 + 2.7557319223985893e-6;
  p = p * x2 - 1.984126984126984e-4;
  p = p * x2 + 8.333333333333333e-3;
  p = p * x2 - 0.16666666666666666;
  return x + x * x2 * p;
}

inline double atanCore(double x) {
  const double x2 = x * x;
  double p = 1.0 / 25;
  p = p * x2 - 1.0 / 23;
  p = p * x2 + 1.0 / 21;
  p = p * x2 - 1.0 / 19;
  p = p * x2 + 1.0 / 17;
  p = p * x2 - 1.0 / 15;
  p = p * x2 + 1.0 / 13;
  p = p * x2 - 1.0 / 11;
  p = p * x2 + 1.0 / 9;
  p = p * x2 - 1.0 / 7;
  p = p * x2 + 1.0 / 5;
  p = p * x2 - 1.0 / 3;
  return x + x * x2 * p;
}
}  // namespace detail

inline double dsin(double x) {
  using namespace detail;
  double r = x - TWO_PI * std::floor(x / TWO_PI + 0.5);
  if (r > HALF_PI) r = PI - r;
  else if (r < -HALF_PI) r = -PI - r;
  return sinCore(r);
}
inline double dcos(double x) { return dsin(x + detail::HALF_PI); }
inline double dtan(double x) { return dsin(x) / dcos(x); }

inline double datan(double x) {
  using namespace detail;
  if (x != x) return x;
  const bool neg = x < 0;
  double a = neg ? -x : x;
  double base = 0;
  bool inv = false;
  if (a > 1) { a = 1 / a; inv = true; }
  if (a > TAN_PI_12) { a = (a * SQRT3 - 1) / (SQRT3 + a); base = PI_6; }
  double r = base + atanCore(a);
  if (inv) r = HALF_PI - r;
  return neg ? -r : r;
}

inline double datan2(double y, double x) {
  using namespace detail;
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + PI : datan(y / x) - PI;
  if (y > 0) return HALF_PI;
  if (y < 0) return -HALF_PI;
  return 0;
}

inline double dhypot(double x, double y) { return std::sqrt(x * x + y * y); }

}  // namespace rove
