import { Entity } from './Entity';
import { Weapon } from '../weapons/Weapon';
import { WEAPONS, WeaponId } from '../data/weapons';
import { Vec2, angleBetween } from '../utils/math';
import {
  PLAYER_SPEED,
  PLAYER_MAX_HEALTH,
  PLAYER_SIZE,
  PLAYER_INVINCIBLE_TIME,
} from '../utils/constants';
import { Projectile } from './Projectile';
import { AABB, CollisionSystem } from '../systems/CollisionSystem';

/** Pure data input packet that the server can process */
export interface PlayerInput {
  moveX: number;       // -1, 0, or 1
  moveY: number;       // -1, 0, or 1
  aimAngle: number;    // radians
  shooting: boolean;
  sprinting: boolean;
  reloading: boolean;
  switchToSlot: number; // -1 = no switch, 0 or 1
  sequence: number;    // monotonic counter
  predictedX: number;  // client's predicted position (for bullet spawn alignment)
  predictedY: number;
}

/**
 * Turn whatever a client sent into a safe PlayerInput, or null if it is not an
 * input at all. The server must never simulate raw network data: a missing
 * field crashes the process, and an oversized move vector is a teleport.
 */
export function sanitizePlayerInput(raw: unknown): PlayerInput | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  let moveX = num(r.moveX);
  let moveY = num(r.moveY);
  const len = Math.hypot(moveX, moveY);
  if (len > 1) {
    moveX /= len;
    moveY /= len;
  }
  return {
    moveX,
    moveY,
    aimAngle: num(r.aimAngle),
    shooting: r.shooting === true,
    sprinting: r.sprinting === true,
    reloading: r.reloading === true,
    switchToSlot: r.switchToSlot === 0 || r.switchToSlot === 1 ? r.switchToSlot : -1,
    sequence: num(r.sequence),
    predictedX: num(r.predictedX),
    predictedY: num(r.predictedY),
  };
}

export class Player extends Entity {
  weapons: Weapon[] = [];
  currentWeaponIndex: number = 0;
  invincibleTimer: number = 0;
  kills: number = 0;
  money: number = 0;
  totalMoneyEarned: number = 0;
  wave: number = 1;
  /** Grenades carried (single-player consumable; capped by GRENADE.maxInventory). */
  grenades: number = 0;

  // Powerups
  speedBonus: number = 0;
  damageBonus: number = 0;
  healthRegen: number = 0;
  shield: number = 0;
  maxShield: number = 0;

  // Knockback
  knockbackX: number = 0;
  knockbackY: number = 0;

  // Sprint
  sprintTimer: number = 1.5;
  readonly sprintDuration: number = 1.5;
  isSprinting: boolean = false;
  readonly sprintSpeedMultiplier: number = 1.6;
  readonly sprintDrainRate: number = 2.14;
  readonly sprintReplenishRate: number = 0.5;

  constructor(x: number, y: number) {
    super(x, y, PLAYER_SIZE, PLAYER_MAX_HEALTH);
    this.weapons.push(new Weapon(WEAPONS.pistol, true));
  }

  get currentWeapon(): Weapon {
    return this.weapons[this.currentWeaponIndex];
  }

  get speed(): number {
    return PLAYER_SPEED + this.speedBonus;
  }

  /**
   * Update player from an input packet (used by server and client-side prediction).
   * `walls` enables swept wall collision while moving; without it the movement
   * is a plain displacement (only used where no map is loaded yet).
   */
  updateFromInput(dt: number, input: PlayerInput, walls?: AABB[]): void {
    this.updateHitFlash(dt);
    this.updateSprint(dt, input.sprinting, input.moveX, input.moveY);
    this.applyMovement(dt, input.moveX, input.moveY, walls);
    this.angle = input.aimAngle;
    this.updateInvincibility(dt);
    this.updateHealthRegen(dt);
    this.handleWeaponSwitch(input.switchToSlot);
    this.handleReload(input.reloading);
    this.weapons.forEach(w => w.update(dt));
    this.applyKnockback(dt, walls);
  }

