/**
 * Everything a match looks like to a player. The host's GameSimulation writes
 * it; the other players rebuild it from snapshots (see snapshot.ts). It also
 * holds what another player needs to take the match over if the host leaves.
 */
export type RoomStatus = 'waiting' | 'playing' | 'gameover';

export class PlayerSchema {
  /** Join order. The lowest one still present becomes host if the host leaves. */
  order = 0;
  x = 0;
  y = 0;
  angle = 0;
  health = 100;
  maxHealth = 100;
  shield = 0;
  maxShield = 0;
  money = 0;
  moneyEarned = 0;
  kills = 0;
  wave = 1;
  name = 'Player';
  color = '#e53935';
  alive = true;
  sprintTimer = 1.5;
  scale = 1;
  weaponReloading = false;
  weaponReloadTimer = 0;
  weaponReloadDuration = 0;
  weaponName = 'Pistol';
  weaponAmmo = 0;
  weaponMaxAmmo = 0;
  weaponIndex = 0;
  /** Owned weapon IDs in slot order, comma separated (e.g. "pistol,smg") */
  weaponIds = 'pistol';
  /** Walk speed including upgrades, so prediction matches the host */
  speed = 200;
  damageBonus = 0;
  healthRegen = 0;
}

export class ZombieSchema {
  type = 'basic';
  x = 0;
  y = 0;
  angle = 0;
  health = 50;
  maxHealth = 50;
  size = 16;
  color = '#66bb6a';
  hitFlashTimer = 0;
  spawnTimer = 0;
  spawnDuration = 0.3;
}

export class CoinSchema {
  x = 0;
  y = 0;
  value = 10;
  lifetime = 15;
}

export class ProjectileSchema {
  x = 0;
  y = 0;
  velX = 0;
  velY = 0;
  ownerId = '';
  color = '#ffd54f';
  size = 4;
}

/** Spawner progress, carried along so a new host continues the same wave */
export interface SpawnProgress {
  total: number;
  spawned: number;
  active: boolean;
  cooldown: boolean;
  cooldownTimer: number;
}

export class GameRoomState {
  players = new Map<string, PlayerSchema>();
  zombies = new Map<string, ZombieSchema>();
  coins = new Map<string, CoinSchema>();
  projectiles = new Map<string, ProjectileSchema>();
  wave = 0;
  waveTimer = 0;
  mapWidth = 50;
  mapHeight = 50;
  status: RoomStatus = 'waiting';
  mapIndex = 0;
  /** Seed every player generates the same map tiles from */
  mapSeed = 0;
  /** Next entity ID, so IDs stay unique across a change of host */
  nextId = 0;
  spawn: SpawnProgress = { total: 0, spawned: 0, active: false, cooldown: true, cooldownTimer: 3 };
}
