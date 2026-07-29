import { Vec2, clamp } from '@zombie-survivor/shared';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from './utils/constants';

export class Camera {
  /** World position the camera is centered on */
  pos: Vec2 = { x: 0, y: 0 };
  zoom: number = 1;
  private _targetZoom: number = 1;

  // Screen shake
  shakeIntensity: number = 0;
  shakeTimer: number = 0;

  readonly MIN_ZOOM = 0.3;
  readonly MAX_ZOOM = 3;

  follow(target: Vec2, dt: number): void {
    // Smooth camera follow
    const lerpFactor = 1 - Math.pow(0.01, dt);
    this.pos.x += (target.x - this.pos.x) * lerpFactor;
    this.pos.y += (target.y - this.pos.y) * lerpFactor;

    // Smooth zoom transition
    this.zoom += (this._targetZoom - this.zoom) * lerpFactor;
  }

  /** Set target zoom level (will lerp smoothly) */
  setZoom(level: number): void {
    this._targetZoom = clamp(level, this.MIN_ZOOM, this.MAX_ZOOM);
  }

  /** Handle scroll wheel zoom */
  handleScroll(delta: number): void {
    const step = delta > 0 ? -0.15 : 0.15;
    this.setZoom(this._targetZoom + step);
  }

  shake(intensity: number, duration: number = 0.3): void {
    this.shakeIntensity = intensity;
    this.shakeTimer = duration;
  }

  update(dt: number): void {
    if (this.shakeTimer > 0) {
      this.shakeTimer -= dt;
      if (this.shakeTimer < 0) this.shakeTimer = 0;
    }
  }

  /** Get the visible world-space rectangle */
  getVisibleBounds(): { left: number; top: number; right: number; bottom: number } {
    const halfW = CANVAS_WIDTH / (2 * this.zoom);
    const halfH = CANVAS_HEIGHT / (2 * this.zoom);
    return {
      left: this.pos.x - halfW,
      top: this.pos.y - halfH,
      right: this.pos.x + halfW,
      bottom: this.pos.y + halfH,
    };
  }

  /** Convert screen pixel coords to world coords (accounting for zoom) */
  screenToWorld(screenX: number, screenY: number): Vec2 {
    const bounds = this.getVisibleBounds();
    return {
      x: bounds.left + (screenX / CANVAS_WIDTH) * (bounds.right - bounds.left),
      y: bounds.top + (screenY / CANVAS_HEIGHT) * (bounds.bottom - bounds.top),
    };
  }
}
