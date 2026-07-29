import { Zombie } from '@zombie-survivor/shared';

export class ZombieRenderer {
  draw(ctx: CanvasRenderingContext2D, zombie: Zombie): void {
    ctx.save();
    ctx.translate(zombie.pos.x, zombie.pos.y);

    // Spawn scale animation
    const spawnScale = Math.min(1, zombie.spawnTimer / zombie.spawnDuration || 0.01);
    if (spawnScale < 1) {
      ctx.scale(spawnScale, spawnScale);
    }

    const showHpTimer = zombie.hitFlashTimer > 0 ? 0.5 : Math.max(0, zombie.hitFlashTimer * 0.5);
    const hpVisible = showHpTimer > 0;
    if (hpVisible) {
      const alpha = Math.min(1, showHpTimer / 0.15);
      const barWidth = zombie.size * 2;
      const barHeight = 3;
      const barY = -zombie.size - 6;
      const hpPercent = zombie.health / zombie.maxHealth;
      ctx.globalAlpha = alpha * 0.6;
      ctx.fillStyle = '#000';
      ctx.fillRect(-barWidth / 2, barY, barWidth, barHeight);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = hpPercent > 0.5 ? '#4caf50' : hpPercent > 0.25 ? '#ffa726' : '#ef5350';
      ctx.fillRect(-barWidth / 2, barY, barWidth * hpPercent, barHeight);
      ctx.globalAlpha = 1;
    }

    // Body
    ctx.fillStyle = zombie.config.color;
    ctx.beginPath();
    ctx.arc(0, 0, zombie.size, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Eyes
    const eyeOffset = zombie.size * 0.4;
    const eyeSpread = zombie.size * 0.3;
    const cos = Math.cos(zombie.angle);
    const sin = Math.sin(zombie.angle);

    ctx.fillStyle = '#ff0000';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        cos * eyeOffset - sin * eyeSpread * side,
        sin * eyeOffset + cos * eyeSpread * side,
        2, 0, Math.PI * 2
      );
      ctx.fill();
    }

    // Hit flash overlay
    if (zombie.hitFlashTimer > 0) {
      const alpha = Math.min(1, zombie.hitFlashTimer / 0.3) * 0.4;
      ctx.fillStyle = `rgba(255, 0, 0, ${alpha})`;
      ctx.beginPath();
      ctx.arc(0, 0, zombie.size + 2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
