// Procedural WebAudio: engines, tyre squeal, wind, rumble, impacts, UI beeps.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.active = false;   // game sounds (engines etc.) audible
    this.others = new Map();
    this.lastImpact = 0;
    this.lastGear = 0;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sim = ctx.createGain(); this.sim.gain.value = 0; this.sim.connect(this.master);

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
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** Enable/disable the simulation sounds (engines etc.). */
  setActive(on) {
    this.active = on;
    if (this.sim) this.sim.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.12);
  }

  update(car, cars, camera, dt) {
    if (!this.ctx || !this.active) return;
    const t = this.ctx.currentTime;
    const e = this.player;
    const r = car.rpmNorm;
    const f0 = 52 + r * 400;
    e.o1.frequency.setTargetAtTime(f0, t, 0.03);
    e.o2.frequency.setTargetAtTime(f0 * 0.5, t, 0.03);
    e.o3.frequency.setTargetAtTime(f0 * 2.01, t, 0.03);
    e.filter.frequency.setTargetAtTime(450 + r * 2800 + car.throttle * 1100, t, 0.05);
    e.out.gain.setTargetAtTime(0.1 + car.throttle * 0.1 + r * 0.06, t, 0.05);

    const onRoad = car.surface === 'asphalt' || car.surface === 'pit' || car.surface === 'curb';
    const sk = onRoad && car.speed > 8 ? Math.max(0, car.slide - 0.32) * 0.55 * Math.min(1, car.speed / 25) : 0;
    this.skid.g.gain.setTargetAtTime(sk, t, 0.04);
    this.skid.f.frequency.setTargetAtTime(800 + car.speed * 9, t, 0.1);
    const sp = Math.min(1, car.speed / 90);
    this.wind.g.gain.setTargetAtTime(sp * sp * 0.2, t, 0.1);
    this.wind.f.frequency.setTargetAtTime(300 + sp * 900, t, 0.1);
    let rum = 0;
    if (car.surface === 'curb') rum = 0.2 * Math.min(1, car.speed / 30);
    else if (car.surface === 'grass') rum = 0.28 * Math.min(1, car.speed / 25);
    else if (car.surface === 'gravel') rum = 0.4 * Math.min(1, car.speed / 20);
    this.rumble.g.gain.setTargetAtTime(rum, t, 0.05);
    this.rumble.f.frequency.setTargetAtTime(car.surface === 'curb' ? 220 : 130, t, 0.1);

    if (car.gear > this.lastGear && car.gear > 1) this.pop(0.05);
    this.lastGear = car.gear;

    // other cars: stereo + distance from the camera
    const cx = camera.position.x, cz = camera.position.z;
    const me = camera.matrixWorld.elements;
    const camRX = me[0], camRZ = me[2]; // camera right axis (world)
    for (const o of cars) {
      if (o === car) continue;
      let v = this.others.get(o.id);
      if (!v) { v = this.makeEngine(false); this.others.set(o.id, v); }
      const dx = o.x - cx, dz = o.z - cz;
      const dist = Math.hypot(dx, dz);
      const vol = dist > 260 ? 0 : 0.12 / (1 + (dist / 28) ** 2);
      const rr = o.rpmNorm;
      const fo = 50 + rr * 380;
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
  }

  noiseBurst(dur, vol, freq, q = 1, type = 'bandpass') {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.25), t + dur); f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }

  pop(vol = 0.06) { this.noiseBurst(0.06, vol, 900, 0.8); }

  /** Collision: crunch + thump, volume scaled by impact speed (m/s). */
  impact(strength, near = 1) {
    if (!this.ctx || !this.active) return;
    const now = this.ctx.currentTime;
    if (now - this.lastImpact < 0.07) return;
    this.lastImpact = now;
    const v = Math.min(1, strength / 22) * near;
    if (v < 0.03) return;
    this.noiseBurst(0.25 + v * 0.3, 0.15 + v * 0.5, 2200, 0.7);
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(130, now); o.frequency.exponentialRampToValueAtTime(38, now + 0.3);
    g.gain.setValueAtTime(0.2 + v * 0.7, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    o.connect(g); g.connect(this.master); o.start(now); o.stop(now + 0.4);
  }

  beep(freq = 440, dur = 0.18, vol = 0.2, type = 'square') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, now); g.gain.exponentialRampToValueAtTime(vol, now + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(this.master); o.start(now); o.stop(now + dur + 0.05);
  }
  click() { this.beep(900, 0.05, 0.08, 'triangle'); }
  lap() { this.beep(660, 0.12, 0.14, 'triangle'); setTimeout(() => this.beep(990, 0.18, 0.14, 'triangle'), 110); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.beep(f, 0.3, 0.16, 'triangle'), i * 140)); }

  dispose() {
    if (this.ctx) { try { this.ctx.close(); } catch (e) { /* ignore */ } }
    this.ctx = null;
  }
}
