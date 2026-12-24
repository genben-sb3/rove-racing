// Procedural WebAudio: engines, tyre squeal, wind, rumble, impacts, UI beeps - kept quiet and sparse -
// plus a generated action-music loop (or the player's own music files) on a separate bus.
import { VEHICLE } from './config.js';
const MASTER = 0.5;
const BPM = 138;

// Music: E minor, 8-bar loop. Chord roots (Hz) for bars 1-2, 3-4, 5-6, 7-8 with their chord tones (semitones).
const E2 = 82.41;
const CHORDS = [
  { root: E2, tones: [0, 3, 7, 12] },             // Em
  { root: E2 * Math.pow(2, -4 / 12), tones: [0, 4, 7, 12] },  // C
  { root: E2 * Math.pow(2, 3 / 12), tones: [0, 4, 7, 12] },   // G
  { root: E2 * Math.pow(2, -2 / 12), tones: [0, 4, 7, 12] },  // D
];
const semi = (f, n) => f * Math.pow(2, n / 12);

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.active = false;   // game sounds (engines etc.) audible
    this.others = new Map();
    this.lastImpact = 0;
    this.lastGear = 0;
    this.musicOn = true;
    this.musicTimer = 0;
    this.custom = null;    // player's own music: { urls, index, el }
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : MASTER;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sim = ctx.createGain(); this.sim.gain.value = 0; this.sim.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0; this.musicBus.connect(this.master);

    // noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.player = this.makeEngine(true);
    this.skid = this.makeNoise('bandpass', 1100, 3.5);
    this.wind = this.makeNoise('lowpass', 500, 0.7);
    this.rumble = this.makeNoise('lowpass', 160, 1.0);
    this.setMusic(this.musicOn);
  }

  makeNoise(type, freq, q) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.sim);
    src.start();
    return { src, f, g };
  }

  makeEngine(rich) {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 800; filter.Q.value = 1.2;
    const mk = (type, gain) => { const o = ctx.createOscillator(); o.type = type; const g = ctx.createGain(); g.gain.value = gain; o.connect(g); g.connect(filter); o.start(); return o; };
    const o1 = mk('sawtooth', 0.5), o2 = mk('square', 0.22), o3 = mk('sawtooth', rich ? 0.2 : 0.1);
    let node = filter;
    if (rich) {
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) { const x = (i / 255) * 2 - 1; curve[i] = Math.tanh(x * 2.2); }
      shaper.curve = curve;
      filter.connect(shaper); node = shaper;
    }
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    node.connect(out);
    if (pan) { out.connect(pan); pan.connect(this.sim); } else out.connect(this.sim);
    return { o1, o2, o3, filter, out, pan };
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : MASTER, this.ctx.currentTime, 0.05);
    if (this.custom && this.custom.el) { if (m) this.custom.el.pause(); else if (this.musicOn) this.custom.el.play().catch(() => {}); }
  }

  /** Enable/disable the simulation sounds (engines etc.). Music plays on quietly in the menus. */
  setActive(on) {
    this.active = on;
    if (this.sim) this.sim.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.12);
    this.updateMusicLevel();
  }

  update(car, cars, camera, dt) {
    if (!this.ctx || !this.active) return;
    const t = this.ctx.currentTime;
    const e = this.player;
    const r = car.rpmNorm;
    const kart = VEHICLE === 'kart';   // two-stroke kart engine: higher and buzzier
    const f0 = kart ? 85 + r * 560 : 52 + r * 400;
    e.o1.frequency.setTargetAtTime(f0, t, 0.03);
    e.o2.frequency.setTargetAtTime(f0 * 0.5, t, 0.03);
    e.o3.frequency.setTargetAtTime(f0 * 2.01, t, 0.03);
    e.filter.frequency.setTargetAtTime(450 + r * 2800 + car.throttle * 1100, t, 0.05);
    e.out.gain.setTargetAtTime(0.045 + car.throttle * 0.045 + r * 0.03, t, 0.05);

    const onRoad = car.surface === 'asphalt' || car.surface === 'pit' || car.surface === 'curb';
    const sk = onRoad && car.speed > 8 ? Math.max(0, car.slide - 0.32) * 0.28 * Math.min(1, car.speed / 25) : 0;
    this.skid.g.gain.setTargetAtTime(sk, t, 0.04);
    this.skid.f.frequency.setTargetAtTime(800 + car.speed * 9, t, 0.1);
    const sp = Math.min(1, car.speed / 90);
    this.wind.g.gain.setTargetAtTime(sp * sp * 0.05, t, 0.1);
    this.wind.f.frequency.setTargetAtTime(300 + sp * 900, t, 0.1);
    let rum = 0;
    if (car.surface === 'curb') rum = 0.1 * Math.min(1, car.speed / 30);
    else if (car.surface === 'grass') rum = 0.14 * Math.min(1, car.speed / 25);
    else if (car.surface === 'gravel') rum = 0.2 * Math.min(1, car.speed / 20);
    this.rumble.g.gain.setTargetAtTime(rum, t, 0.05);
    this.rumble.f.frequency.setTargetAtTime(car.surface === 'curb' ? 220 : 130, t, 0.1);

    if (car.gear > this.lastGear && car.gear > 1) this.pop(0.025);
    this.lastGear = car.gear;

    // other cars: stereo + distance from the camera (only the near ones are audible)
    const cx = camera.position.x, cz = camera.position.z;
    const me = camera.matrixWorld.elements;
    const camRX = me[0], camRZ = me[2]; // camera right axis (world)
    for (const o of cars) {
      if (o === car) continue;
      let v = this.others.get(o.id);
      if (v) v.seen = t;
      if (!v) { v = this.makeEngine(false); this.others.set(o.id, v); v.seen = t; }
      const dx = o.x - cx, dz = o.z - cz;
      const dist = Math.hypot(dx, dz);
      const vol = dist > 150 ? 0 : 0.045 / (1 + (dist / 24) ** 2);
      if (vol === 0) { if (!v.silent) { v.silent = true; v.out.gain.setTargetAtTime(0, t, 0.08); } continue; }   // out of earshot
      v.silent = false;
      const rr = o.rpmNorm;
      const fo = VEHICLE === 'kart' ? 82 + rr * 540 : 50 + rr * 380;
      // simple doppler from closing speed
      const closing = ((o.vx - car.vx) * dx + (o.vz - car.vz) * dz) / Math.max(1, dist);
      const dop = 1 - Math.max(-0.12, Math.min(0.12, closing / 340));
      v.o1.frequency.setTargetAtTime(fo * dop, t, 0.05);
      v.o2.frequency.setTargetAtTime(fo * 0.5 * dop, t, 0.05);
      v.o3.frequency.setTargetAtTime(fo * 2.01 * dop, t, 0.05);
      v.filter.frequency.setTargetAtTime(380 + rr * 1700, t, 0.1);
      v.out.gain.setTargetAtTime(vol * (0.6 + o.throttle * 0.6), t, 0.08);
      if (v.pan) {
        const p = (dx * camRX + dz * camRZ) / Math.max(1, dist);
        v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, p)), t, 0.1);
      }
    }
    // voices of cars that are not in this race (any more) must not drone on
    for (const v of this.others.values()) if (v.seen !== t && !v.silent) { v.silent = true; v.out.gain.setTargetAtTime(0, t, 0.08); }
  }

  noiseBurst(dur, vol, freq, q = 1, type = 'bandpass', dest = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.25), t + dur); f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest || this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  pop(vol = 0.03) { this.noiseBurst(0.06, vol, 900, 0.8); }

  /** Collision: crunch + thump, volume scaled by impact speed (m/s). */
  impact(strength, near = 1) {
    if (!this.ctx || !this.active) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpact < 0.07) return;
    this.lastImpact = now;
    const v = Math.min(1, strength / 22) * near;
    if (v < 0.03) return;
    this.noiseBurst(0.25 + v * 0.3, 0.08 + v * 0.3, 2200, 0.7);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(130, now); o.frequency.exponentialRampToValueAtTime(38, now + 0.3);
    g.gain.setValueAtTime(0.12 + v * 0.4, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    o.connect(g); g.connect(this.master); o.start(now); o.stop(now + 0.4);
  }

  beep(freq = 440, dur = 0.18, vol = 0.14, type = 'square') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(vol, now + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(this.master); o.start(now); o.stop(now + dur + 0.05);
  }
  click() { this.beep(900, 0.05, 0.05, 'triangle'); }
  lap() { this.beep(660, 0.12, 0.1, 'triangle'); setTimeout(() => this.beep(990, 0.18, 0.1, 'triangle'), 110); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.beep(f, 0.3, 0.12, 'triangle'), i * 140)); }

  // ------------------------------------------------------------------ music
  /** Built-in action loop on/off (the player's own files, if loaded, follow the same switch). */
  setMusic(on) {
    this.musicOn = on;
    if (!this.ctx) return;
    this.updateMusicLevel();
    if (this.custom) { if (on && !this.muted) this.custom.el.play().catch(() => {}); else this.custom.el.pause(); return; }
    if (on && !this.musicTimer) {
      this.step = 0;
      this.nextNote = this.ctx.currentTime + 0.1;
      this.musicTimer = setInterval(() => this.scheduleMusic(), 80);
    } else if (!on && this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = 0; }
  }
  updateMusicLevel() {
    if (!this.musicBus) return;
    const lvl = !this.musicOn ? 0 : this.active ? 0.55 : 0.3;
    this.musicBus.gain.setTargetAtTime(lvl, this.ctx.currentTime, 0.3);
  }

  /** Schedules the next ~0.2 s of the generated loop (lookahead scheduler). */
  scheduleMusic() {
    const ctx = this.ctx;
    const sixteenth = 60 / BPM / 4;
    while (this.nextNote < ctx.currentTime + 0.22) {
      this.playStep(this.step % 128, this.nextNote, sixteenth);
      this.nextNote += sixteenth;
      this.step++;
    }
  }

  playStep(step, t, dur) {
    const bar = Math.floor(step / 16), s16 = step % 16;
    const chord = CHORDS[Math.floor(bar / 2) % CHORDS.length];
    const bus = this.musicBus;
    const ctx = this.ctx;
    // drums
    if (s16 % 4 === 0 || (bar % 4 === 3 && s16 === 14)) this.kick(t);
    if (s16 === 4 || s16 === 12) this.snare(t);
    if (bar % 2 === 1 && s16 === 15) this.snare(t, 0.5);
    this.hat(t, s16 % 2 === 0 ? 0.08 : 0.05, s16 === 14 ? 0.12 : 0.03);
    // bass: driving eighths, octave jumps on the off-beats of the second half
    if (s16 % 2 === 0) {
      const up = s16 >= 8 && (s16 / 2) % 2 === 1;
      const n = s16 === 14 ? chord.tones[2] : 0;
      this.synth(semi(chord.root, n + (up ? 12 : 0)), t, dur * 1.8, 'sawtooth', 0.16, 220 + (s16 / 16) * 500);
      this.synth(semi(chord.root, n) / 2, t, dur * 1.7, 'square', 0.07, 160);   // sub
    }
    // lead arpeggio in the second half of every 4-bar phrase, stab on each chord change
    if (s16 === 0 && bar % 2 === 0) {
      for (const n of chord.tones) this.synth(semi(chord.root, n + 12), t, dur * 3, 'sawtooth', 0.045, 1800);
    }
    if (bar % 4 >= 2) {
      const n = chord.tones[[0, 2, 1, 3, 2, 3, 1, 2][s16 % 8]];
      this.synth(semi(chord.root, n + 24), t, dur * 0.9, 'square', 0.035, 900 + s16 * 60);
    }
    void bus; void ctx;
  }
  kick(t) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.25);
  }
  snare(t, vol = 1) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.22 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(t, Math.random()); src.stop(t + 0.2);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(190, t);
    og.gain.setValueAtTime(0.12 * vol, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o.connect(og); og.connect(this.musicBus); o.start(t); o.stop(t + 0.1);
  }
  hat(t, vol, len) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(t, Math.random()); src.stop(t + len + 0.02);
  }
  synth(freq, t, len, type, vol, cutoff) {
    const ctx = this.ctx, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    f.type = 'lowpass'; f.Q.value = 3; f.frequency.setValueAtTime(cutoff * 2.5, t); f.frequency.exponentialRampToValueAtTime(cutoff, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(f); f.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + len + 0.02);
  }

  /** Play the player's own music files instead of the generated loop (looped playlist). */
  setMusicFiles(files) {
    if (!this.ctx) this.init();
    if (!this.ctx) return;
    this.clearMusicFiles();
    const urls = Array.from(files || []).map((f) => URL.createObjectURL(f));
    if (!urls.length) { this.setMusic(this.musicOn); return; }
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = 0; }
    const el = new Audio();
    el.crossOrigin = 'anonymous';
    const node = this.ctx.createMediaElementSource(el);
    node.connect(this.musicBus);
    const c = (this.custom = { urls, index: 0, el, node });
    el.addEventListener('ended', () => { c.index = (c.index + 1) % c.urls.length; el.src = c.urls[c.index]; el.play().catch(() => {}); });
    el.src = urls[0];
    this.updateMusicLevel();
    if (this.musicOn && !this.muted) el.play().catch(() => {});
  }
  clearMusicFiles() {
    const c = this.custom;
    if (!c) return;
    c.el.pause(); c.el.src = '';
    try { c.node.disconnect(); } catch (e) { /* ignore */ }
    c.urls.forEach((u) => URL.revokeObjectURL(u));
    this.custom = null;
  }
  get customMusicCount() { return this.custom ? this.custom.urls.length : 0; }

  dispose() {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = 0; }
    this.clearMusicFiles();
    if (this.ctx) { try { this.ctx.close(); } catch (e) { /* ignore */ } }
    this.ctx = null;
  }
}
