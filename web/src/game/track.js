// Circuit model: a closed centripetal Catmull-Rom spline sampled at ~3 m,
// plus lateral limits, curbs, gravel, pit lane, racing line and speed profile.
// Convention: heading theta -> forward = (sin t, cos t) in (x, z).
// Lateral coordinate d is positive to the RIGHT of the direction of travel,
// right = (-tz, tx). The pit lane sits on the right of the main straight.
import { PHYS, PIT, GEO, CHECKPOINT_COUNT, useVehicle, VEHICLES } from './config.js';
import { datan2, dhypot } from './detmath.js';
import { TRACKS } from './tracks.js';

export const CURB_W = 1.6;
const TARGET_DS = 3.0;

export { PIT };

const TAU = Math.PI * 2;
const G_ACC = 9.81;   // gravity for slopes and crests (same constant as the car model)
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// Closed centripetal Catmull-Rom spline (same maths as three.js CatmullRomCurve3), written out so
// it matches the C++ track (RoveSim/Private/track.cpp) bit for bit.
function cubicNonuniform(x0, x1, x2, x3, dt0, dt1, dt2) {
  let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
  let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
  t1 *= dt1; t2 *= dt1;
  return [x1, t1, -3 * x1 + 3 * x2 - 2 * t1 - t2, 2 * x1 - 2 * x2 + t1 + t2];
}
function curvePoint(P, t) {
  const l = P.length;
  const p = l * t;
  let ip = Math.floor(p);
  const w = p - ip;
  ip += ip > 0 ? 0 : (Math.floor(Math.abs(ip) / l) + 1) * l;
  const p0 = P[(((ip - 1) % l) + l) % l], p1 = P[ip % l], p2 = P[(ip + 1) % l], p3 = P[(ip + 2) % l];
  const d2 = (a, b) => { const dx = a[0] - b[0], dz = a[1] - b[1]; return dx * dx + dz * dz; };
  let dt0 = Math.sqrt(Math.sqrt(d2(p0, p1))), dt1 = Math.sqrt(Math.sqrt(d2(p1, p2))), dt2 = Math.sqrt(Math.sqrt(d2(p2, p3)));
  if (dt1 < 1e-4) dt1 = 1.0;
  if (dt0 < 1e-4) dt0 = dt1;
  if (dt2 < 1e-4) dt2 = dt1;
  const cx = cubicNonuniform(p0[0], p1[0], p2[0], p3[0], dt0, dt1, dt2);
  const cz = cubicNonuniform(p0[1], p1[1], p2[1], p3[1], dt0, dt1, dt2);
  const w2 = w * w;
  return [cx[0] + cx[1] * w + cx[2] * w2 + cx[3] * w2 * w, cz[0] + cz[1] * w + cz[2] * w2 + cz[3] * w2 * w];
}

