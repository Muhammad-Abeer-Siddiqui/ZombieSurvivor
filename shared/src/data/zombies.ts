export interface ZombieConfig {
  id: string;
  name: string;
  speed: number;
  health: number;
  damage: number;
  size: number;
  color: string;
  moneyValue: number;
  unlockWave: number;
}

export const ZOMBIE_TYPES: Record<string, ZombieConfig> = {
  basic: {
    id: 'basic',
    name: 'Zombie',
    speed: 80,
    health: 50,
    damage: 10,
    size: 14,
    color: '#66bb6a',
    moneyValue: 10,
    unlockWave: 1,
  },
  runner: {
    id: 'runner',
    name: 'Runner',
    speed: 150,
    health: 30,
    damage: 8,
    size: 12,
    color: '#ffa726',
    moneyValue: 15,
    unlockWave: 3,
  },
  tank: {
    id: 'tank',
    name: 'Tank',
    speed: 50,
    health: 200,
    damage: 20,
    size: 20,
    color: '#ef5350',
    moneyValue: 25,
    unlockWave: 6,
  },
};

export type ZombieId = keyof typeof ZOMBIE_TYPES;
