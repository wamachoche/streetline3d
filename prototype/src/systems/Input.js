// Keyboard, mouse and multi-touch input. Touch buttons use Pointer Events with
// per-pointer capture, so a joystick thumb and several trick buttons can be
// held at the same time.

const KEY_TRIGGER = {
  Space: 'ollie', KeyJ: 'kickflip', KeyK: 'heelflip', KeyL: 'shove', KeyX: 'shove360',
  KeyF: 'grind', KeyR: 'reset', KeyP: 'pause', Escape: 'pause', KeyV: 'camera', Enter: 'confirm'
};
const KEY_HELD = {
  ShiftLeft: 'manual', ShiftRight: 'manual', KeyC: 'manual', KeyB: 'brake', KeyQ: 'spinL', KeyE: 'spinR'
};
const KEY_MOVE = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right'
};
const HELD_ACTIONS = ['manual', 'brake', 'spinL', 'spinR'];

export class Input {
  constructor() {
    this.keys = new Set();
    this.keyHeld = new Set();
    this.heldKeyCodes = new Map();
    this.heldCounts = {};
    this.heldPointers = new Map();
    this.pressed = [];
    this.joy = { active: false, pointerId: null, x: 0, y: 0, valueX: 0, valueY: 0 };
    this.lastShove = 0;
    this._bound = false;

    window.addEventListener('keydown', (e) => this._onKeyDown(e));
    window.addEventListener('keyup', (e) => this._onKeyUp(e));
    window.addEventListener('blur', () => this.clearAll());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clearAll(); });
  }

  // ------------------------------------------------------------ keyboard
  _isTypingTarget(e) {
    const el = e.target;
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'select' || tag === 'textarea' || el.isContentEditable;
  }

  _onKeyDown(e) {
    if (this._isTypingTarget(e)) return;
    const code = e.code;
    if (KEY_MOVE[code] || KEY_TRIGGER[code] || KEY_HELD[code]) {
      // Space would otherwise scroll or activate a focused button.
      if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
    }
    if (KEY_MOVE[code]) { this.keys.add(KEY_MOVE[code]); return; }
    if (KEY_HELD[code]) {
      const action = KEY_HELD[code];
      this.heldKeyCodes.set(code, action);
      this.keyHeld.add(action);
      return;
    }
    if (KEY_TRIGGER[code]) {
      if (e.repeat) return;
      this.triggerAction(KEY_TRIGGER[code]);
    }
  }

  _onKeyUp(e) {
    const code = e.code;
    if (KEY_MOVE[code]) { this.keys.delete(KEY_MOVE[code]); return; }
    if (KEY_HELD[code]) {
      // Only release if no other physical key holds the same action.
      this.heldKeyCodes.delete(code);
      const stillHeld = [...this.heldKeyCodes.values()].includes(KEY_HELD[code]);
      if (!stillHeld) this.keyHeld.delete(KEY_HELD[code]);
    }
  }

  // ------------------------------------------------------------ actions
  triggerAction(action) {
    if (!action) return;
    if (action === 'shove') {
      const now = performance.now();
      if (now - this.lastShove < 320) {
        this.lastShove = 0;
        this.pressed.push('shove360');
      } else {
        this.lastShove = now;
        this.pressed.push('shove');
      }
      return;
    }
    this.pressed.push(action);
  }

  consumePressed() {
    if (!this.pressed.length) return [];
    const out = this.pressed;
    this.pressed = [];
    return out;
  }

  clearPressed() { this.pressed = []; }

  // ------------------------------------------------------------ touch UI
  bindJoystick(zone, knob) {
    const state = this.joy;
    const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
    const update = (e) => {
      const r = zone.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const max = r.width * 0.33;
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
      setKnob(dx, dy);
      state.valueX = dx / max;
      state.valueY = dy / max;
    };
    zone.addEventListener('pointerdown', (e) => {
      if (state.active) return;
      e.preventDefault();
      state.active = true; state.pointerId = e.pointerId;
      zone.classList.add('is-active');
      try { zone.setPointerCapture(e.pointerId); } catch { /* not fatal */ }
      update(e);
    });
    zone.addEventListener('pointermove', (e) => {
      if (!state.active || e.pointerId !== state.pointerId) return;
      e.preventDefault();
      update(e);
    });
    const end = (e) => {
      if (!state.active || (e.pointerId !== undefined && e.pointerId !== state.pointerId)) return;
      state.active = false; state.pointerId = null; state.valueX = 0; state.valueY = 0;
      zone.classList.remove('is-active');
      setKnob(0, 0);
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
  }

  bindButtons(container) {
    if (!container) return;
    const buttons = container.querySelectorAll('[data-act]');
    buttons.forEach((btn) => {
      const action = btn.dataset.act;
      const isHeld = btn.dataset.held === 'true';
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!isHeld) {
          btn.classList.add('is-down');
          window.setTimeout(() => btn.classList.remove('is-down'), 110);
          this.triggerAction(action);
          return;
        }
        btn.classList.add('is-down');
        btn.setPointerCapture?.(e.pointerId);
        this.heldPointers.set(e.pointerId, { action, btn });
        this.heldCounts[action] = (this.heldCounts[action] || 0) + 1;
      });
      const release = (e) => {
        if (!isHeld) return;
        const rec = this.heldPointers.get(e.pointerId);
        if (!rec) return;
        this.heldPointers.delete(e.pointerId);
        this.heldCounts[rec.action] = Math.max(0, (this.heldCounts[rec.action] || 1) - 1);
        rec.btn.classList.remove('is-down');
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('lostpointercapture', release);
    });
  }

  isHeld(action) {
    return this.keyHeld.has(action) || (this.heldCounts[action] || 0) > 0;
  }

  clearAll() {
    this.keys.clear();
    this.keyHeld.clear();
    this.heldKeyCodes.clear();
    for (const rec of this.heldPointers.values()) rec.btn.classList.remove('is-down');
    this.heldPointers.clear();
    this.heldCounts = {};
    this.joy.active = false; this.joy.pointerId = null; this.joy.valueX = 0; this.joy.valueY = 0;
    const zone = document.getElementById('joystick-zone');
    if (zone) zone.classList.remove('is-active');
    const knob = document.getElementById('joystick-knob');
    if (knob) knob.style.transform = 'translate(0px, 0px)';
  }

  get steer() {
    let s = this.joy.valueX;
    if (this.keys.has('left')) s -= 1;
    if (this.keys.has('right')) s += 1;
    return Math.max(-1, Math.min(1, s));
  }

  get throttle() {
    let t = -this.joy.valueY;
    if (this.keys.has('up')) t += 1;
    if (this.keys.has('down')) t -= 1;
    return Math.max(-1, Math.min(1, t));
  }

  get held() {
    const out = {};
    for (const a of HELD_ACTIONS) out[a] = this.isHeld(a);
    return out;
  }
}