/** Builds a circuit from a profile (see tracks.js); the default is the first one. */
export function buildTrack(profile = TRACKS[0]) {
  // the circuit decides the vehicle class: its dimensions shape the road, pit lane and speed profile
  const vehicle = VEHICLES[profile.vehicle] ? profile.vehicle : 'formula';
  useVehicle(vehicle);
  const CP = profile.controlPoints;
  // arc-length table (8000 divisions, like three.js getPointAt)
  const DIV = 8000;
  const arc = new Float64Array(DIV + 1);
  let [lx0, lz0] = curvePoint(CP, 0);
  for (let p = 1; p <= DIV; p++) {
    const [x, z] = curvePoint(CP, p / DIV);
    arc[p] = arc[p - 1] + dhypot(x - lx0, z - lz0);
    lx0 = x; lz0 = z;
  }
  const rough = arc[DIV];
  const uToT = (u) => {
    const target = u * arc[DIV];
    let low = 0, high = DIV, i = 0;
    while (low <= high) {
      i = Math.floor(low + (high - low) / 2);
      const c = arc[i] - target;
      if (c < 0) low = i + 1; else if (c > 0) high = i - 1; else { high = i; break; }
    }
    i = high;
    if (arc[i] === target) return i / DIV;
    return (i + (target - arc[i]) / (arc[i + 1] - arc[i])) / DIV;
  };
  const N = Math.round(rough / TARGET_DS);

  const cx = new Float64Array(N), cz = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const [x, z] = curvePoint(CP, uToT(i / N));
    cx[i] = x; cz[i] = z;
  }
  const S = new Float64Array(N + 1);
  const segLen = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    segLen[i] = dhypot(cx[j] - cx[i], cz[j] - cz[i]);
    S[i + 1] = S[i] + segLen[i];
  }
  const length = S[N];

  const tx = new Float64Array(N), tz = new Float64Array(N);
  const nx = new Float64Array(N), nz = new Float64Array(N); // right normal
  const psi = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 1 + N) % N, b = (i + 1) % N;
    let dx = cx[b] - cx[a], dz = cz[b] - cz[a];
    const l = dhypot(dx, dz);
    dx /= l; dz /= l;
    tx[i] = dx; tz[i] = dz;
    nx[i] = -dz; nz[i] = dx;
    psi[i] = datan2(dx, dz);
  }

  // signed curvature (dtheta/ds, positive = left turn), smoothed
  const kRaw = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = (i - 2 + N) % N, b = (i + 2) % N;
    kRaw[i] = wrapAngle(psi[b] - psi[a]) / (segLen[a] + segLen[(a + 1) % N] + segLen[(a + 2) % N] + segLen[(a + 3) % N]);
  }
  const curv = blur(kRaw, 3, 2);

  // ---- width profile ----
  const hw = new Float64Array(N);
  const sToU = (s) => (s > length / 2 ? s - length : s);
  const widthScale = profile.widthScale || 1, runoffScale = profile.runoffScale || 1;
  for (let i = 0; i < N; i++) {
    const u = sToU(S[i]);
    // wide main straight, slightly narrower elsewhere; the pit straight keeps its width on every circuit
    const main = 1 - smoothstep((Math.abs(u) - GEO.mainU) / GEO.mainBlend);
    hw[i] = (GEO.hw + GEO.hwMain * main) * (main + (1 - main) * widthScale);
  }

  // ---- height profile: smooth S-curves between the keypoints (slope and vertical curvature analytic)
  const h = new Float64Array(N), slope = new Float64Array(N), vk = new Float64Array(N);
  const keys = (profile.elevation || []).slice().sort((a, b) => a[0] - b[0]);
  if (keys.length >= 2) {
    for (let i = 0; i < N; i++) {
      const f = S[i] / length;
      let k = keys.length - 1;
      for (let m = 0; m < keys.length; m++) if (keys[m][0] <= f) k = m;
      const a = keys[k], b = keys[(k + 1) % keys.length];
      const fa = a[0], fb = b[0] + (k === keys.length - 1 ? 1 : 0);
      const span = (fb - fa) * length;
      const t = (f - fa) / (fb - fa);
      const dh = b[1] - a[1];
      h[i] = a[1] + dh * t * t * (3 - 2 * t);
      slope[i] = (dh * 6 * t * (1 - t)) / span;
      vk[i] = (dh * 6 * (1 - 2 * t)) / (span * span);
    }
  }

  // ---- curbs, gravel, runoff (per side) ----
  const absK = curv.map((k) => Math.abs(k));
  const curbOn = new Uint8Array(N);
  for (let i = 0; i < N; i++) curbOn[i] = absK[i] > GEO.curbK ? 1 : 0;
  // grow curb runs slightly (corner entry/exit) and remove tiny runs
  const grown = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    for (let k = -8; k <= 8; k++) if (curbOn[(i + k + N) % N]) { grown[i] = 1; break; }
  }
  removeShortRuns(grown, 14);
  const curbL = new Uint8Array(N), curbR = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!grown[i]) continue;
    const u = sToU(S[i]);
    curbL[i] = 1;
    curbR[i] = (u > PIT.u0 - 30 && u < PIT.u3 + 30) ? 0 : 1;
  }

  const gravelL = new Float32Array(N), gravelR = new Float32Array(N);
  const runL = new Float32Array(N), runR = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const k = curv[i];
    const strength = clamp((Math.abs(k) - GEO.gravelK) / GEO.gravelKw, 0, 1);
    // outer side of a left turn is the right side
    const outerRight = k > 0;
    const g = GEO.gravel * strength;
    if (outerRight) { gravelR[i] = g; } else { gravelL[i] = g; }
    const extra = GEO.runoffExtra * strength;
    runL[i] = (GEO.runoff + (outerRight ? 0 : extra)) * runoffScale;
    runR[i] = (GEO.runoff + (outerRight ? extra : 0)) * runoffScale;
  }
  const gravelLs = blur(gravelL, 6, 2), gravelRs = blur(gravelR, 6, 2);
  const runLs = blur(runL, 6, 2), runRs = blur(runR, 6, 2);
  for (let i = 0; i < N; i++) {
    if (gravelLs[i] < 1.2) gravelLs[i] = 0;
    if (gravelRs[i] < 1.2) gravelRs[i] = 0;
  }

  // ---- hazards (see tracks.js): grip patches, crosswind, boulders, wall sections, base wetness
  const uToS = (u) => (u < 0 ? u + length : u);
  const hz = { grip: [], wind: [], rocks: [], walls: [], wet: [], visual: [] };
  for (const z of profile.hazards || []) {
    const s0 = uToS(z.u), s1 = s0 + (z.len || 0);
    if (z.type === 'oil' || z.type === 'dirt' || z.type === 'bumps' || z.type === 'ice') {
      const factor = { oil: 0.38, dirt: 0.72, bumps: 0.9, ice: 0.3 }[z.type];
      const lat = z.lat || 0, w = z.width || 40;
      hz.grip.push({ type: z.type, s0, s1, lat0: lat - w / 2, lat1: lat + w / 2, factor });
    } else if (z.type === 'wind') hz.wind.push({ s0, s1, force: z.force || 2.5 });
    else if (z.type === 'rock') hz.rocks.push({ s: s0, lat: z.lat || 0, r: z.r || 1.2 });
    else if (z.type === 'walls') hz.walls.push({ s0, s1 });
    else if (z.type === 'wet') hz.wet.push({ s0, s1, level: z.level == null ? 0.6 : z.level });
    else hz.visual.push({ ...z, s0, s1 });   // tunnel, fog: presentation only
  }
  const wallZone = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const si = S[i];
    for (const w of hz.walls) if (si >= w.s0 && si <= w.s1) { wallZone[i] = 1; runLs[i] = 0.5; runRs[i] = 0.5; gravelLs[i] = 0; gravelRs[i] = 0; }
  }
  const baseWet = new Float64Array(N);
  for (let i = 0; i < N; i++) for (const w of hz.wet) if (S[i] >= w.s0 && S[i] <= w.s1) baseWet[i] = Math.max(baseWet[i], w.level);

  // ---- pit lane ----
  const pitActive = new Uint8Array(N);
  const pitE = new Float32Array(N);      // absolute lateral of inner edge (right side)
  const pitOuter = new Float32Array(N);
  const pitWall = new Uint8Array(N);
  const barL = new Float32Array(N), barR = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const u = sToU(S[i]);
    barL[i] = hw[i] + runLs[i];
    barR[i] = hw[i] + runRs[i];
    if (u < PIT.u0 || u > PIT.u3) continue;
    pitActive[i] = 1;
    const inner = hw[i] - PIT.width;
    const par = hw[i] + PIT.gap;
    let e;
    if (u < PIT.u1) e = inner + (par - inner) * smoothstep((u - PIT.u0) / (PIT.u1 - PIT.u0));
    else if (u <= PIT.u2) e = par;
    else e = par + (inner - par) * smoothstep((u - PIT.u2) / (PIT.u3 - PIT.u2));
    pitE[i] = e;
    pitOuter[i] = e + PIT.width;
    if (u >= PIT.u1 && u <= PIT.u2) pitWall[i] = 1;
    barR[i] = Math.max(barR[i], pitOuter[i] + 1.4);
  }

  const track = {
    profile, id: profile.id, name: profile.name, drsZones: profile.drsZones, vehicle,
    N, length, S, segLen, cx, cz, tx, tz, nx, nz, psi, curv, hw, h, slope, vk,
    curbL, curbR, gravelL: gravelLs, gravelR: gravelRs, barL, barR, wallZone, baseWet, hazards: hz,
    pitActive, pitE, pitOuter, pitWall,
    sToU,
    checkpoints: Array.from({ length: CHECKPOINT_COUNT }, (_, k) => (k * length) / CHECKPOINT_COUNT),
  };

  // --------------------------------------------------------------------
  // Spatial queries
  // --------------------------------------------------------------------
  const WIN = 26;
  track.query = function query(x, z, hint = -1, out = {}) {
    let bi = 0, bd = Infinity;
    if (hint >= 0) {
      for (let k = -WIN; k <= WIN; k++) {
        const i = (hint + k + N) % N;
        const dx = x - cx[i], dz = z - cz[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; bi = i; }
      }
    }
    if (hint < 0 || bd > 1600) {
      bd = Infinity;
      for (let i = 0; i < N; i++) {
        const dx = x - cx[i], dz = z - cz[i];
        const d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; bi = i; }
      }
    }
    let bestJ = bi, bestT = 0, bestD2 = Infinity;
    for (let c = 0; c < 2; c++) {
      const j = c === 0 ? (bi - 1 + N) % N : bi;
      const j1 = (j + 1) % N;
      const abx = cx[j1] - cx[j], abz = cz[j1] - cz[j];
      const L2 = abx * abx + abz * abz;
      let t = ((x - cx[j]) * abx + (z - cz[j]) * abz) / L2;
      t = clamp(t, 0, 1);
      const px = cx[j] + abx * t, pz = cz[j] + abz * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < bestD2) { bestD2 = d2; bestJ = j; bestT = t; }
    }
    const j = bestJ, j1 = (j + 1) % N, t = bestT;
    let ttx = tx[j] + (tx[j1] - tx[j]) * t;
    let ttz = tz[j] + (tz[j1] - tz[j]) * t;
    const tl = dhypot(ttx, ttz);
    ttx /= tl; ttz /= tl;
    const px = cx[j] + (cx[j1] - cx[j]) * t, pz = cz[j] + (cz[j1] - cz[j]) * t;
    out.i = j; out.t = t;
    out.near = t > 0.5 ? j1 : j;
    out.s = S[j] + segLen[j] * t;
    out.tx = ttx; out.tz = ttz;
    out.nx = -ttz; out.nz = ttx;
    out.d = (x - px) * out.nx + (z - pz) * out.nz;
    out.hw = hw[j] + (hw[j1] - hw[j]) * t;
    out.barL = barL[j] + (barL[j1] - barL[j]) * t;
    out.barR = barR[j] + (barR[j1] - barR[j]) * t;
    out.pit = pitActive[j] && pitActive[j1] ? 1 : 0;
    out.pitE = pitE[j] + (pitE[j1] - pitE[j]) * t;
    out.pitOuter = pitOuter[j] + (pitOuter[j1] - pitOuter[j]) * t;
    out.wall = pitWall[j] && pitWall[j1] ? 1 : 0;
    out.u = sToU(out.s);
    out.h = h[j] + (h[j1] - h[j]) * t;
    out.slope = slope[j] + (slope[j1] - slope[j]) * t;
    out.vk = vk[j] + (vk[j1] - vk[j]) * t;
    return out;
  };

  /** Grip multiplier of the surface hazards under a query (1 = clean asphalt). */
  track.hazardGrip = function hazardGrip(q) {
    let f = 1;
    for (const z of hz.grip) if (q.s >= z.s0 && q.s <= z.s1 && q.d >= z.lat0 && q.d <= z.lat1 && z.factor < f) f = z.factor;
    return f;
  };
  /** Crosswind (m/s^2 towards the right of the track, negative = left) at s. */
  track.windAt = function windAt(s) {
    let w = 0;
    for (const z of hz.wind) if (s >= z.s0 && s <= z.s1) w += z.force;
    return w;
  };

  /** Ground height of the circuit surface at (s). */
  track.heightAt = function heightAt(s) {
    s = ((s % length) + length) % length;
    let j = Math.min(N - 1, Math.floor(s / (length / N)));
    while (S[j] > s) j = (j - 1 + N) % N;
    while (j < N - 1 && S[j + 1] <= s) j++;
    const j1 = (j + 1) % N;
    const t = clamp((s - S[j]) / segLen[j], 0, 1);
    return h[j] + (h[j1] - h[j]) * t;
  };

  /** Surface type for a query result. */
  track.surface = function surface(q) {
    const d = q.d;
    const ad = Math.abs(d);
    if (ad <= q.hw) return 'asphalt';
    if (d > 0 && q.pit && d <= q.pitOuter) return 'pit';
    const o = ad - q.hw;
    const i = q.near;
    const curb = d > 0 ? curbR[i] : curbL[i];
    if (curb && o <= CURB_W) return 'curb';
    const gw = d > 0 ? gravelRs[i] : gravelLs[i];
    if (gw > 0 && o > CURB_W && o <= CURB_W + gw) return 'gravel';
    return 'grass';
  };

  /** True when the car is inside the pit lane speed-limiter zone. */
  track.inPitLane = function inPitLane(q) {
    return q.pit && q.d > q.hw + 1.0 && q.u > PIT.limiterU0 && q.u < PIT.limiterU1;
  };

  /** World position of (s, lateral d). */
  track.pointAt = function pointAt(s, d = 0, out = {}) {
    s = ((s % length) + length) % length;
    let j = Math.min(N - 1, Math.floor(s / (length / N)));
    while (S[j] > s) j = (j - 1 + N) % N;
    while (j < N - 1 && S[j + 1] <= s) j++;
    const j1 = (j + 1) % N;
    const t = clamp((s - S[j]) / segLen[j], 0, 1);
    let ttx = tx[j] + (tx[j1] - tx[j]) * t, ttz = tz[j] + (tz[j1] - tz[j]) * t;
    const tl = dhypot(ttx, ttz); ttx /= tl; ttz /= tl;
    const px = cx[j] + (cx[j1] - cx[j]) * t, pz = cz[j] + (cz[j1] - cz[j]) * t;
    out.x = px - ttz * d;
    out.z = pz + ttx * d;
    out.y = h[j] + (h[j1] - h[j]) * t;
    out.heading = datan2(ttx, ttz);
    out.tx = ttx; out.tz = ttz;
    return out;
  };

  /** Starting grid slot k (0 = pole). */
  track.gridSlot = function gridSlot(k) {
    const row = k >> 1;
    const s = -(GEO.gridFront + row * GEO.gridRow) - (k & 1 ? GEO.gridStagger : 0);
    const d = k & 1 ? GEO.gridLat : -GEO.gridLat;
    const p = track.pointAt(s, d);
    return { s, d, x: p.x, y: p.y, z: p.z, heading: p.heading };
  };

  // boulders: world positions once the geometry exists
  for (const r of hz.rocks) { const p = track.pointAt(r.s, r.lat); r.x = p.x; r.z = p.z; r.y = p.y; }
  computeRacingLine(track);
  return track;
}

