import { Schema, MapSchema, type } from '@colyseus/schema';

export class PlayerState extends Schema {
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
  @type('boolean') alive: boolean = true;
  @type('number') sprintTimer: number = 1.5;
  @type('number') scale: number = 1;
}

export class ZombieState extends Schema {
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

export class CoinState extends Schema {
  @type('number') x: number = 0;
  @type('number') y: number = 0;
  @type('number') value: number = 10;
  @type('boolean') alive: boolean = true;
}

export class ProjectileState extends Schema {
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
  @type({ map: PlayerState }) players = new MapSchema<PlayerState>();
  @type({ map: ZombieState }) zombies = new MapSchema<ZombieState>();
  @type({ map: CoinState }) coins = new MapSchema<CoinState>();
  @type({ map: ProjectileState }) projectiles = new MapSchema<ProjectileState>();
  @type('number') wave: number = 1;
  @type('number') waveTimer: number = 10;
  @type('number') mapWidth: number = 50;
  @type('number') mapHeight: number = 50;
  @type('string') status: string = 'waiting';
}
