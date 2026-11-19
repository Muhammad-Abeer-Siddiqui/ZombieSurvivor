import {
  CoinSchema, ProjectileSchema,
  PLAYER_SIZE,
} from '@zombie-survivor/shared';
import { COLORS } from '../utils/constants';

/** Fields needed to draw a player — satisfied by PlayerSchema or an interpolated view */
export interface PlayerView {
  x: number;
  y: number;
  angle: number;
  scale: number;
  color: string;
  name: string;
}

/** Fields needed to draw a zombie — satisfied by ZombieSchema or an interpolated view */
export interface ZombieView {
  x: number;
  y: number;
  angle: number;
  size: number;
  color: string;
  health: number;
  maxHealth: number;
  hitFlashTimer: number;
  spawnTimer: number;
  spawnDuration: number;
}

/**
 * Renderers for server-state entities (used in multiplayer mode).
 * These draw from Colyseus Schema state objects, or from interpolated view
 * objects that override position/angle for smooth remote movement.
 */
export class MultiplayerRenderer {
  /** Draw a remote/local player from its PlayerSchema or an interpolated view */
  drawPlayer(ctx: CanvasRenderingContext2D, ps: PlayerView, isLocal: boolean): void {
    ctx.save();
    ctx.translate(ps.x, ps.y);

    // Shadow/mark for non-local players
    if (!isLocal) {
      ctx.fillStyle = 'rgba(0,0,0,0.15)';
      ctx.beginPath();
      ctx.ellipse(0, 6, ps.scale * PLAYER_SIZE * 0.8, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Body — use the player's chosen color (ps.color), same for local and remote
    ctx.fillStyle = ps.color || (isLocal ? COLORS.player : '#ce93d8');
    ctx.beginPath();
    ctx.arc(0, 0, PLAYER_SIZE * ps.scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = COLORS.playerOutline;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Gun barrel
    ctx.strokeStyle = COLORS.playerOutline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(
      Math.cos(ps.angle) * PLAYER_SIZE * 1.6 * ps.scale,
      Math.sin(ps.angle) * PLAYER_SIZE * 1.6 * ps.scale,
    );
    ctx.stroke();

    // Name tag (for non-local players)
    if (!isLocal) {
      ctx.fillStyle = '#fff';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(ps.name, 0, -PLAYER_SIZE * ps.scale - 8);
    }

    ctx.restore();
  }

  /** Draw a zombie from its ZombieSchema or an interpolated view */
  drawZombie(ctx: CanvasRenderingContext2D, zs: ZombieView): void {
    ctx.save();
    ctx.translate(zs.x, zs.y);

    // Spawn scale animation
    const spawnScale = zs.spawnDuration > 0
      ? Math.min(1, zs.spawnTimer / zs.spawnDuration)
      : 1;
    if (spawnScale < 1) {
      ctx.scale(spawnScale, spawnScale);
    }

    // HP bar (visible after hit flash)
    if (zs.hitFlashTimer > 0) {
      const showTime = Math.max(0, zs.hitFlashTimer * 0.5);
      const alpha = Math.min(1, showTime / 0.15) * 0.6;
      const barWidth = zs.size * 2;
      const barHeight = 3;
      const barY = -zs.size - 6;
      const hpPercent = zs.health / zs.maxHealth;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#000';
      ctx.fillRect(-barWidth / 2, barY, barWidth, barHeight);
      ctx.globalAlpha = alpha * (1 / 0.6);
      ctx.fillStyle = hpPercent > 0.5 ? '#4caf50' : hpPercent > 0.25 ? '#ffa726' : '#ef5350';
      ctx.fillRect(-barWidth / 2, barY, barWidth * hpPercent, barHeight);
      ctx.globalAlpha = 1;
    }

    // Body
    ctx.fillStyle = zs.color;
    ctx.beginPath();
    ctx.arc(0, 0, zs.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Eyes
    const eyeOffset = zs.size * 0.4;
    const eyeSpread = zs.size * 0.3;
    const cos = Math.cos(zs.angle);
    const sin = Math.sin(zs.angle);
    ctx.fillStyle = '#ff0000';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        cos * eyeOffset - sin * eyeSpread * side,
        sin * eyeOffset + cos * eyeSpread * side,
        2, 0, Math.PI * 2,
      );
      ctx.fill();
    }

    // Hit flash
    if (zs.hitFlashTimer > 0) {
      const alpha = Math.min(1, zs.hitFlashTimer / 0.3) * 0.4;
      ctx.fillStyle = `rgba(255, 0, 0, ${alpha})`;
      ctx.beginPath();
      ctx.arc(0, 0, zs.size + 2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** Draw a coin pickup from its CoinSchema */
  drawCoin(ctx: CanvasRenderingContext2D, cs: CoinSchema, bobPhase: number): void {
    ctx.save();
    ctx.translate(cs.x, cs.y);

    // Floating bob
    const bob = Math.sin(bobPhase) * 2;
    ctx.translate(0, bob);

    // Glow
    ctx.shadowColor = '#ffd54f';
    ctx.shadowBlur = 12;

    // Coin body — coins have fixed size 5 in shared entity
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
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

  /** Draw a projectile from its ProjectileSchema */
  drawProjectile(ctx: CanvasRenderingContext2D, ps: ProjectileSchema): void {
    ctx.save();
    ctx.translate(ps.x, ps.y);

    ctx.fillStyle = ps.color;
    ctx.shadowColor = ps.color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(0, 0, ps.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Trail
    ctx.fillStyle = ps.color + '44';
    ctx.beginPath();
    ctx.arc(-ps.velX * 0.01, -ps.velY * 0.01, ps.size * 0.7, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
