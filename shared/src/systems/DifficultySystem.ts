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

    const zombieCount = wave * 10;
    const speedMultiplier = clamp(1 + (wave - 1) * 0.08, 1, WAVE_SPEED_CAP);
    const healthMultiplier = 1 + (wave - 1) * WAVE_HEALTH_SCALE;

    const availableTypes: ZombieConfig[] = [ZOMBIE_TYPES.basic];
    if (wave >= 3) availableTypes.push(ZOMBIE_TYPES.runner);
    if (wave >= 6) availableTypes.push(ZOMBIE_TYPES.tank);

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