// ------------------------------------------------------------------------
// Racing line + speed profile
// ------------------------------------------------------------------------
function computeRacingLine(track) {
  const { N, cx, cz, nx, nz, hw, segLen } = track;
  const off = new Float64Array(N);
  const maxOff = new Float64Array(N);
  const minOff = new Float64Array(N);
  for (let i = 0; i < N; i++) { maxOff[i] = Math.max(0.5, hw[i] - GEO.lineMargin); minOff[i] = -maxOff[i]; }
  // slippery patches (oil, ice): the line goes round them where the road leaves room
  const gripZones = track.hazards ? track.hazards.grip : [];
  for (const z of gripZones) {
    if (z.factor >= 0.6) continue;
    for (let i = 0; i < N; i++) {
      if (track.S[i] < z.s0 - 12 || track.S[i] > z.s1 + 12) continue;
      const roomL = z.lat0 - 1.0 - minOff[i], roomR = maxOff[i] - (z.lat1 + 1.0);
      if (roomL < 1.5 && roomR < 1.5) continue;
      if (roomL >= roomR) maxOff[i] = Math.min(maxOff[i], z.lat0 - 1.0); else minOff[i] = Math.max(minOff[i], z.lat1 + 1.0);
    }
  }
  // boulders: the line stays on the far side of them
  for (const r of (track.hazards ? track.hazards.rocks : [])) {
    for (let i = 0; i < N; i++) {
      let ds = track.S[i] - r.s; if (ds > track.length / 2) ds -= track.length; if (ds < -track.length / 2) ds += track.length;
      if (Math.abs(ds) > 30) continue;
      if (r.lat > 0) maxOff[i] = Math.min(maxOff[i], r.lat - r.r - 1.6); else minOff[i] = Math.max(minOff[i], r.lat + r.r + 1.6);
    }
  }

  const lx = new Float64Array(N), lz = new Float64Array(N);
  const place = () => {
    for (let i = 0; i < N; i++) { lx[i] = cx[i] + nx[i] * off[i]; lz[i] = cz[i] + nz[i] * off[i]; }
  };
  place();
  const passes = [[14, 160], [8, 160], [4, 140], [2, 120], [1, 100]];
  for (const [k, iters] of passes) {
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < N; i++) {
        const a = (i - k + N) % N, b = (i + k) % N;
        const mx = (lx[a] + lx[b]) * 0.5, mz = (lz[a] + lz[b]) * 0.5;
        const o = (mx - cx[i]) * nx[i] + (mz - cz[i]) * nz[i];
        off[i] = clamp(off[i] + (o - off[i]) * 0.5, minOff[i], maxOff[i]);
        lx[i] = cx[i] + nx[i] * off[i];
        lz[i] = cz[i] + nz[i] * off[i];
      }
    }
  }
  // final light smoothing of offsets
  const smoothOff = blur(off, 3, 2);
  for (let i = 0; i < N; i++) {
    off[i] = clamp(smoothOff[i], minOff[i], maxOff[i]);
    lx[i] = cx[i] + nx[i] * off[i];
    lz[i] = cz[i] + nz[i] * off[i];
  }

  // line segment lengths + curvature (Menger, 3 sample spacing)
  const lseg = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    lseg[i] = dhypot(lx[j] - lx[i], lz[j] - lz[i]);
  }
  const lk = new Float64Array(N);
  const K = 3;
  for (let i = 0; i < N; i++) {
    const a = (i - K + N) % N, b = (i + K) % N;
    const ax = lx[i] - lx[a], az = lz[i] - lz[a];
    const bx = lx[b] - lx[i], bz = lz[b] - lz[i];
    const cxx = lx[b] - lx[a], czz = lz[b] - lz[a];
    const cross = ax * bz - az * bx;
    const la = dhypot(ax, az), lb = dhypot(bx, bz), lc = dhypot(cxx, czz);
    lk[i] = (2 * Math.abs(cross)) / Math.max(1e-6, la * lb * lc);
  }
  const lkS = blur(lk, 2, 2);

  // speed limit from grip: v^2 k = (g0 + ga v^2) * safe
  const SAFE = 0.94;
  const vTop = PHYS.vTop;
  const prof = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const k = lkS[i];
    const denom = k - PHYS.gripAero * SAFE;
    prof[i] = denom <= 1e-7 ? vTop : Math.min(vTop, Math.sqrt((PHYS.gripBase * SAFE) / denom));
  }
  // hills: load factor over crests (< 1) and in compressions (> 1) at the current profile speed
  const { slope: slp, vk: vkk } = track;
  const loadAt = (i, v) => clamp(1 + (v * v * vkk[i]) / G_ACC, 0.55, 1.45);
  // surface hazards under the line (oil, dirt, bumps) take grip away
  const hzF = new Float64Array(N).fill(1);
  for (let i = 0; i < N; i++) for (const z of gripZones) if (track.S[i] >= z.s0 && track.S[i] <= z.s1 && off[i] >= z.lat0 && off[i] <= z.lat1 && z.factor < hzF[i]) hzF[i] = z.factor;
  // braking pass (backwards) and acceleration pass (forwards), twice for the loop
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const k = lkS[i], lk2 = loadAt(i, prof[i]) * hzF[i];
      const denom = k - PHYS.gripAero * SAFE * lk2;
      const vlim = denom <= 1e-7 ? vTop : Math.min(vTop, Math.sqrt((PHYS.gripBase * SAFE * lk2) / denom));
      if (vlim < prof[i]) prof[i] = vlim;
    }
    for (let n = 0; n < N * 1; n++) {
      const i = (N - 1 - n) % N;
      const j = (i + 1) % N;
      const vj = prof[j];
      const aB = Math.max(2, 0.80 * hzF[i] * (PHYS.brakeBase + PHYS.brakeAero * vj * vj) * (1 - Math.min(0.5, lkS[i] * vj * vj / (PHYS.gripBase + PHYS.gripAero * vj * vj))) + G_ACC * slp[i]);
      const vmax = Math.sqrt(vj * vj + 2 * aB * lseg[i]);
      if (vmax < prof[i]) prof[i] = vmax;
    }
    for (let n = 0; n < N; n++) {
      const i = n % N;
      const j = (i + 1) % N;
      const vi = prof[i];
      const aA = Math.max(1.5, Math.min(PHYS.accelMax, PHYS.power / Math.max(vi, 5)) * 0.9 - PHYS.drag * vi * vi - G_ACC * slp[i]);
      const vmax = Math.sqrt(vi * vi + 2 * aA * lseg[i]);
      if (vmax < prof[j]) prof[j] = vmax;
    }
  }

  // assist profile for the on-track line / corner analysis: what the car can really do
  // (99 % of cornering grip, 95 % of the real braking capability) - the AI keeps `speed`
  const fast = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const denom = lkS[i] - PHYS.gripAero * 0.99;
    fast[i] = denom <= 1e-7 ? vTop : Math.min(vTop, Math.sqrt((PHYS.gripBase * 0.99) / denom));
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const lk2 = loadAt(i, fast[i]) * hzF[i];
      const denom = lkS[i] - PHYS.gripAero * 0.99 * lk2;
      const vlim = denom <= 1e-7 ? vTop : Math.min(vTop, Math.sqrt((PHYS.gripBase * 0.99 * lk2) / denom));
      if (vlim < fast[i]) fast[i] = vlim;
    }
    for (let n = 0; n < N; n++) {
      const i = (N - 1 - n) % N, j = (i + 1) % N, vj = fast[j];
      const grip = PHYS.gripBase + PHYS.gripAero * vj * vj;
      const lat = Math.min(0.8, (lkS[i] * vj * vj) / grip);
      const aB = Math.max(2, 0.95 * hzF[i] * grip * Math.sqrt(1 - lat * lat) + G_ACC * slp[i]);
      const vmax = Math.sqrt(vj * vj + 2 * aB * lseg[i]);
      if (vmax < fast[i]) fast[i] = vmax;
    }
    for (let n = 0; n < N; n++) {
      const i = n % N, j = (i + 1) % N, vi = fast[i];
      const aA = Math.max(1.5, Math.min(PHYS.accelMax, PHYS.power / Math.max(vi, 5)) * 0.95 - PHYS.drag * vi * vi - G_ACC * slp[i]);
      const vmax = Math.sqrt(vi * vi + 2 * aA * lseg[i]);
      if (vmax < fast[j]) fast[j] = vmax;
    }
  }

  track.line = { off, x: lx, z: lz, seg: lseg, curv: lkS, speed: prof, fast };
  let len = 0; for (let i = 0; i < N; i++) len += lseg[i];
  track.line.length = len;
}

// ------------------------------------------------------------------------
// helpers
// ------------------------------------------------------------------------
/** Circular box blur, repeated `passes` times with radius r. */
export function blur(arr, r, passes = 1) {
  const n = arr.length;
  let src = Float64Array.from(arr);
  let dst = new Float64Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[(i + k + n) % n];
      dst[i] = sum / (2 * r + 1);
    }
    [src, dst] = [dst, src];
  }
  return src;
}

function removeShortRuns(flags, minLen) {
  const n = flags.length;
  // find a start index that is 0 (so runs don't wrap)
  let start = flags.indexOf(0);
  if (start < 0) return;
  let i = 0;
  while (i < n) {
    const idx = (start + i) % n;
    if (flags[idx]) {
      let len = 0;
      while (i + len < n && flags[(start + i + len) % n]) len++;
      if (len < minLen) for (let k = 0; k < len; k++) flags[(start + i + k) % n] = 0;
      i += len;
    } else i++;
  }
}
