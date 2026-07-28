import { Particle } from '../entities/Particle';

export class ParticleSystem {
  particles: Particle[] = [];

  update(dt: number): void {
    for (const p of this.particles) {
      if (p.alive) {
        p.update(dt);
      }
    }
    // Remove dead particles
    this.particles = this.particles.filter(p => p.alive);
  }

  draw(ctx: CanvasRenderingContext2D, _camera?: { x: number; y: number }): void {
    for (const p of this.particles) {
      if (p.alive) {
        p.draw(ctx);
      }
    }
  }

  emit(
    x: number,
    y: number,
    count: number,
    options: {
      color?: string;
      speed?: number;
      size?: number;
      lifetime?: number;
      gravity?: boolean;
      spread?: number;
    } = {},
  ): void {
    const {
      color = '#ffffff',
      speed = 100,
      size = 4,
      lifetime = 0.5,
      gravity = false,
      spread = Math.PI * 2,
    } = options;

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * spread - spread / 2;
      const spd = speed * (0.3 + Math.random() * 0.7);
      const p = new Particle(
        x + (Math.random() - 0.5) * 4,
        y + (Math.random() - 0.5) * 4,
        Math.cos(angle) * spd,
        Math.sin(angle) * spd,
        size * (0.5 + Math.random() * 0.5),
        lifetime * (0.3 + Math.random() * 0.7),
        color,
        gravity,
      );
      this.particles.push(p);
    }
  }

  bloodSplat(x: number, y: number, intensity: number = 1): void {
    this.emit(x, y, Math.floor(8 * intensity), {
      color: '#c62828',
      speed: 80 * intensity,
      size: 4,
      lifetime: 0.6,
      gravity: false,
      spread: Math.PI * 2,
    });
  }

  muzzleFlash(x: number, y: number, angle: number): void {
    this.emit(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, 4, {
      color: '#ffd54f',
      speed: 50,
      size: 3,
      lifetime: 0.15,
      gravity: false,
      spread: Math.PI * 0.5,
    });
  }

  deathExplosion(x: number, y: number, color: string): void {
    this.emit(x, y, 12, {
      color,
      speed: 120,
      size: 5,
      lifetime: 0.8,
      gravity: false,
      spread: Math.PI * 2,
    });
    // Smoke puff
    this.emit(x, y, 5, {
      color: '#888888',
      speed: 40,
      size: 8,
      lifetime: 0.4,
      gravity: false,
      spread: Math.PI * 2,
    });
  }

  bloodDecal(x: number, y: number, intensity: number = 1): void {
    // Long-lasting blood splatter on ground
    this.emit(x, y, Math.floor(5 * intensity), {
      color: '#5a0000',
      speed: 15,
      size: 6,
      lifetime: 8,
      gravity: false,
      spread: Math.PI * 0.8,
    });
    this.emit(x, y, Math.floor(3 * intensity), {
      color: '#8a0000',
      speed: 8,
      size: 4,
      lifetime: 10,
      gravity: false,
      spread: Math.PI * 0.5,
    });
  }

  clear(): void {
    this.particles = [];
  }
}
