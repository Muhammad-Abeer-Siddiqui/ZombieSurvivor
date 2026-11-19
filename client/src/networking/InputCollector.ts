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

  /** Build a PlayerInput from current input/camera state */
  collect(input: Input, camera: Camera, playerPos: { x: number; y: number }): PlayerInput {
    const moveDir = input.getMovementDir();
    const worldMouse = camera.screenToWorld(input.mousePos.x, input.mousePos.y);
    const aimAngle = angleBetween(playerPos, worldMouse);

    return {
      moveX: moveDir.x,
      moveY: moveDir.y,
      aimAngle,
      shooting: input.mouseDown,
      sprinting: input.isDown('ShiftLeft') || input.isDown('ShiftRight'),
      reloading: input.isPressed('KeyR'),
      switchToSlot: input.isPressed('Digit1') ? 0 : input.isPressed('Digit2') ? 1 : -1,
      sequence: this.sequence++,
      predictedX: playerPos.x,
      predictedY: playerPos.y,
    };
  }

  /** Reset sequence counter (e.g. on reconnection) */
  reset(): void {
    this.sequence = 0;
  }
}
