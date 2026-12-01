import { Zombie } from '../entities/Zombie';
import { ZombieConfig } from '../data/zombies';
import { TILE_SIZE } from '../utils/constants';
import { Vec2, randomRange, distance } from '../utils/math';
import { AABB, CollisionSystem } from './CollisionSystem';

/** The slice of a wave config the spawner needs. WaveConfig satisfies it. */
export interface SpawnWaveConfig {
  availableTypes: ZombieConfig[];
  /** Optional weights parallel to availableTypes (weighted composition). */
  typeWeights?: number[];
  healthMultiplier: number;
  speedMultiplier: number;
  damageMultiplier?: number;
  /** Cap on simultaneously alive zombies for this wave. */
  maxAlive?: number;
}

/** Zombies need this much clear space around a spawn point (largest is 20). */
const SPAWN_CLEARANCE = 22;
/** Never spawn this close to a player (10 tiles). */
const MIN_PLAYER_DISTANCE = TILE_SIZE * 10;

export class SpawnSystem {
  private activeZombies: Zombie[] = [];
  waveNumber: number = 0;
  zombiesSpawnedThisWave: number = 0;
  zombiesToSpawn: number = 0;
  spawnInterval: number = 1.5;
  private spawnTimer: number = 0;
  waveActive: boolean = false;
  waveCooldown: boolean = true;
  waveCooldownTimer: number = 3;

  private spawnBurstCount: number = 0;
  private burstTimer: number = 0;
  /** Walls of the current map, used to avoid spawning inside geometry. */
  private walls: AABB[] = [];

  private mapWidthTiles: number = 60;
  private mapHeightTiles: number = 50;

  onWaveComplete: (() => void) | null = null;
  onWaveStart: ((wave: number) => void) | null = null;

  setMapBounds(widthTiles: number, heightTiles: number): void {
    this.mapWidthTiles = widthTiles;
    this.mapHeightTiles = heightTiles;
  }

  /** Give the spawner the map's solid geometry so nothing spawns inside a wall. */
  setWalls(walls: AABB[]): void {
    this.walls = walls;
  }

  reset(): void {
    this.activeZombies = [];
    this.waveNumber = 0;
    this.zombiesSpawnedThisWave = 0;
    this.zombiesToSpawn = 0;
    this.spawnTimer = 0;
    this.waveActive = false;
    this.waveCooldown = true;
    this.waveCooldownTimer = 3;
    this.spawnBurstCount = 0;
    this.burstTimer = 0;
  }

  startNextWave(totalToSpawn: number): void {
    this.waveNumber++;
    this.zombiesToSpawn = totalToSpawn;
    this.zombiesSpawnedThisWave = 0;
    this.waveActive = true;
    this.spawnTimer = 0;
    // A short opening trickle so a new wave doesn't arrive as a wall of bodies.
    this.spawnBurstCount = Math.min(3, totalToSpawn);
    this.burstTimer = 0;
    if (this.onWaveStart) {
      this.onWaveStart(this.waveNumber);
    }
  }

  /** Accepts array of player positions for multiplayer */
  update(
    dt: number,
    playerPositions: Vec2[],
    wave: SpawnWaveConfig,
  ): Zombie[] {
    const newZombies: Zombie[] = [];

    if (this.waveCooldown) {
      this.waveCooldownTimer -= dt;
      if (this.waveCooldownTimer <= 0) {
        this.waveCooldown = false;
      }
      return [];
    }

    if (!this.waveActive) return [];

    const maxAlive = wave.maxAlive ?? Infinity;
    const aliveNow = this.countAlive();
    const maySpawn = this.zombiesSpawnedThisWave < this.zombiesToSpawn && aliveNow < maxAlive;

    if (maySpawn) {
      if (this.spawnBurstCount > 0) {
        this.burstTimer -= dt;
        if (this.burstTimer <= 0) {
          this.burstTimer = 0.12;
          this.spawnBurstCount--;
          this.spawnOne(wave, playerPositions, newZombies);
        }
      } else {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnTimer = this.spawnInterval;
          this.spawnOne(wave, playerPositions, newZombies);
        }
      }
    }

    // Wave is done once everything has spawned and the field is clear.
    // (newZombies aren't visible to countAlive() until the caller stores them.)
    const aliveAfterSpawn = this.countAlive() + newZombies.length;
    if (this.zombiesSpawnedThisWave >= this.zombiesToSpawn && aliveAfterSpawn === 0) {
      this.waveActive = false;
      if (this.onWaveComplete) {
        this.onWaveComplete();
      }
    }

