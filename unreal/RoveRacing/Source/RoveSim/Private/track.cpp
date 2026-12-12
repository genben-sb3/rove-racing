#include "rove/track.h"
#include "rove/detmath.h"

#include <algorithm>
#include <string>
#include <array>
#include <cmath>
#include <limits>

namespace rove {

namespace {
// Circuit profiles, mirrored from web/src/game/tracks.js. Control points (x, z) in metres;
// index 0 is mid main-straight heading +x, +z to the right, pit lane on the right of the main straight.
struct CircuitDef {
  TrackProfile profile;
  const double (*cp)[2];
  int ncp;
  std::vector<DrsZone> drs;
  std::vector<std::array<double, 2>> elevation;   // [lap fraction, metres], sorted; empty = flat
  double widthScale = 1, runoffScale = 1;
  std::vector<HazardDef> hazards;
  const char* vehicle = "formula";   // vehicle class (config.h VehicleClass)
};
const double CP_PARK[][2] = {
    {0, 0},       {150, 0},    {310, 0},    {470, 0},    {575, 30},   {640, 100},  {650, 190},
    {610, 270},   {530, 310},  {455, 370},  {460, 450},  {530, 500},  {600, 560},  {595, 650},
    {520, 710},   {410, 730},  {310, 700},  {220, 650},  {130, 650},  {60, 710},   {-30, 770},
    {-150, 775},  {-250, 730}, {-310, 650}, {-300, 560}, {-230, 490}, {-180, 410}, {-220, 330},
    {-330, 290},  {-430, 230}, {-470, 130}, {-440, 40},  {-380, -10}, {-300, 0},   {-150, 0},
};
const double CP_COAST[][2] = {
    {0, 0},      {200, 0},    {420, 0},
    {600, 30},   {740, 130},  {800, 290},
    {780, 450},  {690, 560},  {540, 610},
    {330, 625},  {100, 635},  {-130, 645}, {-360, 655},
    {-520, 640}, {-600, 560}, {-560, 470},
    {-460, 420}, {-380, 340}, {-430, 250},
    {-560, 190}, {-660, 110}, {-660, 10},
    {-590, -50}, {-470, -20}, {-250, 0},
};
const double CP_MONTE[][2] = {
    {0, 0},      {200, 0},    {400, 0},
    {530, 40},   {575, 140},  {530, 240},
    {440, 290},  {385, 380},  {410, 480},
    {490, 550},  {565, 630},  {560, 730},
    {480, 800},  {360, 810},  {262, 756},
    {205, 655},  {120, 585},  {0, 565},
    {-120, 605}, {-205, 695}, {-325, 705},
    {-425, 645}, {-472, 540}, {-432, 440},
    {-505, 360}, {-605, 300}, {-645, 195},
    {-600, 95},  {-520, 35},  {-400, 0},   {-200, 0},
};
const double CP_KART[][2] = {
    {0, 0},       {90, 0},      {175, 0},
    {214, 5},     {236, 26},    {242, 58},
    {240, 100},   {230, 124},   {208, 134},
    {176, 132},   {150, 118},   {122, 110},
    {96, 118},    {82, 140},    {80, 172},
    {82, 236},    {78, 260},    {66, 274},
    {50, 277},    {38, 266},    {36, 246},
    {28, 222},    {6, 208},     {-26, 210},
    {-58, 220},   {-86, 214},   {-102, 194},
    {-126, 176},  {-166, 180},  {-196, 196},
    {-222, 192},  {-236, 166},  {-230, 128},
    {-214, 80},   {-196, 44},   {-172, 16},
    {-140, 2},    {-80, 0},
};
const CircuitDef CIRCUITS[] = {
    {{"park", "Rove Park", "C4", "C3", "C2", 1.0, 32}, CP_PARK, (int)(sizeof(CP_PARK) / sizeof(CP_PARK[0])), {{-1750, -1600, -1360}, {-430, -130, 620}}, {}, 1, 1, {}},
    {{"coast", "Vela Coast", "C5", "C4", "C3", 0.9, 38}, CP_COAST, (int)(sizeof(CP_COAST) / sizeof(CP_COAST[0])), {{-2000, -1960, -1720}, {-430, -200, 540}}, {}, 1, 1,
     {{"wind", -1900, 450, 0, 40, 2.2}, {"dirt", -1620, 30, 4.5, 5}}},
    {{"monte", "Monte Rove", "C3", "C2", "C1", 1.15, 21}, CP_MONTE, (int)(sizeof(CP_MONTE) / sizeof(CP_MONTE[0])), {{-520, -300, 480}},
     {{0, 0}, {0.07, -4}, {0.14, -11}, {0.25, 10}, {0.33, 32}, {0.40, 42}, {0.46, 26}, {0.54, 2}, {0.62, -16}, {0.71, -8}, {0.80, 9}, {0.90, 7}, {0.96, 1}}, 0.82, 0.5,
     {{"bumps", 440, 90}, {"dirt", 880, 35, 3.2, 6}, {"walls", 1040, 280}, {"wind", 1480, 230, 0, 40, 3.2}, {"wet", -1960, 90, 0, 40, 2.5, 1.2, 0.65},
      {"fog", -1790, 420}, {"oil", -1520, 26, -1.4, 5}, {"walls", -1340, 260}, {"rock", -1190, 0, -4.6, 40, 2.5, 1.4}, {"tunnel", -880, 130},
      {"bumps", -730, 70}, {"rock", -690, 0, 6.0, 40, 2.5, 1.2}, {"dirt", -440, 40, -3.0, 6}}},
    {{"kart", "Rove Kart Ring", "C5", "C4", "C3", 0.8, 26}, CP_KART, (int)(sizeof(CP_KART) / sizeof(CP_KART[0])), {}, {}, 1, 1, {}, "kart"},
};
const CircuitDef& circuit(const std::string& id) {
  for (const CircuitDef& c : CIRCUITS) if (id == c.profile.id) return c;
  return CIRCUITS[0];
}
constexpr double TARGET_DS = 3.0;
constexpr double kPi = 3.14159265358979323846;
constexpr double kTau = kPi * 2;

double smoothstep(double t) { t = clampd(t, 0, 1); return t * t * (3 - 2 * t); }

// --- three.js CatmullRomCurve3 (closed, centripetal) reproduced exactly
struct Cubic {
  double c0 = 0, c1 = 0, c2 = 0, c3 = 0;
  void init(double x0, double x1, double t0, double t1) {
    c0 = x0; c1 = t0; c2 = -3 * x0 + 3 * x1 - 2 * t0 - t1; c3 = 2 * x0 - 2 * x1 + t0 + t1;
  }
  void nonuniform(double x0, double x1, double x2, double x3, double dt0, double dt1, double dt2) {
    double t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
    double t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
    t1 *= dt1; t2 *= dt1;
    init(x1, x2, t1, t2);
  }
  double calc(double t) const { double t2 = t * t; return c0 + c1 * t + c2 * t2 + c3 * t2 * t; }
};

void curvePoint(const double (*CONTROL_POINTS)[2], int l, double t, double& ox, double& oz) {
  double p = l * t;
  int ip = (int)std::floor(p);
  double w = p - ip;
  ip += ip > 0 ? 0 : ((int)std::floor(std::abs(ip) / (double)l) + 1) * l;
  const double* p0 = CONTROL_POINTS[((ip - 1) % l + l) % l];
  const double* p1 = CONTROL_POINTS[ip % l];
  const double* p2 = CONTROL_POINTS[(ip + 1) % l];
  const double* p3 = CONTROL_POINTS[(ip + 2) % l];
  auto d2 = [](const double* a, const double* b) { double dx = a[0] - b[0], dz = a[1] - b[1]; return dx * dx + dz * dz; };
  double dt0 = std::sqrt(std::sqrt(d2(p0, p1))), dt1 = std::sqrt(std::sqrt(d2(p1, p2))), dt2 = std::sqrt(std::sqrt(d2(p2, p3)));
  if (dt1 < 1e-4) dt1 = 1.0;
  if (dt0 < 1e-4) dt0 = dt1;
  if (dt2 < 1e-4) dt2 = dt1;
  Cubic px, pz;
  px.nonuniform(p0[0], p1[0], p2[0], p3[0], dt0, dt1, dt2);
  pz.nonuniform(p0[1], p1[1], p2[1], p3[1], dt0, dt1, dt2);
  ox = px.calc(w); oz = pz.calc(w);
}

void removeShortRuns(std::vector<uint8_t>& flags, int minLen) {
  const int n = (int)flags.size();
  int start = -1;
  for (int i = 0; i < n; i++) if (!flags[i]) { start = i; break; }
  if (start < 0) return;
  int i = 0;
  while (i < n) {
    int idx = (start + i) % n;
    if (flags[idx]) {
      int len = 0;
      while (i + len < n && flags[(start + i + len) % n]) len++;
      if (len < minLen) for (int k = 0; k < len; k++) flags[(start + i + k) % n] = 0;
      i += len;
    } else {
      i++;
    }
  }
}
}  // namespace

double wrapAngle(double a) {
  a = std::fmod(a + kPi, kTau);
  if (a < 0) a += kTau;
  return a - kPi;
}

std::vector<double> blur(const std::vector<double>& arr, int r, int passes) {
  const int n = (int)arr.size();
  std::vector<double> src = arr, dst(n);
  for (int p = 0; p < passes; p++) {
    for (int i = 0; i < n; i++) {
      double sum = 0;
      for (int k = -r; k <= r; k++) sum += src[((i + k) % n + n) % n];
      dst[i] = sum / (2 * r + 1);
    }
    std::swap(src, dst);
  }
  return src;
}

const char* surfaceName(Surface s) {
  switch (s) {
    case Surface::Asphalt: return "asphalt";
    case Surface::Pit: return "pit";
    case Surface::Curb: return "curb";
    case Surface::Grass: return "grass";
    case Surface::Gravel: return "gravel";
  }
  return "?";
}

Track::Track(const std::string& wanted) {
  const CircuitDef& def = circuit(wanted);
  // the circuit decides the vehicle class: its dimensions shape the road, pit lane and speed profile
  vehicle = def.vehicle;
  useVehicle(vehicle);
  id = def.profile.id; name = def.profile.name; profile = def.profile; drsZones = def.drs;
  const double (*CP)[2] = def.cp;
  const int NCP = def.ncp;
  // arc-length table exactly like three.js (arcLengthDivisions = 8000)
  const int DIV = 8000;
  std::vector<double> arc(DIV + 1);
  double lx, lz;
  curvePoint(CP, NCP, 0, lx, lz);
  arc[0] = 0;
  for (int p = 1; p <= DIV; p++) {
    double x, z;
    curvePoint(CP, NCP, (double)p / DIV, x, z);
    arc[p] = arc[p - 1] + dhypot(x - lx, z - lz);
    lx = x; lz = z;
  }
  const double rough = arc[DIV];
  auto uToT = [&](double u) {
    double target = u * arc[DIV];
    int low = 0, high = DIV, i = 0;
    while (low <= high) {
      i = low + (high - low) / 2;
      double c = arc[i] - target;
      if (c < 0) low = i + 1;
      else if (c > 0) high = i - 1;
      else { high = i; break; }
    }
    i = high;
    if (arc[i] == target) return (double)i / DIV;
    double seg = arc[i + 1] - arc[i];
    return (i + (target - arc[i]) / seg) / DIV;
  };

  N = (int)std::lround(rough / TARGET_DS);
  cx.resize(N); cz.resize(N);
  for (int i = 0; i < N; i++) curvePoint(CP, NCP, uToT((double)i / N), cx[i], cz[i]);
  S.assign(N + 1, 0); segLen.assign(N, 0);
  for (int i = 0; i < N; i++) {
    int j = (i + 1) % N;
    segLen[i] = dhypot(cx[j] - cx[i], cz[j] - cz[i]);
    S[i + 1] = S[i] + segLen[i];
  }
  length = S[N];

  tx.resize(N); tz.resize(N); nx.resize(N); nz.resize(N); psi.resize(N);
  for (int i = 0; i < N; i++) {
    int a = (i - 1 + N) % N, b = (i + 1) % N;
    double dx = cx[b] - cx[a], dz = cz[b] - cz[a];
    double l = dhypot(dx, dz);
    dx /= l; dz /= l;
    tx[i] = dx; tz[i] = dz; nx[i] = -dz; nz[i] = dx;
    psi[i] = datan2(dx, dz);
  }
  std::vector<double> kRaw(N);
  for (int i = 0; i < N; i++) {
    int a = (i - 2 + N) % N, b = (i + 2) % N;
    kRaw[i] = wrapAngle(psi[b] - psi[a]) / (segLen[a] + segLen[(a + 1) % N] + segLen[(a + 2) % N] + segLen[(a + 3) % N]);
  }
  curv = blur(kRaw, 3, 2);

  hw.resize(N);
  const double widthScale = def.widthScale, runoffScale = def.runoffScale;
  for (int i = 0; i < N; i++) {
    double u = sToU(S[i]);
    double main = 1 - smoothstep((std::abs(u) - GEO.mainU) / GEO.mainBlend);
    hw[i] = (GEO.hw + GEO.hwMain * main) * (main + (1 - main) * widthScale);
  }

  // height profile: smooth S-curves between the keypoints (slope and vertical curvature analytic)
  h.assign(N, 0); slope.assign(N, 0); vk.assign(N, 0);
  if (def.elevation.size() >= 2) {
    const auto& keys = def.elevation;
    const int nk = (int)keys.size();
    for (int i = 0; i < N; i++) {
      const double f = S[i] / length;
      int k = nk - 1;
      for (int q = 0; q < nk; q++) if (keys[q][0] <= f) k = q;
      const auto& a = keys[k]; const auto& b = keys[(k + 1) % nk];
      const double fa = a[0], fb = b[0] + (k == nk - 1 ? 1 : 0);
      const double span = (fb - fa) * length;
      const double t = (f - fa) / (fb - fa);
      const double dh = b[1] - a[1];
      h[i] = a[1] + dh * t * t * (3 - 2 * t);
      slope[i] = (dh * 6 * t * (1 - t)) / span;
      vk[i] = (dh * 6 * (1 - 2 * t)) / (span * span);
    }
  }

  std::vector<uint8_t> curbOn(N), grown(N, 0);
  for (int i = 0; i < N; i++) curbOn[i] = std::abs(curv[i]) > GEO.curbK ? 1 : 0;
  for (int i = 0; i < N; i++)
    for (int k = -8; k <= 8; k++) if (curbOn[((i + k) % N + N) % N]) { grown[i] = 1; break; }
  removeShortRuns(grown, 14);
  curbL.assign(N, 0); curbR.assign(N, 0);
  for (int i = 0; i < N; i++) {
    if (!grown[i]) continue;
    double u = sToU(S[i]);
    curbL[i] = 1;
    curbR[i] = (u > PIT.u0 - 30 && u < PIT.u3 + 30) ? 0 : 1;
  }

  std::vector<double> gL(N, 0), gR(N, 0), rL(N), rR(N);
  for (int i = 0; i < N; i++) {
    double k = curv[i];
    double strength = clampd((std::abs(k) - GEO.gravelK) / GEO.gravelKw, 0, 1);
    bool outerRight = k > 0;
    double g = GEO.gravel * strength;
    if (outerRight) gR[i] = g; else gL[i] = g;
    double extra = GEO.runoffExtra * strength;
    rL[i] = (GEO.runoff + (outerRight ? 0 : extra)) * runoffScale;
    rR[i] = (GEO.runoff + (outerRight ? extra : 0)) * runoffScale;
  }
  // the web version keeps these inputs in Float32Arrays; round the same way for identical results
  auto f32 = [](std::vector<double> v) { for (auto& x : v) x = (double)(float)x; return v; };
  gravelL = blur(f32(gL), 6, 2); gravelR = blur(f32(gR), 6, 2);
  std::vector<double> runL = blur(f32(rL), 6, 2), runR = blur(f32(rR), 6, 2);
  for (int i = 0; i < N; i++) {
    if (gravelL[i] < 1.2) gravelL[i] = 0;
    if (gravelR[i] < 1.2) gravelR[i] = 0;
  }

  // hazards (see tracks.js): grip patches, crosswind, boulders, wall sections, base wetness
  auto uToS = [&](double u) { return u < 0 ? u + length : u; };
  wallZone.assign(N, 0); baseWet.assign(N, 0);
  struct WallZ { double s0, s1; }; struct WetZ { double s0, s1, level; };
  std::vector<WallZ> wallZs; std::vector<WetZ> wetZs;
  hazards = Hazards();
  for (const HazardDef& z : def.hazards) {
    const std::string ty = z.type;
    const double s0 = uToS(z.u), s1 = s0 + z.len;
    if (ty == "oil" || ty == "dirt" || ty == "bumps" || ty == "ice") {
      const double factor = ty == "oil" ? 0.38 : ty == "dirt" ? 0.72 : ty == "bumps" ? 0.9 : 0.3;
      hazards.grip.push_back({s0, s1, z.lat - z.width / 2, z.lat + z.width / 2, factor});
    } else if (ty == "wind") hazards.wind.push_back({s0, s1, z.force});
    else if (ty == "rock") hazards.rocks.push_back({s0, z.lat, z.r});
    else if (ty == "walls") wallZs.push_back({s0, s1});
    else if (ty == "wet") wetZs.push_back({s0, s1, z.level});
  }
  for (int i = 0; i < N; i++) {
    const double si = S[i];
    for (const WallZ& w : wallZs) if (si >= w.s0 && si <= w.s1) { wallZone[i] = 1; runL[i] = 0.5; runR[i] = 0.5; gravelL[i] = 0; gravelR[i] = 0; }
    for (const WetZ& w : wetZs) if (si >= w.s0 && si <= w.s1) baseWet[i] = std::max(baseWet[i], w.level);
  }

  pitActive.assign(N, 0); pitWall.assign(N, 0); pitE.assign(N, 0); pitOuter.assign(N, 0);
  barL.assign(N, 0); barR.assign(N, 0);
  for (int i = 0; i < N; i++) {
    double u = sToU(S[i]);
    barL[i] = (float)(hw[i] + runL[i]);
    barR[i] = (float)(hw[i] + runR[i]);
    if (u < PIT.u0 || u > PIT.u3) continue;
    pitActive[i] = 1;
    double inner = hw[i] - PIT.width, par = hw[i] + PIT.gap, e;
    if (u < PIT.u1) e = inner + (par - inner) * smoothstep((u - PIT.u0) / (PIT.u1 - PIT.u0));
    else if (u <= PIT.u2) e = par;
    else e = par + (inner - par) * smoothstep((u - PIT.u2) / (PIT.u3 - PIT.u2));
    pitE[i] = (float)e;
    pitOuter[i] = (float)(e + PIT.width);
    if (u >= PIT.u1 && u <= PIT.u2) pitWall[i] = 1;
    barR[i] = (float)std::max(barR[i], pitOuter[i] + 1.4);
  }
  for (Rock& r : hazards.rocks) { TrackPoint p = pointAt(r.s, r.lat); r.x = p.x; r.z = p.z; r.y = p.y; }
  computeRacingLine();
}

double Track::hazardGrip(const TrackQuery& q) const {
  double f = 1;
  for (const GripZone& z : hazards.grip) if (q.s >= z.s0 && q.s <= z.s1 && q.d >= z.lat0 && q.d <= z.lat1 && z.factor < f) f = z.factor;
  return f;
}
double Track::windAt(double s) const {
  double w = 0;
  for (const WindZone& z : hazards.wind) if (s >= z.s0 && s <= z.s1) w += z.force;
  return w;
}

void Track::query(double x, double z, int hint, TrackQuery& out) const {
  const int WIN = 26;
  int bi = 0;
  double bd = std::numeric_limits<double>::infinity();
  if (hint >= 0) {
    for (int k = -WIN; k <= WIN; k++) {
      int i = ((hint + k) % N + N) % N;
      double dx = x - cx[i], dz = z - cz[i], d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; bi = i; }
    }
  }
  if (hint < 0 || bd > 1600) {
    bd = std::numeric_limits<double>::infinity();
    for (int i = 0; i < N; i++) {
      double dx = x - cx[i], dz = z - cz[i], d2 = dx * dx + dz * dz;
      if (d2 < bd) { bd = d2; bi = i; }
    }
  }
  int bestJ = bi;
  double bestT = 0, bestD2 = std::numeric_limits<double>::infinity();
  for (int c = 0; c < 2; c++) {
    int j = c == 0 ? (bi - 1 + N) % N : bi, j1 = (j + 1) % N;
    double abx = cx[j1] - cx[j], abz = cz[j1] - cz[j], L2 = abx * abx + abz * abz;
    double t = clampd(((x - cx[j]) * abx + (z - cz[j]) * abz) / L2, 0, 1);
    double px = cx[j] + abx * t, pz = cz[j] + abz * t;
    double d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < bestD2) { bestD2 = d2; bestJ = j; bestT = t; }
  }
  const int j = bestJ, j1 = (j + 1) % N;
  const double t = bestT;
  double ttx = tx[j] + (tx[j1] - tx[j]) * t, ttz = tz[j] + (tz[j1] - tz[j]) * t;
  double tl = dhypot(ttx, ttz);
  ttx /= tl; ttz /= tl;
  double px = cx[j] + (cx[j1] - cx[j]) * t, pz = cz[j] + (cz[j1] - cz[j]) * t;
  out.i = j; out.t = t;
  out.nearI = t > 0.5 ? j1 : j;
  out.s = S[j] + segLen[j] * t;
  out.tx = ttx; out.tz = ttz;
  out.nx = -ttz; out.nz = ttx;
  out.d = (x - px) * out.nx + (z - pz) * out.nz;
  out.hw = hw[j] + (hw[j1] - hw[j]) * t;
  out.barL = barL[j] + (barL[j1] - barL[j]) * t;
  out.barR = barR[j] + (barR[j1] - barR[j]) * t;
  out.pit = pitActive[j] && pitActive[j1];
  out.pitE = pitE[j] + (pitE[j1] - pitE[j]) * t;
  out.pitOuter = pitOuter[j] + (pitOuter[j1] - pitOuter[j]) * t;
  out.wall = pitWall[j] && pitWall[j1];
  out.u = sToU(out.s);
  out.h = h[j] + (h[j1] - h[j]) * t;
  out.slope = slope[j] + (slope[j1] - slope[j]) * t;
  out.vk = vk[j] + (vk[j1] - vk[j]) * t;
}

