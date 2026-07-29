import { WeaponConfig } from '../data/weapons';
import { Projectile } from '../entities/Projectile';

export class Weapon {
  config: WeaponConfig;
  cooldownTimer: number = 0;
  unlocked: boolean;

  // Ammo
  currentAmmo: number;
  isReloading: boolean = false;
  reloadTimer: number = 0;

  constructor(config: WeaponConfig, unlocked: boolean = false) {
    this.config = config;
    this.unlocked = unlocked;
    this.currentAmmo = config.magazineSize;
  }

  get damage(): number {
    return this.config.damage;
  }

  get fireRate(): number {
    return this.config.fireRate;
  }

  get cost(): number {
    return this.config.cost;
  }

  canFire(): boolean {
    return this.unlocked && this.cooldownTimer <= 0 && this.currentAmmo > 0 && !this.isReloading;
  }

  reload(): void {
    if (this.isReloading) return;
    if (this.currentAmmo >= this.config.magazineSize) return;
    this.isReloading = true;
    this.reloadTimer = this.config.reloadTime;
  }

  fire(x: number, y: number, angle: number, damageBonus: number = 0): Projectile[] {
    if (!this.canFire()) return [];

    this.cooldownTimer = 1 / this.config.fireRate;
    this.currentAmmo--;

    const projectiles: Projectile[] = [];

    for (let i = 0; i < this.config.pellets; i++) {
      const spreadAngle = angle + (Math.random() - 0.5) * this.config.spread;
      const baseDamage = this.config.damage;
      const finalDamage = Math.ceil(baseDamage * (1 + damageBonus));
      const p = new Projectile(
        x,
        y,
        spreadAngle,
        this.config.speed + (Math.random() - 0.5) * 50,
        finalDamage,
        2,
        this.config.color,
      );
      projectiles.push(p);
    }

    return projectiles;
  }

  update(dt: number): void {
    if (this.cooldownTimer > 0) {
      this.cooldownTimer -= dt;
    }

    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.currentAmmo = this.config.magazineSize;
        this.isReloading = false;
      }
    }
  }
}
