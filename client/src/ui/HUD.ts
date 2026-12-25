import { Player } from '@zombie-survivor/shared';
import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS, GRENADE_MAX_INVENTORY } from '../utils/constants';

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

    // Shield bar (always visible under health)
    this.drawShieldBar(ctx, player);

    // Stamina bar (under shield)
    this.drawStaminaBar(ctx, player);

    // Grenade inventory
    this.drawGrenades(ctx, player);

    // Reload circle animation (center screen)
    this.drawReloadIndicator(ctx, player);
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
    ctx.fillText(`$ ${player.money}`, 20, 72);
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

    const weapon = player.currentWeapon;
    // Slot number is also the key that selects it
    const slotText = player.weapons.length > 1
      ? `[${player.currentWeaponIndex + 1}/${player.weapons.length}]`
      : '[1]';
    const text = `${weapon.config.name} ${slotText}  ${weapon.currentAmmo}/${weapon.config.magazineSize}`;

    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.font = 'bold 14px monospace'; // set before measuring
    const textWidth = ctx.measureText(text).width;
    ctx.fillRect(x - textWidth / 2 - 10, y - 5, textWidth + 20, 25);

    ctx.fillStyle = COLORS.uiAccent;
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y + 14);
  }

  private drawShieldBar(ctx: CanvasRenderingContext2D, player: Player): void {
    const x = 20;
    const y = 44; // just below health bar (20 height + 4 gap)
    const width = 200;
    const height = 8;

    // Background
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x, y, width, height);

    // Shield fill (proportion of maxShield)
    if (player.maxShield > 0) {
      const shieldPercent = player.shield / player.maxShield;
      ctx.fillStyle = 'rgba(100, 200, 255, 0.8)';
      ctx.fillRect(x, y, width * shieldPercent, height);
    }

    // Border
    ctx.strokeStyle = 'rgba(100, 200, 255, 0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, width, height);

    // Label
    ctx.fillStyle = 'rgba(100, 200, 255, 0.6)';
    ctx.font = '9px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`SHIELD ${Math.ceil(player.shield)}/${player.maxShield || 0}`, x + width / 2, y + 7);
  }

  private drawStaminaBar(ctx: CanvasRenderingContext2D, player: Player): void {
    const x = 20;
    const y = 56; // just below shield bar (8 height + 4 gap)
    const width = 200;
    const height = 6;

    // Background
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x, y, width, height);

    // Stamina fill
    const staminaPercent = player.sprintTimer / player.sprintDuration;
    ctx.fillStyle = staminaPercent > 0.5 ? '#ffd54f' : staminaPercent > 0.25 ? '#ffa726' : '#ef5350';
    ctx.fillRect(x, y, width * staminaPercent, height);

    // Border
    ctx.strokeStyle = 'rgba(255, 213, 79, 0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, width, height);
  }

  /** Grenade count as filled/empty slots, with a hint while one is being readied. */
  private drawGrenades(ctx: CanvasRenderingContext2D, player: Player): void {
    // Multiplayer has no grenades yet, so don't advertise them there
    if (player.grenades === undefined) return;

    const x = 20;
    const y = 78;
    const slot = 9;
    const gap = 5;

    ctx.font = '11px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = player.grenades > 0 ? '#c5e1a5' : '#777';
    ctx.fillText('GRENADE', x, y + 8);

    const slotsX = x + 62;
    for (let i = 0; i < GRENADE_MAX_INVENTORY; i++) {
      const sx = slotsX + i * (slot + gap);
      const filled = i < player.grenades;
      ctx.fillStyle = filled ? 'rgba(120, 190, 90, 0.9)' : 'rgba(255,255,255,0.12)';
      ctx.fillRect(sx, y - 1, slot, slot);
      ctx.strokeStyle = filled ? '#9ccc65' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx, y - 1, slot, slot);
    }

    if (player.grenades === 0) {
      ctx.fillStyle = '#666';
      ctx.font = '9px monospace';
      ctx.fillText('buy in shop (B)', slotsX + GRENADE_MAX_INVENTORY * (slot + gap) + 4, y + 7);
    }
  }

  private drawReloadIndicator(ctx: CanvasRenderingContext2D, player: Player): void {
    const weapon = player.currentWeapon;
    if (!weapon.isReloading) return;

    const cx = CANVAS_WIDTH / 2;
    const cy = CANVAS_HEIGHT / 2;
    const radius = 18;
    const progress = 1 - weapon.reloadTimer / weapon.config.reloadTime;

    // Background ring
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Progress arc (starts at top, fills clockwise)
    ctx.strokeStyle = COLORS.uiAccent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    // Text in center
    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('R', cx, cy);
    ctx.textBaseline = 'alphabetic'; // everything else on the canvas expects this
  }
}