  /** Server-side: try to shoot, returns projectiles created */
  tryShoot(shooting: boolean, ownerId: string = '', bulletX?: number, bulletY?: number): Projectile[] {
    if (!shooting) return [];
    // Use client's predicted position for bullet spawn (more accurate),
    // fall back to server position if not provided
    const spawnX = bulletX ?? this.pos.x;
    const spawnY = bulletY ?? this.pos.y;
    const projectiles = this.currentWeapon.fire(
      spawnX,
      spawnY,
      this.angle,
      this.damageBonus,
    );
    for (const p of projectiles) {
      p.ownerId = ownerId;
    }
    return projectiles;
  }

  private updateSprint(dt: number, sprinting: boolean, moveX: number, moveY: number): void {
    const isMoving = moveX !== 0 || moveY !== 0;
    if (sprinting && this.sprintTimer > 0 && isMoving) {
      this.isSprinting = true;
      this.sprintTimer -= dt * this.sprintDrainRate;
      if (this.sprintTimer <= 0) {
        this.sprintTimer = 0;
        this.isSprinting = false;
      }
    } else {
      this.isSprinting = false;
      if (this.sprintTimer < this.sprintDuration) {
        this.sprintTimer = Math.min(this.sprintDuration, this.sprintTimer + dt * this.sprintReplenishRate);
      }
    }
  }

  private applyMovement(dt: number, mx: number, my: number, walls?: AABB[]): void {
    let currentSpeed = this.speed;
    if (this.isSprinting) {
      currentSpeed *= this.sprintSpeedMultiplier;
    }
    // mx/my are already normalized from PlayerInput (Input.getMovementDir)
    const dx = mx * currentSpeed * dt;
    const dy = my * currentSpeed * dt;
    if (walls && walls.length > 0) {
      // Sub-stepped so a fast player can never step past a wall in one update.
      CollisionSystem.moveWithCollision(this, dx, dy, walls);
    } else {
      this.pos.x += dx;
      this.pos.y += dy;
    }
  }

  private updateInvincibility(dt: number): void {
    if (this.invincibleTimer > 0) {
      this.invincibleTimer -= dt;
    }
  }

  private updateHealthRegen(dt: number): void {
    if (this.healthRegen > 0 && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + this.healthRegen * dt);
    }
  }

  private handleWeaponSwitch(slot: number): void {
    if (slot === 0) this.currentWeaponIndex = 0;
    if (slot === 1 && this.weapons.length > 1) this.currentWeaponIndex = 1;
  }

  private handleReload(reloading: boolean): void {
    if (reloading) this.currentWeapon.reload();
    if (this.currentWeapon.currentAmmo <= 0 && !this.currentWeapon.isReloading) {
      this.currentWeapon.reload();
    }
  }

  private applyKnockback(dt: number, walls?: AABB[]): void {
    if (Math.abs(this.knockbackX) > 0.5 || Math.abs(this.knockbackY) > 0.5) {
      const dx = this.knockbackX * dt;
      const dy = this.knockbackY * dt;
      // Knockback is also a displacement — route it through the same sweep so a
      // knockback can't shove a player through a wall either.
      if (walls && walls.length > 0) {
        CollisionSystem.moveWithCollision(this, dx, dy, walls);
      } else {
        this.pos.x += dx;
        this.pos.y += dy;
      }
      const factor = Math.pow(0.15, dt);
      this.knockbackX *= factor;
      this.knockbackY *= factor;
    }
  }

  override takeDamage(amount: number): void {
    if (this.invincibleTimer > 0) return;

    this.hitFlashTimer = this.hitFlashDuration;

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, amount);
      this.shield -= absorbed;
      amount -= absorbed;
      if (amount <= 0) {
        this.invincibleTimer = PLAYER_INVINCIBLE_TIME;
        return;
      }
    }

    this.health -= amount;
    this.invincibleTimer = PLAYER_INVINCIBLE_TIME;

    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
    }
  }

  addWeapon(weaponId: WeaponId): boolean {
    const owned = this.weapons.some(w => w.config.id === weaponId);
    if (owned) return false;

    const config = WEAPONS[weaponId];
    if (!config) return false;

    if (this.weapons.length > 1) {
      this.weapons[1] = new Weapon(config, true);
    } else {
      this.weapons.push(new Weapon(config, true));
    }
    this.currentWeaponIndex = Math.min(this.weapons.length - 1, 1);
    return true;
  }

  addMoney(amount: number): void {
    this.money += amount;
    this.totalMoneyEarned += amount;
  }

  setWave(wave: number): void {
    this.wave = wave;
  }
}
