import { Vec2, vec2 } from '@zombie-survivor/shared';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from './utils/constants';
import { TOUCH_BUTTONS, pointInButton, TouchButton } from './input/touchLayout';

/**
 * Single input abstraction for both desktop (keyboard + mouse) and mobile
 * (touch). Touch handlers write into the SAME public state the game reads
 * (mousePos, mouseDown, justClicked, keys, isPressed), so all existing game
 * logic works unchanged on both platforms. Desktop is 100% unaffected: touch
 * listeners only do anything when a touch-capable device is detected.
 */
export class Input {
  keys: Set<string> = new Set();
  /** Mouse position in canvas-logical pixels (already converted from client coords) */
  mousePos: Vec2 = vec2(0, 0);
  mouseDown: boolean = false;
  justClicked: boolean = false;
  /** Scroll wheel delta since last update (positive = zoom out, negative = zoom in) */
  wheelDelta: number = 0;

  /** Text capture state */
  textMode: boolean = false;
  textBuffer: string = '';
  textConfirmCallback: ((text: string) => void) | null = null;
  textCancelCallback: (() => void) | null = null;

  // ---- Touch / mobile state (ignored on desktop) ----
  readonly isTouchDevice: boolean;
  /**
   * Touch mode is active if the device reported touch at load, OR the user has
   * touched the screen at least once. The lazy part matters because device
   * emulation / a phone's touch capability can be enabled after the page loaded,
   * so a one-time constructor check would silently disable all mobile controls.
   */
  get touchActive(): boolean { return this.isTouchDevice || this.hasTouched; }
  private hasTouched: boolean = false;
  /** Virtual joystick output; getMovementDir() returns this when non-zero on touch devices */
  touchMoveDir: Vec2 = vec2(0, 0);
  joyActive: boolean = false;
  joyOrigin: Vec2 = vec2(0, 0);
  /** Clamped stick offset from the joystick origin (for drawing the knob) */
  joyOffset: Vec2 = vec2(0, 0);
  /** Buttons the game currently wants hit-tested + drawn (set via setTouchButtons) */
  enabledTouchButtons: string[] = [];
  /** Buttons currently held down (for pressed-highlight rendering) */
  activeTouchButtons: Set<string> = new Set();
  /** True only during active gameplay (not menus/pause/shop) — enables the joystick + aim zones */
  gameplayTouch: boolean = false;

  private canvas: HTMLCanvasElement;
  private prevMouseDown: boolean = false;
  private keyPressedThisFrame: Set<string> = new Set();
  private prevKeys: Set<string> = new Set();

  private static readonly JOY_RADIUS = 55;
  private static readonly JOY_DEADZONE = 10;
  private static readonly LEFT_ZONE = CANVAS_WIDTH * 0.4;

  private joyTouchId: number | null = null;
  private aimTouchId: number | null = null;
  private sprintTouchId: number | null = null;
  /** Key presses since the last frame, plus touch-injected ones (reload, weapon, shop, pause, ...) */
  private pendingPresses: string[] = [];
  /** A mouse press since the last frame, even if already released */
  private pendingClick: boolean = false;
  /** Maps button id → active touch identifier so highlight clears on release */
  private buttonTouchMap: Map<string, number> = new Map();
  /** Hidden DOM input used to summon the soft keyboard for text fields on mobile */
  private textInputEl: HTMLInputElement | null = null;
  /** Which weapon slot is currently selected (for the GUN toggle button) */
  private currentWeaponSlot: number = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isTouchDevice =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

