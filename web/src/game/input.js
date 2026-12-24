// Keyboard, touch (buttons / swipe / tilt) and gamepad input -> a single control state.
/** Rebindable driving keys: action -> [primary, secondary] key codes. */
export const DEFAULT_KEYS = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  hand: ['Space', ''], shiftUp: ['KeyE', 'ShiftRight'], shiftDown: ['KeyQ', 'ControlRight'],
};
let KEY_MAP = {};
/** Apply a binding table (missing actions fall back to the defaults). */
export function setKeyBinds(binds) {
  const b = { ...DEFAULT_KEYS, ...(binds || {}) };
  KEY_MAP = {};
  for (const [act, codes] of Object.entries(b)) for (const c of codes) if (c) KEY_MAP[c] = act;
}
setKeyBinds(null);
let keyCapture = null;   // callback while the menu waits for a key to bind
export function captureKey(cb) { keyCapture = cb; }
/** Stop waiting for a key; true if a menu was waiting. */
export function cancelCapture() { const was = !!keyCapture; keyCapture = null; return was; }

// Tilt steering: degrees of "steering wheel" rotation for full lock, and dead zone.
const TILT_FULL_DEG = 24;
const TILT_DEAD_DEG = 1.8;

/**
 * Gamepad / wheel mapping (standard layout by default: left stick, RT / LT). Pedals may be axes
 * (wheels: rest value +1 or -1, pressed goes the other way) or analog buttons. `range` is the
 * share of the steering axis travel that means full lock (wheels with 900 deg want 0.33-0.5).
 */
