import { Player, Vec2, vec2 } from '@zombie-survivor/shared';
import { WEAPONS, WeaponId } from '@zombie-survivor/shared';
import { CANVAS_WIDTH, CANVAS_HEIGHT, COLORS } from '../utils/constants';
import {
  SPEED_BOOST_COST,
  SPEED_BOOST_AMOUNT,
  DAMAGE_BOOST_COST,
  DAMAGE_BOOST_AMOUNT,
  MAX_HEALTH_BOOST_COST,
  MAX_HEALTH_BOOST_AMOUNT,
  HEALTH_REGEN_COST,
  HEALTH_REGEN_AMOUNT,
  SHIELD_COST,
  SHIELD_AMOUNT,
  PLAYER_MAX_HEALTH,
  GRENADE_PRICE,
  GRENADE_MAX_INVENTORY,
} from '../utils/constants';

interface ShopItem {
  id: string;
  name: string;
  description: string;
  cost: number;
  /** `consumable` items are bought repeatedly and stack (grenades). */
  type: 'weapon' | 'upgrade' | 'consumable';
  action: (player: Player) => boolean;
}

/**
 * Result of one input pass. `failed` means the player tried to buy something
 * the shop refused (no money, already owned) — used for the error cue, and
 * deliberately distinct from a plain click that changed nothing.
 */
export interface ShopResult {
  purchased: boolean;
  closed: boolean;
  failed: boolean;
  itemId?: string;
  itemType?: 'weapon' | 'upgrade' | 'consumable';
}

export class Shop {
  items: ShopItem[] = [];
  selectedIndex: number = 0;
  active: boolean = false;

  /** When set, overrides direct item.action for multiplayer purchase flow */
  onPurchaseItem: ((itemId: string) => void) | null = null;
  /**
   * Grenades are single-player only for now (no network sync yet), so the
   * multiplayer shop rebuilds its list with this off to keep the row hidden.
   */
  grenadesAllowed: boolean = true;

  constructor() {
    this.buildItems();
  }

  public buildItems(): void {
    this.items = [];

    // Weapons
    for (const [id, config] of Object.entries(WEAPONS)) {
      if (config.cost > 0) {
        this.items.push({
          id,
          name: config.name,
          description: `DMG:${config.damage} ROF:${config.fireRate}/s`,
          cost: config.cost,
          type: 'weapon',
          action: (player: Player) => {
            if (player.money >= config.cost) {
              const added = player.addWeapon(id as WeaponId);
              if (added) {
                player.money -= config.cost;
                return true;
              }
            }
            return false;
          },
        });
      }
    }

    // Consumable — stacks up to GRENADE_MAX_INVENTORY
    if (this.grenadesAllowed) {
      this.items.push({
        id: 'grenade',
        name: 'Grenade',
        description: 'Blast radius 150 · hold G to throw',
        cost: GRENADE_PRICE,
        type: 'consumable',
        action: (player: Player) => {
          if (player.grenades >= GRENADE_MAX_INVENTORY) return false;
          if (player.money < GRENADE_PRICE) return false;
          player.money -= GRENADE_PRICE;
          player.grenades += 1;
          return true;
        },
      });
    }

    // Upgrades
    this.items.push({
      id: 'speed_boost',
      name: 'Speed Boost',
      description: `+${SPEED_BOOST_AMOUNT} movement speed`,
      cost: SPEED_BOOST_COST,
      type: 'upgrade',
      action: (player: Player) => {
        if (player.money >= SPEED_BOOST_COST) {
          player.speedBonus += SPEED_BOOST_AMOUNT;
          player.money -= SPEED_BOOST_COST;
          return true;
        }
        return false;
      },
    });

    this.items.push({
      id: 'damage_boost',
      name: 'Damage Boost',
      description: `+${Math.round(DAMAGE_BOOST_AMOUNT * 100)}% damage`,
      cost: DAMAGE_BOOST_COST,
      type: 'upgrade',
      action: (player: Player) => {
        if (player.money >= DAMAGE_BOOST_COST) {
          player.damageBonus += DAMAGE_BOOST_AMOUNT;
          player.money -= DAMAGE_BOOST_COST;
          return true;
        }
        return false;
      },
    });

    this.items.push({
      id: 'max_health',
      name: 'Max Health Up',
      description: `+${MAX_HEALTH_BOOST_AMOUNT} max HP (heals fully)`,
      cost: MAX_HEALTH_BOOST_COST,
      type: 'upgrade',
      action: (player: Player) => {
        if (player.money >= MAX_HEALTH_BOOST_COST) {
          player.maxHealth += MAX_HEALTH_BOOST_AMOUNT;
          player.health = player.maxHealth;
          player.money -= MAX_HEALTH_BOOST_COST;
          return true;
        }
        return false;
      },
    });

    this.items.push({
      id: 'health_regen',
      name: 'Health Regen',
      description: `+${HEALTH_REGEN_AMOUNT} HP/sec`,
      cost: HEALTH_REGEN_COST,
      type: 'upgrade',
      action: (player: Player) => {
        if (player.money >= HEALTH_REGEN_COST) {
          player.healthRegen += HEALTH_REGEN_AMOUNT;
          player.money -= HEALTH_REGEN_COST;
          return true;
        }
        return false;
      },
    });

    this.items.push({
      id: 'shield',
      name: 'Shield',
      description: `+${SHIELD_AMOUNT} shield HP`,
      cost: SHIELD_COST,
      type: 'upgrade',
      action: (player: Player) => {
        if (player.money >= SHIELD_COST) {
          player.shield += SHIELD_AMOUNT;
          player.maxShield += SHIELD_AMOUNT;
          player.money -= SHIELD_COST;
          return true;
        }
        return false;
      },
    });
  }

