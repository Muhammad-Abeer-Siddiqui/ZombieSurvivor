import { Game } from './Game';
import { CANVAS_WIDTH, CANVAS_HEIGHT } from './utils/constants';

function main() {
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  document.body.appendChild(canvas);

  // Scale canvas to fit viewport while maintaining aspect ratio
  function resizeCanvas() {
    const scaleX = window.innerWidth / CANVAS_WIDTH;
    const scaleY = window.innerHeight / CANVAS_HEIGHT;
    const scale = Math.min(scaleX, scaleY);
    canvas.style.width = `${CANVAS_WIDTH * scale}px`;
    canvas.style.height = `${CANVAS_HEIGHT * scale}px`;
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // Disable image smoothing for pixel-art look
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const game = new Game(canvas);
  game.start();
}

// Wait for DOM to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', main);
} else {
  main();
}
