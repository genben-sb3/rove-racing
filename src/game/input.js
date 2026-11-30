// Keyboard, touch and gamepad input -> a single control state.
const KEY_MAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand',
};

export class Input {
  constructor(handlers) {
    this.h = handlers; // { pause, camera, reset, mute }
    this.down = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, hand: false };
    this.capture = false;      // true while racing: swallow game keys
    this.ctl = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.padPrev = {};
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
        default: break;
      }
    };
    this.onKeyUp = (e) => {
      const k = KEY_MAP[e.code];
      if (k) { this.down.delete(k); if (this.capture) e.preventDefault(); }
    };
    this.onBlur = () => { this.down.clear(); Object.keys(this.touch).forEach((k) => (this.touch[k] = false)); };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  setTouch(name, on) { this.touch[name] = on; }
  clear() { this.down.clear(); Object.keys(this.touch).forEach((k) => (this.touch[k] = false)); }

  /** Poll all devices and return the control state (reused object). */
  read() {
    const d = this.down, t = this.touch, c = this.ctl;
    let steer = (d.has('right') || t.right ? 1 : 0) - (d.has('left') || t.left ? 1 : 0);
    let throttle = d.has('up') || t.gas ? 1 : 0;
    let brake = d.has('down') || t.brake ? 1 : 0;
    let hand = d.has('hand') || t.hand;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && Array.from(pads).find((p) => p && p.connected);
    if (pad) {
      const ax = pad.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer = Math.max(-1, Math.min(1, ax));
      const rt = pad.buttons[7] ? pad.buttons[7].value : 0, lt = pad.buttons[6] ? pad.buttons[6].value : 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      if (pad.buttons[0] && pad.buttons[0].pressed) hand = true;
      const edge = (name, idx, fn) => {
        const p = pad.buttons[idx] && pad.buttons[idx].pressed;
        if (p && !this.padPrev[name] && fn) fn();
        this.padPrev[name] = p;
      };
      edge('start', 9, this.h.pause); edge('y', 3, this.h.camera); edge('x', 2, this.h.reset);
    }
    c.steer = steer; c.throttle = throttle; c.brake = brake; c.handbrake = hand;
    return c;
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
