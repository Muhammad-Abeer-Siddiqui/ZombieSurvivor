import { Entity } from './Entity';
import { AABB, CollisionSystem } from '../systems/CollisionSystem';

/**
 * The movable part of a grenade, separated from the Entity so the trajectory
 * preview can run the exact same physics on a throwaway copy. Preview accuracy
 * is therefore a property of the code, not of keeping two formulas in sync.
 */
export interface GrenadeBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Height above the ground plane — purely visual in this top-down game. */
  z: number;
  vz: number;
  bounces: number;
  resting: boolean;
}

export interface GrenadePhysics {
  size: number;
  /** px/s² pulling the arc back down */
  gravity: number;
  /** 0..1 velocity kept after a wall or ground bounce */
  restitution: number;
  groundRestitution: number;
  /** Light exponential drag while airborne (per second). */
  airDrag: number;
  /** Stronger exponential drag once it is rolling on the ground (per second). */
  friction: number;
  /** Below this ground speed the grenade is considered stopped */
  stopSpeed: number;
  maxBounces: number;
}

export const GRENADE_PHYSICS: GrenadePhysics = {
  size: 6,
  gravity: 1500,
  restitution: 0.5,
  groundRestitution: 0.25,
  airDrag: 0.5,
  friction: 4.5,
  stopSpeed: 30,
  maxBounces: 3,
};

/**
 * Advance one grenade body by `dt` seconds.
 *
 * Horizontal movement goes through CollisionSystem.moveWithCollision, the same
 * swept solver the player and zombies use, so a grenade can never tunnel
 * through a wall at throw speed. Blocked axes are detected by comparing the
 * displacement we asked for with the displacement the solver allowed, and the
 * velocity is reflected with energy loss.
 *
 * The vertical axis is a simple ballistic arc: it decides how the grenade is
 * drawn and when it "lands", and keeps running while the grenade slides.
 */
export function stepGrenadeBody(
  body: GrenadeBody,
  dt: number,
  walls: AABB[],
  p: GrenadePhysics = GRENADE_PHYSICS,
): void {
  if (dt <= 0) return;

  // --- Vertical arc ---
  if (body.z > 0 || body.vz > 0) {
    body.vz -= p.gravity * dt;
    body.z += body.vz * dt;
    if (body.z <= 0) {
      body.z = 0;
      if (Math.abs(body.vz) > 60) {
        body.vz = -body.vz * p.groundRestitution;
      } else {
        body.vz = 0;
      }
    }
  }

  if (body.resting) return;

  // --- Horizontal movement with wall bounces ---
  const proxy = { pos: { x: body.x, y: body.y }, size: p.size };
  const wantX = body.vx * dt;
  const wantY = body.vy * dt;

  CollisionSystem.moveWithCollision(proxy, wantX, wantY, walls);

  const gotX = proxy.pos.x - body.x;
  const gotY = proxy.pos.y - body.y;
  body.x = proxy.pos.x;
  body.y = proxy.pos.y;

  // A wall that eats part of the step is a bounce on that axis.
  const blockedX = Math.abs(wantX) > 0.01 && Math.abs(gotX - wantX) > 0.01;
  const blockedY = Math.abs(wantY) > 0.01 && Math.abs(gotY - wantY) > 0.01;

  if (blockedX || blockedY) {
    body.bounces++;
    const exhausted = body.bounces > p.maxBounces;
    if (blockedX) body.vx = exhausted ? 0 : -body.vx * p.restitution;
    if (blockedY) body.vy = exhausted ? 0 : -body.vy * p.restitution;
  }

  // Bounced on the ground → rolling: much stronger drag than in the air.
  // Exponential so the speed never flips sign or jitters around zero.
  const drag = Math.exp(-(body.z > 0 ? p.airDrag : p.friction) * dt);
  body.vx *= drag;
  body.vy *= drag;
  if (body.z === 0 && Math.hypot(body.vx, body.vy) < p.stopSpeed) {
    body.vx = 0;
    body.vy = 0;
    body.resting = true;
  }

  // Hard stop: nothing may keep bouncing forever.
  if (body.bounces > p.maxBounces + 1) {
    body.vx = 0;
    body.vy = 0;
    body.resting = true;
  }
}

/** A grenade in the world: physics body plus the fuse that ends its life. */
export class Grenade extends Entity {
  body: GrenadeBody;
  fuse: number;
  detonated: boolean = false;

  constructor(x: number, y: number, vx: number, vy: number, vz: number, fuse: number) {
    super(x, y, GRENADE_PHYSICS.size, 1);
    this.body = { x, y, vx, vy, z: 14, vz, bounces: 0, resting: false };
    this.fuse = fuse;
    this.velocity = { x: vx, y: vy };
  }

  /** Where the grenade is on screen (its body is lifted by the arc height). */
  get drawX(): number { return this.body.x; }
  get drawY(): number { return this.body.y - this.body.z; }

  /**
   * Step the fuse and the physics. The fuse runs on real time, so a grenade
   * that has already stopped still cooks off on schedule.
   * Returns true exactly once, when the fuse reaches zero.
   */
  update(dt: number, walls: AABB[]): boolean {
    if (this.detonated) return false;

    // Small fixed physics steps keep bounces crisp and prevent a fast throw
    // from jumping across a tile during one frame.
    const STEP = 1 / 120;
    let remaining = dt;
    while (remaining > 0) {
      const s = Math.min(STEP, remaining);
      remaining -= s;
      stepGrenadeBody(this.body, s, walls);
    }

    this.fuse -= dt;
    this.pos.x = this.body.x;
    this.pos.y = this.body.y;
    this.angle += dt * 8;

    if (this.fuse <= 0) {
      this.fuse = 0;
      this.detonated = true;
      this.alive = false;
      return true;
    }
    return false;
  }
}
