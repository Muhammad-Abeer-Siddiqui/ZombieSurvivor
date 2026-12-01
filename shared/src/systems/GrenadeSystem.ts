import { Grenade, GrenadeBody, stepGrenadeBody } from '../entities/Grenade';
import { Zombie } from '../entities/Zombie';
import { AABB } from './CollisionSystem';
import { PLAYER_SIZE } from '../utils/constants';

/**
 * Every grenade number in one place. Prices/inventory are also re-exported
 * through the client constants barrel so the shop and HUD don't hardcode them.
 */
export const GRENADE = {
  price: 150,
  maxInventory: 3,

  /** Seconds from throw to detonation. */
  fuse: 2.5,

  /** Blast radius in pixels. */
  radius: 150,

  /** Damage at the centre and at the edge; smooth linear falloff between. */
  maxDamage: 250,
  minDamage: 25,

  /**
   * Throw power follows the cursor distance from the player: the far edge of
   * the range gets maxThrowSpeed, the player's feet get minThrowSpeed.
   * Distance is clamped to maxThrowDistance, never scaled past it.
   */
  minThrowDistance: 0,
  maxThrowDistance: 600,
  /** Small but non-zero, so a throw at 0px still leaves the hand and lands. */
  minThrowSpeed: 40,
  maxThrowSpeed: 820,
  /** Vertical launch speed of the visual arc (px/s). */
  throwLift: 330,
  /** Where the grenade leaves the player, in px from their centre. */
  spawnOffset: PLAYER_SIZE + 10,
} as const;

export const GRENADE_PRICE = GRENADE.price;
export const GRENADE_MAX_INVENTORY = GRENADE.maxInventory;
export const GRENADE_RADIUS = GRENADE.radius;
export const GRENADE_MAX_DAMAGE = GRENADE.maxDamage;
export const GRENADE_MIN_DAMAGE = GRENADE.minDamage;
export const GRENADE_FUSE = GRENADE.fuse;

/** One detonation that happened this frame, already positioned. */
export interface ExplosionEvent {
  x: number;
  y: number;
  radius: number;
}

/** Sampled trajectory used by the aiming preview. */
export interface GrenadeTrajectory {
  /** Path samples in world space; `z` lets the renderer draw the arc height. */
  points: { x: number; y: number; z: number }[];
  /** First ground contact after the throw. */
  landing: { x: number; y: number };
  /** Where the grenade is when the fuse ends (the real blast position). */
  end: { x: number; y: number };
}

/**
 * Damage for one point in a blast: full damage at the centre, the minimum at
 * the edge, nothing outside. Clamped so rounding can never exceed the limits.
 */
export function explosionDamageAt(distance: number, radius: number = GRENADE.radius): number {
  if (distance > radius) return 0;
  const d = Math.max(0, distance);
  const dmg = GRENADE.minDamage + (GRENADE.maxDamage - GRENADE.minDamage) * (1 - d / radius);
  return Math.max(GRENADE.minDamage, Math.min(GRENADE.maxDamage, dmg));
}

/**
 * Applies one explosion to every zombie in range, exactly once each.
 * Returns the zombies this blast killed, so the caller can run the normal
 * kill rewards (coins, particles, audio) instead of duplicating that logic.
 */
export function applyExplosionDamage(
  zombies: Zombie[],
  x: number,
  y: number,
  radius: number = GRENADE.radius,
): Zombie[] {
  const killed: Zombie[] = [];
  for (const z of zombies) {
    if (!z.alive) continue;
    const dx = z.pos.x - x;
    const dy = z.pos.y - y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const damage = explosionDamageAt(distance, radius);
    if (damage <= 0) continue;
    z.takeDamage(damage);
    if (!z.alive) killed.push(z);
  }
  return killed;
}

/**
 * Launch speed for a cursor that is `distance` px away from the player.
 *
 * Linear and continuous, so nudging the cursor nudges the throw instead of
 * snapping between two strengths. Distance is clamped at both ends: beyond
 * maxThrowDistance the power stops growing, and a cursor on the player still
 * gets a small, real throw rather than a fixed full-strength one.
 */