    window.addEventListener('keydown', (e) => {
      // If in text mode, capture character input
      if (this.textMode) {
        // Let Ctrl/Cmd+V through to the paste listener below
        if (e.ctrlKey || e.metaKey) return;
        if (this.textInputEl) {
          // Mobile: the DOM input handles characters; we only handle confirm/cancel
          if (e.key === 'Enter') {
            const cb = this.textConfirmCallback;
            const text = this.textBuffer;
            this.stopTextCapture();
            cb?.(text);
            e.preventDefault();
          } else if (e.key === 'Escape') {
            const cb = this.textCancelCallback;
            this.stopTextCapture();
            cb?.();
            e.preventDefault();
          }
          return;
        }
        if (e.key === 'Enter') {
          const cb = this.textConfirmCallback;
          const text = this.textBuffer;
          this.stopTextCapture();
          cb?.(text);
          e.preventDefault();
        } else if (e.key === 'Escape') {
          const cb = this.textCancelCallback;
          this.stopTextCapture();
          cb?.();
          e.preventDefault();
        } else if (e.key === 'Backspace') {
          this.textBuffer = this.textBuffer.slice(0, -1);
          e.preventDefault();
        } else if (e.key.length === 1 && e.key !== ' ') {
          // Only allow printable characters, limit length
          if (this.textBuffer.length < 20) {
            this.textBuffer += e.key;
          }
          e.preventDefault();
        } else if (e.code === 'Space') {
          if (this.textBuffer.length < 20) {
            this.textBuffer += ' ';
          }
          e.preventDefault();
        }
        return; // Don't process game keys while in text mode
      }

      this.keys.add(e.code);
      // Queue the press itself, so a tap shorter than one frame still counts
      if (!e.repeat) this.pendingPresses.push(e.code);
      // Only prevent default for game keys (not F12/dev tools/other browser keys)
      const gameKeys = ['KeyW','KeyA','KeyS','KeyD','KeyB','KeyP','KeyR','KeyE','KeyF',
        'Digit1','Digit2','ShiftLeft','ShiftRight',
        'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Space','Escape'];
      if (gameKeys.includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener('paste', (e) => {
      if (!this.textMode || this.textInputEl) return;
      const text = (e.clipboardData?.getData('text') ?? '').replace(/\s+/g, ' ').trim();
      this.textBuffer = (this.textBuffer + text).slice(0, 20);
      e.preventDefault();
    });
    // Key-up and mouse-up never arrive while another window has focus, which
    // would leave the player walking or shooting on their own.
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (['ShiftLeft','ShiftRight','Space','Escape'].includes(e.code)) {
        e.preventDefault();
      }
    });
    window.addEventListener('mousemove', (e) => {
      this.mousePos = this.clientToCanvas(e.clientX, e.clientY);
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.mousePos = this.clientToCanvas(e.clientX, e.clientY);
      this.mouseDown = true;
      this.pendingClick = true;
      e.preventDefault();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    window.addEventListener('wheel', (e) => {
      this.wheelDelta += e.deltaY;
      e.preventDefault();
    }, { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    this.setupTouchListeners();
  }

  // ================= Touch handling =================

  private setupTouchListeners(): void {
    window.addEventListener('touchstart', (e) => {
      if (e.cancelable) e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        this.handleTouchStart(e.changedTouches[i]);
      }
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      if (e.cancelable) e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.joyTouchId) {
          this.updateJoystick(t);
        }
        if (t.identifier === this.aimTouchId) {
          this.mousePos = this.clientToCanvas(t.clientX, t.clientY);
          this.mouseDown = true;
        }
      }
    }, { passive: false });

    const endTouch = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        this.handleTouchEnd(e.changedTouches[i].identifier);
      }
    };
    window.addEventListener('touchend', endTouch, { passive: false });
    window.addEventListener('touchcancel', endTouch, { passive: false });
  }

  private handleTouchStart(touch: Touch): void {
    // Any real touch activates touch mode (see touchActive)
    this.hasTouched = true;
    // Tapping the canvas while a mobile text field is open dismisses the keyboard
    if (this.textMode && this.textInputEl) {
      this.textInputEl.blur();
    }

    const pos = this.clientToCanvas(touch.clientX, touch.clientY);

    // 1) On-screen buttons take priority over zones
    for (const btn of TOUCH_BUTTONS) {
      if (this.enabledTouchButtons.includes(btn.id) && pointInButton(pos.x, pos.y, btn)) {
        this.pressButton(btn, touch.identifier);
        return; // consumed — don't also aim/move
      }
    }

    // Zones (joystick left, aim right) are only active during real gameplay —
    // not menus, pause, or the shop, where every touch is a plain tap
    // (justClicked + mousePos) so buttons/items work anywhere.
    if (this.gameplayTouch && pos.x < Input.LEFT_ZONE && this.joyTouchId === null) {
      this.joyTouchId = touch.identifier;
      this.joyActive = true;
      this.joyOrigin = this.clampToCanvas(pos);
      this.updateJoystick(touch);
      return;
    }

    // 3) Otherwise → aim + shoot (also feeds justClicked for menu taps)
    if (this.aimTouchId === null) {
      this.aimTouchId = touch.identifier;
      this.mousePos = pos;
      this.mouseDown = true;
    }
  }

  private handleTouchEnd(identifier: number): void {
    if (identifier === this.joyTouchId) {
      this.joyTouchId = null;
      this.joyActive = false;
      this.touchMoveDir = vec2(0, 0);
      this.joyOffset = vec2(0, 0);
    }
    if (identifier === this.aimTouchId) {
      this.aimTouchId = null;
      this.mouseDown = false;
    }
    if (identifier === this.sprintTouchId) {
      this.sprintTouchId = null;
      this.keys.delete('ShiftLeft');
    }
    // Clear any button highlight tied to this touch
    for (const [id, touchId] of this.buttonTouchMap) {
      if (touchId === identifier) {
        this.activeTouchButtons.delete(id);
        this.buttonTouchMap.delete(id);
      }
    }
  }

  private updateJoystick(touch: Touch): void {
    const pos = this.clientToCanvas(touch.clientX, touch.clientY);
    let dx = pos.x - this.joyOrigin.x;
    let dy = pos.y - this.joyOrigin.y;
    const len = Math.sqrt(dx * dx + dy * dy);

    // Deadzone: small movements near the center = no input
    if (len < Input.JOY_DEADZONE) {
      this.joyOffset = vec2(dx, dy);
      this.touchMoveDir = vec2(0, 0);
      return;
    }

    if (len > Input.JOY_RADIUS) {
      dx = dx / len * Input.JOY_RADIUS;
      dy = dy / len * Input.JOY_RADIUS;
    }
    this.joyOffset = vec2(dx, dy);
    this.touchMoveDir = vec2(dx / Input.JOY_RADIUS, dy / Input.JOY_RADIUS);
  }

  private pressButton(btn: TouchButton, touchId: number): void {
    this.activeTouchButtons.add(btn.id);
    this.buttonTouchMap.set(btn.id, touchId);

    if (btn.type === 'hold') {
      if (btn.id === 'sprint') {
        this.sprintTouchId = touchId;
        this.keys.add('ShiftLeft');
      }
      return;
    }

    // tap buttons → one-frame key press injection
    switch (btn.id) {
      case 'reload': this.pendingPresses.push('KeyR'); break;
      case 'weapon':
        this.pendingPresses.push(this.currentWeaponSlot === 0 ? 'Digit2' : 'Digit1');
        break;
      case 'shop': this.pendingPresses.push('KeyB'); break;
      // 'pause' uses a dedicated code: in multiplayer Escape means "disconnect",
      // so the game handles TouchPause → pause overlay in both modes.
      case 'pause': this.pendingPresses.push('TouchPause'); break;
      case 'resume': this.pendingPresses.push('Escape'); break;
      case 'audio': this.pendingPresses.push('KeyA'); break;
      case 'quit': this.pendingPresses.push('KeyQ'); break;
    }
  }

  private clampToCanvas(pos: Vec2): Vec2 {
    return vec2(
      Math.max(0, Math.min(CANVAS_WIDTH, pos.x)),
      Math.max(0, Math.min(CANVAS_HEIGHT, pos.y)),
    );
  }

  /** Enable which on-screen touch buttons are active (called each frame by the game) */
  setTouchButtons(ids: string[]): void {
    this.enabledTouchButtons = ids;
  }

  /** Whether the touch joystick + aim zones are active (true only during gameplay) */
  setGameplayTouch(active: boolean): void {
    this.gameplayTouch = active;
  }

  /** Tell the touch layer which weapon slot is current (for the GUN toggle button) */
  setWeaponSlot(slot: number): void {
    this.currentWeaponSlot = slot;
  }

  // ================= Existing API (unchanged) =================

  /** Convert browser client coordinates to canvas-logical coordinates */
  private clientToCanvas(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / rect.width * CANVAS_WIDTH,
      y: (clientY - rect.top) / rect.height * CANVAS_HEIGHT,
    };
  }

  update(): void {
    // Track justPressed keys
    this.keyPressedThisFrame.clear();
    for (const key of this.keys) {
      if (!this.prevKeys.has(key)) {
        this.keyPressedThisFrame.add(key);
      }
    }
    this.prevKeys = new Set(this.keys);

    // Merge queued one-frame presses
    for (const code of this.pendingPresses) {
      this.keyPressedThisFrame.add(code);
    }
    this.pendingPresses.length = 0;

    // Track justClicked
    this.justClicked = this.pendingClick || (this.mouseDown && !this.prevMouseDown);
    this.pendingClick = false;
    this.prevMouseDown = this.mouseDown;
  }

  /** Consume and return the accumulated wheel delta */
  consumeWheelDelta(): number {
    const delta = this.wheelDelta;
    this.wheelDelta = 0;
    return delta;
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  isPressed(code: string): boolean {
    return this.keyPressedThisFrame.has(code);
  }

  /** Normalized 2D direction from the touch joystick, WASD, or arrow keys */
  getMovementDir(): Vec2 {
    // touchMoveDir is only ever written by touch events, so no device flag is
    // needed here — a non-zero value means a real joystick touch is held.
    if (this.touchMoveDir.x !== 0 || this.touchMoveDir.y !== 0) {
      return this.touchMoveDir;
    }
    let x = 0;
    let y = 0;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) y -= 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) y += 1;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) x -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) x += 1;
    const len = Math.sqrt(x * x + y * y);
    if (len > 0) {
      x /= len;
      y /= len;
    }
    return vec2(x, y);
  }

  /** Start capturing text input — game keys are suppressed until capture ends */
  startTextCapture(initial: string = ''): void {
    this.textMode = true;
    this.textBuffer = initial;
    if (this.touchActive) {
      this.showMobileInput(initial);
    }
  }

  /** Stop text capture without confirming */
  stopTextCapture(): void {
    this.textMode = false;
    this.textBuffer = '';
    this.textConfirmCallback = null;
    this.textCancelCallback = null;
    this.hideMobileInput();
  }

  /** Check if the user just clicked on a rectangular button area */
  isClickedInRect(x: number, y: number, w: number, h: number): boolean {
    return this.justClicked &&
      this.mousePos.x >= x && this.mousePos.x <= x + w &&
      this.mousePos.y >= y && this.mousePos.y <= y + h;
  }

  // ================= Mobile text entry =================

  /** Hidden offscreen input that summons the soft keyboard on mobile */
  private showMobileInput(initial: string): void {
    this.hideMobileInput();
    const el = document.createElement('input');
    el.type = 'text';
    el.value = initial;
    el.setAttribute('autocapitalize', 'off');
    el.setAttribute('autocomplete', 'off');
    el.style.position = 'fixed';
    el.style.left = '-10000px';
    el.style.top = '0';
    el.style.opacity = '0';
    el.style.height = '1px';
    el.style.width = '1px';
    document.body.appendChild(el);
    this.textInputEl = el;

    el.addEventListener('input', () => {
      this.textBuffer = el.value.slice(0, 20);
    });

    // When the user taps elsewhere (blur), dismiss the keyboard and stop capture.
    // Guarded against the hideMobileInput() removal path via the null check.
    el.addEventListener('blur', () => {
      if (this.textInputEl === el) {
        this.stopTextCapture();
      }
    });

    el.focus();
    // iOS can ignore focus() when it runs outside the raw touch event (this is
    // called from the game's rAF loop). Retry in the same turn; safe no-op if
    // the input was already removed by stopTextCapture().
    setTimeout(() => el.focus(), 0);
  }

  private hideMobileInput(): void {
    const el = this.textInputEl;
    this.textInputEl = null;
    if (el) el.remove();
  }
}