double Track::heightAt(double s) const {
  s = std::fmod(std::fmod(s, length) + length, length);
  int j = std::min(N - 1, (int)std::floor(s / (length / N)));
  while (S[j] > s) j = (j - 1 + N) % N;
  while (j < N - 1 && S[j + 1] <= s) j++;
  int j1 = (j + 1) % N;
  double t = clampd((s - S[j]) / segLen[j], 0, 1);
  return h[j] + (h[j1] - h[j]) * t;
}

TrackQuery Track::query(double x, double z, int hint) const {
  TrackQuery q;
  query(x, z, hint, q);
  return q;
}

Surface Track::surface(const TrackQuery& q) const {
  double d = q.d, ad = std::abs(d);
  if (ad <= q.hw) return Surface::Asphalt;
  if (d > 0 && q.pit && d <= q.pitOuter) return Surface::Pit;
  double o = ad - q.hw;
  int i = q.nearI;
  bool curb = d > 0 ? curbR[i] : curbL[i];
  if (curb && o <= CURB_W) return Surface::Curb;
  double gw = d > 0 ? gravelR[i] : gravelL[i];
  if (gw > 0 && o > CURB_W && o <= CURB_W + gw) return Surface::Gravel;
  return Surface::Grass;
}

bool Track::inPitLane(const TrackQuery& q) const {
  return q.pit && q.d > q.hw + 1.0 && q.u > PIT.limiterU0 && q.u < PIT.limiterU1;
}

