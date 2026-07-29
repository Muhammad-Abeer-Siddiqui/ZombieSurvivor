import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';
import { Player } from '@zombie-survivor/shared';

export class GameOverScreen {
  draw(ctx: CanvasRenderingContext2D, player: Player): void {
    // Overlay
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Title
    ctx.fillStyle = '#c62828';
    ctx.font = 'bold 48px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GAME OVER', CANVAS_WIDTH / 2, 200);

    // Stats
    ctx.fillStyle = COLORS.uiText;
    ctx.font = '20px monospace';
    ctx.textAlign = 'center';

    const stats = [
      `Wave Reached: ${player.wave}`,
      `Zombies Killed: ${player.kills}`,
      `Total Money Earned: $${player.totalMoneyEarned}`,
    ];

    const startY = 300;
    const spacing = 35;

    for (let i = 0; i < stats.length; i++) {
      ctx.fillText(stats[i], CANVAS_WIDTH / 2, startY + i * spacing);
    }

    // Restart prompt
    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 18px monospace';
    ctx.fillText('Press ENTER to restart', CANVAS_WIDTH / 2, 450);
    ctx.fillStyle = '#888';
    ctx.font = '14px monospace';
    ctx.fillText('Press M for main menu', CANVAS_WIDTH / 2, 480);
  }

  handleInput(
    isPressed: (key: string) => boolean,
  ): 'restart' | 'menu' | null {
    if (isPressed('Enter') || isPressed('Space')) return 'restart';
    if (isPressed('KeyM')) return 'menu';
    return null;
  }
}