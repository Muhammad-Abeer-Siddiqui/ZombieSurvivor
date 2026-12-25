import { PlayerInput } from '@zombie-survivor/shared';
import { Input } from '../Input';
import { Camera } from '../Camera';
import { angleBetween } from '@zombie-survivor/shared';

/**
 * Gathers a PlayerInput packet each frame from the local Input + Camera state.
 * The packet is sent to the server for authoritative processing.
 */
export class InputCollector {
  private sequence = 0;
  // Reload / weapon switch / a quick click last one frame, but packets go out every other frame
  // or so. Hold them until a packet has actually been sent.
  private pendingReload = false;
  private pendingSlot = -1;
  private pendingShot = false;

  /**
   * Build a PlayerInput from current input/camera state.
   * `blocked` (shop open) sends a standing-still packet, so menu keys and
   * clicks don't also walk and shoot.
   */
  collect(input: Input, camera: Camera, playerPos: { x: number; y: number }, blocked = false): PlayerInput {
    const moveDir = blocked ? { x: 0, y: 0 } : input.getMovementDir();
    if (blocked) {
      this.pendingShot = false;
    } else {
      if (input.justClicked) this.pendingShot = true;
      if (input.isPressed('KeyR')) this.pendingReload = true;
      if (input.isPressed('Digit1')) this.pendingSlot = 0;
      else if (input.isPressed('Digit2')) this.pendingSlot = 1;
    }
    const worldMouse = camera.screenToWorld(input.mousePos.x, input.mousePos.y);
    const aimAngle = angleBetween(playerPos, worldMouse);

    return {
      moveX: moveDir.x,
      moveY: moveDir.y,
      aimAngle,
      shooting: !blocked && (input.mouseDown || this.pendingShot),
      sprinting: !blocked && (input.isDown('ShiftLeft') || input.isDown('ShiftRight')),
      reloading: this.pendingReload,
      switchToSlot: this.pendingSlot,
      sequence: this.sequence++,
      predictedX: playerPos.x,
      predictedY: playerPos.y,
    };
  }

  /** Call after a packet went out: its one-shot presses are delivered. */
  markSent(): void {
    this.pendingReload = false;
    this.pendingSlot = -1;
    this.pendingShot = false;
  }

  /** Reset for a new match */
  reset(): void {
    this.sequence = 0;
    this.markSent();
  }
}