TrackPoint Track::pointAt(double s, double d) const {
  s = std::fmod(std::fmod(s, length) + length, length);
  int j = std::min(N - 1, (int)std::floor(s / (length / N)));
  while (S[j] > s) j = (j - 1 + N) % N;
  while (j < N - 1 && S[j + 1] <= s) j++;
  int j1 = (j + 1) % N;
  double t = clampd((s - S[j]) / segLen[j], 0, 1);
  double ttx = tx[j] + (tx[j1] - tx[j]) * t, ttz = tz[j] + (tz[j1] - tz[j]) * t;
  double tl = dhypot(ttx, ttz); ttx /= tl; ttz /= tl;
  double px = cx[j] + (cx[j1] - cx[j]) * t, pz = cz[j] + (cz[j1] - cz[j]) * t;
  return {px - ttz * d, pz + ttx * d, datan2(ttx, ttz), ttx, ttz, h[j] + (h[j1] - h[j]) * t};
}

Track::GridSlot Track::gridSlot(int k) const {
  int row = k >> 1;
  double s = -(GEO.gridFront + row * GEO.gridRow) - ((k & 1) ? GEO.gridStagger : 0);
  double d = (k & 1) ? GEO.gridLat : -GEO.gridLat;
  TrackPoint p = pointAt(s, d);
  return {s, d, p.x, p.z, p.heading, p.y};
}

