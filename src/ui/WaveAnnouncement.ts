import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';

export class WaveAnnouncement {
  text: string = '';
  timer: number = 0;
  private duration: number = 2;

  show(wave: number): void {
    this.text = `WAVE ${wave}`;
    this.timer = this.duration;
  }

  update(dt: number): void {
    if (this.timer > 0) {
      this.timer -= dt;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (this.timer <= 0) return;

    const alpha = Math.min(1, this.timer) * Math.min(1, (this.duration - this.timer) * 2 + 0.5);
    const scale = 1 + (1 - this.timer / this.duration) * 0.3;
    const y = CANVAS_HEIGHT / 2 - 50 - (1 - this.timer / this.duration) * 30;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(CANVAS_WIDTH / 2, y);
    ctx.scale(scale, scale);

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(this.text, 3, 3);

    // Main text
    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(this.text, 0, 0);

    ctx.restore();
  }

  isActive(): boolean {
    return this.timer > 0;
  }
}