export const DEFAULT_PAD = {
  steer: { index: 0, invert: false },
  throttle: { kind: 'button', index: 7 },
  brake: { kind: 'button', index: 6 },
  range: 1, deadzone: 0.08,
};
const CAPTURE_MS = 8000;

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
    this.tapped = new Set();   // keys pressed since the last read(): a quick tap must not fall between two frames
    this.touch = { left: false, right: false, gas: false, brake: false, hand: false };
    this.capture = false;      // true while racing: swallow game keys
    this.ctl = { steer: 0, throttle: 0, brake: 0, handbrake: false, drs: true, shiftUp: false, shiftDown: false };
    this.padPrev = {};
    // mobile
    this.touchActive = false;  // on-screen controls are in use
    this.mode = 'swipe';       // 'tilt' | 'swipe' | 'buttons'
    this.autoGas = false;
    this.swipe = 0;            // analog steer from the swipe pad (-1..1)
    this.steerScale = 0.8;     // touch steering sensitivity (max lock fraction)
    this.steerExpo = 1.6;      // response curve of swipe / tilt: > 1 = softer around the centre
    this.tilt = new TiltSensor();
    // gamepad / wheel
    this.pad = JSON.parse(JSON.stringify(DEFAULT_PAD));
    this.padId = '';           // id of the controller in use ('' = none)
    this.capturing = null;     // { what, axes, buttons, cb, until } while assigning a control
    this.onKeyDown = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;   // typing a name / room code
      if (keyCapture) { e.preventDefault(); const f = keyCapture; keyCapture = null; f(e.code === 'Escape' ? null : e.code); return; }
      if (e.repeat) { if (this.capture && (KEY_MAP[e.code] || e.code === 'Escape')) e.preventDefault(); return; }
      const k = KEY_MAP[e.code];
      if (k) {
        if (this.capture) { this.down.add(k); this.tapped.add(k); e.preventDefault(); }
        return;
      }
      switch (e.code) {
        case 'Escape': case 'KeyP': this.h.pause && this.h.pause(); if (this.capture) e.preventDefault(); break;
        case 'KeyC': this.h.camera && this.h.camera(); break;
        case 'KeyR': this.h.reset && this.h.reset(); break;
        case 'KeyM': this.h.mute && this.h.mute(); break;
        case 'KeyB': this.h.pitPlan && this.h.pitPlan(); break;
        case 'KeyF': case 'Backspace': this.h.flashback && this.h.flashback(); if (this.capture) e.preventDefault(); break;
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
  clear() { this.down.clear(); this.tapped.clear(); Object.keys(this.touch).forEach((k) => (this.touch[k] = false)); this.swipe = 0; }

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
    let shiftUp = d.has('shiftUp') || this.tapped.has('shiftUp'), shiftDown = d.has('shiftDown') || this.tapped.has('shiftDown');
    this.tapped.clear();
    // DRS opens by itself whenever race control allows it (the sim closes it under braking)
    let drs = true;
    if (this.touchActive && this.autoGas && !brake) throttle = 1;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && Array.from(pads).find((p) => p && p.connected);
    this.padId = pad ? pad.id : '';
    if (pad && this.capturing) this.pollCapture(pad);
    else if (pad) {
      const cfg = this.pad;
      let ax = pad.axes[cfg.steer.index] || 0;
      if (cfg.steer.invert) ax = -ax;
      if (Math.abs(ax) > cfg.deadzone) {
        const sgn = ax < 0 ? -1 : 1;
        const mag = (Math.abs(ax) - cfg.deadzone) / (1 - cfg.deadzone) / Math.max(0.1, cfg.range);
        steer = sgn * Math.min(1, mag);
      }
      const rt = this.pedal(pad, cfg.throttle), lt = this.pedal(pad, cfg.brake);
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (pad.buttons[0] && pad.buttons[0].pressed) hand = true;
      if (pad.buttons[5] && pad.buttons[5].pressed) shiftUp = true;    // RB / right paddle
      if (pad.buttons[4] && pad.buttons[4].pressed) shiftDown = true;  // LB / left paddle
      const edge = (name, idx, fn) => {
        const p = pad.buttons[idx] && pad.buttons[idx].pressed;
        if (p && !this.padPrev[name] && fn) fn();
        this.padPrev[name] = p;
      };
      edge('start', 9, this.h.pause); edge('y', 3, this.h.camera); edge('x', 2, this.h.reset); edge('b', 1, this.h.pitPlan); edge('back', 8, this.h.flashback);
    }
    c.steer = steer; c.throttle = throttle; c.brake = brake; c.handbrake = hand; c.drs = drs; c.shiftUp = shiftUp; c.shiftDown = shiftDown;
    return c;
  }

  /** 0..1 from a pedal mapping (analog button, or an axis with its rest position and direction). */
  pedal(pad, m) {
    if (!m) return 0;
    if (m.kind === 'button') return pad.buttons[m.index] ? pad.buttons[m.index].value : 0;
    const v = pad.axes[m.index];
    if (v == null) return 0;
    const span = Math.abs(m.rest) > 0.5 ? 2 : 1;   // a pedal resting at +1 / -1 travels the whole axis
    return Math.max(0, Math.min(1, ((v - m.rest) * m.dir) / span));
  }

  /**
   * Assign a control by moving it: `what` = steer | throttle | brake. The callback gets the new
   * mapping, or null when nothing moved in time / no controller is connected.
   */
  capturePad(what, cb) {
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    const pad = pads.find((p) => p && p.connected);
    if (!pad) { cb(null); return false; }
    this.capturing = { what, axes: Array.from(pad.axes), buttons: pad.buttons.map((b) => b.value), cb, until: performance.now() + CAPTURE_MS };
    return true;
  }
  cancelCapture() { if (this.capturing) { const c = this.capturing; this.capturing = null; c.cb(null); } }
  pollCapture(pad) {
    const c = this.capturing;
    let result = null;
    for (let i = 0; i < pad.axes.length && !result; i++) {
      const d = pad.axes[i] - (c.axes[i] || 0);
      if (Math.abs(d) > 0.5) {
        result = c.what === 'steer' ? { index: i, invert: d < 0 } : { kind: 'axis', index: i, rest: Math.round((c.axes[i] || 0) * 100) / 100, dir: d > 0 ? 1 : -1 };
      }
    }
    if (!result && c.what !== 'steer') {
      for (let i = 0; i < pad.buttons.length && !result; i++) {
        if (pad.buttons[i].value > 0.6 && (c.buttons[i] || 0) < 0.3) result = { kind: 'button', index: i };
      }
    }
    if (result) { this.capturing = null; this.pad[c.what] = result; c.cb(result); }
    else if (performance.now() > c.until) { this.capturing = null; c.cb(null); }
  }

  /** Force feedback / rumble on gamepads that support it (ms, 0..1). */
  rumble(ms, strength = 0.6) {
    try {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
      const pad = pads.find((p) => p && p.connected);
      const act = pad && (pad.vibrationActuator || (pad.hapticActuators && pad.hapticActuators[0]));
      if (act && act.playEffect) act.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
      else if (act && act.pulse) act.pulse(strength, ms);
    } catch (e) { /* ignore */ }
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.tilt.dispose();
  }
}
