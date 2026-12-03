// Dev tool: renders the track to tools/track-${profile.id}.png and prints sanity stats.
import zlib from 'zlib';
import fs from 'fs';
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';

const profile = trackById(process.argv[2] || 'park');
const track = buildTrack(profile);
const CONTROL_POINTS = profile.controlPoints;
console.log('track', profile.name);
const { N, cx, cz, nx, nz, hw, S, length, curv, line } = track;

// ---- stats
let minR = 1e9, minRi = 0;
for (let i = 0; i < N; i++) { const r = 1 / Math.max(1e-6, Math.abs(curv[i])); if (r < minR) { minR = r; minRi = i; } }
let minSep = 1e9, minSepPair = [0, 0];
for (let i = 0; i < N; i += 2) for (let j = i + 1; j < N; j += 2) {
  const ds = Math.min(Math.abs(S[j] - S[i]), length - Math.abs(S[j] - S[i]));
  if (ds < 150) continue;
  const d = Math.hypot(cx[i] - cx[j], cz[i] - cz[j]);
  if (d < minSep) { minSep = d; minSepPair = [i, j]; }
}
let lap = 0; for (let i = 0; i < N; i++) lap += 1 / Math.max(10, line.speed[i]) * line.seg[i];
console.log('samples', N, 'length', length.toFixed(0), 'min radius', minR.toFixed(0), 'at s', S[minRi].toFixed(0));
console.log('min separation between far sections', minSep.toFixed(0), 'm at s', S[minSepPair[0]].toFixed(0), S[minSepPair[1]].toFixed(0));
console.log('ideal lap ~', lap.toFixed(1), 's; vmax', Math.max(...line.speed).toFixed(0), 'vmin', Math.min(...line.speed).toFixed(0));

// ---- raster
let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
for (let i = 0; i < N; i++) { minX = Math.min(minX, cx[i]); maxX = Math.max(maxX, cx[i]); minZ = Math.min(minZ, cz[i]); maxZ = Math.max(maxZ, cz[i]); }
const pad = 60, scale = 1.25;
const W = Math.ceil((maxX - minX + pad * 2) * scale), H = Math.ceil((maxZ - minZ + pad * 2) * scale);
const buf = new Uint8Array(W * H * 3).fill(40);
const px = (x, z, r, g, b) => { x = Math.round(x); z = Math.round(z); if (x < 0 || z < 0 || x >= W || z >= H) return; const k = (z * W + x) * 3; buf[k] = r; buf[k + 1] = g; buf[k + 2] = b; };
const disc = (x, z, rad, r, g, b) => { for (let a = -rad; a <= rad; a++) for (let c = -rad; c <= rad; c++) if (a * a + c * c <= rad * rad) px(x + a, z + c, r, g, b); };
const tx = (x) => (x - minX + pad) * scale, tz = (z) => (z - minZ + pad) * scale;

// barriers + road
for (let i = 0; i < N; i++) {
  for (const side of [-1, 1]) {
    const lat = side * (side > 0 ? track.barR[i] : track.barL[i]);
    disc(tx(cx[i] + nx[i] * lat), tz(cz[i] + nz[i] * lat), 1, 200, 80, 80);
  }
}
for (let i = 0; i < N; i++) for (let l = -hw[i]; l <= hw[i]; l += 1) disc(tx(cx[i] + nx[i] * l), tz(cz[i] + nz[i] * l), 1, 90, 90, 95);
for (let i = 0; i < N; i++) {
  if (track.pitActive[i]) for (let l = track.pitE[i]; l <= track.pitOuter[i]; l += 1) disc(tx(cx[i] + nx[i] * l), tz(cz[i] + nz[i] * l), 1, 120, 120, 70);
  for (const side of [-1, 1]) {
    const on = side > 0 ? track.curbR[i] : track.curbL[i];
    if (on) disc(tx(cx[i] + nx[i] * side * (hw[i] + 0.8)), tz(cz[i] + nz[i] * side * (hw[i] + 0.8)), 1, 230, 40, 40);
    const g = side > 0 ? track.gravelR[i] : track.gravelL[i];
    if (g > 0) for (let l = 1.6; l < 1.6 + g; l += 1) disc(tx(cx[i] + nx[i] * side * (hw[i] + l)), tz(cz[i] + nz[i] * side * (hw[i] + l)), 1, 200, 170, 90);
  }
}
// racing line coloured by speed
for (let i = 0; i < N; i++) {
  const t = Math.min(1, Math.max(0, (line.speed[i] - 25) / 65));
  disc(tx(line.x[i]), tz(line.z[i]), 1, Math.round(255 * (1 - t)), Math.round(255 * t), 60);
}
for (const [x, z] of CONTROL_POINTS) disc(tx(x), tz(z), 3, 60, 160, 255);
// start/finish
const p0 = track.pointAt(0, 0);
disc(tx(p0.x), tz(p0.z), 5, 255, 255, 255);
for (let k = 0; k < 8; k++) { const g = track.gridSlot(k); disc(tx(g.x), tz(g.z), 2, 255, 255, 0); }

// ---- PNG encode
function crc32(buf) { let c, crc = ~0; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) { raw[y * (W * 3 + 1)] = 0; Buffer.from(buf.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(new URL(`./track-${profile.id}.png`, import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(`wrote tools/track-${profile.id}.png`, W, 'x', H);
