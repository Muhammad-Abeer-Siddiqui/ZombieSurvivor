export interface WeaponConfig {
  id: string;
  name: string;
  damage: number;
  fireRate: number;
  speed: number;
  spread: number;
  pellets: number;
  range: number;
  cost: number;
  color: string;
  magazineSize: number;
  reloadTime: number;
}

export const WEAPONS: Record<string, WeaponConfig> = {
  pistol: {
    id: 'pistol',
    name: 'Pistol',
    damage: 25,
    fireRate: 4,
    speed: 600,
    spread: 0.05,
    pellets: 1,
    range: 500,
    cost: 0,
    color: '#ffd54f',
    magazineSize: 12,
    reloadTime: 1.0,
  },
  shotgun: {
    id: 'shotgun',
    name: 'Shotgun',
    damage: 50,
    fireRate: 1.5,
    speed: 500,
    spread: 0.3,
    pellets: 5,
    range: 300,
    cost: 200,
    color: '#ff8a65',
    magazineSize: 6,
    reloadTime: 1.5,
  },
  smg: {
    id: 'smg',
    name: 'SMG',
    damage: 17,
    fireRate: 10,
    speed: 550,
    spread: 0.15,
    pellets: 1,
    range: 400,
    cost: 350,
    color: '#4dd0e1',
    magazineSize: 30,
    reloadTime: 1.5,
  },
  rifle: {
    id: 'rifle',
    name: 'Rifle',
    damage: 25,
    fireRate: 10,
    speed: 800,
    spread: 0.02,
    pellets: 1,
    range: 700,
    cost: 500,
    color: '#ce93d8',
    magazineSize: 20,
    reloadTime: 2.0,
  },
};

export type WeaponId = keyof typeof WEAPONS;
