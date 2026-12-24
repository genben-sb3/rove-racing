// DOM user interface: title, HUD, minimap, countdown lights, pause, results, touch controls.
import { TEAMS, DIFFICULTY, GAME_TITLE, GRID_SIZE } from './config.js';
import { TRACKS } from './tracks.js';
import { SETUP_FIELDS } from './setup.js';
import { SKIN_PRESETS, SKIN_PATTERNS, SKIN_FINISHES, HELMET_DESIGNS, RIM_FINISHES } from './skins.js';
import { badgeURL } from './emblems.js';
import { formatTime, formatGap } from './util.js';
import { COMPOUNDS, COMPOUND_ORDER } from './tyres.js';
import { fmtMoney as fmtK } from './manager.js';

const KEYS = [
  [['W', '↑'], 'Accelerate'], [['S', '↓'], 'Brake / reverse'], [['A', '←', 'D', '→'], 'Steer'],
  [['Space'], 'Handbrake'], [['E', 'Q'], 'Shift up / down (manual gearbox)'], [['C'], 'Cycle camera'], [['R'], 'Reset onto track'],
  [['B'], 'Tyres for next pit stop'], [['Esc'], 'Pause'], [['M'], 'Mute'],
];

const keycaps = (arr) => arr.map((k) => `<kbd>${k}</kbd>`).join('');

const TOUCH_HELP = [
  ['Tilt', 'Hold the phone like a steering wheel. It re-centres when the race starts or resumes.'],
  ['Swipe', 'Put a thumb anywhere on the left half and slide left / right. Further = more lock.'],
  ['Buttons', 'Classic ◀ ▶ buttons on the left.'],
  ['Auto gas', 'The car accelerates by itself; you only brake. Turn it off for full throttle control.'],
  ['⟲', 'Puts you back on track if you get stuck. HB = handbrake for tight hairpins.'],
];
const touchHelp = () => `<div class="touch-help">${TOUCH_HELP.map(([k, d]) => `<div class="keyrow"><span><kbd>${k}</kbd></span><em>${d}</em></div>`).join('')}</div>`;
const BOOL_KEYS = ['sound', 'autoGas', 'line', 'damage', 'music', 'coach'];
const CONTROL_LABEL = { tilt: 'Tilt', swipe: 'Swipe', buttons: 'Buttons' };
const WHEEL_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" stroke-width="5"/><path d="M5 24h38M24 24v19" stroke="currentColor" stroke-width="5"/><circle cx="24" cy="24" r="5" fill="currentColor"/><rect x="21" y="2" width="6" height="7" rx="2" fill="#ff3b30"/></svg>';

const TEMPLATE = `
<canvas class="gx-canvas" aria-label="Race view"></canvas>

<div class="hud" hidden>
  <div class="hud-tl">
    <div class="pos"><span class="pos-n">1</span><span class="pos-of">/8</span></div>
    <div class="lapbox">LAP <b class="lap-n">1</b><span class="lap-of">/3</span></div>
    <div class="gaps"><div class="gap-up"></div><div class="gap-down"></div></div>
    <div class="trialbox" hidden><span>GHOST <b class="tb-ghost">--:--.---</b></span><span class="tb-next"></span></div>
  </div>
  <div class="hud-tc">
    <div class="timer">0:00.000</div>
    <div class="lapinfo"><span>LAST <b class="t-last">--:--.---</b></span><span>BEST <b class="t-best">--:--.---</b></span></div>
    <div class="wx" hidden><span class="wx-ico">☔</span><span class="wx-text">Rain</span><span class="wx-wet">track 40 % wet</span></div>
  </div>
  <div class="hud-tr">
    <canvas class="minimap" width="200" height="200" aria-label="Track map"></canvas>
    <div class="hud-btns">
      <button class="icon-btn" data-act="pause" title="Pause (Esc)" aria-label="Pause">❚❚</button>
      <button class="icon-btn touch-only" data-act="reset" title="Reset onto track (R)" aria-label="Reset onto track">⟲</button>
      <button class="icon-btn fb-btn" data-act="flashback" title="Flashback: rewind 4 seconds (F)" aria-label="Flashback" hidden>⏪<b class="fb-n">3</b></button>
      <button class="icon-btn" data-act="camera" title="Camera (C)" aria-label="Change camera">CAM</button>
      <button class="icon-btn" data-act="sound" title="Sound (M)" aria-label="Toggle sound">♪</button>
      <button class="icon-btn" data-act="fullscreen" title="Fullscreen" aria-label="Fullscreen">⛶</button>
    </div>
  </div>
  <div class="tower" aria-hidden="true"></div>
  <div class="hud-br">
    <div class="carinfo">
      <div class="tyrebox" aria-label="Tyres">
        <span class="cmp">M</span>
        <div class="axles"><div class="axle ax-f"><i></i><b>100%</b></div><div class="axle ax-r"><i></i><b>100%</b></div></div>
        <div class="tyre-temp"><span class="tt-f">--°</span><span class="tt-r">--°</span></div>
      </div>
      <button class="pitplan" data-act="pitplan" title="Tyres for the next pit stop (B)" aria-label="Next pit stop tyres">BOX <span class="cmp pp-cmp">H</span></button>
      <svg class="dmgcar" viewBox="0 0 40 74" aria-label="Car damage">
        <rect data-p="wingL" x="2" y="2" width="17" height="6" rx="1.5"/><rect data-p="wingR" x="21" y="2" width="17" height="6" rx="1.5"/>
        <rect data-p="w0" x="2" y="12" width="7" height="14" rx="2"/><rect data-p="w1" x="31" y="12" width="7" height="14" rx="2"/>
        <rect data-p="floor" x="12" y="10" width="16" height="50" rx="5"/>
        <rect data-p="w2" x="1" y="46" width="8" height="15" rx="2"/><rect data-p="w3" x="31" y="46" width="8" height="15" rx="2"/>
        <rect data-p="rear" x="8" y="65" width="24" height="7" rx="1.5"/>
      </svg>
      <div class="aids"><span class="aid aid-tc">TC</span><span class="aid aid-abs">ABS</span><span class="aid aid-drs">DRS</span></div>
    </div>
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
  <div class="speedfx" aria-hidden="true"></div>
  <div class="visor" aria-hidden="true"></div>
  <div class="resume-cd" hidden aria-live="assertive"><b>3</b><small>GET READY</small></div>
  <div class="pitstop" hidden>
    <div class="ps-title">PIT STOP</div>
    <div class="ps-time">0.0</div>
    <div class="ps-bar"><i></i></div>
    <div class="ps-info"></div>
  </div>
</div>

<div class="lights" hidden aria-live="assertive">
  <div class="lamps"><i></i><i></i><i></i><i></i><i></i></div>
  <div class="lights-msg"></div>
</div>

<div class="touch" hidden>
  <div class="t-steerpad" aria-label="Steering pad: slide left or right">
    <div class="t-knob-base"><div class="t-knob"></div></div>
    <span class="t-steer-hint">SLIDE TO STEER</span>
  </div>
  <div class="t-left">
    <button class="tbtn steer-btn" data-k="left" aria-label="Steer left">◀</button>
    <button class="tbtn steer-btn" data-k="right" aria-label="Steer right">▶</button>
    <button class="tbtn brake tilt-brake" data-k="brake" aria-label="Brake">BRAKE</button>
  </div>
  <div class="t-mid">
    <div class="t-wheel" aria-hidden="true">${WHEEL_SVG}</div>
    <button class="tbtn small" data-k="hand" aria-label="Handbrake">HB</button>
  </div>
  <div class="t-right">
    <button class="tbtn brake main-brake" data-k="brake" aria-label="Brake">BRAKE</button>
    <button class="tbtn gas" data-k="gas" aria-label="Accelerate">GAS</button>
  </div>
</div>

<div class="rotate" hidden role="alertdialog" aria-live="assertive">
  <div class="rotate-phone" aria-hidden="true"></div>
  <p>Turn your phone sideways</p>
  <small>Rove Racing plays in landscape</small>
</div>

<section class="screen title" aria-labelledby="ttl">
  <div class="panel title-panel hub-mode">
    <header class="logo">
      <div class="logo-mark" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M0 0H50L64 14V64H0Z" fill="#f5d000"/><path d="M10 14h9v9h-9zM28 14h9v9h-9zM19 23h9v9h-9zM37 23h9v9h-9zM10 32h9v9h-9zM28 32h9v9h-9zM19 41h9v9h-9zM37 41h9v9h-9z" fill="#101113"/></svg></div>
      <div>
        <h1 id="ttl">${GAME_TITLE.split(' ')[0]}<span> ${GAME_TITLE.split(' ').slice(1).join(' ')}</span></h1>
        <p class="tag">Open-wheel racing — 8 cars, one lap record to beat</p>
      </div>
    </header>

    <nav class="hub" aria-label="Play">
      <button class="hub-tile play" data-act="quick"><b>Play</b><span class="hub-quick">Rove Park · 3 laps</span><i aria-hidden="true">▶</i></button>
      <button class="hub-tile" data-act="careerOpen"><b>Career</b><span class="hub-career">Start in karts, climb to the Grand Prix</span></button>
      <button class="hub-tile" data-act="lbOpen"><b>Multiplayer</b><span>Race your friends</span></button>
      <div class="hub-small">
        <button data-act="custom">Custom race</button>
        <button data-act="skinOpen">Skins</button>
        <button data-act="hubSettings">Settings</button>
        <button data-act="welcome">Tutorial</button>
      </div>
    </nav>
    <div class="custom-head"><button class="btn small" data-act="hubBack">‹ Back</button><b>Custom race</b></div>

    <div class="pick">
      <div class="pick-head"><button class="btn small" data-act="hubBack">‹ Back</button><b>Quick race</b></div>
      <div class="pick-sec">
        <h3>Car</h3>
        <div class="pick-row" role="radiogroup" aria-label="Car">
          ${TEAMS.map((t) => `<button class="pick-card car" role="radio" data-team="${t.id}" style="--tc:${t.color}"><img alt="" src="${badgeURL(t, 96)}" width="44" height="44"/><b>${t.name}</b></button>`).join('')}
        </div>
      </div>
      <div class="pick-sec">
        <h3>Track</h3>
        <div class="pick-row tracks" role="radiogroup" aria-label="Track" data-seg="track">
          ${TRACKS.map((t) => `<button class="pick-card" role="radio" data-v="${t.id}"><b>${t.name}</b><span>${t.blurb}</span></button>`).join('')}
        </div>
      </div>
      <div class="pick-sec pick-inline">
        <div><h3>Opponents</h3>
          <div class="seg" role="radiogroup" aria-label="Opponents" data-seg="difficulty">
            ${Object.entries(DIFFICULTY).map(([k, v]) => `<button role="radio" data-v="${k}">${v.label}</button>`).join('')}
          </div></div>
        <div><h3>Weather</h3>
          <div class="seg" role="radiogroup" aria-label="Weather" data-seg="weather">
            <button role="radio" data-v="dry">Dry</button><button role="radio" data-v="dynamic">Changeable</button><button role="radio" data-v="rain">Rain</button><button role="radio" data-v="wet">Wet track</button>
          </div></div>
        <div><h3>Laps</h3>
          <div class="stepper" role="group" aria-label="Laps">
            <button data-act="laps-" aria-label="Fewer laps">−</button><output class="laps-val2">3</output><button data-act="laps+" aria-label="More laps">+</button>
          </div></div>
      </div>
      <div class="pick-actions">
        <button class="btn" data-act="advanced">Advanced options</button>
        <button class="btn primary" data-act="pickGo">Start race ▶</button>
      </div>
    </div>

    <div class="grid2">
      <div class="field tyre-guide-field">
        <label id="lbl-track">Track</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-track" data-seg="track">
          ${TRACKS.map((t) => `<button role="radio" data-v="${t.id}" title="${t.blurb}">${t.name}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <label id="lbl-mode">Mode</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-mode" data-seg="mode">
          <button role="radio" data-v="race">Race</button><button role="radio" data-v="champ">Championship</button><button role="radio" data-v="trial">Time trial</button>
        </div>
      </div>
      <div class="field race-only">
        <label id="lbl-laps">Race length</label>
        <div class="stepper" role="group" aria-labelledby="lbl-laps">
          <button data-act="laps-" aria-label="Fewer laps">−</button>
          <output class="laps-val" aria-live="polite">3</output>
          <button data-act="laps+" aria-label="More laps">+</button>
          <span class="unit">laps</span>
        </div>
      </div>
      <div class="field race-only">
        <label id="lbl-difficulty">Opponents</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-difficulty" data-seg="difficulty">
          ${Object.entries(DIFFICULTY).map(([k, v]) => `<button role="radio" data-v="${k}">${v.label}</button>`).join('')}
        </div>
      </div>
      <div class="field trial-only trial-card">
        <label>Medals</label>
        <div class="medals"></div>
      </div>
      <div class="field champ-only champ-card"><label>Championship</label><div class="champ-mini"></div></div>
      <div class="field race-only">
        <label id="lbl-quali">Qualifying</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-quali" data-seg="quali">
          <button role="radio" data-v="off">Off</button><button role="radio" data-v="on">3 laps</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-weather">Weather</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-weather" data-seg="weather">
          <button role="radio" data-v="dry">Dry</button><button role="radio" data-v="dynamic">Changeable</button><button role="radio" data-v="rain">Rain</button><button role="radio" data-v="wet">Wet track</button>
        </div>
      </div>
      <div class="field race-only">
        <label id="lbl-startTyre">Start tyres</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-startTyre" data-seg="startTyre">
          <button role="radio" data-v="soft"><span class="cmp c-soft">S</span>Soft</button><button role="radio" data-v="medium"><span class="cmp c-medium">M</span>Med</button><button role="radio" data-v="hard"><span class="cmp c-hard">H</span>Hard</button><button role="radio" data-v="inter"><span class="cmp c-inter">I</span>Int</button><button role="radio" data-v="wet"><span class="cmp c-wet">W</span>Wet</button>
        </div>
      </div>
      <div class="field race-only tyre-guide-field">
        <label>Tyre guide <span class="tg-track"></span></label>
        <div class="tyre-guide"></div>
      </div>
      <div class="field">
        <label id="lbl-line">Racing line</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-line" data-seg="line">
          <button role="radio" data-v="on">On</button><button role="radio" data-v="off">Off</button>
        </div>
      </div>
      <div class="field touch-only">
        <label id="lbl-controls">Steering</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-controls" data-seg="controls">
          <button role="radio" data-v="tilt">Tilt</button><button role="radio" data-v="swipe">Swipe</button><button role="radio" data-v="buttons">Buttons</button>
        </div>
      </div>
      <div class="field touch-only">
        <label id="lbl-tiltSens">Steering sensitivity</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-tiltSens" data-seg="tiltSens">
          <button role="radio" data-v="low">Low</button><button role="radio" data-v="normal">Normal</button><button role="radio" data-v="high">High</button>
        </div>
      </div>
      <div class="field touch-only">
        <label id="lbl-autoGas">Auto gas</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-autoGas" data-seg="autoGas">
          <button role="radio" data-v="on">On</button><button role="radio" data-v="off">Off</button>
        </div>
      </div>
    </div>

    <div class="options" hidden>
      <div class="opt-h">Simulation</div>
      <div class="grid2">
      <div class="field">
        <label id="lbl-physics">Physics</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-physics" data-seg="physics">
          <button role="radio" data-v="sim">Simulation</button><button role="radio" data-v="arcade">Arcade</button>
        </div>
      </div>
      <div class="field no-touch">
        <label id="lbl-gearbox">Gearbox</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-gearbox" data-seg="gearbox">
          <button role="radio" data-v="auto">Automatic</button><button role="radio" data-v="manual">Manual</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-aids">Driver aids</label>
        <div class="seg chips" role="group" aria-labelledby="lbl-aids">
          <button data-tog="tc" aria-pressed="true" title="Traction control">TC</button><button data-tog="abs" aria-pressed="true" title="Anti-lock brakes">ABS</button><button data-tog="stab" aria-pressed="true" title="Stability control">Stability</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-wear">Tyre wear</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-wear" data-seg="wear">
          <button role="radio" data-v="off">Off</button><button role="radio" data-v="real">Real</button><button role="radio" data-v="race">Race</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-coach">Driving tips</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-coach" data-seg="coach">
          <button role="radio" data-v="on">On</button><button role="radio" data-v="off">Off</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-damage">Damage</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-damage" data-seg="damage">
          <button role="radio" data-v="on">On</button><button role="radio" data-v="off">Off</button>
        </div>
      </div>
      </div>
      <div class="opt-h">Controller / wheel</div>
      <div class="grid2">
      <div class="field">
        <label>Status</label>
        <div class="pad-status">No controller detected</div>
      </div>
      <div class="field">
        <label id="lbl-padRange">Steering range</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-padRange" data-seg="padRange">
          <button role="radio" data-v="full">Full</button><button role="radio" data-v="half">½</button><button role="radio" data-v="third">⅓</button>
        </div>
      </div>
      <div class="field">
        <label>Steering <small class="pad-map" data-map="steer"></small></label>
        <div class="seg"><button data-act="padAssign" data-what="steer">Assign: turn the wheel</button></div>
      </div>
      <div class="field">
        <label>Throttle <small class="pad-map" data-map="throttle"></small></label>
        <div class="seg"><button data-act="padAssign" data-what="throttle">Assign: press the pedal</button></div>
      </div>
      <div class="field">
        <label>Brake <small class="pad-map" data-map="brake"></small></label>
        <div class="seg"><button data-act="padAssign" data-what="brake">Assign: press the pedal</button></div>
      </div>
      <div class="field">
        <label>Mapping</label>
        <div class="seg"><button data-act="padReset">Reset to gamepad default</button></div>
      </div>
      </div>
      <div class="opt-h no-touch">Keyboard</div>
      <div class="grid2 no-touch keybinds"></div>
      <div class="opt-h">Display &amp; sound</div>
      <div class="grid2">
      <div class="field">
        <label id="lbl-tod">Time of day</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-tod" data-seg="tod">
          <button role="radio" data-v="day">Midday</button><button role="radio" data-v="sunset">Sunset</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-quality">Graphics</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-quality" data-seg="quality">
          <button role="radio" data-v="auto">Auto</button><button role="radio" data-v="high">High</button><button role="radio" data-v="low">Low</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-sound">Sound</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-sound" data-seg="sound">
          <button role="radio" data-v="on">On</button><button role="radio" data-v="off">Off</button>
        </div>
      </div>
      <div class="field">
        <label id="lbl-music">Music</label>
        <div class="seg" role="radiogroup" aria-labelledby="lbl-music" data-seg="music">
          <button role="radio" data-v="on">On</button><button role="radio" data-v="off">Off</button>
        </div>
      </div>
      <div class="field">
        <label>Own music</label>
        <div class="seg"><button data-act="musicFile" class="music-pick">Choose files…</button></div>
        <input type="file" class="music-file" accept="audio/*" multiple hidden>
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
      <button class="btn" data-act="careerOpen">Career</button>
      <button class="btn" data-act="setupOpen">Car setup</button>
      <button class="btn" data-act="skinOpen">Skins</button>
      <button class="btn" data-act="lbOpen">Multiplayer</button>
      <button class="btn" data-act="options" aria-expanded="false">Options</button>
      <button class="btn dl-only" data-act="download" title="Save the whole game as one HTML file (plays offline)">Download</button>
      <button class="btn" data-act="install" hidden title="Install as an app (home screen, offline)">Install app</button>
      <button class="btn" data-act="howto" aria-expanded="false">Controls</button>
      <div class="record">
        <span class="race-only">Lap record <b class="rec-val">--:--.---</b></span>
        <span class="trial-only">Best <b class="trial-val">--:--.---</b> <span class="trial-medal"></span></span>
        <small class="stats"></small>
        <small class="app-version">${typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}</small>
      </div>
    </div>

    <div class="howto" hidden>
      ${touchHelp()}
      <div class="keys">${KEYS.map(([k, d]) => `<div class="keyrow"><span>${keycaps(k)}</span><em>${d}</em></div>`).join('')}</div>
      <p class="hint">Touch devices get on-screen buttons. Gamepads: left stick steer, RT gas, LT brake, A handbrake, RB / LB shift up / down with the manual gearbox. DRS opens by itself when it is allowed. Lift off before corners, brake in a straight line, and use slipstreams to overtake.</p>
    </div>
  </div>
