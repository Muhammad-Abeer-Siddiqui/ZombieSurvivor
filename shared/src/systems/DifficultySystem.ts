import { ZombieConfig, ZOMBIE_TYPES } from '../data/zombies';
import { clamp } from '../utils/math';

export interface WaveConfig {
  /** Total zombies the wave will release (spread over time, not all at once). */
  zombieCount: number;
  /** How many may be alive at once — keeps late waves fair and cheap to simulate. */
  maxAlive: number;
  speedMultiplier: number;
  healthMultiplier: number;
  damageMultiplier: number;
  availableTypes: ZombieConfig[];
  /** Same order as availableTypes; used for weighted picking. */
  typeWeights: number[];
  spawnInterval: number;
}

/**
 * Every number that shapes the difficulty curve, in one place.
 *
 * Design intent:
 *  - Count keeps growing (sub-linear), so late waves are about pressure and
 *    positioning, not about bullet sponges.
 *  - Health growth is asymptotic (never above ~2.4x), speed stops rising at
 *    wave ~7, so an upgraded weapon always stays effective.
 *  - Damage rises slowly and caps, so late waves can actually threaten a
 *    player who bought health/shield, without one-shot kills.
 *  - Composition shifts from all-basic to a mixed horde, so threat variety —
 *    not raw stats — is what escalates.
 *  - maxAlive caps simultaneous pressure and keeps simulation cost bounded.
 */
export const DIFFICULTY = {
  /** count = round(baseCount * wave^countExponent), clamped to maxCount */
  baseCount: 10,
  countExponent: 0.95,
  maxCount: 220,

  /** health = 1 + growth * (1 - e^(-(wave-1)/tau)) → 1.0 at wave 1, ~2.4 at wave 25+ */
  healthGrowth: 1.4,
  healthTau: 7,

  speedPerWave: 0.08,
  speedCap: 1.45,

  damagePerWave: 0.05,
  damageCap: 1.9,

  /** interval = clamp(base - perWave*wave, floor, base) */
  spawnIntervalBase: 0.45,
  spawnIntervalPerWave: 0.015,
  spawnIntervalFloor: 0.12,

  maxAliveBase: 18,
  maxAlivePerWave: 3.2,
  maxAliveCap: 80,

  /** Runners appear at wave 3, tanks at wave 6; their share grows gradually. */
  runnerWave: 3,
  runnerWeightBase: 0.08,
  runnerWeightPerWave: 0.02,
  runnerWeightCap: 0.34,

  tankWave: 6,
  tankWeightBase: 0.03,
  tankWeightPerWave: 0.015,
  tankWeightCap: 0.18,
} as const;

export class DifficultySystem {
  currentWave: number = 0;
  /** Wave configs are immutable, so one per wave is enough (no per-tick garbage). */
  private cachedWave: number = -1;
  private cachedConfig: WaveConfig | null = null;

  getWaveConfig(wave: number): WaveConfig {
    const w = Math.max(1, Math.floor(wave));
    this.currentWave = w;
    if (this.cachedWave === w && this.cachedConfig) return this.cachedConfig;

    const zombieCount = Math.min(
      DIFFICULTY.maxCount,
      Math.round(DIFFICULTY.baseCount * Math.pow(w, DIFFICULTY.countExponent)),
    );

    const healthMultiplier = 1 + DIFFICULTY.healthGrowth * (1 - Math.exp(-(w - 1) / DIFFICULTY.healthTau));
    const speedMultiplier = clamp(1 + (w - 1) * DIFFICULTY.speedPerWave, 1, DIFFICULTY.speedCap);
    const damageMultiplier = clamp(1 + (w - 1) * DIFFICULTY.damagePerWave, 1, DIFFICULTY.damageCap);
    const spawnInterval = clamp(
      DIFFICULTY.spawnIntervalBase - DIFFICULTY.spawnIntervalPerWave * w,
      DIFFICULTY.spawnIntervalFloor,
      DIFFICULTY.spawnIntervalBase,
    );
    const maxAlive = Math.min(
      DIFFICULTY.maxAliveCap,
      Math.round(DIFFICULTY.maxAliveBase + DIFFICULTY.maxAlivePerWave * w),
    );

    // Weighted composition: basics dominate early, the mix broadens later.
    const availableTypes: ZombieConfig[] = [ZOMBIE_TYPES.basic];
    const typeWeights: number[] = [1];

    let runnerWeight = 0;
    if (w >= DIFFICULTY.runnerWave) {
      runnerWeight = Math.min(
        DIFFICULTY.runnerWeightCap,
        DIFFICULTY.runnerWeightBase + DIFFICULTY.runnerWeightPerWave * (w - DIFFICULTY.runnerWave),
      );
      availableTypes.push(ZOMBIE_TYPES.runner);
      typeWeights.push(runnerWeight);
    }

    let tankWeight = 0;
    if (w >= DIFFICULTY.tankWave) {
      tankWeight = Math.min(
        DIFFICULTY.tankWeightCap,
        DIFFICULTY.tankWeightBase + DIFFICULTY.tankWeightPerWave * (w - DIFFICULTY.tankWave),
      );
      availableTypes.push(ZOMBIE_TYPES.tank);
      typeWeights.push(tankWeight);
    }

    // Basics take whatever is left (kept positive by the weight caps above).
    typeWeights[0] = Math.max(0.3, 1 - runnerWeight - tankWeight);

    const config: WaveConfig = {
      zombieCount,
      maxAlive,
      speedMultiplier,
      healthMultiplier,
      damageMultiplier,
      availableTypes,
      typeWeights,
      spawnInterval,
    };
    this.cachedWave = w;
    this.cachedConfig = config;
    return config;
  }

  reset(): void {
    this.currentWave = 0;
    this.cachedWave = -1;
    this.cachedConfig = null;
  }
}
