// Original team emblems drawn with canvas paths (used on cars, billboards and UI).

function poly(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

/** Fill an emblem centred at (cx, cy) fitting radius r with the current fillStyle. */
export function drawEmblemShape(ctx, kind, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(r, r);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (kind) {
    case 'vortex': {
      ctx.lineWidth = 0.26;
      ctx.strokeStyle = ctx.fillStyle;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 0.78 - i * 0.26, Math.PI * (0.15 + i * 0.5), Math.PI * (1.45 + i * 0.5));
        ctx.stroke();
      }
      break;
    }
    case 'sun': {
      ctx.beginPath(); ctx.arc(0, 0, 0.42, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 8; i++) {
        ctx.save(); ctx.rotate((i * Math.PI) / 4);
        poly(ctx, [[-0.1, -0.58], [0.1, -0.58], [0, -0.95]]);
        ctx.restore();
      }
      break;
    }
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? 0.4 : 0.95;
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      poly(ctx, pts);
      break;
    }
    case 'shield': {
      ctx.beginPath();
      ctx.moveTo(-0.7, -0.8); ctx.lineTo(0.7, -0.8); ctx.lineTo(0.7, 0.1);
      ctx.quadraticCurveTo(0.7, 0.6, 0, 0.98); ctx.quadraticCurveTo(-0.7, 0.6, -0.7, 0.1);
      ctx.closePath(); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      poly(ctx, [[-0.12, -0.5], [0.12, -0.5], [0.12, 0.62], [-0.12, 0.62]]);
      poly(ctx, [[-0.42, -0.2], [0.42, -0.2], [0.42, 0.04], [-0.42, 0.04]]);
      break;
    }
    case 'leaf': {
      ctx.beginPath();
      ctx.moveTo(-0.8, 0.8);
      ctx.bezierCurveTo(-0.9, -0.2, -0.2, -0.95, 0.85, -0.85);
      ctx.bezierCurveTo(0.95, 0.1, 0.3, 0.9, -0.8, 0.8);
      ctx.closePath(); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineWidth = 0.1; ctx.strokeStyle = '#000';
      ctx.beginPath(); ctx.moveTo(-0.7, 0.7); ctx.lineTo(0.5, -0.55); ctx.stroke();
      break;
    }
    case 'arrow': {
      poly(ctx, [[0, -0.95], [0.85, 0.1], [0.4, 0.1], [0, -0.4], [-0.4, 0.1], [-0.85, 0.1]]);
      poly(ctx, [[0, -0.1], [0.85, 0.95], [0.4, 0.95], [0, 0.45], [-0.4, 0.95], [-0.85, 0.95]]);
      break;
    }
    case 'bolt': {
      poly(ctx, [[0.25, -0.98], [-0.6, 0.12], [-0.05, 0.12], [-0.3, 0.98], [0.62, -0.18], [0.06, -0.18]]);
      break;
    }
    case 'ghost': {
      ctx.beginPath();
      ctx.moveTo(-0.7, 0.85); ctx.lineTo(-0.7, -0.1);
      ctx.arc(0, -0.1, 0.7, Math.PI, 0);
      ctx.lineTo(0.7, 0.85); ctx.lineTo(0.35, 0.58); ctx.lineTo(0, 0.85); ctx.lineTo(-0.35, 0.58);
      ctx.closePath(); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(-0.25, -0.15, 0.13, 0, Math.PI * 2); ctx.arc(0.25, -0.15, 0.13, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default: {
      ctx.beginPath(); ctx.arc(0, 0, 0.8, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

/** Badge canvas: coloured rounded square with a white emblem. */
export function badgeCanvas(team, size = 96) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, team.color);
  g.addColorStop(1, shade(team.color, -0.35));
  ctx.fillStyle = g;
  const rad = size * 0.22;
  ctx.beginPath();
  ctx.moveTo(rad, 0); ctx.arcTo(size, 0, size, size, rad); ctx.arcTo(size, size, 0, size, rad);
  ctx.arcTo(0, size, 0, 0, rad); ctx.arcTo(0, 0, size, 0, rad); ctx.closePath(); ctx.fill();
  const layer = document.createElement('canvas');
  layer.width = layer.height = size;
  const lc = layer.getContext('2d');
  lc.fillStyle = '#ffffff';
  drawEmblemShape(lc, team.emblem, size / 2, size / 2, size * 0.32);
  ctx.drawImage(layer, 0, 0);
  return c;
}

const urlCache = {};
export function badgeURL(team, size = 96) {
  const key = team.id + size;
  if (!urlCache[key]) urlCache[key] = badgeCanvas(team, size).toDataURL();
  return urlCache[key];
}

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (v) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  r = f(r); g = f(g); b = f(b);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
