import { Entity } from './Entity';
import { Vec2, distance } from '../utils/math';

export interface CoinPickupState {
  id: number;
  x: number;
  y: number;
  value: number;
  alive: boolean;
}

export class CoinPickup extends Entity {
  value: number;
  lifetime: number = 15;
  private bobPhase: number = Math.random() * Math.PI * 2;

  constructor(x: number, y: number, value: number) {
    super(x, y, 5, 999);
    this.value = value;
  }

  update(dt: number): void {
    this.lifetime -= dt;
    if (this.lifetime <= 0) {
      this.alive = false;
      return;
    }
    this.bobPhase += dt * 4;
  }

  /** Apply coin magnet toward nearest player */
  applyMagnet(dt: number, playerPos: Vec2, magnetRange: number = 120): void {
    const dx = playerPos.x - this.pos.x;
    const dy = playerPos.y - this.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < magnetRange && dist > 1) {
      const pullSpeed = 180 * (1 - dist / magnetRange);
      this.pos.x += (dx / dist) * pullSpeed * dt;
      this.pos.y += (dy / dist) * pullSpeed * dt;
    }
  }

  /** Check if a player at given position can collect this coin */
  canCollect(playerPos: Vec2, playerSize: number = 16): boolean {
    return distance(this.pos, playerPos) < this.size + playerSize + 6;
  }

  toState(id: number): CoinPickupState {
    return {
      id,
      x: this.pos.x,
      y: this.pos.y,
      value: this.value,
      alive: this.alive,
    };
  }
}
