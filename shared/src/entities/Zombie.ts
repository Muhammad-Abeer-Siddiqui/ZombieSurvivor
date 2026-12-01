import { Entity } from './Entity';
import { Vec2, distance, angleBetween } from '../utils/math';
import { ZOMBIE_ATTACK_RANGE, ZOMBIE_ATTACK_COOLDOWN, TILE_SIZE, ZOMBIE_ESCAPE_SPEED_MULTIPLIER } from '../utils/constants';
import { ZombieConfig } from '../data/zombies';
import { PathfindingSystem } from '../systems/PathfindingSystem';
import { AABB, CollisionSystem } from '../systems/CollisionSystem';

export interface ZombieState {
  id: number;
  type: string;
  x: number;
  y: number;
  health: number;
  maxHealth: number;
  angle: number;
  alive: boolean;
}

export interface DamageEvent {
  targetId: string;
  damage: number;
  knockbackX: number;
  knockbackY: number;
}

export class Zombie extends Entity {
  config: ZombieConfig;
  moneyValue: number;
  private attackCooldown: number = 0;
  private baseSpeed: number;
  /** Late-wave damage scaling (1 early, ~1.9 at the cap). */
  private damageMultiplier: number;
  private wobblePhase: number = Math.random() * Math.PI * 2;
  knockbackX: number = 0;
  knockbackY: number = 0;
  private knockbackDecay: number = 0.15;
  spawnTimer: number = 0;
  spawnDuration: number = 0.3;
  pathQueue: Vec2[] = [];
  pathIndex: number = 0;
  pathRecalcTimer: number = 0;
  private pathRecalcInterval: number = 0.8;
  private targetPos: Vec2 | null = null;
  private damageEvents: DamageEvent[] = [];
  private stuckTimer: number = 0;
  private lastStuckPos: Vec2 = { x: 0, y: 0 };
  private escapeState: 'none' | 'backing_up' | 'strafing' = 'none';
  private escapeDistAccum: number = 0;
  private escapeStrafeDir: number = 1;

  get speed(): number { return this.baseSpeed; }
  get damage(): number { return Math.max(1, Math.round(this.config.damage * this.damageMultiplier)); }

  constructor(
    x: number, y: number, config: ZombieConfig,
    speedMultiplier: number = 1,
    healthMultiplier: number = 1,
    damageMultiplier: number = 1,
  ) {
    super(x, y, config.size, Math.ceil(config.health * healthMultiplier));
    this.config = config;
    this.damageMultiplier = damageMultiplier;
    this.moneyValue = config.moneyValue;
    this.baseSpeed = config.speed * speedMultiplier;
    this.lastStuckPos = { x, y };
  }

