// Weather: rain intensity over the race and the wetness of every track sample, with a racing line that
// dries faster than the rest of the road. Deterministic (race RNG only in 'dynamic' mode), runs inside
// Race.step before the cars move. Mirrored in RoveSim/Private/weather.cpp.
//
// modes: 'dry' (no rain, only the circuit's permanently wet stretches), 'wet' (soaked track, no rain, it
// dries), 'rain' (steady rain all race), 'dynamic' (showers come and go, forecast on the HUD)
export const WEATHER_MODES = ['dry', 'dynamic', 'rain', 'wet'];
const RAIN_RATE = 0.018;       // wetness gained per second under full rain
const RAIN_SLEW = 0.05;        // how fast the intensity moves towards its target (per second)
const LINE_DRY = 0.4;          // the racing line holds this much less water once the rain eases

export function initWeather(race, mode) {
  const track = race.track, N = track.N;
  const wx = { mode: WEATHER_MODES.includes(mode) ? mode : 'dry', rain: 0, target: 0, nextChange: Infinity, phase: 0, wetAvg: 0, ambient: race.ambient || 32 };
  track.wet = new Float64Array(N);
  track.rainNow = 0;
  let w0 = 0;
  if (wx.mode === 'wet') { w0 = 0.85; }
  else if (wx.mode === 'rain') { w0 = 0.5; wx.rain = 0.7; wx.target = 0.7; }
  else if (wx.mode === 'dynamic') {
    // showers scripted from the race RNG: [start, target intensity] pairs
    const r = race.rand;
    const startWet = r() < 0.4;
    w0 = startWet ? 0.3 + r() * 0.5 : 0;
    wx.rain = startWet ? 0.5 + r() * 0.5 : 0;
    wx.target = wx.rain;
    wx.plan = [];
    let t = 50 + r() * 70;
    for (let k = 0; k < 6; k++) {
      const wet = k % 2 === 0 ? !startWet : startWet;   // alternate between a shower and a dry spell
      wx.plan.push({ at: t, target: wet ? 0.35 + r() * 0.65 : 0 });
      t += 80 + r() * 160;
    }
    wx.nextChange = wx.plan[0].at;
  }
  for (let i = 0; i < N; i++) track.wet[i] = Math.max(w0, track.baseWet ? track.baseWet[i] : 0);
  track.rainNow = wx.rain;
  wx.wetAvg = w0;
  return wx;
}

/** Per step: intensity follows its plan, the road soaks up or dries. */
export function updateWeather(race, dt) {
  const wx = race.weather, track = race.track, N = track.N;
  if (!wx) return;
  if (wx.mode === 'dynamic' && race.time >= wx.nextChange) {
    const p = wx.plan[wx.phase];
    if (p) { wx.target = p.target; wx.phase++; wx.nextChange = wx.plan[wx.phase] ? wx.plan[wx.phase].at : Infinity; }
  }
  if (wx.rain < wx.target) wx.rain = Math.min(wx.target, wx.rain + RAIN_SLEW * dt);
  else if (wx.rain > wx.target) wx.rain = Math.max(wx.target, wx.rain - RAIN_SLEW * dt);
  // hot asphalt dries faster; nothing dries while it pours
  const dryRate = (0.0022 + 0.00012 * (wx.ambient - 20)) * (1 - wx.rain);
  const gain = wx.rain * RAIN_RATE;
  const base = track.baseWet;
  let sum = 0;
  for (let i = 0; i < N; i++) {
    let w = track.wet[i] + (gain - dryRate) * dt;
    if (w > 1) w = 1; else if (w < 0) w = 0;
    if (base && w < base[i]) w = base[i];
    track.wet[i] = w;
    sum += w;
  }
  wx.wetAvg = sum / N;
  track.rainNow = wx.rain;
}

/** Wetness under a track query: the racing line sheds water once the rain lets up. */
export function wetAt(track, q) {
  if (!track.wet) return 0;
  const i = q.i >= 0 ? q.i : 0;
  let w = track.wet[i];
  if (w > 0 && Math.abs(q.d - track.line.off[i]) < 1.8) w *= 1 - LINE_DRY * (1 - track.rainNow);
  return w;
}

/** Short forecast line for the HUD. */
export function forecast(wx, time) {
  if (!wx) return '';
  if (wx.mode === 'dynamic' && isFinite(wx.nextChange)) {
    const p = wx.plan[wx.phase];
    const secs = Math.max(0, Math.ceil(wx.nextChange - time));
    const m = Math.floor(secs / 60), s = secs % 60;
    if (p && p.target > wx.rain + 0.05) return `Rain in ${m}:${String(s).padStart(2, '0')}`;
    if (p && p.target < wx.rain - 0.05) return `Easing in ${m}:${String(s).padStart(2, '0')}`;
  }
  if (wx.rain > 0.75) return 'Heavy rain';
  if (wx.rain > 0.3) return 'Rain';
  if (wx.rain > 0.02) return 'Drizzle';
  if (wx.wetAvg > 0.3) return 'Drying track';
  if (wx.wetAvg > 0.05) return 'Damp patches';
  return 'Dry';
}
