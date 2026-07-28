import { Entity } from './Entity';
import { Input } from '../Input';
import { Weapon } from '../weapons/Weapon';
import { WEAPONS, WeaponId } from '../data/weapons';
import {
  PLAYER_SPEED,
  PLAYER_MAX_HEALTH,
  PLAYER_SIZE,
  PLAYER_INVINCIBLE_TIME,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  COLORS,
} from '../utils/constants';
import { Vec2, angleBetween } from '../utils/math';
import { Camera } from '../Camera';
import { Projectile } from './Projectile';
import { SaveData } from '../systems/SaveManager';

export class Player extends Entity {
  weapons: Weapon[] = [];
  currentWeaponIndex: number = 0;
  invincibleTimer: number = 0;
  kills: number = 0;
  money: number = 0;
  totalMoneyEarned: number = 0;
  wave: number = 1;

  // Powerups
  speedBonus: number = 0;
  damageBonus: number = 0;
  healthRegen: number = 0;
  shield: number = 0;
  maxShield: number = 0;

  // Recoil / screen shake reference
  camera: Camera | null = null;

  // Knockback
  knockbackX: number = 0;
  knockbackY: number = 0;

  // Sprint
  sprintTimer: number = 1.5;
  readonly sprintDuration: number = 1.5;
  isSprinting: boolean = false;
  readonly sprintSpeedMultiplier: number = 1.6;
  readonly sprintDrainRate: number = 2.14; // full bar drains in 0.7s (1.5 / 0.7)
  readonly sprintReplenishRate: number = 0.5;

  constructor(x: number, y: number) {
    super(x, y, PLAYER_SIZE, PLAYER_MAX_HEALTH);
    // Give the player a pistol by default
    this.weapons.push(new Weapon(WEAPONS.pistol, true));
  }

  get currentWeapon(): Weapon {
    return this.weapons[this.currentWeaponIndex];
  }

  get speed(): number {
    return PLAYER_SPEED + this.speedBonus;
  }

  update(dt: number, input: Input, camera: Camera): void {
    this.updateHitFlash(dt);

    // Sprint — no cooldown, sprint anytime stamina > 0
    const shiftDown = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    if (shiftDown && this.sprintTimer > 0) {
      this.isSprinting = true;
      this.sprintTimer -= dt * this.sprintDrainRate;
      if (this.sprintTimer <= 0) {
        this.sprintTimer = 0;
        this.isSprinting = false;
      }
    } else {
      this.isSprinting = false;
      // Replenish stamina when not sprinting
      if (this.sprintTimer < this.sprintDuration) {
        this.sprintTimer = Math.min(this.sprintDuration, this.sprintTimer + dt * this.sprintReplenishRate);
      }
    }

    // Movement
    const dir = input.getMovementDir();
    let currentSpeed = this.speed;
    if (this.isSprinting) {
      currentSpeed *= this.sprintSpeedMultiplier;
    }
    this.pos.x += dir.x * currentSpeed * dt;
    this.pos.y += dir.y * currentSpeed * dt;

    // Mouse aiming (convert screen coords to world coords using camera)
    const worldMouse = camera.screenToWorld(input.mousePos.x, input.mousePos.y);
    this.angle = angleBetween(this.pos, worldMouse);

    // Invincibility timer
    if (this.invincibleTimer > 0) {
      this.invincibleTimer -= dt;
    }

    // Health regen
    if (this.healthRegen > 0 && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + this.healthRegen * dt);
    }

    // Weapon switching (1 = pistol, 2 = secondary weapon)
    if (input.isPressed('Digit1')) this.currentWeaponIndex = 0;
    if (input.isPressed('Digit2') && this.weapons.length > 1) this.currentWeaponIndex = 1;

    // Reload (R key) or auto-reload when empty
    if (input.isPressed('KeyR')) {
      this.currentWeapon.reload();
    }
    if (this.currentWeapon.currentAmmo <= 0 && !this.currentWeapon.isReloading) {
      this.currentWeapon.reload();
    }

    // Update weapons (cooldowns + reload timers)
    this.weapons.forEach(w => w.update(dt));

    // Apply knockback (decays over time)
    if (Math.abs(this.knockbackX) > 0.5 || Math.abs(this.knockbackY) > 0.5) {
      this.pos.x += this.knockbackX * dt;
      this.pos.y += this.knockbackY * dt;
      const factor = Math.pow(0.15, dt);
      this.knockbackX *= factor;
      this.knockbackY *= factor;
    }
  }

  tryShoot(input: Input): Projectile[] {
    if (!input.mouseDown) return [];
    const projectiles = this.currentWeapon.fire(
      this.pos.x,
      this.pos.y,
      this.angle,
    );
    return projectiles;
  }

  override takeDamage(amount: number): void {
    if (this.invincibleTimer > 0) return;

    this.hitFlashTimer = this.hitFlashDuration;

    // Shield absorbs damage first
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

    // Screen shake
    if (this.camera) {
      this.camera.shake(8, 0.2);
    }

    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
    }
  }

  addWeapon(weaponId: WeaponId): boolean {
    // Check if already owned
    const owned = this.weapons.some(w => w.config.id === weaponId);
    if (owned) return false;

    const config = WEAPONS[weaponId];
    if (!config) return false;

    // Replace secondary weapon if we already have one, otherwise add it
    if (this.weapons.length > 1) {
      this.weapons[1] = new Weapon(config, true);
    } else {
      this.weapons.push(new Weapon(config, true));
    }
    // Switch to the new weapon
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

  applySaveData(data: SaveData): void {
    this.money = data.money;
    this.totalMoneyEarned = data.totalMoneyEarned;
    this.kills = data.totalKills;
    this.wave = data.highestWave;
    if (data.unlockedWeapon) {
      this.addWeapon(data.unlockedWeapon as WeaponId);
    }
  }

  protected drawShape(ctx: CanvasRenderingContext2D): void {
    const flash = this.invincibleTimer > 0 && Math.sin(this.invincibleTimer * 30) > 0;

    if (flash) {
      ctx.globalAlpha = 0.5;
    }

    // Body
    ctx.fillStyle = COLORS.player;
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.playerOutline;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Direction indicator (gun barrel)
    ctx.strokeStyle = COLORS.playerOutline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(this.angle) * this.size * 1.6, Math.sin(this.angle) * this.size * 1.6);
    ctx.stroke();

    // Shield visual
    if (this.shield > 0) {
      ctx.strokeStyle = `rgba(100, 200, 255, ${0.3 + Math.sin(Date.now() * 0.005) * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size + 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
  }
}
