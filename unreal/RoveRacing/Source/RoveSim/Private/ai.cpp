#include "rove/ai.h"

#include <cmath>
#include <limits>

#include "rove/pit.h"
#include "rove/rules.h"
#include "rove/detmath.h"

namespace rove {

AIDriver::AIDriver(Car& car, const Track& track, double skill_, double aggression_, double phase_)
    : skill(skill_), aggression(aggression_), phase(phase_), car_(car), track_(track) {}

const Controls& AIDriver::control(double dt, const std::vector<Car*>& cars, Mode mode) {
  Car& car = car_;
  const Track& track = track_;
  const RacingLine& line = track.line;
  const int N = track.N;
  const double L = track.length, ds = L / N;
  const TrackQuery& q = car.q;
  Controls& ctl = ctl_;
  ctl.handbrake = false;
  if (q.i < 0) { ctl.steer = 0; ctl.throttle = 0; ctl.brake = 0; return ctl; }
  time += dt;

  const double vf = std::max(car.vf, 0.0);
  const int iLook = (q.i + std::max(1, (int)std::round((6 + vf * 0.32) / ds))) % N;
  if (!hasStartD_) { startD_ = q.d; hasStartD_ = true; }
  const double lineD = line.off[iLook];
  const double bl = clampd((time - 3.2) / 5, 0, 1);
  double desired = bl >= 1 ? lineD : startD_ + (lineD - startD_) * (bl * bl * (3 - 2 * bl));
  const double minSep = CAR.width + GEO.aiSep - 0.55 * aggression;
  const double lim = std::max(2.0, q.hw - 1.7);
  double limR = lim;
  const bool onPitRoad = q.pit && q.d > q.hw + 0.5;
  const bool pitting = mode == Mode::Race && ((car.pit.want && q.u > PIT.u0 - 170 && q.u < PIT.u1) || onPitRoad);
  if (pitting) {
    if (track.pitActive[iLook]) { desired = fastLane(track, iLook); limR = track.pitOuter[iLook] - 1.4; }
    else desired = std::min(q.hw - 2, std::max(desired, q.hw - 3.5));
  } else if (mode == Mode::Race && q.u > PIT.u1 && q.u < PIT.u3 + 200 && q.d > 0 && vf < line.speed[q.i] * 0.6) {
    // slow on the pit side of the start straight (just out of the pits, or gathering up after a spin):
    // stay by the pit wall until up to speed instead of cutting across the fast lane
    desired = std::max(desired, q.hw - 3);
  }
  const double lineCurv = line.curv[iLook];
  const bool passHere = lineCurv < GEO.passCurv || vf < 20;

  // ---- traffic
  const double range = 16 + vf * 0.55;                             // cars this close are traffic to pass or follow
  const double rangeBrake = std::max(range, 12 + vf * vf / 20);    // far enough to brake for a stopped car ahead
  Car* blocker = nullptr;
  double blockGap = std::numeric_limits<double>::infinity(), trafficLimit = std::numeric_limits<double>::infinity();
  double target = desired;
  bool guardLeft = false, guardRight = false;
  double laneMin = -std::numeric_limits<double>::infinity(), laneMax = std::numeric_limits<double>::infinity();
  // braking I can count on while cornering: what the traction circle leaves next to the lateral load
  const double aLat = vf * vf * std::abs(line.curv[q.i]);
  // (downhill there is less of it, uphill gravity helps)
  // (downhill there is less of it, uphill gravity helps; worn, cold or wet tyres have less of it)
  const double gripNow = std::min(1.0, car.gripFactor());
  const double aBrake = std::max(3.0, 14 * gripNow * std::sqrt(std::max(0.15, 1 - (aLat / latLimit(vf)) * (aLat / latLimit(vf)))) + 9.81 * q.slope);
  for (Car* o : cars) {
    if (o == &car || o->q.i < 0 || o->recovered) continue;
    double dso = o->q.s - q.s;
    if (dso > L / 2) dso -= L; else if (dso < -L / 2) dso += L;
    const double dLat = o->q.d - q.d;
    const double sepNow = std::abs(dLat);
    if (dso > -5.5 && dso < 5.5 && sepNow < minSep + 0.9) {
      if (dLat > 0) guardRight = true; else guardLeft = true;
    }
    // never move across into the lane of a car diagonally ahead that I am closing in on,
    // nor into the lane of a car alongside or coming up fast from behind
    const double closing = std::max(0.0, dso > 0 ? vf - o->vf : o->vf - vf);
    const double reach = dso > 0 ? 12 + closing * 1.2 : 8 + closing * 1.5;
    if (std::abs(dso) < reach && sepNow >= 1.0 && sepNow < minSep + (dso > 0 ? 1.5 : 2.5)) {
      if (dLat > 0) laneMax = std::min(laneMax, o->q.d - minSep); else laneMin = std::max(laneMin, o->q.d + minSep);
    }
    if (dso > GEO.aheadMin && dso < rangeBrake) {
      const double gap = dso - CAR.length;
      const double sepToTarget = std::abs(o->q.d - target);
      if (dso < range && (sepToTarget < minSep || sepNow < minSep) && gap < blockGap) { blocker = o; blockGap = gap; }
      // every car ahead in my lane limits my speed to what I can still shed by braking;
      // a car that is sliding or off the track ahead is a hazard whatever lane it is in
      const bool trouble = inTrouble(*o);
      const double margin = trouble ? std::numeric_limits<double>::infinity()
                                    : minSep + 0.3 + clampd((vf - std::max(0.0, o->vf) - 12) * 0.12, 0, 7.5);
      if (sepNow < margin) {
        const double aheadV = trouble ? o->speed * 0.5 : std::max(0.0, o->vf + std::min(0.0, o->accelLong) * 0.45);  // brake lights
        const double l2 = aheadV + std::sqrt(2 * aBrake * std::max(0.0, gap - GEO.followBuf));
        if (l2 < trafficLimit) trafficLimit = l2;
      }
    }
  }

  // boulders on the track: stay clear of their side of the road while closing in on them
  for (const Rock& rk : track.hazards.rocks) {
    double dr = rk.s - q.s;
    if (dr > L / 2) dr -= L; else if (dr < -L / 2) dr += L;
    if (dr < -6 || dr > 14 + vf * 0.7) continue;
    if (rk.lat > 0) laneMax = std::min(laneMax, rk.lat - rk.r - 1.3); else laneMin = std::max(laneMin, rk.lat + rk.r + 1.3);
    // still in its path (boxed in by traffic): brake for it like for a stopped car
    if (dr > 0 && std::abs(rk.lat - q.d) < rk.r + CAR.width * 0.5 + 0.3) {
      const double l2 = std::sqrt(2 * aBrake * std::max(0.0, dr - 6));
      if (l2 < trafficLimit) trafficLimit = l2;
    }
  }

  // no passing under yellow / VSC / safety car - except round a car that is stranded or spinning
  const bool canPass = passHere && (!car.noPass || (blocker && (blocker->speed < 8 || inTrouble(*blocker))));
  if (blocker && canPass && !pitting) {
    const double od = blocker->q.d;
    if (passSide == 0 || passTimer <= 0) {
      const double leftT = od - minSep - 0.2, rightT = od + minSep + 0.2;
      const bool leftOk = leftT > -lim && leftT >= laneMin, rightOk = rightT < lim && rightT <= laneMax;
      int side = 0;
      if (leftOk && rightOk) side = std::abs(leftT - desired) <= std::abs(rightT - desired) ? -1 : 1;
      else if (leftOk) side = -1;
      else if (rightOk) side = 1;
      passSide = side;
      passTimer = 1.6;
    }
    if (passSide != 0) {
      target = passSide < 0 ? od - minSep - 0.2 : od + minSep + 0.2;
      target = clampd(target, -lim, lim);
    }
    clearTimer = 0;
  } else {
    clearTimer += dt;
    if (clearTimer > 0.7) passSide = 0;
  }
  passTimer -= dt;

  if (pitting) target = desired;
  if (guardRight) target = std::min(target, q.d - 0.6);
  if (guardLeft) target = std::max(target, q.d + 0.6);
  if (!pitting) target = laneMin <= laneMax ? clampd(target, laneMin, laneMax) : q.d;  // boxed in: hold the lane
  target = clampd(target, -lim, std::max(lim, limR));

  const double extraTarget = clampd(target - desired, -2 * lim, 2 * lim);
  // lane changes get gentler with speed: a quick swerve at 250 km/h would need all the grip
  const double rate = (4.2 + 2.5 * aggression) * clampd(30 / std::max(vf, 1.0), 0.35, 1);
  extra += clampd(extraTarget - extra, -rate * dt, rate * dt);

  // ---- steering (pure pursuit)
  const double tx = track.cx[iLook] + track.nx[iLook] * (desired + extra);
  const double tz = track.cz[iLook] + track.nz[iLook] * (desired + extra);
  const double fx = dsin(car.heading), fz = dcos(car.heading);
  const double rx = -fz, rz = fx;
  const double dx = tx - car.x, dz = tz - car.z;
  const double fwd = dx * fx + dz * fz;
  const double right = dx * rx + dz * rz;
  const double L2 = std::max(1.0, dx * dx + dz * dz);
  double steer, kappa;
  if (fwd < 0.5 && L2 > 4) { steer = right > 0 ? 1 : right < 0 ? -1 : 1; kappa = 0.06; }
  else { kappa = std::abs((2 * right) / L2); steer = ((2 * right) / L2) * std::max(vf, 2.5) / car.yawCap; }
  ctl.steer = clampd(steer, -1, 1);

  // ---- speed
  const int iSpd = (q.i + (int)std::round((4 + vf * 0.28) / ds)) % N;
  const double wob = 1 + 0.012 * dsin(time * 0.35 + phase);
  const double gripK = car.gripFactor() * (1 - 0.18 * car.damage) * car.pGrip;   // developed chassis: faster corners
  double vt = line.speed[iSpd] * skill * wob * std::sqrt(gripK);
  const double offLine = std::abs(q.d - line.off[q.i]);
  vt *= 1 - clampd((offLine - 1.0) * 0.05, 0, 0.3);
  if (car.lapsDone == 0 && time < 30) vt *= 0.95;  // careful opening lap
  const double sg = surfaceInfo(car.surface).grip * gripK;
  const double dn = kappa - 0.84 * PHYS.gripAero * sg;
  if (dn > 1e-6) vt = std::min(vt, std::sqrt((0.84 * PHYS.gripBase * sg) / dn));
  if (car.surface == Surface::Grass || car.surface == Surface::Gravel) vt = std::min(vt, 38.0);
  if (mode == Mode::Cooldown) vt = std::min(vt, 42.0);
  if (car.yellowHere) vt *= 0.9;
  if (car.blue) vt *= 0.93;
  if (car.speedCap < 1e299) vt = std::min(vt, car.speedCap - 0.5);
  if (car.isSafetyCar) vt = std::min(vt, 58.0);
  if (pitting) {
    const double toLimiter = PIT.limiterU0 - q.u;
    if (q.u < PIT.limiterU1) vt = std::min(vt, PHYS.pitLimit - 0.6 + std::sqrt(2 * 11 * std::max(0.0, toLimiter - 8)));
  }

  following = false;
  if (trafficLimit < vt) { vt = trafficLimit; following = true; }
  if (std::abs(car.vl) > 4) vt = std::min(vt, std::max(20.0, vf - 3));

  if (vf > vt + 0.6) { ctl.brake = clampd((vf - vt) / 2.6, 0, 1); ctl.throttle = 0; }
  else { ctl.brake = 0; ctl.throttle = clampd(0.35 + (vt - vf) * 0.45, 0, 1); }
  return ctl;
}

}  // namespace rove
