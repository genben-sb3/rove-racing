// Builds all static 3D scenery for the circuit from the track model.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PIT, CURB_W } from './track.js';
import { TEAMS, GRID_SIZE, GAME_TITLE } from './config.js';
import { mulberry32 } from './util.js';
import { drawEmblemShape } from './emblems.js';

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function noiseFill(ctx, w, h, base, variance, count, size = 1) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  const r = mulberry32(w * 31 + h);
  for (let i = 0; i < count; i++) {
    const v = Math.floor((r() - 0.5) * variance);
    const c = base.match(/\d+/g).map(Number);
    ctx.fillStyle = `rgba(${Math.max(0, Math.min(255, c[0] + v))},${Math.max(0, Math.min(255, c[1] + v))},${Math.max(0, Math.min(255, c[2] + v))},0.8)`;
    ctx.fillRect(r() * w, r() * h, size, size);
  }
}

const SPONSORS = [
  ['VOLTARA', '#e8453c'], ['KINETIX', '#1f6bff'], ['HELIX', '#12a05a'], ['ARCLIGHT', '#f2b705'],
  ['NORDMARK', '#2a2d36'], ['PARALLAX', '#7b3dff'], ['SOLENNE', '#ff7a1a'], ['ZENITH-9', '#18a8b8'],
];

