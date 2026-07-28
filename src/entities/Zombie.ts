import { Entity } from './Entity';
import { Vec2, distance, angleBetween } from '../utils/math';
import { ZOMBIE_ATTACK_RANGE, ZOMBIE_ATTACK_COOLDOWN, COLORS } from '../utils/constants';
import { ZombieConfig } from '../data/zombies';
import { Player } from './Player';

export class Zombie extends Entity {
  config: ZombieConfig;
  moneyValue: number;
  private attackCooldown: number = 0;
  private baseSpeed: number;
  private wobblePhase: number = Math.random() * Math.PI * 2;

  // Knockback
  knockbackX: number = 0;
  knockbackY: number = 0;
  private knockbackDecay: number = 0.15; // retain 15% velocity per second

  // Spawn animation
  private spawnTimer: number = 0;
  private spawnDuration: number = 0.3;

  // HP bar visibility
  private showHpTimer: number = 0;

  constructor(x: number, y: number, config: ZombieConfig, speedMultiplier: number = 1, healthMultiplier: number = 1) {
    super(x, y, config.size, Math.ceil(config.health * healthMultiplier));
    this.config = config;
    this.moneyValue = config.moneyValue;
    this.baseSpeed = config.speed * speedMultiplier;
    this.color = config.color;
  }

  get color(): string {
    return this.config.color;
  }

  set color(c: string) {
    // Read-only, color comes from config
  }

  update(dt: number, player: Player, _obstacles?: { x: number; y: number; width: number; height: number }[]): void {
    this.updateHitFlash(dt);

    // Spawn animation timer
    if (this.spawnTimer < this.spawnDuration) {
      this.spawnTimer = Math.min(this.spawnDuration, this.spawnTimer + dt);
    }

    // HP bar visibility timer
    if (this.showHpTimer > 0) {
      this.showHpTimer -= dt;
    }

    if (!player.alive) return;

    // Basic chase AI: move toward player
    const dist = distance(this.pos, player.pos);

    // Attack if close enough
    if (dist < ZOMBIE_ATTACK_RANGE + player.size + this.size) {
      this.attackCooldown -= dt;
      if (this.attackCooldown <= 0) {
        player.takeDamage(this.config.damage);
        // Apply knockback to player
        const kbAngle = angleBetween(this.pos, player.pos);
        const kbForce = 200;
        player.knockbackX = Math.cos(kbAngle) * kbForce;
        player.knockbackY = Math.sin(kbAngle) * kbForce;
        this.attackCooldown = ZOMBIE_ATTACK_COOLDOWN;
      }
      return; // Don't move while attacking
    }

    // Move toward player
    const angle = angleBetween(this.pos, player.pos);
    // Add a slight wobble for organic movement
    this.wobblePhase += dt * 4;
    const wobbleAngle = Math.sin(this.wobblePhase) * 0.2;

    const moveAngle = angle + wobbleAngle;
    this.pos.x += Math.cos(moveAngle) * this.baseSpeed * dt;
    this.pos.y += Math.sin(moveAngle) * this.baseSpeed * dt;

    // Apply knockback (decays over time)
    if (Math.abs(this.knockbackX) > 0.5 || Math.abs(this.knockbackY) > 0.5) {
      this.pos.x += this.knockbackX * dt;
      this.pos.y += this.knockbackY * dt;
      const factor = Math.pow(this.knockbackDecay, dt);
      this.knockbackX *= factor;
      this.knockbackY *= factor;
    }

    // Face movement direction
    this.angle = angle;

    // Simple obstacle avoidance (push away from nearby walls)
    if (_obstacles) {
      for (const obs of _obstacles) {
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
  }

  override takeDamage(amount: number): void {
    this.showHpTimer = 0.5;
    super.takeDamage(amount);
  }

  protected drawShape(ctx: CanvasRenderingContext2D): void {
    // Spawn scale animation
    const spawnScale = Math.min(1, this.spawnTimer / this.spawnDuration || 0.01);
    if (spawnScale < 1) {
      ctx.scale(spawnScale, spawnScale);
    }

    // HP bar above head (only show briefly after being hit)
    if (this.showHpTimer > 0) {
      // Fade out in last 0.15s
      const alpha = Math.min(1, this.showHpTimer / 0.15);
      const barWidth = this.size * 2;
      const barHeight = 3;
      const barY = -this.size - 6;
      const hpPercent = this.health / this.maxHealth;
      // Background
      ctx.globalAlpha = alpha * 0.6;
      ctx.fillStyle = '#000';
      ctx.fillRect(-barWidth / 2, barY, barWidth, barHeight);
      // Fill
      ctx.globalAlpha = alpha;
      ctx.fillStyle = hpPercent > 0.5 ? '#4caf50' : hpPercent > 0.25 ? '#ffa726' : '#ef5350';
      ctx.fillRect(-barWidth / 2, barY, barWidth * hpPercent, barHeight);
      ctx.globalAlpha = 1;
    }

    // Body
    ctx.fillStyle = this.config.color;
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();

    // Darker outline
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Eyes (two small dots in the direction of movement)
    const eyeOffset = this.size * 0.4;
    const eyeSpread = this.size * 0.3;
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);

    ctx.fillStyle = '#ff0000';
    ctx.beginPath();
    ctx.arc(
      cos * eyeOffset - sin * eyeSpread,
      sin * eyeOffset + cos * eyeSpread,
      2,
      0,
      Math.PI * 2,
    );
    ctx.arc(
      cos * eyeOffset + sin * eyeSpread,
      sin * eyeOffset - cos * eyeSpread,
      2,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}