  /**
   * Server-side update with pathfinding support.
   * If tiles/tileWalls are provided and line-of-sight is blocked, uses A* pathfinding.
   *
   * @param tiles Tile grid (tiles[y][x]) for pathfinding — can be undefined to skip
   * @param tileWalls Wall AABBs for line-of-sight checks
   * @param mapWidth Map width in tiles
   * @param mapHeight Map height in tiles
   */
  updateServer(
    dt: number, targetPos: Vec2, targetSize: number,
    obstacles?: AABB[],
    tiles?: number[][],
    tileWalls?: AABB[],
    mapWidth?: number,
    mapHeight?: number,
  ): DamageEvent[] {
    this.damageEvents = [];
    this.updateHitFlash(dt);

    if (this.spawnTimer < this.spawnDuration) {
      this.spawnTimer = Math.min(this.spawnDuration, this.spawnTimer + dt);
    }

    const dist = distance(this.pos, targetPos);

    // Attack if close enough AND has line-of-sight (no attacking through walls)
    if (dist < ZOMBIE_ATTACK_RANGE + targetSize + this.size) {
      const walls = tileWalls || obstacles || [];
      // Multi-point wall test: sample several points along the segment and check
      // if any fall inside a wall rect. This is more robust than Liang-Barsky for
      // edge cases where entities are right at wall boundaries (common in corners).
      let wallBlocked = false;
      const dx = targetPos.x - this.pos.x;
      const dy = targetPos.y - this.pos.y;
      const segLen = Math.sqrt(dx * dx + dy * dy);
      const numSamples = Math.max(5, Math.ceil(segLen / (TILE_SIZE * 0.4)));
      for (let i = 1; i <= numSamples; i++) {
        const t = i / (numSamples + 1);
        const px = this.pos.x + dx * t;
        const py = this.pos.y + dy * t;
        if (walls.some(w => px >= w.x - 0.01 && px <= w.x + w.width + 0.01 && py >= w.y - 0.01 && py <= w.y + w.height + 0.01)) {
          wallBlocked = true;
          break;
        }
      }
      // Additional safety: reject if either entity's center is inside any wall
      const anyInsideWall = !wallBlocked && walls.some(w =>
        (this.pos.x >= w.x && this.pos.x <= w.x + w.width && this.pos.y >= w.y && this.pos.y <= w.y + w.height) ||
        (targetPos.x >= w.x && targetPos.x <= w.x + w.width && targetPos.y >= w.y && targetPos.y <= w.y + w.height)
      );
      if (!wallBlocked && !anyInsideWall) {
        this.attackCooldown -= dt;
        if (this.attackCooldown <= 0) {
          this.attackCooldown = ZOMBIE_ATTACK_COOLDOWN;
          const kbAngle = angleBetween(this.pos, targetPos);
          const kbForce = 200;
          this.damageEvents.push({
            targetId: '',
            damage: this.damage,
            knockbackX: Math.cos(kbAngle) * kbForce,
            knockbackY: Math.sin(kbAngle) * kbForce,
          });
        }
        this.pathQueue = []; // clear path when attacking
        return this.damageEvents;
      }
    }

    // === Escape state movement (walk back / strafe out of corners) ===
    if (this.escapeState !== 'none') {
      this.escapeMovement(dt, targetPos, obstacles);
      return this.damageEvents;
    }

    // === Hybrid movement: direct chase or A* pathfinding ===
    const walls = tileWalls || obstacles || [];

    // Check line-of-sight — if clear, move directly
    const hasLoS = walls.length === 0 || CollisionSystem.hasLineOfSight(
      this.pos.x, this.pos.y, targetPos.x, targetPos.y, walls,
    );

    if (hasLoS) {
      // Direct chase with wobble (original behavior)
      this.pathQueue = []; // Clear any existing path
      this.targetPos = null;
      this.chaseDirect(dt, targetPos, obstacles);
    } else if (tiles && mapWidth && mapHeight && tileWalls) {
      // LoS blocked — use A* pathfinding
      this.pathRecalcTimer -= dt;

      const targetChanged = !this.targetPos ||
        distance(this.targetPos, targetPos) > TILE_SIZE * 2;

      if (this.pathRecalcTimer <= 0 || targetChanged) {
        this.pathRecalcTimer = this.pathRecalcInterval;
        this.targetPos = { x: targetPos.x, y: targetPos.y };

        const path = PathfindingSystem.findPath(
          tiles, mapWidth, mapHeight,
          this.pos.x, this.pos.y, targetPos.x, targetPos.y,
        );

        if (path && path.length > 0) {
          this.pathQueue = PathfindingSystem.smoothPath(path, tileWalls);
          this.pathIndex = 0;
        } else {
          // Fallback: direct chase if no path found
          this.pathQueue = [];
          this.chaseDirect(dt, targetPos, obstacles);
        }
      }

      // Follow the path
      if (this.pathQueue.length > 0) {
        this.followPath(dt, obstacles);
      } else {
        this.chaseDirect(dt, targetPos, obstacles);
      }
    } else {
      // No pathfinding data available — direct chase
      this.chaseDirect(dt, targetPos, obstacles);
    }

    // Apply knockback (after movement so it pushes through)
    if (Math.abs(this.knockbackX) > 0.5 || Math.abs(this.knockbackY) > 0.5) {
      this.pos.x += this.knockbackX * dt;
      this.pos.y += this.knockbackY * dt;
      const factor = Math.pow(this.knockbackDecay, dt);
      this.knockbackX *= factor;
      this.knockbackY *= factor;
    }

    // === Stuck-detection: trigger smooth escape after 3s ===
    if (obstacles && this.escapeState === 'none') {
      const movedDist = distance(this.pos, this.lastStuckPos);
      const stuckThreshold = TILE_SIZE * 0.25;
      if (movedDist < stuckThreshold) {
        this.stuckTimer += dt;
        if (this.stuckTimer >= 3.0) {
          this.escapeState = 'backing_up';
          this.escapeDistAccum = 0;
          this.pathQueue = [];
          this.pathIndex = 0;
          this.pathRecalcTimer = 0;
          this.stuckTimer = 0;
        }
      } else {
        this.stuckTimer = 0;
        this.lastStuckPos = { x: this.pos.x, y: this.pos.y };
      }
    }

    return this.damageEvents;
  }

