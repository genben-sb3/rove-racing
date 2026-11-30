// APEXLINE GP — game controller: renderer, loop, state machine, glue.
import * as THREE from 'three';
import { buildTrack, wrapAngle } from './track.js';
import { buildWorld } from './world.js';
import { Race } from './race.js';
import { createCarModel } from './carModel.js';
import { CameraRig } from './camera.js';
import { CarEffects } from './fx.js';
import { GameAudio } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { GRID_SIZE, TEAMS } from './config.js';
import { formatTime } from './util.js';

const STORE_SETTINGS = 'apexline.settings.v1';
const STORE_RECORD = 'apexline.record.v1';

function loadSettings() {
  const def = { laps: 3, difficulty: 'normal', teamId: TEAMS[0].id, quality: 'auto', sound: true };
  try {
    const s = JSON.parse(localStorage.getItem(STORE_SETTINGS) || '{}');
    return { ...def, ...s, laps: Math.min(15, Math.max(1, Number(s.laps) || def.laps)) };
  } catch (e) { return def; }
}
const saveSettings = (s) => { try { localStorage.setItem(STORE_SETTINGS, JSON.stringify(s)); } catch (e) { /* ignore */ } };
const loadRecord = () => { try { const v = parseFloat(localStorage.getItem(STORE_RECORD)); return isFinite(v) ? v : Infinity; } catch (e) { return Infinity; } };
const saveRecord = (t) => { try { localStorage.setItem(STORE_RECORD, String(t)); } catch (e) { /* ignore */ } };

