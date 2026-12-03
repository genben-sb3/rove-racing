#include "rove/track.h"
#include "rove/detmath.h"

#include <algorithm>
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
const CircuitDef CIRCUITS[] = {
    {{"park", "Rove Park", "C4", "C3", "C2", 1.0}, CP_PARK, (int)(sizeof(CP_PARK) / sizeof(CP_PARK[0])), {{-1750, -1600, -1360}, {-430, -130, 620}}},
    {{"coast", "Vela Coast", "C5", "C4", "C3", 0.9}, CP_COAST, (int)(sizeof(CP_COAST) / sizeof(CP_COAST[0])), {{-2000, -1960, -1720}, {-430, -200, 540}}},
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
  for (int i = 0; i < N; i++) {
    double u = sToU(S[i]);
    double main = 1 - smoothstep((std::abs(u) - 420) / 120);
    hw[i] = 7.4 + 1.9 * main;
  }

  std::vector<uint8_t> curbOn(N), grown(N, 0);
  for (int i = 0; i < N; i++) curbOn[i] = std::abs(curv[i]) > 0.0036 ? 1 : 0;
  for (int i = 0; i < N; i++)
    for (int k = -8; k <= 8; k++) if (curbOn[((i + k) % N + N) % N]) { grown[i] = 1; break; }
  removeShortRuns(grown, 14);
  curbL.assign(N, 0); curbR.assign(N, 0);
  for (int i = 0; i < N; i++) {
    if (!grown[i]) continue;
    double u = sToU(S[i]);
    curbL[i] = 1;
    curbR[i] = (u > PIT::u0 - 30 && u < PIT::u3 + 30) ? 0 : 1;
  }

  std::vector<double> gL(N, 0), gR(N, 0), rL(N), rR(N);
  for (int i = 0; i < N; i++) {
    double k = curv[i];
    double strength = clampd((std::abs(k) - 0.0050) / 0.0030, 0, 1);
    bool outerRight = k > 0;
    double g = 8.5 * strength;
    if (outerRight) gR[i] = g; else gL[i] = g;
    double extra = 5 * strength;
    rL[i] = 9.5 + (outerRight ? 0 : extra);
    rR[i] = 9.5 + (outerRight ? extra : 0);
  }
  // the web version keeps these inputs in Float32Arrays; round the same way for identical results
  auto f32 = [](std::vector<double> v) { for (auto& x : v) x = (double)(float)x; return v; };
  gravelL = blur(f32(gL), 6, 2); gravelR = blur(f32(gR), 6, 2);
  std::vector<double> runL = blur(f32(rL), 6, 2), runR = blur(f32(rR), 6, 2);
  for (int i = 0; i < N; i++) {
    if (gravelL[i] < 1.2) gravelL[i] = 0;
    if (gravelR[i] < 1.2) gravelR[i] = 0;
  }

  pitActive.assign(N, 0); pitWall.assign(N, 0); pitE.assign(N, 0); pitOuter.assign(N, 0);
  barL.assign(N, 0); barR.assign(N, 0);
  for (int i = 0; i < N; i++) {
    double u = sToU(S[i]);
    barL[i] = (float)(hw[i] + runL[i]);
    barR[i] = (float)(hw[i] + runR[i]);
    if (u < PIT::u0 || u > PIT::u3) continue;
    pitActive[i] = 1;
    double inner = hw[i] - PIT::width, par = hw[i] + PIT::gap, e;
    if (u < PIT::u1) e = inner + (par - inner) * smoothstep((u - PIT::u0) / (PIT::u1 - PIT::u0));
    else if (u <= PIT::u2) e = par;
    else e = par + (inner - par) * smoothstep((u - PIT::u2) / (PIT::u3 - PIT::u2));
    pitE[i] = (float)e;
    pitOuter[i] = (float)(e + PIT::width);
    if (u >= PIT::u1 && u <= PIT::u2) pitWall[i] = 1;
    barR[i] = (float)std::max(barR[i], pitOuter[i] + 1.4);
  }
  computeRacingLine();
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
  return q.pit && q.d > q.hw + 1.0 && q.u > PIT::limiterU0 && q.u < PIT::limiterU1;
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
  return {px - ttz * d, pz + ttx * d, datan2(ttx, ttz), ttx, ttz};
}

Track::GridSlot Track::gridSlot(int k) const {
  int row = k >> 1;
  double s = -(9 + row * 10.5) - ((k & 1) ? 5 : 0);
  double d = (k & 1) ? 3.5 : -3.5;
  TrackPoint p = pointAt(s, d);
  return {s, d, p.x, p.z, p.heading};
}

void Track::computeRacingLine() {
  std::vector<double> off(N, 0), maxOff(N), lx(N), lz(N);
  for (int i = 0; i < N; i++) maxOff[i] = std::max(0.5, hw[i] - 2.6);
  for (int i = 0; i < N; i++) { lx[i] = cx[i] + nx[i] * off[i]; lz[i] = cz[i] + nz[i] * off[i]; }
  const int passes[][2] = {{14, 160}, {8, 160}, {4, 140}, {2, 120}, {1, 100}};
  for (auto& ps : passes) {
    int k = ps[0];
    for (int it = 0; it < ps[1]; it++) {
      for (int i = 0; i < N; i++) {
        int a = (i - k + N) % N, b = (i + k) % N;
        double mx = (lx[a] + lx[b]) * 0.5, mz = (lz[a] + lz[b]) * 0.5;
        double o = (mx - cx[i]) * nx[i] + (mz - cz[i]) * nz[i];
        off[i] = clampd(off[i] + (o - off[i]) * 0.5, -maxOff[i], maxOff[i]);
        lx[i] = cx[i] + nx[i] * off[i];
        lz[i] = cz[i] + nz[i] * off[i];
      }
    }
  }
  std::vector<double> so = blur(off, 3, 2);
  for (int i = 0; i < N; i++) {
    off[i] = clampd(so[i], -maxOff[i], maxOff[i]);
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
  const double SAFE = 0.94, vTop = 94;
  std::vector<double> prof(N);
  for (int i = 0; i < N; i++) {
    double denom = lkS[i] - PHYS::gripAero * SAFE;
    prof[i] = denom <= 1e-7 ? vTop : std::min(vTop, std::sqrt((PHYS::gripBase * SAFE) / denom));
  }
  for (int pass = 0; pass < 3; pass++) {
    for (int n = 0; n < N; n++) {
      int i = (N - 1 - n) % N, j = (i + 1) % N;
      double vj = prof[j];
      double aB = 0.80 * (PHYS::brakeBase + PHYS::brakeAero * vj * vj) *
                  (1 - std::min(0.5, lkS[i] * vj * vj / (PHYS::gripBase + PHYS::gripAero * vj * vj)));
      double vmax = std::sqrt(vj * vj + 2 * aB * lseg[i]);
      if (vmax < prof[i]) prof[i] = vmax;
    }
    for (int n = 0; n < N; n++) {
      int i = n % N, j = (i + 1) % N;
      double vi = prof[i];
      double aA = std::max(1.5, std::min(PHYS::accelMax, PHYS::power / std::max(vi, 5.0)) * 0.9 - PHYS::drag * vi * vi);
      double vmax = std::sqrt(vi * vi + 2 * aA * lseg[i]);
      if (vmax < prof[j]) prof[j] = vmax;
    }
  }
  line.off = off; line.x = lx; line.z = lz; line.seg = lseg; line.curv = lkS; line.speed = prof;
  line.length = 0;
  for (double v : lseg) line.length += v;
}

}  // namespace rove
