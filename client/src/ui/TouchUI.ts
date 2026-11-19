import { Input } from '../Input';
import { TOUCH_BUTTONS, TouchButton } from '../input/touchLayout';
import { COLORS } from '../utils/constants';

/**
 * Pure rendering for the mobile touch overlay.
 * Reads all state from Input — draws the movement joystick (when a joystick
 * touch is active) and whichever on-screen buttons the game has enabled.
 * Draws nothing on desktop (Game only calls this when input.touchActive).
 */
export class TouchUI {
  private static readonly JOY_RADIUS = 55;

  draw(ctx: CanvasRenderingContext2D, input: Input): void {
    // Buttons
    for (const btn of TOUCH_BUTTONS) {
      if (!input.enabledTouchButtons.includes(btn.id)) continue;
      this.drawButton(ctx, btn, input.activeTouchButtons.has(btn.id));
    }

    // Joystick
    if (input.joyActive) {
      this.drawJoystick(ctx, input);
    }
  }

  private drawJoystick(ctx: CanvasRenderingContext2D, input: Input): void {
    const cx = input.joyOrigin.x;
    const cy = input.joyOrigin.y;

    // Base
    ctx.beginPath();
    ctx.arc(cx, cy, TouchUI.JOY_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Knob
    const kx = cx + input.joyOffset.x;
    const ky = cy + input.joyOffset.y;
    ctx.beginPath();
    ctx.arc(kx, ky, TouchUI.JOY_RADIUS * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.stroke();
  }

  private drawButton(ctx: CanvasRenderingContext2D, btn: TouchButton, active: boolean): void {
    // Rounded-ish button body
    ctx.fillStyle = active ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.14)';
    ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
    ctx.strokeStyle = active ? COLORS.uiAccent : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = active ? 3 : 2;
    ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);

    // Label
    ctx.fillStyle = active ? '#fff' : 'rgba(255,255,255,0.8)';
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2);
    ctx.textBaseline = 'alphabetic';
  }
}