  draw(ctx: CanvasRenderingContext2D, player: Player, canAfford: (cost: number) => boolean): void {
    const panelW = 500;
    const panelH = 520;
    const px = CANVAS_WIDTH / 2 - panelW / 2;
    const py = CANVAS_HEIGHT / 2 - panelH / 2;

    // Semi-transparent overlay
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Panel background
    ctx.fillStyle = COLORS.uiPanel;
    ctx.fillRect(px, py, panelW, panelH);
    ctx.strokeStyle = COLORS.uiBorder;
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, panelW, panelH);

    // Title
    ctx.fillStyle = COLORS.uiAccent;
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SHOP', CANVAS_WIDTH / 2, py + 35);

    // Money
    ctx.fillStyle = COLORS.uiMoney;
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`$ ${player.money}`, CANVAS_WIDTH / 2, py + 60);

    // Items
    const startY = py + 80;
    const itemH = 45;

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      const iy = startY + i * itemH;
      const isSelected = i === this.selectedIndex;

      // Background highlight
      if (isSelected) {
        ctx.fillStyle = 'rgba(255,255,255,0.1)';
        ctx.fillRect(px + 20, iy, panelW - 40, itemH - 5);
      }

      // Item name
      ctx.fillStyle = isSelected ? COLORS.uiAccent : COLORS.uiText;
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${item.name}`, px + 30, iy + 18);

      // Description
      ctx.fillStyle = '#999';
      ctx.font = '11px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(item.description, px + 30, iy + 35);

      // Cost / Owned
      ctx.textAlign = 'right';

      if (item.type === 'weapon') {
        const owned = player.weapons.some(w => w.config.id === item.id);
        if (owned) {
          ctx.fillStyle = '#4caf50';
          ctx.font = 'bold 12px monospace';
          ctx.fillText('OWNED', px + panelW - 30, iy + 20);
        } else if (canAfford(item.cost)) {
          ctx.fillStyle = COLORS.uiMoney;
          ctx.font = 'bold 13px monospace';
          ctx.fillText(`$${item.cost}`, px + panelW - 30, iy + 20);
        } else {
          ctx.fillStyle = '#666';
          ctx.font = '13px monospace';
          ctx.fillText(`$${item.cost}`, px + panelW - 30, iy + 20);
        }
      } else if (item.type === 'consumable') {
        const full = player.grenades >= GRENADE_MAX_INVENTORY;
        ctx.fillStyle = full ? '#4caf50' : canAfford(item.cost) ? COLORS.uiMoney : '#666';
        ctx.font = 'bold 13px monospace';
        ctx.fillText(`${player.grenades}/${GRENADE_MAX_INVENTORY}  $${item.cost}`, px + panelW - 30, iy + 20);
      } else {
        if (canAfford(item.cost)) {
          ctx.fillStyle = COLORS.uiMoney;
          ctx.font = 'bold 13px monospace';
          ctx.fillText(`$${item.cost}`, px + panelW - 30, iy + 20);
        } else {
          ctx.fillStyle = '#666';
          ctx.font = '13px monospace';
          ctx.fillText(`$${item.cost}`, px + panelW - 30, iy + 20);
        }
      }
    }

    // Controls hint
    ctx.fillStyle = '#666';
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('↑↓ Navigate  |  ENTER Buy  |  B / ESC Close', CANVAS_WIDTH / 2, py + panelH - 15);
  }

  handleInput(
    isPressed: (key: string) => boolean,
    player: Player,
    clicked: boolean = false,
    mousePos: Vec2 = vec2(0, 0),
  ): ShopResult {
    if (isPressed('ArrowUp') || isPressed('KeyW')) {
      this.selectedIndex = Math.max(0, this.selectedIndex - 1);
    }
    if (isPressed('ArrowDown') || isPressed('KeyS')) {
      this.selectedIndex = Math.min(this.items.length - 1, this.selectedIndex + 1);
    }

    if (isPressed('Enter') || isPressed('Space')) {
      const item = this.items[this.selectedIndex];
      // Multiplayer: send purchase request to server (confirmed later by it)
      if (this.onPurchaseItem) {
        this.onPurchaseItem(item.id);
        return { purchased: true, closed: false, failed: false, itemId: item.id, itemType: item.type };
      }
      // Singleplayer: purchase directly
      if (item.action(player)) {
        return { purchased: true, closed: false, failed: false, itemId: item.id, itemType: item.type };
      }
      return { purchased: false, closed: false, failed: true, itemId: item.id, itemType: item.type };
    }

    if (isPressed('Escape') || isPressed('KeyB')) {
      this.active = false;
      return { purchased: false, closed: true, failed: false };
    }

    // Tap / click on an item row (buy) or the panel footer (close)
    if (clicked) {
      const panelW = 500;
      const panelH = 520;
      const px = CANVAS_WIDTH / 2 - panelW / 2;
      const py = CANVAS_HEIGHT / 2 - panelH / 2;

      // Close footer — bottom strip of the panel
      if (mousePos.x >= px && mousePos.x <= px + panelW &&
          mousePos.y >= py + panelH - 35 && mousePos.y <= py + panelH) {
        this.active = false;
        return { purchased: false, closed: true, failed: false };
      }

      // Item rows (mirror draw(): startY = py + 80, itemH = 45)
      const startY = py + 80;
      const itemH = 45;
      for (let i = 0; i < this.items.length; i++) {
        const iy = startY + i * itemH;
        if (mousePos.x >= px + 20 && mousePos.x <= px + panelW - 20 &&
            mousePos.y >= iy && mousePos.y <= iy + itemH - 5) {
          this.selectedIndex = i;
          const item = this.items[i];
          if (this.onPurchaseItem) {
            this.onPurchaseItem(item.id);
            return { purchased: true, closed: false, failed: false, itemId: item.id, itemType: item.type };
          }
          if (item.action(player)) {
            return { purchased: true, closed: false, failed: false, itemId: item.id, itemType: item.type };
          }
          return { purchased: false, closed: false, failed: true, itemId: item.id, itemType: item.type };
        }
      }
    }

    return { purchased: false, closed: false, failed: false };
  }

  canAfford(cost: number, player: Player): boolean {
    return player.money >= cost;
  }
}