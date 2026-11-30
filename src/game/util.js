// Small shared helpers.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

export function formatTime(t, withMs = true) {
  if (!isFinite(t)) return '--:--.---';
  const neg = t < 0;
  t = Math.abs(t);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t - Math.floor(t)) * 1000);
  const base = `${m}:${String(s).padStart(2, '0')}`;
  return (neg ? '-' : '') + (withMs ? `${base}.${String(ms).padStart(3, '0')}` : base);
}

export function formatGap(t) {
  if (!isFinite(t)) return '';
  return `${t >= 0 ? '+' : '-'}${Math.abs(t).toFixed(1)}`;
}
