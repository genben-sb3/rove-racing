// Prints a few samples of a circuit for a JS/C++ comparison (see sim/tests/track_dump.cpp).
import { buildTrack } from '../src/game/track.js';
import { trackById } from '../src/game/tracks.js';
const t = buildTrack(trackById(process.argv[2] || 'park'));
for (const i of [0, 100, 300, 500, 700, 900, 1100, 1290]) {
  if (i >= t.N) break;
  console.log([i, t.h[i].toPrecision(17), t.slope[i].toPrecision(17), t.vk[i].toPrecision(17), t.hw[i].toPrecision(17), t.barL[i].toPrecision(9), t.line.off[i].toPrecision(17), t.line.speed[i].toPrecision(17)].join(' '));
}
console.log('N', t.N, 'L', t.length.toPrecision(17));
