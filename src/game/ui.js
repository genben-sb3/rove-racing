// DOM user interface: title, HUD, minimap, countdown lights, pause, results, touch controls.
import { TEAMS, DIFFICULTY, GAME_TITLE, GRID_SIZE } from './config.js';
import { badgeURL } from './emblems.js';
import { formatTime, formatGap } from './util.js';

const KEYS = [
  [['W', '↑'], 'Accelerate'], [['S', '↓'], 'Brake / reverse'], [['A', '←', 'D', '→'], 'Steer'],
  [['Space'], 'Handbrake'], [['C'], 'Cycle camera'], [['R'], 'Reset onto track'],
  [['Esc'], 'Pause'], [['M'], 'Mute'],
];

const keycaps = (arr) => arr.map((k) => `<kbd>${k}</kbd>`).join('');

const TEMPLATE = `
<canvas class="gx-canvas" aria-label="Race view"></canvas>

<div class="hud" hidden>
  <div class="hud-tl">
    <div class="pos"><span class="pos-n">1</span><span class="pos-of">/8</span></div>
    <div class="lapbox">LAP <b class="lap-n">1</b><span class="lap-of">/3</span></div>
    <div class="gaps"><div class="gap-up"></div><div class="gap-down"></div></div>
  </div>
  <div class="hud-tc">
    <div class="timer">0:00.000</div>
    <div class="lapinfo"><span>LAST <b class="t-last">--:--.---</b></span><span>BEST <b class="t-best">--:--.---</b></span></div>
  </div>
  <div class="hud-tr">
    <canvas class="minimap" width="200" height="200" aria-label="Track map"></canvas>
    <div class="hud-btns">
      <button class="icon-btn" data-act="pause" title="Pause (Esc)" aria-label="Pause">❚❚</button>
      <button class="icon-btn" data-act="camera" title="Camera (C)" aria-label="Change camera">CAM</button>
      <button class="icon-btn" data-act="sound" title="Sound (M)" aria-label="Toggle sound">♪</button>
      <button class="icon-btn" data-act="fullscreen" title="Fullscreen" aria-label="Fullscreen">⛶</button>
    </div>
  </div>
  <div class="tower" aria-hidden="true"></div>
  <div class="hud-br">
    <div class="revs" aria-hidden="true"></div>
    <div class="speedo">
      <div class="gear">N</div>
      <div class="speed"><b>0</b><small>KM/H</small></div>
    </div>
    <div class="badges">
      <span class="badge b-pit" hidden>PIT LIMITER 80</span>
      <span class="badge b-tow" hidden>SLIPSTREAM</span>
      <span class="badge b-cam">CHASE</span>
    </div>
  </div>
  <div class="banner" role="status" aria-live="assertive"></div>
  <div class="toast" role="status" aria-live="polite"></div>
  <div class="cp"></div>
</div>

<div class="lights" hidden aria-live="assertive">
  <div class="lamps"><i></i><i></i><i></i><i></i><i></i></div>
  <div class="lights-msg"></div>
</div>

<div class="touch" hidden>
  <div class="t-left">
    <button class="tbtn" data-k="left" aria-label="Steer left">◀</button>
    <button class="tbtn" data-k="right" aria-label="Steer right">▶</button>
  </div>
  <div class="t-mid">
    <button class="tbtn small" data-k="hand" aria-label="Handbrake">HB</button>
  </div>
  <div class="t-right">
    <button class="tbtn brake" data-k="brake" aria-label="Brake">BRAKE</button>
    <button class="tbtn gas" data-k="gas" aria-label="Accelerate">GAS</button>
  </div>
</div>

<section class="screen title" aria-labelledby="ttl">
  <div class="panel title-panel">
    <header class="logo">
      <div class="logo-mark" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M6 46 L28 12 L34 12 L22 46 Z" fill="#ff3b30"/><path d="M26 46 L48 12 L54 12 L42 46 Z" fill="#fff"/><path d="M4 54h56" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg></div>
      <div>
        <h1 id="ttl">${GAME_TITLE.split(' ')[0]}<span> GP</span></h1>
        <p class="tag">Open-wheel racing • 8 cars • one lap record to beat</p>
      </div>
    </header>

    <div class="grid2">
      <div class="field">
        <label id="lbl-laps">Race length</label>
        <div class="stepper" role="group" aria-labelledby="lbl-laps">
          <button data-act="laps-" aria-label="Fewer laps">−</button>
          <output class="laps-val" aria-live="polite">3</output>
          <button data-act="laps+" aria-label="More laps">+</button>
          <span class="unit">laps</span>
        </div>
      </div>
      <div class="field">
        <label id="lbl-diff">Opponents</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-diff" data-seg="difficulty">
          ${Object.entries(DIFFICULTY).map(([k, v]) => `<button role="radio" data-v="${k}">${v.label}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label id="lbl-gfx">Graphics</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-gfx" data-seg="quality">
          <button role="radio" data-v="auto">Auto</button><button role="radio" data-v="high">High</button><button role="radio" data-v="low">Low</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-snd">Sound</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-snd" data-seg="sound">
          <button role="radio" data-v="on">On</button><button role="radio" data-v="off">Off</button>
        </div>
      </div>
    </div>

    <div class="field">
      <label id="lbl-team">Choose your team</label>
      <div class="teams" role="radiogroup" aria-labelledby="lbl-team">
        ${TEAMS.map((t) => `<button class="team" role="radio" data-team="${t.id}" style="--tc:${t.color}"><img alt="" src="${badgeURL(t, 72)}" width="36" height="36"/><span>${t.name}</span></button>`).join('')}
      </div>
    </div>

    <div class="title-actions">
      <button class="btn primary" data-act="start">Start race</button>
      <button class="btn" data-act="howto" aria-expanded="false">Controls</button>
      <div class="record">Lap record <b class="rec-val">--:--.---</b></div>
    </div>

    <div class="howto" hidden>
      <div class="keys">${KEYS.map(([k, d]) => `<div class="keyrow"><span>${keycaps(k)}</span><em>${d}</em></div>`).join('')}</div>
      <p class="hint">Touch devices get on-screen buttons. Gamepads: left stick steer, RT gas, LT brake, A handbrake. Lift off before corners, brake in a straight line, and use slipstreams to overtake.</p>
    </div>
  </div>
