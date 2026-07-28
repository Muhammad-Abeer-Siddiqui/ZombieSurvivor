import { ZombieConfig, ZOMBIE_TYPES } from '../data/zombies';
import { WAVE_HEALTH_SCALE, WAVE_SPEED_CAP } from '../utils/constants';
import { clamp } from '../utils/math';

export interface WaveConfig {
  zombieCount: number;
  speedMultiplier: number;
  healthMultiplier: number;
  availableTypes: ZombieConfig[];
  spawnInterval: number;
}

export class DifficultySystem {
  currentWave: number = 0;

  getWaveConfig(wave: number): WaveConfig {
    this.currentWave = wave;

    // Number of zombies: wave 1 = 10, wave 2 = 20, wave 3 = 30...
    const zombieCount = wave * 10;

    // Speed caps at 1.5x
    const speedMultiplier = clamp(1 + (wave - 1) * 0.08, 1, WAVE_SPEED_CAP);

    // Health scales up
    const healthMultiplier = 1 + (wave - 1) * WAVE_HEALTH_SCALE;

    // Available zombie types based on wave
    const availableTypes: ZombieConfig[] = [ZOMBIE_TYPES.basic];
    if (wave >= 3) availableTypes.push(ZOMBIE_TYPES.runner);
    if (wave >= 6) availableTypes.push(ZOMBIE_TYPES.tank);

    // Spawn interval decreases (faster spawning)
    const spawnInterval = Math.max(0.15, 0.4 - wave * 0.015);

    return {
      zombieCount,
      speedMultiplier,
      healthMultiplier,
      availableTypes,
      spawnInterval,
    };
  }

  reset(): void {
    this.currentWave = 0;
  }
}
