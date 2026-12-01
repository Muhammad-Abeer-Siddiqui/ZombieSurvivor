import { Grenade } from '@zombie-survivor/shared';

/**
 * Draws a grenade: a ground shadow, the body lifted by its arc height, a
 * spinning shell and a blinking fuse light. No allocations per frame.
 */
export class GrenadeRenderer {
  draw(ctx: CanvasRenderingContext2D, g: Grenade): void {
    const { x, y } = g.body;
    const lift = g.body.z;

    // Shadow shrinks and fades with height, which is what sells the arc.
    const shadowScale = Math.max(0.35, 1 - lift / 120);
    ctx.globalAlpha = 0.35 * shadowScale;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(x, y + 3, g.size * 1.2 * shadowScale, g.size * 0.7 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    const bx = x;
    const by = y - lift;

    // Body
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(g.angle);
    ctx.fillStyle = '#3f4a2f';
    ctx.strokeStyle = '#22301a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, g.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ribs
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-g.size, 0);
    ctx.lineTo(g.size, 0);
    ctx.stroke();
    ctx.restore();

    // Fuse light — blinks faster as the fuse runs out.
    const urgency = 1 - Math.max(0, Math.min(1, g.fuse / 2.5));
    const blink = Math.sin(performance.now() / (90 - urgency * 55)) > 0;
    if (blink) {
      ctx.fillStyle = urgency > 0.6 ? '#ff5252' : '#ffd54f';
      ctx.beginPath();
      ctx.arc(bx + g.size * 0.5, by - g.size * 0.8, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