</section>

<section class="screen pause" hidden role="dialog" aria-modal="true" aria-labelledby="pttl">
  <div class="panel menu-panel">
    <h2 id="pttl">Paused</h2>
    <div class="menu">
      <button class="btn primary" data-act="resume">Resume</button>
      <button class="btn" data-act="restart">Restart race</button>
      <button class="btn" data-act="camera">Camera: <span class="cam-name">Chase</span></button>
      <button class="btn" data-act="sound">Sound: <span class="snd-name">On</span></button>
      <button class="btn" data-act="howto" aria-expanded="false">Controls</button>
      <button class="btn danger" data-act="quit">Quit to title</button>
    </div>
    <div class="howto" hidden>
      <div class="keys">${KEYS.map(([k, d]) => `<div class="keyrow"><span>${keycaps(k)}</span><em>${d}</em></div>`).join('')}</div>
    </div>
  </div>
</section>

<section class="screen results" hidden role="dialog" aria-modal="true" aria-labelledby="rttl">
  <div class="panel results-panel">
    <h2 id="rttl">Race result</h2>
    <div class="res-hero"><span class="res-pos">P1</span><span class="res-msg"></span></div>
    <div class="res-scroll">
      <table class="res-table">
        <thead><tr><th>Pos</th><th>Driver</th><th class="c-team">Team</th><th>Time</th><th>Gap</th><th>Best lap</th></tr></thead>
        <tbody></tbody>
      </table>
    </div>
    <div class="title-actions">
      <button class="btn primary" data-act="again">Race again</button>
      <button class="btn" data-act="settings">Change settings</button>
    </div>
  </div>
