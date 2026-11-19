import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';
import { MAPS, MapConfig, Vec2, vec2 } from '@zombie-survivor/shared';

export class MapSelect {
  selectedIndex: number = 0;

  draw(ctx: CanvasRenderingContext2D): void {
    // Overlay
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Title
    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 32px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SELECT MAP', CANVAS_WIDTH / 2, 100);

    // Map cards
    const cardW = 200;
    const cardH = 160;
    const spacing = 30;
    const totalW = MAPS.length * cardW + (MAPS.length - 1) * spacing;
    const startX = CANVAS_WIDTH / 2 - totalW / 2;
    const startY = 180;

    for (let i = 0; i < MAPS.length; i++) {
      const map = MAPS[i];
      const cx = startX + i * (cardW + spacing);
      const isSelected = i === this.selectedIndex;

      // Card background
      ctx.fillStyle = isSelected ? '#333355' : '#222233';
      ctx.fillRect(cx, startY, cardW, cardH);
      ctx.strokeStyle = isSelected ? COLORS.uiAccent : COLORS.uiBorder;
      ctx.lineWidth = isSelected ? 3 : 1;
      ctx.strokeRect(cx, startY, cardW, cardH);

      // Mini-map preview
      this.drawMiniMap(ctx, cx + 20, startY + 20, cardW - 40, 80, map);

      // Map name
      ctx.fillStyle = isSelected ? COLORS.uiAccent : COLORS.uiText;
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(map.name, cx + cardW / 2, startY + cardH - 15);
    }

    // Controls
    ctx.fillStyle = '#666';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('← → Navigate  |  ENTER Select  |  ESC Back', CANVAS_WIDTH / 2, startY + cardH + 60);
  }

  private drawMiniMap(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    map: MapConfig,
  ): void {
    const tileW = w / map.width;
    const tileH = h / map.height;

    // Background
    ctx.fillStyle = map.floorColor;
    ctx.fillRect(x, y, w, h);

    // Walls
    ctx.fillStyle = map.wallColor;
    for (let ty = 0; ty < map.tiles.length; ty++) {
      for (let tx = 0; tx < map.tiles[ty].length; tx++) {
        if (map.tiles[ty][tx] !== 0) {
          ctx.fillRect(x + tx * tileW, y + ty * tileH, Math.ceil(tileW), Math.ceil(tileH));
        }
      }
    }
  }

  handleInput(
    isPressed: (key: string) => boolean,
    clicked: boolean = false,
    mousePos: Vec2 = vec2(0, 0),
  ): MapConfig | null {
    if (isPressed('ArrowLeft') || isPressed('KeyA')) {
      this.selectedIndex = (this.selectedIndex - 1 + MAPS.length) % MAPS.length;
    }
    if (isPressed('ArrowRight') || isPressed('KeyD')) {
      this.selectedIndex = (this.selectedIndex + 1) % MAPS.length;
    }
    if (isPressed('Enter') || isPressed('Space')) {
      return MAPS[this.selectedIndex];
    }

    // Tap / click a map card directly
    if (clicked) {
      const cardW = 200;
      const cardH = 160;
      const spacing = 30;
      const totalW = MAPS.length * cardW + (MAPS.length - 1) * spacing;
      const startX = CANVAS_WIDTH / 2 - totalW / 2;
      const startY = 180;
      for (let i = 0; i < MAPS.length; i++) {
        const cx = startX + i * (cardW + spacing);
        if (mousePos.x >= cx && mousePos.x <= cx + cardW &&
            mousePos.y >= startY && mousePos.y <= startY + cardH) {
          this.selectedIndex = i;
          return MAPS[i];
        }
      }
    }
    return null;
  }

  reset(): void {
    this.selectedIndex = 0;
  }
}