import { Vec2, vec2 } from '@zombie-survivor/shared';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from './utils/constants';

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

  private canvas: HTMLCanvasElement;
  private prevMouseDown: boolean = false;
  private keyPressedThisFrame: Set<string> = new Set();
  private prevKeys: Set<string> = new Set();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      // If in text mode, capture character input
      if (this.textMode) {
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
      // Only prevent default for game keys (not F12/dev tools/other browser keys)
      const gameKeys = ['KeyW','KeyA','KeyS','KeyD','KeyB','KeyP','KeyR','KeyE','KeyF',
        'Digit1','Digit2','ShiftLeft','ShiftRight',
        'ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Space','Escape'];
      if (gameKeys.includes(e.code)) {
        e.preventDefault();
      }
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
      if (e.button === 0) { this.mouseDown = true; e.preventDefault(); }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    window.addEventListener('wheel', (e) => {
      this.wheelDelta += e.deltaY;
      e.preventDefault();
    }, { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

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

    // Track justClicked
    this.justClicked = this.mouseDown && !this.prevMouseDown;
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

  /** Normalized 2D direction from WASD / arrow keys */
  getMovementDir(): Vec2 {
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
  }

  /** Stop text capture without confirming */
  stopTextCapture(): void {
    this.textMode = false;
    this.textBuffer = '';
    this.textConfirmCallback = null;
    this.textCancelCallback = null;
  }

  /** Check if the user just clicked on a rectangular button area */
  isClickedInRect(x: number, y: number, w: number, h: number): boolean {
    return this.justClicked &&
      this.mousePos.x >= x && this.mousePos.x <= x + w &&
      this.mousePos.y >= y && this.mousePos.y <= y + h;
  }
}