</section>
`;

export class UI {
  constructor(root, cb) {
    this.root = root;
    this.cb = cb;
    root.classList.add('gx');
    root.innerHTML = TEMPLATE;
    const q = (s) => root.querySelector(s);
    const qa = (s) => Array.from(root.querySelectorAll(s));
    this.canvas = q('.gx-canvas');
    this.el = {
      hud: q('.hud'), posN: q('.pos-n'), posOf: q('.pos-of'), lapN: q('.lap-n'), lapOf: q('.lap-of'),
      gapUp: q('.gap-up'), gapDown: q('.gap-down'), timer: q('.timer'), last: q('.t-last'), best: q('.t-best'),
      minimap: q('.minimap'), tower: q('.tower'), revs: q('.revs'), gear: q('.gear'), speed: q('.speed b'),
      bPit: q('.b-pit'), bTow: q('.b-tow'), bCam: q('.b-cam'), banner: q('.banner'), toast: q('.toast'), cp: q('.cp'),
      lights: q('.lights'), lamps: qa('.lamps i'), lightsMsg: q('.lights-msg'),
      touch: q('.touch'), title: q('.title'), pause: q('.pause'), results: q('.results'),
      lapsVal: q('.laps-val'), recVal: q('.rec-val'), camName: q('.cam-name'), sndName: q('.snd-name'),
      resPos: q('.res-pos'), resMsg: q('.res-msg'), resBody: q('.res-table tbody'),
    };
    // rev lights + tower rows
    this.el.revs.innerHTML = Array.from({ length: 16 }, (_, i) => `<i class="${i < 7 ? 'g' : i < 12 ? 'r' : 'b'}"></i>`).join('');
    this.revLeds = Array.from(this.el.revs.children);
    this.el.tower.innerHTML = Array.from({ length: GRID_SIZE }, () => '<div class="trow"><span class="tp"></span><i></i><span class="tc"></span><span class="tg"></span></div>').join('');
    this.rows = Array.from(this.el.tower.children).map((r) => ({ row: r, p: r.children[0], bar: r.children[1], c: r.children[2], g: r.children[3] }));
    this.cache = new WeakMap();
    this.lastRev = -1;
    this.toastTimer = 0;
    this.mapBase = null;

    // events
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const act = b.dataset.act;
      if (b.dataset.team) { this.settings.teamId = b.dataset.team; this.syncSettings(); cb.settingsChanged(this.settings, 'team'); cb.click(); return; }
      const seg = b.closest('[data-seg]');
      if (seg && b.dataset.v) {
        const key = seg.dataset.seg;
        if (key === 'sound') this.settings.sound = b.dataset.v === 'on';
        else this.settings[key] = b.dataset.v;
        this.syncSettings(); cb.settingsChanged(this.settings, key); cb.click();
        return;
      }
      if (act) this.handleAct(act, b);
    });
    this.settings = {};

    // touch
    qa('.tbtn').forEach((b) => {
      const k = b.dataset.k;
      const on = (e) => { e.preventDefault(); b.classList.add('down'); cb.touch(k, true); };
      const off = (e) => { e.preventDefault(); b.classList.remove('down'); cb.touch(k, false); };
      b.addEventListener('pointerdown', (e) => { try { b.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } on(e); });
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    this.onFirstTouch = () => this.setTouchMode(true);
    window.addEventListener('touchstart', this.onFirstTouch, { once: true, passive: true });
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) this.setTouchMode(true);

    // arrow-key menu navigation
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const screen = e.target.closest && e.target.closest('.screen');
      if (!screen || screen.hidden) return;
      if (e.target.closest('.seg') || e.target.closest('.teams') || e.target.closest('.stepper')) return;
      const btns = Array.from(screen.querySelectorAll('button')).filter((b) => b.offsetParent !== null);
      const i = btns.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length].focus();
    });
  }

  handleAct(act, b) {
    const { cb } = this;
    switch (act) {
      case 'start': cb.start(); break;
      case 'laps-': this.settings.laps = Math.max(1, this.settings.laps - 1); this.syncSettings(); cb.settingsChanged(this.settings, 'laps'); cb.click(); break;
      case 'laps+': this.settings.laps = Math.min(15, this.settings.laps + 1); this.syncSettings(); cb.settingsChanged(this.settings, 'laps'); cb.click(); break;
      case 'howto': {
        const box = b.closest('.panel').querySelector('.howto');
        box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)); cb.click(); break;
      }
      case 'pause': cb.pause(); break;
      case 'resume': cb.pause(); break;
      case 'restart': cb.restart(); break;
      case 'quit': cb.quit(); break;
      case 'camera': cb.camera(); (b.blur && b.closest('.hud') && b.blur()); break;
      case 'sound': cb.sound(); if (b.closest('.hud')) b.blur(); break;
      case 'fullscreen': {
        const d = document;
        if (!d.fullscreenElement) (this.root.requestFullscreen || (() => {})).call(this.root);
        else d.exitFullscreen && d.exitFullscreen();
        b.blur(); break;
      }
      case 'again': cb.restart(); break;
      case 'settings': cb.quit(); break;
      default: break;
    }
  }

  setTouchMode(on) {
    this.touchMode = on;
    this.root.classList.toggle('touch-on', on);
  }

  setSettings(s) { this.settings = s; this.syncSettings(); }
  syncSettings() {
    const s = this.settings;
    this.el.lapsVal.textContent = s.laps;
    this.root.querySelectorAll('[data-team]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.team === s.teamId)));
    this.root.querySelectorAll('[data-seg]').forEach((seg) => {
      const key = seg.dataset.seg;
      const cur = key === 'sound' ? (s.sound ? 'on' : 'off') : s[key];
      seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === cur)));
    });
    this.el.sndName.textContent = s.sound ? 'On' : 'Off';
  }

  setRecord(t) { this.el.recVal.textContent = isFinite(t) ? formatTime(t) : '--:--.---'; }

  // ------------------------------------------------------------- screens
  show(name) {
    ['title', 'pause', 'results'].forEach((n) => { this.el[n].hidden = n !== name; });
    const target = name && this.el[name];
    if (target) {
      const first = target.querySelector('[data-act="start"], [data-act="resume"], [data-act="again"]');
      requestAnimationFrame(() => first && first.focus({ preventScroll: true }));
    } else if (document.activeElement && this.root.contains(document.activeElement)) document.activeElement.blur();
  }
  showHUD(on) {
    this.el.hud.hidden = !on;
    this.el.touch.hidden = !(on && this.touchMode) ;
    if (!on) { this.banner(''); }
  }
  isScreenOpen() { return !this.el.title.hidden || !this.el.pause.hidden || !this.el.results.hidden; }

  // ------------------------------------------------------------- lights
  setLights(n, msg = '') {
    this.el.lights.hidden = false;
    this.el.lamps.forEach((l, i) => l.classList.toggle('on', i < n));
    this.el.lightsMsg.textContent = msg;
    this.el.lights.classList.remove('go');
  }
  lightsOut(msg = 'GO!') {
    this.el.lamps.forEach((l) => l.classList.remove('on'));
    this.el.lights.classList.add('go');
    this.el.lightsMsg.textContent = msg;
  }
  hideLights() { this.el.lights.hidden = true; }

  toast(text, kind = '', ms = 2200) {
    const t = this.el.toast;
    t.textContent = text; t.className = `toast show ${kind}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { t.className = 'toast'; }, ms);
  }
  banner(text, kind = '') {
    const b = this.el.banner;
    if (b._t === text + kind) return;
    b._t = text + kind;
    b.textContent = text; b.className = `banner ${text ? 'show' : ''} ${kind}`;
  }
  checkpoint(text, delta) {
    const c = this.el.cp;
    c.textContent = text;
    c.className = `cp show ${delta == null ? '' : delta <= 0 ? 'good' : 'bad'}`;
    clearTimeout(this.cpTimer);
    this.cpTimer = setTimeout(() => { c.className = 'cp'; }, 1800);
  }

  // ------------------------------------------------------------- HUD
  setText(el, v) {
    if (this.cache.get(el) !== v) { this.cache.set(el, v); el.textContent = v; }
  }

  updateHUD(d) {
    const e = this.el;
    this.setText(e.posN, String(d.pos));
    this.setText(e.posOf, `/${d.total}`);
    this.setText(e.lapN, String(Math.min(d.lap, d.laps)));
    this.setText(e.lapOf, `/${d.laps}`);
    this.setText(e.timer, formatTime(d.time));
    this.setText(e.last, d.last ? formatTime(d.last) : '--:--.---');
    this.setText(e.best, isFinite(d.best) ? formatTime(d.best) : '--:--.---');
    this.setText(e.speed, String(Math.round(d.speedKmh)));
    this.setText(e.gear, d.gear < 0 ? 'R' : d.gear === 0 ? 'N' : String(d.gear));
    this.setText(e.gapUp, d.ahead ? `▲ ${d.ahead.code}  ${formatGap(-d.ahead.t)}` : '');
    this.setText(e.gapDown, d.behind ? `▼ ${d.behind.code}  ${formatGap(d.behind.t)}` : '');
    e.bPit.hidden = !d.limiter; e.bTow.hidden = !d.tow;
    this.setText(e.bCam, d.camName.toUpperCase());
    // rev lights
    const lit = Math.round(d.rpm * 16);
    if (lit !== this.lastRev) {
      this.lastRev = lit;
      this.revLeds.forEach((l, i) => l.classList.toggle('on', i < lit));
    }
    this.el.revs.classList.toggle('flash', d.rpm > 0.97);
    // tower
    d.order.forEach((o, i) => {
      const r = this.rows[i];
      this.setText(r.p, String(i + 1));
      this.setText(r.c, o.code);
      this.setText(r.g, i === 0 ? (o.finished ? 'FIN' : 'LEAD') : formatGap(o.gap));
      if (this.cache.get(r.bar) !== o.color) { this.cache.set(r.bar, o.color); r.bar.style.background = o.color; }
      r.row.classList.toggle('me', o.isPlayer);
    });
  }

  // ------------------------------------------------------------- minimap
  buildMinimap(track) {
    const c = this.el.minimap;
    const size = c.width;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (let i = 0; i < track.N; i++) {
      minX = Math.min(minX, track.cx[i]); maxX = Math.max(maxX, track.cx[i]);
      minZ = Math.min(minZ, track.cz[i]); maxZ = Math.max(maxZ, track.cz[i]);
    }
    const pad = 16;
    const sc = Math.min((size - pad * 2) / (maxX - minX), (size - pad * 2) / (maxZ - minZ));
    const ox = (size - (maxX - minX) * sc) / 2, oz = (size - (maxZ - minZ) * sc) / 2;
    this.map = { sc, ox, oz, minX, minZ };
    const base = document.createElement('canvas');
    base.width = base.height = size;
    const g = base.getContext('2d');
    const P = (i) => [ox + (track.cx[i] - minX) * sc, oz + (track.cz[i] - minZ) * sc];
    const path = () => {
      g.beginPath();
      for (let i = 0; i <= track.N; i += 3) { const [x, y] = P(i % track.N); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath();
    };
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 11; path(); g.stroke();
    g.strokeStyle = '#d7dbe3'; g.lineWidth = 6; path(); g.stroke();
    g.strokeStyle = '#3a3f4b'; g.lineWidth = 3.4; path(); g.stroke();
    // pit lane
    g.strokeStyle = '#ffd21f'; g.lineWidth = 2; g.beginPath();
    let started = false;
    for (let i = 0; i < track.N; i++) {
      if (!track.pitActive[i]) continue;
      const l = (track.pitE[i] + track.pitOuter[i]) / 2;
      const x = ox + (track.cx[i] + track.nx[i] * l - minX) * sc, y = oz + (track.cz[i] + track.nz[i] * l - minZ) * sc;
      started ? g.lineTo(x, y) : g.moveTo(x, y); started = true;
    }
    g.stroke();
    // start line
    const [sx, sy] = P(0);
    g.fillStyle = '#fff'; g.fillRect(sx - 5, sy - 1.5, 10, 3);
    this.mapBase = base;
  }

  drawMinimap(cars, player) {
    if (!this.mapBase) return;
    const c = this.el.minimap, g = c.getContext('2d'), m = this.map;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(this.mapBase, 0, 0);
    for (const car of cars) {
      if (car === player) continue;
      g.fillStyle = car.team.color;
      g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 1.5;
      const x = m.ox + (car.x - m.minX) * m.sc, y = m.oz + (car.z - m.minZ) * m.sc;
      g.beginPath(); g.arc(x, y, 4.2, 0, 7); g.stroke(); g.fill();
    }
    const x = m.ox + (player.x - m.minX) * m.sc, y = m.oz + (player.z - m.minZ) * m.sc;
    g.save(); g.translate(x, y); g.rotate(-player.heading + Math.PI);
    g.fillStyle = '#fff'; g.strokeStyle = player.team.color; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(0, 8); g.lineTo(5.5, -5); g.lineTo(0, -2); g.lineTo(-5.5, -5); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }

  // ------------------------------------------------------------- results
  showResults(results, player, laps, newRecord) {
    const e = this.el;
    const me = results.find((r) => r.car === player);
    const ord = (n) => `P${n}`;
    e.resPos.textContent = ord(me.pos);
    e.resPos.className = `res-pos p${Math.min(me.pos, 4)}`;
    const msgs = { 1: 'Victory! You won the race.', 2: 'Podium — second place!', 3: 'Podium — third place!' };
    e.resMsg.textContent = msgs[me.pos] || (me.finished ? `You finished ${ord(me.pos)} of ${results.length}.` : 'Did not finish.');
    if (newRecord) e.resMsg.textContent += ' New lap record!';
    let fastest = null;
    results.forEach((r) => { if (isFinite(r.bestLap) && (!fastest || r.bestLap < fastest.bestLap)) fastest = r; });
    e.resBody.innerHTML = results.map((r) => `
      <tr class="${r.car === player ? 'me' : ''}">
        <td class="c-pos">${r.pos}</td>
        <td class="c-drv"><i style="background:${r.car.team.color}"></i><b>${r.car.code}</b> <span>${r.car.name}</span></td>
        <td class="c-team">${r.car.team.name}</td>
        <td>${r.finished ? formatTime(r.time) : 'DNF'}</td>
        <td>${r.pos === 1 ? '—' : r.finished && r.gap != null ? '+' + r.gap.toFixed(3) : '—'}</td>
        <td class="${r === fastest ? 'fl' : ''}">${isFinite(r.bestLap) ? formatTime(r.bestLap) : '--'}</td>
      </tr>`).join('');
    void laps;
  }

  dispose() {
    window.removeEventListener('touchstart', this.onFirstTouch);
    clearTimeout(this.toastTimer); clearTimeout(this.cpTimer);
    this.root.innerHTML = '';
    this.root.classList.remove('gx');
  }
}
