import { Schema, MapSchema, type } from '@colyseus/schema';

export class PlayerSchema extends Schema {
  @type('number') x: number = 0;
  @type('number') y: number = 0;
  @type('number') angle: number = 0;
  @type('number') health: number = 100;
  @type('number') maxHealth: number = 100;
  @type('number') shield: number = 0;
  @type('number') maxShield: number = 0;
  @type('number') money: number = 0;
  @type('number') kills: number = 0;
  @type('number') wave: number = 1;
  @type('string') name: string = 'Player';
  @type('string') color: string = '#e53935';
  @type('boolean') alive: boolean = true;
  @type('number') sprintTimer: number = 1.5;
  @type('number') scale: number = 1;
  @type('boolean') weaponReloading: boolean = false;
  @type('number') weaponReloadTimer: number = 0;
  @type('number') weaponReloadDuration: number = 0;
  @type('string') weaponName: string = 'Pistol';
  @type('number') weaponAmmo: number = 0;
  @type('number') weaponMaxAmmo: number = 0;
  @type('number') weaponCount: number = 1;
  @type('number') weaponIndex: number = 0;
  /** Owned weapon IDs in slot order, comma separated (e.g. "pistol,smg") */
  @type('string') weaponIds: string = 'pistol';
  /** Walk speed including upgrades, so client prediction matches the server */
  @type('number') speed: number = 200;
}

export class ZombieSchema extends Schema {
  @type('number') x: number = 0;
  @type('number') y: number = 0;
  @type('number') angle: number = 0;
  @type('number') health: number = 50;
  @type('number') maxHealth: number = 50;
  @type('number') speed: number = 80;
  @type('number') size: number = 16;
  @type('number') damage: number = 10;
  @type('string') color: string = '#66bb6a';
  @type('boolean') alive: boolean = true;
  @type('number') hitFlashTimer: number = 0;
  @type('number') spawnTimer: number = 0.5;
  @type('number') spawnDuration: number = 0.5;
}

export class CoinSchema extends Schema {
  @type('number') x: number = 0;
  @type('number') y: number = 0;
  @type('number') value: number = 10;
  @type('boolean') alive: boolean = true;
}

export class ProjectileSchema extends Schema {
  @type('number') x: number = 0;
  @type('number') y: number = 0;
  @type('number') velX: number = 0;
  @type('number') velY: number = 0;
  @type('number') damage: number = 20;
  @type('string') ownerId: string = '';
  @type('string') color: string = '#ffd54f';
  @type('number') size: number = 4;
}

export class GameRoomState extends Schema {
  @type({ map: PlayerSchema }) players = new MapSchema<PlayerSchema>();
  @type({ map: ZombieSchema }) zombies = new MapSchema<ZombieSchema>();
  @type({ map: CoinSchema }) coins = new MapSchema<CoinSchema>();
  @type({ map: ProjectileSchema }) projectiles = new MapSchema<ProjectileSchema>();
  @type('number') wave: number = 1;
  @type('number') waveTimer: number = 10;
  @type('number') mapWidth: number = 50;
  @type('number') mapHeight: number = 50;
  @type('string') status: string = 'waiting';
  @type('number') mapIndex: number = 0;
  @type('number') mapSeed: number = 0; // seeded RNG seed for deterministic map tiles
}