export function createGame(container) {
  const settings = loadSettings();
  let disposed = false;

  // ------------------------------------------------------------------ core objects
  const audio = new GameAudio();
  audio.muted = !settings.sound;
  const input = new Input({
    pause: () => togglePause(),
    camera: () => cycleCamera(),
    reset: () => resetPlayer(),
    mute: () => toggleSound(),
  });

  const cb = {
    start: () => startRace(),
    restart: () => { audio.init(); startRace(); },
    quit: () => quitToTitle(),
    pause: () => togglePause(),
    camera: () => cycleCamera(),
    sound: () => toggleSound(),
    click: () => { audio.init(); audio.click(); },
    touch: (k, on) => input.setTouch(k, on),
    settingsChanged: (s, key) => {
      saveSettings(s);
      if (key === 'team' && state === 'title') setupRace();
      if (key === 'sound') audio.setMuted(!s.sound);
      if (key === 'quality') applyQuality(true);
    },
  };
  const ui = new UI(container, cb);
  ui.setSettings(settings);
  ui.setRecord(loadRecord());

  const renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6500);
  const rig = new CameraRig(camera);

  const track = buildTrack();
  ui.buildMinimap(track);
  const world = buildWorld(scene, track, { shadows: settings.quality !== 'low' });
  const fx = new CarEffects(scene);

  // ------------------------------------------------------------------ quality / resize
  let pixelRatio = 1;
  let shadowsOn = true;
  const dpr = () => window.devicePixelRatio || 1;
  function applyQuality(reset) {
    const q = settings.quality;
    if (reset || !pixelRatio) {
      pixelRatio = q === 'high' ? Math.min(dpr(), 2) : q === 'low' ? Math.min(dpr(), 1) * 0.85 : Math.min(dpr(), 1.5);
    }
    const wantShadows = q === 'low' ? false : q === 'high' ? true : (reset ? true : shadowsOn);
    if (wantShadows !== shadowsOn || reset) { shadowsOn = wantShadows; renderer.shadowMap.enabled = shadowsOn; world.setShadows(shadowsOn); }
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
  const onVisibility = () => { if (document.hidden && (state === 'racing' || state === 'countdown')) togglePause(); };
  document.addEventListener('visibilitychange', onVisibility);

  // ------------------------------------------------------------------ race state
  let state = 'title'; // title | countdown | racing | paused | finishing | results
  let prevState = 'racing';
  let race = null;
  const models = new Map();
  let cd = { t: 0, hold: 1, lights: 0, out: false };
  let finishTimer = 0;
  let wrongWay = 0;
  let timeAcc = 0;
  const gridCenter = track.pointAt(-42, 0);

  function disposeModels() {
    models.forEach((m) => { scene.remove(m.root); m.dispose(); });
    models.clear();
  }

  function setupRace() {
    disposeModels();
    race = new Race(track, { ...settings, seed: (Math.random() * 1e9) | 0 });
    race.cars.forEach((car) => {
      const m = createCarModel(car.team, car.num, { isPlayer: car.isPlayer });
      scene.add(m.root);
      models.set(car.id, m);
      m.update(car, 0.016, 0);
    });
    fx.reset();
    world.startLights.set(0);
    wrongWay = 0;
    if (state === 'title') rig.pos.set(0, 0, 0);
  }

  function startRace() {
    audio.init();
    audio.setMuted(!settings.sound);
    saveSettings(settings);
    setupRace();
    state = 'countdown';
    cd = { t: 0, hold: 0.8 + Math.random() * 1.0, lights: 0, out: false };
    ui.show(null);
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
  }

  function quitToTitle() {
    state = 'title';
    input.capture = false; input.clear();
    audio.setActive(false);
    setupRace();
    ui.showHUD(false); ui.hideLights();
    ui.show('title');
    ui.setRecord(loadRecord());
    updateCockpitVisibility();
  }

  function togglePause() {
    if (state === 'paused') {
      state = prevState;
      ui.show(null);
      input.capture = true; input.clear();
      audio.setActive(true);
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
  function updateCockpitVisibility() {
    const p = race && models.get(race.player.id);
    if (p) p.setCockpit(rig.isCockpit && state !== 'title' && state !== 'results');
  }

  function toggleSound() {
    settings.sound = !settings.sound;
    audio.setMuted(!settings.sound);
    saveSettings(settings);
    ui.syncSettings();
    if (state !== 'title') ui.toast(settings.sound ? 'Sound on' : 'Sound off', '', 900);
  }

  function resetPlayer() {
    if (state !== 'racing' || race.player.finished) return;
    race.respawn(race.player);
    rig.snapTo(race.player);
  }

  // ------------------------------------------------------------------ simulation
  const SUB = 1 / 120;
  function simulate(dt) {
    const ctl = state === 'finishing' ? NO_INPUT : input.read();
    const steps = Math.max(1, Math.ceil(dt / SUB));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) race.step(h, ctl);
    handleEvents();
  }
  const NO_INPUT = { steer: 0, throttle: 0, brake: 0, handbrake: false };

  function handleEvents() {
    const player = race.player;
    for (const e of race.drainEvents()) {
      switch (e.type) {
        case 'wall':
        case 'car': {
          const involved = e.type === 'wall' ? e.car === player : e.a === player || e.b === player;
          const dx = e.x - camera.position.x, dz = e.z - camera.position.z;
          const near = 1 / (1 + (Math.hypot(dx, dz) / 40) ** 2);
          audio.impact(e.strength, involved ? 1 : near * 0.8);
          fx.sparks(e.x, e.z, e.strength);
          if (involved) rig.addShake(Math.min(0.9, e.strength / 20));
          break;
        }
        case 'checkpoint':
          if (e.car === player && state === 'racing') {
            let txt = `CP ${e.index}/${e.total}  ${formatTime(e.split)}`;
            if (e.delta != null) txt += `   ${e.delta <= 0 ? '−' : '+'}${Math.abs(e.delta).toFixed(2)}`;
            ui.checkpoint(txt, e.delta);
          }
          break;
        case 'lap':
          if (e.car === player && e.lap < race.laps) {
            audio.lap();
            const tag = e.fastest ? 'FASTEST LAP' : e.personalBest ? 'PERSONAL BEST' : '';
            ui.toast(`LAP ${e.lap}  ${formatTime(e.time)}${tag ? '  •  ' + tag : ''}`, e.fastest ? 'purple' : e.personalBest ? 'good' : '', 3200);
            if (e.lap === race.laps - 1) setTimeout(() => state === 'racing' && ui.banner('FINAL LAP', 'info'), 900), setTimeout(() => ui.banner(''), 3000);
          }
          break;
        case 'finish':
          if (e.car === player) {
            state = 'finishing';
            finishTimer = 0;
            input.capture = false; input.clear();
            audio.fanfare();
            ui.banner(`CHEQUERED FLAG — P${e.position}`, 'info');
          }
          break;
        case 'respawn':
          if (e.car === player) ui.toast('Back on track', '', 1200);
          break;
        default: break;
      }
    }
  }

  function finalizeRace() {
    race.finishAll();
    const results = race.results();
    const p = race.player;
    const prev = loadRecord();
    let newRecord = false;
    if (isFinite(p.bestLap) && p.bestLap < prev) { saveRecord(p.bestLap); newRecord = true; }
    ui.showResults(results, p, race.laps, newRecord);
    ui.showHUD(false); ui.hideLights();
    ui.show('results');
    state = 'results';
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
      ORDER_BUF.push({ code: c.code, color: c.team.color, gap: c.gapLeader, isPlayer: c.isPlayer, finished: c.finished });
    }
    ui.updateHUD({
      pos: p.pos, total: order.length, lap: p.lapsDone + 1, laps: race.laps,
      time: Math.max(0, race.time), last: p.lastLap, best: p.bestLap,
      speedKmh: p.speed * 3.6, gear: p.gear, rpm: Math.min(1, Math.max(0, p.rpmNorm)),
      ahead: ahead ? { code: ahead.code, t: p.gapAhead } : null,
      behind: behind ? { code: behind.code, t: behind.gapAhead } : null,
      limiter: p.limiter, tow: p.tow > 0.3, camName: rig.modeName, order: ORDER_BUF,
    });
    ui.drawMinimap(race.cars, p);

    // wrong way / stuck hints
    if (state === 'racing') {
      const q = p.q;
      const diff = Math.abs(wrapAngle(p.heading - Math.atan2(q.tx, q.tz)));
      if (diff > 2.1 && p.speed > 3) wrongWay += dt; else wrongWay = Math.max(0, wrongWay - dt * 2);
      if (wrongWay > 1.0) ui.banner('WRONG WAY', 'warn');
      else if (p.stuckTimer > 4) ui.banner('PRESS R TO RESET ON TRACK', 'info');
      else if (!ui.el.banner.textContent.startsWith('FINAL')) ui.banner('');
    }
  }

  // ------------------------------------------------------------------ main loop
  let raf = 0, last = performance.now();
  let fpsAcc = 0, fpsFrames = 0, lowFpsTime = 0;
  const focus = { x: gridCenter.x, z: gridCenter.z };

  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
    last = now;
    timeAcc += dt;
    update(dt);
    renderer.render(scene, camera);
    monitor(dt);
  }

  function update(dt) {
    const p = race.player;
    switch (state) {
      case 'title': {
        rig.updateOrbit(dt, gridCenter, 40);
        focus.x = gridCenter.x; focus.z = gridCenter.z;
        break;
      }
      case 'countdown': {
        cd.t += dt;
        const ctl = input.read();
        race.step(dt, ctl);
        // light sequence: 5 lights, then a random hold, then lights out
        const START = 1.2, GAP = 0.9;
        const n = cd.t < START ? 0 : Math.min(5, Math.floor((cd.t - START) / GAP) + 1);
        if (n !== cd.lights) {
          cd.lights = n;
          world.startLights.set(n);
          ui.setLights(n, n ? '' : ui.el.lightsMsg.textContent);
          if (n) audio.beep(520, 0.16, 0.18);
        }
        if (!cd.out && n === 5 && cd.t > START + 4 * GAP + cd.hold) {
          cd.out = true;
          world.startLights.set(0);
          ui.lightsOut('GO!');
          audio.beep(1040, 0.5, 0.22);
          race.start();
          state = 'racing';
          setTimeout(() => { if (state !== 'title') ui.hideLights(); }, 1400);
        }
        followCamera(dt, p);
        updateHud(dt);
        break;
      }
      case 'racing':
      case 'finishing': {
        simulate(dt);
        if (state === 'finishing') {
          finishTimer += dt;
          if (finishTimer > 3.6) finalizeRace();
        }
        followCamera(dt, p);
        updateHud(dt);
        break;
      }
      case 'paused':
        break;
      case 'results': {
        const c = race.order[0];
        rig.updateOrbit(dt, { x: p.x, z: p.z }, 16);
        focus.x = p.x; focus.z = p.z; void c;
        break;
      }
      default: break;
    }

    if (state !== 'paused') {
      const camPos = camera.position;
      // models + effects
      race.cars.forEach((car) => models.get(car.id).update(car, dt, timeAcc));
      if (state === 'racing' || state === 'finishing' || state === 'countdown') {
        fx.update(dt, race.cars, camPos);
        audio.update(p, race.cars, camera, dt);
      }
      fx.render(dt, camera, renderer.domElement.height);
      camera.updateMatrixWorld();
      world.update(dt, camera, focus);
    }
  }

  function followCamera(dt, p) {
    rig.update(dt, p, timeAcc);
    focus.x = p.x; focus.z = p.z;
  }

  // adaptive quality (Auto mode only)
  function monitor(dt) {
    if (state === 'title' || state === 'paused') { fpsAcc = 0; fpsFrames = 0; return; }
    fpsAcc += dt; fpsFrames++;
    if (fpsAcc < 1.5) return;
    const fps = fpsFrames / fpsAcc;
    fpsAcc = 0; fpsFrames = 0;
    if (settings.quality !== 'auto') return;
    if (fps < 40) lowFpsTime += 1.5; else lowFpsTime = Math.max(0, lowFpsTime - 1.5);
    if (lowFpsTime >= 3) {
      lowFpsTime = 0;
      if (pixelRatio > 0.7) { pixelRatio = Math.max(0.6, pixelRatio - 0.25); applyQuality(false); }
      else if (shadowsOn) { shadowsOn = false; renderer.shadowMap.enabled = false; world.setShadows(false); }
    }
  }

  // ------------------------------------------------------------------ boot
  setupRace();
  ui.show('title');
  rig.updateOrbit(0.016, gridCenter, 40);
  raf = requestAnimationFrame(frame);

  const api = {
    get state() { return state; },
    get race() { return race; },
    get camera() { return camera; },
    get settings() { return settings; },
    track, ui, input, rig, scene, world, renderer,
    startRace, togglePause, quitToTitle, finalizeRace,
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      ro && ro.disconnect();
      input.dispose();
      audio.dispose();
      disposeModels();
      fx.dispose();
      world.dispose();
      ui.dispose();
      renderer.dispose();
      renderer.forceContextLoss && renderer.forceContextLoss();
    },
  };
  void GRID_SIZE;
  if (typeof window !== 'undefined') window.__apexline = api;
  return api;
}
