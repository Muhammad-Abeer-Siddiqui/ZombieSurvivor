import { WeaponConfig } from '../data/weapons';
import { Projectile } from '../entities/Projectile';

export class Weapon {
  config: WeaponConfig;
  cooldownTimer: number = 0;
  unlocked: boolean;

  constructor(config: WeaponConfig, unlocked: boolean = false) {
    this.config = config;
    this.unlocked = unlocked;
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
    return this.unlocked && this.cooldownTimer <= 0;
  }

  fire(x: number, y: number, angle: number): Projectile[] {
    if (!this.canFire()) return [];

    this.cooldownTimer = 1 / this.config.fireRate;
    const projectiles: Projectile[] = [];

    for (let i = 0; i < this.config.pellets; i++) {
      const spreadAngle = angle + (Math.random() - 0.5) * this.config.spread;
      const p = new Projectile(
        x,
        y,
        spreadAngle,
        this.config.speed + (Math.random() - 0.5) * 50,
        this.config.damage,
        2, // All bullets hit up to 2 enemies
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
  }
}
