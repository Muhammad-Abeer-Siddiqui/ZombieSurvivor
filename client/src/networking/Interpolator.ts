export interface InterpolatedTransform {
  x: number;
  y: number;
  angle: number;
}

interface Snapshot {
  t: number; // local client time (seconds) when this snapshot was received
  x: number;
  y: number;
  angle: number;
}

/** Keep enough history to cover the render delay even at high frame rates. */
const MAX_SAMPLES = 60;
/** Drop snapshots older than this many seconds. */
const MAX_AGE = 1;

/**
 * Snapshot-buffer interpolation for network entities.
 *
 * The server syncs remote entities at 30Hz while the client renders at ~60fps.
 * Reading schema positions directly makes remote players/zombies visibly step.
 * Instead we record every received position and render at `now - delay`, which
 * always falls between two known snapshots once the buffer has warmed up.
 */
export class Interpolator {
  private buffers = new Map<string, Snapshot[]>();

  /** Record the latest server position for an entity */
  push(key: string, x: number, y: number, angle: number, t: number): void {
    let buffer = this.buffers.get(key);
    if (!buffer) {
      buffer = [];
      this.buffers.set(key, buffer);
    }

    // Only record real changes. The client samples the schema every frame but
    // the server only updates at 30Hz; storing duplicate frames would split a
    // single server tick into tiny interpolation segments and cause stepping.
    const last = buffer[buffer.length - 1];
    if (last && last.x === x && last.y === y && last.angle === angle) return;

    buffer.push({ t, x, y, angle });

    while (buffer.length > MAX_SAMPLES) buffer.shift();
    const oldestAllowed = t - MAX_AGE;
    while (buffer.length > 1 && buffer[0].t < oldestAllowed) buffer.shift();
  }

  /**
   * Sample the entity's transform at renderTime (seconds, client clock).
   * Returns null when the entity has never been recorded.
   */
  sample(key: string, renderTime: number): InterpolatedTransform | null {
    const buffer = this.buffers.get(key);
    if (!buffer || buffer.length === 0) return null;

    const first = buffer[0];
    const last = buffer[buffer.length - 1];

    // Not enough history yet (or the entity just appeared) — hold at the ends.
    if (renderTime <= first.t) {
      return { x: first.x, y: first.y, angle: first.angle };
    }
    if (renderTime >= last.t) {
      return { x: last.x, y: last.y, angle: last.angle };
    }

    // Find the two snapshots bracketing renderTime (newest first is unlikely,
    // but the linear scan from the end keeps the common case cheap).
    for (let i = buffer.length - 1; i > 0; i--) {
      const a = buffer[i - 1];
      const b = buffer[i];
      if (renderTime >= a.t && renderTime <= b.t) {
        const span = b.t - a.t;
        const f = span > 0 ? (renderTime - a.t) / span : 1;
        return {
          x: a.x + (b.x - a.x) * f,
          y: a.y + (b.y - a.y) * f,
          angle: lerpAngle(a.angle, b.angle, f),
        };
      }
    }

    return { x: last.x, y: last.y, angle: last.angle };
  }

  /** Drop buffers for entities that are no longer in the room state */
  retain(activeKeys: Set<string>): void {
    for (const key of this.buffers.keys()) {
      if (!activeKeys.has(key)) this.buffers.delete(key);
    }
  }

  clear(): void {
    this.buffers.clear();
  }
}

/** Shortest-arc angle interpolation so crossing ±π doesn't spin the sprite */
function lerpAngle(a: number, b: number, f: number): number {
  const twoPi = Math.PI * 2;
  let delta = ((b - a + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  return a + delta * f;
}
