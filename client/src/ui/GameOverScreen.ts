import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';
import { Player, Vec2 } from '@zombie-survivor/shared';

export class GameOverScreen {
  /** Button area for click detection (world coords, centered on x) */
  private get buttonRect(): { x: number; y: number; w: number; h: number } {
    return { x: CANVAS_WIDTH / 2 - 120, y: 510, w: 240, h: 44 };
  }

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

    // BACK TO MENU button (clickable)
    const btn = this.buttonRect;
    ctx.fillStyle = '#ffd54f';
    ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
    ctx.strokeStyle = '#5a3e00';
    ctx.lineWidth = 1;
    ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);
    ctx.fillStyle = '#000';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('BACK TO MENU', CANVAS_WIDTH / 2, btn.y + 28);
  }

  handleInput(
    justClicked: boolean = false,
    mousePos?: Vec2,
  ): 'menu' | null {
    // Only the clickable BACK TO MENU button works — no keyboard shortcuts
    if (justClicked && mousePos) {
      const btn = this.buttonRect;
      if (
        mousePos.x >= btn.x && mousePos.x <= btn.x + btn.w &&
        mousePos.y >= btn.y && mousePos.y <= btn.y + btn.h
      ) {
        return 'menu';
      }
    }

    return null;
  }
}