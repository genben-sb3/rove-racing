// Deterministic math for the simulation.
// Built only from + - * / sqrt floor (exactly rounded per IEEE 754), so the JavaScript and the C++
// simulation (unreal/RoveRacing/Source/RoveSim/Public/rove/detmath.h - keep the two in sync!) produce
// bit-identical results. Engine/libm versions of sin, atan2, hypot ... differ in the last bit.
// Accuracy is ~1e-16, far beyond what the simulation needs.

const PI = 3.141592653589793;
const HALF_PI = 1.5707963267948966;
const TWO_PI = 6.283185307179586;
const SQRT3 = 1.7320508075688772;
const TAN_PI_12 = 0.2679491924311227;
const PI_6 = 0.5235987755982988;

/** sin(x) for |x| <= pi/2: Taylor series to x^25 (Horner). */
function sinCore(x) {
  const x2 = x * x;
  let p = 6.446950284384474e-26;           // 1/25!
  p = p * x2 - 3.868170170630684e-23;      // 1/23!
  p = p * x2 + 1.9572941063391263e-20;     // 1/21!
  p = p * x2 - 8.22063524662433e-18;       // 1/19!
  p = p * x2 + 2.8114572543455206e-15;     // 1/17!
  p = p * x2 - 7.647163731819816e-13;      // 1/15!
  p = p * x2 + 1.6059043836821613e-10;     // 1/13!
  p = p * x2 - 2.505210838544172e-8;       // 1/11!
  p = p * x2 + 2.7557319223985893e-6;      // 1/9!
  p = p * x2 - 1.984126984126984e-4;       // 1/7!
  p = p * x2 + 8.333333333333333e-3;       // 1/5!
  p = p * x2 - 0.16666666666666666;        // 1/3!
  return x + x * x2 * p;
}

export function dsin(x) {
  let r = x - TWO_PI * Math.floor(x / TWO_PI + 0.5);   // [-pi, pi]
  if (r > HALF_PI) r = PI - r;
  else if (r < -HALF_PI) r = -PI - r;
  return sinCore(r);
}

export function dcos(x) { return dsin(x + HALF_PI); }

export function dtan(x) { return dsin(x) / dcos(x); }

/** atan(x) for |x| <= tan(pi/12): Taylor series to x^25. */
function atanCore(x) {
  const x2 = x * x;
  let p = 1 / 25;
  p = p * x2 - 1 / 23;
  p = p * x2 + 1 / 21;
  p = p * x2 - 1 / 19;
  p = p * x2 + 1 / 17;
  p = p * x2 - 1 / 15;
  p = p * x2 + 1 / 13;
  p = p * x2 - 1 / 11;
  p = p * x2 + 1 / 9;
  p = p * x2 - 1 / 7;
  p = p * x2 + 1 / 5;
  p = p * x2 - 1 / 3;
  return x + x * x2 * p;
}

export function datan(x) {
  if (x !== x) return x;
  const neg = x < 0;
  let a = neg ? -x : x;
  let base = 0;
  let inv = false;
  if (a > 1) { a = 1 / a; inv = true; }
  if (a > TAN_PI_12) { a = (a * SQRT3 - 1) / (SQRT3 + a); base = PI_6; }
  let r = base + atanCore(a);
  if (inv) r = HALF_PI - r;
  return neg ? -r : r;
}

export function datan2(y, x) {
  if (x > 0) return datan(y / x);
  if (x < 0) return y >= 0 ? datan(y / x) + PI : datan(y / x) - PI;
  if (y > 0) return HALF_PI;
  if (y < 0) return -HALF_PI;
  return 0;
}

export function dhypot(x, y) { return Math.sqrt(x * x + y * y); }
