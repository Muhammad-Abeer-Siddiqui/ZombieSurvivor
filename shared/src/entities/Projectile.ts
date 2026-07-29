import { Entity } from './Entity';
import { PROJECTILE_SIZE, PROJECTILE_LIFETIME } from '../utils/constants';

export interface ProjectileState {
  id: number;
  x: number;
  y: number;
  angle: number;
  color: string;
  alive: boolean;
}

export class Projectile extends Entity {
  speed: number;
  damage: number;
  maxHits: number;
  lifetime: number;
  color: string;
  ownerId: string = '';
  hitEntities: Set<string> = new Set(); // track hit entity IDs (session IDs)

  constructor(
    x: number,
    y: number,
    angle: number,
    speed: number,
    damage: number,
    maxHits: number,
    color: string,
    ownerId?: string,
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
    if (ownerId) this.ownerId = ownerId;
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

  toState(id: number): ProjectileState {
    return {
      id,
      x: this.pos.x,
      y: this.pos.y,
      angle: this.angle,
      color: this.color,
      alive: this.alive,
    };
  }
}
