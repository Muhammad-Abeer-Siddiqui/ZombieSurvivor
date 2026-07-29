import { Entity } from '../entities/Entity';
import { TILE_EMPTY } from '../data/maps';
import { TILE_SIZE } from '../utils/constants';
import { Projectile } from '../entities/Projectile';
import { Zombie } from '../entities/Zombie';

export interface AABB {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class CollisionSystem {
  static entitiesOverlap(a: Entity, b: Entity): boolean {
    const dx = a.pos.x - b.pos.x;
    const dy = a.pos.y - b.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    return dist < a.size + b.size;
  }

  static pointOverlapsEntity(px: number, py: number, entity: Entity): boolean {
    const dx = px - entity.pos.x;
    const dy = py - entity.pos.y;
    return Math.sqrt(dx * dx + dy * dy) < entity.size;
  }

  static circleVsAABB(
    cx: number,
    cy: number,
    radius: number,
    rect: AABB,
  ): boolean {
    const nearestX = Math.max(rect.x, Math.min(cx, rect.x + rect.width));
    const nearestY = Math.max(rect.y, Math.min(cy, rect.y + rect.height));
    const dx = cx - nearestX;
    const dy = cy - nearestY;
    return dx * dx + dy * dy < radius * radius;
  }

  static getWallRects(
    tiles: number[][],
    mapWidth: number,
    mapHeight: number,
  ): AABB[] {
    const rects: AABB[] = [];
    for (let y = 0; y < tiles.length; y++) {
      for (let x = 0; x < tiles[y].length; x++) {
        if (tiles[y][x] !== TILE_EMPTY) {
          rects.push({
            x: x * TILE_SIZE,
            y: y * TILE_SIZE,
            width: TILE_SIZE,
            height: TILE_SIZE,
          });
        }
      }
    }
    return rects;
  }

  static resolveWallCollision(
    entity: Entity,
    walls: AABB[],
  ): boolean {
    let collided = false;
    for (const wall of walls) {
      if (this.circleVsAABB(entity.pos.x, entity.pos.y, entity.size, wall)) {
        const cx = wall.x + wall.width / 2;
        const cy = wall.y + wall.height / 2;
        const dx = entity.pos.x - cx;
        const dy = entity.pos.y - cy;
        const overlapX = (wall.width / 2 + entity.size) - Math.abs(dx);
        const overlapY = (wall.height / 2 + entity.size) - Math.abs(dy);

        if (overlapX < overlapY) {
          entity.pos.x += Math.sign(dx) * overlapX;
        } else {
          entity.pos.y += Math.sign(dy) * overlapY;
        }
        collided = true;
      }
    }
    return collided;
  }

  /** Returns list of killed zombies */
  static processProjectileHits(
    projectiles: Projectile[],
    zombies: Zombie[],
  ): Zombie[] {
    const killed: Zombie[] = [];

    for (const p of projectiles) {
      if (!p.alive) continue;

      for (const z of zombies) {
        if (!z.alive) continue;
        if (p.hitEntities.has(z.config.id + '_' + z.pos.x + '_' + z.pos.y)) continue;

        if (this.entitiesOverlap(p, z)) {
          z.takeDamage(p.damage);
          p.hitEntities.add(z.config.id + '_' + z.pos.x + '_' + z.pos.y);

          // Knockback
          const kbForce = 250;
          const speed = Math.sqrt(p.velocity.x * p.velocity.x + p.velocity.y * p.velocity.y);
          if (speed > 0) {
            z.knockbackX = (p.velocity.x / speed) * kbForce;
            z.knockbackY = (p.velocity.y / speed) * kbForce;
          }

          if (p.hitEntities.size >= p.maxHits) {
            p.alive = false;
          }

          if (!z.alive) {
            killed.push(z);
          }
          break;
        }
      }
    }

    return killed;
  }

  static processProjectileWallCollision(
    projectiles: Projectile[],
    walls: AABB[],
  ): AABB[] {
    const hitWalls: AABB[] = [];
    for (const p of projectiles) {
      if (!p.alive) continue;
      for (const wall of walls) {
        if (this.circleVsAABB(p.pos.x, p.pos.y, p.size, wall)) {
          p.alive = false;
          hitWalls.push(wall);
          break;
        }
      }
    }
    return hitWalls;
  }

  static resolveEntityCollision(a: Entity, b: Entity): void {
    const dx = b.pos.x - a.pos.x;
    const dy = b.pos.y - a.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const minDist = a.size + b.size;
    if (dist < minDist && dist > 0) {
      const overlap = (minDist - dist) / 2;
      const nx = dx / dist;
      const ny = dy / dist;
      a.pos.x -= nx * overlap;
      a.pos.y -= ny * overlap;
      b.pos.x += nx * overlap;
      b.pos.y += ny * overlap;
    }
  }
}