    return newZombies;
  }

  registerZombies(zombies: Zombie[]): void {
    this.activeZombies = zombies;
  }

  /** Count alive zombies without allocating a filtered array every frame. */
  private countAlive(): number {
    let n = 0;
    for (let i = 0; i < this.activeZombies.length; i++) {
      if (this.activeZombies[i].alive) n++;
    }
    return n;
  }

  private spawnOne(wave: SpawnWaveConfig, players: Vec2[], out: Zombie[]): void {
    const typeConfig = this.pickType(wave);
    const pos = this.getSpawnPosition(players);
    out.push(new Zombie(
      pos.x,
      pos.y,
      typeConfig,
      wave.speedMultiplier,
      wave.healthMultiplier,
      wave.damageMultiplier ?? 1,
    ));
    this.zombiesSpawnedThisWave++;
  }

  /** Weighted random type pick (falls back to uniform if no weights given). */
  private pickType(wave: SpawnWaveConfig): ZombieConfig {
    const types = wave.availableTypes;
    const weights = wave.typeWeights;
    if (!weights || weights.length !== types.length) {
      return types[Math.floor(Math.random() * types.length)];
    }
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    let roll = Math.random() * total;
    for (let i = 0; i < types.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return types[i];
    }
    return types[types.length - 1];
  }

  /** True if a zombie spawned at this point would overlap a wall or leave the map. */
  private isBlocked(pos: Vec2): boolean {
    const mapW = this.mapWidthTiles * TILE_SIZE;
    const mapH = this.mapHeightTiles * TILE_SIZE;
    if (pos.x < SPAWN_CLEARANCE || pos.y < SPAWN_CLEARANCE) return true;
    if (pos.x > mapW - SPAWN_CLEARANCE || pos.y > mapH - SPAWN_CLEARANCE) return true;
    for (let i = 0; i < this.walls.length; i++) {
      if (CollisionSystem.circleVsAABB(pos.x, pos.y, SPAWN_CLEARANCE, this.walls[i])) return true;
    }
    return false;
  }

  private randomEdgePoint(): Vec2 {
    const mapW = this.mapWidthTiles * TILE_SIZE;
    const mapH = this.mapHeightTiles * TILE_SIZE;
    const margin = 3 * TILE_SIZE;
    switch (Math.floor(Math.random() * 4)) {
      case 0: return { x: randomRange(margin, mapW - margin), y: margin };
      case 1: return { x: mapW - margin, y: randomRange(margin, mapH - margin) };
      case 2: return { x: randomRange(margin, mapW - margin), y: mapH - margin };
      default: return { x: margin, y: randomRange(margin, mapH - margin) };
    }
  }

  private closestPlayerDistance(pos: Vec2, players: Vec2[]): number {
    let closest = Infinity;
    for (let i = 0; i < players.length; i++) {
      const d = distance(pos, players[i]);
      if (d < closest) closest = d;
    }
    return closest;
  }

  /**
   * Spawn on the map edges, never inside a wall and never within 10 tiles of a
   * player. If every candidate is bad (tiny/crowded map), take the roomiest
   * candidate and walk it inward until it is clear.
   */
  private getSpawnPosition(players: Vec2[]): Vec2 {
    let best: Vec2 | null = null;
    let bestDistance = -Infinity;

    for (let attempt = 0; attempt < 24; attempt++) {
      const pos = this.randomEdgePoint();
      const playerDistance = this.closestPlayerDistance(pos, players);
      if (playerDistance > bestDistance) {
        bestDistance = playerDistance;
        best = pos;
      }
      if (playerDistance >= MIN_PLAYER_DISTANCE && !this.isBlocked(pos)) {
        return pos;
      }
    }

    let pos = best ?? this.randomEdgePoint();
    const centerX = (this.mapWidthTiles * TILE_SIZE) / 2;
    const centerY = (this.mapHeightTiles * TILE_SIZE) / 2;
    const stepX = Math.sign(centerX - pos.x) * TILE_SIZE;
    const stepY = Math.sign(centerY - pos.y) * TILE_SIZE;
    for (let i = 0; i < 8; i++) {
      if (!this.isBlocked(pos)) return pos;
      pos = { x: pos.x + stepX, y: pos.y + stepY };
    }
    return pos;
  }
}
