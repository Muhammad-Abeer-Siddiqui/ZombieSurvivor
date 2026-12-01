import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';
import { Input } from '../Input';
import { AudioManager } from '../audio/AudioManager';

const ROWS = ['Master', 'Music', 'Sound Effects', 'Mute', 'Back'] as const;
const PANEL_W = 560;
const PANEL_H = 430;
const PANEL_X = CANVAS_WIDTH / 2 - PANEL_W / 2;
const PANEL_Y = CANVAS_HEIGHT / 2 - PANEL_H / 2 + 20;
const ROW_START_Y = PANEL_Y + 100;
const ROW_H = 54;
const SLIDER_X = PANEL_X + 220;
const SLIDER_W = 280;

/**
 * Compact audio settings panel, drawn on the same canvas as the rest of the
 * game so it matches the existing visual language (monospace, gold accent).
 * Reachable from the main menu, so volumes can be set without starting a game.
 * Supports keyboard, mouse and touch (dragging a slider works with a finger).
 */
export class AudioSettingsPanel {
  selectedIndex = 0;

  /** Row index currently being dragged, or -1. */
  private dragging = -1;

  open(): void {
    this.selectedIndex = 0;
    this.dragging = -1;
  }

  /** Returns true when the player closed the panel. */
  update(input: Input, audio: AudioManager): boolean {
    // --- keyboard ---
    if (input.isPressed('ArrowUp') || input.isPressed('KeyW')) {
      this.selectedIndex = (this.selectedIndex - 1 + ROWS.length) % ROWS.length;
      audio.play('uiSelect');
    }
    if (input.isPressed('ArrowDown') || input.isPressed('KeyS')) {
      this.selectedIndex = (this.selectedIndex + 1) % ROWS.length;
      audio.play('uiSelect');
    }
    if (input.isPressed('ArrowLeft') || input.isPressed('KeyA')) this.nudge(audio, -0.05);
    if (input.isPressed('ArrowRight') || input.isPressed('KeyD')) this.nudge(audio, 0.05);
    if (input.isPressed('KeyM')) {
      audio.toggleMute();
      audio.play('uiClick');
    }
    if (input.isPressed('Enter') || input.isPressed('Space')) {
      if (ROWS[this.selectedIndex] === 'Mute') {
        audio.toggleMute();
        audio.play('uiClick');
      } else if (ROWS[this.selectedIndex] === 'Back') {
        audio.play('uiClose');
        return true;
      }
    }
    if (input.isPressed('Escape')) {
      audio.play('uiClose');
      return true;
    }

    // --- pointer: click to grab a row, drag to adjust, release to let go ---
    if (input.justClicked) {
      const row = this.rowAt(input.mousePos.y);
      if (row >= 0) {
        this.selectedIndex = row;
        if (row <= 2) {
          this.dragging = row;
          this.setFromPointer(row, input.mousePos.x, audio);
        } else if (row === 3) {
          audio.toggleMute();
          audio.play('uiClick');
        } else {
          audio.play('uiClose');
          return true;
        }
      }
    }
    if (this.dragging >= 0) {
      if (!input.mouseDown) {
        this.dragging = -1;
      } else {
        this.setFromPointer(this.dragging, input.mousePos.x, audio);
      }
    }

    return false;
  }

  private rowAt(y: number): number {
    for (let i = 0; i < ROWS.length; i++) {
      const ry = ROW_START_Y + i * ROW_H;
      if (y >= ry - ROW_H / 2 && y <= ry + ROW_H / 2) return i;
    }
    return -1;
  }

  private setFromPointer(row: number, x: number, audio: AudioManager): void {
    const value = Math.max(0, Math.min(1, (x - SLIDER_X) / SLIDER_W));
    this.apply(row, value, audio);
  }

  private nudge(audio: AudioManager, delta: number): void {
    const row = this.selectedIndex;
    if (row > 2) return;
    const current = this.valueFor(row, audio);
    this.apply(row, current + delta, audio);
  }

  private valueFor(row: number, audio: AudioManager): number {
    const v = audio.values;
    if (row === 0) return v.master;
    if (row === 1) return v.music;
    return v.sfx;
  }

  private apply(row: number, value: number, audio: AudioManager): void {
    if (row === 0) audio.setMaster(value);
    else if (row === 1) audio.setMusic(value);
    else audio.setSfx(value);
  }

  draw(ctx: CanvasRenderingContext2D, audio: AudioManager): void {
    const values = audio.values;

    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    ctx.fillStyle = COLORS.uiPanel;
    ctx.fillRect(PANEL_X, PANEL_Y, PANEL_W, PANEL_H);
    ctx.strokeStyle = COLORS.uiBorder;
    ctx.lineWidth = 2;
    ctx.strokeRect(PANEL_X, PANEL_Y, PANEL_W, PANEL_H);

    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('AUDIO', CANVAS_WIDTH / 2, PANEL_Y + 38);

    ctx.fillStyle = '#888';
    ctx.font = '12px monospace';
    ctx.fillText('Changes save automatically', CANVAS_WIDTH / 2, PANEL_Y + 62);

    const sliderRows = values ? [values.master, values.music, values.sfx] : [];

    for (let i = 0; i < ROWS.length; i++) {
      const y = ROW_START_Y + i * ROW_H;
      const selected = i === this.selectedIndex;

      if (selected) {
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(PANEL_X + 16, y - ROW_H / 2 + 4, PANEL_W - 32, ROW_H - 8);
      }

      ctx.fillStyle = selected ? COLORS.uiAccent : COLORS.uiText;
      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(ROWS[i], PANEL_X + 34, y + 5);

      if (i <= 2) {
        const value = sliderRows[i];
        const barY = y;
        ctx.fillStyle = '#222';
        ctx.fillRect(SLIDER_X, barY - 5, SLIDER_W, 10);
        ctx.fillStyle = audio.values.muted ? '#555' : COLORS.uiAccent;
        ctx.fillRect(SLIDER_X, barY - 5, SLIDER_W * value, 10);
        ctx.strokeStyle = COLORS.uiBorder;
        ctx.lineWidth = 1;
        ctx.strokeRect(SLIDER_X, barY - 5, SLIDER_W, 10);

        // knob
        const knobX = SLIDER_X + SLIDER_W * value;
        ctx.fillStyle = selected ? '#fff' : '#ccc';
        ctx.fillRect(knobX - 3, barY - 10, 6, 20);

        ctx.fillStyle = '#888';
        ctx.font = '11px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${Math.round(value * 100)}`, PANEL_X + PANEL_W - 34, barY + 4);
      } else if (i === 3) {
        const on = !audio.values.muted;
        ctx.fillStyle = on ? '#4caf50' : '#555';
        ctx.fillRect(SLIDER_X, y - 12, 70, 24);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(on ? 'ON' : 'OFF', SLIDER_X + 35, y + 4);
      } else {
        ctx.fillStyle = selected ? '#4caf50' : '#2e4a2e';
        ctx.fillRect(SLIDER_X, y - 14, 120, 28);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('BACK', SLIDER_X + 60, y + 5);
      }
    }

    ctx.fillStyle = '#555';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('↑↓ Select  |  ← → Adjust  |  M Mute  |  ESC Back', CANVAS_WIDTH / 2, PANEL_Y + PANEL_H - 18);
  }
}
