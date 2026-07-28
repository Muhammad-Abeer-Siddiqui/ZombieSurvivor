import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';
import { SaveManager, SaveData } from '../systems/SaveManager';

export class MainMenu {
  selectedOption: number = 0;
  get options(): string[] {
    return SaveManager.hasSave() ? ['Continue', 'Reset Progress'] : ['Start Game'];
  }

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

    // Saved progress info
    const saveData = SaveManager.load();
    if (saveData) {
      ctx.fillStyle = '#ffd54f';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`Saved Progress — Wave: ${saveData.highestWave}  Kills: ${saveData.totalKills}  Money: $${saveData.money}`, CANVAS_WIDTH / 2, 315);
    }

    // Menu options
    const startY = 400;
    const spacing = 50;

    const opts = this.options;
    for (let i = 0; i < opts.length; i++) {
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
      ctx.fillText(isSelected ? `> ${opts[i]} <` : opts[i], CANVAS_WIDTH / 2, y);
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

  handleInput(isPressed: (key: string) => boolean): string | null {
    if (isPressed('ArrowUp') || isPressed('KeyW')) {
      this.selectedOption = (this.selectedOption - 1 + this.options.length) % this.options.length;
    }
    if (isPressed('ArrowDown') || isPressed('KeyS')) {
      this.selectedOption = (this.selectedOption + 1) % this.options.length;
    }
    if (isPressed('Enter') || isPressed('Space')) {
      if (this.options[this.selectedOption] === 'Continue' || this.options[this.selectedOption] === 'Start Game') {
        return 'start';
      }
      if (this.options[this.selectedOption] === 'Reset Progress') {
        return 'reset';
      }
    }
    return null;
  }
}