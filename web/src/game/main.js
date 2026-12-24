// Rove Racing — game controller: renderer, loop, state machine, glue.
// first import: starts collecting errors before anything else runs
import { initReport } from './report.js';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildTrack, wrapAngle } from './track.js';
import { buildWorld } from './world.js';
import { Race } from './race.js';
import { createCarModel } from './carModel.js';
import { preloadCarModels } from './carGltf.js';
import { SAFETY_CAR_TEAM } from './raceControl.js';
import { CameraRig } from './camera.js';
import { CarEffects } from './fx.js';
import { GameAudio } from './audio.js';
import { Input, DEFAULT_PAD, DEFAULT_KEYS, setKeyBinds, captureKey, cancelCapture } from './input.js';
import { UI } from './ui.js';
import { GRID_SIZE, TEAMS, DIFFICULTY } from './config.js';
import { TRACKS, DEFAULT_TRACK, trackById, medalsOf, medalFor } from './tracks.js';
import { GhostRecorder, GhostCar, loadGhost, saveGhost } from './ghost.js';
import { createRacingLine } from './assists.js';
import { COMPOUNDS, ALL_COMPOUNDS, isRainTyre, tyreGuide, wearMultiplier, setTrackProfile } from './tyres.js';
import { createRain } from './rainfx.js';
import { forecast, WEATHER_MODES } from './weather.js';
import { compoundsUsed, TL_FREE } from './rules.js';
import { stintLaps } from './pit.js';
import { Lobby } from './net/lobby.js';
import { RollbackSession, TICK, CMD } from './net/rollback.js';
import { hashRace, saveRace, loadRace } from './net/snapshot.js';
import { repairTime } from './damage.js';
import { formatTime } from './util.js';
import { initAdmin } from './admin.js';
import { initOwner, isOwner } from './owner.js';
import { SKIN_PRESETS, SIGNATURE_SKIN, cleanSkin } from './skins.js';
import { DEFAULT_SETUP, clampSetup } from './setup.js';
import { autoSetup, aiQualifying, conditionsFor } from './autosetup.js';
import { isFinal, HEAT_POINTS } from './heats.js';
import { weekendChoice, loadCareer, newCareer, clearCareer, careerRaceSettings, recordCareerRace, careerView, nextSeason, markRead, saveCareer, SERIES } from './career.js';
import { signSponsor, LADDER } from './manager.js';
import { startDesign, fitPart, repairPart, scrapPart } from './parts.js';
import { startBuilding } from './facilities.js';
import { loadChamp, newChamp, clearChamp, recordRound, driverTable, teamTable, roundTrack } from './champ.js';

// Saved data from before the rename (apexline.*) is carried over once.
try {
  ['settings', 'record', 'trial', 'stats', 'ghost'].forEach((k) => {
    const old = localStorage.getItem(`apexline.${k}.v1`);
    if (old !== null && localStorage.getItem(`rove.${k}.v1`) === null) localStorage.setItem(`rove.${k}.v1`, old);
  });
} catch (e) { /* storage unavailable */ }
const STORE_SETTINGS = 'rove.settings.v1';
const STORE_RECORD = 'rove.record.v1';
const STORE_TRIAL = 'rove.trial.v1';
const STORE_STATS = 'rove.stats.v1';
const TILT_DEG = { low: 34, normal: 26, high: 18 };
const STEER_SCALE = { low: 0.55, normal: 0.72, high: 0.9 };   // max lock fraction: a touch calmer in corners
const STEER_EXPO = { low: 2.0, normal: 1.6, high: 1.25 };   // response curve: low = soft centre, high = direct

const IS_MOBILE = typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
const CONTROL_MODES = ['tilt', 'swipe', 'buttons'];
const PAD_RANGE = { full: 1, half: 0.5, third: 0.33 };
let rumblePad = () => {};
const vibrate = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* ignore */ } rumblePad(Array.isArray(ms) ? ms.reduce((a, b) => a + b, 0) : ms); };

function loadSettings() {
  const def = {
    laps: 3, difficulty: 'normal', teamId: TEAMS[0].id, quality: 'auto', sound: true, controls: 'swipe', autoGas: true,
    mode: 'race', line: true, tod: 'day', tiltSens: 'normal', music: true, track: DEFAULT_TRACK,
    physics: 'sim', tc: true, abs: true, stab: true, wear: 'race', damage: true, startTyre: 'medium', gearbox: 'auto',
    padRange: 'full', pad: null, keys: null, weather: 'dry', setups: {}, autoSetup: false, quali: 'off', coach: true,
  };
  try {
    const s = JSON.parse(localStorage.getItem(STORE_SETTINGS) || '{}');
    return {
      ...def, ...s,
      laps: Math.min(15, Math.max(1, Number(s.laps) || def.laps)),
      controls: CONTROL_MODES.includes(s.controls) ? s.controls : def.controls,
      autoGas: typeof s.autoGas === 'boolean' ? s.autoGas : def.autoGas,
      line: typeof s.line === 'boolean' ? s.line : def.line,
      mode: ['trial', 'champ'].includes(s.mode) ? s.mode : 'race',
      setups: s.setups && typeof s.setups === 'object' ? s.setups : {},
      autoSetup: s.autoSetup === true, quali: s.quali === 'on' ? 'on' : 'off', coach: s.coach !== false,
      skin: cleanSkin(s.skin),
      track: TRACKS.some((t) => t.id === s.track) ? s.track : DEFAULT_TRACK,
      tod: s.tod === 'sunset' ? 'sunset' : 'day',
      tiltSens: TILT_DEG[s.tiltSens] ? s.tiltSens : def.tiltSens,
      physics: s.physics === 'arcade' ? 'arcade' : 'sim',
      gearbox: s.gearbox === 'manual' ? 'manual' : 'auto',
      padRange: ['full', 'half', 'third'].includes(s.padRange) ? s.padRange : 'full',
      pad: s.pad && s.pad.steer && s.pad.throttle && s.pad.brake ? s.pad : null,
      wear: ['off', 'real', 'race'].includes(s.wear) ? s.wear : def.wear,
      startTyre: COMPOUNDS[s.startTyre] ? s.startTyre : def.startTyre,
      weather: WEATHER_MODES.includes(s.weather) ? s.weather : 'dry',
      tc: s.tc !== false, abs: s.abs !== false, stab: s.stab !== false, damage: s.damage !== false, music: s.music !== false,
    };
  } catch (e) { return def; }
}
const saveSettings = (s) => { try { localStorage.setItem(STORE_SETTINGS, JSON.stringify(s)); } catch (e) { /* ignore */ } };
let storeSuffix = '';   // '' for the original circuit, '.<trackId>' for the others: records and ghosts are per circuit
const loadRecord = () => { try { const v = parseFloat(localStorage.getItem(STORE_RECORD + storeSuffix)); return isFinite(v) ? v : Infinity; } catch (e) { return Infinity; } };
const saveRecord = (t) => { try { localStorage.setItem(STORE_RECORD + storeSuffix, String(t)); } catch (e) { /* ignore */ } };
const loadTrialBest = () => { try { const v = parseFloat(localStorage.getItem(STORE_TRIAL + storeSuffix)); return isFinite(v) ? v : Infinity; } catch (e) { return Infinity; } };
const saveTrialBest = (t) => { try { localStorage.setItem(STORE_TRIAL + storeSuffix, String(t)); } catch (e) { /* ignore */ } };
function loadStats() {
  const def = { races: 0, wins: 0, podiums: 0, bestPos: {} };
  try { return { ...def, ...JSON.parse(localStorage.getItem(STORE_STATS) || '{}') }; } catch (e) { return def; }
}
// auto-setup results per circuit and conditions (track|weather|tyre|physics|aids)
const STORE_AUTOSETUP = 'rove.autosetup.v1';
const loadAutoCache = () => { try { return JSON.parse(localStorage.getItem(STORE_AUTOSETUP) || '{}') || {}; } catch (e) { return {}; } };
const saveAutoCache = (c) => { try { localStorage.setItem(STORE_AUTOSETUP, JSON.stringify(c)); } catch (e) { /* ignore */ } };
const saveStats = (st) => { try { localStorage.setItem(STORE_STATS, JSON.stringify(st)); } catch (e) { /* ignore */ } };

