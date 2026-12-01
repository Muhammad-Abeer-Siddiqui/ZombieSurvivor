import { Vec2, vec2 } from '@zombie-survivor/shared';
import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';

export class MainMenu {
  selectedOption: number = 0;
  private readonly options = ['Start Game', 'Multiplayer', 'Audio Settings'];

  draw(ctx: CanvasRenderingContext2D): void {
    // Background
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Decorative elements
    this.drawDecorations(ctx);

    // Title
    ctx.fillStyle = '#c62828';
    ctx.font = 'bold 56px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ZOMBIE', CANVAS_WIDTH / 2 + 3, 203);
    ctx.fillText('ZOMBIE', CANVAS_WIDTH / 2, 200);

    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 56px monospace';
    ctx.fillText('ZOMBIE', CANVAS_WIDTH / 2, 200);

    ctx.fillStyle = COLORS.uiText;
    ctx.font = 'bold 36px monospace';
    ctx.fillText('SURVIVOR', CANVAS_WIDTH / 2, 250);

    // Subtitle
    ctx.fillStyle = '#888';
    ctx.font = '14px monospace';
    ctx.fillText('Kill zombies. Earn cash. Buy guns. Survive.', CANVAS_WIDTH / 2, 285);

    // Menu options
    const startY = 400;
    const spacing = 50;

    for (let i = 0; i < this.options.length; i++) {
      const isSelected = i === this.selectedOption;
      const y = startY + i * spacing;

      if (isSelected) {
        ctx.fillStyle = COLORS.uiAccent;
        ctx.font = 'bold 22px monospace';
      } else {
        ctx.fillStyle = '#888';
        ctx.font = '18px monospace';
      }
      ctx.textAlign = 'center';
      ctx.fillText(isSelected ? `> ${this.options[i]} <` : this.options[i], CANVAS_WIDTH / 2, y);
    }

    // Controls hint
    ctx.fillStyle = '#555';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('WASD: Move  |  Shift: Sprint  |  Mouse: Aim & Shoot  |  R: Reload', CANVAS_WIDTH / 2, 550);
    ctx.fillText('1/2: Switch Weapon  |  B: Shop  |  ↑↓ Navigate  |  ENTER Select', CANVAS_WIDTH / 2, 580);
  }

  private drawDecorations(ctx: CanvasRenderingContext2D): void {
    // Draw some pixel-art-style zombie silhouettes
    ctx.fillStyle = 'rgba(100, 200, 100, 0.08)';
    for (let i = 0; i < 6; i++) {
      const x = 100 + i * 160;
      const y = 350 + Math.sin(i * 2) * 30;
      ctx.beginPath();
      ctx.arc(x, y, 20, 0, Math.PI * 2);
      ctx.fill();
      // Arms
      ctx.fillRect(x - 30, y - 5, 60, 3);
    }
  }

  handleInput(
    isPressed: (key: string) => boolean,
    clicked: boolean = false,
    mousePos: Vec2 = vec2(0, 0),
  ): string | null {
    if (isPressed('ArrowUp') || isPressed('KeyW')) {
      this.selectedOption = (this.selectedOption - 1 + this.options.length) % this.options.length;
    }
    if (isPressed('ArrowDown') || isPressed('KeyS')) {
      this.selectedOption = (this.selectedOption + 1) % this.options.length;
    }
    if (isPressed('Enter') || isPressed('Space')) {
      if (this.selectedOption === 0) return 'start';
      if (this.selectedOption === 1) return 'multiplayer';
      if (this.selectedOption === 2) return 'audio';
    }

    // Tap / click directly on an option
    if (clicked) {
      const startY = 400;
      const spacing = 50;
      for (let i = 0; i < this.options.length; i++) {
        const y = startY + i * spacing;
        if (mousePos.y >= y - 20 && mousePos.y <= y + 20) {
          this.selectedOption = i;
          if (this.selectedOption === 0) return 'start';
          if (this.selectedOption === 1) return 'multiplayer';
          if (this.selectedOption === 2) return 'audio';
        }
      }
    }
    return null;
  }
}