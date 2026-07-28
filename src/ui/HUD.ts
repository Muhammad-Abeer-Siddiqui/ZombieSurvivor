import { Player } from '../entities/Player';
import { CANVAS_WIDTH, COLORS } from '../utils/constants';

export class HUD {
  draw(ctx: CanvasRenderingContext2D, player: Player, hideWave: boolean = false): void {
    // Health bar (top-left)
    this.drawHealthBar(ctx, player);

    // Money (top-left below health)
    this.drawMoney(ctx, player);

    // Wave number (top-center) — hidden during center announcement
    if (!hideWave) {
      this.drawWave(ctx, player);
    }

    // Kill count (top-right)
    this.drawKills(ctx, player);

    // Weapon indicator (bottom-center)
    this.drawWeapon(ctx, player);

    // Shield indicator (if shield > 0)
    if (player.shield > 0) {
      this.drawShield(ctx, player);
    }
  }

  private drawHealthBar(ctx: CanvasRenderingContext2D, player: Player): void {
    const x = 20;
    const y = 20;
    const width = 200;
    const height = 20;

    // Background
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x, y, width, height);

    // Health
    const healthPercent = player.health / player.maxHealth;
    const healthColor = healthPercent > 0.5 ? COLORS.uiHealth : healthPercent > 0.25 ? '#ffa726' : '#ef5350';
    ctx.fillStyle = healthColor;
    ctx.fillRect(x, y, width * healthPercent, height);

    // Border
    ctx.strokeStyle = COLORS.uiBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, width, height);

    // Text
    ctx.fillStyle = COLORS.uiText;
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`HP: ${Math.ceil(player.health)}/${player.maxHealth}`, x + width / 2, y + 15);
  }

  private drawMoney(ctx: CanvasRenderingContext2D, player: Player): void {
    ctx.fillStyle = COLORS.uiMoney;
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`$ ${player.money}`, 20, 60);
  }

  private drawWave(ctx: CanvasRenderingContext2D, player: Player): void {
    ctx.fillStyle = COLORS.uiText;
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`WAVE ${player.wave}`, CANVAS_WIDTH / 2, 30);
  }

  private drawKills(ctx: CanvasRenderingContext2D, player: Player): void {
    ctx.fillStyle = COLORS.uiText;
    ctx.font = '14px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`Kills: ${player.kills}`, CANVAS_WIDTH - 20, 30);
  }

  private drawWeapon(ctx: CanvasRenderingContext2D, player: Player): void {
    const y = CANVAS_WIDTH < 800 ? CANVAS_WIDTH - 20 : 740;
    const x = CANVAS_WIDTH / 2;

    // Background
    const weapon = player.currentWeapon;
    const text = `${weapon.config.name} [1${player.weapons.length > 1 ? `/${weapon === player.weapons[0] ? '2' : '1'}` : ''}]`;

    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    const textWidth = ctx.measureText(text).width;
    ctx.fillRect(x - textWidth / 2 - 10, y - 5, textWidth + 20, 25);

    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 14);
  }

  private drawShield(ctx: CanvasRenderingContext2D, player: Player): void {
    ctx.fillStyle = 'rgba(100, 200, 255, 0.8)';
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`Shield: ${Math.ceil(player.shield)}`, 20, 78);
  }
}