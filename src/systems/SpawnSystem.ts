import { Zombie } from '../entities/Zombie';
import { ZombieConfig } from '../data/zombies';
import { TILE_SIZE } from '../utils/constants';
import { Vec2, randomRange } from '../utils/math';

interface MapBounds {
  widthTiles: number;
  heightTiles: number;
}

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

  // Initial burst — spawn first few zombies quickly
  private spawnBurstCount: number = 0;
  private burstTimer: number = 0;

  /** Map bounds in tiles */
  private mapBounds: MapBounds = { widthTiles: 60, heightTiles: 50 };

  onWaveComplete: (() => void) | null = null;
  onWaveStart: ((wave: number) => void) | null = null;

  setMapBounds(widthTiles: number, heightTiles: number): void {
    this.mapBounds = { widthTiles, heightTiles };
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

  update(dt: number, _playerX: number, _playerY: number, availableTypes: ZombieConfig[], healthMultiplier: number = 1, speedMultiplier: number = 1): Zombie[] {
    const newZombies: Zombie[] = [];

    if (this.waveCooldown) {
      this.waveCooldownTimer -= dt;
      if (this.waveCooldownTimer <= 0) {
        this.waveCooldown = false;
      }
      return [];
    }

    if (!this.waveActive) return [];

    // Burst spawn (initial quick spawns)
    if (this.spawnBurstCount > 0) {
      this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        this.burstTimer = 0.12; // 120ms between burst spawns
        this.spawnBurstCount--;
        const typeConfig = availableTypes[Math.floor(Math.random() * availableTypes.length)];
        const spawnPos = this.getSpawnPosition();
        const zombie = new Zombie(spawnPos.x, spawnPos.y, typeConfig, speedMultiplier, healthMultiplier);
        newZombies.push(zombie);
        this.zombiesSpawnedThisWave++;
      }
    } else if (this.zombiesSpawnedThisWave < this.zombiesToSpawn) {
      // Normal interval spawning
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = this.spawnInterval;

        const typeConfig = availableTypes[Math.floor(Math.random() * availableTypes.length)];
        const spawnPos = this.getSpawnPosition();
        const zombie = new Zombie(spawnPos.x, spawnPos.y, typeConfig, speedMultiplier, healthMultiplier);
        newZombies.push(zombie);
        this.zombiesSpawnedThisWave++;
      }
    }

    // Wave complete check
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

  /** Spawn zombies at map edges (within bounds) but outside a margin around the player */
  private getSpawnPosition(): Vec2 {
    const mapW = this.mapBounds.widthTiles * TILE_SIZE;
    const mapH = this.mapBounds.heightTiles * TILE_SIZE;
    const margin = 3 * TILE_SIZE; // stay this far from map edges

    // Spawn along a random edge of the map
    const edge = Math.floor(Math.random() * 4);
    switch (edge) {
      case 0: // Top
        return {
          x: randomRange(margin, mapW - margin),
          y: margin,
        };
      case 1: // Right
        return {
          x: mapW - margin,
          y: randomRange(margin, mapH - margin),
        };
      case 2: // Bottom
        return {
          x: randomRange(margin, mapW - margin),
          y: mapH - margin,
        };
      case 3: // Left
        return {
          x: margin,
          y: randomRange(margin, mapH - margin),
        };
      default:
        return { x: margin + TILE_SIZE, y: margin + TILE_SIZE };
    }
  }
}