function makeTextures(theme) {
  return {
    asphalt: canvasTex(256, 256, (ctx, w, h) => {
      noiseFill(ctx, w, h, theme.asphalt, 36, 5000, 2);
      noiseFill(ctx, w, h, theme.asphalt, 0, 0);
      const r = mulberry32(5);
      for (let i = 0; i < 6000; i++) {
        const v = 40 + Math.floor(r() * 55);
        ctx.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + r() * 0.4})`;
        ctx.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
      }
    }),
    grass: canvasTex(256, 256, (ctx, w, h) => {
      noiseFill(ctx, w, h, theme.grass, 38, 7000, 2);
    }),
    mow: canvasTex(64, 256, (ctx, w, h) => {
      const r = mulberry32(9);
      for (let y = 0; y < h; y += 1) {
        ctx.fillStyle = y < h / 2 ? theme.mow[0] : theme.mow[1];
        ctx.fillRect(0, y, w, 1);
      }
      for (let i = 0; i < 900; i++) {
        const y = r() * h; const v = (r() - 0.5) * 24;
        const mc = theme.mow[0].match(/\d+/g).map(Number);
        ctx.fillStyle = `rgba(${mc[0] + 4 + v},${mc[1] - 2 + v},${mc[2] + 2 + v},0.5)`;
        ctx.fillRect(r() * w, y, 2, 2);
      }
    }),
    gravel: canvasTex(128, 128, (ctx, w, h) => {
      noiseFill(ctx, w, h, theme.gravel, 60, 3500, 2);
    }),
    curb: canvasTex(32, 64, (ctx, w, h) => {
      ctx.fillStyle = theme.curb[0]; ctx.fillRect(0, 0, w, h / 2);
      ctx.fillStyle = theme.curb[1]; ctx.fillRect(0, h / 2, w, h / 2);
    }),
    rubber: canvasTex(64, 8, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.38)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }, { repeat: true }),
    ads: canvasTex(2048, 64, (ctx, w, h) => {
      for (let i = 0; i < 8; i++) {
        const [name, col] = SPONSORS[i];
        ctx.fillStyle = col; ctx.fillRect(i * 256, 0, 256, h);
        ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(i * 256, h - 10, 256, 10);
        ctx.fillStyle = '#fff';
        ctx.font = 'italic 900 34px "Arial Black", Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(name, i * 256 + 140, h / 2 - 3);
        const layer = document.createElement('canvas'); layer.width = 64; layer.height = 64;
        const lc = layer.getContext('2d'); lc.fillStyle = '#fff';
        drawEmblemShape(lc, TEAMS[i].emblem, 32, 32, 20);
        ctx.drawImage(layer, i * 256 + 8, 0);
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(i * 256 + 253, 0, 3, h);
      }
    }),
    crowd: canvasTex(256, 128, (ctx, w, h) => {
      ctx.fillStyle = '#3a3d48'; ctx.fillRect(0, 0, w, h);
      const r = mulberry32(77);
      const cols = ['#e8453c', '#f2b705', '#1f6bff', '#f5f5f5', '#12a05a', '#ff7a1a', '#c34bff', '#2ee6d6', '#222'];
      for (let i = 0; i < 1400; i++) {
        ctx.fillStyle = cols[Math.floor(r() * cols.length)];
        ctx.fillRect(r() * w, r() * h, 3, 4);
        ctx.fillStyle = '#e0b090';
        ctx.fillRect(r() * w, r() * h, 2, 2);
      }
    }),
    concrete: canvasTex(128, 128, (ctx, w, h) => { noiseFill(ctx, w, h, 'rgb(170,172,176)', 26, 1800, 2); }),
    checker: canvasTex(128, 16, (ctx, w, h) => {
      const cell = 8;
      for (let y = 0; y < h / cell; y++) for (let x = 0; x < w / cell; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#101010' : '#f4f4f4'; ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }, { repeat: false }),
    gridBox: canvasTex(64, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(6, 30); ctx.lineTo(6, 6); ctx.lineTo(w - 6, 6); ctx.lineTo(w - 6, 30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(6, h - 6); ctx.lineTo(w - 6, h - 6); ctx.stroke();
    }, { repeat: false }),
    cloud: canvasTex(256, 128, (ctx, w, h) => {
      for (let i = 0; i < 22; i++) {
        const x = 40 + Math.random() * (w - 80), y = 50 + Math.random() * 40, r = 18 + Math.random() * 26;
        const g = ctx.createRadialGradient(x, y, 2, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
    }, { repeat: false }),
    oil: canvasTex(128, 128, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(14,14,20,0.9)'; ctx.fillRect(0, 0, w, h);
      const r = mulberry32(31);
      for (let i = 0; i < 40; i++) { const g = ctx.createRadialGradient(r() * w, r() * h, 1, r() * w, r() * h, 10 + r() * 30); g.addColorStop(0, `hsla(${r() * 360},70%,60%,0.35)`); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
    }),
    dirt: canvasTex(128, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h); const r = mulberry32(32);
      for (let i = 0; i < 2600; i++) { ctx.fillStyle = `rgba(${120 + r() * 60},${90 + r() * 40},${50 + r() * 30},${0.35 + r() * 0.5})`; ctx.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 2); }
    }),
    wetpatch: canvasTex(128, 128, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(30,38,48,0.55)'; ctx.fillRect(0, 0, w, h); const r = mulberry32(33);
      for (let i = 0; i < 300; i++) { ctx.fillStyle = `rgba(150,170,200,${0.08 + r() * 0.2})`; ctx.fillRect(r() * w, r() * h, 2 + r() * 10, 1); }
    }),
    bumps: canvasTex(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      for (let y = 0; y < h; y += 8) { ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, y, w, 3); ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(0, y + 3, w, 1); }
    }),
    rockface: canvasTex(256, 256, (ctx, w, h) => { noiseFill(ctx, w, h, 'rgb(96,92,86)', 50, 6000, 3); }),
    sea: canvasTex(256, 256, (ctx, w, h) => {
      noiseFill(ctx, w, h, 'rgb(38,122,176)', 26, 6000, 2);
      const r = mulberry32(21);
      for (let i = 0; i < 700; i++) { ctx.fillStyle = `rgba(255,255,255,${0.08 + r() * 0.22})`; ctx.fillRect(r() * w, r() * h, 3 + r() * 9, 1); }
    }),
    glass: canvasTex(512, 64, (ctx, w, h) => {
      ctx.fillStyle = '#9fb6cc'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 16; i++) { ctx.fillStyle = i % 3 ? '#27394d' : '#3f6285'; ctx.fillRect(i * 32 + 2, 6, 28, h - 12); }
    }),
  };
}

/**
 * A tree crown painted on canvas with an alpha cut-out: hundreds of small leaf / needle strokes, darker
 * inside and lower down, lit from the upper right, with the trunk showing below. kind: 'pine' | 'broad'.
 */
function treeTexture(kind) {
  const W = 256, H = kind === 'pine' ? 512 : 288;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const rnd = mulberry32(kind === 'pine' ? 7 : 11);
  // trunk
  ctx.fillStyle = '#4a3726';
  if (kind === 'pine') ctx.fillRect(W / 2 - 7, H * 0.78, 14, H * 0.22);
  else { ctx.beginPath(); ctx.moveTo(W / 2 - 10, H); ctx.lineTo(W / 2 - 5, H * 0.55); ctx.lineTo(W / 2 + 5, H * 0.55); ctx.lineTo(W / 2 + 10, H); ctx.fill(); }
  const leaf = (x, y, r, light) => {
    const g = Math.round(50 + light * 70), rr = Math.round(28 + light * 40), b = Math.round(22 + light * 25);
    ctx.fillStyle = `rgb(${rr},${g},${b})`;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (kind === 'pine' ? 0.45 : 0.8), (rnd() - 0.5) * 1.2, 0, Math.PI * 2); ctx.fill();
  };
  const n = kind === 'pine' ? 2600 : 2200;
  for (let i = 0; i < n; i++) {
    let x, y, inside, edge;
    if (kind === 'pine') {
      // stacked tiers of a cone, wider at the bottom, ragged edges
      y = H * 0.04 + rnd() * H * 0.8;
      const t = (y - H * 0.04) / (H * 0.8);
      const half = (0.06 + 0.4 * t) * W * (0.85 + 0.15 * Math.sin(t * 38));
      x = W / 2 + (rnd() * 2 - 1) * half;
      edge = Math.abs(x - W / 2) / Math.max(1, half);
      inside = 1 - edge;
    } else {
      // a lumpy crown of several overlapping blobs
      const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd());
      const lump = 1 + 0.18 * Math.sin(a * 5 + 1) + 0.1 * Math.sin(a * 9);
      x = W / 2 + Math.cos(a) * rr * W * 0.44 * lump;
      y = H * 0.4 + Math.sin(a) * rr * H * 0.36 * lump;
      edge = rr; inside = 1 - rr;
    }
    // light from the upper right, darker inside / at the bottom
    const light = Math.max(0, Math.min(1, 0.35 + 0.45 * ((x - W / 2) / W) - 0.35 * (y / H) + 0.25 * edge - 0.15 * inside + (rnd() - 0.5) * 0.35));
    leaf(x, y, kind === 'pine' ? 5 + rnd() * 6 : 4 + rnd() * 6, light);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function garageTexture(team, idx, wall = '#d3d7de') {
  return canvasTex(1024, 192, (ctx, w, h) => {
    ctx.fillStyle = wall; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = team.color; ctx.fillRect(0, 0, w, 54);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 54, w, 5);
    ctx.fillStyle = team.accent; ctx.fillRect(0, 48, w, 6);
    ctx.fillStyle = '#fff';
    ctx.font = 'italic 900 38px "Arial Black", Arial, sans-serif';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(team.name.toUpperCase(), 100, 28);
    const layer = document.createElement('canvas'); layer.width = layer.height = 64;
    const lc = layer.getContext('2d'); lc.fillStyle = '#fff'; drawEmblemShape(lc, team.emblem, 32, 32, 22);
    ctx.drawImage(layer, 28, -5);
    for (let k = 0; k < 2; k++) {
      const x = 90 + k * 450;
      const g = ctx.createLinearGradient(0, 70, 0, h);
      g.addColorStop(0, '#0d0f14'); g.addColorStop(1, '#2b303a');
      ctx.fillStyle = g; ctx.fillRect(x, 72, 400, h - 72);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(x, 72, 400, 4);
      ctx.fillStyle = team.color; ctx.fillRect(x + 150, h - 22, 100, 6);
    }
    ctx.fillStyle = '#10131a'; ctx.font = '900 44px Arial'; ctx.textAlign = 'center';
    ctx.fillText(String(idx + 1), 40, 140);
  }, { repeat: false });
}

// ------------------------------------------------------------ geometry utils
function makeRibbon(track, start, count, aFn, bFn, y, uTile, vTile, uRel = false) {
  const { N, cx, cz, nx, nz, segLen, h } = track;
  const n = count + 1;
  const pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), nor = new Float32Array(n * 6);
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % N;
    const a = aFn(i), b = bFn(i);
    const yi = y + h[i];
    pos.set([cx[i] + nx[i] * a, yi, cz[i] + nz[i] * a, cx[i] + nx[i] * b, yi, cz[i] + nz[i] * b], k * 6);
    nor.set([0, 1, 0, 0, 1, 0], k * 6);
    const v = acc / vTile;
    uv.set(uRel ? [0, v, 1, v] : [a / uTile, v, b / uTile, v], k * 4);
    acc += segLen[i];
  }
  const idx = new Uint32Array(count * 6);
  for (let k = 0; k < count; k++) {
    const a0 = 2 * k, b0 = a0 + 1, a1 = a0 + 2, b1 = a0 + 3;
    idx.set([a0, b0, a1, b0, b1, a1], k * 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/** Contiguous runs [start, count] of samples where flag(i) is true (cyclic). */
function runsOf(N, flag, minLen = 2) {
  let start = -1;
  for (let i = 0; i < N; i++) if (!flag(i)) { start = i; break; }
  if (start < 0) return [[0, N]];
  const runs = [];
  let i = 0;
  while (i < N) {
    const idx = (start + i) % N;
    if (flag(idx)) {
      let len = 0;
      while (i + len < N && flag((start + i + len) % N)) len++;
      if (len >= minLen) runs.push([idx, len]);
      i += len;
    } else i++;
  }
  return runs;
}

/** Barrier strip between two polylines, with explicit normal. */
function makeStrip(track, start, count, p1, p2, normalFn, uvFn) {
  const { N } = track;
  const n = count + 1;
  const pos = new Float32Array(n * 6), nor = new Float32Array(n * 6), uv = new Float32Array(n * 4);
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % N;
    const a = p1(i), b = p2(i), nn = normalFn(i);
    pos.set([a[0], a[1], a[2], b[0], b[1], b[2]], k * 6);
    nor.set([nn[0], nn[1], nn[2], nn[0], nn[1], nn[2]], k * 6);
    const [u, v0, v1] = uvFn(i, acc);
    uv.set([u, v0, u, v1], k * 4);
    acc += track.segLen[i];
  }
  const idx = new Uint32Array(count * 6);
  for (let k = 0; k < count; k++) { const a0 = 2 * k; idx.set([a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2], k * 6); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

function worldUV(g, tile) {
  const p = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i));
    let u, v;
    if (ax > 0.5) { u = p.getZ(i); v = p.getY(i); }
    else if (ay > 0.5) { u = p.getX(i); v = p.getZ(i); }
    else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u / tile, v / tile);
  }
}

// -------------------------------------------------------------------- world
const TIME_OF_DAY = {
  day: {
    sunDir: [-0.55, 0.62, 0.42], sun: '#fff0d4', sunI: 2.6, hemiSky: '#cfe3ff', hemiGround: '#5b6b45', hemiI: 1.15,
    horizon: '#e9dcc6', top: '#2f6fd6', mid: '#8fbdf0', fog: [450, 3300], cloud: '#ffffff', exposure: 1.0,
  },
  sunset: {
    sunDir: [-0.82, 0.16, 0.36], sun: '#ffa760', sunI: 2.9, hemiSky: '#ffc6a3', hemiGround: '#3d3348', hemiI: 0.8,
    horizon: '#ffae7a', top: '#26306e', mid: '#d9788a', fog: [380, 2900], cloud: '#ffb48f', exposure: 1.08,
  },
};

const TIME_OF_DAY_COAST = {
  day: {
    sunDir: [-0.4, 0.7, 0.5], sun: '#fff7e3', sunI: 2.8, hemiSky: '#bfe0ff', hemiGround: '#a0956c', hemiI: 1.2,
    horizon: '#e4edf3', top: '#1a5bd0', mid: '#67aef0', fog: [650, 4400], cloud: '#ffffff', exposure: 1.02,
  },
  sunset: {
    sunDir: [-0.85, 0.14, 0.3], sun: '#ff9a4e', sunI: 3.0, hemiSky: '#ffcaa0', hemiGround: '#5a4a3a', hemiI: 0.85,
    horizon: '#ffb37f', top: '#262c6c', mid: '#e5838e', fog: [520, 3800], cloud: '#ffbd98', exposure: 1.1,
  },
};
/** Scenery sets: colours of the ground and track furniture, plus which props a circuit gets. */
const THEMES = {
  park: {
    grass: 'rgb(74,122,52)', grassTint: '#d6e6c4', mow: ['rgb(86,142,58)', 'rgb(70,120,48)'], asphalt: 'rgb(62,64,70)',
    curb: ['#e53935', '#f5f5f5'], gravel: 'rgb(190,164,112)', mountains: 'all', sea: false, trees: 'conifer', barrier: 'tyres',
    wall: '#d3d7de', building: '#c3c8d0', roof: '#e7eaf0', tower: '#d9dde4', clouds: 16, tod: TIME_OF_DAY,
    hills: ['#6f8aa0', '#a9bccb', '#8aa0b8', '#c4d0dc'],
  },
  alpine: {
    grass: 'rgb(78,112,58)', grassTint: '#c9dcb8', mow: ['rgb(80,128,56)', 'rgb(66,110,46)'], asphalt: 'rgb(56,58,64)',
    curb: ['#e53935', '#f5f5f5'], gravel: 'rgb(168,160,146)', mountains: 'all', sea: false, trees: 'conifer', barrier: 'tyres',
    wall: '#cfd3d8', building: '#b9bec6', roof: '#4d525b', tower: '#c9ced6', clouds: 12, tod: TIME_OF_DAY,
    hills: ['#5e6a72', '#e8ecef', '#7c8890', '#f4f6f8'], hillScale: 1.7,
  },
  coast: {
    grass: 'rgb(146,148,92)', grassTint: '#ece3bc', mow: ['rgb(150,160,90)', 'rgb(132,142,80)'], asphalt: 'rgb(80,80,84)',
    curb: ['#1f6bff', '#f5f5f5'], gravel: 'rgb(216,198,150)', mountains: 'land', sea: true, trees: 'palm', barrier: 'tecpro',
    wall: '#f1ece2', building: '#efe9dc', roof: '#c95b3a', tower: '#f4efe6', clouds: 9, tod: TIME_OF_DAY_COAST,
    hills: ['#9aa39a', '#d9dcd2', '#b3b9b0', '#e6e8e2'],
  },
};

/** Three stacked kart tyres; the top one shows its hole. Vertex colours keep all but the top tyre's paint black. */
function tyreStackGeometry() {
  const parts = [];
  const lathe = (prof, seg, y, dx, shade) => {
    const g = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    const col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i++) col[i] = shade(Math.floor(i / 3) % prof.length);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.translate(dx, y, 0);
    parts.push(g);
  };
  const side = [[0.29, -0.12], [0.33, 0], [0.29, 0.12]];
  lathe(side, 8, 0, 0, () => 0.012);
  lathe(side, 8, 0.25, 0.03, () => 0.012);
  lathe([...side, [0.18, 0.115], [0.16, 0.0], [0.001, -0.02]], 10, 0.5, -0.015, (k) => (k < 4 ? 1 : 0.01));
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return g;
}

export function buildWorld(scene, track, { shadows = true, shadowSize = 2048, renderer = null } = {}) {
  const theme = THEMES[track.profile && track.profile.theme] || THEMES.park;
  const T = makeTextures(theme);
  const root = new THREE.Group();
  scene.add(root);
  const disposables = [];
  const rand = mulberry32(2024);
  const { N, length, hw, barL, barR } = track;

  const horizon = new THREE.Color(theme.tod.day.horizon);
  scene.background = horizon.clone();
  scene.fog = new THREE.Fog(horizon, 450, 3300);

  // ---------------- lights
  const hemi = new THREE.HemisphereLight('#cfe3ff', '#5b6b45', 1.15);
  const HEMI_K = 0.55;   // most of the ambient light comes from the environment map (bakeEnvironment)
  root.add(hemi);
  const sun = new THREE.DirectionalLight('#fff0d4', 2.6);
  const sunDir = new THREE.Vector3(-0.55, 0.62, 0.42).normalize();
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48; sc.near = 10; sc.far = 400;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
  root.add(sun, sun.target);

  // ---------------- sky
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color('#2f6fd6') }, uMid: { value: new THREE.Color('#8fbdf0') },
      uHor: { value: horizon.clone() }, uSun: { value: sunDir.clone() },
    },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vDir; uniform vec3 uTop,uMid,uHor,uSun;
      void main(){ vec3 d = normalize(vDir); float h = d.y;
        vec3 c = mix(uHor, uMid, smoothstep(0.0,0.22,h)); c = mix(c, uTop, smoothstep(0.18,0.85,h));
        c = mix(c, uHor*0.8, smoothstep(0.0,-0.25,h));
        float sd = max(dot(d,normalize(uSun)),0.0);
        c += vec3(1.0,0.82,0.55)*(pow(sd,900.0)*3.0 + pow(sd,14.0)*0.28);
        gl_FragColor = vec4(c,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3600, 32, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  root.add(sky);

  // ---------------- image-based lighting: the sky dome and a grass-coloured ground baked into a PMREM map, so
  // paint, carbon, rims and visors reflect the real sky and every material gets soft light from all around
  let envRT = null;
  const pmrem = renderer ? new THREE.PMREMGenerator(renderer) : null;
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat);
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(95, 32), new THREE.MeshBasicMaterial({ color: theme.hemiGround || '#4c5a3c' }));
  envGround.rotation.x = -Math.PI / 2; envGround.position.y = -2;
  envScene.add(envSky, envGround);
  function bakeEnvironment() {
    if (!pmrem) return;
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.02);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.55;
  }

  // clouds
  const clouds = [];
  const cloudMat = new THREE.SpriteMaterial({ map: T.cloud, transparent: true, opacity: 0.85, depthWrite: false, fog: false });
  for (let i = 0; i < theme.clouds; i++) {
    const s = new THREE.Sprite(cloudMat);
    const a = rand() * Math.PI * 2, r = 700 + rand() * 1800;
    s.position.set(Math.cos(a) * r, 260 + rand() * 260, Math.sin(a) * r);
    const sz = 500 + rand() * 700;
    s.scale.set(sz, sz * 0.5, 1);
    root.add(s); clouds.push(s);
  }

  // ---------------- ground + mountains
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (let i = 0; i < N; i++) { minX = Math.min(minX, track.cx[i]); maxX = Math.max(maxX, track.cx[i]); minZ = Math.min(minZ, track.cz[i]); maxZ = Math.max(maxZ, track.cz[i]); }
  const centre = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
  T.grass.repeat.set(500, 500);
  // terrain: a dense patch that follows the circuit's height profile near the track and settles to the
  // base level further out, plus a far plane below everything (flat circuits: everything stays at 0)
  let minH = 0; for (let i = 0; i < N; i++) minH = Math.min(minH, track.h[i]);
  const baseH = minH - 0.5;
  const sampX = [], sampZ = [], sampH = [], sampR = [];
  for (let i = 0; i < N; i += 2) { sampX.push(track.cx[i]); sampZ.push(track.cz[i]); sampH.push(track.h[i]); sampR.push(Math.max(barL[i], barR[i]) + 12); }
  /** Ground height anywhere: the track height nearby, blending to the base level over ~220 m. */
  const groundAt = (x, z) => {
    let best = Infinity, k = 0;
    for (let n = 0; n < sampX.length; n++) { const dx = x - sampX[n], dz = z - sampZ[n]; const d2 = dx * dx + dz * dz; if (d2 < best) { best = d2; k = n; } }
    const d = Math.max(0, Math.sqrt(best) - sampR[k]);
    const w = Math.max(0, Math.min(1, 1 - d / 220));
    const sw = w * w * (3 - 2 * w);
    return baseH + (sampH[k] - baseH) * sw;
  };
  const groundMat = new THREE.MeshStandardMaterial({ map: T.grass, roughness: 1, color: theme.grassTint, envMapIntensity: 0.5 });
  const padT = 480, gridT = 12;
  const tw = maxX - minX + 2 * padT, th = maxZ - minZ + 2 * padT;
  const segX = Math.ceil(tw / gridT), segZ = Math.ceil(th / gridT);
  const terrain = new THREE.Mesh(new THREE.PlaneGeometry(tw, th, segX, segZ), groundMat);
  terrain.rotation.x = -Math.PI / 2; terrain.position.set(centre.x, -0.1, centre.z);
  terrain.updateMatrixWorld();
  {
    const pa = terrain.geometry.attributes.position; const v = new THREE.Vector3();
    for (let k = 0; k < pa.count; k++) { v.set(pa.getX(k), pa.getY(k), pa.getZ(k)).applyMatrix4(terrain.matrixWorld); pa.setZ(k, groundAt(v.x, v.z)); }
    pa.needsUpdate = true; terrain.geometry.computeVertexNormals();
  }
  terrain.receiveShadow = true; root.add(terrain);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000, 20, 20), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = baseH - 0.15; ground.receiveShadow = true;
  root.add(ground);

  for (let layer = 0; layer < 2; layer++) {
    const SEG = 160, ringR = [1700, 1950, 2250, 2700].map((r) => r + layer * 450);
    const pos = [], col = [], idx = [];
    const c0 = new THREE.Color(theme.hills[layer ? 2 : 0]), c1 = new THREE.Color(theme.hills[layer ? 3 : 1]);
    for (let r = 0; r < ringR.length; r++) {
      for (let s = 0; s <= SEG; s++) {
        const a = (s / SEG) * Math.PI * 2;
        const n1 = Math.sin(a * 5 + layer * 2) * 0.5 + Math.sin(a * 11 + 1.3 * layer) * 0.3 + Math.sin(a * 23) * 0.15 + 0.7;
        let hgt = [-5, 90, 210, 40][r] * (0.5 + 0.7 * n1) * (layer ? 1.4 : 1) * (theme.hillScale || 1);
        // coast: the hills stay inland (-z), towards the sea (+z) the horizon is open
        if (theme.mountains === 'land') hgt *= Math.max(0, Math.min(1, (-Math.sin(a) + 0.25) / 0.5));
        pos.push(centre.x + Math.cos(a) * ringR[r], hgt, centre.z + Math.sin(a) * ringR[r]);
        const t = Math.max(0, Math.min(1, hgt / 300));
        const c = c0.clone().lerp(c1, t);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let r = 0; r < ringR.length - 1; r++) for (let s = 0; s < SEG; s++) {
      const a = r * (SEG + 1) + s, b = a + 1, c = a + SEG + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true }));
    root.add(m);
  }

  // ---------------- sea, beach, harbour (coast)
  const seaZ = maxZ + 170;
  let seaMat = null;
  if (theme.sea) {
    T.sea.repeat.set(140, 70);
    seaMat = new THREE.MeshStandardMaterial({ map: T.sea, color: '#5fb0e0', roughness: 0.22, metalness: 0.15 });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(14000, 7000), seaMat);
    sea.receiveShadow = false; sea.frustumCulled = false;
    sea.rotation.x = -Math.PI / 2; sea.position.set(centre.x, 0.22, seaZ + 3500); root.add(sea);
    const beach = new THREE.Mesh(new THREE.PlaneGeometry(14000, 150), new THREE.MeshStandardMaterial({ color: '#e9dcae', roughness: 1, map: T.gravel }));
    T.gravel.repeat.set(400, 6);
    beach.rotation.x = -Math.PI / 2; beach.position.set(centre.x, 0.12, seaZ - 60); root.add(beach);
    const foam = new THREE.Mesh(new THREE.PlaneGeometry(14000, 6), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }));
    foam.rotation.x = -Math.PI / 2; foam.position.set(centre.x, 0.3, seaZ + 1); root.add(foam);
    // pier with a line of lamps
    const pierMat = new THREE.MeshStandardMaterial({ color: '#8a7a62', roughness: 0.9 });
    const pier = new THREE.Mesh(new THREE.BoxGeometry(8, 0.8, 260), pierMat);
    pier.position.set(centre.x + 260, 2.2, seaZ + 110); pier.castShadow = true; root.add(pier);
    const postGeo = new THREE.CylinderGeometry(0.35, 0.4, 3, 6);
    const posts = new THREE.InstancedMesh(postGeo, pierMat, 28);
    const pm = new THREE.Matrix4();
    for (let k = 0; k < 28; k++) { pm.makeTranslation(centre.x + 260 + (k % 2 ? 3.4 : -3.4), 0.9, seaZ - 10 + Math.floor(k / 2) * 18); posts.setMatrixAt(k, pm); }
    root.add(posts);
    // lighthouse on a rock at the end of the bay
    const rockX = minX - 180, rockZ = seaZ + 40;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(26, 1), new THREE.MeshStandardMaterial({ color: '#6d6a62', roughness: 1, flatShading: true }));
    rock.position.set(rockX, -6, rockZ); rock.scale.set(1.6, 0.6, 1.2); root.add(rock);
    const lhMat = new THREE.MeshStandardMaterial({ color: '#f6f3ea', roughness: 0.7 });
    const lh = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.4, 30, 14), lhMat); lh.position.set(rockX, 22, rockZ); lh.castShadow = true; root.add(lh);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.9, 5, 14), new THREE.MeshStandardMaterial({ color: '#d8352c', roughness: 0.7 })); band.position.set(rockX, 20, rockZ); root.add(band);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 3.2, 12), new THREE.MeshStandardMaterial({ color: '#2a2d36', roughness: 0.3, metalness: 0.6 })); lamp.position.set(rockX, 38.5, rockZ); root.add(lamp);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff3b0' })); glow.position.set(rockX, 38.5, rockZ); root.add(glow);
    // sailing boats out in the bay
    const hull = new THREE.BoxGeometry(2.6, 1.2, 7); hull.translate(0, 0.5, 0);
    const mast = new THREE.CylinderGeometry(0.08, 0.1, 11, 5); mast.translate(0, 6, 0.5);
    const sail = new THREE.BoxGeometry(0.06, 7, 3.2); sail.translate(0, 7, -1.2);
    const boats = new THREE.InstancedMesh(mergeGeometries([hull, mast, sail]), new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.6 }), 10);
    const bm4 = new THREE.Matrix4(), bq = new THREE.Quaternion();
    for (let k = 0; k < 10; k++) {
      bq.setFromEuler(new THREE.Euler(0, rand() * 6.28, (rand() - 0.5) * 0.1));
      bm4.compose(new THREE.Vector3(minX - 300 + rand() * (maxX - minX + 600), 0, seaZ + 120 + rand() * 650), bq, new THREE.Vector3(1, 1, 1));
      boats.setMatrixAt(k, bm4);
    }
    root.add(boats);
  }

  // ---------------- track surfaces
  let layerN = 0;
  const mat = (opts) => {
    layerN++;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -layerN, polygonOffsetUnits: -layerN, ...opts });
    return m;
  };
  const addMesh = (geo, material, { shadow = true } = {}) => {
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = shadow; root.add(m);
    return m;
  };
  const sides = (fn) => { fn(-1); fn(1); };

  // mowed runoff
  T.mow.repeat.set(1, 1);
  const mowMat = mat({ map: T.mow });
  sides((sd) => {
    const inner = (i) => sd * hw[i];
    const outer = (i) => sd * ((sd < 0 ? barL[i] : barR[i]) + 10);
    const g = sd < 0 ? makeRibbon(track, 0, N, outer, inner, 0.0, 6, 40) : makeRibbon(track, 0, N, inner, outer, 0.0, 6, 40);
    addMesh(g, mowMat);
  });

  // gravel traps
  const gravelMat = mat({ map: T.gravel });
  sides((sd) => {
    const arr = sd < 0 ? track.gravelL : track.gravelR;
    runsOf(N, (i) => arr[i] > 0.05).forEach(([s, c]) => {
      const a = (i) => sd * (hw[i] + CURB_W), b = (i) => sd * (hw[i] + CURB_W + arr[i]);
      addMesh(sd < 0 ? makeRibbon(track, s, c, b, a, 0.012, 6, 6) : makeRibbon(track, s, c, a, b, 0.012, 6, 6), gravelMat);
    });
  });

  // asphalt
  const asphaltMat = mat({ map: T.asphalt, color: '#d9d3c9' });   // a touch warm: the sky light alone made it bluish
  const asphaltBase = { roughness: asphaltMat.roughness, color: asphaltMat.color.clone() };
  addMesh(makeRibbon(track, 0, N, (i) => -hw[i], (i) => hw[i], 0.02, 8, 8), asphaltMat);
  // rubbered-in racing line
  const rubberMat = mat({ map: T.rubber, transparent: true, depthWrite: false });
  addMesh(makeRibbon(track, 0, N, (i) => track.line.off[i] - 1.9, (i) => track.line.off[i] + 1.9, 0.03, 1, 6, true), rubberMat, { shadow: false });

  // pit road (apron + lane)
  const pitMat = mat({ map: T.asphalt, color: '#b8bcc4' });
  runsOf(N, (i) => track.pitActive[i]).forEach(([s, c]) => {
    addMesh(makeRibbon(track, s, c, (i) => hw[i], (i) => track.pitOuter[i], 0.024, 8, 8), pitMat);
  });

  // curbs
  const curbMat = mat({ map: T.curb });
  T.curb.repeat.set(1, 1);
  sides((sd) => {
    const flags = sd < 0 ? track.curbL : track.curbR;
    runsOf(N, (i) => flags[i]).forEach(([s, c]) => {
      const a = (i) => sd * hw[i], b = (i) => sd * (hw[i] + CURB_W);
      addMesh(sd < 0 ? makeRibbon(track, s, c, b, a, 0.034, 1.6, 2.4) : makeRibbon(track, s, c, a, b, 0.034, 1.6, 2.4), curbMat);
    });
  });

  // lines
  const whiteMat = mat({ color: '#f2f2f2', roughness: 0.8 });
  const yellowMat = mat({ color: '#f5c518', roughness: 0.8 });
  sides((sd) => {
    const skip = (i) => sd > 0 && track.pitActive[i];
    runsOf(N, (i) => !skip(i)).forEach(([s, c]) => {
      const a = (i) => sd * (hw[i] - 0.65), b = (i) => sd * (hw[i] - 0.4);
      addMesh(sd < 0 ? makeRibbon(track, s, c, a, b, 0.04, 1, 4) : makeRibbon(track, s, c, a, b, 0.04, 1, 4), whiteMat, { shadow: false });
    });
  });
  runsOf(N, (i) => track.pitWall[i]).forEach(([s, c]) => {
    addMesh(makeRibbon(track, s, c, (i) => hw[i] + 1.7, (i) => hw[i] + 1.95, 0.04, 1, 4), whiteMat, { shadow: false });
    addMesh(makeRibbon(track, s, c, (i) => track.pitOuter[i] - 0.8, (i) => track.pitOuter[i] - 0.55, 0.04, 1, 4), yellowMat, { shadow: false });
  });

  // ---------------- hazards: patches on the asphalt, boulders, warning boards (tunnel / fog below)
  const hz = track.hazards || { grip: [], rocks: [], visual: [], wind: [], wet: [] };
  const sampleOf = (sv) => Math.floor((((sv % length) + length) % length) / (length / N)) % N;
  const patchMat = { oil: mat({ map: T.oil, transparent: true, roughness: 0.15, metalness: 0.3 }), dirt: mat({ map: T.dirt, transparent: true }), bumps: mat({ map: T.bumps, transparent: true }), ice: mat({ color: '#dff3ff', transparent: true, opacity: 0.55, roughness: 0.1 }) };
  for (const z of hz.grip) {
    const i0 = sampleOf(z.s0), cnt = Math.max(2, sampleOf(z.s1) - i0);
    const a = (i) => Math.max(-hw[i], z.lat0), b = (i) => Math.min(hw[i], z.lat1);
    const m = addMesh(makeRibbon(track, i0, cnt, a, b, 0.045, z.type === 'bumps' ? 2 : 4, z.type === 'bumps' ? 1.5 : 4), patchMat[z.type] || patchMat.dirt, { shadow: false });
    m.renderOrder = 1;
  }
  for (const z of hz.wet) {
    const i0 = sampleOf(z.s0), cnt = Math.max(2, sampleOf(z.s1) - i0);
    const m = addMesh(makeRibbon(track, i0, cnt, (i) => -hw[i], (i) => hw[i], 0.042, 6, 6), mat({ map: T.wetpatch, transparent: true, roughness: 0.2, metalness: 0.2 }), { shadow: false });
    m.renderOrder = 1;
  }
  const boardCanvas = (text, bg) => canvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#111'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = '#111'; ctx.font = '900 44px "Arial Black", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, w / 2, h / 2);
  }, { repeat: false });
  const warn = (sv, text, bg = '#ffd21f') => {
    const p = track.pointAt(sv - 70, -(hw[sampleOf(sv)] + 2.2));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshBasicMaterial({ map: boardCanvas(text, bg), side: THREE.DoubleSide }));
    sign.position.set(p.x, p.y + 2.1, p.z); sign.rotation.y = p.heading + Math.PI; root.add(sign);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), postMat); post.position.set(p.x, p.y + 1.1, p.z); root.add(post);
  };
  const postMat = new THREE.MeshStandardMaterial({ color: '#565b66', metalness: 0.5, roughness: 0.5 });
  for (const z of hz.grip) warn(z.s0, { oil: 'OIL', dirt: 'DIRT', bumps: 'BUMPS', ice: 'ICE' }[z.type] || 'CAUTION');
  for (const z of hz.wet) warn(z.s0, 'WET', '#7fb6ff');
  for (const z of hz.wind) warn(z.s0, 'WIND', '#f5f5f5');
  for (const r of hz.rocks) {
    warn(r.s, 'ROCKS', '#ff7a1a');
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r.r, 1), new THREE.MeshStandardMaterial({ map: T.rockface, roughness: 1, flatShading: true }));
    rock.position.set(r.x, r.y + r.r * 0.55, r.z); rock.scale.set(1.15, 0.85, 1.0); rock.rotation.set(0.3, r.s * 0.01, 0.2); rock.castShadow = true; root.add(rock);
    for (let k = 0; k < 4; k++) {   // rubble around it
      const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25 + rand() * 0.3, 0), rock.material);
      pebble.position.set(r.x + (rand() - 0.5) * 5, r.y + 0.15, r.z + (rand() - 0.5) * 5); root.add(pebble);
    }
  }

  // start/finish line + grid boxes
  const place = (obj, s, lat, y, extraRot = 0) => {
    const p = track.pointAt(s, lat);
    obj.position.set(p.x, y + p.y, p.z);
    obj.rotation.y = p.heading + extraRot;
    return p;
  };
  const finish = new THREE.Mesh(new THREE.PlaneGeometry(2 * hw[0], 1.6), new THREE.MeshStandardMaterial({ map: T.checker, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -20, polygonOffsetUnits: -20 }));
  finish.rotation.order = 'YXZ'; finish.rotation.x = -Math.PI / 2;
  place(finish, 0, 0, 0.05, Math.PI / 2);
  finish.receiveShadow = true;
  root.add(finish);
  const boxMat = new THREE.MeshBasicMaterial({ map: T.gridBox, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -22, polygonOffsetUnits: -22 });
  for (let k = 0; k < GRID_SIZE; k++) {
    const g = track.gridSlot(k);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.4), boxMat);
    m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2;
    m.position.set(g.x, g.y + 0.045, g.z); m.rotation.y = g.heading;
    // plane's +y edge should point ahead of the car
    m.position.x += Math.sin(g.heading) * 1.0; m.position.z += Math.cos(g.heading) * 1.0;
    root.add(m);
  }

  // ---------------- barriers
  const adsMat = new THREE.MeshStandardMaterial({ map: T.ads, roughness: 0.6, side: THREE.DoubleSide });
  const concMat = new THREE.MeshStandardMaterial({ map: T.concrete, roughness: 0.9, side: THREE.DoubleSide });
  const barrierGeos = { ads: [], conc: [] };
  sides((sd) => {
    const bar = (i) => (sd < 0 ? barL[i] : barR[i]);
    const skip = (i) => sd > 0 && i >= 0 && inPitParallel(i);
    runsOf(N, (i) => !skip(i)).forEach(([s, c]) => {
      const P = (lat, y) => (i) => [track.cx[i] + track.nx[i] * sd * lat(i), y + track.h[i], track.cz[i] + track.nz[i] * sd * lat(i)];
      const inN = (i) => [-sd * track.nx[i], 0, -sd * track.nz[i]];
      const outN = (i) => [sd * track.nx[i], 0, sd * track.nz[i]];
      // wall sections (hazard 'walls') get a tall concrete face instead of the advertising boards
      runsOf(c, (k) => !track.wallZone[(s + k) % N]).forEach(([k0, kc]) => {
        barrierGeos.ads.push(makeStrip(track, s + k0, kc, P(bar, 0), P(bar, 1.0), inN, (i, acc) => [acc / 32, 0, 1]));
      });
      runsOf(c, (k) => !!track.wallZone[(s + k) % N]).forEach(([k0, kc]) => {
        barrierGeos.conc.push(makeStrip(track, s + k0, kc, P(bar, 0), P(bar, 2.6), inN, (i, acc) => [acc / 6, 0, 2.6]));
      });
      const top = (i) => bar(i) + 0.45;
      barrierGeos.conc.push(makeStrip(track, s, c, P(bar, 1.0), P(top, 1.0), () => [0, 1, 0], (i, acc) => [acc / 6, 0, 1]));
      barrierGeos.conc.push(makeStrip(track, s, c, P(top, 1.0), P(top, 0), outN, (i, acc) => [acc / 6, 0, 1]));
    });
  });
  function inPitParallel(i) { return track.pitWall[i] === 1; }
  const adsMesh = new THREE.Mesh(mergeGeometries(barrierGeos.ads), adsMat);
  adsMesh.receiveShadow = true; root.add(adsMesh);
  const concMesh = new THREE.Mesh(mergeGeometries(barrierGeos.conc), concMat);
  concMesh.receiveShadow = true; root.add(concMesh);

  // tyre walls on the outside of corners (instanced)
  const tyreSpots = [];
  const kart = track.vehicle === 'kart';   // kart circuit: tyre stacks along the whole barrier line, smaller buildings
  sides((sd) => {
    const arr = sd < 0 ? track.gravelL : track.gravelR;
    let carry = 0;
    for (let i = 0; i < N; i++) {
      if (kart) {
        // a closed wall of stacks: several per track sample, 0.7 m apart, in front of the barrier
        if (sd > 0 && inPitParallel(i)) continue;
        const j = (i + 1) % N, n = Math.max(1, Math.round(track.segLen[i] / 0.7));
        const latI = sd * ((sd < 0 ? barL[i] : barR[i]) - 0.4), latJ = sd * ((sd < 0 ? barL[j] : barR[j]) - 0.4);
        for (let k = 0; k < n; k++) {
          const t = k / n;
          const x0 = track.cx[i] + track.nx[i] * latI, z0 = track.cz[i] + track.nz[i] * latI;
          const x1 = track.cx[j] + track.nx[j] * latJ, z1 = track.cz[j] + track.nz[j] * latJ;
          tyreSpots.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, i]);
        }
        continue;
      }
      if (arr[i] < 3) { carry = 0; continue; }
      carry += track.segLen[i];
      if (carry < 1.15) continue;
      carry = 0;
      const lat = sd * ((sd < 0 ? barL[i] : barR[i]) - 0.62);
      tyreSpots.push([track.cx[i] + track.nx[i] * lat, track.cz[i] + track.nz[i] * lat, i]);
    }
  });
  if (tyreSpots.length && theme.barrier === 'tecpro') {
    // TecPro-style blocks: one box per spot, blue and white
    const blockGeo = new THREE.BoxGeometry(1.1, 1.05, 1.1); blockGeo.translate(0, 0.52, 0);
    const inst = new THREE.InstancedMesh(blockGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), tyreSpots.length);
    const m4 = new THREE.Matrix4(), c = new THREE.Color();
    tyreSpots.forEach(([x, z, i], k) => {
      m4.makeRotationY(track.psi[i]); m4.setPosition(x, track.h[i], z);
      inst.setMatrixAt(k, m4);
      inst.setColorAt(k, c.set(Math.floor(k / 3) % 2 ? '#1f6bff' : '#f4f4f4'));
    });
    inst.castShadow = false; inst.receiveShadow = true;
    root.add(inst);
  } else if (tyreSpots.length) {
    let tyreGeo = kart ? new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12) : new THREE.CylinderGeometry(0.52, 0.52, 0.36, 14);
    if (kart) { tyreGeo.dispose(); tyreGeo = tyreStackGeometry(); }
    const tyreMat = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: kart });
    const per = kart ? 1 : 3;   // kart: one instance is a whole stack
    // in stretches, so that the stacks out of view are culled (a kart circuit has ~10,000 tyres)
    const CHUNK = 150;
    let inst = null;
    const cols = ['#1a1a1c', '#f2f2f2', '#1a1a1c', '#e53935', '#1a1a1c', '#1f6bff'];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    const tilt = kart ? 0.03 : 0.08;
    let n = 0;
    tyreSpots.forEach(([x, z, i], k) => {
      if (k % CHUNK === 0) {
        inst = new THREE.InstancedMesh(tyreGeo, tyreMat, Math.min(CHUNK, tyreSpots.length - k) * per);
        inst.castShadow = false; inst.receiveShadow = true;
        root.add(inst);
        n = 0;
      }
      for (let h = 0; h < per; h++) {
        q.setFromEuler(new THREE.Euler((rand() - 0.5) * tilt, rand() * 6.28, (rand() - 0.5) * tilt));
        m4.compose(new THREE.Vector3(x + (rand() - 0.5) * 0.1, track.h[i] + (kart ? 0.12 : 0.2 + h * 0.37), z + (rand() - 0.5) * 0.1), q, new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(n, m4);
        // kart circuits: the top tyre of every stack painted, alternating red and white blocks
        inst.setColorAt(n, c.set(kart ? (Math.floor(k / 4) % 2 ? '#e53935' : '#f2f2f2') : cols[Math.floor(i / 6 + h) % cols.length]));
        n++;
      }
    });
  }

  // ---------------- pit wall, garages, race control
  const boxAt = (w, h, l, s, lat, y, rot = 0) => {
    const g = new THREE.BoxGeometry(w, h, l);
    const p = track.pointAt(s, lat);
    g.rotateY(p.heading + rot); g.translate(p.x, y + p.y, p.z);
    return g;
  };
  const wallLat = hw[0] + (PIT.wallA + PIT.wallB) / 2;
  const pitWallMesh = new THREE.Mesh(boxAt(PIT.wallB - PIT.wallA, 1.0, PIT.u2 - PIT.u1, (PIT.u1 + PIT.u2) / 2, wallLat, 0.5), new THREE.MeshStandardMaterial({ map: T.concrete, color: '#e6e6e6' }));
  pitWallMesh.receiveShadow = true; pitWallMesh.castShadow = true; root.add(pitWallMesh);
  const wallTop = new THREE.Mesh(boxAt(PIT.wallB - PIT.wallA + 0.1, 0.12, PIT.u2 - PIT.u1, (PIT.u1 + PIT.u2) / 2, wallLat, 1.04), new THREE.MeshStandardMaterial({ color: '#c3c7cf', roughness: 0.7 }));
  root.add(wallTop);

  const garageLat = hw[0] + PIT.gap + PIT.width + 1.5 + 5.5;
  const bays = TEAMS.length;
  const bayLen = (2 * PIT.boxU) / bays;
  TEAMS.forEach((team, k) => {
    const u = -PIT.boxU + bayLen * (k + 0.5);
    const gw = kart ? 7 : 11, gh = kart ? 3.4 : 5.6;   // kart paddock boxes are smaller
    const g = new THREE.BoxGeometry(gw, gh, bayLen - 0.2);
    const p = track.pointAt(u, garageLat - (kart ? 2 : 0));
    const front = new THREE.MeshStandardMaterial({ map: garageTexture(team, k, theme.wall), roughness: 0.7 });
    const side = new THREE.MeshStandardMaterial({ color: theme.building, roughness: 0.85 });
    const m = new THREE.Mesh(g, [front, side, new THREE.MeshStandardMaterial({ color: theme.roof }), side, side, side]);
    m.position.set(p.x, gh / 2 + p.y, p.z); m.rotation.y = p.heading;
    m.castShadow = true; m.receiveShadow = true;
    root.add(m);
    // painted pit box on the lane
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.4), new THREE.MeshBasicMaterial({ color: team.color, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -20, polygonOffsetUnits: -20 }));
    bm.rotation.order = 'YXZ'; bm.rotation.x = -Math.PI / 2;
    place(bm, u, hw[0] + PIT.gap + PIT.width - 2.2, 0.05, Math.PI / 2);
    root.add(bm);
    // pit-wall stand
    const stand = new THREE.Mesh(boxAt(0.9, 1.5, 2.2, u, wallLat, 1.4), new THREE.MeshStandardMaterial({ color: team.color, roughness: 0.5 }));
    stand.castShadow = true; root.add(stand);
  });
  // race control tower behind the garages
  const towerLat = garageLat + 17;
  const towerMats = [new THREE.MeshStandardMaterial({ map: T.glass, roughness: 0.2, metalness: 0.4 }), ...Array(5).fill(0).map(() => new THREE.MeshStandardMaterial({ color: theme.tower, roughness: 0.8 }))];
  const tdim = kart ? [8, 7, 24] : [14, 17, 60];   // race control: a small two-storey building at a kart track
  const tower = new THREE.Mesh(new THREE.BoxGeometry(tdim[0], tdim[1], tdim[2]), towerMats);
  const tp = track.pointAt(0, towerLat - (kart ? 8 : 0));
  tower.position.set(tp.x, tdim[1] / 2 + tp.y, tp.z); tower.rotation.y = tp.heading; tower.castShadow = true; tower.receiveShadow = true;
  root.add(tower);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(tdim[0] + 2, 0.6, tdim[2] + 2), new THREE.MeshStandardMaterial({ color: '#2a2d36' }));
  deck.position.set(tp.x, tdim[1] + 0.3 + tp.y, tp.z); deck.rotation.y = tp.heading; root.add(deck);

  // ---------------- start gantry + lights
  const gantry = new THREE.Group();
  const gMat = new THREE.MeshStandardMaterial({ color: '#2a2d36', roughness: 0.5, metalness: 0.5 });
  const gp = track.pointAt(0, 0);
  gantry.position.set(gp.x, gp.y, gp.z); gantry.rotation.y = gp.heading;
  // local +x is the LEFT of the direction of travel; the pit lane is on the right (-x)
  const xLeft = hw[0] + 3.5, xRight = -(hw[0] + PIT.gap + PIT.width + 2.5);
  const span = xLeft - xRight;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 1.5, 1.4), gMat);
  beam.position.set((xLeft + xRight) / 2, 8.2, 0);
  beam.castShadow = true;
  gantry.add(beam);
  const pillarL = new THREE.Mesh(new THREE.BoxGeometry(1.3, 8.2, 1.3), gMat); pillarL.position.set(xLeft, 4.1, 0);
  const pillarR = new THREE.Mesh(new THREE.BoxGeometry(1.3, 8.2, 1.3), gMat); pillarR.position.set(xRight, 4.1, 0);
  gantry.add(pillarL, pillarR);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.7, 1.3), new THREE.MeshBasicMaterial({
    map: canvasTex(1024, 96, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#0d0f14'); g.addColorStop(1, '#1b1f2a');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff'; ctx.font = 'italic 900 62px "Arial Black", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(GAME_TITLE, w / 2, h / 2 + 2);
      ctx.fillStyle = '#ff3b30'; ctx.fillRect(0, h - 8, w, 8);
    }, { repeat: false }),
  }));
  banner.position.copy(beam.position); banner.position.z = -0.72; banner.rotation.y = Math.PI;
  const banner2 = banner.clone(); banner2.position.z = 0.72; banner2.rotation.y = 0;
  gantry.add(banner, banner2);
  // lights panel facing the grid (grid is behind the line = local -z)
  const panel = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.5, 0.5), new THREE.MeshStandardMaterial({ color: '#0b0c10', roughness: 0.6 }));
  panel.position.set(0, 6.3, 0);
  gantry.add(panel);
  const strut1 = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2, 0.15), gMat); strut1.position.set(-3, 7.4, 0);
  const strut2 = strut1.clone(); strut2.position.x = 3;
  gantry.add(strut1, strut2);
  const lightOff = new THREE.MeshBasicMaterial({ color: '#3a0b0b' });
  const lightOn = new THREE.MeshBasicMaterial({ color: '#ff2a1c' });
  const lamps = [];
  for (let i = 0; i < 5; i++) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.2, 16), lightOff);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(-3.6 + i * 1.8, 6.3, -0.33);
    gantry.add(lamp); lamps.push(lamp);
  }
  root.add(gantry);
  const startLights = {
    set(n) { lamps.forEach((l, i) => { l.material = i < n ? lightOn : lightOff; }); },
  };

  // ---------------- grandstands, billboards, bridge (placed where there is room)
  const sCurvOK = (s, half) => {
    for (let o = -half; o <= half; o += 8) {
      const i = Math.floor((((s + o) % length) + length) % length / (length / N)) % N;
      if (Math.abs(track.curv[i]) > 0.0016) return false;
    }
    return true;
  };
  const clearance = (x, z, minD, ignoreS, ignoreR = 160) => {
    for (let i = 0; i < N; i += 2) {
      let ds = Math.abs(track.S[i] - ignoreS); ds = Math.min(ds, length - ds);
      if (ds < ignoreR) continue;
      const dx = x - track.cx[i], dz = z - track.cz[i];
      if (dx * dx + dz * dz < minD * minD) return false;
    }
    return true;
  };
  const crowdGeos = [], roofGeos = [], steelGeos = [];
  const stands = [];
  const addStand = (s, side, len) => {
    const i = Math.floor((((s % length) + length) % length) / (length / N)) % N;
    const base = (side < 0 ? barL[i] : barR[i]) + 5;
    const out = side < 0 ? 1 : -1; // local x direction away from track
    const tiers = 6, depth = 1.9;
    for (let k = 0; k < tiers; k++) {
      const h = 0.7 * (k + 1);
      const g = new THREE.BoxGeometry(depth, h, len);
      worldUV(g, 3.2);
      const p = track.pointAt(s, side * (base + depth * k + depth / 2));
      g.rotateY(p.heading); g.translate(p.x, h / 2 + p.y, p.z);
      crowdGeos.push(g);
    }
    const mid = base + (tiers * depth) / 2;
    const rg = new THREE.BoxGeometry(tiers * depth + 2, 0.35, len + 3);
    const rp = track.pointAt(s, side * mid);
    rg.rotateY(rp.heading); rg.translate(rp.x, 7.6 + rp.y, rp.z); roofGeos.push(rg);
    for (const e of [-1, 1]) for (const f of [0.15, 0.95]) {
      const pg = new THREE.BoxGeometry(0.4, 7.6, 0.4);
      const pp = track.pointAt(s + e * (len / 2 - 1), side * (base + tiers * depth * f));
      pg.rotateY(pp.heading); pg.translate(pp.x, 3.8 + pp.y, pp.z); steelGeos.push(pg);
    }
    stands.push({ s, side });
    return out;
  };
  // opposite the pits on the main straight
  addStand(-95, -1, 90); addStand(105, -1, 100);
  // find more spots on straights with clearance
  const candidates = [];
  for (let s = 400; s < length - 450; s += 40) candidates.push(s);
  candidates.sort(() => rand() - 0.5);
  let extra = 0;
  for (const s of candidates) {
    if (extra >= 5) break;
    const side = rand() < 0.5 ? -1 : 1;
    const len = 60;
    if (!sCurvOK(s, len / 2 + 10)) continue;
    if (stands.some((st) => { let d = Math.abs(st.s - s); d = Math.min(d, length - d); return d < 220; })) continue;
    const i = Math.floor(s / (length / N)) % N;
    const p = track.pointAt(s, side * ((side < 0 ? barL[i] : barR[i]) + 16));
    if (!clearance(p.x, p.z, 75, s)) continue;
    addStand(s, side, len); extra++;
  }
  if (crowdGeos.length) {
    const crowdMesh = new THREE.Mesh(mergeGeometries(crowdGeos), new THREE.MeshStandardMaterial({ map: T.crowd, roughness: 0.9 }));
    crowdMesh.receiveShadow = true; crowdMesh.castShadow = true; root.add(crowdMesh);
    const roofMesh = new THREE.Mesh(mergeGeometries(roofGeos), new THREE.MeshStandardMaterial({ color: theme.roof, roughness: 0.6 }));
    roofMesh.castShadow = true; root.add(roofMesh);
    const steelMesh = new THREE.Mesh(mergeGeometries(steelGeos), new THREE.MeshStandardMaterial({ color: '#6b717c', roughness: 0.5, metalness: 0.5 }));
    root.add(steelMesh);
  }

  // billboards
  const boardTex = [0, 1, 2].map((k) => canvasTex(512, 160, (ctx, w, h) => {
    const [a, ca] = SPONSORS[(k * 2) % 8], [b, cb] = SPONSORS[(k * 2 + 3) % 8];
    ctx.fillStyle = ca; ctx.fillRect(0, 0, w / 2, h); ctx.fillStyle = cb; ctx.fillRect(w / 2, 0, w / 2, h);
    ctx.fillStyle = '#fff'; ctx.font = 'italic 900 56px "Arial Black", Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(a, w / 4, h / 2); ctx.fillText(b, (3 * w) / 4, h / 2);
  }, { repeat: false }));
  let boards = 0;
  for (let s = 250; s < length - 100 && boards < 9; s += 330 + rand() * 120) {
    const i = Math.floor(s / (length / N)) % N;
    const side = boards % 2 ? 1 : -1;
    if (!sCurvOK(s, 20)) continue;
    const lat = side * ((side < 0 ? barL[i] : barR[i]) + 4);
    const p = track.pointAt(s, lat);
    if (!clearance(p.x, p.z, 30, s, 80)) continue;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(18, 5.6), new THREE.MeshBasicMaterial({ map: boardTex[boards % 3], side: THREE.DoubleSide }));
    // face the track: plane normal is local +z -> rotate to look along the lateral direction
    board.position.set(p.x, 5.2 + p.y, p.z);
    board.rotation.y = p.heading + (side < 0 ? -Math.PI / 2 : Math.PI / 2);
    root.add(board);
    for (const o of [-6, 6]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.2, 0.4), postMat);
      const pp = track.pointAt(s + o, lat); post.position.set(pp.x, 2.6 + pp.y, pp.z); root.add(post);
    }
    boards++;
  }

  // sponsor bridge on the back straight
  for (let s = length * 0.18; s < length * 0.4; s += 20) {
    if (!sCurvOK(s, 12)) continue;
    const i = Math.floor(s / (length / N)) % N;
    const half = Math.max(barL[i], barR[i]) + 1.5;
    const bp = track.pointAt(s, 0);
    const bridge = new THREE.Group();
    bridge.position.set(bp.x, bp.y, bp.z); bridge.rotation.y = bp.heading;
    const deckM = new THREE.Mesh(new THREE.BoxGeometry(2 * half + 2, 1.4, 2.4), gMat); deckM.position.y = 9.2; deckM.castShadow = true;
    const ban = new THREE.Mesh(new THREE.PlaneGeometry(2 * half - 4, 2.6), new THREE.MeshBasicMaterial({ map: boardTex[0], side: THREE.DoubleSide }));
    ban.position.set(0, 11.3, 0);
    bridge.add(deckM, ban);
    for (const sd of [-1, 1]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(1.4, 9.2, 1.8), gMat); pl.position.set(sd * (half + 0.2), 4.6, 0); pl.castShadow = true; bridge.add(pl); }
    root.add(bridge);
    break;
  }

  // ---------------- tunnel (rock arch over the track) and fog zones (handled by the game loop)
  const fogZones = [];
  for (const z of hz.visual) {
    if (z.type === 'fog') { fogZones.push({ s0: z.s0, s1: z.s1 }); continue; }
    if (z.type !== 'tunnel') continue;
    const i0 = sampleOf(z.s0), cnt = Math.max(2, sampleOf(z.s1) - i0);
    const rockMat = new THREE.MeshStandardMaterial({ map: T.rockface, roughness: 1, side: THREE.DoubleSide });
    const wallH = 6.5;
    // side walls, ceiling, portal faces
    const side = (sd) => makeStrip(track, i0, cnt, (i) => [track.cx[i] + track.nx[i] * sd * (hw[i] + 1.2), track.h[i], track.cz[i] + track.nz[i] * sd * (hw[i] + 1.2)], (i) => [track.cx[i] + track.nx[i] * sd * (hw[i] + 1.2), track.h[i] + wallH, track.cz[i] + track.nz[i] * sd * (hw[i] + 1.2)], (i) => [-sd * track.nx[i], 0, -sd * track.nz[i]], (i, acc) => [acc / 8, 0, 1]);
    const ceil = makeStrip(track, i0, cnt, (i) => [track.cx[i] + track.nx[i] * -(hw[i] + 1.2), track.h[i] + wallH, track.cz[i] + track.nz[i] * -(hw[i] + 1.2)], (i) => [track.cx[i] + track.nx[i] * (hw[i] + 1.2), track.h[i] + wallH, track.cz[i] + track.nz[i] * (hw[i] + 1.2)], () => [0, -1, 0], (i, acc) => [acc / 8, 0, 3]);
    const tunnel = new THREE.Mesh(mergeGeometries([side(-1), side(1), ceil]), rockMat);
    tunnel.receiveShadow = true; tunnel.castShadow = true; root.add(tunnel);
    // a thick hill over the tunnel so it reads as a mountain spur
    const mound = new THREE.Mesh(mergeGeometries([
      makeStrip(track, i0, cnt, (i) => [track.cx[i] + track.nx[i] * -(hw[i] + 1.2), track.h[i] + wallH, track.cz[i] + track.nz[i] * -(hw[i] + 1.2)], (i) => [track.cx[i] + track.nx[i] * -(hw[i] + 14), track.h[i] + 1, track.cz[i] + track.nz[i] * -(hw[i] + 14)], (i) => [-track.nx[i], 0.6, -track.nz[i]], (i, acc) => [acc / 8, 0, 2]),
      makeStrip(track, i0, cnt, (i) => [track.cx[i] + track.nx[i] * (hw[i] + 14), track.h[i] + 1, track.cz[i] + track.nz[i] * (hw[i] + 14)], (i) => [track.cx[i] + track.nx[i] * (hw[i] + 1.2), track.h[i] + wallH, track.cz[i] + track.nz[i] * (hw[i] + 1.2)], (i) => [track.nx[i], 0.6, track.nz[i]], (i, acc) => [acc / 8, 0, 2]),
      makeStrip(track, i0, cnt, (i) => [track.cx[i] + track.nx[i] * -(hw[i] + 1.2), track.h[i] + wallH + 3, track.cz[i] + track.nz[i] * -(hw[i] + 1.2)], (i) => [track.cx[i] + track.nx[i] * (hw[i] + 1.2), track.h[i] + wallH + 3, track.cz[i] + track.nz[i] * (hw[i] + 1.2)], () => [0, 1, 0], (i, acc) => [acc / 8, 0, 3]),
    ]), new THREE.MeshStandardMaterial({ map: T.rockface, roughness: 1 }));
    root.add(mound);
    // a few lamps inside
    for (let k = i0 + 6; k < i0 + cnt - 4; k += 10) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 1.2), new THREE.MeshBasicMaterial({ color: '#ffe9b0' }));
      lamp.position.set(track.cx[k], track.h[k] + wallH - 0.1, track.cz[k]); lamp.rotation.y = track.psi[k]; root.add(lamp);
    }
    fogZones.push({ s0: z.s0, s1: z.s1, tunnel: true });
  }

  // ---------------- trees
  const treeSpots = [];
  const sx = [], sz = [], sPit = [];
  for (let i = 0; i < N; i += 2) { sx.push(track.cx[i]); sz.push(track.cz[i]); const u = track.sToU(track.S[i]); sPit.push(Math.abs(u) < 330 ? 1 : 0); }
  const wantTrees = theme.trees === 'palm' ? 520 : 900;
  for (let attempt = 0; attempt < 7000 && treeSpots.length < wantTrees; attempt++) {
    const x = minX - 420 + rand() * (maxX - minX + 840);
    const z = minZ - 420 + rand() * (maxZ - minZ + 840);
    let ok = true;
    if (theme.sea && z > seaZ - 150) ok = false;   // nothing grows on the beach or in the water
    for (let k = 0; k < sx.length; k++) {
      const dx = x - sx[k], dz = z - sz[k];
      const need = sPit[k] ? 85 : 40;
      if (dx * dx + dz * dz < need * need) { ok = false; break; }
    }
    if (ok) {
      // keep stands/boards clear
      for (const st of stands) {
        const p = track.pointAt(st.s, st.side * 40);
        if ((x - p.x) ** 2 + (z - p.z) ** 2 < 55 * 55) { ok = false; break; }
      }
    }
    if (ok) treeSpots.push([x, z, 0.8 + rand() * 1.1, rand(), groundAt(x, z)]);
  }
  if (treeSpots.length && theme.trees === 'palm') {
    // palms (every third spot is a rock or a shrub instead)
    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 8, 6); trunkGeo.translate(0, 4, 0);
    const fronds = [];
    for (let f = 0; f < 7; f++) {
      const b = new THREE.BoxGeometry(0.7, 0.07, 3.6);
      b.translate(0, 0, 1.6); b.rotateX(0.55); b.rotateY((f / 7) * Math.PI * 2); b.translate(0, 8.2, 0);
      fronds.push(b);
    }
    const nuts = new THREE.SphereGeometry(0.3, 6, 5); nuts.translate(0, 7.9, 0.3); fronds.push(nuts);
    const frondGeo = mergeGeometries(fronds);
    const palms = treeSpots.filter((_, k) => k % 3 !== 0), rocks = treeSpots.filter((_, k) => k % 6 === 0), shrubs = treeSpots.filter((_, k) => k % 6 === 3);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#8a6e4a', roughness: 1 }), palms.length);
    const leaves = new THREE.InstancedMesh(frondGeo, new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true, side: THREE.DoubleSide }), palms.length);
    const m4 = new THREE.Matrix4(), col = new THREE.Color(), q = new THREE.Quaternion();
    palms.forEach(([x, z, sc2, r, gy], k) => {
      q.setFromEuler(new THREE.Euler((r - 0.5) * 0.2, r * 6.28, (r - 0.5) * 0.2));   // palms lean a little
      m4.compose(new THREE.Vector3(x, gy, z), q, new THREE.Vector3(sc2, sc2 * (0.85 + r * 0.5), sc2));
      trunks.setMatrixAt(k, m4); leaves.setMatrixAt(k, m4);
      leaves.setColorAt(k, col.setHSL(0.24 + r * 0.06, 0.5, 0.26 + r * 0.1));
    });
    const rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.4, 0), new THREE.MeshStandardMaterial({ color: '#8f8a80', roughness: 1, flatShading: true }), rocks.length);
    rocks.forEach(([x, z, sc2, r, gy], k) => { q.setFromEuler(new THREE.Euler(r * 3, r * 6.28, 0)); m4.compose(new THREE.Vector3(x, gy + 0.3, z), q, new THREE.Vector3(sc2 * 1.4, sc2 * 0.8, sc2)); rockMesh.setMatrixAt(k, m4); });
    const shrubMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1.1, 7, 5), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), shrubs.length);
    shrubs.forEach(([x, z, sc2, r, gy], k) => { m4.makeScale(sc2 * 1.5, sc2 * 0.8, sc2 * 1.3); m4.setPosition(x, gy + 0.3, z); shrubMesh.setMatrixAt(k, m4); shrubMesh.setColorAt(k, col.setHSL(0.2 + r * 0.05, 0.35, 0.3)); });
    root.add(trunks, leaves, rockMesh, shrubMesh);
  } else if (treeSpots.length) {
    // painted trees: a pine and a broadleaf crown drawn on canvas (alpha cut-out), each on three crossed
    // planes; the parkland mixes both, the mountains are all pines
    const kinds = theme.trees === 'conifer' && theme.mountains === 'all' && theme.hillScale > 1.2 ? ['pine'] : ['pine', 'broad'];
    const crossed = (w, h) => {
      const planes = [0, 1, 2].map((k) => { const g = new THREE.PlaneGeometry(w, h); g.translate(0, h / 2, 0); g.rotateY((k * Math.PI) / 3); return g; });
      const g = mergeGeometries(planes);
      // normals pointing up and out: the crowns are lit like a volume, not like flat cards
      const n = g.attributes.normal, p = g.attributes.position;
      for (let i = 0; i < n.count; i++) { const v = new THREE.Vector3(p.getX(i), Math.max(0.2, p.getY(i) / h) * 0.9, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
      return g;
    };
    const m4 = new THREE.Matrix4(), col = new THREE.Color(), q = new THREE.Quaternion();
    for (const kind of kinds) {
      const spots = treeSpots.filter((_, k) => kinds.length === 1 || (kind === 'pine' ? k % 5 < 2 : k % 5 >= 2));
      if (!spots.length) continue;
      const tex = treeTexture(kind);
      const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, metalness: 0 });
      const geo = kind === 'pine' ? crossed(7.5, 15) : crossed(10, 11);
      const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
      spots.forEach(([x, z, sc2, r, gy], k) => {
        q.setFromEuler(new THREE.Euler(0, r * 6.28, 0));
        const s = sc2 * (0.8 + r * 0.45);
        m4.compose(new THREE.Vector3(x, gy - 0.2, z), q, new THREE.Vector3(s, s * (0.9 + r * 0.3), s));
        mesh.setMatrixAt(k, m4);
        mesh.setColorAt(k, col.setHSL(0.27 + (r - 0.5) * 0.06, 0.18 + r * 0.12, 0.78 + r * 0.22));
      });
      mesh.castShadow = false; mesh.receiveShadow = false;
      root.add(mesh);
      disposables.push(tex);
    }
  }

  // ---------------------------------------------------------------- API
  const shadowTarget = new THREE.Vector3();
  return {
    root, sun, sunDir, startLights, stands, groundAt, fogZones,
    /** 'day' | 'sunset': re-tints sun, sky, fog and clouds. */
    /** rain 0..1, wet 0..1 (average track wetness): grey sky, dim light, closer fog, glossy dark asphalt. */
    setRain(rain, wet) {
      const P = theme.tod[this.todName] || theme.tod.day;
      const g = Math.max(rain, wet * 0.6);
      sun.intensity = P.sunI * (1 - 0.55 * rain);
      hemi.intensity = P.hemiI * HEMI_K * (1 - 0.3 * rain);
      if (scene.environment) scene.environmentIntensity = 0.55 * (1 - 0.35 * rain);
      const grey = new THREE.Color('#8e959d');
      horizon.set(P.horizon).lerp(grey, 0.7 * rain);
      scene.background.copy(horizon); scene.fog.color.copy(horizon);
      skyMat.uniforms.uHor.value.copy(horizon);
      skyMat.uniforms.uTop.value.set(P.top).lerp(new THREE.Color('#5a626b'), 0.85 * rain);
      skyMat.uniforms.uMid.value.set(P.mid).lerp(new THREE.Color('#7f878f'), 0.85 * rain);
      this.fogRain = rain;
      scene.fog.near = P.fog[0] * (1 - 0.6 * rain); scene.fog.far = P.fog[1] * (1 - 0.65 * rain);
      asphaltMat.roughness = asphaltBase.roughness - 0.6 * wet;
      asphaltMat.color.copy(asphaltBase.color).multiplyScalar(1 - 0.35 * wet);
      cloudMat.opacity = 0.85 * (1 - 0.5 * rain);
      void g;
    },
    setTimeOfDay(name) {
      this.todName = name;
      const P = theme.tod[name] || theme.tod.day;
      sunDir.set(...P.sunDir).normalize();
      sun.color.set(P.sun); sun.intensity = P.sunI;
      hemi.color.set(P.hemiSky); hemi.groundColor.set(P.hemiGround); hemi.intensity = P.hemiI * HEMI_K;
      envGround.material.color.set(P.hemiGround);
      horizon.set(P.horizon);
      scene.background.copy(horizon);
      scene.fog.color.copy(horizon);
      scene.fog.near = P.fog[0]; scene.fog.far = P.fog[1];
      skyMat.uniforms.uTop.value.set(P.top); skyMat.uniforms.uMid.value.set(P.mid);
      skyMat.uniforms.uHor.value.copy(horizon); skyMat.uniforms.uSun.value.copy(sunDir);
      cloudMat.color.set(P.cloud);
      this.exposure = P.exposure;
      bakeEnvironment();
    },
    exposure: 1.0,
    setShadows(on) {
      sun.castShadow = on;
      scene.traverse((o) => { if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.needsUpdate = true; }); } });
    },
    update(dt, camera, focus) {
      sky.position.copy(camera.position);
      clouds.forEach((c, i) => { c.position.x += dt * (4 + (i % 4)); if (c.position.x > 2800) c.position.x = -2800; });
      if (seaMat) { seaMat.map.offset.x += dt * 0.004; seaMat.map.offset.y += dt * 0.0025; }
      if (focus) {
        // snap shadow frustum to texel size to avoid shimmering
        const texel = 96 / 2048;
        shadowTarget.set(Math.round(focus.x / texel) * texel, focus.y || 0, Math.round(focus.z / texel) * texel);
        sun.target.position.copy(shadowTarget);
        sun.position.copy(shadowTarget).addScaledVector(sunDir, 160);
        sun.target.updateMatrixWorld();
      }
    },
    dispose() {
      scene.remove(root);
      if (envRT) envRT.dispose();
      if (pmrem) pmrem.dispose();
      envGround.geometry.dispose(); envGround.material.dispose(); envSky.geometry.dispose();
      if (scene.environment === (envRT && envRT.texture)) scene.environment = null;
      sun.dispose();   // frees the shadow map as well
      root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map && m.map.dispose(); m.dispose(); });
      });
      Object.values(T).forEach((t) => t.dispose());
      void disposables;
    },
  };
}
