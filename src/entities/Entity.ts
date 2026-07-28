import { Vec2, vec2 } from '../utils/math';

export abstract class Entity {
  pos: Vec2;
  size: number;
  velocity: Vec2 = vec2(0, 0);
  health: number;
  maxHealth: number;
  alive: boolean = true;
  angle: number = 0; // radians, direction entity is facing

  constructor(x: number, y: number, size: number, health: number) {
    this.pos = vec2(x, y);
    this.size = size;
    this.health = health;
    this.maxHealth = health;
  }

  abstract update(dt: number, ...args: unknown[]): void;

  draw(ctx: CanvasRenderingContext2D, _camera?: { x: number; y: number }): void {
    ctx.save();
    ctx.translate(this.pos.x, this.pos.y);
    this.drawShape(ctx);
    ctx.restore();
  }

  protected drawShape(_ctx: CanvasRenderingContext2D): void {
    // Override in subclasses
  }

  takeDamage(amount: number): void {
    this.health -= amount;
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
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
