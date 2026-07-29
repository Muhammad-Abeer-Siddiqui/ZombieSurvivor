import { Player } from '@zombie-survivor/shared';
import { COLORS } from '../utils/constants';

export class PlayerRenderer {
  draw(ctx: CanvasRenderingContext2D, player: Player): void {
    ctx.save();
    ctx.translate(player.pos.x, player.pos.y);

    const flash = player.invincibleTimer > 0 && Math.sin(player.invincibleTimer * 30) > 0;
    if (flash) ctx.globalAlpha = 0.5;

    // Body
    ctx.fillStyle = COLORS.player;
    ctx.beginPath();
    ctx.arc(0, 0, player.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.playerOutline;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Gun barrel
    ctx.strokeStyle = COLORS.playerOutline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(player.angle) * player.size * 1.6, Math.sin(player.angle) * player.size * 1.6);
    ctx.stroke();

    // Shield visual
    if (player.shield > 0) {
      ctx.strokeStyle = `rgba(100, 200, 255, ${0.3 + Math.sin(Date.now() * 0.005) * 0.1})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, player.size + 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hit flash overlay
    if (player.hitFlashTimer > 0) {
      const alpha = Math.min(1, player.hitFlashTimer / 0.3) * 0.4;
      ctx.fillStyle = `rgba(255, 0, 0, ${alpha})`;
      ctx.beginPath();
      ctx.arc(0, 0, player.size + 2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.restore();
  }
}
