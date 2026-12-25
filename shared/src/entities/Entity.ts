import { Vec2, vec2 } from '../utils/math';

export abstract class Entity {
  pos: Vec2;
  size: number;
  velocity: Vec2 = vec2(0, 0);
  health: number;
  maxHealth: number;
  alive: boolean = true;
  angle: number = 0;
  /** ID in multiplayer snapshots; empty until the entity is first sent */
  netId: string = '';

  // Hit flash
  hitFlashTimer: number = 0;
  protected hitFlashDuration: number = 0.3;

  constructor(x: number, y: number, size: number, health: number) {
    this.pos = vec2(x, y);
    this.size = size;
    this.health = health;
    this.maxHealth = health;
  }

  takeDamage(amount: number): void {
    this.health -= amount;
    this.hitFlashTimer = this.hitFlashDuration;
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
    }
  }

  updateHitFlash(dt: number): void {
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
    }
  }

  get centerX(): number {
    return this.pos.x;
  }

  get centerY(): number {
    return this.pos.y;
  }

  get radius(): number {
    return this.size;
  }

  overlaps(other: Entity): boolean {
    const dx = this.pos.x - other.pos.x;
    const dy = this.pos.y - other.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    return dist < this.size + other.size;
  }
}
