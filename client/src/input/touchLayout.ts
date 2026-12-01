import { CANVAS_WIDTH, CANVAS_HEIGHT } from '../utils/constants';

/**
 * On-screen touch button definitions, in canvas-logical coordinates.
 * This is the single source of truth shared by:
 *  - Input.ts (hit-testing touches against button rects)
 *  - TouchUI.ts (drawing the buttons)
 *
 * Buttons are only hit-tested/rendered when the game enables them via
 * Input.setTouchButtons() — see Game.updateTouchContext().
 */
export interface TouchButton {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** tap = fires once on press; hold = stays active while finger is down */
  type: 'tap' | 'hold';
}

export const TOUCH_BUTTONS: TouchButton[] = [
  // In-game. Sized generously — the 1024x768 canvas is scaled ~0.4-0.5 on a
  // phone, so these land at comfortable finger-sized targets.
  { id: 'sprint', label: 'SPRINT', x: 20, y: CANVAS_HEIGHT - 130, w: 170, h: 80, type: 'hold' },
  { id: 'reload', label: 'RELOAD', x: CANVAS_WIDTH - 290, y: CANVAS_HEIGHT - 130, w: 170, h: 80, type: 'tap' },
  { id: 'weapon', label: 'GUN', x: CANVAS_WIDTH - 290, y: CANVAS_HEIGHT - 215, w: 170, h: 70, type: 'tap' },
  { id: 'shop', label: 'SHOP', x: CANVAS_WIDTH - 470, y: CANVAS_HEIGHT - 130, w: 150, h: 80, type: 'tap' },
  { id: 'pause', label: 'II', x: CANVAS_WIDTH - 80, y: 16, w: 60, h: 60, type: 'tap' },

  // Pause overlay (below the "PAUSED" title at y≈280; desktop hint text is
  // hidden on touch devices so these never collide with it). Rows match the
  // clickable desktop buttons in Game.drawPauseOverlay().
  { id: 'resume', label: 'RESUME', x: CANVAS_WIDTH / 2 - 150, y: 330, w: 300, h: 52, type: 'tap' },
  { id: 'audio', label: 'AUDIO SETTINGS', x: CANVAS_WIDTH / 2 - 150, y: 396, w: 300, h: 52, type: 'tap' },
  { id: 'quit', label: 'QUIT TO MENU', x: CANVAS_WIDTH / 2 - 150, y: 462, w: 300, h: 52, type: 'tap' },
];

export function getTouchButton(id: string): TouchButton | undefined {
  return TOUCH_BUTTONS.find(b => b.id === id);
}

/** True if a point (canvas coords) is inside a button rect (with a little
 *  finger-friendliness padding so near-misses still count) */
export function pointInButton(x: number, y: number, btn: TouchButton): boolean {
  const PAD = 8;
  return x >= btn.x - PAD && x <= btn.x + btn.w + PAD &&
         y >= btn.y - PAD && y <= btn.y + btn.h + PAD;
}

/** Gameplay button ids shown while playing (shop takes over the lower-right area) */
export const GAME_BUTTONS = ['sprint', 'reload', 'weapon', 'shop', 'pause'];
export const SHOP_BUTTONS = ['shop', 'pause'];
export const PAUSE_BUTTONS = ['resume', 'audio', 'quit'];
