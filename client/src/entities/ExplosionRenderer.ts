/** One live explosion effect, aged by the game loop. */
export interface ExplosionView {
  x: number;
  y: number;
  radius: number;
  age: number;
  duration: number;
}

/**
 * Explosion visuals: a white-hot flash, an expanding shockwave ring, a
 * lingering blast-radius outline and a cooling fire core. Everything is drawn
 * with a handful of primitives and alpha ramps — no bitmaps, no per-frame
 * allocation — so a dozen simultaneous blasts stay cheap even in a big horde.
 */
export class ExplosionRenderer {
  draw(ctx: CanvasRenderingContext2D, e: ExplosionView): void {
    const t = Math.min(1, e.age / e.duration);
    const inv = 1 - t;

    // Fire core: hot white → orange → dark red as it fades.
    const coreRadius = Math.min(e.radius * (0.18 + 0.5 * Math.pow(t, 0.55)), e.radius);
    const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, coreRadius);
    const r = Math.round(255);
    const g = Math.round(90 + 150 * inv * inv);
    const b = Math.round(40 * inv * inv);
    grad.addColorStop(0, `rgba(255,255,${Math.round(200 + 55 * inv)},${0.85 * inv})`);
    grad.addColorStop(0.45, `rgba(${r},${g},${b},${0.7 * inv})`);
    grad.addColorStop(1, 'rgba(120,20,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(e.x, e.y, coreRadius, 0, Math.PI * 2);
    ctx.fill();

    // Flash: a very short white bloom over the first third of the effect.
    if (t < 0.32) {
      const flashT = 1 - t / 0.32;
      ctx.globalAlpha = 0.75 * flashT;
      ctx.fillStyle = '#fffdf0';
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius * (0.32 + 0.2 * (1 - flashT)), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Shockwave ring: expands past the blast radius and thins out.
    const waveR = e.radius * (0.25 + 1.05 * Math.pow(t, 0.5));
    ctx.strokeStyle = `rgba(255,${Math.round(180 + 60 * inv)},120,${0.75 * inv})`;
    ctx.lineWidth = 7 * inv + 1;
    ctx.beginPath();
    ctx.arc(e.x, e.y, waveR, 0, Math.PI * 2);
    ctx.stroke();

    // Blast radius indicator: dashed ring held at the true damage radius so
    // the player can read exactly what the grenade covered.
    ctx.save();
    ctx.setLineDash([9, 7]);
    ctx.strokeStyle = `rgba(255,120,60,${0.55 * inv})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