export function throwSpeedForDistance(distance: number): number {
  const { minThrowDistance, maxThrowDistance, minThrowSpeed, maxThrowSpeed } = GRENADE;
  if (!Number.isFinite(distance)) return minThrowSpeed;
  const span = Math.max(1e-6, maxThrowDistance - minThrowDistance);
  const t = Math.min(1, Math.max(0, (distance - minThrowDistance) / span));
  return minThrowSpeed + (maxThrowSpeed - minThrowSpeed) * t;
}

/**
 * Owns every grenade in flight for one game.
 *
 * Deliberately client-side and self-contained: there is no network type, no
 * schema field and no server call here, so it can later be lifted into the
 * server-authoritative loop without rewriting it. Multiplayer never
 * instantiates grenades (the shop hides them and throwing is gated).
 */
export class GrenadeSystem {
  grenades: Grenade[] = [];

  clear(): void {
    this.grenades = [];
  }

  get count(): number {
    return this.grenades.length;
  }

  /**
   * Launch a grenade from `(x, y)` (the thrower's centre) toward `angle` at
   * `speed` px/s. The spawn point is pushed clear of the player's body so it
   * never appears inside them, and the arc gets a slight upward lift.
   */
  throwGrenade(x: number, y: number, angle: number, speed: number = GRENADE.maxThrowSpeed): Grenade {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // A throw aimed at the player's own feet gets almost no travel, but the
    // launch still happens clear of the body.
    const launch = Math.max(GRENADE.minThrowSpeed, Math.min(GRENADE.maxThrowSpeed, speed));
    const g = new Grenade(
      x + cos * GRENADE.spawnOffset,
      y + sin * GRENADE.spawnOffset,
      cos * launch,
      sin * launch,
      GRENADE.throwLift,
      GRENADE.fuse,
    );
    this.grenades.push(g);
    return g;
  }

  /** Advance every grenade; returns detonations that happened this frame. */
  update(dt: number, walls: AABB[]): ExplosionEvent[] {
    const events: ExplosionEvent[] = [];
    for (const g of this.grenades) {
      if (g.update(dt, walls)) {
        events.push({ x: g.body.x, y: g.body.y, radius: GRENADE.radius });
      }
    }
    if (events.length > 0) {
      this.grenades = this.grenades.filter((g) => g.alive);
    }
    return events;
  }

  /**
   * Run the real physics on a throwaway body to draw the aim preview, so the
   * dotted path and the landing marker match the thrown grenade exactly.
   * Stops early once the physics comes to rest.
   */
  static previewTrajectory(
    x: number,
    y: number,
    angle: number,
    walls: AABB[],
    speed: number = GRENADE.maxThrowSpeed,
  ): GrenadeTrajectory {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // Identical clamp to throwGrenade, so preview and throw cannot diverge.
    const launch = Math.max(GRENADE.minThrowSpeed, Math.min(GRENADE.maxThrowSpeed, speed));
    const body: GrenadeBody = {
      x: x + cos * GRENADE.spawnOffset,
      y: y + sin * GRENADE.spawnOffset,
      vx: cos * launch,
      vy: sin * launch,
      z: 14,
      vz: GRENADE.throwLift,
      bounces: 0,
      resting: false,
    };

    const points: { x: number; y: number; z: number }[] = [];
    // Exactly the substep the live grenade uses, so the preview is not an
    // approximation of the physics — it is the same simulation.
    const STEP = 1 / 120;
    const steps = Math.ceil(GRENADE.fuse / STEP);
    let landing: { x: number; y: number } | null = null;
    let restingSteps = 0;

    for (let i = 0; i < steps; i++) {
      const wasAirborne = body.z > 0;
      stepGrenadeBody(body, STEP, walls);
      if (wasAirborne && body.z === 0 && !landing) {
        landing = { x: body.x, y: body.y };
      }
      if (i % 6 === 0) {
        points.push({ x: body.x, y: body.y, z: body.z });
      }
      // Once it has stopped, the rest of the fuse changes nothing on screen.
      if (body.resting && body.z === 0) {
        restingSteps++;
        if (restingSteps > 6) break;
      }
    }

    const end = { x: body.x, y: body.y };
    return { points, landing: landing ?? { x: end.x, y: end.y }, end };
  }
}

