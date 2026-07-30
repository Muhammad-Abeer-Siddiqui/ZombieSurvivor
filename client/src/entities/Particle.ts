import { Entity } from '@zombie-survivor/shared';

export class Particle extends Entity {
  lifetime: number;
  maxLifetime: number;
  color: string;
  hasGravity: boolean;
  private alpha: number = 1;

  constructor(
    x: number,
    y: number,
    velX: number,
    velY: number,
    size: number,
    lifetime: number,
    color: string,
    gravity: boolean = false,
  ) {
    super(x, y, size, 999);
    this.velocity.x = velX;
    this.velocity.y = velY;
    this.lifetime = lifetime;
    this.maxLifetime = lifetime;
    this.color = color;
    this.hasGravity = gravity;
  }

  update(dt: number): void {
    this.lifetime -= dt;
    if (this.lifetime <= 0) {
      this.alive = false;
      return;
    }

    // Move
    this.pos.x += this.velocity.x * dt;
    this.pos.y += this.velocity.y * dt;

    // Gravity
    if (this.hasGravity) {
      this.velocity.y += 200 * dt;
    }

    // Friction
    this.velocity.x *= 0.98;
    this.velocity.y *= 0.98;

    // Fade out
    this.alpha = Math.max(0, this.lifetime / this.maxLifetime);
  }

  /** Required by ParticleSystem — draws this particle */
  draw(ctx: CanvasRenderingContext2D): void {
    this.drawShape(ctx);
  }

  protected drawShape(ctx: CanvasRenderingContext2D): void {
    ctx.globalAlpha = this.alpha;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(0, 0, this.size * this.alpha, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
