#include "rove/car.h"

#include <algorithm>
#include <cmath>

#include "rove/ai.h"
#include "rove/events.h"
#include "rove/detmath.h"
#include "rove/weather.h"

namespace rove {

// ---- vehicle classes (config.js VEHICLES)
namespace {
const VehicleClass VEHICLES[] = {
    {"formula",
     {5.4, 2.0, 3.4, 800, 2100, 1.02, {-1.85, 0.0, 1.85}, 0.52},
     {12.8, 640, 0.00094, 0.32, 19.5, 0.0043, 23, 0.0036, 11, 15, 22.2, 94, 1.7, 1.5, true},
     {1.87, 1.53, 3.4, 0.27, 0.40, 0.6, 1, 1, 1.6, 1.55, 0.52, 0.27, 0.10, 0, 0, 0.57},
     {19, 32, 44, 56, 67, 77, 85, 95}, 8,
     {-300, -185, 185, 300, 11.5, 2.0, 0.5, 1.5, -230, 230, 144},
     {7.4, 1.9, 420, 120, 0.0036, 0.0050, 0.0030, 8.5, 9.5, 5, 2.6, 9, 10.5, 5, 3.5, 0.0065, 1.15, -1, 5}},
    // racing kart: ~165 kg with the driver, no downforce, ~110 km/h, very direct steering
    {"kart",
     {1.9, 1.4, 1.06, 165, 80, 0.62, {-0.42, 0.0, 0.42}, 0.42},
     {9.0, 125, 0.0042, 0.25, 17.5, 0, 13.5, 0, 11, 4, 13.9, 31, 0.12, 0.3, false},
     {0.615, 0.445, 1.06, 0.2, 0.40, 0.5, 0.93, 1.14, 1.1, 1.24, 0.3, 0.32, 0.12, 1, 14, 0.25},
     {9, 14, 18.5, 22.5, 26.5, 31, 31, 31}, 6,
     {-110, -70, 70, 110, 8, 1.5, 0.4, 1.1, -90, 90, 62},
     {4.2, 0.8, 150, 50, 0.012, 0.025, 0.02, 4, 6, 3, 1.6, 5, 5.5, 2.6, 2.0, 0.03, 0.75, 0.3, 1.5}},
};
std::string gVehicle;
}  // namespace

CarDims CAR;
PhysTuning PHYS;
PitGeometry PIT;
TrackGeometry GEO;
std::array<double, 8> GEAR_LIMITS;
int GEAR_COUNT = 8;

const std::string& activeVehicle() { return gVehicle; }

namespace {
void applySim(const SimGeometry& g);
}  // namespace

void useVehicle(const std::string& wanted) {
  const VehicleClass* v = &VEHICLES[0];
  for (const auto& c : VEHICLES) if (wanted == c.id) v = &c;
  if (gVehicle == v->id) return;
  gVehicle = v->id;
  CAR = v->car; PHYS = v->phys; PIT = v->pit; GEO = v->geo;
  GEAR_LIMITS = v->gears; GEAR_COUNT = v->gearCount;
  applySim(v->sim);
}

SetupFactors setupFactors(const CarSetup& s) {
  SetupFactors f;
  if (s.wing == 5 && s.brakeBias == 60 && s.gearing == 0 && s.ride == 5) return f;
  const double w = s.wing - 5, g = s.gearing, r = s.ride - 5;
  f.on = true;
  f.down = (1 + 0.03 * w) * (1 + 0.008 * r);
  f.drag = 1 + 0.05 * w;
  f.bias = s.brakeBias / 100.0;
  f.gearLo = 1 + 0.035 * g;
  f.gearHi = 1 - 0.03 * g;
  f.rough = 1 + 0.25 * r;
  f.crest = 1 + 0.05 * r;
  return f;
}
double setupPull(const SetupFactors& su, double u) {
  const double t = u <= 40 ? 0 : u >= 70 ? 1 : (u - 40) / 30;
  return su.gearLo + (su.gearHi - su.gearLo) * t;
}

namespace {
/** Manual gearbox: share of the engine's pull available in the chosen gear (1 in automatic mode). */
double gearPower(const Car& car, double v) {
  if (!car.manual || car.manualGear <= 1) return 1;
  const double low = GEAR_LIMITS[car.manualGear - 2] * 0.6;
  return clampd(std::abs(v) / low, 0.25, 1);
}
constexpr double G = 9.81;
inline double sgn(double v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }
inline double approach(double cur, double target, double rate, double dt) {
  double d = target - cur, m = rate * dt;
  return std::abs(d) <= m ? target : cur + sgn(d) * m;
}

// Simulation constants: mu * (g + down * v^2) reproduces PHYS.gripBase + PHYS.gripAero * v^2,
// so the precomputed racing-line speed profile stays valid. Filled by useVehicle().
struct SimConst {
  double a = 0, b = 0, L = 0, h = 0;
  double mu = 0, down = 0;
  double aeroF = 0.40, B = 23.5, C = 1.3, brakeBias = 0.6, baseMass = 0;
  double gripF = 1, gripR = 1, trackF = 0, trackR = 0, rollF = 0, hLat = 0, loadSens = 0, axleK = 0, proBias = 0;
  int solidAxle = 0;
};
SimConst SIM;

void applySim(const SimGeometry& g) {
  SIM.a = g.a; SIM.b = g.b; SIM.L = g.L; SIM.h = g.h; SIM.aeroF = g.aeroF; SIM.brakeBias = g.brakeBias;
  SIM.gripF = g.gripF; SIM.gripR = g.gripR; SIM.trackF = g.trackF; SIM.trackR = g.trackR; SIM.rollF = g.rollF;
  SIM.hLat = g.hLat; SIM.loadSens = g.loadSens; SIM.solidAxle = g.solidAxle; SIM.axleK = g.axleK; SIM.proBias = g.proBias;
  SIM.mu = PHYS.gripBase / G;
  SIM.down = PHYS.gripAero / (PHYS.gripBase / G);
  SIM.baseMass = CAR.mass;
}
// the formula class is active from the start (after SIM above has been initialised)
struct InitFormula { InitFormula() { useVehicle("formula"); } } initFormula;

inline double pac(double alpha, double fmax) { return fmax * dsin(SIM.C * datan(SIM.B * alpha)); }
// Simulator mode: the stricter tyre curve (peak slip ~6.5 deg, ~76 % grip when fully sliding)
inline double pacPro(double alpha, double fmax) { return fmax * dsin(1.45 * datan(17 * alpha)); }
// Simulator mode: tyre load sensitivity - a wheel loaded above its static load grips less per newton
inline double loadMu(double fz, double fz0) { return clampd(1 - SIM.loadSens * (fz / fz0 - 1), 0.6, 1.25); }

struct Combined { double fx = 0, fy = 0, slip = 0, cut = 0; };

// Split a longitudinal force request against the remaining tyre force (friction ellipse).
Combined combine(double req, double fy, double fmax, bool assist, double minFrac = 0.22, double roomFrac = 0.96) {
  Combined o;
  if (fmax < 1) return o;
  if (assist) {
    double room = std::sqrt(std::max(0.0, fmax * fmax - fy * fy));
    double lim = std::max(minFrac * fmax, roomFrac * room);
    if (std::abs(req) > lim) { o.cut = 1 - lim / std::abs(req); req = sgn(req) * lim; }
  }
  double ra = std::abs(req);
  if (ra > fmax) {
    o.fx = sgn(req) * 0.84 * fmax;
    o.fy = clampd(fy, -0.3 * fmax, 0.3 * fmax);
    o.slip = std::min(1.0, 0.45 + (ra / fmax - 1) * 2);
    return o;
  }
  double fyMax = std::sqrt(fmax * fmax - ra * ra);
  o.fx = req; o.fy = clampd(fy, -fyMax, fyMax); o.slip = 0;
  return o;
}

void stepSim(Car& car, double dt, const SurfaceInfo& surf) {
  const double thr = car.throttle, brk = car.brake;
  const double h = car.heading;
  const double fx = dsin(h), fz = dcos(h), rx = -fz, rz = fx;
  const double u = car.vx * fx + car.vz * fz;
  const double v = car.vx * rx + car.vz * rz;
  const double speed = dhypot(u, v);
  const double m = SIM.baseMass + car.fuel;
  double r = car.yawRate + car.spin;
  car.spin = 0;

  // steering: full input = a bit beyond the grip limit at this speed (pad/keyboard friendly)
  const double vv = std::max(std::abs(u), 1.0);
  // full lock = geometric angle for the grip limit + a slip allowance that shrinks with speed
  // (Simulator mode: more lock than the grip allows, so the car can be overdriven)
  const bool pro = car.pro;
  const double dFull = pro
      ? std::min(CAR.steerLock, (SIM.L * latLimit(vv) * 1.35) / (vv * vv) + 0.05 + 0.075 * clampd(1 - vv / 50, 0, 1))
      : std::min(CAR.steerLock, (SIM.L * latLimit(vv) * 0.98) / (vv * vv) + 0.035 + 0.075 * clampd(1 - vv / 50, 0, 1));
  const Damage& dm = car.dmg;
  double delta = car.steer * dFull + 0.05 * (dm.susp[1] - dm.susp[0]);  // bent front suspension pulls
  const double uAbs = std::max(std::abs(u), 5.0);
  const double vFa = v - r * SIM.a, vRa = v + r * SIM.b;
  const double betaF = datan2(vFa, uAbs), betaR = datan2(vRa, uAbs);
  if (car.assist.stab && u > 3) delta = clampd(delta, betaF - 0.13, betaF + 0.13);
  const double aF = betaF - delta * (u >= 0 ? 1 : -1);
  const double aR = betaR;

  // loads
  const SetupFactors& su = car.su;
  double down = SIM.baseMass * SIM.down * speed * speed;  // N  (SIM.down is m/s^2 per (m/s)^2)
  if (su.on) down *= su.down;
  const AeroFactors af = aeroFactors(dm);
  const double downF = down * SIM.aeroF * af.front, downR = down * (1 - SIM.aeroF) * af.rear * (1 - 0.35 * car.drs);
  const double dz = (m * car.axF * SIM.h) / SIM.L;
  // hills: a crest lightens the car, a compression presses it down; a slope pulls along the road
  const double slope = car.q.slope;
  const double loadK = su.on ? clampd(1 + ((u * u * car.q.vk) / G) * su.crest, 0.55, 1.45) : clampd(1 + (u * u * car.q.vk) / G, 0.55, 1.45);
  const double FzF = std::max(0.15 * m * G, ((m * G * SIM.b) / SIM.L) * loadK + downF - dz);
  const double FzR = std::max(0.15 * m * G, ((m * G * SIM.a) / SIM.L) * loadK + downR + dz);
  car.tyreClock += dt;
  const double wbF = wobble(car.tyres.wearF), wbR = wobble(car.tyres.wearR), tck = car.tyreClock;
  const double gF = axleGrip(car.tyres, true, car.wet, speed) * surf.grip * (1 - 0.14 * wbF * (0.5 + 0.5 * tri(tck * 1.8)));
  const double gR = axleGrip(car.tyres, false, car.wet, speed) * surf.grip * (1 - 0.14 * wbR * (0.5 + 0.5 * tri(tck * 1.55 + 0.2)));
  const double pF = std::max(dm.punct[0], dm.punct[1]), pR = std::max(dm.punct[2], dm.punct[3]);
  // lateral load transfer onto the outside wheels (per axle by the roll stiffness share): a kart's inside
  // rear lifts in fast corners; Simulator mode adds load sensitivity - an unevenly loaded axle grips less
  double gzF = FzF, gzR = FzR, rIn = 0;
  if (pro || SIM.solidAxle) {
    const double dLat = m * std::abs(car.accelLat) * SIM.hLat;
    const double tF = (dLat * SIM.rollF) / SIM.trackF, tR = (dLat * (1 - SIM.rollF)) / SIM.trackR;
    const double f0 = (m * G * SIM.b) / SIM.L / 2, r0 = (m * G * SIM.a) / SIM.L / 2;
    const double fIn = std::max(0.0, FzF / 2 - tF), fOut = FzF - fIn;
    rIn = std::max(0.0, FzR / 2 - tR);
    const double rOut = FzR - rIn;
    if (pro) {
      gzF = fIn * loadMu(fIn, f0) + fOut * loadMu(fOut, f0);
      gzR = rIn * loadMu(rIn, r0) + rOut * loadMu(rOut, r0);
    }
    car.liftR = 1 - rIn / std::max(1.0, FzR / 2);
  } else {
    car.liftR = 0;
  }
  const double FmF = SIM.mu * SIM.gripF * gzF * gF * (1 - 0.45 * pF) * (1 - 0.15 * std::max(dm.susp[0], dm.susp[1]));
  const double FmR = SIM.mu * SIM.gripR * gzR * gR * (1 - 0.45 * pR) * (1 - 0.15 * std::max(dm.susp[2], dm.susp[3]));

  const double FyF0 = pro ? -pacPro(aF, FmF) : -pac(aF, FmF);
  const double FyR0 = pro ? -pacPro(aR, FmR) : -pac(aR, FmR);

  // longitudinal requests
  const double sgnU = u >= 0 ? 1 : -1;
  double drive = 0;
  if (thr > 0.02 && u > -0.8) drive = thr * std::min(m * 15, (SIM.baseMass * PHYS.power) / std::max(u, 3.0)) * surf.power * gearPower(car, u);
  if (su.on) drive *= setupPull(su, u);
  double cap = car.limiter ? std::min(PHYS.pitLimit, car.speedCap) : car.speedCap;
  if (car.manual) cap = std::min(cap, GEAR_LIMITS[car.manualGear - 1]);   // rev limiter
  if (u > cap - 1.5) drive *= u > cap ? 0 : 0.25;
  drive *= 1 - car.hb;
  double brakeTotal = 0;
  if (brk > 0.02 && u > 0.3) brakeTotal = brk * 1.12 * SIM.mu * (m * G + down);
  if (thr > 0.02 && u < -0.3) brakeTotal = std::max(brakeTotal, thr * m * 8);
  if (u > cap + 0.5) brakeTotal += m * std::min(10.0, (u - cap) * 4);
  if (brk > 0.02 && u <= 0.8 && thr < 0.02)
    drive = -brk * 7.5 * m * std::max(0.0, 1 - std::max(0.0, -u) / PHYS.reverseMax) * surf.power;
  const double bias = su.on ? su.bias : pro ? SIM.proBias : SIM.brakeBias;
  const double bF = brakeTotal * bias;
  const double bR = brakeTotal * (1 - bias) + (car.hb > 0.05 && std::abs(u) > 1 ? car.hb * m * 30 : 0);

  Combined CF = combine(-sgnU * bF, FyF0, FmF, car.assist.abs);
  const double rearReq = drive - sgnU * bR;
  const bool rearAssist = car.hb > 0.05 ? false : rearReq > 0 ? car.assist.tc : car.assist.abs;
  Combined CR = combine(rearReq, FyR0, FmR, rearAssist, rearReq > 0 ? 0.06 : 0.15, rearReq > 0 ? 0.96 : 0.85);
  car.tcCut = rearReq > 0 ? CR.cut : 0;
  car.absOn = std::max(CF.cut, rearReq < 0 ? CR.cut : 0.0);

  // body forces and yaw moment
  const double cd = dcos(delta), sd = dsin(delta);
  const double FfF = CF.fx * cd - CF.fy * sd, FrF = CF.fx * sd + CF.fy * cd;
  double Ff = FfF + CR.fx;
  const double Fr = FrF + CR.fy;
  double Mr = SIM.a * FrF - SIM.b * CR.fy;
  if (u > 0.5) {
    for (int w = 0; w < 4; w++) {
      if (!(dm.punct[w] != 0)) continue;
      const double res = m * 0.8 * dm.punct[w];
      Ff -= res;
      Mr += ((w & 1) ? 0.8 : -0.8) * res;
    }
    Mr += 9000 * (dm.susp[3] - dm.susp[2]) * std::min(1.0, u / 30);
    Mr += 7000 * std::max(wbF, wbR) * tri(tck * 1.13) * std::min(1.0, u / 30);
  }
  // solid rear axle (kart): both rear wheels turn at the same speed, so in a corner the inside one scrubs
  // and holds the yaw back - until it lifts off the ground
  if (SIM.solidAxle && rIn > 0 && u > 0.5) {
    const double slipL = (std::abs(r) * SIM.trackR) / std::max(u, 3.0);
    const double fs = std::min(SIM.mu * rIn * gR, SIM.axleK * slipL * rIn);
    Mr += (r > 0 ? 1 : r < 0 ? -1 : 0) * fs * SIM.trackR;
    Ff -= 0.5 * fs;
  }
  if (car.assist.stab && u > 5) {
    double ex = aR - clampd(aR, -0.08, 0.08);
    Mr += 150000 * ex;
  }
  const double roll = m * PHYS.rolling;

  const double ax = Ff / m - G * slope, ay = Fr / m;
  const double nvx = car.vx + (fx * ax + rx * ay) * dt + car.q.nx * car.wind * dt;
  const double nvz = car.vz + (fz * ax + rz * ay) * dt + car.q.nz * car.wind * dt;

  double nr = r - (Mr / CAR.inertia) * dt;
  const double kb = clampd((std::abs(u) - 1.5) / 4.5, 0, 1);
  const double rKin = -(u * dtan(car.steer * CAR.steerLock)) / SIM.L;
  nr = rKin + (nr - rKin) * kb;
  nr = clampd(nr, -6, 6);
  car.yawRate = nr;
  car.heading += nr * dt;

  const double nfx = dsin(car.heading), nfz = dcos(car.heading), nrx = -nfz, nrz = nfx;
  double nu = nvx * nfx + nvz * nfz;
  double nv = nvx * nrx + nvz * nrz;
  if (kb < 1) nv *= kb + (1 - kb) / (1 + 10 * dt);  // decay without exp(): bit-identical in JS and C++
  if (brakeTotal > 0 && nu * u < 0) nu = 0;
  const double rd = (roll / m) * dt;
  nu = std::abs(nu) <= rd ? 0 : nu - sgn(nu) * rd;
  const double dragC = su.on ? PHYS.drag * su.drag : PHYS.drag;
  const double dragK = std::max(0.0, 1 - (dragC * (1 - 0.45 * car.tow) * af.drag * (1 - 0.2 * car.drs) * (SIM.baseMass / m) * speed + surf.drag) * dt);
  nu *= dragK; nv *= dragK;
  const double vx = nfx * nu + nrx * nv, vz = nfz * nu + nrz * nv;

  car.axF += ((nu - u) / dt - car.axF) * std::min(1.0, 12 * dt);
  car.accelLong += ((nu - u) / dt - car.accelLong) * std::min(1.0, 8 * dt);
  car.accelLat += (-nr * nu - car.accelLat) * std::min(1.0, 8 * dt);
  car.vx = vx; car.vz = vz;
  car.x += vx * dt; car.z += vz * dt;
  car.vf = nu; car.vl = nv;
  car.speed = dhypot(vx, vz);

  const double slideF = CF.slip + std::max(0.0, std::abs(aF) - 0.13) * 4;
  const double slideR = CR.slip + std::max(0.0, std::abs(aR) - 0.11) * 4;
  car.lockF = CF.slip; car.lockR = CR.slip;
  car.slipF = aF; car.slipR = aR;
  if (car.speed > 1) {
    updateAxle(car.tyres, true, dhypot(CF.fx, CF.fy) / std::max(1.0, FmF), std::min(1.0, slideF), car.speed, dt, car.wearMult, car.wet, car.rain);
    updateAxle(car.tyres, false, dhypot(CR.fx, CR.fy) / std::max(1.0, FmR), std::min(1.0, slideR), car.speed, dt, car.wearMult, car.wet, car.rain);
  }
  car.slide = std::min(1.0, std::max(slideF, slideR) * 1.4 + std::max(0.0, std::abs(nv) - 2.5) / 5);
  car.yawCap = std::max(0.05, (latLimit(std::max(4.0, std::abs(nu))) * std::min(gF, gR)) / std::max(4.0, std::abs(nu)));
  const double rx2 = CR.fx / std::max(1.0, FmR);
  car.latFactor = std::sqrt(std::max(0.0, 1 - rx2 * rx2));
}

void stepArcade(Car& car, double dt, const SurfaceInfo& surf) {
  const double h = car.heading;
  const double fx = dsin(h), fz = dcos(h), rx = -fz, rz = fx;
  const double vf = car.vx * fx + car.vz * fz;
  const double vl = car.vx * rx + car.vz * rz;
  const double speed = dhypot(car.vx, car.vz);
  const double thr = car.throttle, brk = car.brake;

  const double maxPunct = std::max({car.dmg.punct[0], car.dmg.punct[1], car.dmg.punct[2], car.dmg.punct[3]});
  const double gf = car.gripFactor() * (1 - 0.12 * car.damage) * (1 - 0.3 * maxPunct);
  const double slopeA = car.q.slope;
  const double loadKA = clampd(1 + (vf * vf * car.q.vk) / G, 0.55, 1.45);
  const double gripMax = (PHYS.gripBase * loadKA + (car.su.on ? PHYS.gripAero * car.su.down : PHYS.gripAero) * speed * speed) * surf.grip * gf;

  double engineA = 0, brakeA = 0;
  if (thr > 0.02) {
    if (vf < -0.8) brakeA = thr * gripMax * 0.6;
    else engineA = thr * std::min(PHYS.accelMax, PHYS.power / std::max(vf, 3.0)) * surf.power * gearPower(car, vf);
    if (car.su.on) engineA *= setupPull(car.su, vf);
  }
  if (brk > 0.02) {
    if (vf > 0.8) brakeA = std::max(brakeA, brk * (PHYS.brakeBase + PHYS.brakeAero * speed * speed) * surf.grip);
    else if (thr < 0.02) engineA = -brk * 7.5 * std::max(0.0, 1 - std::max(0.0, -vf) / PHYS.reverseMax) * surf.power;
  }
  engineA *= 1 - car.hb;
  brakeA += car.hb * 9;
  double capA = car.limiter ? std::min(PHYS.pitLimit, car.speedCap) : car.speedCap;
  if (car.manual) capA = std::min(capA, GEAR_LIMITS[car.manualGear - 1]);   // rev limiter
  if (vf > capA - 1.5) {
    engineA *= vf > capA ? 0 : 0.25;
    if (vf > capA + 0.5) brakeA += std::min(10.0, (vf - capA) * 4);
  }

  const double used = std::max(std::abs(engineA) * 0.75, brakeA);
  const double f = std::min(0.88, used / (gripMax * 1.05));
  const double latFactor = std::sqrt(1 - f * f);
  car.latFactor = latFactor;

  double nvf = vf + (engineA - G * slopeA) * dt;
  const double dec = (brakeA + PHYS.rolling) * dt;
  if (std::abs(nvf) <= dec) nvf = 0; else nvf -= sgn(nvf) * dec;

  const double absV = std::abs(nvf);
  const double sg = nvf >= -0.05 ? 1 : -1;
  const double gripLat = gripMax * latFactor;
  const double kinMax = (absV * dtan(CAR.steerLock)) / CAR.wheelbase;
  const double gripYaw = gripLat / std::max(absV, 4.0);
  const double yawMag = std::min(kinMax, gripYaw);
  car.yawCap = std::max(0.05, yawMag);
  double yawTarget = -car.steer * sg * yawMag;
  if (car.hb > 0.05) yawTarget += -car.steer * car.hb * std::min(1.0, absV / 12) * 1.5;
  car.yawRate += (yawTarget - car.yawRate) * ((14 * dt) / (1 + 14 * dt));
  car.spin /= 1 + 2 * dt;
  car.heading += (car.yawRate + car.spin) * dt;

  const double wvx = fx * nvf + rx * vl, wvz = fz * nvf + rz * vl;
  const double nfx = dsin(car.heading), nfz = dcos(car.heading), nrx = -nfz, nrz = nfx;
  double vf2 = wvx * nfx + wvz * nfz;
  double vl2 = wvx * nrx + wvz * nrz;
  const double rearGrip = gripMax * (1 - 0.74 * car.hb);
  const double want = -vl2 * std::min(1.0, PHYS.lateralStiff * dt);
  const double cap = rearGrip * dt;
  vl2 += clampd(want, -cap, cap);
  const double scrub = std::max(0.0, std::abs(vl2) - 2) * 0.6 * dt;
  vf2 = vf2 > 0 ? std::max(0.0, vf2 - scrub) : std::min(0.0, vf2 + scrub);

  double vx = nfx * vf2 + nrx * vl2 + car.q.nx * car.wind * dt, vz = nfz * vf2 + nrz * vl2 + car.q.nz * car.wind * dt;
  const double dragK = std::max(0.0, 1 - ((car.su.on ? PHYS.drag * car.su.drag : PHYS.drag) * (1 - 0.45 * car.tow) * (1 - 0.2 * car.drs) * speed + surf.drag) * dt);
  vx *= dragK; vz *= dragK;

  car.accelLong += ((vf2 - vf) / dt - car.accelLong) * std::min(1.0, 8 * dt);
  car.accelLat += (((car.yawRate + car.spin) * -vf2) - car.accelLat) * std::min(1.0, 8 * dt);
  car.vx = vx; car.vz = vz;
  car.x += vx * dt; car.z += vz * dt;
  car.vf = vf2 * dragK; car.vl = vl2 * dragK;
  car.speed = dhypot(vx, vz);
  const double usage = std::min(1.2, dhypot(used, std::abs(car.yawRate * vf2)) / std::max(1.0, gripMax));
  const double sl = std::min(1.0, std::max(0.0, std::abs(vl2) - 1.5) / 4);
  updateAxle(car.tyres, true, usage, sl, car.speed, dt, car.wearMult, car.wet, car.rain);
  updateAxle(car.tyres, false, usage, sl, car.speed, dt, car.wearMult, car.wet, car.rain);
  car.slide = std::min(1.0, std::abs(vl2) / 4 + car.hb * (car.speed > 8 ? 0.8 : 0) + (brk > 0.9 && car.speed > 40 ? 0.3 : 0));
}

void updateGearbox(Car& car, double dt) {
  const double thr = car.throttle;
  const double av = std::abs(car.vf);
  int gear = 1;
  if (car.manual) gear = car.manualGear;
  else while (gear < GEAR_COUNT && av > GEAR_LIMITS[gear - 1]) gear++;
  const double hi = GEAR_LIMITS[gear - 1];
  const double lo = gear == 1 ? 0 : GEAR_LIMITS[gear - 2] * 0.74;
  double target = gear == 1 ? 0.12 + 0.88 * (av / hi) : 0.58 + 0.42 * clampd((av - lo) / (hi - lo), 0, 1);
  if (av < 2) target = 0.1 + 0.55 * thr;
  else target *= 0.9 + 0.1 * thr;
  car.rpmNorm += (target - car.rpmNorm) * std::min(1.0, 14 * dt);
  if (car.vf < -0.6) car.gear = -1;
  else if (av < 0.6 && thr < 0.05 && !car.manual) car.gear = 0;
  else car.gear = gear;
}

constexpr double WALL_E = 0.14, WALL_MU = 0.22, CAR_E = 0.2, CAR_MU = 0.18;

void wallImpulse(Car& car, double px, double pz, double nx, double nz, double pen, std::vector<RaceEvent>& events, Rng& rand) {
  car.x += nx * pen; car.z += nz * pen;
  const double r = CAR.circleR;
  const double cpx = px + nx * pen - nx * r, cpz = pz + nz * pen - nz * r;
  const double rxx = cpx - car.x, rzz = cpz - car.z;
  const double w = car.yawRate + car.spin;
  const double vcx = car.vx + w * rzz, vcz = car.vz - w * rxx;
  const double vn = vcx * nx + vcz * nz;
  if (vn >= 0) return;
  const double invM = 1 / CAR.mass, invI = 1 / CAR.inertia;
  const double rn = rzz * nx - rxx * nz;
  const double j = (-(1 + WALL_E) * vn) / (invM + rn * rn * invI);
  const double tx = -nz, tz = nx;
  const double vt = vcx * tx + vcz * tz;
  const double rt = rzz * tx - rxx * tz;
  double jt = -vt / (invM + rt * rt * invI);
  const double mj = WALL_MU * j;
  jt = clampd(jt, -mj, mj);
  const double Jx = j * nx + jt * tx, Jz = j * nz + jt * tz;
  car.vx += Jx * invM; car.vz += Jz * invM;
  car.spin = clampd(car.spin + (rzz * Jx - rxx * Jz) * invI, -4, 4);
  const double loss = clampd(-vn / 90, 0, 0.35);
  car.vx *= 1 - loss; car.vz *= 1 - loss;
  car.wallHit = 0.3;
  const double strength = -vn;
  applyImpact(car, cpx, cpz, strength, rand, events);
  if (strength > 1.5) {
    RaceEvent e{RaceEvent::Type::Wall};
    e.car = &car; e.strength = strength; e.x = cpx; e.z = cpz;
    events.push_back(e);
  }
}
}  // namespace

double latLimit(double v) { return SIM.mu * (G + SIM.down * v * v); }

Car::Car() { tyres = freshTyres(Compound::Medium); }
Car::~Car() = default;

void Car::place(double px, double pz, double h, double sp) {
  x = px; z = pz; heading = h;
  vx = dsin(h) * sp; vz = dcos(h) * sp;
  yawRate = 0; spin = 0; steer = 0; throttle = 0; brake = 0; hb = 0;
  speed = sp; vf = sp; vl = 0; slide = 0; surface = Surface::Asphalt;
  axF = 0;
  hint = -1;
}

double Car::gripFactor() const { return (axleGrip(tyres, true, wet, speed) + axleGrip(tyres, false, wet, speed)) / 2; }

void stepCar(Car& car, double dt, const Track& track, const Controls& ctl, std::vector<RaceEvent>* events) {
  track.query(car.x, car.z, car.hint, car.q);
  car.hint = car.q.i;
  car.surface = track.surface(car.q);
  car.y = car.q.h;
  // surface hazards (oil, dirt, bumps) scale the grip; crosswind zones push sideways
  const double hzGrip = track.hazardGrip(car.q);
  const SurfaceInfo surf0 = surfaceInfo(car.surface);
  SurfaceInfo surf = surf0;
  if (hzGrip != 1) surf.grip *= hzGrip;
  if (car.su.on && (hzGrip == 0.9 || car.surface == Surface::Curb)) {
    // bumps and curbs: a stiff car loses more grip there, a soft one less
    const double loss = (car.surface == Surface::Curb ? 1 - surf0.grip : 0) + (hzGrip == 0.9 ? 0.1 : 0);
    surf.grip = std::max(0.3, surf.grip - loss * (car.su.rough - 1));
  }
  car.wind = track.windAt(car.q.s);
  car.wet = wetAt(track, car.q); car.rain = track.rainNow;
  car.limiter = (car.isPlayer || car.limitPit) ? track.inPitLane(car.q) : false;
  car.drs += ((car.drsOpen ? 1 : 0) - car.drs) * std::min(1.0, 9 * dt);
  updateDamage(car, dt, events);

  if (car.hold) {
    car.vx = car.vz = 0; car.speed = car.vf = car.vl = 0;
    car.yawRate = car.spin = 0;
    car.steer = approach(car.steer, clampd(ctl.steer, -1, 1), 6, dt);
    car.throttle = approach(car.throttle, clampd(ctl.throttle, 0, 1), 7, dt);
    car.brake = approach(car.brake, clampd(ctl.brake, 0, 1), 9, dt);
    car.hb = 0; car.slide = 0; car.accelLong *= 0.9; car.accelLat *= 0.9;
    car.rpmNorm += (0.1 + 0.6 * car.throttle - car.rpmNorm) * std::min(1.0, 10 * dt);
    car.gear = car.manual ? car.manualGear : car.throttle > 0.05 ? 1 : 0;
    return;
  }

  // ---- manual gearbox: paddles / keys shift once per press; a downshift that would over-rev is refused
  if (car.manual) {
    const bool up = ctl.shiftUp, down = ctl.shiftDown;
    if (up && !car.shiftHeld && car.manualGear < GEAR_COUNT) car.manualGear++;
    else if (down && !car.shiftHeld && car.manualGear > 1 && std::abs(car.vf) < GEAR_LIMITS[car.manualGear - 2] * 1.06) car.manualGear--;
    car.shiftHeld = up || down;
  }

  const double speed0 = dhypot(car.vx, car.vz);
  const double steerTarget = clampd(ctl.steer, -1, 1);
  const bool releasing = steerTarget == 0 || sgn(steerTarget) != sgn(car.steer);
  const double steerRate = releasing ? 9 : 5.4 / (1 + speed0 / 55);
  car.steer = approach(car.steer, steerTarget, steerRate, dt);
  const double thrT = clampd(ctl.throttle, 0, 1), brkT = clampd(ctl.brake, 0, 1);
  car.throttle = approach(car.throttle, thrT, ctl.throttle > car.throttle ? 7 : 12, dt);
  car.brake = approach(car.brake, brkT, ctl.brake > car.brake ? 9 : 14, dt);
  car.hb = approach(car.hb, ctl.handbrake ? 1 : 0, 10, dt);

  if (car.model == PhysicsModel::Sim) stepSim(car, dt, surf);
  else stepArcade(car, dt, surf);
  car.wallHit = std::max(0.0, car.wallHit - dt);
  updateGearbox(car, dt);
}

void collideWalls(Car& car, const Track& track, std::vector<RaceEvent>& events, Rng& rand) {
  const double fx = dsin(car.heading), fz = dcos(car.heading);
  const double r = CAR.circleR;
  TrackQuery q;
  for (double oz : CAR.circleZ) {
    const double px = car.x + fx * oz, pz = car.z + fz * oz;
    track.query(px, pz, car.hint, q);
    const double d = q.d;
    double pen = 0, ns = 0;
    if (d + r > q.barR) { pen = d + r - q.barR; ns = -1; }
    else if (d - r < -q.barL) { pen = -q.barL - (d - r); ns = 1; }
    else if (q.wall) {
      const double wa = q.hw + PIT.wallA, wb = q.hw + PIT.wallB;
      if (d + r > wa && d - r < wb) {
        if (d < (wa + wb) / 2) { pen = d + r - wa; ns = -1; } else { pen = wb - (d - r); ns = 1; }
      }
    }
    if (pen > 0) wallImpulse(car, px, pz, q.nx * ns, q.nz * ns, pen, events, rand);
  }
}

void collideRocks(Car& car, const Track& track, std::vector<RaceEvent>& events, Rng& rand) {
  const auto& rocks = track.hazards.rocks;
  if (rocks.empty()) return;
  const double fx = dsin(car.heading), fz = dcos(car.heading);
  const double r = CAR.circleR;
  for (const Rock& rock : rocks) {
    const double ddx = car.x - rock.x, ddz = car.z - rock.z;
    if (ddx * ddx + ddz * ddz > (rock.r + 4) * (rock.r + 4)) continue;
    for (int k = 0; k < 3; k++) {
      const double px = car.x + fx * CAR.circleZ[k], pz = car.z + fz * CAR.circleZ[k];
      const double dx = px - rock.x, dz = pz - rock.z;
      const double dist = dhypot(dx, dz);
      const double pen = rock.r + r - dist;
      if (pen <= 0) continue;
      const double nx = dist > 1e-6 ? dx / dist : 1, nz = dist > 1e-6 ? dz / dist : 0;
      wallImpulse(car, px, pz, nx, nz, pen, events, rand);
    }
  }
}

void collideCars(Car& a, Car& b, std::vector<RaceEvent>& events, Rng& rand) {
  const double dx0 = a.x - b.x, dz0 = a.z - b.z;
  if (dx0 * dx0 + dz0 * dz0 > 49) return;
  const double r2 = CAR.circleR * 2;
  const double afx = dsin(a.heading), afz = dcos(a.heading);
  const double bfx = dsin(b.heading), bfz = dcos(b.heading);
  const double invM = 1 / CAR.mass, invI = 1 / CAR.inertia;
  double maxStrength = 0, hx = 0, hz = 0, appA = 0, appB = 0;
  for (int i = 0; i < 3; i++) {
    for (int j = 0; j < 3; j++) {
      const double pax = a.x + afx * CAR.circleZ[i], paz = a.z + afz * CAR.circleZ[i];
      const double pbx = b.x + bfx * CAR.circleZ[j], pbz = b.z + bfz * CAR.circleZ[j];
      const double dx = pax - pbx, dz = paz - pbz;
      const double d2 = dx * dx + dz * dz;
      if (d2 >= r2 * r2) continue;
      const double dist = std::sqrt(d2);
      double nx, nz;
      if (dist < 1e-4) { nx = 1; nz = 0; } else { nx = dx / dist; nz = dz / dist; }
      const double pen = r2 - dist;
      a.x += nx * pen * 0.5; a.z += nz * pen * 0.5;
      b.x -= nx * pen * 0.5; b.z -= nz * pen * 0.5;
      const double cx = (pax + pbx) * 0.5, cz = (paz + pbz) * 0.5;
      const double rax = cx - a.x, raz = cz - a.z, rbx = cx - b.x, rbz = cz - b.z;
      const double wa = a.yawRate + a.spin, wb = b.yawRate + b.spin;
      const double vax = a.vx + wa * raz, vaz = a.vz - wa * rax;
      const double vbx = b.vx + wb * rbz, vbz = b.vz - wb * rbx;
      const double rvx = vax - vbx, rvz = vaz - vbz;
      const double vn = rvx * nx + rvz * nz;
      if (vn >= 0) continue;
      const double rna = raz * nx - rax * nz, rnb = rbz * nx - rbx * nz;
      const double j0 = (-(1 + CAR_E) * vn) / (invM + invM + rna * rna * invI + rnb * rnb * invI);
      const double tx = -nz, tz = nx;
      const double vt = rvx * tx + rvz * tz;
      const double rta = raz * tx - rax * tz, rtb = rbz * tx - rbx * tz;
      double jt = -vt / (invM + invM + rta * rta * invI + rtb * rtb * invI);
      const double mj = CAR_MU * j0;
      jt = clampd(jt, -mj, mj);
      const double Jx = j0 * nx + jt * tx, Jz = j0 * nz + jt * tz;
      a.vx += Jx * invM; a.vz += Jz * invM;
      b.vx -= Jx * invM; b.vz -= Jz * invM;
      a.spin = clampd(a.spin + (raz * Jx - rax * Jz) * invI, -3.5, 3.5);
      b.spin = clampd(b.spin - (rbz * Jx - rbx * Jz) * invI, -3.5, 3.5);
      applyImpact(a, cx, cz, -vn, rand, events);
      applyImpact(b, cx, cz, -vn, rand, events);
      if (-vn > maxStrength) {
        maxStrength = -vn; hx = cx; hz = cz;
        // who drove into whom: each car's speed towards the other along the contact normal (n points b -> a)
        appA = -(vax * nx + vaz * nz); appB = vbx * nx + vbz * nz;
      }
    }
  }
  if (maxStrength > 1.2) {
    RaceEvent e{RaceEvent::Type::CarHit};
    e.car = &a; e.other = &b; e.strength = maxStrength; e.x = hx; e.z = hz;
    e.culprit = appA > appB ? &a : &b; e.blame = std::abs(appA - appB);
    events.push_back(e);
  }
}

}  // namespace rove
