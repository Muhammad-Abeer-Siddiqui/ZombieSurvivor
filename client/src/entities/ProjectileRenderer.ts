import { Projectile } from '@zombie-survivor/shared';

export class ProjectileRenderer {
  draw(ctx: CanvasRenderingContext2D, p: Projectile): void {
    ctx.save();
    ctx.translate(p.pos.x, p.pos.y);

    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(0, 0, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Trail
    ctx.fillStyle = p.color + '44';
    ctx.beginPath();
    ctx.arc(-p.velocity.x * 0.01, -p.velocity.y * 0.01, p.size * 0.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
