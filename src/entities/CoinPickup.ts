import { Entity } from './Entity';
import { Player } from './Player';

export class CoinPickup extends Entity {
  value: number;
  lifetime: number = 15; // seconds before despawning
  private bobPhase: number = Math.random() * Math.PI * 2;

  constructor(x: number, y: number, value: number) {
    super(x, y, 5, 999);
    this.value = value;
  }

  update(dt: number, player: Player): void {
    this.lifetime -= dt;
    if (this.lifetime <= 0) {
      this.alive = false;
      return;
    }

    // Fade out in the last 3 seconds
    this.bobPhase += dt * 4;

    // Magnet: pull toward player when close enough
    const dx = player.pos.x - this.pos.x;
    const dy = player.pos.y - this.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const magnetRange = 120;
    if (dist < magnetRange && dist > 1) {
      const pullSpeed = 180 * (1 - dist / magnetRange);
      this.pos.x += (dx / dist) * pullSpeed * dt;
      this.pos.y += (dy / dist) * pullSpeed * dt;
    }
  }

  protected drawShape(ctx: CanvasRenderingContext2D): void {
    // Floating bob effect
    const bob = Math.sin(this.bobPhase) * 2;
    ctx.translate(0, bob);

    // Glow
    ctx.shadowColor = '#ffd54f';
    ctx.shadowBlur = 12;

    // Coin body
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath();
    ctx.arc(0, 0, this.size, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;

    // $ symbol
    ctx.fillStyle = '#5a3e00';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 0);
  }

  tryCollect(player: Player): boolean {
    const dx = this.pos.x - player.pos.x;
    const dy = this.pos.y - player.pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < this.size + player.size + 6) {
      player.addMoney(this.value);
      this.alive = false;
      return true;
    }
    return false;
  }
}