  /**
   * Apply one movement delta, swept against walls when they're available.
   * Keeps zombie movement in the same collision path as players so a fast
   * zombie (speed multiplier + escape burst) can't cross a wall either.
   */
  private moveBy(dx: number, dy: number, obstacles?: AABB[]): void {
    if (obstacles && obstacles.length > 0) {
      CollisionSystem.moveWithCollision(this, dx, dy, obstacles);
    } else {
      this.pos.x += dx;
      this.pos.y += dy;
    }
  }

  /** Direct chase toward target with wobble */
  private chaseDirect(dt: number, targetPos: Vec2, obstacles?: AABB[]): void {
    const angle = angleBetween(this.pos, targetPos);
    this.wobblePhase += dt * 4;
    const wobbleAngle = Math.sin(this.wobblePhase) * 0.2;
    const moveAngle = angle + wobbleAngle;
    const speed = this.baseSpeed;
    this.moveBy(Math.cos(moveAngle) * speed * dt, Math.sin(moveAngle) * speed * dt, obstacles);
    this.angle = angle;
  }

  /** Follow the current path waypoints */
  private followPath(dt: number, obstacles?: AABB[]): void {
    if (this.pathIndex >= this.pathQueue.length) {
      this.pathQueue = [];
      return;
    }

    const target = this.pathQueue[this.pathIndex];
    const dist = distance(this.pos, target);

    // If we're close enough to this waypoint, move to the next one
    const waypointThreshold = TILE_SIZE * 0.3;
    if (dist < waypointThreshold) {
      this.pathIndex++;
      if (this.pathIndex >= this.pathQueue.length) {
        this.pathQueue = [];
        return;
      }
      this.followPath(dt, obstacles); // Try next waypoint
      return;
    }

    // Move toward the current waypoint
    const angle = angleBetween(this.pos, target);
    const speed = this.baseSpeed;
    this.moveBy(Math.cos(angle) * speed * dt, Math.sin(angle) * speed * dt, obstacles);
    this.angle = angle;
  }

  /** Smooth escape movement: back up 1 tile, then strafe 2 tiles sideways */
  private escapeMovement(dt: number, targetPos: Vec2, obstacles?: AABB[]): void {
    const speed = this.baseSpeed * ZOMBIE_ESCAPE_SPEED_MULTIPLIER;

    if (this.escapeState === 'backing_up') {
      // Move opposite to the player (backwards) — face movement direction
      const moveAngle = angleBetween(this.pos, targetPos) + Math.PI;
      const moveX = Math.cos(moveAngle) * speed * dt;
      const moveY = Math.sin(moveAngle) * speed * dt;
      this.moveBy(moveX, moveY, obstacles);
      this.angle = moveAngle;
      this.escapeDistAccum += Math.sqrt(moveX * moveX + moveY * moveY);

      // Transition to strafing after 1 tile
      if (this.escapeDistAccum >= TILE_SIZE * 1) {
        this.escapeState = 'strafing';
        this.escapeDistAccum = 0;
        this.escapeStrafeDir = Math.random() < 0.5 ? -1 : 1;
      }
    } else if (this.escapeState === 'strafing') {
      // Move perpendicular to the player (sideways) — face movement direction
      const baseAngle = angleBetween(this.pos, targetPos);
      const moveAngle = baseAngle + (Math.PI / 2) * this.escapeStrafeDir;
      const moveX = Math.cos(moveAngle) * speed * dt;
      const moveY = Math.sin(moveAngle) * speed * dt;
      this.moveBy(moveX, moveY, obstacles);
      this.angle = moveAngle;
      this.escapeDistAccum += Math.sqrt(moveX * moveX + moveY * moveY);

      // Transition back to normal pathfinding after 2 tiles
      if (this.escapeDistAccum >= TILE_SIZE * 2) {
        this.escapeState = 'none';
        this.escapeDistAccum = 0;
        this.pathRecalcTimer = 0; // Force path recalculation
        this.pathQueue = [];
      }
    }
  }

  override takeDamage(amount: number): void {
    super.takeDamage(amount);
  }

  toState(id: number): ZombieState {
    return {
      id,
      type: this.config.id,
      x: this.pos.x,
      y: this.pos.y,
      health: this.health,
      maxHealth: this.maxHealth,
      angle: this.angle,
      alive: this.alive,
    };
  }
}