</section>

<section class="screen welcome" hidden role="dialog" aria-modal="true" aria-labelledby="wcttl">
  <div class="panel menu-panel wc-panel"><h2 id="wcttl">Welcome</h2><div class="wc-body"></div></div>
</section>
<section class="screen setup" hidden role="dialog" aria-modal="true" aria-labelledby="suttl">
  <div class="panel menu-panel su-panel">
    <h2 id="suttl">Car setup <small class="su-track"></small></h2>
    <div class="su-body"></div>
  </div>
</section>

<section class="screen career" hidden role="dialog" aria-modal="true" aria-labelledby="crttl">
  <div class="panel menu-panel cr-panel">
    <h2 id="crttl" class="cw-title">Career</h2>
    <div class="cr-body"></div>
  </div>
</section>

<section class="screen skinscr" hidden role="dialog" aria-modal="true" aria-labelledby="skttl">
  <div class="panel menu-panel sk-panel">
    <h2 id="skttl">Skins</h2>
    <div class="sk-body"></div>
  </div>
</section>

<section class="screen quali" hidden role="dialog" aria-modal="true" aria-labelledby="qttl">
  <div class="panel menu-panel q-panel">
    <h2 id="qttl">Qualifying</h2>
    <div class="q-body"></div>
  </div>
</section>

<section class="screen lobby" hidden role="dialog" aria-modal="true" aria-labelledby="lbttl">
  <div class="panel menu-panel lb-panel">
    <h2 id="lbttl">Multiplayer</h2>
    <div class="lb-body"></div>
  </div>
</section>

<section class="screen pitmenu" hidden role="dialog" aria-modal="true" aria-labelledby="pmttl">
  <div class="panel menu-panel pm-panel">
    <h2 id="pmttl">Pit stop</h2>
    <div class="pm-body"></div>
    <div class="menu pm-actions">
      <button class="btn primary" data-act="pmDone">Confirm &amp; resume</button>
      <button class="btn" data-act="pmCancel">Discard changes</button>
    </div>
  </div>
</section>

<section class="screen pause" hidden role="dialog" aria-modal="true" aria-labelledby="pttl">
  <div class="panel menu-panel">
    <h2 id="pttl">Paused</h2>
    <div class="tyre-guide pause-guide"></div>
    <div class="menu">
      <button class="btn primary" data-act="resume">Resume</button>
      <button class="btn tut-only" data-act="skipTut">Skip tutorial</button>
      <button class="btn" data-act="pitmenu">Pit stop: tyres &amp; repairs</button>
      <button class="btn" data-act="restart">Restart race</button>
      <button class="btn" data-act="camera">Camera: <span class="cam-name">Chase</span></button>
      <button class="btn" data-act="sound">Sound: <span class="snd-name">On</span></button>
      <button class="btn" data-act="music">Music: <span class="mus-name">On</span></button>
      <button class="btn touch-only" data-act="controls">Steering: <span class="ctl-name">Swipe</span></button>
      <button class="btn touch-only" data-act="sens">Steering sensitivity: <span class="sens-name">Normal</span></button>
      <button class="btn touch-only" data-act="autogas">Auto gas: <span class="ag-name">On</span></button>
      <button class="btn" data-act="line">Racing line: <span class="line-name">On</span></button>
      <button class="btn" data-act="howto" aria-expanded="false">Controls</button>
      <button class="btn danger" data-act="quit">Quit to title</button>
    </div>
    <div class="howto" hidden>
      ${touchHelp()}
      <div class="keys">${KEYS.map(([k, d]) => `<div class="keyrow"><span>${keycaps(k)}</span><em>${d}</em></div>`).join('')}</div>
    </div>
  </div>
</section>

