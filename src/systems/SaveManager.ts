import { Player } from '../entities/Player';
import { WeaponId } from '../data/weapons';

export interface SaveData {
  money: number;
  totalMoneyEarned: number;
  unlockedWeapon: string | null;
  totalKills: number;
  highestWave: number;
  version: number;
}

const SAVE_KEY = 'zombieSurvivor_save';
const SAVE_VERSION = 1;

export class SaveManager {
  static save(player: Player): void {
    const secondaryWeapon = player.weapons.length > 1 ? player.weapons[1].config.id : null;

    const data: SaveData = {
      money: player.money,
      totalMoneyEarned: player.totalMoneyEarned,
      unlockedWeapon: secondaryWeapon,
      totalKills: player.kills,
      highestWave: player.wave,
      version: SAVE_VERSION,
    };

    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch {
      // localStorage might be unavailable in some environments
    }
  }

  static load(): SaveData | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as SaveData;
      if (data.version !== SAVE_VERSION) {
        this.clear();
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  static hasSave(): boolean {
    return this.load() !== null;
  }

  static clear(): void {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // ignore
    }
  }
}
