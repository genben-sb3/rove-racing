// Circuit model: closed centripetal Catmull-Rom spline sampled at ~3 m, lateral limits,
// curbs, gravel, pit lane, racing line and speed profile. Ported from web/src/game/track.js.
//
// Coordinates: the track lies in the (x, z) plane, metres. Heading theta: forward = (sin t, cos t).
// Lateral coordinate d is positive to the RIGHT of the direction of travel, right = (-tz, tx).
// Unreal mapping used by the game layer: UE.X = x * 100, UE.Y = z * 100, UE yaw = 90deg - theta.
#pragma once
#include <string>
#include <vector>
#include "rove/config.h"
#include "rove/tyres.h"

namespace rove {

struct TrackQuery {
  int i = -1;          // segment start sample
  double t = 0;        // fraction along the segment
  int nearI = 0;       // nearest sample
  double s = 0;        // distance along the centre line from the start line
  double u = 0;        // s wrapped to (-L/2, L/2]
  double tx = 0, tz = 1, nx = -1, nz = 0;
  double d = 0;        // signed lateral offset (+ right)
  double hw = 0, barL = 0, barR = 0;
  bool pit = false, wall = false;
  double pitE = 0, pitOuter = 0;
  double h = 0, slope = 0, vk = 0;   // road height, gradient dh/ds, vertical curvature d2h/ds2 (hills)
};

struct TrackPoint {
  double x, z, heading, tx, tz;
  double y = 0;   // road height
};

struct RacingLine {
  std::vector<double> off, x, z, seg, curv, speed;
  double length = 0;
};

struct DrsZone { double det, a, b; };  // detection point, activation start / end (u, metres)

class ROVESIM_API Track {
 public:
  explicit Track(const std::string& id = "park");  // builds the circuit (deterministic); unknown id -> first
  std::string id, name;
  TrackProfile profile;          // tyre nomination + abrasion (Race hands it to setTrackProfile)
  std::vector<DrsZone> drsZones;
  Track(const Track&) = delete;
  Track& operator=(const Track&) = delete;

  int N = 0;
  double length = 0;
  std::vector<double> S, segLen, cx, cz, tx, tz, nx, nz, psi, curv, hw;
  std::vector<double> h, slope, vk;   // height profile per sample (all zero on a flat circuit)
  std::vector<uint8_t> curbL, curbR;
  std::vector<double> gravelL, gravelR, barL, barR;
  std::vector<uint8_t> pitActive, pitWall;
  std::vector<double> pitE, pitOuter;
  RacingLine line;

  double sToU(double s) const { return s > length / 2 ? s - length : s; }
  TrackQuery query(double x, double z, int hint = -1) const;
  void query(double x, double z, int hint, TrackQuery& out) const;
  Surface surface(const TrackQuery& q) const;
  bool inPitLane(const TrackQuery& q) const;
  TrackPoint pointAt(double s, double d = 0) const;
  double heightAt(double s) const;
  struct GridSlot { double s, d, x, z, heading; double y = 0; };
  GridSlot gridSlot(int k) const;

  static constexpr double CURB_W = 1.6;

 private:
  void computeRacingLine();
};

ROVESIM_API std::vector<double> blur(const std::vector<double>& arr, int r, int passes = 1);
ROVESIM_API double wrapAngle(double a);

}  // namespace rove
