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

/** Anything the wall solver can move: a circle center plus its radius. */
export interface MovableEntity {
  pos: { x: number; y: number };
  size: number;
}

export class CollisionSystem {
  /** Scratch list for the swept-move narrow phase (no per-frame allocations). */
  private static readonly nearbyWalls: AABB[] = [];
  /** Safety bound; only reachable at speeds far beyond what the game allows. */
  private static readonly MAX_SUBSTEPS = 128;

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
    entity: MovableEntity,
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

        // Sign(0) would push by nothing and leave the entity stuck inside a
        // wall whose center it lands exactly on; pick a side instead.
        if (overlapX < overlapY) {
          entity.pos.x += (dx === 0 ? 1 : Math.sign(dx)) * overlapX;
        } else {
          entity.pos.y += (dy === 0 ? 1 : Math.sign(dy)) * overlapY;
        }
        collided = true;
      }
    }
    return collided;
  }

  /**
   * Move a circular entity by (dx, dy) with swept collision resolution.
   *
   * A single positional step can jump clean over a wall once the movement per
   * update exceeds the wall thickness — which is exactly what happens after a
   * few speed upgrades, because displacement grows with speed while the only
   * check ran once, at the destination. Instead the movement is split into
   * steps no larger than half the entity's radius, and every step resolves
   * against the walls it could touch, so the entity is always caught inside a
   * wall before it can cross it.
   *
   * X and Y are stepped separately, which is what lets an entity slide along a
   * wall instead of stopping dead when moving diagonally into it.
   *
   * Same function is used by the server's authoritative movement, the client's
   * single-player movement and the client's multiplayer prediction, so all
   * three agree on where the walls are.
   */
  static moveWithCollision(
    entity: MovableEntity,
    dx: number,
    dy: number,
    walls: AABB[],
  ): void {
    if ((dx === 0 && dy === 0) || !Number.isFinite(dx) || !Number.isFinite(dy)) return;

    if (walls.length === 0) {
      entity.pos.x += dx;
      entity.pos.y += dy;
      return;
    }

    // Only walls overlapping the swept bounds can possibly be hit.
    const minX = Math.min(entity.pos.x, entity.pos.x + dx) - entity.size;
    const maxX = Math.max(entity.pos.x, entity.pos.x + dx) + entity.size;
    const minY = Math.min(entity.pos.y, entity.pos.y + dy) - entity.size;
    const maxY = Math.max(entity.pos.y, entity.pos.y + dy) + entity.size;

    const nearby = CollisionSystem.nearbyWalls;
    nearby.length = 0;
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (w.x + w.width < minX || w.x > maxX) continue;
      if (w.y + w.height < minY || w.y > maxY) continue;
      nearby.push(w);
    }

    if (nearby.length === 0) {
      entity.pos.x += dx;
      entity.pos.y += dy;
      return;
    }

    // Step size comes from the hitbox, not from speed, so the no-tunnelling
    // guarantee holds at any speed the game can reach.
    const maxStep = Math.max(1, entity.size * 0.5);
    const distance = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.min(
      CollisionSystem.MAX_SUBSTEPS,
      Math.max(1, Math.ceil(distance / maxStep)),
    );
    const stepX = dx / steps;
    const stepY = dy / steps;

    for (let i = 0; i < steps; i++) {
      if (stepX !== 0) {
        entity.pos.x += stepX;
        CollisionSystem.resolveWallsFully(entity, nearby);
      }
      if (stepY !== 0) {
        entity.pos.y += stepY;
        CollisionSystem.resolveWallsFully(entity, nearby);
      }
    }
  }

  /**
   * Tile rects overlap each other, so pushing out of one wall can push the
   * entity into a neighbouring wall that was already processed. Repeat the
   * pass until it is clean (converges in 1-2 iterations; capped for safety).
   */
  private static resolveWallsFully(entity: MovableEntity, walls: AABB[], maxPasses = 4): void {
    for (let pass = 0; pass < maxPasses; pass++) {
      if (!CollisionSystem.resolveWallCollision(entity, walls)) return;
    }
  }

  /**
   * Returns list of killed zombies.
   * `onHit` fires once per zombie per projectile that connects, after damage is
   * applied — the client uses it for hit/death audio without re-scanning
   * health, and the server uses it to credit kills to the bullet's owner.
   */
  static processProjectileHits(
    projectiles: Projectile[],
    zombies: Zombie[],
    onHit?: (zombie: Zombie, projectile: Projectile) => void,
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

          onHit?.(z, p);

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