export function createGame(container) {
  const settings = loadSettings();
  let disposed = false;

  // ------------------------------------------------------------------ core objects
  const audio = new GameAudio();
  audio.muted = !settings.sound;
  audio.musicOn = settings.music;
  const input = new Input({
    pause: () => togglePause(),
    camera: () => cycleCamera(),
    reset: () => resetPlayer(),
    mute: () => toggleSound(),
    pitPlan: () => openPitMenu(),
    flashback: () => flashback(),
  });
  input.mode = settings.controls;
  input.autoGas = settings.autoGas;
  function applySteerSensitivity() {
    input.tilt.fullDeg = TILT_DEG[settings.tiltSens];
    input.steerScale = STEER_SCALE[settings.tiltSens];
    input.steerExpo = STEER_EXPO[settings.tiltSens];
  }
  applySteerSensitivity();
  function applyPad() {
    const base = settings.pad || DEFAULT_PAD;
    input.pad = { ...JSON.parse(JSON.stringify(base)), range: PAD_RANGE[settings.padRange] || 1, deadzone: DEFAULT_PAD.deadzone };
  }
  applyPad();
  setKeyBinds(settings.keys);
  const keyStatus = (capturing = '') => ui.setKeyBinds({ binds: { ...DEFAULT_KEYS, ...(settings.keys || {}) }, capturing });
  rumblePad = (ms) => input.rumble(Math.min(400, ms), 0.5);
  let padCapture = '';
  const padStatus = () => ui.setPadStatus({ id: input.padId, map: input.pad, capturing: padCapture });
  let booted = false;

  const cb = {
    start: () => { careerRun = false; beginRace(); },
    // the hub's big button: a race with the current settings (never a time trial / championship round)
    quick: () => { careerRun = false; if (settings.mode !== 'race') { settings.mode = 'race'; saveSettings(settings); ui.syncSettings(); syncChamp(); } beginRace(); },
    welcome: (act, v) => welcomeAction(act, v),
    restart: () => { audio.init(); if (netGame || (lobby && lobby.status === 'lobby')) { netBackToLobby(); return; } if (careerRun) { careerAction('open'); return; } beginRace(); },
    career: (act, v) => careerAction(act, v),
    setup: (act, v) => setupAction(act, v),
    skin: (act, v) => skinAction(act, v),
    quali: (act) => qualiAction(act),
    champ: (act) => { if (act === 'new') { clearChamp(); syncChamp(); ui.toast('New season: round 1', 'good', 1800); } },
    lobby: (act, v) => lobbyAction(act, v),
    download: () => downloadGame(),
    install: () => installApp(),
    quit: () => quitToTitle(),
    pause: () => togglePause(),
    camera: () => cycleCamera(),
    sound: () => toggleSound(),
    click: () => { audio.init(); audio.click(); },
    touch: (k, on) => input.setTouch(k, on),
    swipe: (v) => input.setSwipe(v),
    reset: () => resetPlayer(),
    flashback: () => flashback(),
    pitPlan: () => openPitMenu(),
    pitMenuAction: (act, v) => pitMenuAction(act, v),
    pitMenuClose: (keep) => closePitMenu(keep),
    touchMode: (on) => { input.touchActive = on; if (booted) checkPortrait(); },
    musicFiles: (files) => { audio.init(); audio.setMusicFiles(files); },
    padAssign: (what) => {
      input.cancelCapture();
      const ok = input.capturePad(what, (res) => {
        padCapture = '';
        if (res) { settings.pad = { ...(settings.pad || JSON.parse(JSON.stringify(DEFAULT_PAD))), [what]: res }; saveSettings(settings); applyPad(); ui.toast(`${what} assigned`, 'good', 1500); }
        else ui.toast('Nothing moved - controller connected?', 'bad', 2500);
        padStatus();
      });
      if (ok) { padCapture = what; padStatus(); }
    },
    keyCancel: () => { if (cancelCapture()) keyStatus(); },   // left the menu while it waited for a key
    keyAssign: (act, slot) => {
      keyStatus(`${act}:${slot}`);
      captureKey((code) => {
        if (code) {
          const b = JSON.parse(JSON.stringify({ ...DEFAULT_KEYS, ...(settings.keys || {}) }));
          for (const a of Object.keys(b)) b[a] = b[a].map((c) => (c === code ? '' : c));   // one key, one action
          b[act][slot] = code;
          settings.keys = b; saveSettings(settings); setKeyBinds(b);
        }
        keyStatus();
      });
    },
    keyReset: () => { settings.keys = null; saveSettings(settings); setKeyBinds(null); keyStatus(); ui.toast('Default keys restored', '', 1500); },
    forecastGo: () => closeForecast(),
    skipTutorial: () => {
      try { localStorage.setItem(STORE_TUTORIAL, '1'); localStorage.setItem(STORE_WELCOME, '1'); } catch (e) { /* ignore */ }
      wc = null; ui.setLocked(false);
      if (tut) { tut = null; ui.root.classList.remove('tutorial'); quitToTitle(); } else ui.show('title');
      ui.toast('Tutorial skipped  •  replay it any time from the menu', '', 2500);
    },
    padReset: () => { settings.pad = null; saveSettings(settings); applyPad(); ui.toast('Gamepad default mapping restored', '', 1500); padStatus(); },
    settingsChanged: (s, key) => {
      if (key === 'track' || key === 'laps' || key === 'difficulty') syncHub();
      saveSettings(s);
      if (key === 'controls') { input.mode = s.controls; input.clear(); if (s.controls === 'tilt') enableTilt(true); }
      if (key === 'autoGas') input.autoGas = s.autoGas;
      if (key === 'tiltSens') applySteerSensitivity();
      if (key === 'tod') applyTimeOfDay();
      if (key === 'line') updateLineVisibility();
      const aids = key === 'tc' || key === 'abs' || key === 'stab' || key === 'gearbox';
      if (aids && netGame) netGame.command(CMD.aids({ ...s, manual: s.gearbox === 'manual' }));
      else if (aids && key !== 'gearbox' && race) race.player.assist[key] = s[key];
      if (key === 'padRange') applyPad();
      if (key === 'gearbox' && race && !netGame) { race.player.manual = s.gearbox === 'manual'; race.player.manualGear = Math.max(1, race.player.gear); }
      if (key === 'mode') syncChamp();
      if ((key === 'team' || key === 'mode') && state === 'title') setupRace();
      if (key === 'track' && state === 'title') { loadTrack(s.track); setupRace(); rig.updateOrbit(0.016, gridCenter, 40); }
      if (key === 'laps' || key === 'wear') refreshGuide();
      if (key === 'sound') audio.setMuted(!s.sound);
      if (key === 'music') { audio.init(); audio.setMusic(s.music); }
      if (key === 'quality') applyQuality(true);
      // in a room: the host's race settings and everybody's own team / aids follow the title screen
      if (lobby && lobby.status === 'lobby') {
        if (lobby.isHost) { lobby.players[0].profile = netProfile(); lobby.players[0].teamId = settings.teamId; lobby.setSettings(netRaceSettings()); }
        else lobby.sendProfile(netProfile());
      }
    },
  };
  const ui = new UI(container, cb);
  ui.setSettings(settings);
  keyStatus();
  ui.setRecord(loadRecord());
  ui.setTrialRecord(loadTrialBest());
  ui.setStats(loadStats());
  const refreshGuide = () => ui.setTyreGuide(tyreGuide(track, settings.laps, wearMultiplier(settings.wear, settings.laps)), settings.wear !== 'off' && settings.laps >= 3);

  const renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // the shadow map is drawn once per frame for the main view only (the cockpit mirrors reuse it)
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  // studio-style environment reflections for paint, carbon and metal (built once)
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();
  } catch (e) { /* no environment map: materials fall back to the lights */ }
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6500);
  const rig = new CameraRig(camera);

  let track = null, world = null, racingLine = null;
  let corners = [];          // corner analysis of the current circuit (see below)
  let gridCenter = null;
  const fx = new CarEffects(scene);
  const rainFx = createRain(scene);
  let rainShown = -1, wetShown = -1;
  /** Builds (or swaps) the circuit: track model, scenery, racing line, minimap, medals, per-circuit records. */
  function loadTrack(id) {
    const profile = trackById(id);
    if (world) { world.dispose(); racingLine.dispose(); }
    track = buildTrack(profile);
    setTrackProfile(profile);
    storeSuffix = profile.id === DEFAULT_TRACK ? '' : `.${profile.id}`;
    ui.buildMinimap(track);
    ui.setMedals(medalsOf(profile));
    world = buildWorld(scene, track, { shadows: settings.quality !== 'low' && shadowsOn, shadowSize: IS_MOBILE ? 1024 : 2048, renderer });
    world.setDetail(sceneDetail());
    racingLine = createRacingLine(scene, track);
    gridCenter = track.pointAt(-42, 0);
    applyTimeOfDay();
    buildCorners();
    refreshGuide();
    ui.setRecord(loadRecord());
    ui.setTrialRecord(loadTrialBest());
  }
  function applyTimeOfDay() {
    world.setTimeOfDay(settings.tod);
    rainShown = wetShown = -1;   // the dry look is back: apply the race's rain again
    world.fogBase = null;
    renderer.toneMappingExposure = world.exposure;
  }
  function updateLineVisibility() {
    racingLine.setVisible(!!settings.line && !!race && (state === 'countdown' || state === 'racing' || state === 'paused'));
  }
  // time trial
  const recorder = new GhostRecorder();
  let ghost = null, ghostCar = null;
  function disposeGhostCar() { if (ghostCar) { ghostCar.dispose(); ghostCar = null; } }
  function spawnGhostCar() {
    disposeGhostCar();
    if (!ghost) return;
    const team = TEAMS.find((t) => t.id === ghost.teamId) || race.player.team;
    const tq = { i: -1 };
    ghostCar = new GhostCar(scene, ghost, team, (x, z) => track.query(x, z, tq.i, tq).h || 0);
  }

  // ------------------------------------------------------------------ quality / resize
  let pixelRatio = 1;
  let shadowsOn = true;
  loadTrack(settings.track);
  const dpr = () => window.devicePixelRatio || 1;
  /**
   * Auto quality: render at most ~2.3 million pixels (a 1080p screen at full density). Big and high-DPI
   * monitors used to get 1.5x their native pixels, which is what made the game crawl on many PCs.
   */
  function autoPixelRatio() {
    const css = Math.max(1, container.clientWidth * container.clientHeight);
    const budget = Math.sqrt((IS_MOBILE ? 1.6e6 : 2.3e6) / css);
    return Math.max(0.6, Math.min(dpr(), IS_MOBILE ? 1.25 : 1.5, budget));
  }
  let prRaised = false;   // a raise that has to be taken back marks the device's limit
  let prMax = 0;   // highest pixel ratio the adaptive quality may return to
  let mirrorsOff = false;   // cockpit mirrors switched off by the auto quality (it needed the frames)
  function sceneDetail() { const q = settings.quality; return q === 'low' ? 0.6 : q === 'high' ? 1.3 : IS_MOBILE ? 0.75 : 1; }
  function applyQuality(reset) {
    const q = settings.quality;
    if (reset || !pixelRatio) {
      // phones have tiny pixels and small GPUs: render below native density
      pixelRatio = q === 'high' ? Math.min(dpr(), 2) : q === 'low' ? Math.min(dpr(), 1) * 0.85 : autoPixelRatio();
      prMax = pixelRatio; prRaised = false; mirrorsOff = false;
    }
    const wantShadows = q === 'low' ? false : q === 'high' ? true : (reset ? true : shadowsOn);
    if (wantShadows !== shadowsOn || reset) { shadowsOn = wantShadows; renderer.shadowMap.enabled = shadowsOn; world.setShadows(shadowsOn); }
    world.setDetail(sceneDetail());
    renderer.setPixelRatio(pixelRatio);
    resize();
  }
  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep a comfortable horizontal view on portrait screens
    camera.updateProjectionMatrix();
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(container);
  window.addEventListener('resize', resize);
  applyQuality(true);
  // pause automatically when the tab/app goes to the background
  const onVisibility = () => { if (document.hidden && (state === 'racing' || state === 'countdown' || state === 'resume')) togglePause(); };
  document.addEventListener('visibilitychange', onVisibility);

  // ------------------------------------------------------------------ mobile: tilt + portrait guard
  function useSwipeInstead(msg) {
    settings.controls = 'swipe'; input.mode = 'swipe';
    ui.syncSettings(); saveSettings(settings);
    ui.toast(msg, 'bad', 6000);
  }
  function enableTilt(announce) {
    input.tilt.enable().then((ok) => {
      if (ok) { input.calibrateTilt(); if (announce) ui.toast('Tilt steering: hold the phone like a wheel', '', 2200); return; }
      if (settings.controls === 'tilt') useSwipeInstead('Tilt not available — using swipe steering');
    });
  }
  // some browsers expose the API but never deliver data: fall back after a moment
  function checkTiltAlive() {
    setTimeout(() => {
      if (disposed || settings.controls !== 'tilt' || input.tilt.alive || !ui.touchMode) return;
      const why = {
        insecure: 'Tilt blocked: this browser only allows motion sensors on https pages',
        denied: 'Tilt blocked: allow "Motion sensors" in the browser settings',
        unsupported: 'This browser has no motion sensors',
      }[input.tilt.problem] || 'No tilt data - in Brave: Settings > Site settings > Motion sensors > Allow';
      ui.toast(why, 'bad', 6000);
      useSwipeInstead(why);
    }, 2000);
  }
  const portraitMq = window.matchMedia ? window.matchMedia('(orientation: portrait)') : null;
  function checkPortrait() {
    const inRace = state === 'countdown' || state === 'racing' || state === 'paused' || state === 'finishing' || state === 'resume';
    const block = !!(ui.touchMode && portraitMq && portraitMq.matches && inRace);
    ui.setPortraitBlock(block);
    if (block && (state === 'racing' || state === 'countdown')) togglePause();
  }
  if (portraitMq) {
    if (portraitMq.addEventListener) portraitMq.addEventListener('change', checkPortrait);
    else portraitMq.addListener(checkPortrait);
  }

  // ------------------------------------------------------------------ race state
  let state = 'title'; // title | countdown | racing | paused | finishing | results
  let prevState = 'racing';
  let race = null;
  const models = new Map();
  let cd = { t: 0, hold: 1, lights: 0, out: false };
  let finishTimer = 0;
  let wrongWay = 0;
  let timeAcc = 0;

  function disposeModels() {
    clearRaceControlVisuals();
    models.forEach((m) => { scene.remove(m.root); m.dispose(); });
    models.clear();
  }

  // ------------------------------------------------------------------ crashes: debris, safety car
  const debrisVis = new Map();   // debris id -> { g, y, vy, base, tumble }
  const debrisQ = {};
  let scModel = null, scLights = null;
  const SC_ON = new THREE.Color('#ffb000'), SC_OFF = new THREE.Color('#3a2600');
  function removeDebris(v) {
    scene.remove(v.g);
    v.g.traverse((o) => { if (o.userData.own) { o.geometry.dispose(); o.material.dispose(); } });
  }
  function removeSafetyCar() {
    scene.remove(scModel.root); scModel.dispose(); scModel = null;
    scLights.forEach((m) => { m.geometry.dispose(); m.material.dispose(); }); scLights = null;
  }
  function clearRaceControlVisuals() {
    debrisVis.forEach(removeDebris);
    debrisVis.clear();
    if (scModel) removeSafetyCar();
  }
  function syncRaceControl(dt) {
    const rc = race.rc;
    if (!rc) return;
    const alive = new Set();
    for (const d of rc.debris) {
      alive.add(d.id);
      let v = debrisVis.get(d.id);
      if (!v) {
        const src = models.get(d.carId);
        if (!src) continue;
        const g = src.partMesh(d.part);
        const wheel = d.part.startsWith('wheel');
        v = { g, base: wheel ? 0.34 : 0.08, y: wheel ? 0.4 : 0.35, vy: wheel ? 6 : 3.5, tumble: 0, wheel, q: { i: -1 } };
        scene.add(g);
        debrisVis.set(d.id, v);
        fx.sparks(d.x, d.z, 16, 0, 0, track.query(d.x, d.z, -1, debrisQ).h || 0);
      }
      // vertical bounce + tumbling (visual only; the sim tracks x/z)
      v.vy -= 18 * dt; v.y += v.vy * dt;
      if (v.y < v.base) { v.y = v.base; v.vy = Math.abs(v.vy) > 1.2 ? -v.vy * 0.35 : 0; }
      const airborne = v.y > v.base + 0.01;
      v.tumble += (airborne ? 9 : Math.hypot(d.vx, d.vz) * 1.5) * dt;
      v.g.position.set(d.x, v.y + (track.query(d.x, d.z, v.q.i, v.q).h || 0), d.z);
      v.g.rotation.set(v.wheel ? 0 : Math.sin(v.tumble) * 0.6, d.rot, v.wheel ? Math.PI / 2 : v.tumble * 0.4);
    }
    debrisVis.forEach((v, id) => { if (!alive.has(id)) { removeDebris(v); debrisVis.delete(id); } });

    // safety car with flashing light bar
    const sc = rc.sc && rc.sc.car;
    if (sc && !scModel) {
      scModel = createCarModel(SAFETY_CAR_TEAM, 0, {});
      scLights = [new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.1), new THREE.MeshBasicMaterial({ color: '#ffb000' })),
        new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.1), new THREE.MeshBasicMaterial({ color: '#ffb000' }))];
      scLights.forEach((m, i) => { m.position.set(i ? -0.18 : 0.18, 1.08, -0.38); scModel.visual.add(m); });
      scene.add(scModel.root);
    }
    if (!sc && scModel) removeSafetyCar();
    if (scModel) {
      scModel.update(sc, dt, timeAcc);
      const on = Math.floor(timeAcc * 4) % 2;
      scLights[0].material.color.copy(on ? SC_ON : SC_OFF);
      scLights[1].material.color.copy(on ? SC_OFF : SC_ON);
    }
    // retired cars are craned away once the track is cleared
    for (const c of race.cars) { const m = models.get(c.id); if (m) m.root.visible = !c.recovered; }

    for (const m of rc.messages.splice(0)) {
      if (state !== 'racing' && state !== 'finishing') continue;
      if (m.kind === 'yellow') ui.toast(`⚑ ${m.text}`, 'yellow', 2200);
      else if (m.kind === 'green') { ui.toast(m.text, 'good', 2200); audio.beep(980, 0.2, 0.18); }
      else { audio.beep(620, 0.3, 0.2); vibrate(40); }
    }
  }
  /** Persistent race-control banner (VSC / SC). */
  function neutralBanner() {
    const rc = race.rc;
    if (!rc) return '';
    if (rc.sc) return rc.sc.phase === 'in' ? 'SAFETY CAR IN THIS LAP' : 'SAFETY CAR  •  NO OVERTAKING';
    if (rc.vsc) return rc.vsc.ending ? 'VSC ENDING' : 'VIRTUAL SAFETY CAR  •  SLOW DOWN';
    return '';
  }

  /** The settings a single-player race starts with: title screen + car setup for this circuit + season. */
  function raceSettings(extra = {}) {
    const s = { ...settings, setup: settings.setups[track.id], seed: (Math.random() * 1e9) | 0, ...extra };
    const cr = careerRun ? loadCareer() : null;
    if (cr && !cr.champ.done) Object.assign(s, careerRaceSettings(cr), extra.mode ? { mode: extra.mode } : {});
    else if (s.mode === 'champ') {
      const c = loadChamp();
      s.mode = 'race';
      if (c && !c.done) { s.teamId = c.teamId; s.difficulty = c.difficulty; s.laps = c.laps; }
    }
    return s;
  }
  function setupRace(rs = null) {
    disposeModels();
    const settingsUsed = rs || raceSettings();
    race = new Race(track, settingsUsed);
    race.cars.forEach((car) => {
      // the skins screen can show the player's car as a kart or a formula car; career sponsors go on the livery
      const m = createCarModel(car.team, car.num, { isPlayer: car.isPlayer, skin: cleanSkin(car.skin), vehicle: car.isPlayer && skinPreview ? previewVehicle : null, sponsors: car.isPlayer ? settingsUsed.sponsorNames || null : null });
      scene.add(m.root);
      models.set(car.id, m);
      m.update(car, 0.016, 0);
    });
    fx.reset();
    world.startLights.set(0);
    wrongWay = 0;
    recorder.reset();
    racingLine.reset();
    resetCorners();
    resetFlashbacks(settingsUsed);
    ghost = race.trial ? loadGhost(storeSuffix) : null;
    if (race.trial) spawnGhostCar(); else disposeGhostCar();
    ui.setTrial(race.trial, ghost ? ghost.time : Infinity, loadTrialBest());
    updateLineVisibility();
    if (state === 'title') rig.pos.set(0, 0, 0);
    startCoach();
  }

  // ---- weather forecast on the grid (anything but dry): the lights wait until the player has read it
  function showForecast() {
    const wx = race.weather;
    if (!wx || wx.mode === 'dry' || tut || netGame) { ui.showForecast(null); return; }
    const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const lvl = (r) => (r > 0.75 ? 'heavy rain' : r > 0.3 ? 'rain' : r > 0.02 ? 'drizzle' : 'dry');
    const prof = trackById(track.id || settings.track);
    const lap = (prof.medals && prof.medals[2]) || 80;   // rough lap time for the race length
    const len = race.laps ? race.laps * lap * 1.1 : 600;
    const rows = [];
    let tip = '';
    if (wx.mode === 'rain') { rows.push(['Start', 'rain', 'Steady rain the whole race']); tip = 'Full wets (W). Brake earlier, smooth on the throttle.'; }
    else if (wx.mode === 'wet') { rows.push(['Start', 'wet', 'Soaked track, no more rain']); rows.push(['Later', 'dry', 'The racing line dries first']); tip = 'Intermediates (I) at the start, slicks once the line is dry.'; }
    else {
      rows.push(['Start', wx.rain > 0.02 ? 'rain' : 'dry', wx.rain > 0.02 ? `Starts with ${lvl(wx.rain)}` : 'Dry at the start']);
      for (const p of wx.plan || []) {
        if (p.at > len) break;
        rows.push([`≈ ${mmss(p.at)}`, p.target > 0.02 ? 'rain' : 'dry', p.target > 0.02 ? `Shower: ${lvl(p.target)}` : 'Rain stops, track dries']);
      }
      if (rows.length === 1) rows.push(['Race', rows[0][1], 'No change expected']);
      tip = 'Changeable: watch the forecast on the HUD and pit for the right tyres (B).';
    }
    cd.wait = true;
    ui.showForecast({ track: prof.name, rows, tip, tyre: settings.startTyre });
  }
  function closeForecast() { cd.wait = false; ui.showForecast(null); }

  // timers of an earlier race must not touch the next one
  let raceSeq = 0;
  function newRaceSeq() { raceSeq++; ui.banner(''); }
  const laterInRace = (fn, ms) => { const seq = raceSeq; setTimeout(() => { if (seq === raceSeq && !disposed) fn(); }, ms); };

  function startRace(rs = null) {
    garage = false;
    newRaceSeq();
    audio.init();
    audio.setMuted(!settings.sound);
    saveSettings(settings);
    if (ui.touchMode && settings.controls === 'tilt') { enableTilt(false); checkTiltAlive(); }
    quali = null;
    setupRace(rs);
    state = 'countdown';
    cd = { t: 0, hold: 0.8 + Math.random() * 1.0, lights: 0, out: false, wait: false };
    ui.show(null);
    showForecast();
    ui.showHUD(true);
    ui.hideLights();
    ui.setLights(0, `Grid P${race.player.slot + 1} — hold ↑ to rev`);
    input.clear();
    input.capture = true;
    rig.setMode(rig.mode);
    rig.snapTo(race.player);
    rig.pos.set(race.player.x + 20, 10, race.player.z + 20);
    rig.beginTransition(2.6);
    audio.setActive(true);
    ui.setText(ui.el.camName, rig.modeName);
    updateCockpitVisibility();
    updateLineVisibility();
    checkPortrait();
  }

  function netBackToLobby() {
    const wasNet = !!netGame;
    endNetRace();
    if (lobby && lobby.isHost && wasNet) lobby.backToLobby();
    quitToTitle();
    if (lobby && lobby.status !== 'closed' && lobby.status !== 'idle') { ui.show('lobby'); ui.renderLobby(lobbyView(lobby)); }
  }
  function quitToTitle(keepCareer = false) {
    newRaceSeq();
    ui.showForecast(null);
    tut = null;   // an unfinished tutorial starts over next time
    ui.root.classList.remove('tutorial');
    quali = null; qView = null;
    if (!keepCareer) careerRun = false;
    if (netGame) { endNetRace(); if (lobby) { lobby.close(); lobby = null; } }
    state = 'title';
    input.capture = false; input.clear();
    audio.setActive(false);
    setupRace();
    ui.showHUD(false); ui.hideLights();
    ui.show('title');
    ui.setRecord(loadRecord());
    ui.setTrialRecord(loadTrialBest());
    ui.setStats(loadStats());
    disposeGhostCar();
    updateCockpitVisibility();
    updateLineVisibility();
    checkPortrait();
  }

  // un-pausing gives the driver three seconds before the race runs again
  const RESUME_SECONDS = 3;
  let resumeT = 0;
  function beginResume(seconds = RESUME_SECONDS) {
    state = 'resume';
    resumeT = seconds;
    ui.show(null);
    ui.setResume(resumeT);
    input.calibrateTilt();
    input.capture = true; input.clear();   // keys held during the countdown count once it ends
  }
  function finishResume() {
    ui.setResume(0);
    state = prevState;
    audio.setActive(true);
  }
  function togglePause() {
    if (netGame) {
      // multiplayer: the race never stops; the menu just covers it and the car coasts
      if (netMenu) { setNetMenu(false); pmSnapshot = null; ui.show(null); input.capture = true; input.clear(); }
      else if (state === 'countdown' || state === 'racing') { setNetMenu(true); input.capture = false; input.clear(); ui.show('pause'); }
      return;
    }
    if (state === 'paused') {
      if (!ui.el.rotate.hidden) return; // still in portrait: stay paused
      if (pmSnapshot) { closePitMenu(true); return; }
      beginResume();
    } else if (state === 'resume') {
      // pause again during the countdown
      state = 'paused';
      ui.setResume(0);
      input.capture = false; input.clear();
      ui.show('pause');
    } else if (state === 'countdown' || state === 'racing') {
      prevState = state;
      state = 'paused';
      input.capture = false; input.clear();
      audio.setActive(false);
      ui.setText(ui.el.camName, rig.modeName);
      ui.el.camName.textContent = rig.modeName;
      ui.show('pause');
    }
  }

  function cycleCamera() {
    if (state === 'title' || state === 'results') return;
    const name = rig.cycle();
    ui.toast(`Camera: ${name}`, '', 1100);
    ui.el.camName.textContent = name;
    updateCockpitVisibility();
  }
  // live mirrors for the cockpit view: a small render target seen from behind the driver's head
  const mirrorRT = new THREE.WebGLRenderTarget(320, 112, { depthBuffer: true });
  mirrorRT.texture.colorSpace = THREE.SRGBColorSpace;
  const mirrorCam = new THREE.PerspectiveCamera(78, 3, 0.5, 400);
  let mirrorsLive = false, mirrorFrame = 0;
  function updateCockpitVisibility() {
    const p = race && models.get(race.player.id);
    const on = rig.isCockpit && state !== 'title' && state !== 'results';
    if (p) p.setCockpit(on);
    ui.root.classList.toggle('cockpit', on);
    // phones only get live mirrors on the High preset (an extra scene render per other frame)
    const want = on && !mirrorsOff && (!IS_MOBILE || settings.quality === 'high');
    if (want !== mirrorsLive) { mirrorsLive = want; if (p) p.setMirrorTexture(want ? mirrorRT.texture : null); }
  }
  function renderMirrors() {
    if (!mirrorsLive || !race || (mirrorFrame++ % 3)) return;   // 20 updates a second are plenty for a mirror
    const p = race.player;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    // above the airbox, looking back over the rear wing: what the two mirrors share
    mirrorCam.position.set(p.x - fx * 0.3, 1.22, p.z - fz * 0.3);
    mirrorCam.lookAt(p.x - fx * 40, 0.95, p.z - fz * 40);
    mirrorCam.fov = 92; mirrorCam.updateProjectionMatrix();
    const fogWas = scene.fog; scene.fog = null;
    renderer.setRenderTarget(mirrorRT);
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(null);
    scene.fog = fogWas;
  }

  function toggleSound() {
    settings.sound = !settings.sound;
    audio.setMuted(!settings.sound);
    saveSettings(settings);
    ui.syncSettings();
    if (state !== 'title') ui.toast(settings.sound ? 'Sound on' : 'Sound off', '', 900);
  }

  // ---- pit-stop menu: pauses the race, the choice applies at the next stop
  let pmSnapshot = null;
  let pitDraft = null;    // multiplayer: the menu edits this, not the shared race
  const pitTarget = () => (netGame && pitDraft ? pitDraft : race.player.pit);
  function openPitMenu() {
    if (!race || !race.player.pit || state === 'title' || state === 'results' || state === 'finishing') return;
    const pit = race.player.pit;
    if (pit.state !== 'none') { ui.toast('Already in the pit box', '', 1200); return; }
    if (netGame) {
      // multiplayer: edit a draft; the choice reaches the shared race as a pit command (see closePitMenu)
      setNetMenu(true); input.capture = false; input.clear();
      pmSnapshot = { plan: pit.plan, fixWing: pit.fixWing, fixRear: pit.fixRear, want: pit.want };
      pitDraft = { ...pmSnapshot };
      renderPitMenu(); ui.show('pitmenu');
      return;
    }
    if (state === 'countdown' || state === 'racing') {
      prevState = state; state = 'paused';
      input.capture = false; input.clear();
      audio.setActive(false);
    } else if (state === 'resume') { state = 'paused'; ui.setResume(0); input.capture = false; input.clear(); }
    pmSnapshot = { plan: pit.plan, fixWing: pit.fixWing, fixRear: pit.fixRear, want: pit.want };
    renderPitMenu();
    ui.show('pitmenu');
  }
  function renderPitMenu() {
    const p = race.player, pit = pitTarget(), dm = p.dmg, wx = race.weather;
    const lapsLeft = isFinite(race.laps) ? Math.max(0, race.laps - p.lapsDone) : 0;
    const w = p.wet || 0, rain = wx ? wx.rain : 0;
    let rec = w > 0.65 && rain > 0.3 ? 'wet' : w > 0.25 ? 'inter' : null;
    if (!rec) { rec = 'hard'; for (const c of ['soft', 'medium', 'hard']) { if (stintLaps(c, p.wearMult) >= lapsLeft + 0.3) { rec = c; break; } } }
    const wing = Math.max(dm.wingL, dm.wingR);
    ui.renderPitMenu({
      plan: pit.plan, lapsLeft, wet: w,
      tyres: ALL_COMPOUNDS.map((id) => ({ id, label: COMPOUNDS[id].label, laps: stintLaps(id, p.wearMult), rec: id === rec, current: id === p.tyres.compound })),
      wing, rear: dm.rear, punct: dm.punct.some((x) => x > 0),
      fixWing: pit.fixWing, fixRear: pit.fixRear,
      wingTime: repairTime(dm, true, false), rearTime: repairTime(dm, false, true),
      stopTime: 2.5 + repairTime(dm, pit.fixWing, pit.fixRear),
      box: !!pit.want, autopilot: !!netGame,
    });
  }
  function pitMenuAction(act, v) {
    const pit = pitTarget();
    if (act === 'pmTyre' && COMPOUNDS[v]) pit.plan = v;
    if (act === 'pmFix' && v === 'wing') pit.fixWing = !pit.fixWing;
    if (act === 'pmFix' && v === 'rear') pit.fixRear = !pit.fixRear;
    if (act === 'pmBox') pit.want = !pit.want;
    // multiplayer: every choice reaches the shared race right away, so the autopilot can already take the
    // car into the pit lane while the menu is still open
    if (netGame) netGame.sendPit(pit);
    audio.click && audio.click();
    renderPitMenu();
  }
  function closePitMenu(keep) {
    const pit = pitTarget();
    const before = pmSnapshot;
    if (!keep && before && !netGame) Object.assign(pit, before);
    pmSnapshot = null;
    if (keep) ui.toast(`Next stop: ${COMPOUNDS[pit.plan].label.toUpperCase()}${pit.want ? '  •  BOX THIS LAP' : ''}`, '', 1600);
    if (netGame) {
      // the choices already went out as pit commands; discarding sends the old plan back
      if (!keep && before) netGame.sendPit(before);
      pitDraft = null;
      setNetMenu(false); ui.show(null); input.capture = true; input.clear();
      return;
    }
    beginResume();
  }

  // ---- flashback (single player): rewind the race a few seconds after a mistake, a few times per race.
  // The race is saved twice a second (the same snapshots the multiplayer rollback uses); a flashback loads
  // the one about four seconds back and gives a short countdown before the race runs again.
  const FB_EVERY = 0.5, FB_KEEP = 12, FB_BACK = 4;
  const fb = { snaps: [], left: 0, used: 0, next: 0 };
  function resetFlashbacks(rs) {
    fb.snaps = []; fb.used = 0; fb.next = 0;
    fb.left = netGame || race.trial ? 0 : Math.max(0, rs && rs.flashbacks != null ? rs.flashbacks : 3);
    ui.setFlashbacks(fb.left);
  }
  function recordFlashback() {
    if (!fb.left || race.state !== 'racing' || race.time < fb.next || race.player.finished) return;
    fb.next = race.time + FB_EVERY;
    fb.snaps.push({ t: race.time, snap: saveRace(race) });
    while (fb.snaps.length && fb.snaps[0].t < race.time - FB_KEEP) fb.snaps.shift();
  }
  function flashback() {
    if (netGame || quali || !race || state !== 'racing' || !fb.left || race.player.finished) return;
    const want = race.time - FB_BACK;
    let k = fb.snaps.length - 1;
    while (k > 0 && fb.snaps[k].t > want) k--;
    const pick = fb.snaps[k];
    if (!pick || race.time - pick.t < 1) { ui.toast('Nothing to rewind yet', '', 1200); return; }
    race = loadRace(pick.snap);
    race.drainEvents();
    fb.snaps.length = k;   // the rewound future is gone (this snapshot is taken again when the race runs)
    fb.next = race.time;
    fb.left--; fb.used++;
    ui.setFlashbacks(fb.left);
    fx.reset();
    rig.snapTo(race.player);
    racingLine.reset();
    audio.beep(700, 0.15, 0.15); vibrate(30);
    ui.toast(`FLASHBACK  •  ${fb.left} left`, 'purple', 1800);
    prevState = 'racing'; state = 'paused';
    beginResume(1.5);
  }

  function resetPlayer() {
    if (state !== 'racing' || race.player.finished) return;
    if (!race.canReset(race.player)) { ui.toast('Not in the pit lane', '', 1200); return; }
    if (netGame) netGame.command(CMD.reset());   // the shared race: everyone does it at the same tick
    else race.respawn(race.player);
    rig.snapTo(race.player);
    if (tut) tut.resetUsed = true;
  }

  // ------------------------------------------------------------------ simulation
  // extension points for add-on modules (admin panel etc.): per-frame hooks after the simulation step,
  // and a flag that keeps cheated sessions out of the records
  const frameHooks = [];
  const flags = { cheated: false };
  const SUB = 1 / 120;
  function simulate(dt) {
    const ctl = state === 'finishing' ? NO_INPUT : input.read();
    lastCtl = ctl;
    const steps = Math.max(1, Math.ceil(dt / SUB));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) race.step(h, ctl);
    recordFlashback();
    handleEvents();
  }
  const NO_INPUT = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  let lastCtl = NO_INPUT;   // the player's controls this frame (admin fly mode steers with them on phones)

  function handleEvents() {
    const player = race.player;
    const me = (c) => !!c && c.id === player.id;   // ids, not objects: a rollback rebuilds the cars
    for (const e of (netGame ? netGame.session.drainEvents() : race.drainEvents())) {
      switch (e.type) {
        case 'wall':
        case 'car': {
          const involved = e.type === 'wall' ? me(e.car) : me(e.a) || me(e.b);
          const dx = e.x - camera.position.x, dz = e.z - camera.position.z;
          const near = 1 / (1 + (Math.hypot(dx, dz) / 40) ** 2);
          audio.impact(e.strength, involved ? 1 : near * 0.8);
          fx.sparks(e.x, e.z, e.strength, 0, 0, (e.car || e.a).y || 0);
          if (involved) { rig.addShake(Math.min(0.9, e.strength / 20)); if (e.strength > 2) vibrate(Math.min(90, 15 + e.strength * 4)); }
          break;
        }
        case 'checkpoint':
          if (me(e.car) && state === 'racing') {
            let txt = `CP ${e.index}/${e.total}  ${formatTime(e.split)}`;
            if (e.delta != null) txt += `   ${e.delta <= 0 ? '−' : '+'}${Math.abs(e.delta).toFixed(2)}`;
            ui.checkpoint(txt, e.delta);
          }
          break;
        case 'lap':
          if (me(e.car) && quali) { onQualiLap(e); break; }
          if (me(e.car) && race.trial) { onTrialLap(e); break; }
          if (me(e.car) && e.lap < race.laps) {
            audio.lap();
            const tag = e.fastest ? 'FASTEST LAP' : e.personalBest ? 'PERSONAL BEST' : '';
            ui.toast(`LAP ${e.lap}  ${formatTime(e.time)}${tag ? '  •  ' + tag : ''}`, e.fastest ? 'purple' : e.personalBest ? 'good' : '', 3200);
            if (e.lap === race.laps - 1) { laterInRace(() => state === 'racing' && ui.banner('FINAL LAP', 'info'), 900); laterInRace(() => ui.banner(''), 3000); }
          }
          break;
        case 'finish':
          if (me(e.car)) {
            state = 'finishing';
            finishTimer = 0;
            input.capture = false; input.clear();
            audio.fanfare();
            ui.banner(`CHEQUERED FLAG — P${e.position}`, 'info');
          }
          break;
        case 'pitIn':
          if (me(e.car)) { ui.banner(''); input.clear(); }
          break;
        case 'pitOut':
          if (me(e.car)) {
            ui.toast(`PIT STOP ${e.time.toFixed(1)}s  •  ${COMPOUNDS[e.compound].label.toUpperCase()}${e.repaired ? '  •  NEW WING' : ''}`, 'good', 2600);
            audio.beep(880, 0.25, 0.2); vibrate(60);
          }
          break;
        case 'respawn':
          if (me(e.car)) { ui.toast('Back on track', '', 1200); rig.snapTo(e.car); }
          break;
        case 'part':
          fx.sparks(e.x, e.z, 18, 0, 0, e.car.y || 0);
          if (me(e.car)) { rig.addShake(0.8); vibrate([40, 30, 80]); }
          break;
        case 'penalty':
          if (race.trial) { if (me(e.car)) ui.toast('TRACK LIMITS', 'yellow', 2200); }   // penalties only exist in a race
          else if (me(e.car)) { ui.toast(`${e.seconds} SECOND PENALTY  •  ${e.reason.toUpperCase()}`, 'bad', 4000); vibrate([60, 40, 60]); audio.beep(300, 0.4, 0.2); }
          else if (state === 'racing') ui.toast(`${e.car.code}  •  ${e.seconds}s PENALTY  •  ${e.reason.toUpperCase()}`, 'yellow', 2600);
          break;
        case 'giveBack':
          if (me(e.car)) { ui.toast(`ILLEGAL PASS ON ${e.other.code}  •  GIVE THE PLACE BACK`, 'bad', 3000); vibrate([60, 40, 60]); audio.beep(300, 0.4, 0.2); }
          break;
        case 'placeReturned':
          if (me(e.car)) { ui.toast('PLACE RETURNED  •  NO PENALTY', 'good', 2200); audio.beep(880, 0.2, 0.18); }
          break;
        case 'trackLimits':
          if (me(e.car)) ui.toast(e.warning ? `TRACK LIMITS  •  WARNING ${e.count}/${TL_FREE}` : 'TRACK LIMITS', 'yellow', 3000);
          break;
        case 'puncture':
          if (me(e.car)) { ui.toast('PUNCTURE!  BOX THIS LAP', 'bad', 3000); vibrate(120); }
          break;
        case 'retire':
          if (me(e.car) && (state === 'racing' || state === 'countdown')) {
            state = 'finishing';
            finishTimer = 0;
            input.capture = false; input.clear();
            ui.banner(`RETIRED  —  ${e.reason.toUpperCase()}`, 'warn');
            // a crash ends the qualifying session (the best lap so far counts), a time trial just starts again
            if (quali) laterInRace(() => quali && endQuali(), 1800);
            else if (race.trial) laterInRace(() => beginRace(), 1800);
          } else if (!me(e.car) && state === 'racing') {
            ui.toast(`${e.car.code} OUT  •  ${e.reason}`, 'bad', 2600);
          }
          break;
        default: break;
      }
    }
  }

  // ------------------------------------------------------------------ car setup, auto setup
  let suView = { running: false, progress: null, result: null };
  let suStop = false;
  // the weather this race will have: the title screen's, or the career round's
  const raceWeather = () => { const cr = careerRun && loadCareer(); const e = cr && !cr.champ.done && cr.champ.calendar[cr.champ.round]; return e ? careerRaceSettings(cr).weather || e.weather : settings.weather; };
  const condOf = () => conditionsFor(raceWeather(), settings.startTyre);
  const autoKey = () => [track.id, raceWeather(), settings.startTyre, settings.physics, settings.tc, settings.abs, settings.stab].join('|');
  const curSetup = () => clampSetup(settings.setups[track.id] || DEFAULT_SETUP);
  function renderSetup() {
    ui.renderSetup({ ...suView, setup: curSetup(), trackName: track.profile.name, conditions: `${condOf().label}, ${condOf().tyre} tyres`, autoRace: settings.autoSetup });
  }
  function storeSetup(s) { settings.setups = { ...settings.setups, [track.id]: clampSetup(s) }; saveSettings(settings); cb.settingsChanged(settings, 'setup'); }
  /** Runs the auto setup for the current circuit and conditions; resolves with the result (null if stopped). */
  async function runAutoSetup() {
    if (suView.running) return null;
    const cond = condOf();
    suView = { running: true, progress: { done: 0, total: 26 }, result: null };
    suStop = false;
    renderSetup();
    const opts = { trackId: track.id, tyre: cond.tyre, wet: cond.wet, rain: cond.rain, teamId: settings.teamId, physics: settings.physics,
      aids: { tc: settings.tc, abs: settings.abs, stab: settings.stab }, seed: 7 };
    const r = await autoSetup(opts, (p) => { suView.progress = p; if (!ui.el.setup.hidden) renderSetup(); }, () => suStop || disposed);
    suView.running = false;
    if (disposed) return null;
    r.conditions = `${cond.label}, ${cond.tyre}`;
    storeSetup(r.setup);
    const cache = loadAutoCache(); cache[autoKey()] = r; saveAutoCache(cache);
    suView.result = r;
    renderSetup();
    return r;
  }
  function setupAction(act, v) {
    audio.init();
    if (act === 'open') { if (state !== 'title') return; suView = { running: false, progress: null, result: loadAutoCache()[autoKey()] || null }; renderSetup(); ui.show('setup'); return; }
    if (act === 'close') { if (suView.running) suStop = true; ui.show(state === 'results' ? 'results' : state === 'paused' ? 'pause' : 'title'); return; }
    if (act === 'stop') { suStop = true; return; }
    if (suView.running) return;
    if (act === 'auto') runAutoSetup();
    if (act === 'reset') { storeSetup(DEFAULT_SETUP); suView.result = null; }
    if (act === 'toggleAuto') { settings.autoSetup = !settings.autoSetup; saveSettings(settings); }
    if (act === 'step') {
      const s = curSetup();
      s[v.field] += v.dir;
      storeSetup(s); suView.result = null;
    }
    renderSetup();
  }

  // ------------------------------------------------------------------ skins (car, driver, wheels)
  let skinPreview = false;
  let previewVehicle = null;   // skins screen: show the player's car as 'kart' or 'formula' (null = the circuit's)
  const teamOf = () => TEAMS.find((t) => t.id === settings.teamId) || TEAMS[0];
  function renderSkin() { ui.renderSkin({ skin: settings.skin, team: teamOf(), owner: isOwner(), vehicle: previewVehicle || track.vehicle || 'formula' }); }
  function skinAction(act, v) {
    audio.init();
    if (act === 'open') { if (state !== 'title') return; skinPreview = true; previewVehicle = null; renderSkin(); ui.show('skin'); return; }
    if (act === 'close') { skinPreview = false; if (previewVehicle) { previewVehicle = null; setupRace(); } ui.show('title'); return; }
    if (act === 'preview') { previewVehicle = v.v === 'kart' ? 'kart' : 'formula'; setupRace(); renderSkin(); return; }
    if (act !== 'set') return;
    const owned = (k, val) => !((k === 'pattern' && val === 'signature') || (k === 'finish' && val === 'holo')) || isOwner();
    if (v.k === 'preset') {
      if (v.v === 'team') settings.skin = null;
      else if (v.v === 'signature') { if (!isOwner()) return; settings.skin = cleanSkin(SIGNATURE_SKIN); }
      else { const p = SKIN_PRESETS.find((x) => x.id === v.v); if (!p) return; settings.skin = cleanSkin(p); }
    } else {
      if (!owned(v.k, v.v)) return;
      const t = teamOf();
      const base = settings.skin || cleanSkin({ color: t.color, accent: t.accent });
      settings.skin = cleanSkin({ ...base, [v.k]: v.v });
    }
    saveSettings(settings);
    cb.settingsChanged(settings, 'skin');
    if (state === 'title') setupRace();   // repaint the cars on the grid
    renderSkin();
  }

  // ------------------------------------------------------------------ hub + first-start welcome
  const STORE_WELCOME = 'rove.welcome.v1';
  const STORE_TUTORIAL = 'rove.tutorial.v1';
  const tutorialDone = () => { try { return localStorage.getItem(STORE_TUTORIAL) === '1'; } catch (e) { return true; } };
  /** The hub tiles' subtitles: what Quick race will be, where the career stands. */
  function syncHub() {
    const name = (TRACKS.find((t) => t.id === settings.track) || TRACKS[0]).name;
    const lvl = (DIFFICULTY[settings.difficulty] || DIFFICULTY.normal).label;
    const c = loadCareer();
    let career = 'Start in karts, climb to the Grand Prix';
    if (c) career = c.champ.done ? `Season ${c.year} over: choose what comes next` : `${SERIES[c.tier].short} · season ${c.year} · round ${c.champ.round + 1} of ${c.champ.calendar.length}`;
    ui.setHubInfo({ quick: `${name} · ${settings.laps} lap${settings.laps > 1 ? 's' : ''} · ${lvl} opponents`, career });
    ui.setLocked(!tutorialDone());   // everything waits for the tutorial
  }
  {
    const show0 = ui.show.bind(ui);
    ui.show = (name) => { if (name === 'title') { syncHub(); ui.setTitleView('hub'); } show0(name); };
  }
  let wc = null;   // { step } while the welcome is open
  const wcDevice = () => (ui.touchMode ? 'touch' : input.padId ? 'pad' : 'keys');
  function renderWelcome() { ui.renderWelcome({ step: wc.step, device: wcDevice(), controls: settings.controls, autoGas: settings.autoGas }); }
  function welcomeAction(act, v = {}) {
    audio.init();
    if (act === 'open') { wc = { step: 0 }; renderWelcome(); ui.show('welcome'); return; }
    if (!wc) return;
    if (act === 'next') { wc.step = Math.min(2, wc.step + 1); renderWelcome(); return; }
    if (act === 'menu') { wc = null; ui.show('title'); return; }
    if (act === 'back') { wc.step = Math.max(0, wc.step - 1); renderWelcome(); return; }
    if (act === 'controls') {
      settings.controls = v.v; saveSettings(settings); ui.syncSettings(); cb.settingsChanged(settings, 'controls'); renderWelcome(); return;
    }
    try { localStorage.setItem(STORE_WELCOME, '1'); } catch (e) { /* ignore */ }
    if (act === 'start') { wc = null; startTutorial(); return; }
    if (act === 'firstRace') {
      // after the tutorial: the first real race, an easy one with every help on and the engineer's tips
      wc = null;
      Object.assign(settings, { mode: 'race', track: 'park', laps: 2, difficulty: 'easy', weather: 'dry', quali: 'off', line: true, tc: true, abs: true, stab: true, physics: 'sim', coach: true });
      saveSettings(settings); ui.syncSettings();
      if (track.id !== 'park') { loadTrack('park'); setupRace(); }
      beginRace();
    }
  }
  const welcomeDone = () => tutorialDone();

  // ---- the tutorial (mandatory before anything else): a guided lap alone on Rove Park
  let tut = null;   // { step, t, brakeV, missed, resetUsed, msgT }
  function startTutorial() {
    Object.assign(settings, { track: 'park', weather: 'dry', line: true, tc: true, abs: true, stab: true, physics: 'sim', coach: true });
    if (ui.touchMode) settings.autoGas = true;
    saveSettings(settings); ui.syncSettings(); cb.settingsChanged(settings, 'autoGas');
    if (track.id !== 'park') loadTrack('park');
    careerRun = false;
    startRace({ ...raceSettings(), mode: 'trial', track: 'park', weather: 'dry' });
    disposeGhostCar(); ghost = null;
    tut = { step: 0, t: 0, brakeV: 0, missed: 0, resetUsed: false, done: 0 };
    ui.root.classList.add('tutorial');   // a clean HUD: no timing tower, no ghost box
  }
  const TUT_STEPS = 5;
  /** The tutorial's instruction for this frame; moves on when the player has done it. */
  function tutorialStep(p, dt) {
    tut.t += dt;
    const touch = ui.touchMode, n = `${tut.step + 1}/${TUT_STEPS}  •  `;
    const next = () => { tut.step++; tut.t = 0; audio.beep(880, 0.12, 0.12); vibrate(25); };
    switch (tut.step) {
      case 0:   // gas
        if (p.speed * 3.6 > 90) next();
        return n + (touch && settings.autoGas ? 'THE CAR ACCELERATES BY ITSELF  •  LET IT RUN' : touch ? 'HOLD THE GAS BUTTON ON THE RIGHT' : 'HOLD ↑ TO ACCELERATE');
      case 1:   // steer, until the first braking point comes up
        if (mustBrake(track, p)) { tut.brakeV = p.speed; next(); }
        return n + (touch ? (settings.controls === 'tilt' ? 'TILT THE PHONE TO STEER  •  STAY ON THE ROAD' : 'STEER WITH YOUR LEFT THUMB  •  STAY ON THE ROAD') : 'STEER WITH ← →  •  STAY ON THE ROAD');
      case 2: {   // brake for a corner
        if (p.brake > 0.5 && p.speed < tut.brakeV * 0.8) { next(); ui.toast('GOOD BRAKING!', 'good', 1600); }
        else if (!mustBrake(track, p) && p.brake < 0.2 && tut.t > 2.5) { tut.step = 1; tut.missed++; ui.toast('TOO LATE  •  BRAKE AT THE NEXT CORNER', 'bad', 1800); }
        return n + (touch ? 'BRAKE NOW  •  PRESS BRAKE ON THE RIGHT' : 'BRAKE NOW  •  HOLD ↓');
      }
      case 3:   // finish the lap on the racing line
        if (p.lapsDone >= 1) next();
        return n + 'FOLLOW THE LINE  •  GREEN GO  •  RED BRAKE  •  FINISH THE LAP';
      case 4:   // reset
        if (tut.resetUsed) { next(); endTutorial(); return ''; }
        return n + (touch ? 'IF YOU EVER GET STUCK: TAP ⟲  •  TRY IT NOW' : 'IF YOU EVER GET STUCK: PRESS R  •  TRY IT NOW');
      default: return '';
    }
  }
  function endTutorial() {
    tut = null;
    ui.root.classList.remove('tutorial');
    try { localStorage.setItem(STORE_TUTORIAL, '1'); } catch (e) { /* ignore */ }
    setTimeout(() => {
      quitToTitle();
      wc = { step: 3 }; renderWelcome(); ui.show('welcome');
    }, 900);
  }

  // ------------------------------------------------------------------ career
  let garage = false;          // the career screens show the car in its pit box
  /** Put the next round's circuit up and park the cars in front of their garages. */
  function enterGarage() {
    const c = loadCareer(), tid = c && !c.champ.done ? c.champ.calendar[c.champ.round].track : track.id;
    if (state !== 'title') quitToTitle(true);
    if (c) careerRun = true;
    if (tid !== track.id) loadTrack(tid);
    const rs = raceSettings(); if (c) rs.teamId = c.teamId;
    setupRace(rs);
    race.cars.forEach((car) => { const s = world.pits.spot(car.team.id); car.place(s.x, s.z, s.heading); car.q = track.query(s.x, s.z, -1, car.q); car.y = car.q.h || s.y; });
    garage = true; rig.pos.set(0, 0, 0);
  }
  function leaveGarage() { garage = false; rig.pos.set(0, 0, 0); }
  let careerRun = false;       // the current / next race is a career round
  let retireArmed = false;
  /** The loaded circuit as an SVG path in a 100 x 100 box, for the career's weekend header. */
  function trackOutline() {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; const { cx, cz, N } = track;
    for (let i = 0; i < N; i++) { x0 = Math.min(x0, cx[i]); x1 = Math.max(x1, cx[i]); z0 = Math.min(z0, cz[i]); z1 = Math.max(z1, cz[i]); }
    const k = 92 / Math.max(x1 - x0, z1 - z0), P = (i) => `${(50 + (cx[i] - (x0 + x1) / 2) * k).toFixed(1)} ${(50 + (cz[i] - (z0 + z1) / 2) * k).toFixed(1)}`;
    let d = `M${P(0)}`; for (let i = 6; i < N; i += 6) d += `L${P(i)}`;
    return { d: `${d}Z`, start: P(0).split(' ') };
  }
  function renderCareer() {
    const c = loadCareer();
    ui.renderCareer(c ? { ...careerView(c), confirmRetire: retireArmed, outline: trackOutline() } : null);
    if (c) markRead(c);   // shown once as new, then read
  }
  function careerAction(act, v = {}) {
    audio.init();
    if (act === 'open') { retireArmed = false; enterGarage(); renderCareer(); ui.show('career'); return; }
    if (act === 'back') { retireArmed = false; careerRun = false; leaveGarage(); if (settings.track !== track.id) loadTrack(settings.track); quitToTitle(); return; }
    if (act === 'start') { newCareer({ name: v.name || settings.netName, num: v.num }); enterGarage(); renderCareer(); return; }
    if (act === 'race') { careerRun = true; beginRace(); return; }
    if (act === 'choice') { const c = loadCareer(); if (c) { weekendChoice(c, v.k, v.v); renderCareer(); } return; }
    // team HQ: sponsors, car development, the next season
    if (['sponsor', 'design', 'fit', 'repair', 'scrap', 'build'].includes(act)) {
      const c = loadCareer();
      if (!c) return;
      const base = LADDER[c.tier].part;
      let err = '', ok = '';
      if (act === 'sponsor') { err = signSponsor(c, v.id); ok = 'Sponsor signed'; }
      if (act === 'design') { err = startDesign(c, base, v); ok = 'Design started: the part arrives after the next race(s)'; }
      if (act === 'fit') { err = fitPart(c, v.id); ok = 'Part fitted'; }
      if (act === 'build') { err = startBuilding(c, v.id); ok = 'Construction started'; }
      if (act === 'repair') { err = repairPart(c, base, v.id); ok = 'Part rebuilt'; }
      if (act === 'scrap') { const r = scrapPart(c, base, v.id); err = r.err; ok = `Part sold for $${r.value || 0}k`; }
      if (err) ui.toast(err, 'bad', 2600);
      else { saveCareer(c); ui.toast(ok, 'good', 2200); }
      renderCareer();
      return;
    }
    if (act === 'season') { const c = loadCareer(); if (c && c.champ.done) { nextSeasonFor(c, v.up); enterGarage(); renderCareer(); } return; }
    if (act === 'retire') {
      if (!retireArmed) { retireArmed = true; renderCareer(); return; }
      clearCareer(); retireArmed = false; careerRun = false; enterGarage(); renderCareer();
    }
  }
  function nextSeasonFor(c, up) {
    nextSeason(c, up);
    ui.toast(`Season ${c.year}: ${SERIES[c.tier].name}`, 'good', 2600);
  }

  // ------------------------------------------------------------------ championship
  function renderChamp(c) {
    if (!c) { ui.renderChamp(null); return; }
    const name = (id) => (TRACKS.find((t) => t.id === id) || {}).name || id;
    ui.renderChamp({ round: c.round, rounds: c.calendar.length, done: c.done, nextTrack: c.done ? '' : name(c.calendar[c.round]), drivers: driverTable(c), teams: teamTable(c) });
  }
  /** Championship mode on the title screen: show the standings and put the next round's circuit up. */
  function syncChamp() {
    if (settings.mode !== 'champ') { ui.renderChamp(null); ui.el.champTable.hidden = true; return; }
    const c = loadChamp();
    renderChamp(c);
    ui.el.champTable.hidden = true;
    const tid = c ? roundTrack(c) : TRACKS[0].id;
    if (tid && tid !== track.id && state === 'title') { settings.track = tid; saveSettings(settings); ui.syncSettings(); loadTrack(tid); setupRace(); }
  }

  // ------------------------------------------------------------------ race start: auto setup -> qualifying -> race
  let quali = null;      // { laps, best, max, seed, setup } while the player's qualifying session runs
  async function beginRace() {
    audio.init();
    if (netGame) return;
    const mode = careerRun ? 'race' : settings.mode;
    if (careerRun) {
      const cr = loadCareer();
      if (!cr || cr.champ.done) { careerAction('open'); return; }
      const tid = cr.champ.calendar[cr.champ.round].track;
      if (tid !== track.id) { if (state !== 'title') quitToTitle(true); loadTrack(tid); }
    } else if (settings.mode === 'champ') {
      let c = loadChamp();
      if (!c || c.done) c = newChamp(settings);
      const tid = roundTrack(c);
      if (tid !== track.id) { if (state !== 'title') quitToTitle(); settings.track = tid; saveSettings(settings); ui.syncSettings(); loadTrack(tid); }
    } else if (settings.track !== track.id) {   // a career round left its own circuit loaded
      if (state !== 'title') quitToTitle();
      loadTrack(settings.track);
    }
    if (settings.autoSetup && mode !== 'trial') {
      const cached = loadAutoCache()[autoKey()];
      if (cached) storeSetup(cached.setup);
      else {
        ui.show('setup');
        const r = await runAutoSetup();
        if (!r || ui.el.setup.hidden) return;   // stopped or the screen was closed
      }
    }
    const fixedGrid = careerRun && (raceSettings().gridOrder || []).length;   // a weekend event sets the grid
    if (settings.quali === 'on' && mode !== 'trial' && !fixedGrid) { startQuali(); return; }
    startRace();
  }
  function startQuali() {
    const cond = conditionsFor(raceWeather(), 'soft');
    const rs = raceSettings();
    startRace({ ...rs, mode: 'trial', startTyre: cond.tyre });
    quali = { laps: 0, best: Infinity, max: 3, rs };
    disposeGhostCar(); ghost = null;
    ui.setTrial(true, Infinity, Infinity);
    laterInRace(() => quali && ui.banner('QUALIFYING  •  3 LAPS  •  BEST LAP COUNTS', 'info'), 600);
    laterInRace(() => quali && ui.banner(''), 3600);
  }
  function onQualiLap(e) {
    recorder.reset();
    audio.lap();
    quali.laps++;
    // track limits do not count in qualifying: every lap stands
    const pb = e.time < quali.best;
    if (pb) quali.best = e.time;
    ui.toast(`LAP ${quali.laps}/${quali.max}  ${formatTime(e.time)}${pb ? '  •  BEST' : ''}`, pb ? 'good' : '', 2600);
    ui.setTrial(true, Infinity, quali.best);
    if (quali.laps >= quali.max) laterInRace(() => quali && endQuali(), 1200);
  }
  let qView = null;
  async function endQuali() {
    const q = quali;
    quali = null;
    state = 'quali';
    input.capture = false; input.clear();
    audio.setActive(false);
    ui.showHUD(false); ui.hideLights(); ui.banner('');
    const grid = new Race(track, q.rs);        // the race that will be run: same seed, same AI line-up
    const cond = conditionsFor(raceWeather(), 'soft');
    const total = grid.cars.filter((c) => !c.human).length;
    qView = { running: true, myTime: q.best, done: 0, total };
    ui.renderQuali(qView); ui.show('quali');
    const ai = await aiQualifying(grid, { trackId: track.id, tyre: cond.tyre, wet: cond.wet, rain: cond.rain, seed: q.rs.seed, teamPerf: q.rs.teamPerf }, (done) => { qView.done = done; if (state === 'quali') ui.renderQuali(qView); });
    if (disposed || state !== 'quali') return;
    const times = [...ai, { id: grid.player.id, code: grid.player.code, time: q.best }]
      .sort((a, b) => a.time - b.time);
    const rows = times.map((t) => { const c = grid.cars.find((x) => x.id === t.id); return { ...t, name: c.name, color: c.team.color, me: c.human }; });
    qView = { running: false, grid: rows, myPos: rows.findIndex((r) => r.me) + 1, rs: { ...q.rs, gridOrder: times.map((t) => t.id) } };
    ui.renderQuali(qView);
  }
  function qualiAction(act) {
    if (act === 'start' && qView && !qView.running) {
      const rs = qView.rs, pole = qView.grid[0].code;
      qView = null;
      startRace(rs);
      race.gridPole = pole;
    }
  }

  function onTrialLap(e) {
    const prevBest = loadTrialBest();
    const rec = recorder.finish(e.time, race.player.team.id);
    recorder.reset();
    audio.lap();
    if (e.time < prevBest && !flags.cheated) {
      saveTrialBest(e.time);
      ghost = rec; saveGhost(rec, storeSuffix); spawnGhostCar();
      const before = isFinite(prevBest) ? medalFor(track.profile, prevBest) : null, now = medalFor(track.profile, e.time);
      if (now && (!before || before.id !== now.id)) {
        ui.banner(`${now.label.toUpperCase()} MEDAL!`, 'info'); vibrate([60, 60, 120]);
        setTimeout(() => ui.banner(''), 2600);
      }
      const delta = isFinite(prevBest) ? `  −${(prevBest - e.time).toFixed(3)}` : '';
      ui.toast(`NEW BEST  ${formatTime(e.time)}${delta}`, 'purple', 3200);
    } else {
      ui.toast(`LAP ${e.lap}  ${formatTime(e.time)}   +${(e.time - prevBest).toFixed(3)}`, '', 2600);
    }
    ui.setTrial(true, ghost ? ghost.time : Infinity, loadTrialBest());
  }

  // ------------------------------------------------------------------ corner analysis (player telemetry)
  function buildCorners() {
    const L = track.line, N = track.N, f = L.fast;
    corners = [];
    for (let i = 0; i < N; i++) {
      if (!(f[i] < 62 && f[i] <= f[(i + N - 1) % N] && f[i] <= f[(i + 1) % N])) continue;
      // a real corner: at least 10 m/s slower than the fastest point in the 250 m before it
      let before = 0;
      for (let k = 1; k <= 80; k++) before = Math.max(before, f[(i - k + N) % N]);
      if (before - f[i] >= 10) corners.push({ i, line: f[i], best: Infinity, cur: Infinity });
    }
    corners.forEach((c, k) => { c.n = k + 1; });
  }
  function resetCorners() { corners.forEach((c) => { c.best = Infinity; c.cur = Infinity; }); }
  function trackCorners(p) {
    if (!p || p.q.i === undefined) return;
    const N = track.N;
    for (const c of corners) {
      let d = p.q.i - c.i; if (d > N / 2) d -= N; else if (d < -N / 2) d += N;
      if (Math.abs(d) <= 25) c.cur = Math.min(c.cur, p.speed);
      else if (d > 25 && d < 60 && c.cur < Infinity) { c.best = Math.max(c.best === Infinity ? 0 : c.best, c.cur); c.cur = Infinity; }
    }
  }
  function cornerRows() {
    return corners.map((c) => ({ n: c.n, you: c.best === Infinity ? null : Math.round(c.best * 3.6), line: Math.round(c.line * 3.6) }));
  }

  function finalizeRace() {
    // multiplayer: the rest of the race is fast-forwarded in the shared tick from a confirmed state, so every
    // client arrives at the same classification whenever it gets here
    if (!netGame) race.finishAll();   // (usually done already, see finishSome)
    else if (netAllDone()) race.finishAll(race.finishCap(), TICK);
    if (netGame) { ui.banner(''); netGame.lobby.racing = false; }
    const results = race.results();
    const p = race.player;
    const careerRace = !netGame && careerRun && !race.trial;
    const champRace = !netGame && !careerRun && settings.mode === 'champ' && !race.trial;
    const prev = loadRecord();
    let newRecord = false;
    if (!flags.cheated && isFinite(p.bestLap) && p.bestLap < prev) { saveRecord(p.bestLap); newRecord = true; }
    // career stats
    const st = loadStats();
    const me = results.find((r) => r.car === p);
    const level = race.settings.difficulty || settings.difficulty;   // career and season races have their own
    const prevPos = st.bestPos[level];
    st.races++;
    if (me.finished && me.pos === 1) st.wins++;
    if (me.finished && me.pos <= 3) st.podiums++;
    if (me.finished && (!prevPos || me.pos < prevPos)) st.bestPos[level] = me.pos;
    if (!flags.cheated) saveStats(st);
    const heat = careerRace && !flags.cheated && !!loadCareer() && !isFinal(loadCareer());
    if (heat) results.forEach((r, k) => { r.points = r.finished ? HEAT_POINTS[k] || 0 : 0; });
    ui.showResults(results, p, race.laps, newRecord);
    let champ = champRace ? loadChamp() : null;
    if (champ && !champ.done && champ.calendar[champ.round] === track.id && !flags.cheated) {
      champ = recordRound(champ, track.id, results, race.gridPole || null);
      ui.toast(champ.done ? 'Season complete!' : `Championship: round ${champ.round} of ${champ.calendar.length} done`, 'good', 3000);
    }
    renderChamp(champRace ? champ : null);
    ui.el.champTable.hidden = !(champRace && champ);
    ui.setText(ui.el.againBtn, champRace ? (champ && champ.done ? 'New season' : 'Next round') : 'Race again');
    ui.showCareerResult(null);
    if (careerRace) {
      let cr = loadCareer();
      if (cr && !cr.champ.done && cr.champ.calendar[cr.champ.round].track === track.id && !flags.cheated) {
        const wx = race.weather;
        const info = recordCareerRace(cr, track.id, results, race.gridPole || null, {
          grid: p.slot + 1, tl: p.tlCount || 0, flashbacks: fb.used, tyreLeft: Math.min(p.tyres.wearF, p.tyres.wearR),
          wet: !!wx && (wx.mode === 'rain' || wx.mode === 'wet' || wx.wetAvg > 0.3), trackName: track.profile.name,
          damage: p.damage || 0,
        });
        cr = loadCareer();
        ui.showCareerResult(info);
        if (info.seasonOver) ui.toast(`Season over: championship P${info.champPos}`, 'good', 3500);
      }
      if (cr) { renderChamp(cr.champ); ui.el.champTable.hidden = false; }
      ui.setText(ui.el.againBtn, heat ? 'Service break' : 'Career');
    }
    const rows = cornerRows();
    ui.showCorners(rows);
    try { localStorage.setItem('rove.telemetry.v1' + storeSuffix, JSON.stringify({ date: Date.now(), track: track.id, laps: race.laps, best: p.bestLap, corners: rows })); } catch (e) { /* ignore */ }
    const lvl = (DIFFICULTY[level] || DIFFICULTY.normal).label;
    const bp = st.bestPos[level];
    if (bp) ui.el.resMsg.textContent += ` Best on ${lvl}: P${bp}${prevPos && bp < prevPos ? ' (new!)' : ''}.`;
    ui.showHUD(false); ui.hideLights();
    ui.show('results');
    state = 'results';
    updateLineVisibility();
    checkPortrait();
    audio.setActive(false);
    fx.reset();
    updateCockpitVisibility();
    rig.setMode(0);
    rig.blend = 1.5;
  }

  // ------------------------------------------------------------------ HUD
  const ORDER_BUF = [];
  function updateHud(dt) {
    const p = race.player;
    const order = race.order;
    const ahead = p.pos > 1 ? order[p.pos - 2] : null;
    const behind = p.pos < order.length ? order[p.pos] : null;
    ORDER_BUF.length = 0;
    for (let i = 0; i < order.length; i++) {
      const c = order[i];
      ORDER_BUF.push({ code: c.code, color: c.team.color, gap: c.gapLeader, isPlayer: c.isPlayer, finished: c.finished, inPit: !c.finished && (c.limiter || c.inPitCrew), compound: c.tyres.compound, retired: c.retired });
    }
    ui.updateHUD({
      pos: p.pos, total: order.length, lap: p.lapsDone + 1, laps: race.laps,
      time: Math.max(0, race.time), last: p.lastLap, best: p.bestLap,
      speedKmh: p.speed * 3.6, gear: p.gear, rpm: Math.min(1, Math.max(0, p.rpmNorm)),
      ahead: ahead ? { code: ahead.code, t: p.gapAhead } : null,
      behind: behind ? { code: behind.code, t: behind.gapAhead } : null,
      limiter: p.limiter, tow: p.tow > 0.3, camName: rig.modeName, order: ORDER_BUF,
      wx: race.weather ? { mode: race.weather.mode, rain: race.weather.rain, wet: race.weather.wetAvg, wetHere: p.wet || 0, text: forecast(race.weather, race.time), tyre: p.tyres.compound, rainTyre: isRainTyre(p.tyres.compound) } : null,
    });
    ui.drawMinimap(race.cars, p);
    ui.updateCar(p, p.pit.plan, race.wearMult > 0, race.rc ? race.rc.drsEnabled : false);
    const ps = p.pit;
    ui.setPitStop(ps.state === 'service' ? { t: Math.max(0, ps.t), total: ps.total, text: `${COMPOUNDS[ps.plan].label} tyres${ps.repair ? ' + front wing' : ''}` } : null);
    if (ui.touchMode) ui.setSteerViz(p.steer);

    // wrong way / stuck hints
    if (state === 'racing') {
      const q = p.q;
      const diff = Math.abs(wrapAngle(p.heading - Math.atan2(q.tx, q.tz)));
      if (diff > 2.1 && p.speed > 3) wrongWay += dt; else wrongWay = Math.max(0, wrongWay - dt * 2);
      if (tut) tutorialStep(p, dt);   // advances silently: no hint banner at the top
      else if (wrongWay > 1.0) ui.banner('WRONG WAY', 'warn');
      else if (p.giveBack && p.giveBack.length) {
        const g = p.giveBack[0];
        ui.banner(`GIVE THE PLACE BACK TO ${g.car.code}  •  ${Math.max(0, Math.ceil(g.deadline - race.time))}s`, 'warn');
      } else if (netGame && netGame.waitText) ui.banner(netGame.waitText, 'info');
      else if (neutralBanner()) ui.banner(neutralBanner(), 'yellow');
      else if (p.blue) ui.banner('BLUE FLAG  •  LET THE LEADERS PASS', 'blue');
      else if (p.stuckTimer > 4) ui.banner(ui.touchMode ? 'TAP ⟲ TO RESET ON TRACK' : 'PRESS R TO RESET ON TRACK', 'info');
      else if (pitHint(p)) ui.banner(pitHint(p), 'info');
      else if (!ui.el.banner.textContent.startsWith('FINAL')) ui.banner('');
    }
  }

  /**
   * Does a corner ahead need the brakes now? The racing line's speed profile already contains the braking
   * zones: brake when the car is faster than the line will be after a short reaction time.
   */
  function mustBrake(tr, p) {
    const line = tr.line, N = tr.N, ds = tr.length / N;
    const vl = line.speed[(p.q.i + Math.round((p.speed * 0.45) / ds)) % N];
    return p.speed > vl * 1.04 + 1;
  }
  // ---- beginner coach: the engineer's tips on the radio in the first races (settings.coach, Settings)
  const coach = { on: false, msg: '', hold: 0, brakes: 0, offT: 0 };
  function startCoach() {
    coach.on = !!settings.coach && !netGame && loadStats().races < 3 && !tut;
    coach.msg = ''; coach.hold = 0; coach.brakes = 0; coach.offT = 0;
  }
  /** A tip for this frame, or '' (a tip stays up for a moment so it can be read). */
  function coachHint(p, dt) {
    if (!coach.on || p.finished) return '';
    coach.hold = Math.max(0, coach.hold - dt);
    const say = (msg, t = 1.6) => { coach.msg = msg; coach.hold = t; return msg; };
    if (coach.hold > 0 && coach.msg) return coach.msg;
    coach.msg = '';
    const t = race.time;
    if (t < 7) return say(ui.touchMode ? (settings.autoGas ? 'GAS IS AUTOMATIC  •  STEER WITH YOUR LEFT THUMB' : 'HOLD GAS ON THE RIGHT  •  STEER WITH YOUR LEFT THUMB') : 'HOLD ↑ FOR GAS  •  STEER WITH ← →', 0.5);
    // off the road: back onto the asphalt
    coach.offT = p.surface === 'grass' || p.surface === 'gravel' ? coach.offT + dt : 0;
    if (coach.offT > 0.8) return say('OFF THE TRACK  •  STEER BACK ONTO THE ROAD', 1.2);
    // a corner is coming much faster than the car can take it, and the player is not braking: brake now
    if (p.lapsDone < 2 && p.brake < 0.3 && p.speed > 12) {
      if (mustBrake(track, p)) { coach.brakes++; return say(ui.touchMode ? 'BRAKE NOW  •  THE LINE TURNS RED' : 'BRAKE NOW (↓)  •  THE LINE TURNS RED', 1.1); }
    }
    return '';
  }

  /** "Box this lap" call from the pit wall when tyres are gone or the wing is broken. */
  function pitHint(p) {
    if (p.pit.state !== 'none' || p.finished) return '';
    if (p.pit.want) return p.q.u > -1000 && p.q.u < -330 ? `BOX BOX  •  ${COMPOUNDS[p.pit.plan].label.toUpperCase()}  •  PIT ENTRY ON THE RIGHT ▸` : '';
    if (race.trial) return '';
    // FIA: second compound still missing and the race is running out
    if (race.rules && race.rules.mandatoryCompounds && compoundsUsed(p) < 2 && race.laps - p.lapsDone <= Math.max(1, Math.ceil(race.laps / 2)) && p.q.u > -1000 && p.q.u < -330)
      return 'MANDATORY STOP: FIT A DIFFERENT COMPOUND  •  PIT ENTRY ON THE RIGHT ▸';
    if (race.laps - p.lapsDone < 2) return '';
    const u = p.q.u;
    if (!(u > -1000 && u < -330)) return '';
    const worn = race.wearMult > 0 && Math.min(p.tyres.wearF, p.tyres.wearR) < 0.38;
    if (!worn && p.damage < 0.35) return '';
    return `BOX THIS LAP${worn ? '' : ' — WING DAMAGE'}  •  PIT ENTRY ON THE RIGHT ▸`;
  }

  // ------------------------------------------------------------------ download / install
  // The build is one self-contained HTML file, so the page itself is the whole game.
  const online = location.protocol === 'https:' || location.protocol === 'http:';
  if (!online) ui.root.querySelectorAll('.dl-only').forEach((b) => { b.hidden = true; });   // already a local copy
  async function downloadGame() {
    try {
      const res = await fetch(location.href.split('#')[0], { cache: 'no-cache' });
      const blob = new Blob([await res.text()], { type: 'text/html' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'rove-racing.html';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      ui.toast('Saved rove-racing.html  •  open it in a browser to play offline', 'good', 4000);
    } catch (e) { ui.toast('Download failed - try again online', 'bad', 3000); }
  }
  let installEvent = null;
  const installBtn = ui.root.querySelector('[data-act="install"]');
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; installBtn.hidden = false; });
  window.addEventListener('appinstalled', () => { installBtn.hidden = true; ui.toast('Installed  •  start it from your home screen', 'good', 3000); });
  async function installApp() {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice.catch(() => null);
    installEvent = null; installBtn.hidden = true;
  }
  // offline app: the service worker serves the cached game and fetches updates for the next start
  if (online && 'serviceWorker' in navigator && location.hostname !== 'localhost') {
    navigator.serviceWorker.register('./sw.js').catch(() => { /* no offline mode */ });
  }

  // ------------------------------------------------------------------ multiplayer
  let netGame = null;      // { lobby, session, ... } while a multiplayer race runs
  let netMenu = false;     // pause / pit menu open over a running multiplayer race
  let netAccum = 0;
  let lobby = null;
  const netProfile = () => ({ teamId: settings.teamId, tc: settings.tc, abs: settings.abs, stab: settings.stab, gearbox: settings.gearbox, startTyre: settings.startTyre, setups: settings.setups, skin: settings.skin });
  const netRaceSettings = () => ({ track: settings.track, laps: settings.laps, difficulty: settings.difficulty, weather: settings.weather, wear: settings.wear, damage: settings.damage, physics: settings.physics });
  const ICE = (() => {
    const list = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
    try { const t = JSON.parse(localStorage.getItem('rove.turn.v1') || 'null'); if (t && t.urls) list.push(t); } catch (e) { /* ignore */ }
    return list;
  })();

  function lobbyEvents() {
    return {
      iceServers: ICE,
      currentTick: () => (netGame ? netGame.session.tick : 0),
      onUpdate: (l) => ui.renderLobby(lobbyView(l)),
      onStart: (msg) => startNetRace(msg),
      onInput: (id, k, list, a) => {
        if (!Array.isArray(list)) return;
        if (!netGame) { list.forEach((p, j) => netEarly.push([id, k + j, p, performance.now()])); if (netEarly.length > 2000) netEarly.splice(0, 1000); return; }
        const s = netGame.session;
        if (s.dropped.has(id)) return;   // the AI drives that car now
        list.forEach((p, j) => s.receive(id, k + j, p));
        if (a !== undefined) s.remoteAdv.set(id, a);
      },
      confirmedOf: (id) => (netGame ? netGame.session.confirmed.get(id) : null),
      tailOf: (id, c) => (netGame ? netGame.session.tail(id, c) : null),
      onDrop: (id, k, why, conf, tail) => {
        if (!netGame) return;
        const s = netGame.session;
        netGame.drops.push([id, k]);
        // same inputs of that car on every client, the AI from the same tick (even if we are already past it)
        if (!s.dropHuman(id, k, conf, tail)) netGame.diverged = true;
        const c = race.cars.find((x) => x.id === id);
        if (id === s.localId) {
          ui.toast('YOUR CONNECTION WAS TOO SLOW  •  THE AI DRIVES YOUR CAR', 'bad', 6000);
        }
        else ui.toast(`${c ? c.code : id} ${why === 'lag' ? 'LAGGING' : 'LEFT'}  •  AI TAKES OVER`, 'bad', 3500);
      },
      onDesync: () => { if (netGame && netGame.diverged) return; ui.toast('Out of sync with the other players', 'bad', 4000); },
      onClosed: (reason) => {
        ui.toast(reason, 'bad', 5000);
        // a race without the connection cannot go on (the other cars would stand still): back to the menu
        if (netGame) { endNetRace(); quitToTitle(); ui.show('lobby'); }
        ui.renderLobby(lobbyView(lobby));
      },
      onEnd: () => { if (netGame && state !== 'results') { endNetRace(); quitToTitle(); ui.show('lobby'); } },
    };
  }
  let netEarly = [];   // inputs that arrived before our race object existed
  function lobbyView(l) {
    return { status: l.status, code: l.code, isHost: l.isHost, error: l.error, localId: l.localId, settings: l.settings, players: l.players.map((p) => ({ ...p, ping: l.pings.get(p.id) })), trackName: l.settings ? (TRACKS.find((t) => t.id === l.settings.track) || TRACKS[0]).name : '' };
  }
  function lobbyAction(act, v) {
    if (act === 'open') { ui.show('lobby'); ui.renderLobby(lobby ? lobbyView(lobby) : { status: 'idle', players: [] }); return; }
    if (act === 'host' || act === 'join') {
      if (lobby) lobby.close();
      settings.netName = String(v.name || settings.netName || 'Driver').slice(0, 16); saveSettings(settings);
      lobby = new Lobby(lobbyEvents());
      if (act === 'host') lobby.host(settings.netName, netProfile(), netRaceSettings());
      else lobby.join(v.code || '', settings.netName, netProfile());
      return;
    }
    if (act === 'start' && lobby) { lobby.setSettings(netRaceSettings()); lobby.start(); return; }
    if (act === 'leave') { if (lobby) lobby.close(); lobby = null; ui.renderLobby({ status: 'idle', players: [] }); return; }
    if (act === 'close') { ui.show('title'); return; }
  }

  function startNetRace(msg) {
    newRaceSeq();
    audio.init(); audio.setMuted(!settings.sound);
    const rs = msg.settings;
    if (rs.track !== track.id) loadTrack(rs.track);
    netAccum = 0; setNetMenu(false);
    setupRace({ ...rs, localId: msg.localId });
    const humanIds = rs.humans.map((h) => h.id);
    const drops = [];
    const session = new RollbackSession(race, humanIds, msg.localId, {
      delay: msg.delay || 3, maxRollback: 60,
      onTick: (r, t) => {
        if (t === msg.startTick) r.start();
        for (const [id, k] of drops) if (k === t) { const c = r.cars.find((x) => x.id === id); if (c) c.autopilot = true; }
      },
    });
    netGame = {
      lobby, session, drops, startTick: msg.startTick, lastHash: -1,
      // pit choices, resets and driver aids change the race: a command travels inside the next input, so everyone applies it at the same tick
      commands: [],
      command(c) { this.commands.push(c); },
      sendPit(pit) { this.command(CMD.pit(pit)); },
    };
    fb.left = 0; ui.setFlashbacks(0);   // no flashbacks in a shared race
    // only the last moments: older ones belong to a race the others were still driving
    for (const [id, k, p, at] of netEarly) if (performance.now() - at < 1500) session.receive(id, k, p);
    netEarly = [];
    state = 'countdown';
    cd = { t: 0, hold: 0, lights: 0, out: false };
    ui.show(null); ui.showHUD(true); ui.hideLights();
    ui.setLights(0, `Grid P${race.player.slot + 1}  •  multiplayer  •  ${rs.humans.length} drivers`);
    input.clear(); input.capture = true;
    rig.setMode(rig.mode); rig.snapTo(race.player);
    rig.pos.set(race.player.x + 20, 10, race.player.z + 20); rig.beginTransition(2.6);
    audio.setActive(true);
    updateCockpitVisibility(); updateLineVisibility(); checkPortrait();
  }

  /**
   * Visual smoothing of rollback corrections. When a late input moves another car, the simulation jumps;
   * the model instead keeps showing where the car was heading and slides to the corrected spot within
   * about a tenth of a second. Only the drawing is offset, never the race. Big jumps (reset, pit) snap.
   */
  const smooth = new Map();   // car id -> { x, z, h, vx, vz, yaw, ox, oz, oh }
  function smoothCorrections(dt) {
    const s = netGame.session;
    const rolled = s.stats.rollbacks !== netGame.rbSeen;
    netGame.rbSeen = s.stats.rollbacks;
    const simDt = (s.tick - (netGame.tickSeen ?? s.tick)) * TICK;
    netGame.tickSeen = s.tick;
    const k = Math.exp(-dt / 0.1);
    for (const car of race.cars) {
      if (car.id === s.localId) continue;   // own car: the camera sits on it, it never needs this
      let st = smooth.get(car.id);
      if (!st) { st = { ox: 0, oz: 0, oh: 0 }; smooth.set(car.id, st); }
      else if (rolled && simDt > 0) {
        // where the car would be without the correction vs. where it is now
        const ex = st.x + st.vx * simDt, ez = st.z + st.vz * simDt, eh = st.h + st.yaw * simDt;
        const dx = car.x - ex, dz = car.z - ez, dh = wrapAngle(car.heading - eh);
        if (dx * dx + dz * dz < 36 && Math.abs(dh) < 0.8) { st.ox -= dx; st.oz -= dz; st.oh -= dh; }
        else { st.ox = st.oz = st.oh = 0; }
      }
      st.ox *= k; st.oz *= k; st.oh *= k;
      st.x = car.x; st.z = car.z; st.h = car.heading; st.vx = car.vx; st.vz = car.vz; st.yaw = car.yawRate || 0;
      const m = models.get(car.id);
      if (m && (st.ox || st.oz || st.oh)) { m.root.position.x += st.ox; m.root.position.z += st.oz; m.root.rotation.y += st.oh; }
    }
  }

  /** Advance the shared race in fixed ticks, sending this driver's input for each. */
  function netStep(dt) {
    const s = netGame.session;
    // real elapsed time (the frame dt is capped at 50 ms): a slow frame must not make this client fall behind
    // the others, who would then have to wait for it. Up to a quarter second is caught up.
    netAccum = Math.min(netAccum + Math.max(dt, frameReal), 30 * TICK);
    // time sync: if this client runs further ahead than its peers, let a tick of real time pass unused
    if (netAccum >= TICK && (netGame.syncCooldown = (netGame.syncCooldown || 0) - 1) <= 0) {
      const wait = s.syncWait();
      if (wait > 0) { netAccum -= TICK; s.stats.syncSkips = (s.stats.syncSkips || 0) + 1; netGame.syncCooldown = 2; }
    }
    let n = 0, stalled = false;
    const out = [];   // this frame's inputs go out in one message (fewer, steadier packets)
    let first = -1, adv;
    while (netAccum >= TICK && n < 30) {
      const me = race.player;
      const ctl = state === 'finishing' || me.finished ? NO_INPUT : netMenu ? autopilotCtl() : input.read();
      if (!s.dropped.has(s.localId) && !s.inputs.get(s.localId).has(s.tick + s.delay)) {   // taken over by the AI: no more inputs
        const [k, packed] = s.localInput(ctl, netGame.commands.shift());
        if (first < 0) first = k;
        out.push(packed);
        if (k % 15 === 0) adv = s.advantage();
      }
      if (!s.advance()) { stalled = true; break; }   // waiting for a slow peer
      netAccum -= TICK; n++;
    }
    if (out.length) {
      // repeat the last few ticks in every message: the input channel is unordered and may drop a packet,
      // the next one then fills the gap (receivers ignore ticks they already have)
      const mine = s.inputs.get(s.localId);
      let from = first;
      while (from > first - INPUT_REPEAT && mine.has(from - 1)) from--;
      const list = [];
      for (let k = from; k < first; k++) list.push(mine.get(k));
      lobby.sendInput(s.localId, from, list.concat(out), adv);
    }
    // waiting for someone: say who; the host hands a car that keeps everybody waiting to the AI
    const nowMs = performance.now();   // real time: a slow device's frames must not stretch the wait
    if (!stalled) netGame.stallStart = 0; else if (!netGame.stallStart) netGame.stallStart = nowMs;
    netGame.stallT = stalled ? (nowMs - netGame.stallStart) / 1000 : 0;
    // (only drivers still racing: someone who finished may already be on the results screen)
    const late = stalled && state === 'racing' ? s.humanIds.filter((id) => { const c = race.cars.find((x) => x.id === id); return id !== s.localId && !s.dropped.has(id) && s.confirmed.get(id) <= s.minConfirmed() && c && !c.finished && !c.retired && !c.autopilot; }) : [];
    netGame.waitText = netGame.stallT > 1 && late.length ? `WAITING FOR ${late.map((id) => (race.cars.find((c) => c.id === id) || {}).code || id).join(', ')}` : '';   // shown by the HUD
    if (lobby.isHost && netGame.stallT > 6 && late.length) { for (const id of late) lobby.dropPlayer(id, 'lag'); netGame.stallStart = 0; }
    race = s.race;
    const h = s.confirmedHash();
    if (h) lobby.sendHash(h[0], h[1]);
  }
  const INPUT_REPEAT = 10;
  /**
   * Multiplayer: the race cannot pause, so while the pause or pit menu is open the car's own AI driver
   * drives it (a private copy, so the shared race is untouched). Its controls go out like the driver's own
   * inputs: every client simulates the same thing. It takes over from where the car is and blends onto the
   * racing line; with a pit call it drives into the pit lane.
   */
  let netPilot = null;
  function autopilotCtl() {
    const p = race.player;
    if (!netPilot) {
      const src = p.ai;
      if (!src) return NO_INPUT;
      netPilot = Object.assign(Object.create(Object.getPrototypeOf(src)), src, { ctl: { ...src.ctl }, time: 0, startD: undefined });
    }
    netPilot.car = p; netPilot.track = race.track;
    const c = netPilot.control(TICK, race.cars, 'race');
    const out = { steer: c.steer, throttle: c.throttle, brake: c.brake, handbrake: false, drs: false, shiftUp: false, shiftDown: false };
    if (p.manual) { out.shiftUp = p.rpmNorm > 0.96; out.shiftDown = !out.shiftUp && p.gear > 1 && p.rpmNorm < 0.42; }
    return out;
  }
  function setNetMenu(on) {
    netMenu = on;
    if (!on) netPilot = null;
    ui.root.classList.toggle('net-menu', on);
  }
  const netHumans = () => race.cars.filter((c) => c.human);
  const netConfirmed = () => { const s = netGame.session; s.settle(); return s.minConfirmed() >= s.tick - 1; };
  const netAllDone = () => netHumans().every((c) => c.finished || c.retired || c.autopilot);
  const netWaitingFor = () => netHumans().filter((c) => !(c.finished || c.retired || c.autopilot)).map((c) => c.code).join(', ');
  function endNetRace() {
    smooth.clear();
    netGame = null; netEarly = []; setNetMenu(false);
  }

  // ------------------------------------------------------------------ main loop
  let raf = 0, last = performance.now();
  let frameReal = 0;   // real seconds since the last frame (uncapped up to 0.25 s; for the netcode)
  let fpsAcc = 0, fpsFrames = 0, lowFpsTime = 0;
  const focus = { x: gridCenter.x, y: gridCenter.y || 0, z: gridCenter.z };

  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    frameReal = Math.min(0.25, Math.max(0, (now - last) / 1000));
    const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
    last = now;
    timeAcc += dt;
    update(dt);
    renderMirrors();
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    monitor();
  }

  function update(dt) {
    let p = race.player;
    switch (state) {
      case 'title': {
        if (skinPreview) {   // skins screen: circle close around the player's car
          rig.updateOrbit(dt, { x: p.x, y: p.y || 0, z: p.z }, 5.6, 1.9);
          focus.x = p.x; focus.y = p.y || 0; focus.z = p.z;
          break;
        }
        if (garage) {   // career: the player's car in its pit box, seen from the lane
          rig.updateGarage(dt, world.pits.spot(p.team.id), track.vehicle === 'kart');
          focus.x = p.x; focus.y = p.y || 0; focus.z = p.z;
          break;
        }
        rig.updateOrbit(dt, gridCenter, 40);
        focus.x = gridCenter.x; focus.y = gridCenter.y || 0; focus.z = gridCenter.z;
        break;
      }
      case 'countdown': {
        if (!cd.wait) cd.t += dt;
        if (netGame) {
          netStep(dt); p = race.player;
          cd.t = netGame.session.tick * TICK;   // lights follow the shared tick
          if (race.state === 'racing' && !cd.out) cd.t = Math.max(cd.t, 99);
        } else {
          const ctl = input.read();
          race.step(dt, ctl);
        }
        racingLine.update(p);
        if (ghostCar) ghostCar.update(0, dt, timeAcc, p);
        // light sequence: 5 lights, then a random hold, then lights out
        const START = 1.2, GAP = 0.9;
        const n = cd.t < START ? 0 : Math.min(5, Math.floor((cd.t - START) / GAP) + 1);
        if (n !== cd.lights) {
          cd.lights = n;
          world.startLights.set(n);
          ui.setLights(n, n ? '' : ui.el.lightsMsg.textContent);
          if (n) { audio.beep(520, 0.16, 0.18); vibrate(25); }
        }
        if (!cd.out && (netGame ? race.state === 'racing' : n === 5 && cd.t > START + 4 * GAP + cd.hold)) {
          cd.out = true;
          world.startLights.set(0);
          ui.lightsOut('GO!');
          audio.beep(1040, 0.5, 0.22);
          vibrate(90);
          input.calibrateTilt();
          if (!netGame) race.start();
          state = 'racing';
          laterInRace(() => ui.hideLights(), 1400);
        }
        followCamera(dt, p);
        updateHud(dt);
        break;
      }
      case 'racing':
      case 'finishing': {
        if (netGame) { netStep(dt); p = race.player; handleEvents(); } else simulate(dt);
        for (const hook of frameHooks) hook(dt, state);
        racingLine.update(p);
        if (state === 'racing') trackCorners(p);
        if (race.trial && race.state === 'racing') {
          const lapT = race.time - p.lapStart;
          recorder.sample(lapT, p);
          if (ghostCar) ghostCar.update(lapT, dt, timeAcc, p);
        }
        if (state === 'finishing') {
          finishTimer += dt;
          if (!netGame && finishTimer > 3.6 && !race.finishSome(40)) ui.banner('CALCULATING THE RESULT…', 'info');
          else if (finishTimer > 3.6 && (!netGame || (netAllDone() && netConfirmed()) || finishTimer > 120)) finalizeRace();
          else if (netGame && finishTimer > 3.6) ui.banner(`WAITING FOR ${netWaitingFor()}`, 'info');
        }
        followCamera(dt, p);
        updateHud(dt);
        break;
      }
      case 'paused':
        break;
      case 'resume': {
        resumeT -= dt;
        ui.setResume(resumeT);
        if (resumeT <= 0) finishResume();
        followCamera(dt, p);
        updateHud(dt);
        break;
      }
      case 'results': {
        const c = race.order[0];
        rig.updateOrbit(dt, { x: p.x, y: p.y, z: p.z }, 16);
        focus.x = p.x; focus.y = p.y || 0; focus.z = p.z; void c;
        break;
      }
      default: break;
    }

    if (state !== 'paused') {
      const camPos = camera.position;
      // models + effects
      race.cars.forEach((car) => models.get(car.id).update(car, dt, timeAcc));
      if (netGame) smoothCorrections(dt);
      syncRaceControl(dt);
      if (state === 'racing' || state === 'finishing' || state === 'countdown') {
        fx.update(dt, race.cars, camPos);
        audio.update(p, race.cars, camera, dt);
      }
      fx.render(dt, camera, renderer.domElement.height);
      // weather look: follows the race state (cheap when nothing changes)
      const wx = race.weather;
      const rainNow = wx ? wx.rain : 0, wetNow = wx ? wx.wetAvg : 0;
      if (Math.abs(rainNow - rainShown) > 0.01 || Math.abs(wetNow - wetShown) > 0.01) { rainShown = rainNow; wetShown = wetNow; world.setRain(rainNow, wetNow); world.fogBase = null; }
      rainFx.update(dt, rainNow, camera, p.vx, p.vz);
      camera.updateMatrixWorld();
      world.update(dt, camera, focus);
      world.pits.update(dt, state === 'title' ? null : race.cars, models, garage ? race.player.team.id : null, camera.position);
    }
  }

  let horizon = 0;
  let fogK = 0;   // 0 = clear, 1 = inside a fog zone / tunnel
  function followCamera(dt, p) {
    rig.update(dt, p, timeAcc);
    // fog zones and tunnels: thicken the fog while the player is inside; bumps shake the camera
    let inFog = 0, tunnel = false;
    for (const z of world.fogZones || []) if (p.q.s >= z.s0 && p.q.s <= z.s1) { inFog = 1; tunnel = tunnel || !!z.tunnel; }
    fogK += (inFog - fogK) * Math.min(1, 1.5 * dt);
    if (scene.fog) {
      const base = world.fogBase || (world.fogBase = { near: scene.fog.near, far: scene.fog.far });
      if (fogK > 0.001) { scene.fog.near = base.near + (tunnel ? 18 - base.near : 40 - base.near) * fogK; scene.fog.far = base.far + ((tunnel ? 160 : 260) - base.far) * fogK; }
      else { scene.fog.near = base.near; scene.fog.far = base.far; }
    }
    if (track.hazardGrip && p.speed > 10 && track.hazardGrip(p.q) === 0.9) rig.addShake(0.12 * Math.min(1, p.speed / 40));
    // tilt steering: the picture leans with the phone so the horizon stays level in the real world
    const lean = settings.controls === 'tilt' && ui.touchMode && input.tilt.alive ? Math.max(-0.6, Math.min(0.6, input.tilt.angle)) : 0;
    horizon += (lean - horizon) * Math.min(1, 12 * dt);
    if (Math.abs(horizon) > 0.001) camera.rotateZ(-horizon);
    focus.x = p.x; focus.y = p.y || 0; focus.z = p.z;
  }

  // adaptive quality (Auto mode only): dynamic resolution in both directions, then shadows / mirrors
  let goodTime = 0;
  function monitor() {
    if (state === 'title' || state === 'paused') { fpsAcc = 0; fpsFrames = 0; return; }
    fpsAcc += frameReal; fpsFrames++;
    if (fpsAcc < 1) return;
    const fps = fpsFrames / fpsAcc;
    fpsAcc = 0; fpsFrames = 0;
    if (settings.quality !== 'auto') return;
    if (!prMax) prMax = pixelRatio;
    if (fps < 50) { lowFpsTime += 1; goodTime = 0; } else { lowFpsTime = Math.max(0, lowFpsTime - 1); if (fps > 57) goodTime += 1; }
    if (lowFpsTime >= 2) {
      lowFpsTime = 0;
      if (mirrorsLive && fps < 45) { mirrorsOff = true; updateCockpitVisibility(); }
      else if (pixelRatio > 0.65) { pixelRatio = Math.max(0.6, pixelRatio - (fps < 35 ? 0.2 : 0.1)); if (prRaised) prMax = pixelRatio; applyQuality(false); }
      else if (shadowsOn) { shadowsOn = false; renderer.shadowMap.enabled = false; world.setShadows(false); }
    } else if (goodTime >= 5 && pixelRatio < prMax - 0.01) {
      goodTime = 0;
      pixelRatio = Math.min(prMax, pixelRatio + 0.1); prRaised = true; applyQuality(false);
    }
  }

  // controller panel: keep the status fresh; on the title screen nobody calls input.read() otherwise
  const padTimer = setInterval(() => { if (disposed) return; if (state === 'title' || state === 'paused') { input.read(); padStatus(); } }, 400);

  // ------------------------------------------------------------------ boot
  setupRace();
  ui.show('title');
  if (!welcomeDone()) welcomeAction('open');
  // the realistic car models load in the background; the grid is rebuilt with them when they are ready
  preloadCarModels().then(() => { if (state === 'title') setupRace(); }).catch((e) => console.warn('car models', e)); 
  booted = true;
  syncChamp();
  rig.updateOrbit(0.016, gridCenter, 40);
  raf = requestAnimationFrame(frame);

  const api = {
    get state() { return state; },
    get race() { return race; },
    get camera() { return camera; },
    get settings() { return settings; },
    get track() { return track; }, get world() { return world; }, ui, input, rig, scene, renderer,
    mirrorRT, mirrorCam, frameHooks, flags, models, audio,
    get net() { return netGame; }, get lobby() { return lobby; }, get controls() { return lastCtl; },
    startRace, togglePause, quitToTitle, finalizeRace,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      clearInterval(padTimer);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      if (portraitMq && portraitMq.removeEventListener) portraitMq.removeEventListener('change', checkPortrait);
      ro && ro.disconnect();
      input.dispose();
      audio.dispose();
      disposeModels();
      disposeGhostCar();
      racingLine.dispose();
      fx.dispose();
      rainFx.dispose();
      world.dispose();
      ui.dispose();
      mirrorRT.dispose();
      renderer.dispose();
      renderer.forceContextLoss && renderer.forceContextLoss();
    },
  };
  void GRID_SIZE;
  initAdmin(api);
  initOwner().then(({ owner, tried }) => {
    if (tried) ui.toast(owner ? 'Owner mode on: admin panel (F8) and the Signature skin unlocked' : 'Wrong owner code', owner ? 'good' : 'bad', 4000);
  });
  api.report = initReport(api);
  if (typeof window !== 'undefined') window.__rove = api;
  return api;
}