<section class="screen results" hidden role="dialog" aria-modal="true" aria-labelledby="rttl">
  <div class="panel results-panel">
    <h2 id="rttl">Race result</h2>
    <div class="res-hero"><span class="res-pos">P1</span><span class="res-msg"></span></div>
    <div class="res-scroll">
      <div class="cr-result" hidden></div>
      <table class="res-table">
        <thead><tr><th>Pos</th><th>Driver</th><th class="c-team">Team</th><th>Time</th><th>Gap</th><th>Best lap</th><th class="c-stops">Tyres</th><th>Pts</th></tr></thead>
        <tbody></tbody>
      </table>
      <div class="champ-table" hidden></div>
      <div class="corners" hidden>
        <h3>Corner analysis <small>your best apex speed vs. the racing line</small></h3>
        <div class="corner-list"></div>
      </div>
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
      touch: q('.touch'), title: q('.title'), pause: q('.pause'), results: q('.results'), pitmenu: q('.pitmenu'), pmBody: q('.pm-body'), resumeCd: q('.resume-cd'), lobby: q('.lobby'), lbBody: q('.lb-body'), setup: q('.setup'), career: q('.career'), crBody: q('.cr-body'), skin: q('.skinscr'), welcome: q('.welcome'), wcBody: q('.wc-body'), skBody: q('.sk-body'), suBody: q('.su-body'), suTrack: q('.su-track'), quali: q('.quali'), qBody: q('.q-body'), champMini: q('.champ-mini'), champTable: q('.champ-table'), crResult: q('.cr-result'), fbBtn: q('.fb-btn'), fbN: q('.fb-n'), againBtn: q('[data-act="again"]'),
      lapsVal: q('.laps-val'), recVal: q('.rec-val'), camName: q('.cam-name'), sndName: q('.snd-name'),
      ctlName: q('.ctl-name'), agName: q('.ag-name'), lineName: q('.line-name'), sensName: q('.sens-name'), padStatus: q('.pad-status'), padMaps: Object.fromEntries(qa('.pad-map').map((el) => [el.dataset.map, el])), musName: q('.mus-name'), musicFile: q('.music-file'), musicPick: q('.music-pick'),
      tyrebox: q('.tyrebox'), tyCmp: q('.tyrebox .cmp'), axF: q('.ax-f'), axR: q('.ax-r'), ttF: q('.tt-f'), ttR: q('.tt-r'),
      ppCmp: q('.pp-cmp'), pitplan: q('.pitplan'), aidTc: q('.aid-tc'), aidAbs: q('.aid-abs'), aidDrs: q('.aid-drs'),
      dmgParts: Object.fromEntries(qa('.dmgcar [data-p]').map((r) => [r.dataset.p, r])),
      pitstop: q('.pitstop'), psTime: q('.ps-time'), psBar: q('.ps-bar i'), psInfo: q('.ps-info'),
      trialbox: q('.trialbox'), tbGhost: q('.tb-ghost'), tbNext: q('.tb-next'), speedfx: q('.speedfx'), wx: q('.wx'), wxIco: q('.wx-ico'), wxText: q('.wx-text'), wxWet: q('.wx-wet'),
      trialVal: q('.trial-val'), trialMedal: q('.trial-medal'), stats: q('.stats'), options: q('.options'), rotate: q('.rotate'), wheel: q('.t-wheel'),
      pad: q('.t-steerpad'), knobBase: q('.t-knob-base'), knob: q('.t-knob'),
      resPos: q('.res-pos'), resMsg: q('.res-msg'), resBody: q('.res-table tbody'), corners: q('.corners'), cornerList: q('.corner-list'),
    };
    // rev lights + tower rows
    this.el.revs.innerHTML = Array.from({ length: 16 }, (_, i) => `<i class="${i < 7 ? 'g' : i < 12 ? 'r' : 'b'}"></i>`).join('');
    this.revLeds = Array.from(this.el.revs.children);
    this.el.tower.innerHTML = Array.from({ length: GRID_SIZE }, () => '<div class="trow"><span class="tp"></span><i></i><span class="tc"></span><span class="tcmp"></span><span class="tg"></span></div>').join('');
    this.rows = Array.from(this.el.tower.children).map((r) => ({ row: r, p: r.children[0], bar: r.children[1], c: r.children[2], cmp: r.children[3], g: r.children[4] }));
    this.cache = new WeakMap();
    this.lastRev = -1;
    this.toastTimer = 0;
    this.mapBase = null;

    // events
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button, [data-act]');   // (SVG hotspots in the career screens carry data-act too)
      if (!b) return;
      const act = b.dataset.act;
      if (b.dataset.tog) { const k = b.dataset.tog; this.settings[k] = !this.settings[k]; this.syncSettings(); cb.settingsChanged(this.settings, k); cb.click(); return; }
      if (b.dataset.team) { this.settings.teamId = b.dataset.team; this.syncSettings(); cb.settingsChanged(this.settings, 'team'); cb.click(); return; }
      const seg = b.closest('[data-seg]');
      if (seg && b.dataset.v) {
        const key = seg.dataset.seg;
        if (BOOL_KEYS.includes(key)) this.settings[key] = b.dataset.v === 'on';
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
    this.initSteerPad();
    this.el.musicFile.addEventListener('change', () => {
      const files = Array.from(this.el.musicFile.files || []);
      this.el.musicPick.textContent = files.length ? `${files.length} file${files.length > 1 ? 's' : ''} loaded` : 'Choose files…';
      cb.musicFiles && cb.musicFiles(files);
    });
    // iPhone Safari has no element fullscreen API -> hide the button (Add to Home Screen gives fullscreen there)
    const de = document.documentElement;
    if (!(de.requestFullscreen || de.webkitRequestFullscreen)) q('[data-act="fullscreen"]').hidden = true;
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
      case 'start': this.mobileFullscreen(); cb.start(); break;
      case 'quick': if (this.locked) { cb.welcome('open'); break; } this.setTitleView('pick'); cb.click(); break;
      case 'pickGo': this.mobileFullscreen(); cb.quick(); break;
      case 'advanced': { this.setTitleView('custom'); const box = this.el.options; box.hidden = false; cb.click(); break; }
      case 'skipTut': cb.skipTutorial(); break;
      case 'fcGo': cb.forecastGo(); cb.click(); break;
      case 'keyAssign': cb.keyAssign(b.dataset.k, Number(b.dataset.slot)); cb.click(); break;
      case 'keyReset': cb.keyReset(); break;
      case 'custom': if (this.locked) { cb.welcome('open'); break; } this.setTitleView('custom'); cb.click(); break;
      case 'hubBack': this.setTitleView('hub'); cb.click(); break;
      case 'hubSettings': { this.setTitleView('custom'); const box = this.el.options; box.hidden = false; box.scrollIntoView({ block: 'start' }); cb.click(); break; }
      case 'welcome': cb.welcome('open'); break;
      case 'wcNext': cb.welcome('next'); break;
      case 'wcBack': cb.welcome('back'); break;
      case 'wcMenu': cb.welcome('menu'); break;
      case 'wcFirstRace': this.mobileFullscreen(); cb.welcome('firstRace'); break;
      case 'wcStart': this.mobileFullscreen(); cb.welcome('start'); break;
      case 'wcCtl': cb.welcome('controls', { v: b.dataset.v }); break;
      case 'laps-': this.settings.laps = Math.max(1, this.settings.laps - 1); this.syncSettings(); cb.settingsChanged(this.settings, 'laps'); cb.click(); break;
      case 'laps+': this.settings.laps = Math.min(15, this.settings.laps + 1); this.syncSettings(); cb.settingsChanged(this.settings, 'laps'); cb.click(); break;
      case 'pitplan': cb.pitPlan(); b.blur(); break;
      case 'pitmenu': cb.pitPlan(); break;
      case 'pmTyre': case 'pmFix': case 'pmBox': cb.pitMenuAction(act, b.dataset.v); break;
      case 'pmDone': cb.pitMenuClose(true); break;
      case 'lbOpen': if (this.locked) { cb.welcome('open'); break; } cb.lobby('open'); break;
      case 'download': cb.download && cb.download(); break;
      case 'setupOpen': cb.setup('open'); break;
      case 'skinOpen': cb.skin('open'); break;
      case 'careerOpen': if (this.locked) { cb.welcome('open'); break; } cb.career('open'); break;
      case 'crStart': cb.career('start', { name: (this.root.querySelector('.cr-name') || {}).value, num: (this.root.querySelector('.cr-num') || {}).value }); break;
      case 'crRace': cb.career('race'); break;
      case 'crSponsor': cb.career('sponsor', { id: b.dataset.v }); break;
      case 'crFit': cb.career('fit', { id: b.dataset.v }); break;
      case 'crPick': cb.career('choice', { k: b.dataset.k, v: b.dataset.v }); break;
      case 'crTab': this.crTab = b.dataset.v; if (this.lastCareer) this.renderCareer(this.lastCareer); this.el.crBody.scrollTop = 0; break;
      case 'crPart': this.crPart = b.dataset.v; if (this.crDesign) this.crDesign.type = null; if (this.lastCareer) this.renderCareer(this.lastCareer); break;
      case 'crBldSel': this.crBld = b.dataset.v; if (this.lastCareer) this.renderCareer(this.lastCareer); break;
      case 'crBuild': cb.career('build', { id: b.dataset.v }); break;
      case 'crRepair': cb.career('repair', { id: b.dataset.v }); break;
      case 'crScrap': cb.career('scrap', { id: b.dataset.v }); break;
      case 'crDsel': { const d = this.crDesign || (this.crDesign = { focus: 'balanced', budget: 'standard', spec: 'downforce' }); d[b.dataset.k] = b.dataset.v; if (this.lastCareer) this.renderCareer(this.lastCareer); break; }
      case 'crDesign': { const d = this.crDesign; cb.career('design', { type: b.dataset.v, focus: d.focus, budget: d.budget, spec: d.spec }); d.type = null; break; }
      case 'crSeason': cb.career('season', { up: b.dataset.v === 'up' }); break;
      case 'crBack': cb.career('back'); break;
      case 'crRetire': cb.career('retire'); break;
      case 'skSet': cb.skin('set', { k: b.dataset.k, v: b.dataset.v }); break;
      case 'skDone': cb.skin('close'); break;
      case 'skPreview': cb.skin('preview', { v: b.dataset.v }); break;
      case 'suStep': cb.setup('step', { field: b.dataset.f, dir: +b.dataset.v }); break;
      case 'suAuto': cb.setup('auto'); break;
      case 'suStop': cb.setup('stop'); break;
      case 'suReset': cb.setup('reset'); break;
      case 'suAutoRace': cb.setup('toggleAuto'); break;
      case 'suDone': cb.setup('close'); break;
      case 'qStart': cb.quali('start'); break;
      case 'qEnd': cb.quali('end'); break;
      case 'champNew': cb.champ('new'); break;
      case 'install': cb.install && cb.install(); break;
      case 'lbHost': cb.lobby('host', { name: this.root.querySelector('.lb-name').value }); break;
      case 'lbJoin': cb.lobby('join', { name: this.root.querySelector('.lb-name').value, code: this.root.querySelector('.lb-code').value }); break;
      case 'lbStart': cb.lobby('start'); break;
      case 'lbLeave': cb.lobby('leave'); break;
      case 'lbClose': cb.lobby('close'); break;
      case 'lbCopy': { const code = b.dataset.v; try { navigator.clipboard.writeText(code); this.toast('Room code copied', '', 1200); } catch (e) { /* ignore */ } break; }
      case 'pmCancel': cb.pitMenuClose(false); break;
      case 'line': this.settings.line = !this.settings.line; this.syncSettings(); cb.settingsChanged(this.settings, 'line'); cb.click(); break;
      case 'options': {
        const box = this.el.options;
        box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)); cb.click(); break;
      }
      case 'howto': {
        const box = b.closest('.panel').querySelector('.howto');
        box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)); cb.click(); break;
      }
      case 'pause': cb.pause(); break;
      case 'resume': cb.pause(); break;
      case 'restart': cb.restart(); break;
      case 'reset': cb.reset(); b.blur(); break;
      case 'flashback': cb.flashback(); b.blur(); break;
      case 'controls': {
        const order = ['tilt', 'swipe', 'buttons'];
        this.settings.controls = order[(order.indexOf(this.settings.controls) + 1) % order.length];
        this.syncSettings(); cb.settingsChanged(this.settings, 'controls'); cb.click(); break;
      }
      case 'autogas': this.settings.autoGas = !this.settings.autoGas; this.syncSettings(); cb.settingsChanged(this.settings, 'autoGas'); cb.click(); break;
      case 'sens': {
        const order = ['low', 'normal', 'high'];
        this.settings.tiltSens = order[(order.indexOf(this.settings.tiltSens) + 1) % order.length];
        this.syncSettings(); cb.settingsChanged(this.settings, 'tiltSens'); cb.click(); break;
      }
      case 'quit': cb.quit(); break;
      case 'camera': cb.camera(); (b.blur && b.closest('.hud') && b.blur()); break;
      case 'sound': cb.sound(); if (b.closest('.hud')) b.blur(); break;
      case 'music': this.settings.music = !this.settings.music; this.syncSettings(); cb.settingsChanged(this.settings, 'music'); cb.click(); break;
      case 'musicFile': this.el.musicFile.click(); break;
      case 'padAssign': cb.padAssign && cb.padAssign(b.dataset.what); break;
      case 'padReset': cb.padReset && cb.padReset(); cb.click(); break;
      case 'fullscreen': {
        const d = document, el = d.documentElement;
        if (!(d.fullscreenElement || d.webkitFullscreenElement)) {
          const req = el.requestFullscreen || el.webkitRequestFullscreen;
          try { const p = req && req.call(el); p && p.catch && p.catch(() => {}); } catch (e) { /* ignore */ }
        } else (d.exitFullscreen || d.webkitExitFullscreen || (() => {})).call(d);
        b.blur(); break;
      }
      case 'again': this.mobileFullscreen(); cb.restart(); break;
      case 'settings': cb.quit(); break;
      default: break;
    }
  }

  setTouchMode(on) {
    if (this.touchMode === on) return;
    this.touchMode = on;
    this.root.classList.toggle('touch-on', on);
    this.cb.touchMode && this.cb.touchMode(on);
  }

  /** On phones: go fullscreen + lock landscape when the race starts (needs a user gesture). */
  mobileFullscreen() {
    if (!this.touchMode) return;
    const d = document, el = d.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req || d.fullscreenElement || d.webkitFullscreenElement) return;
    try {
      const p = req.call(el, { navigationUI: 'hide' });
      const lock = () => { try { const l = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); l && l.catch && l.catch(() => {}); } catch (e) { /* ignore */ } };
      if (p && p.then) p.then(lock).catch(() => {}); else lock();
    } catch (e) { /* ignore */ }
  }

  /** Floating thumb-stick on the left half of the screen (horizontal only). */
  initSteerPad() {
    const { pad, knobBase, knob } = this.el;
    let pid = null, ox = 0;
    const range = () => Math.max(60, Math.min(150, this.root.clientWidth * 0.12));
    const setKnob = (dx) => { knob.style.transform = `translateX(${dx}px)`; };
    const release = () => {
      if (pid === null) return;
      pid = null;
      pad.classList.remove('active');
      knobBase.style.left = ''; knobBase.style.top = '';
      setKnob(0);
      this.cb.swipe(0);
    };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pid !== null) return;
      pid = e.pointerId;
      try { pad.setPointerCapture(pid); } catch (err) { /* ignore */ }
      const r = pad.getBoundingClientRect();
      ox = e.clientX;
      knobBase.style.left = `${e.clientX - r.left}px`; knobBase.style.top = `${e.clientY - r.top}px`;
      pad.classList.add('active', 'used');
      setKnob(0);
      this.cb.swipe(0);
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      e.preventDefault();
      const R = range();
      let dx = e.clientX - ox;
      // floating origin: dragging past full lock drags the origin along, so reversing reacts instantly
      if (dx > R) { ox = e.clientX - R; dx = R; } else if (dx < -R) { ox = e.clientX + R; dx = -R; }
      const r = pad.getBoundingClientRect();
      knobBase.style.left = `${ox - r.left}px`;
      setKnob(dx);
      this.cb.swipe(dx / R);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((n) => pad.addEventListener(n, (e) => { if (e.pointerId === pid) release(); }));
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    this.releasePad = release;
  }

  /** Visualise the current steering input on the little wheel (touch modes). */
  setSteerViz(v) {
    const deg = Math.round(v * 90);
    if (deg !== this.lastWheel) { this.lastWheel = deg; this.el.wheel.style.transform = `rotate(${deg}deg)`; }
  }

  /** Tyre / damage / aids widget. */
  updateCar(car, plan, showWear, drsEnabled = false) {
    const e = this.el, ty = car.tyres, c = COMPOUNDS[ty.compound];
    if (this.cache.get(e.tyCmp) !== ty.compound) { this.cache.set(e.tyCmp, ty.compound); e.tyCmp.className = `cmp c-${ty.compound}`; e.tyCmp.textContent = c.short; }
    const axle = (el, w, T) => {
      const pct = Math.round(w * 100);
      this.setText(el.children[1], `${pct}%`);
      const key = `${pct}|${Math.round(T / 3)}`;
      if (this.cache.get(el) === key) return;
      this.cache.set(el, key);
      el.children[0].style.width = `${pct}%`;
      // colour by temperature: blue cold, green in the window, red hot
      const [lo, hi] = c.opt;
      el.children[0].style.background = T < lo - 12 ? '#3d8bff' : T < lo ? '#5fc8ff' : T > hi + 8 ? '#ff3b30' : T > hi ? '#ff9a3c' : '#39e07a';
      el.classList.toggle('worn', w < 0.35);
    };
    axle(e.axF, ty.wearF, ty.tempF); axle(e.axR, ty.wearR, ty.tempR);
    this.setText(e.ttF, `${Math.round(ty.tempF)}°`); this.setText(e.ttR, `${Math.round(ty.tempR)}°`);
    e.tyrebox.classList.toggle('nowear', !showWear);
    if (this.cache.get(e.ppCmp) !== plan) { this.cache.set(e.ppCmp, plan); e.ppCmp.className = `cmp pp-cmp c-${plan}`; e.ppCmp.textContent = COMPOUNDS[plan].short; }
    e.aidTc.classList.toggle('on', car.tcCut > 0.05);
    e.aidAbs.classList.toggle('on', car.absOn > 0.05);
    e.aidTc.classList.toggle('off', !car.assist.tc); e.aidAbs.classList.toggle('off', !car.assist.abs);
    // DRS: hidden off, dim = enabled in the race, green = available here, bright = open
    const drsState = !drsEnabled ? 'off' : car.drs > 0.5 ? 'open' : car.drsAvail ? 'avail' : 'armed';
    if (this.cache.get(e.aidDrs) !== drsState) {
      this.cache.set(e.aidDrs, drsState);
      e.aidDrs.className = `aid aid-drs drs-${drsState}`;
    }
    // damage diagram (F1-game style): green -> yellow -> red, lost parts outlined only
    const dm = car.dmg;
    if (dm) {
      const col = (v, lost) => (lost ? 'lost' : v >= 0.66 ? 'd3' : v >= 0.33 ? 'd2' : v > 0.03 ? 'd1' : 'd0');
      const set = (k, cls) => { const r = e.dmgParts[k]; if (r && this.cache.get(r) !== cls) { this.cache.set(r, cls); r.setAttribute('class', cls); } };
      set('wingL', col(dm.wingL, dm.lost.wingL));
      set('wingR', col(dm.wingR, dm.lost.wingR));
      set('rear', col(dm.rear, dm.lost.rear));
      set('floor', col(dm.floor, false));
      for (let i = 0; i < 4; i++) set('w' + i, dm.punct[i] > 0 ? 'flat' : col(dm.susp[i], dm.lost['wheel' + i]));
    }
  }

  /** Pit stop overlay: null to hide. */
  setPitStop(info) {
    const e = this.el;
    e.pitstop.hidden = !info;
    if (!info) return;
    this.setText(e.psTime, info.t.toFixed(1));
    e.psBar.style.width = `${Math.round((1 - info.t / info.total) * 100)}%`;
    this.setText(e.psInfo, info.text);
  }

  setPortraitBlock(on) { this.el.rotate.hidden = !on; }

  /** Countdown after un-pausing (t seconds left; 0 hides it). */
  setResume(t) {
    const e = this.el.resumeCd;
    e.hidden = !(t > 0);
    if (t > 0) this.setText(e.firstElementChild, String(Math.ceil(t)));
  }

  /** Car setup screen. v: { setup, track, conditions, running, progress, result, autoRace } */
  renderSetup(v) {
    const fmt = (t) => (isFinite(t) ? formatTime(t) : '--');
    this.setText(this.el.suTrack, `${v.trackName} · ${v.conditions}`);
    const rows = Object.entries(SETUP_FIELDS).map(([k, f]) => {
      const val = v.setup[k], frac = (val - f.min) / (f.max - f.min);
      const shown = k === 'brakeBias' ? `${val} %` : k === 'gearing' ? (val > 0 ? `short +${val}` : val < 0 ? `long ${val}` : 'standard') : String(val);
      return `<div class="su-row"><div class="su-lab"><b>${f.label}</b><small>${f.lo} ↔ ${f.hi}</small></div>
        <div class="su-ctl"><button class="btn" data-act="suStep" data-f="${k}" data-v="-1" ${v.running ? 'disabled' : ''}>−</button>
        <div class="su-bar"><i style="width:${Math.round(frac * 100)}%"></i><span>${shown}</span></div>
        <button class="btn" data-act="suStep" data-f="${k}" data-v="1" ${v.running ? 'disabled' : ''}>+</button></div></div>`;
    }).join('');
    let auto;
    if (v.running) {
      const p = v.progress || {};
      const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      auto = `<div class="su-auto running"><b>Testing setups on track…</b><div class="su-prog"><i style="width:${pct}%"></i></div>
        <small>${p.done || 0} test laps · best ${fmt(p.bestTime)}${p.baseTime ? ` (${(p.bestTime - p.baseTime).toFixed(2)} s vs. default)` : ''}</small>
        <button class="btn" data-act="suStop">Stop</button></div>`;
    } else if (v.result) {
      const r = v.result;
      auto = `<div class="su-auto done"><b>Auto setup: ${fmt(r.lap)}</b><small>${(r.baseLap - r.lap).toFixed(2)} s faster than the default setup (${fmt(r.baseLap)}) · ${r.laps} simulated laps · ${r.conditions}</small>
        <button class="btn primary" data-act="suAuto">Run again</button></div>`;
    } else {
      auto = `<div class="su-auto"><b>Auto setup</b><small>Drives simulated laps on this circuit with these conditions and tyres, and keeps the fastest setup (a few seconds).</small>
        <button class="btn primary" data-act="suAuto">Find the best setup</button></div>`;
    }
    this.el.suBody.innerHTML = `${auto}<div class="su-rows">${rows}</div>
      <div class="menu su-actions">
        <button class="btn${v.autoRace ? ' on' : ''}" data-act="suAutoRace" aria-pressed="${v.autoRace}">Auto setup before every race: ${v.autoRace ? 'On' : 'Off'}</button>
        <button class="btn" data-act="suReset" ${v.running ? 'disabled' : ''}>Reset to default</button>
        <button class="btn primary" data-act="suDone">Done</button>
      </div>`;
  }

  /** Career screen: a new driver form, or the hub (driver card, next race, standings, season end, offers). */
  /** HUD: flashbacks left (hidden when there are none: multiplayer, time trial, used up). */
  setFlashbacks(n) {
    if (!this.el.fbBtn) return;
    this.el.fbBtn.hidden = !n;
    this.el.fbN.textContent = String(n);
  }

  /** Results screen: the career weekend (goals, fans, rival duel, milestones), or nothing. */
  showCareerResult(info) {
    const e = this.el.crResult;
    if (!info) { e.hidden = true; e.innerHTML = ''; return; }
    if (info.heat) {
      const h = info.heat;
      e.innerHTML = `<h3>Career weekend</h3><div class="cr-heatres"><b>${h.finished ? `P${h.pos}` : 'OUT'}</b><span>${h.name}: <b>+${h.pts}</b> championship points.${h.carry > 0.03 ? ` The car took ${Math.round(h.carry * 100)} % damage.` : ''}</span><span>Next: ${h.next}. Your crew has time for one job.</span></div>`;
      e.hidden = false; return;
    }
    const goals = (info.goals || []).map((g) => `<li class="${g.ok ? 'ok' : 'no'}${g.main ? ' main' : ''}"><i>${g.ok ? '✓' : '✕'}</i>${g.text}</li>`).join('');
    const badges = (info.badges || []).map((b) => `<span class="cr-badge new">★ ${b}</span>`).join('');
    e.innerHTML = `<h3>Career weekend</h3><ul class="cr-goals">${goals}</ul>
      <div class="cr-res-row"><span>Reputation <b>${info.delta >= 0 ? '+' : ''}${info.delta}</b></span><span>Fans <b>+${(info.fans || 0).toLocaleString('en')}</b></span>${info.rival ? `<span>vs ${info.rival} <b>${info.h2h.me} : ${info.h2h.them}</b></span>` : ''}</div>
      ${badges ? `<div class="cr-badges">${badges}</div>` : ''}
      ${info.money ? `<div class="cr-ledger">${info.money.lines.map((l) => `<div><span>${l.text}</span><b class="${l.amount < 0 ? 'neg' : 'pos'}">${l.amount >= 0 ? '+' : ''}${fmtK(l.amount)}</b></div>`).join('')}${info.money.season ? `<div><span>Championship prize</span><b class="pos">+${fmtK(info.money.season)}</b></div>` : ''}<div class="sum"><span>Team budget</span><b>${info.money.total >= 0 ? '+' : ''}${fmtK(info.money.total + (info.money.season || 0))}</b></div></div>` : ''}
      <p class="cr-res-note">New messages in your career inbox.</p>`;
    e.hidden = false;
  }

  renderCareer(v) {
    this.lastCareer = v;
    const W = { dry: 'Dry', dynamic: 'Changeable', rain: 'Rain' };
    if (!v) {
      this.el.crBody.innerHTML = `<div class="cw-new"><small>NEW CAREER</small><h3>Your team.<br>Your name on the car.</h3>
        <ol class="cw-ladder"><li><b>Karts</b></li><li><b>Junior</b></li><li><b>Formula 2</b></li><li><b>Grand Prix</b></li></ol>
        <p>Every weekend is a set of short races: <b>two laps</b>, then a stop at your garage. Pick one job for the crew, choose your tyres and go again. Finish the season in the top three to move up.</p>
        <div class="cr-form"><label>Driver name<input class="cr-name lb-name" maxlength="16" placeholder="Your name"></label>
        <label>Race number<input class="cr-num" type="number" min="2" max="99" value="21"></label></div></div>
        <div class="cw-bar"><button class="btn" data-act="crBack">Back</button><button class="btn primary" data-act="crStart">Start career</button></div>`;
      return;
    }
    const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const fans = v.fans != null ? (v.fans >= 10000 ? `${Math.round(v.fans / 1000)}k` : v.fans.toLocaleString('en')) : 0;
    const card = `<header class="cw-head" style="--tc:${v.team.color}"><div class="cw-num">${v.num}</div>
        <div class="cw-who"><b>${esc(v.name)}</b><span>${v.team.name} · ${v.seriesShort} · season ${v.year}</span></div>
        <dl><div><dt>Budget</dt><dd class="${v.hq.money < 0 ? 'neg' : ''}">${v.hq.moneyText}</dd></div><div><dt>Reputation</dt><dd>${v.rep}</dd></div><div><dt>Fans</dt><dd>${fans}</dd></div></dl></header>`;
    const stats = `<div class="cw-stats">${[['Races', v.races], ['Wins', v.wins], ['Podiums', v.podiums], ['Titles', v.titles]].map(([k, n]) => `<div><b>${n}</b><span>${k}</span></div>`).join('')}</div>`;
    const last = v.last ? `<p class="cr-last">Last race: <b>P${v.last.pos > 8 ? '—' : v.last.pos}</b> (target P${v.last.goal}) · reputation ${v.last.delta >= 0 ? '+' : ''}${v.last.delta}${v.last.fans ? ` · +${v.last.fans.toLocaleString('en')} fans` : ''}${v.last.money != null ? ` · <b class="${v.last.money < 0 ? 'neg' : 'pos'}">${v.last.money >= 0 ? '+' : ''}${fmtK(v.last.money)}</b>` : ''}</p>` : '';
    // team HQ: car development, sponsors, money
    const hq = v.hq;
    // garage + design office (parts.js): per part type the fitted part, spares, the project, a design form
    const P = hq.parts, ds = this.crDesign || (this.crDesign = { type: null, focus: 'balanced', budget: 'standard', spec: 'downforce' });
    const bar = (val, cls = '') => `<div class="cr-bar2 ${cls}"><i style="width:${Math.max(0, Math.min(100, val))}%"></i></div>`;
    const partRow = (p) => `<div class="cr-pt${p.fitted ? ' fit' : ''}"><b>${esc(p.name)}${p.spec ? ` <small>${p.spec}</small>` : ''}</b>
        <span>rating ${p.rating}</span>${bar(p.rating)}<span>condition ${p.cond} %</span>${bar(p.cond, p.cond < 45 ? 'bad' : p.cond < 70 ? 'warn' : '')}<span>reliability ${p.rel} %</span>
        <div class="cr-pt-act">${p.fitted ? '<em>fitted</em>' : `<button class="btn small" data-act="crFit" data-v="${p.id}">Fit</button><button class="btn small" data-act="crScrap" data-v="${p.id}">Sell</button>`}${p.repair ? `<button class="btn small" data-act="crRepair" data-v="${p.id}">Rebuild ${p.repair}</button>` : ''}</div></div>`;
    const form = (t) => {
      const f = t.designs.find((x) => x.focus === ds.focus), pv = f.budgets.find((x) => x.budget === ds.budget);
      const chip = (k, id, label) => `<button class="${ds[k] === id ? 'on' : ''}" data-act="crDsel" data-k="${k}" data-v="${id}">${label}</button>`;
      return `<div class="cr-dform"><div class="seg">${t.designs.map((x) => chip('focus', x.focus, x.focusName)).join('')}</div>
        <div class="seg">${f.budgets.map((b) => chip('budget', b.budget, `${b.name} ${b.priceText}`)).join('')}</div>
        ${t.id === 'aero' ? `<div class="seg">${P.specs.map((s) => chip('spec', s.id, s.name)).join('')}</div>` : ''}
        <p>Expected rating <b>${pv.lo}-${pv.hi}</b> · reliability <b>${pv.rel} %</b> · ready after <b>${pv.races}</b> race${pv.races > 1 ? 's' : ''}</p>
        <button class="btn primary small" data-act="crDesign" data-v="${t.id}" ${hq.money < pv.price ? 'disabled' : ''}>Start design · ${pv.priceText}</button></div>`;
    };
    const sp = (s, offer) => `<div class="cr-sp${offer && s.locked ? ' locked' : ''}"><b>${esc(s.name)}</b><span>${s.perRaceText} per race · ${s.bonusText} bonus: ${esc(s.goal)}</span>${offer ? (s.locked ? `<em>needs reputation ${s.rep}</em>` : `<button class="btn small" data-act="crSponsor" data-v="${s.id}" ${hq.sponsors.length >= hq.slots ? 'disabled' : ''}>Sign</button>`) : `<em>earned ${fmtK(s.earned)}</em>`}</div>`;
    const sponsors = `<div class="cr-sponsors"><small>SPONSORS ${hq.sponsors.length}/${hq.slots}</small>${hq.sponsors.map((s) => sp(s, false)).join('') || '<p class="cr-none">No sponsor on the car yet.</p>'}${hq.offers.length && hq.sponsors.length < hq.slots ? `<small>OFFERS</small>${hq.offers.map((s) => sp(s, true)).join('')}` : ''}</div>`;
    const ledger = hq.ledger.length ? `<div class="cr-ledger">${hq.ledger.map((l) => `<div><span>${esc(l.text)}</span><b class="${l.amount < 0 ? 'neg' : 'pos'}">${l.amountText}</b></div>`).join('')}</div>` : '';

    const chapter = v.chapter ? `<div class="cr-chapter"><b>${v.chapter.title}</b><span>${v.chapter.text}</span></div>` : '';
    const rv = v.rival;
    const rival = rv ? `<div class="cr-rival" style="--tc:${rv.team.color}"><small>YOUR RIVAL</small><b>${esc(rv.name)}</b><span>#${rv.num} · ${rv.team.name}${rv.pos ? ` · P${rv.pos} in the championship (${rv.pts} pts)` : ''}</span><em>${rv.h2h.me} : ${rv.h2h.them}<small>head to head</small></em></div>` : '';
    const ICON = { boss: 'TEAM', eng: 'RADIO', rival: 'RIVAL', press: 'PRESS', fans: 'FANS', sponsor: 'SPONSOR' };
    const inbox = v.inbox && v.inbox.length ? `<h3>Inbox${v.unread ? ` <small class="cr-unread">${v.unread} new</small>` : ''}</h3><div class="cr-inbox">${v.inbox.map((m) => `<div class="cr-msg k-${m.kind}${m.unread ? ' unread' : ''}"><small>${ICON[m.kind] || ''} · ${esc(m.from)}</small><b>${esc(m.title)}</b><span>${esc(m.text)}</span></div>`).join('')}</div>` : '';
    const badges = v.badges && v.badges.length ? `<h3>Milestones</h3><div class="cr-badges">${v.badges.map((b) => `<span class="cr-badge">★ ${b}</span>`).join('')}</div>` : '';
    const plan = v.plan;
    const wk = v.weekend;
    const goals = plan ? `<section class="cw-sec"><h3>Goals for the final</h3>${plan.event ? `<div class="cr-event"><small>WEEKEND EVENT</small><b>${plan.event.title}</b><span>${plan.event.text}</span></div>` : ''}
      <ul class="cr-goals pre">${plan.goals.map((g, k) => `<li class="${k ? '' : 'main'}"><i>${k ? '◇' : '◆'}</i>${esc(g)}</li>`).join('')}</ul></section>` : '';
    const brief = plan && plan.brief ? `<p class="cr-brief"><small>${esc(v.engineer)} on the radio</small>“${esc(plan.brief)}”</p>` : '';
    const cal = `<div class="cr-cal">${v.calendar.map((r, k) => `<div class="${r.done ? 'done' : k === v.round ? 'next' : ''}"><small>R${k + 1}</small><b>${r.track}</b><span>${W[r.weather] || r.weather}</span>${r.podium ? `<em>${r.podium[0]}</em>` : ''}</div>`).join('')}</div>`;
    const table = `<table class="res-table cr-table"><thead><tr><th>Pos</th><th>Driver</th><th>Wins</th><th>Pts</th></tr></thead><tbody>${v.drivers.map((d, k) => `<tr class="${d.player ? 'me' : ''}"><td>${k + 1}</td><td class="c-drv"><i style="background:${d.color}"></i>${d.code} <span>${esc(d.name)}</span></td><td>${d.wins}</td><td>${d.pts}</td></tr>`).join('') || '<tr><td colspan="4">No races yet</td></tr>'}</tbody></table>`;
    let main;
    if (!v.done) {
      const line = `<ol class="cw-line">${wk.heats.map((h) => `<li class="${h.done ? 'done' : h.now ? 'now' : ''}"><small>${h.done ? `${h.pos} · +${h.pts} pts` : `${wk.laps} laps`}</small><b>${h.name}</b><span>${h.text}</span></li>`).join('')}</ol>`;
      const lastHeat = wk.last ? `<div class="cw-last">${wk.last.rows.map((r) => `<span class="${r.me ? 'me' : ''}" style="--tc:${r.color}"><i>${r.pos}</i>${r.code}<em>+${r.pts}</em></span>`).join('')}</div>` : '';
      const JI = { repair: '<path d="M21 6.5a5 5 0 0 1-6.6 5L7 19a2.1 2.1 0 0 1-3-3l7.5-7.4a5 5 0 0 1 6-6.6l-3 3 .5 2.5 2.5.5z"/>', engine: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', setup: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>' };
      const jobs = wk.heat ? `<section class="cw-sec"><h3>One job for the crew${wk.carry > 3 ? ` <em>car damage ${wk.carry} %</em>` : ''}</h3><div class="cw-jobs">${wk.jobs.map((j) => `<button data-act="crPick" data-k="job" data-v="${j.id}" class="${wk.job === j.id ? 'on' : ''}" aria-pressed="${wk.job === j.id}" ${j.off ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${JI[j.id]}</svg><b>${j.name}</b><span>${j.off ? 'No damage to repair' : j.text}</span></button>`).join('')}</div></section>` : '';
      const tyres = `<section class="cw-sec"><h3>Tyres</h3><div class="cw-tyres">${wk.tyres.map((t) => `<button data-act="crPick" data-k="tyre" data-v="${t.id}" class="${wk.tyre === t.id ? 'on' : ''}" aria-pressed="${wk.tyre === t.id}" style="--c:${t.color}"><i></i><b>${t.label}</b><span>${t.text}</span></button>`).join('')}</div></section>`;
      main = `${line}${lastHeat}${jobs}${tyres}`;
      this.crBar = `<div class="cw-bar"><button class="btn" data-act="crBack">Main menu</button><span>Grid <b>P${wk.slot}</b> · flashbacks <b>${wk.flashbacks}/${wk.flashMax}</b></span><button class="btn primary" data-act="crRace">Start ${wk.name.toLowerCase()}</button></div>`;
    } else {
      const me = v.drivers.findIndex((d) => d.player) + 1;
      main = `<div class="cr-next cr-end"><small>SEASON ${v.year} COMPLETE</small><b>Championship P${me}${me === 1 ? ' — CHAMPION' : ''}</b><span>${hq.license ? `Licence for ${hq.nextSeries}!` : hq.nextSeries ? 'Finish top 3 for the licence to move up.' : 'Top of the sport.'}</span></div>${last}
        <h3>Offers for season ${v.year + 1}</h3>
        <div class="cr-offers">${hq.nextSeries ? `<button class="cr-offer" data-act="crSeason" data-v="up" ${hq.moveUp.ok ? '' : 'disabled'}><b>Move up: ${hq.nextSeries}</b><span>${hq.moveUp.ok ? `entry fee ${fmtK(hq.moveUp.fee)} · a new car to develop` : hq.moveUp.why}</span><em>Go</em></button>` : ''}<button class="cr-offer" data-act="crSeason" data-v="stay"><b>Another season in ${v.seriesShort}</b><span>keep the car and its development</span><em>Stay</em></button></div>`;
      this.crBar = '<div class="cw-bar"><button class="btn" data-act="crBack">Main menu</button></div>';
    }
    const hist = v.history.length ? `<h3>History</h3><div class="cr-hist">${v.history.map((h) => `<div><small>S${h.year}</small> ${h.series} · ${h.team} · <b>P${h.pos}</b> (${h.pts} pts)</div>`).join('')}</div>` : '';

    // ---- tabs: overview, car, HQ, sponsors, season, inbox
    const tab = this.crTab || 'home';
    const tabs = [['home', 'Weekend'], ['car', 'Car'], ['hq', 'HQ'], ['spons', 'Sponsors'], ['season', 'Season'], ['inbox', `Inbox${v.unread ? ` <i class="cr-dot">${v.unread}</i>` : ''}`]];
    const tabBar = `<nav class="cr-tabs" role="tablist">${tabs.map(([id, label]) => `<button role="tab" data-act="crTab" data-v="${id}" class="${tab === id ? 'on' : ''}" aria-selected="${tab === id}">${label}</button>`).join('')}</nav>`;

    // car view: a top-down drawing of the car / kart, tap a part to see it (car diagram + part panel)
    const selPart = this.crPart || 'engine';
    const typeOf = (id) => P.types.find((t) => t.id === id);
    const fittedOf = (id) => (typeOf(id).parts.find((p) => p.fitted) || { rating: 0, cond: 100 });
    const spot = (id, x, y, label, anchor = 'middle') => {
      const f = fittedOf(id), cls = f.cond < 45 ? 'bad' : f.cond < 70 ? 'warn' : 'ok';
      const t = typeOf(id);
      return `<g class="cr-spot ${cls}${selPart === id ? ' sel' : ''}${t.project ? ' busy' : ''}" data-act="crPart" data-v="${id}" tabindex="0" role="button">
        <circle cx="${x}" cy="${y}" r="17"></circle><text x="${x}" y="${y + 5}" text-anchor="middle" class="r">${f.rating}</text>
        <text x="${anchor === 'start' ? x + 24 : anchor === 'end' ? x - 24 : x}" y="${anchor === 'middle' ? y - 24 : y + 5}" text-anchor="${anchor}" class="l">${label}</text></g>`;
    };
    const kart = v.vehicle === 'kart', tc = v.team.color;
    const body = kart
      ? `<rect x="118" y="40" width="24" height="230" rx="10" class="frame"/><rect x="70" y="250" width="120" height="16" rx="6" class="dark"/>
         <path d="M92 40 Q130 10 168 40 L160 70 L100 70 Z" fill="${tc}"/><rect x="62" y="120" width="22" height="80" rx="10" fill="${tc}"/><rect x="176" y="120" width="22" height="80" rx="10" fill="${tc}"/>
         <rect x="104" y="150" width="52" height="56" rx="10" class="dark"/><circle cx="130" cy="120" r="14" fill="${tc}" stroke="#fff" stroke-width="2"/>
         ${[[58, 70, 22, 38], [180, 70, 22, 38], [48, 215, 30, 44], [182, 215, 30, 44]].map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" class="tyre"/>`).join('')}`
      : `<path d="M110 20 L150 20 L156 80 L172 120 L176 230 L160 280 L100 280 L84 230 L88 120 L104 80 Z" fill="${tc}"/>
         <rect x="60" y="18" width="140" height="14" rx="4" class="dark"/><rect x="74" y="266" width="112" height="18" rx="4" class="dark"/>
         <ellipse cx="130" cy="150" rx="16" ry="26" class="dark"/><circle cx="130" cy="148" r="10" fill="#fff"/>
         ${[[52, 60, 26, 48], [182, 60, 26, 48], [46, 205, 32, 56], [182, 205, 32, 56]].map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" class="tyre"/>`).join('')}`;
    const carSvg = `<svg class="cr-carsvg" viewBox="-60 0 380 300" role="img" aria-label="${kart ? 'Kart' : 'Car'} from above">${body}
      ${spot('aero', 130, kart ? 50 : 30, 'Aero')}${spot('engine', 130, kart ? 230 : 210, 'Engine', 'end')}${spot('suspension', kart ? 73 : 68, 90, 'Suspension', 'end')}${spot('brakes', kart ? 197 : 198, 236, 'Brakes', 'start')}</svg>`;
    const st = typeOf(selPart);
    const partPanel = `<div class="cr-partpanel"><div class="cr-part-h"><b>${st.name}</b><small>${st.what}</small></div>
      ${st.parts.map(partRow).join('')}
      ${st.project ? `<div class="cr-proj">In the design office: ${st.project.focus} / ${st.project.budget}, rating ${st.project.lo}-${st.project.hi}, ready in <b>${st.project.racesLeft}</b> race${st.project.racesLeft > 1 ? 's' : ''}</div>`
        : ds.type === st.id ? form(st) : `<button class="btn small" data-act="crDsel" data-k="type" data-v="${st.id}" ${P.busy ? 'disabled title="The design office is full"' : ''}>Design new ${st.name.toLowerCase()}</button>`}</div>`;
    const carTab = `${P.advice ? `<p class="cr-advice">Next: <b>${esc(P.advice.track)}</b> rewards <b>${P.advice.aero}</b> aero.</p>` : ''}<div class="cr-carview">${carSvg}${partPanel}</div>`;

    // HQ map: the team's grounds from above, tap a building
    const selB = this.crBld || 'design';
    const LAYOUT = { design: [30, 40, 120, 70], tunnel: [180, 30, 150, 50], factory: [30, 150, 150, 80], workshop: [210, 120, 120, 60], commercial: [210, 210, 120, 50] };
    const bShape = (b) => {
      const [x, y, w, h] = LAYOUT[b.id];
      const lv = b.level, cls = `${lv ? 'built' : 'plot'}${b.building ? ' crane' : ''}${selB === b.id ? ' sel' : ''}`;
      return `<g class="cr-bldg ${cls}" data-act="crBldSel" data-v="${b.id}" tabindex="0" role="button">
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" style="--lv:${lv / b.max}"></rect>
        ${lv ? Array.from({ length: lv }, (_, k) => `<rect x="${x + 8 + k * 14}" y="${y + 8}" width="10" height="10" class="pip"/>`).join('') : ''}
        <text x="${x + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle">${b.name}</text>
        ${b.building ? `<text x="${x + w / 2}" y="${y + h - 8}" text-anchor="middle" class="sm">building · ${b.building}</text>` : !lv ? `<text x="${x + w / 2}" y="${y + h - 8}" text-anchor="middle" class="sm">empty plot</text>` : ''}</g>`;
    };
    const mapSvg = `<svg class="cr-hqmap" viewBox="0 0 360 290" role="img" aria-label="Team headquarters">
      <rect x="0" y="0" width="360" height="290" class="ground"/><path d="M0 120 L360 105 M190 0 L195 290" class="road"/>
      <rect x="10" y="250" width="160" height="30" class="park"/><text x="90" y="270" text-anchor="middle" class="sm">${esc(v.team.name)}</text>
      ${hq.buildings.map(bShape).join('')}</svg>`;
    const sb = hq.buildings.find((b) => b.id === selB);
    const bldPanel = `<div class="cr-bld cr-bldpanel"><b>${sb.name}</b><small>${sb.what}</small>
      <div class="cr-lv">${Array.from({ length: sb.max }, (_, k) => `<i class="${k < sb.level ? 'on' : ''}"></i>`).join('')}</div><span>Now: ${sb.effect}</span>
      ${sb.next ? `<span>Level ${sb.level + 1}: ${sb.next.effect} · ${sb.next.races} race${sb.next.races > 1 ? 's' : ''} to build</span>` : ''}
      ${sb.building ? `<em>under construction: ${sb.building} race${sb.building > 1 ? 's' : ''}</em>` : sb.next ? `<button class="btn primary small" data-act="crBuild" data-v="${sb.id}" ${hq.builders || hq.money < sb.next.price ? 'disabled' : ''}>Build level ${sb.level + 1} · ${sb.next.priceText}</button>${hq.builders ? '<small>The builders are busy elsewhere.</small>' : ''}` : '<em>fully built</em>'}</div>`;
    const hqTab = `<p class="cr-advice">HQ running costs <b>${hq.running}</b> a race · race costs <b>${hq.raceCost}</b> · a win pays <b>${hq.prizeWin}</b></p><div class="cr-hqview">${mapSvg}${bldPanel}</div><h3>Ledger</h3>${ledger || '<p class="cr-none">Nothing booked yet.</p>'}`;

    // "what now?": the few things worth doing before the next race, each with a button to the right tab
    const todo = [];
    if (!v.done) {
      const free = hq.sponsors.length < hq.slots && hq.offers.some((o) => !o.locked);
      if (free) todo.push(['spons', 'Sign a sponsor', 'They pay every race, more when you hit their goal.']);
      const worn = P.types.map((t) => t.parts.find((p) => p.fitted)).filter((p) => p && p.cond < 50);
      if (worn.length) todo.push(['car', `Rebuild your ${worn.map((p) => p.name.split(' ')[0].toLowerCase()).join(' and ')}`, 'Worn parts lose speed and can fail in the race.']);
      const cheapest = Math.min(...P.types.flatMap((t) => t.designs.flatMap((f) => f.budgets.map((b) => b.price))));
      if (!P.types.some((t) => t.project) && hq.money >= cheapest) todo.push(['car', 'Design a new part', 'Tap a part on the car: a better one arrives after a race or two.']);
      if (hq.money >= 35 && !hq.builders && hq.buildings.every((b) => !b.level)) todo.push(['hq', 'Build your first facility', 'The commercial office pays for itself: sponsors pay more.']);
    }
    const nextSteps = todo.length ? `<div class="cr-todo"><small>WHAT NOW?</small>${todo.slice(0, 3).map(([tab, t, why], k) => `<button class="cr-todo-i" data-act="crTab" data-v="${tab}"><i>${k + 1}</i><b>${t}</b><span>${why}</span></button>`).join('')}</div>` : '';
    const panes = {
      home: `${main}${goals}${brief}${wk && wk.heat ? '' : nextSteps}${wk && wk.heat ? '' : last}${rival}`,
      car: carTab,
      hq: hqTab,
      spons: sponsors,
      season: `${chapter}${stats}${cal}${table}${badges}${hist}<button class="btn danger cr-retire" data-act="crRetire">${v.confirmRetire ? 'Really delete this career?' : 'Retire (delete career)'}</button>`,
      inbox: inbox || '<p class="cr-none">No messages.</p>',
    };
    const o = v.outline, wet = wk && wk.weather;
    const poster = !v.done && o ? `<aside class="cw-poster"><svg viewBox="-4 -4 108 108" aria-hidden="true"><path d="${o.d}"/><circle cx="${o.start[0]}" cy="${o.start[1]}" r="3"/></svg><div><small>Round ${v.round + 1} of ${v.rounds} · ${W[wet] || wet}</small><b>${v.next.track}</b><span>${wk.heat ? `Service break, next: ${wk.name}` : `Next: ${wk.name}`}</span></div></aside>` : '';
    this.el.crBody.innerHTML = `${card}${tabBar}<div class="cr-pane">${panes[tab]}</div>${this.crBar}${poster}`;
  }

  /** Skins screen: car paint, driver (helmet, suit) and wheels. v: { skin (null = team livery), team, owner } */
  renderSkin(v) {
    const s = v.skin;
    const cur = s || { color: v.team.color, accent: v.team.accent, pattern: 'team', finish: 'gloss', helmet: v.team.accent, helmetAccent: v.team.color, helmetDesign: 'stripe', suit: v.team.color, rim: '#30343b', rimFinish: 'satin' };
    const seg = (k, list) => `<div class="seg sk-seg">${list.filter((o) => !o.owner || v.owner).map((o) => `<button data-act="skSet" data-k="${k}" data-v="${o.id}" class="${cur[k] === o.id ? 'on' : ''}" aria-pressed="${cur[k] === o.id}">${o.label}</button>`).join('')}</div>`;
    const col = (k, label) => `<label class="sk-col"><input type="color" data-skin-color="${k}" value="${cur[k]}"><span>${label}</span></label>`;
    const tile = (id, name, a, b, on) => `<button class="sk-tile${on ? ' on' : ''}" data-act="skSet" data-k="preset" data-v="${id}"><i style="background:linear-gradient(135deg, ${a} 55%, ${b} 55%)"></i><span>${name}</span></button>`;
    const presets = [tile('team', 'Team', v.team.color, v.team.accent, !s)]
      .concat(SKIN_PRESETS.map((p) => tile(p.id, p.name, p.color, p.accent, s && s.color === p.color && s.accent === p.accent && s.pattern === p.pattern)))
      .concat(v.owner ? [tile('signature', '★ Signature', '#14101f', '#ffcf3a', s && s.pattern === 'signature')] : []);
    const pv = (id, label) => `<button data-act="skPreview" data-v="${id}" class="${v.vehicle === id ? 'on' : ''}" aria-pressed="${v.vehicle === id}">${label}</button>`;
    this.el.skBody.innerHTML = `<div class="sk-lab">Preview</div><div class="seg sk-seg">${pv('formula', 'Formula car')}${pv('kart', 'Kart')}</div>
      <div class="sk-tiles">${presets.join('')}</div>
      <h3>Car</h3><div class="sk-row">${col('color', 'Main')}${col('accent', 'Accent')}</div>
      <div class="sk-lab">Pattern</div>${seg('pattern', SKIN_PATTERNS)}<div class="sk-lab">Paint</div>${seg('finish', SKIN_FINISHES)}
      <h3>Driver</h3><div class="sk-row">${col('helmet', 'Helmet')}${col('helmetAccent', 'Helmet stripe')}${col('suit', 'Race suit')}</div>
      <div class="sk-lab">Helmet design</div>${seg('helmetDesign', HELMET_DESIGNS)}
      <h3>Wheels</h3><div class="sk-row">${col('rim', 'Rims')}</div>${seg('rimFinish', RIM_FINISHES)}
      <p class="sk-note">Tyre sidewalls keep the compound colours (they tell everybody which tyre you are on). Other players see your skin in multiplayer.</p>
      <div class="menu"><button class="btn primary" data-act="skDone">Done</button></div>`;
    // colour pickers: the car repaints when a colour is chosen (not on every drag step)
    this.el.skBody.onchange = (e) => { const k = e.target.dataset && e.target.dataset.skinColor; if (k) this.cb.skin('set', { k, v: e.target.value }); };
  }

  /** Qualifying screen: AI laps in progress, then the grid. */
  renderQuali(v) {
    if (v.running) { this.el.qBody.innerHTML = `<p class="lb-wait">Your best lap: <b>${isFinite(v.myTime) ? formatTime(v.myTime) : 'no valid lap'}</b></p><p class="lb-wait">The other drivers are qualifying… ${v.done}/${v.total}</p>`; return; }
    const rows = v.grid.map((g, k) => `<div class="lb-player${g.me ? ' me' : ''}"><b>P${k + 1}</b><i style="background:${g.color}"></i><span>${g.code} ${g.name}</span><small>${isFinite(g.time) ? formatTime(g.time) : 'no time'}${k && isFinite(g.time) ? ` · +${(g.time - v.grid[0].time).toFixed(3)}` : k ? '' : ' · POLE'}</small></div>`).join('');
    this.el.qBody.innerHTML = `<div class="lb-players">${rows}</div><div class="menu"><button class="btn primary" data-act="qStart">Start the race from P${v.myPos}</button></div>`;
  }

  /** Championship: mini table on the title screen, full table on the results screen. */
  renderChamp(v) {
    const name = (d) => `<i style="background:${d.color}"></i><b>${d.code}</b> ${d.name}`;
    if (!v) { this.el.champMini.innerHTML = '<small>A season over every circuit. Points 25-18-15-12-10-8-6-4-2-1.</small>'; this.el.champTable.hidden = true; return; }
    const top = v.drivers.slice(0, 5).map((d, k) => `<div class="ch-row${d.player ? ' me' : ''}"><span>${k + 1}</span>${name(d)}<em>${d.pts}</em></div>`).join('');
    this.el.champMini.innerHTML = v.done
      ? `<b>Season over: ${v.drivers[0].name} is champion</b>${top}<button class="btn" data-act="champNew">New season</button>`
      : `<b>Round ${v.round + 1}/${v.rounds} · ${v.nextTrack}</b>${top}<button class="btn" data-act="champNew">Restart season</button>`;
    const full = v.drivers.map((d, k) => `<tr class="${d.player ? 'me' : ''}"><td>${k + 1}</td><td class="c-drv">${name(d)}</td><td>${d.wins}</td><td>${d.podiums}</td><td class="c-pts">${d.pts}</td></tr>`).join('');
    const teams = v.teams.map((t, k) => `<tr><td>${k + 1}</td><td class="c-drv"><i style="background:${t.color}"></i>${t.name}</td><td class="c-pts">${t.pts}</td></tr>`).join('');
    this.el.champTable.innerHTML = `<h3>Championship after round ${v.round}/${v.rounds}${v.done ? ` · ${v.drivers[0].name} is champion!` : ` · next: ${v.nextTrack}`}</h3>
      <table class="res-table"><thead><tr><th>Pos</th><th>Driver</th><th>Wins</th><th>Podiums</th><th>Pts</th></tr></thead><tbody>${full}</tbody></table>
      <table class="res-table ch-teams"><thead><tr><th>Pos</th><th>Team</th><th>Pts</th></tr></thead><tbody>${teams}</tbody></table>`;
  }

  /** Multiplayer lobby screen. */
  renderLobby(v) {
    const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const name = esc(this.settings.netName || '');
    let html = '';
    if (v.status === 'idle' || v.status === 'closed' || !v.status) {
      html = `
        ${v.error ? `<p class="lb-error">${esc(v.error)}</p>` : ''}
        <div class="field"><label>Your name</label><input class="lb-name" maxlength="16" value="${name}" placeholder="Driver" autocomplete="nickname"></div>
        <div class="lb-row">
          <button class="btn primary" data-act="lbHost">Create room</button>
          <div class="lb-join"><input class="lb-code" maxlength="5" placeholder="CODE" autocapitalize="characters" spellcheck="false"><button class="btn" data-act="lbJoin">Join</button></div>
        </div>
        <p class="hint">The host's title screen decides track, laps, opponents, weather and tyre wear. Your team, driver aids, gearbox and start tyres stay your own. Works over the internet and in the same Wi-Fi; up to 8 drivers, the AI fills the grid.</p>
        <div class="menu"><button class="btn" data-act="lbClose">Back</button></div>`;
    } else if (v.status === 'connecting') {
      html = `<p class="lb-wait">Connecting${v.code ? ` to room <b>${esc(v.code)}</b>` : ''}…</p><div class="menu"><button class="btn" data-act="lbLeave">Cancel</button></div>`;
    } else {
      const s = v.settings || {};
      const rows = v.players.map((p) => {
        const team = TEAMS.find((t) => t.id === p.teamId) || TEAMS[0];
        return `<div class="lb-player${p.id === v.localId ? ' me' : ''}${p.left ? ' left' : ''}"><i style="background:${team.color}"></i><b>${esc(p.code)}</b><span>${esc(p.name)}</span><small>${esc(team.name)}${p.host ? ' · host' : ''}${p.ping != null ? ` · ${p.ping} ms` : ''}${p.left ? ' · left' : ''}</small></div>`;
      }).join('');
      html = `
        <div class="lb-code-big"><small>Room code</small><b>${esc(v.code)}</b><button class="btn" data-act="lbCopy" data-v="${esc(v.code)}">Copy</button></div>
        <div class="lb-settings">${esc(v.trackName)} · ${s.laps} laps · ${esc(s.difficulty)} AI · weather ${esc(s.weather)} · wear ${esc(s.wear)}</div>
        <div class="lb-players">${rows}</div>
        <div class="menu">
          ${v.isHost ? `<button class="btn primary" data-act="lbStart">Start race (${v.players.length} driver${v.players.length === 1 ? '' : 's'})</button>` : '<p class="lb-wait">Waiting for the host to start…</p>'}
          <button class="btn" data-act="lbClose">Change my settings</button>
          <button class="btn danger" data-act="lbLeave">Leave room</button>
        </div>`;
    }
    this.el.lbBody.innerHTML = html;
  }

  /** Pit-stop menu: tyre choice, repairs, box call. */
  renderPitMenu(d) {
    const chip = (id) => `<span class="cmp c-${id}">${COMPOUNDS[id].short}</span>`;
    const laps = (n) => (!isFinite(n) ? 'no wear' : `≈ ${n < 10 ? n.toFixed(1) : Math.round(n)} laps`);
    const tyres = d.tyres.map((t) => `<button class="pm-tyre" data-act="pmTyre" data-v="${t.id}" aria-pressed="${d.plan === t.id}">${chip(t.id)}<b>${t.label}</b><small>${laps(t.laps)}${t.rec ? ' · <em>recommended</em>' : ''}${t.current ? ' · on car' : ''}</small></button>`).join('');
    const fix = (key, label, dmg, secs, on) => {
      const ok = dmg < 0.05;
      return `<button class="pm-fix" data-act="pmFix" data-v="${key}" aria-pressed="${on && !ok}" ${ok ? 'disabled' : ''}><b>${label}</b><small>${ok ? 'no damage' : `${Math.round(dmg * 100)} % damaged · ${on ? `+${secs.toFixed(1)} s` : 'leave as is'}`}</small></button>`;
    };
    this.el.pmBody.innerHTML = `${d.autopilot ? '<div class="pm-auto"><b>AUTOPILOT</b> your car drives itself while this menu is open</div>' : ''}
      <div class="pm-h">Tyres for the next stop <small>${d.lapsLeft} lap${d.lapsLeft === 1 ? '' : 's'} to go · track ${Math.round(d.wet * 100)} % wet</small></div>
      <div class="pm-tyres">${tyres}</div>
      <div class="pm-h">Repairs</div>
      <div class="pm-fixes">${fix('wing', 'Front wing', d.wing, d.wingTime, d.fixWing)}${fix('rear', 'Rear wing', d.rear, d.rearTime, d.fixRear)}</div>
      <div class="pm-note">${d.punct ? 'Punctured tyres are changed in any case. ' : ''}Stationary time ≈ <b>${d.stopTime.toFixed(1)} s</b></div>
      <button class="pm-box" data-act="pmBox" aria-pressed="${d.box}"><b>${d.box ? 'BOX THIS LAP' : 'Box this lap'}</b><small>${d.box ? 'the pit wall calls you in at the pit entry' : 'tap to get the call (or just drive into the pit lane)'}</small></button>`;
  }

  /** Controller panel: connected device, current mapping, assignment in progress. */
  /** Pre-race weather forecast card: { track, rows: [[when, 'rain'|'dry'|'wet', text]], tip } or null. */
  showForecast(v) {
    let box = this.root.querySelector('.forecast');
    if (!v) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.className = 'forecast panel'; box.setAttribute('role', 'dialog'); this.root.appendChild(box); }
    const ico = { rain: '🌧', dry: '☀', wet: '💧' };
    box.innerHTML = `<h3>Weather forecast${v.track ? ` · ${v.track}` : ''}</h3>
      <ol>${v.rows.map(([w, k, t]) => `<li class="fc-${k}"><em>${w}</em><i>${ico[k] || ''}</i><span>${t}</span></li>`).join('')}</ol>
      <p class="fc-tip">${v.tip}</p>
      <button class="btn primary" data-act="fcGo">Got it, to the grid ▶</button>`;
    const go = box.querySelector('button');
    setTimeout(() => go && go.focus(), 50);
  }

  /** Keyboard bindings table in the options: { binds: {action: [code, code]}, capturing: 'action:slot' }. */
  setKeyBinds({ binds, capturing }) {
    const box = this.root.querySelector('.keybinds');
    if (!box) return;
    const NAMES = { up: 'Throttle', down: 'Brake', left: 'Steer left', right: 'Steer right', hand: 'Handbrake', shiftUp: 'Shift up', shiftDown: 'Shift down' };
    const nice = (c) => (!c ? '—' : c.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow(.*)/, (m, d) => ({ Up: '↑', Down: '↓', Left: '←', Right: '→' }[d])));
    box.innerHTML = Object.keys(NAMES).map((a) => `<div class="field"><label>${NAMES[a]}</label><div class="seg">${[0, 1].map((i) => {
      const cap = capturing === `${a}:${i}`;
      return `<button data-act="keyAssign" data-k="${a}" data-slot="${i}" aria-checked="${cap}">${cap ? 'Press a key…' : nice((binds[a] || [])[i])}</button>`;
    }).join('')}</div></div>`).join('') + '<div class="field"><label>Keys</label><div class="seg"><button data-act="keyReset">Reset to default</button></div></div>';
  }

  setPadStatus(st) {
    const e = this.el;
    this.setText(e.padStatus, st.capturing ? `Move the ${st.capturing} now…` : st.id ? st.id.replace(/\s*\(.*$/, '').slice(0, 40) : 'No controller detected (press a button on it)');
    e.padStatus.classList.toggle('busy', !!st.capturing);
    const name = (m, steer) => !m ? '' : steer ? `axis ${m.index + 1}${m.invert ? ' (inverted)' : ''}` : m.kind === 'button' ? `button ${m.index + 1}` : `axis ${m.index + 1}`;
    this.setText(e.padMaps.steer, name(st.map.steer, true));
    this.setText(e.padMaps.throttle, name(st.map.throttle));
    this.setText(e.padMaps.brake, name(st.map.brake));
  }

  setSettings(s) { this.settings = s; this.syncSettings(); }
  /**
   * First-start welcome: what the game is, how to steer on this device, how to drive fast; then the first race.
   * v: { step 0..2, device: 'touch' | 'keys' | 'pad', controls: 'swipe' | 'tilt' | 'buttons', autoGas }
   */
  renderWelcome(v) {
    const dots = v.step > 2 ? '' : `<div class="wc-dots">${[0, 1, 2].map((k) => `<i class="${k === v.step ? 'on' : ''}"></i>`).join('')}</div>`;
    let body = '';
    if (v.step === 0) {
      body = `<p class="wc-lead">Race open-wheel cars and karts against seven opponents, build your own team in the career, or race your friends.</p>
        <ul class="wc-list"><li><b>Quick race</b> gets you on track in one tap.</li><li><b>Career</b>: your own team, from karts to the Grand Prix.</li><li><b>Multiplayer</b>: share a room code with friends.</li></ul>
        <p class="wc-note">First a short tutorial: one guided lap, about two minutes. Then the game is yours.</p>
        <div class="menu"><button class="btn primary" data-act="wcNext">Let's go</button></div>`;
    } else if (v.step === 1) {
      if (v.device === 'touch') {
        const opt = (id, name, text, rec) => `<button class="wc-opt${v.controls === id ? ' on' : ''}" data-act="wcCtl" data-v="${id}"><b>${name}${rec ? ' <small>recommended</small>' : ''}</b><span>${text}</span></button>`;
        body = `<p class="wc-lead">How do you want to steer?</p><div class="wc-opts">
          ${opt('swipe', 'Swipe', 'Thumb on the left half of the screen, slide left / right.', true)}
          ${opt('tilt', 'Tilt', 'Hold the phone like a steering wheel.')}
          ${opt('buttons', 'Buttons', 'Classic ◀ ▶ buttons on the left.')}</div>
          <p class="wc-note"><b>Auto gas is on:</b> the car accelerates by itself. Press <b>BRAKE</b> on the right side to slow down for corners. You can change all of this later in Settings.</p>`;
      } else {
        body = `<p class="wc-lead">${v.device === 'pad' ? 'Controller found: left stick steers, RT is gas, LT is brake.' : 'You drive with the keyboard:'}</p>
          <div class="wc-keys"><div><kbd>↑</kbd><kbd>W</kbd><span>Gas</span></div><div><kbd>↓</kbd><kbd>S</kbd><span>Brake</span></div><div><kbd>←</kbd><kbd>→</kbd><span>Steer</span></div><div><kbd>R</kbd><span>Back on track</span></div><div><kbd>Esc</kbd><span>Pause</span></div></div>
          <p class="wc-note">A controller or steering wheel works too: just plug it in.</p>`;
      }
      body += `<div class="menu"><button class="btn primary" data-act="wcNext">Next</button><button class="btn" data-act="wcBack">Back</button></div>`;
    } else if (v.step === 2) {
      body = `<p class="wc-lead">Three things make you fast:</p>
        <ul class="wc-list big"><li><i class="wc-line g"></i><div><b>Follow the line on the road.</b> Green: full speed. Yellow: lift. <span class="r">Red: brake now.</span></div></li>
          <li><i class="wc-ico">⤵</i><div><b>Brake before the corner</b>, in a straight line, then steer in.</div></li>
          <li><i class="wc-ico">⟲</i><div><b>Off the track or stuck?</b> ${v.device === 'touch' ? 'Tap ⟲' : 'Press R'} and you are back on the road.</div></li></ul>
        <p class="wc-note">Now the tutorial: one lap alone on <b>Rove Park</b>. Do what the instructions at the top say.</p>
        <div class="menu"><button class="btn primary" data-act="wcStart">Start the tutorial</button><button class="btn" data-act="wcBack">Back</button></div>`;
    } else {
      body = `<p class="wc-lead">Tutorial complete. You are ready.</p>
        <ul class="wc-list"><li><b>Play</b>: a race against seven opponents.</li><li><b>Career</b>: your own team, from karts to the Grand Prix.</li><li><b>Multiplayer</b>: race your friends with a room code.</li></ul>
        <div class="menu"><button class="btn primary" data-act="wcFirstRace">My first race</button><button class="btn" data-act="wcMenu">Main menu</button></div>`;
    }
    const skip = v.step <= 2 ? '<button class="wc-skip" data-act="skipTut">Skip tutorial</button>' : '';
    this.el.wcBody.innerHTML = `${dots}${body}${skip}`;
  }

  /** Until the tutorial is done every choice on the hub leads to it. */
  setLocked(on) {
    this.locked = !!on;
    const p = this.root.querySelector('.title-panel');
    if (p) p.classList.toggle('locked', this.locked);
    const q = this.root.querySelector('.hub-quick');
    if (q && this.locked) q.textContent = 'Start with the tutorial: one guided lap';
  }

  /** Title screen: the hub (big choices) or the full custom-race settings. */
  setTitleView(v) {
    this.cb.keyCancel();
    const p = this.root.querySelector('.title-panel');
    p.classList.toggle('hub-mode', v === 'hub');
    p.classList.toggle('custom-mode', v === 'custom');
    p.classList.toggle('pick-mode', v === 'pick');
    p.scrollTop = 0;
  }
  /** Subtitles of the hub tiles: what Quick race will be, where the career stands. */
  setHubInfo({ quick, career }) {
    const q = this.root.querySelector('.hub-quick'), c = this.root.querySelector('.hub-career');
    if (q && quick) q.textContent = quick;
    if (c && career) c.textContent = career;
  }

  syncSettings() {
    const s = this.settings;
    this.el.lapsVal.textContent = s.laps;
    const l2 = this.root.querySelector('.laps-val2'); if (l2) l2.textContent = s.laps;
    this.root.querySelectorAll('[data-team]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.team === s.teamId)));
    this.root.querySelectorAll('[data-seg]').forEach((seg) => {
      const key = seg.dataset.seg;
      const cur = BOOL_KEYS.includes(key) ? (s[key] ? 'on' : 'off') : s[key];
      seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === cur)));
    });
    this.el.sndName.textContent = s.sound ? 'On' : 'Off';
    this.el.musName.textContent = s.music ? 'On' : 'Off';
    this.el.ctlName.textContent = CONTROL_LABEL[s.controls] || 'Swipe';
    this.el.agName.textContent = s.autoGas ? 'On' : 'Off';
    this.el.sensName.textContent = { low: 'Low', normal: 'Normal', high: 'High' }[s.tiltSens] || 'Normal';
    this.el.lineName.textContent = s.line ? 'On' : 'Off';
    this.root.classList.toggle('mode-trial', s.mode === 'trial');
    this.root.classList.toggle('mode-champ', s.mode === 'champ');
    this.root.querySelectorAll('[data-tog]').forEach((b) => b.setAttribute('aria-pressed', String(!!s[b.dataset.tog])));
    this.root.classList.toggle('phys-arcade', s.physics === 'arcade');
    ['tilt', 'swipe', 'buttons'].forEach((m) => this.root.classList.toggle(`ctl-${m}`, s.controls === m));
    this.root.classList.toggle('autogas', !!s.autoGas);
  }

  setRecord(t) { this.el.recVal.textContent = isFinite(t) ? formatTime(t) : '--:--.---'; }

  /** Medal table of the current circuit ([{ id, label, time }], best first). */
  setMedals(list) {
    this.medals = list;
    this.root.querySelector('.medals').innerHTML = list.map((m) => `<span class="medal m-${m.id}" title="${m.label}"><i></i>${formatTime(m.time)}</span>`).join('');
  }
  medalFor(t) { return (this.medals || []).find((m) => t <= m.time) || null; }

  /** Title screen: best time-trial lap + medal. */
  setTrialRecord(t) {
    this.el.trialVal.textContent = isFinite(t) ? formatTime(t) : '--:--.---';
    const m = isFinite(t) ? this.medalFor(t) : null;
    const MEDALS = this.medals || [];
    this.el.trialMedal.className = `trial-medal ${m ? 'medal m-' + m.id : ''}`;
    this.el.trialMedal.innerHTML = m ? `<i></i>${m.label}` : '';
    this.root.querySelectorAll('.medals .medal').forEach((el, i) => el.classList.toggle('won', isFinite(t) && t <= MEDALS[i].time));
  }
  setStats(st) {
    this.el.stats.textContent = st && st.races ? `${st.races} races · ${st.wins} wins · ${st.podiums} podiums` : '';
  }
  /** In-race time-trial box: ghost time + next medal target. */
  setTrial(on, ghostTime, best) {
    this.el.trialbox.hidden = !on;
    if (!on) return;
    this.el.tbGhost.textContent = isFinite(ghostTime) ? formatTime(ghostTime) : 'none yet';
    const next = (this.medals || []).slice().reverse().find((m) => !(best <= m.time));
    this.el.tbNext.className = `tb-next ${next ? 'medal m-' + next.id : ''}`;
    this.el.tbNext.innerHTML = next ? `<i></i>${next.label} ${formatTime(next.time)}` : '<b>ALL MEDALS WON</b>';
  }

  // ------------------------------------------------------------- screens
  show(name) {
    this.cb.keyCancel();
    ['title', 'pause', 'results', 'pitmenu', 'lobby', 'setup', 'quali', 'skin', 'career', 'welcome'].forEach((n) => { this.el[n].hidden = n !== name; });
    this.root.classList.toggle('has-screen', !!name);   // the forecast card waits behind menus
    const target = name && this.el[name];
    if (target) {
      const first = target.querySelector('[data-act="wcNext"], [data-act="wcStart"], [data-act="quick"], [data-act="start"], [data-act="resume"], [data-act="again"], [data-act="pmDone"], [data-act="qStart"], [data-act="suDone"], [data-act="skDone"], [data-act="crRace"], [data-act="crStart"]');
      requestAnimationFrame(() => first && first.focus({ preventScroll: true }));
    } else if (document.activeElement && this.root.contains(document.activeElement)) document.activeElement.blur();
  }
  showHUD(on) {
    this.el.hud.hidden = !on;
    this.el.touch.hidden = !(on && this.touchMode);
    if (!on) { this.banner(''); this.releasePad && this.releasePad(); }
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
    this.setText(e.lapOf, isFinite(d.laps) ? `/${d.laps}` : '');
    // speed sensation overlay above ~230 km/h (and in the slipstream)
    const fx = Math.min(0.55, Math.max(0, (d.speedKmh - 230) / 110) + (d.tow ? 0.12 : 0));
    const fxR = Math.round(fx * 50) / 50;
    if (fxR !== this.lastFx) { this.lastFx = fxR; e.speedfx.style.opacity = String(fxR); e.speedfx.classList.toggle('on', fxR > 0); }
    this.setText(e.timer, formatTime(d.time));
    this.setText(e.last, d.last ? formatTime(d.last) : '--:--.---');
    this.setText(e.best, isFinite(d.best) ? formatTime(d.best) : '--:--.---');
    this.setText(e.speed, String(Math.round(d.speedKmh)));
    this.setText(e.gear, d.gear < 0 ? 'R' : d.gear === 0 ? 'N' : String(d.gear));
    this.setText(e.gapUp, d.ahead ? `▲ ${d.ahead.code}  ${formatGap(-d.ahead.t)}` : '');
    this.setText(e.gapDown, d.behind ? `▼ ${d.behind.code}  ${formatGap(d.behind.t)}` : '');
    e.bPit.hidden = !d.limiter; e.bTow.hidden = !d.tow;
    if (d.wx) {
      const show = d.wx.rain > 0.02 || d.wx.wet > 0.05 || d.wx.mode !== 'dry';
      e.wx.hidden = !show;
      if (show) {
        this.setText(e.wxIco, d.wx.rain > 0.02 ? '☔' : d.wx.wet > 0.3 ? '💧' : '☀');
        this.setText(e.wxText, d.wx.text);
        this.setText(e.wxWet, `track ${Math.round(d.wx.wetHere * 100)} % wet · ${COMPOUNDS[d.wx.tyre] ? COMPOUNDS[d.wx.tyre].label : ''}`);
        e.wx.classList.toggle('bad', d.wx.rain > 0.3 && !d.wx.rainTyre);
      }
    }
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
      this.setText(r.g, o.retired ? 'OUT' : o.inPit ? 'PIT' : i === 0 ? (o.finished ? 'FIN' : 'LEAD') : formatGap(o.gap));
      r.row.classList.toggle('out', !!o.retired);
      if (this.cache.get(r.cmp) !== o.compound) { this.cache.set(r.cmp, o.compound); r.cmp.className = `tcmp cmp c-${o.compound}`; r.cmp.textContent = COMPOUNDS[o.compound].short; }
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
    e.resMsg.textContent = msgs[me.pos] && me.finished ? msgs[me.pos] : (me.finished ? `You finished ${ord(me.pos)} of ${results.length}.` : `Did not finish${me.reason ? ' (' + me.reason + ')' : ''}.`);
    if (newRecord) e.resMsg.textContent += ' New lap record!';
    let fastest = null;
    results.forEach((r) => { if (isFinite(r.bestLap) && (!fastest || r.bestLap < fastest.bestLap)) fastest = r; });
    e.resBody.innerHTML = results.map((r) => `
      <tr class="${r.car === player ? 'me' : ''}">
        <td class="c-pos">${r.pos}</td>
        <td class="c-drv"><i style="background:${r.car.team.color}"></i><b>${r.car.code}</b> <span>${r.car.name}</span></td>
        <td class="c-team">${r.car.team.name}</td>
        <td>${r.finished ? formatTime(r.time) : r.retired ? `DNF <small>${r.reason}</small>` : 'DNF'}</td>
        <td>${r.pos === 1 ? '—' : r.finished && r.gap != null ? '+' + r.gap.toFixed(3) : '—'}</td>
        <td class="${r === fastest ? 'fl' : ''}">${isFinite(r.bestLap) ? formatTime(r.bestLap) : '--'}</td>
        <td class="c-stops">${(r.tyres || []).map((c) => `<span class="cmp c-${c}">${COMPOUNDS[c].short}</span>`).join('')}</td>
        <td class="c-pts">${r.points || ''}${r.penalty ? ` <small class="pen">+${r.penalty}s</small>` : ''}</td>
      </tr>`).join('');
    void laps;
  }

  /** Tyre guide: laps per compound for this race + why (from the circuit). */
  setTyreGuide(g, mandatory) {
    if (!g) return;
    const fmtLaps = (l) => (l === Infinity ? 'no wear' : l >= 100 ? '100+' : l >= 10 ? Math.round(l) : l.toFixed(1));
    const html = `<div class="tg-rows">${g.rows.map((r) => `
      <div class="tg-row"><span class="cmp c-${r.id}">${r.label[0]}</span><b>${r.label}</b><small>${r.cId}</small>
      <span class="tg-laps">≈ ${fmtLaps(r.laps)} laps</span>
      <span class="tg-delta">${r.delta === 0 ? 'reference' : (r.delta < 0 ? '' : '+') + r.delta.toFixed(1) + ' s/lap'}</span></div>`).join('')}</div>
      <ul class="tg-why">${g.reasons.map((x) => `<li>${x}</li>`).join('')}${mandatory ? '<li><b>FIA:</b> you must use two different dry compounds in the race (else +30 s).</li>' : ''}</ul>`;
    this.root.querySelectorAll('.tyre-guide').forEach((el) => { el.innerHTML = html; });
    this.root.querySelectorAll('.tg-track').forEach((el) => { el.textContent = `- ${g.track} (${g.laps} laps)`; });
  }

  /** Corner analysis table: [{ n, you, line }] in km/h (you = null if not driven). */
  showCorners(rows) {
    const e = this.el;
    e.corners.hidden = !rows || !rows.length;
    if (!rows || !rows.length) return;
    e.cornerList.innerHTML = rows.map((r) => {
      const d = r.you == null ? null : r.you - r.line;
      const cls = d == null ? '' : d >= -3 ? 'good' : d >= -12 ? 'ok' : 'slow';
      return `<div class="corner ${cls}"><b>T${r.n}</b><span>${r.you == null ? '--' : r.you}</span><i>${r.line}</i><em>${d == null ? '' : (d >= 0 ? '+' : '') + d}</em></div>`;
    }).join('');
  }

  dispose() {
    window.removeEventListener('touchstart', this.onFirstTouch);
    clearTimeout(this.toastTimer); clearTimeout(this.cpTimer);
    this.root.innerHTML = '';
    this.root.classList.remove('gx');
  }
}
