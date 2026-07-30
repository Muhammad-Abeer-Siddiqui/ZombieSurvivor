import { Zombie } from '../entities/Zombie';
import { ZombieConfig } from '../data/zombies';
import { TILE_SIZE } from '../utils/constants';
import { Vec2, randomRange, distance } from '../utils/math';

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

  private mapWidthTiles: number = 60;
  private mapHeightTiles: number = 50;

  onWaveComplete: (() => void) | null = null;
  onWaveStart: ((wave: number) => void) | null = null;

  setMapBounds(widthTiles: number, heightTiles: number): void {
    this.mapWidthTiles = widthTiles;
    this.mapHeightTiles = heightTiles;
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
    availableTypes: ZombieConfig[],
    healthMultiplier: number = 1,
    speedMultiplier: number = 1,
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

    const spawnPos = () => this.getSpawnPosition(playerPositions);

    if (this.spawnBurstCount > 0) {
      this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        this.burstTimer = 0.12;
        this.spawnBurstCount--;
        const typeConfig = availableTypes[Math.floor(Math.random() * availableTypes.length)];
        const pos = spawnPos();
        const zombie = new Zombie(pos.x, pos.y, typeConfig, speedMultiplier, healthMultiplier);
        newZombies.push(zombie);
        this.zombiesSpawnedThisWave++;
      }
    } else if (this.zombiesSpawnedThisWave < this.zombiesToSpawn) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = this.spawnInterval;
        const typeConfig = availableTypes[Math.floor(Math.random() * availableTypes.length)];
        const pos = spawnPos();
        const zombie = new Zombie(pos.x, pos.y, typeConfig, speedMultiplier, healthMultiplier);
        newZombies.push(zombie);
        this.zombiesSpawnedThisWave++;
      }
    }

    if (
      this.waveActive &&
      this.zombiesSpawnedThisWave >= this.zombiesToSpawn &&
      this.activeZombies.filter(z => z.alive).length === 0
    ) {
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

  /** Spawn zombies at map edges, away from any player */
  private getSpawnPosition(playerPositions: Vec2[]): Vec2 {
    const mapW = this.mapWidthTiles * TILE_SIZE;
    const mapH = this.mapHeightTiles * TILE_SIZE;
    const margin = 3 * TILE_SIZE;
    const minDist = TILE_SIZE * 10; // 10 tiles from any player

    // Try up to 20 times to find a valid spawn point
    for (let attempt = 0; attempt < 20; attempt++) {
      const edge = Math.floor(Math.random() * 4);
      let pos: Vec2;
      switch (edge) {
        case 0: pos = { x: randomRange(margin, mapW - margin), y: margin }; break;
        case 1: pos = { x: mapW - margin, y: randomRange(margin, mapH - margin) }; break;
        case 2: pos = { x: randomRange(margin, mapW - margin), y: mapH - margin }; break;
        default: pos = { x: margin, y: randomRange(margin, mapH - margin) }; break;
      }

      // Check distance from all players
      const tooClose = playerPositions.some(p => distance(pos, p) < minDist);
      if (!tooClose) return pos;
    }

    // Fallback: return a random edge position (last resort)
    const edge = Math.floor(Math.random() * 4);
    switch (edge) {
      case 0: return { x: randomRange(margin, mapW - margin), y: margin };
      case 1: return { x: mapW - margin, y: randomRange(margin, mapH - margin) };
      case 2: return { x: randomRange(margin, mapW - margin), y: mapH - margin };
      default: return { x: margin, y: randomRange(margin, mapH - margin) };
    }
  }
}
