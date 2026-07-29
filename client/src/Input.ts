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

  private canvas: HTMLCanvasElement;
  private prevMouseDown: boolean = false;
  private keyPressedThisFrame: Set<string> = new Set();
  private prevKeys: Set<string> = new Set();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      e.preventDefault();
    });
    window.addEventListener('mousemove', (e) => {
      this.mousePos = this.clientToCanvas(e.clientX, e.clientY);
    });
    window.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.mouseDown = true;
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
}
