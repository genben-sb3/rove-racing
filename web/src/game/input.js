// Keyboard, touch (buttons / swipe / tilt) and gamepad input -> a single control state.
const KEY_MAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand', KeyE: 'drs',
};

// Tilt steering: degrees of "steering wheel" rotation for full lock, and dead zone.
const TILT_FULL_DEG = 24;
const TILT_DEAD_DEG = 1.8;

/**
 * Steering-wheel style tilt sensor based on the gravity vector.
 * Works independent of landscape-left/right and of platform sign conventions:
 * on calibration we remember the direction gravity points in the device's
 * screen plane; steering is the signed angle between that and the current one.
 */
class TiltSensor {
  constructor() {
    this.supported = typeof window !== 'undefined' && ('DeviceMotionEvent' in window || 'DeviceOrientationEvent' in window);
    this.problem = '';      // why tilt does not work: insecure | denied | unsupported | no-data
    this.motionAlive = false;
    this.angle = 0;         // raw roll angle relative to the calibration (rad, + = turned right)
    this.enabled = false;   // listener attached
    this.alive = false;     // received real data
    this.gx = 0; this.gy = 0;
    this.ref = null;        // calibrated "down" direction {x, y}
    this.value = 0;         // -1..1, + = right
    this.fullDeg = TILT_FULL_DEG;
    this.onMotion = (e) => {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null) return;
      this.motionAlive = true;
      this.feed(g.x, g.y);
    };
    // fallback: the orientation sensor gives the same gravity direction (some browsers only allow this one)
    this.onOrientation = (e) => {
      if (this.motionAlive || e.beta == null || e.gamma == null) return;
      const b = (e.beta * Math.PI) / 180, gm = (e.gamma * Math.PI) / 180;
      this.feed(-9.81 * Math.cos(b) * Math.sin(gm), 9.81 * Math.sin(b));
    };
    this.feed = (x, y) => {
      const g = { x, y };
      // light low-pass filter against hand jitter
      const k = this.alive ? 0.35 : 1;
      this.gx += (g.x - this.gx) * k;
      this.gy += (g.y - this.gy) * k;
      this.alive = true;
      if (!this.ref || this.wantCal) this.calibrate();
      this.compute();
    };
    this.onOrient = () => { this.wantCal = true; };
  }

  /** Must be called from a user gesture on iOS. Resolves true when tilt is usable. */
  async enable() {
    if (!this.supported) { this.problem = 'unsupported'; return false; }
    if (typeof window.isSecureContext === 'boolean' && !window.isSecureContext) this.problem = 'insecure';
    // ask where the browser wants it (iOS, newer Chrome); a refusal is noted but we still listen -
    // some browsers refuse the prompt and deliver data anyway
    for (const Ev of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
      try {
        if (Ev && typeof Ev.requestPermission === 'function') {
          const res = await Ev.requestPermission();
          if (res !== 'granted') this.problem = this.problem || 'denied';
        }
      } catch (e) { this.problem = this.problem || 'denied'; }
    }
    if (!this.enabled) {
      window.addEventListener('devicemotion', this.onMotion);
      window.addEventListener('deviceorientation', this.onOrientation);
      window.addEventListener('orientationchange', this.onOrient);
      if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', this.onOrient);
      this.enabled = true;
    }
    return true;
  }

  calibrate() {
    const len = Math.hypot(this.gx, this.gy);
    this.wantCal = false;
    if (len < 2.5) { this.ref = null; return; } // phone lying flat: no usable reference yet
    this.ref = { x: this.gx / len, y: this.gy / len };
    this.value = 0;
  }

  compute() {
    const r = this.ref;
    const len = Math.hypot(this.gx, this.gy);
    if (!r || len < 1.5) { this.value = 0; return; }
    // device turned clockwise (like a wheel to the right) => gravity turns counter-clockwise in device frame
    const cross = r.x * this.gy - r.y * this.gx;
    const dot = r.x * this.gx + r.y * this.gy;
    this.angle = Math.atan2(cross, dot);
    const deg = (this.angle * 180) / Math.PI;
    const mag = Math.max(0, Math.abs(deg) - TILT_DEAD_DEG) / (this.fullDeg - TILT_DEAD_DEG);
    this.value = Math.sign(deg) * Math.min(1, mag);
  }

  dispose() {
    window.removeEventListener('devicemotion', this.onMotion);
    window.removeEventListener('deviceorientation', this.onOrientation);
    window.removeEventListener('orientationchange', this.onOrient);
    if (screen.orientation && screen.orientation.removeEventListener) screen.orientation.removeEventListener('change', this.onOrient);
    this.enabled = false;
  }
}

