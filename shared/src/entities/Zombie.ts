import { Entity } from './Entity';
import { Vec2, distance, angleBetween } from '../utils/math';
import { ZOMBIE_ATTACK_RANGE, ZOMBIE_ATTACK_COOLDOWN } from '../utils/constants';
import { ZombieConfig } from '../data/zombies';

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
  targetId: string; // sessionId of the player damaged
  damage: number;
  knockbackX: number;
  knockbackY: number;
}

export class Zombie extends Entity {
  config: ZombieConfig;
  moneyValue: number;
  private attackCooldown: number = 0;
  private baseSpeed: number;
  private wobblePhase: number = Math.random() * Math.PI * 2;

  // Knockback
  knockbackX: number = 0;
  knockbackY: number = 0;
  private knockbackDecay: number = 0.15;

  // Spawn animation timer
  spawnTimer: number = 0;
  spawnDuration: number = 0.3;

  // Track damage events this tick
  private damageEvents: DamageEvent[] = [];

  constructor(x: number, y: number, config: ZombieConfig, speedMultiplier: number = 1, healthMultiplier: number = 1) {
    super(x, y, config.size, Math.ceil(config.health * healthMultiplier));
    this.config = config;
    this.moneyValue = config.moneyValue;
    this.baseSpeed = config.speed * speedMultiplier;
  }

  /** Server-side update: takes player positions, returns damage events */
  updateServer(dt: number, targetPos: Vec2, targetSize: number, obstacles?: { x: number; y: number; width: number; height: number }[]): DamageEvent[] {
    this.damageEvents = [];
    this.updateHitFlash(dt);

    if (this.spawnTimer < this.spawnDuration) {
      this.spawnTimer = Math.min(this.spawnDuration, this.spawnTimer + dt);
    }

    const dist = distance(this.pos, targetPos);

    // Attack if close enough
    if (dist < ZOMBIE_ATTACK_RANGE + targetSize + this.size) {
      this.attackCooldown -= dt;
      if (this.attackCooldown <= 0) {
        this.attackCooldown = ZOMBIE_ATTACK_COOLDOWN;
        const kbAngle = angleBetween(this.pos, targetPos);
        const kbForce = 200;
        this.damageEvents.push({
          targetId: '',
          damage: this.config.damage,
          knockbackX: Math.cos(kbAngle) * kbForce,
          knockbackY: Math.sin(kbAngle) * kbForce,
        });
      }
      return this.damageEvents;
    }

    // Chase AI with wobble
    const angle = angleBetween(this.pos, targetPos);
    this.wobblePhase += dt * 4;
    const wobbleAngle = Math.sin(this.wobblePhase) * 0.2;
    const moveAngle = angle + wobbleAngle;
    this.pos.x += Math.cos(moveAngle) * this.baseSpeed * dt;
    this.pos.y += Math.sin(moveAngle) * this.baseSpeed * dt;

    // Apply knockback
    if (Math.abs(this.knockbackX) > 0.5 || Math.abs(this.knockbackY) > 0.5) {
      this.pos.x += this.knockbackX * dt;
      this.pos.y += this.knockbackY * dt;
      const factor = Math.pow(this.knockbackDecay, dt);
      this.knockbackX *= factor;
      this.knockbackY *= factor;
    }

    this.angle = angle;

    // Simple obstacle avoidance
    if (obstacles) {
      for (const obs of obstacles) {
        const cx = obs.x + obs.width / 2;
        const cy = obs.y + obs.height / 2;
        const dx = this.pos.x - cx;
        const dy = this.pos.y - cy;
        const distToObs = Math.sqrt(dx * dx + dy * dy);
        const minDist = this.size + Math.max(obs.width, obs.height) / 2 + 5;
        if (distToObs < minDist && distToObs > 0) {
          const push = (minDist - distToObs) * dt * 2;
          this.pos.x += (dx / distToObs) * push;
          this.pos.y += (dy / distToObs) * push;
        }
      }
    }

    return this.damageEvents;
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
