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
            x: x * TILE_SIZE - 1,
            y: y * TILE_SIZE - 1,
            width: TILE_SIZE + 2,
            height: TILE_SIZE + 2,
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

  /**
   * Projectile-vs-wall collision with segment tracing.
   * Checks the bullet's path from its previous position (computed from velocity)
   * to its current position against walls expanded by the bullet's radius.
   * This closes diagonal corner gaps and prevents tunneling.
   */
  static processProjectileWallCollision(
    projectiles: Projectile[],
    walls: AABB[],
    dt: number,
  ): AABB[] {
    const hitWalls: AABB[] = [];
    for (const p of projectiles) {
      if (!p.alive) continue;

      // Compute previous position from current pos and velocity
      const prevX = p.pos.x - p.velocity.x * dt;
      const prevY = p.pos.y - p.velocity.y * dt;

      for (const wall of walls) {
        // Expand wall rect by the bullet's radius to close corner gaps
        const expanded: AABB = {
          x: wall.x - p.size,
          y: wall.y - p.size,
          width: wall.width + p.size * 2,
          height: wall.height + p.size * 2,
        };

        // Segment trace from previous to current position against expanded rect
        if (CollisionSystem.segmentIntersectsAABB(prevX, prevY, p.pos.x, p.pos.y, expanded)) {
          p.alive = false;
          hitWalls.push(wall);
          break;
        }
      }
    }
    return hitWalls;
  }

  /** Line-of-sight check: is there a clear path between two points through all walls? */
  static hasLineOfSight(
    x1: number, y1: number,
    x2: number, y2: number,
    walls: AABB[],
    /** When true, walls containing (x1,y1) are ignored — used for movement targeting */
    skipStartInside: boolean = true,
    /** When true, walls containing (x2,y2) are ignored — used for movement targeting */
    skipEndInside: boolean = true,
  ): boolean {
    for (const wall of walls) {
      const startInside = x1 >= wall.x && x1 <= wall.x + wall.width && y1 >= wall.y && y1 <= wall.y + wall.height;
      if (skipStartInside && startInside) continue;

      if (skipEndInside) {
        const endInside = x2 >= wall.x && x2 <= wall.x + wall.width && y2 >= wall.y && y2 <= wall.y + wall.height;
        if (endInside) continue;
      }

      if (this.segmentIntersectsAABB(x1, y1, x2, y2, wall)) {
        return false;
      }
    }
    return true;
  }

  /** Liang-Barsky segment-vs-AABB intersection test */
  private static segmentIntersectsAABB(
    x1: number, y1: number,
    x2: number, y2: number,
    rect: AABB,
  ): boolean {
    let tMin = 0, tMax = 1;
    const dx = x2 - x1;
    const dy = y2 - y1;

    // X slab
    if (Math.abs(dx) < 0.001) {
      if (x1 < rect.x || x1 > rect.x + rect.width) return false;
    } else {
      let t1 = (rect.x - x1) / dx;
      let t2 = (rect.x + rect.width - x1) / dx;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }

    // Y slab
    if (Math.abs(dy) < 0.001) {
      if (y1 < rect.y || y1 > rect.y + rect.height) return false;
    } else {
      let t1 = (rect.y - y1) / dy;
      let t2 = (rect.y + rect.height - y1) / dy;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }

    return tMin < 1 && tMax > 0 && tMin < tMax;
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