export class Input {
  constructor(handlers) {
    this.h = handlers; // { pause, camera, reset, mute }
    this.down = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, hand: false, drs: false };
    this.capture = false;      // true while racing: swallow game keys
    this.ctl = { steer: 0, throttle: 0, brake: 0, handbrake: false, drs: false };
    this.padPrev = {};
    // mobile
    this.touchActive = false;  // on-screen controls are in use
    this.mode = 'swipe';       // 'tilt' | 'swipe' | 'buttons'
    this.autoGas = false;
    this.swipe = 0;            // analog steer from the swipe pad (-1..1)
    this.steerScale = 0.8;     // touch steering sensitivity (max lock fraction)
    this.steerExpo = 1.6;      // response curve of swipe / tilt: > 1 = softer around the centre
    this.tilt = new TiltSensor();
    this.onKeyDown = (e) => {
      if (e.repeat) { if (this.capture && (KEY_MAP[e.code] || e.code === 'Escape')) e.preventDefault(); return; }
      const k = KEY_MAP[e.code];
      if (k) {
        if (this.capture) { this.down.add(k); e.preventDefault(); }
        return;
      }
      switch (e.code) {
        case 'Escape': case 'KeyP': this.h.pause && this.h.pause(); if (this.capture) e.preventDefault(); break;
        case 'KeyC': this.h.camera && this.h.camera(); break;
        case 'KeyR': this.h.reset && this.h.reset(); break;
        case 'KeyM': this.h.mute && this.h.mute(); break;
        case 'KeyB': this.h.pitPlan && this.h.pitPlan(); break;
        default: break;
      }
    };
    this.onKeyUp = (e) => {
      const k = KEY_MAP[e.code];
      if (k) { this.down.delete(k); if (this.capture) e.preventDefault(); }
    };
    this.onBlur = () => this.clear();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  setTouch(name, on) { this.touch[name] = on; }
  setSwipe(v) { this.swipe = Math.max(-1, Math.min(1, v)); }
  calibrateTilt() { this.tilt.wantCal = true; if (this.tilt.alive) this.tilt.calibrate(); }
  clear() { this.down.clear(); Object.keys(this.touch).forEach((k) => (this.touch[k] = false)); this.swipe = 0; }

  /** Poll all devices and return the control state (reused object). */
  read() {
    const d = this.down, t = this.touch, c = this.ctl;
    let steer = (d.has('right') || t.right ? 1 : 0) - (d.has('left') || t.left ? 1 : 0);
    if (steer !== 0 && (t.left || t.right)) steer *= this.steerScale;
    if (steer === 0 && this.touchActive) {
      if (this.mode === 'tilt' && this.tilt.alive) steer = this.tilt.value;
      else if (this.mode === 'swipe') steer = this.swipe;
      // softer response around the centre for thumbs and tilting (fine corrections at speed)
      steer = Math.sign(steer) * Math.pow(Math.abs(steer), this.steerExpo) * this.steerScale;
    }
    let throttle = d.has('up') || t.gas ? 1 : 0;
    let brake = d.has('down') || t.brake ? 1 : 0;
    let hand = d.has('hand') || t.hand;
    // DRS opens when available (key held / tapped); with auto gas on a phone it opens by itself
    let drs = d.has('drs') || t.drs || (this.touchActive && this.autoGas);
    if (this.touchActive && this.autoGas && !brake) throttle = 1;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && Array.from(pads).find((p) => p && p.connected);
    if (pad) {
      const ax = pad.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer = Math.max(-1, Math.min(1, ax));
      const rt = pad.buttons[7] ? pad.buttons[7].value : 0, lt = pad.buttons[6] ? pad.buttons[6].value : 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (pad.buttons[0] && pad.buttons[0].pressed) hand = true;
      if (pad.buttons[5] && pad.buttons[5].pressed) drs = true;
      const edge = (name, idx, fn) => {
        const p = pad.buttons[idx] && pad.buttons[idx].pressed;
        if (p && !this.padPrev[name] && fn) fn();
        this.padPrev[name] = p;
      };
      edge('start', 9, this.h.pause); edge('y', 3, this.h.camera); edge('x', 2, this.h.reset); edge('b', 1, this.h.pitPlan);
    }
    c.steer = steer; c.throttle = throttle; c.brake = brake; c.handbrake = hand; c.drs = drs;
    return c;
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.tilt.dispose();
  }
}
