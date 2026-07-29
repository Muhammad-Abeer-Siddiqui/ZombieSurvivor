import { CoinPickup } from '@zombie-survivor/shared';

export class CoinPickupRenderer {
  private bobPhase: number = Math.random() * Math.PI * 2;

  draw(ctx: CanvasRenderingContext2D, coin: CoinPickup): void {
    ctx.save();
    ctx.translate(coin.pos.x, coin.pos.y);

    // Floating bob effect
    this.bobPhase += 0.05;
    const bob = Math.sin(this.bobPhase) * 2;
    ctx.translate(0, bob);

    // Glow
    ctx.shadowColor = '#ffd54f';
    ctx.shadowBlur = 12;

    // Coin body
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath();
    ctx.arc(0, 0, coin.size, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;

    // $ symbol
    ctx.fillStyle = '#5a3e00';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 0);

    ctx.restore();
  }
}
