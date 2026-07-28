import { Entity } from './Entity';
import { Vec2 } from '../utils/math';
import { PROJECTILE_SIZE, PROJECTILE_LIFETIME } from '../utils/constants';

export class Projectile extends Entity {
  speed: number;
  damage: number;
  maxHits: number;
  lifetime: number;
  color: string;
  hitEntities: Set<Entity> = new Set(); // track what we've already hit

  constructor(
    x: number,
    y: number,
    angle: number,
    speed: number,
    damage: number,
    maxHits: number,
    color: string,
  ) {
    super(x, y, PROJECTILE_SIZE, 999);
    this.speed = speed;
    this.damage = damage;
    this.maxHits = maxHits;
    this.lifetime = PROJECTILE_LIFETIME;
    this.color = color;
    this.angle = angle;
    this.velocity = {
      x: Math.cos(angle) * speed,
      y: Math.sin(angle) * speed,
    };
  }

  update(dt: number): void {
    this.lifetime -= dt;
    if (this.lifetime <= 0) {
      this.alive = false;
      return;
    }

    this.pos.x += this.velocity.x * dt;
    this.pos.y += this.velocity.y * dt;
  }

  protected drawShape(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = this.color;
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Trail
    ctx.fillStyle = this.color + '44';
    ctx.beginPath();
    ctx.arc(-this.velocity.x * 0.01, -this.velocity.y * 0.01, this.size * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
}