void Track::computeRacingLine() {
  std::vector<double> off(N, 0), maxOff(N), minOff(N), lx(N), lz(N);
  for (int i = 0; i < N; i++) { maxOff[i] = std::max(0.5, hw[i] - GEO.lineMargin); minOff[i] = -maxOff[i]; }
  // slippery patches (oil, ice): the line goes round them where the road leaves room
  for (const GripZone& z : hazards.grip) {
    if (z.factor >= 0.6) continue;
    for (int i = 0; i < N; i++) {
      if (S[i] < z.s0 - 12 || S[i] > z.s1 + 12) continue;
      const double roomL = z.lat0 - 1.0 - minOff[i], roomR = maxOff[i] - (z.lat1 + 1.0);
      if (roomL < 1.5 && roomR < 1.5) continue;
      if (roomL >= roomR) maxOff[i] = std::min(maxOff[i], z.lat0 - 1.0); else minOff[i] = std::max(minOff[i], z.lat1 + 1.0);
    }
  }
  // boulders: the line stays on the far side of them
  for (const Rock& r : hazards.rocks) {
    for (int i = 0; i < N; i++) {
      double ds = S[i] - r.s; if (ds > length / 2) ds -= length; if (ds < -length / 2) ds += length;
      if (std::abs(ds) > 30) continue;
      if (r.lat > 0) maxOff[i] = std::min(maxOff[i], r.lat - r.r - 1.6); else minOff[i] = std::max(minOff[i], r.lat + r.r + 1.6);
    }
  }
  for (int i = 0; i < N; i++) { lx[i] = cx[i] + nx[i] * off[i]; lz[i] = cz[i] + nz[i] * off[i]; }
  const int passes[][2] = {{14, 160}, {8, 160}, {4, 140}, {2, 120}, {1, 100}};
  for (auto& ps : passes) {
    int k = ps[0];
    for (int it = 0; it < ps[1]; it++) {
      for (int i = 0; i < N; i++) {
        int a = (i - k + N) % N, b = (i + k) % N;
        double mx = (lx[a] + lx[b]) * 0.5, mz = (lz[a] + lz[b]) * 0.5;
        double o = (mx - cx[i]) * nx[i] + (mz - cz[i]) * nz[i];
        off[i] = clampd(off[i] + (o - off[i]) * 0.5, minOff[i], maxOff[i]);
        lx[i] = cx[i] + nx[i] * off[i];
        lz[i] = cz[i] + nz[i] * off[i];
      }
    }
  }
  std::vector<double> so = blur(off, 3, 2);
  for (int i = 0; i < N; i++) {
    off[i] = clampd(so[i], minOff[i], maxOff[i]);
    lx[i] = cx[i] + nx[i] * off[i];
    lz[i] = cz[i] + nz[i] * off[i];
  }
  std::vector<double> lseg(N), lk(N);
  for (int i = 0; i < N; i++) { int j = (i + 1) % N; lseg[i] = dhypot(lx[j] - lx[i], lz[j] - lz[i]); }
  const int K = 3;
  for (int i = 0; i < N; i++) {
    int a = (i - K + N) % N, b = (i + K) % N;
    double ax = lx[i] - lx[a], az = lz[i] - lz[a], bx = lx[b] - lx[i], bz = lz[b] - lz[i];
    double cxx = lx[b] - lx[a], czz = lz[b] - lz[a];
    double cross = ax * bz - az * bx;
    double la = dhypot(ax, az), lb = dhypot(bx, bz), lc = dhypot(cxx, czz);
    lk[i] = (2 * std::abs(cross)) / std::max(1e-6, la * lb * lc);
  }
  std::vector<double> lkS = blur(lk, 2, 2);
  const double SAFE = 0.94, vTop = PHYS.vTop;
  std::vector<double> prof(N);
  for (int i = 0; i < N; i++) {
    double denom = lkS[i] - PHYS.gripAero * SAFE;
    prof[i] = denom <= 1e-7 ? vTop : std::min(vTop, std::sqrt((PHYS.gripBase * SAFE) / denom));
  }
  // hills: load factor over crests (< 1) and in compressions (> 1) at the current profile speed
  const double G_ACC = 9.81;
  auto loadAt = [&](int i, double v) { return clampd(1 + (v * v * vk[i]) / G_ACC, 0.55, 1.45); };
  // surface hazards under the line (oil, dirt, bumps) take grip away
  std::vector<double> hzF(N, 1.0);
  for (int i = 0; i < N; i++) for (const GripZone& z : hazards.grip) if (S[i] >= z.s0 && S[i] <= z.s1 && off[i] >= z.lat0 && off[i] <= z.lat1 && z.factor < hzF[i]) hzF[i] = z.factor;
  for (int pass = 0; pass < 3; pass++) {
    for (int i = 0; i < N; i++) {
      const double k = lkS[i], lk2 = loadAt(i, prof[i]) * hzF[i];
      const double denom = k - PHYS.gripAero * SAFE * lk2;
      const double vlim = denom <= 1e-7 ? vTop : std::min(vTop, std::sqrt((PHYS.gripBase * SAFE * lk2) / denom));
      if (vlim < prof[i]) prof[i] = vlim;
    }
    for (int n = 0; n < N; n++) {
      int i = (N - 1 - n) % N, j = (i + 1) % N;
      double vj = prof[j];
      double aB = std::max(2.0, 0.80 * hzF[i] * (PHYS.brakeBase + PHYS.brakeAero * vj * vj) *
                  (1 - std::min(0.5, lkS[i] * vj * vj / (PHYS.gripBase + PHYS.gripAero * vj * vj))) + G_ACC * slope[i]);
      double vmax = std::sqrt(vj * vj + 2 * aB * lseg[i]);
      if (vmax < prof[i]) prof[i] = vmax;
    }
    for (int n = 0; n < N; n++) {
      int i = n % N, j = (i + 1) % N;
      double vi = prof[i];
      double aA = std::max(1.5, std::min(PHYS.accelMax, PHYS.power / std::max(vi, 5.0)) * 0.9 - PHYS.drag * vi * vi - G_ACC * slope[i]);
      double vmax = std::sqrt(vi * vi + 2 * aA * lseg[i]);
      if (vmax < prof[j]) prof[j] = vmax;
    }
  }
  line.off = off; line.x = lx; line.z = lz; line.seg = lseg; line.curv = lkS; line.speed = prof;
  line.length = 0;
  for (double v : lseg) line.length += v;
}

}  // namespace rove
