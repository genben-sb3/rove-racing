// Problem Reports (see GLOSSARY / ADR 0002): a button in the pause menu and in the multiplayer lobby opens a
// pre-filled new GitHub issue with version, device, settings, frame-rate history, multiplayer statistics and
// the last errors. Nothing is sent automatically; nothing personal is included (no names, no room codes).
// An uncaught error shows an unobtrusive "report it?" prompt once per session.
const REPO = 'genben-sb3/rove-racing';
const MAX_URL = 7600;          // GitHub rejects much longer /issues/new URLs

// ---- error capture starts at import time, before the game boots
const errors = [];             // { t, msg }, the last 20
let firstError = null;         // the first one of the session (often the cause of the rest)
let errorCount = 0;
const notes = [];              // warnings the player saw (connection problems etc.)
const t0 = performance.now();
const stamp = () => `${Math.round((performance.now() - t0) / 1000)}s`;
const push = (arr, entry, max) => { arr.push(entry); if (arr.length > max) arr.shift(); };
let onFirstError = null;
let prompted = false;
function captureError(msg) {
  msg = String(msg || 'unknown error').replace(/\s+/g, ' ').slice(0, 300);
  const e = { t: stamp(), msg };
  errorCount++; if (!firstError) firstError = e;
  push(errors, e, 20);
  if (!prompted && onFirstError) { prompted = true; onFirstError(msg); }
}
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => captureError(e.error && e.error.stack ? e.error.stack.split('\n').slice(0, 3).join(' | ') : `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
  window.addEventListener('unhandledrejection', (e) => captureError(`unhandled rejection: ${e.reason && (e.reason.stack || e.reason.message) || e.reason}`));
  const ce = console.error.bind(console);
  console.error = (...a) => { const e = { t: stamp(), msg: a.map(String).join(' ').slice(0, 300) }; errorCount++; if (!firstError) firstError = e; push(errors, e, 20); ce(...a); };
}

export function initReport(api) {
  if (typeof window === 'undefined' || !api || !api.ui) return null;
  const ui = api.ui;

  // ---- frame-rate history: average + worst frame per 2-second window, last 2 minutes
  const fps = [];
  let acc = 0, frames = 0, worst = 0, last = performance.now();
  const sample = (now) => {
    const dt = now - last; last = now;
    if (dt < 1000) { acc += dt; frames++; worst = Math.max(worst, dt); }   // skip background gaps
    if (acc >= 2000) { push(fps, { s: api.state, fps: Math.round((frames * 1000) / acc), worst: Math.round(worst) }, 60); acc = 0; frames = 0; worst = 0; }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);

  // ---- warnings the player saw (red toasts: connection lost, desync, ...)
  const toast = ui.toast.bind(ui);
  ui.toast = (text, kind = '', ms) => { if (kind === 'bad') push(notes, { t: stamp(), msg: String(text).slice(0, 160) }, 15); return toast(text, kind, ms); };

  function deviceLines() {
    const n = navigator, sc = window.screen || {};
    let gpu = '';
    try { const gl = api.renderer.getContext(); const ext = gl.getExtension('WEBGL_debug_renderer_info'); gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { /* ignore */ }
    const conn = n.connection ? `${n.connection.effectiveType || '?'}${n.connection.downlink ? `, ~${n.connection.downlink} Mbit/s` : ''}${n.connection.rtt ? `, rtt ${n.connection.rtt} ms` : ''}` : 'unknown';
    return [
      `- Browser: ${n.userAgent}`,
      `- Screen: ${window.innerWidth}x${window.innerHeight} css px, dpr ${window.devicePixelRatio || 1}, screen ${sc.width}x${sc.height}, ${(sc.orientation && sc.orientation.type) || ''}`,
      `- Touch: ${n.maxTouchPoints || 0} points · CPU cores: ${n.hardwareConcurrency || '?'} · memory: ${n.deviceMemory ? n.deviceMemory + ' GB' : '?'}`,
      `- GPU: ${gpu || '?'}`,
      `- Network: ${conn} · online: ${n.onLine}`,
      `- Running from: ${location.protocol === 'file:' ? 'downloaded file' : window.matchMedia && window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ? 'installed app' : location.host}`,
    ];
  }

  function settingsLine() {
    const s = api.settings || {};
    const pick = ['track', 'mode', 'laps', 'difficulty', 'weather', 'controls', 'autoGas', 'tiltSens', 'quality', 'physics', 'gearbox', 'assist', 'tc', 'abs', 'stab', 'wear', 'damage'];
    return pick.filter((k) => s[k] !== undefined).map((k) => `${k}=${s[k]}`).join(' · ');
  }

  function raceLines() {
    const r = api.race;
    if (!r || api.state === 'title') return [`- State: ${api.state}`];
    const p = r.player;
    return [
      `- State: ${api.state} · race time ${r.time.toFixed(1)} s · lap ${p ? p.lapsDone + 1 : '?'} · P${p ? p.pos : '?'}`,
      `- Player: speed ${p ? Math.round(p.speed * 3.6) : '?'} km/h · tyres ${p ? p.tyres.compound : '?'} · damage ${p ? p.damage.toFixed(2) : '?'}${api.flags && api.flags.cheated ? ' · cheats used' : ''}`,
      r.weather ? `- Weather: ${r.weather.mode} · rain ${r.weather.rain.toFixed(2)} · track wet ${r.weather.wetAvg.toFixed(2)}` : '',
    ].filter(Boolean);
  }

  function netLines() {
    const l = api.lobby, g = api.net;
    if (!l && !g) return [];
    const out = ['', '### Multiplayer'];
    if (l) {
      out.push(`- Room: ${l.status}${l.isHost ? ' (host)' : ' (guest)'} · drivers ${l.players.length}${l.error ? ` · last error: ${l.error}` : ''}`);
      const pings = [...l.pings.values()];
      if (pings.length) out.push(`- Ping to guests: ${pings.join(', ')} ms`);
      if (l.dropLog && l.dropLog.length) out.push(`- Taken over by the AI: ${l.dropLog.join(', ')}`);
      if (l.isHost) out.push(`- State checks: ${l.hashChecks} · desyncs: ${l.desyncs}${l.desyncTicks && l.desyncTicks.length ? ` (ticks ${l.desyncTicks.slice(-5).join(', ')})` : ''}`);
    }
    if (g) {
      const s = g.session, st = s.stats;
      out.push(`- Tick ${s.tick} · confirmed ${s.minConfirmed()} · advantage ${s.advantage()} · rollbacks ${st.rollbacks} · re-simulated ticks ${st.resimTicks} · stalls ${st.stalls} · sync skips ${st.syncSkips || 0}${st.lostRollback ? ` · LOST ROLLBACKS ${st.lostRollback}` : ''}`);
    }
    return out;
  }

  function fpsLines(budget) {
    if (!fps.length) return ['- (no samples yet)'];
    const all = fps.map((f) => f.fps);
    const avg = Math.round(all.reduce((a, b) => a + b, 0) / all.length);
    const lines = [`- Average ${avg} fps · min ${Math.min(...all)} · max ${Math.max(...all)} over ${fps.length * 2} s`];
    const series = fps.slice(-budget).map((f) => `${f.fps}/${f.worst}${f.s === 'racing' ? '' : f.s[0]}`).join(' ');
    lines.push(`- Last ${Math.min(budget, fps.length) * 2} s (fps/worst frame ms, c=countdown p=paused t=title): ${series}`);
    return lines;
  }

  function body(budget = 30, errBudget = 20) {
    const ver = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
    const parts = [
      '**What happened?** (please describe in a sentence or two, and what you expected)',
      '',
      '',
      '---',
      `### Game`,
      `- Version: ${ver}`,
      ...raceLines(),
      `- Settings: ${settingsLine()}`,
      '',
      '### Device',
      ...deviceLines(),
      ...netLines(),
      '',
      '### Frame rate',
      ...fpsLines(budget),
      '',
      `### Errors (${errorCount})`,
      ...(errors.length ? (errorCount > errBudget ? [firstError, { t: '…', msg: `${errorCount - errBudget} more` }, ...errors.slice(-(errBudget - 1)).filter((e) => e !== firstError)] : errors).map((e) => `- [${e.t}] \`${e.msg.replace(/`/g, "'").slice(0, 220)}\``) : ['- none']),
    ];
    if (notes.length) parts.push('', '### Warnings shown', ...notes.map((n) => `- [${n.t}] ${n.msg}`));
    parts.push('', '_Sent with the in-game Problem Report. No names or room codes are included._');
    return parts.join('\n');
  }

  /** The issue URL, trimmed to the URL limit (oldest samples / errors dropped first). */
  function reportUrl(title) {
    let budget = 30, errBudget = 20, url = '';
    for (let k = 0; k < 40; k++) {
      url = `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body(budget, errBudget))}`;
      if (url.length <= MAX_URL) return url;
      // trim the oldest errors first (the very first one stays), then the frame-rate history
      if (errBudget > 6) errBudget -= 2; else if (budget > 5) budget -= 5; else if (errBudget > 2) errBudget -= 1; else break;
    }
    return url.slice(0, MAX_URL);
  }

  function openReport(reason = '') {
    const where = api.net ? 'multiplayer' : api.state === 'title' ? 'menu' : 'race';
    const title = `Problem Report: ${reason || `(${where}) `}`;
    const url = reportUrl(title);
    // (no 'noopener' feature: with it window.open always returns null and we could not detect a blocked pop-up)
    const w = window.open(url, '_blank');
    if (w) { try { w.opener = null; } catch (e) { /* ignore */ } }
    else if (!api.net) location.href = url;   // pop-up blocked (some installed apps): open in place
    else { try { navigator.clipboard.writeText(url); } catch (e) { /* ignore */ } ui.toast('Pop-up blocked: the report link was copied', 'bad', 4000); return; }
    ui.toast('GitHub opens: add a sentence and press "Submit new issue" (needs a GitHub account)', '', 5000);
  }

  // ---- buttons: pause menu + multiplayer lobby
  const mkBtn = () => { const b = document.createElement('button'); b.className = 'btn report-btn'; b.textContent = 'Report a problem'; b.addEventListener('click', (e) => { e.stopPropagation(); openReport(); }); return b; };
  const pauseMenu = ui.el.pause && ui.el.pause.querySelector('.menu');
  if (pauseMenu) pauseMenu.insertBefore(mkBtn(), pauseMenu.querySelector('[data-act="quit"]'));
  if (ui.el.lobby) {
    const lb = ui.el.lobby.querySelector('.lb-panel');
    const b = mkBtn(); b.classList.add('lb-report'); lb.appendChild(b);
  }

  // ---- "something went wrong" prompt, once per session, never pausing on its own
  const prompt = document.createElement('div');
  prompt.className = 'report-prompt';
  prompt.hidden = true;
  prompt.innerHTML = '<span>Something went wrong – report it?</span><button type="button" data-r="yes">Report</button><button type="button" data-r="no" aria-label="Dismiss">✕</button>';
  ui.root.appendChild(prompt);
  prompt.addEventListener('click', (e) => {
    const r = e.target.dataset.r;
    if (r === 'yes') openReport('error: ');
    if (r) prompt.hidden = true;
  });
  onFirstError = () => { prompt.hidden = false; setTimeout(() => { prompt.hidden = true; }, 15000); };
  if (errors.length && !prompted) { prompted = true; onFirstError(errors[0].msg); }

  return { openReport, body, reportUrl };
}
