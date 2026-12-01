import { RECIPES, makeNoiseBuffer, midiToFreq, VoiceContext } from './synth';

export type SfxName = keyof typeof RECIPES;
export type MusicScene = 'menu' | 'game' | 'gameover';

const STORAGE_KEY = 'zombie-survivor.audio.v1';

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  muted: boolean;
}

const DEFAULTS: AudioSettings = { master: 0.8, music: 0.35, sfx: 0.9, muted: false };

/**
 * Minimum milliseconds between two plays of the same cue. Rapid-fire events
 * (SMG, shotgun pellets, a horde dying at once) would otherwise stack dozens of
 * identical voices and turn into a wall of noise (and a scheduling load spike).
 */
const THROTTLE_MS: Partial<Record<SfxName, number>> = {
  pistol: 25,
  smg: 25,
  rifle: 25,
  shotgun: 40,
  empty: 320,
  zombieHit: 55,
  zombieDeath: 70,
  zombieAttack: 90,
  zombieSpawn: 400,
  grenadePin: 250,
  grenadeThrow: 120,
  explosion: 60,
  zombieGroan: 1800,
  coin: 35,
  footstep: 90,
  playerHurt: 150,
  uiClick: 40,
  uiSelect: 40,
};

/** Hard cap on simultaneous one-shot voices; prevents runaway node creation. */
const MAX_VOICES = 24;

// ==================== Background music ====================

interface SceneDef {
  bpm: number;
  /** One chord (MIDI notes) per bar. */
  chords: number[][];
  /** Bass root (MIDI) per bar. */
  bassRoots: number[];
  /** 8 steps per bar: chord index to pluck, or -1 for a rest. */
  arp: number[];
  /** 8 steps per bar. */
  kick: boolean[];
  hat: boolean[];
  padGain: number;
  padAttack: number;
  bassGain: number;
  arpGain: number;
  arpType: OscillatorType;
  padType: OscillatorType;
}

/**
 * Three small procedural loops. Slow minor pads for the menu, a driving
 * pulse for gameplay, a sparse drone for game over. All kept well below the
 * SFX bus so gunfire and pickups stay front and centre.
 */
const SCENES: Record<MusicScene, SceneDef> = {
  menu: {
    bpm: 66,
    chords: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]],
    bassRoots: [45, 41, 43, 40],
    arp: [0, 2, 1, 2, 0, 2, 1, -1],
    kick: [false, false, false, false, false, false, false, false],
    hat: [false, false, false, false, false, false, false, false],
    padGain: 0.05,
    padAttack: 0.9,
    bassGain: 0.05,
    arpGain: 0.035,
    arpType: 'triangle',
    padType: 'sawtooth',
  },
  game: {
    bpm: 132,
    chords: [[57, 60, 64], [57, 60, 64], [55, 59, 62], [53, 57, 60]],
    bassRoots: [45, 45, 43, 41],
    arp: [0, 1, 2, 1, 0, 2, 1, 2],
    kick: [true, false, false, false, true, false, false, false],
    hat: [false, false, true, false, false, false, true, false],
    padGain: 0.03,
    padAttack: 0.35,
    bassGain: 0.07,
    arpGain: 0.03,
    arpType: 'square',
    padType: 'sawtooth',
  },
  gameover: {
    bpm: 48,
    chords: [[45, 48, 52], [44, 47, 51], [43, 46, 50], [42, 45, 49]],
    bassRoots: [33, 32, 31, 30],
    arp: [-1, -1, 2, -1, -1, -1, 1, -1],
    kick: [false, false, false, false, false, false, false, false],
    hat: [false, false, false, false, false, false, false, false],
    padGain: 0.06,
    padAttack: 1.4,
    bassGain: 0.05,
    arpGain: 0.03,
    arpType: 'sine',
    padType: 'triangle',
  },
};

/** A single looping procedural track with its own fade gain. */
class MusicTrack {
  private gain: GainNode;
  private stepDur: number;
  private step = 0;
  private bar = 0;
  private nextTime: number;
  private paused = false;
  private stopAt = Infinity;

  constructor(
    private ctx: AudioContext,
    dest: AudioNode,
    private noise: AudioBuffer,
    private def: SceneDef,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0.0001;
    this.gain.connect(dest);
    this.stepDur = 60 / def.bpm / 2; // 8th notes
    this.nextTime = ctx.currentTime + 0.1;
  }

  start(fade: number): void {
    const g = this.gain.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setValueAtTime(0.0001, this.ctx.currentTime);
    g.linearRampToValueAtTime(1, this.ctx.currentTime + fade);
  }

  /** Fade out, then report when the track can be disconnected. */
  fadeOut(fade: number): number {
    const g = this.gain.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(0.0001, g.value), now);
    g.linearRampToValueAtTime(0.0001, now + fade);
    this.stopAt = now + fade;
    return this.stopAt;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) this.nextTime = Math.max(this.nextTime, this.ctx.currentTime + 0.05);
  }

  /** Schedule every step that falls inside the next `horizon` seconds. */
  update(horizon: number): void {
    if (this.paused || this.ctx.currentTime > this.stopAt) return;
    while (this.nextTime < horizon) {
      this.scheduleStep(this.step, this.nextTime);
      this.nextTime += this.stepDur;
      this.step++;
      if (this.step >= 8) {
        this.step = 0;
        this.bar = (this.bar + 1) % this.def.chords.length;
      }
    }
  }

  get finished(): boolean {
    return this.ctx.currentTime > this.stopAt + 0.2;
  }

  dispose(): void {
    try {
      this.gain.disconnect();
    } catch {
      // Already detached — nothing to do.
    }
  }

  private scheduleStep(step: number, time: number): void {
    const { ctx, def } = this;
    const chord = def.chords[this.bar];
    const voice: VoiceContext = {
      ctx,
      dest: this.gain,
      time,
      noise: this.noise,
      pitch: 1,
    };
    // Reuse the SFX helpers by wrapping them in the same voice shape.
    if (def.kick[step]) this.blip(voice, 'sine', 90, 42, 0.12, 0.16);
    if (def.hat[step]) this.hiss(voice, 0.03, 0.018, 6200);
    if (step === 0) {
      this.blip(voice, 'sine', midiToFreq(def.bassRoots[this.bar]), midiToFreq(def.bassRoots[this.bar]) * 0.98, this.stepDur * 1.6, def.bassGain);
      this.pad(voice, chord, this.stepDur * 8);
    }
    if (step === 4) {
      this.blip(voice, 'sine', midiToFreq(def.bassRoots[this.bar] + 12), midiToFreq(def.bassRoots[this.bar] + 12), this.stepDur * 1.2, def.bassGain * 0.7);
    }
    const arpIndex = def.arp[step];
    if (arpIndex >= 0) {
      const note = chord[Math.min(arpIndex, chord.length - 1)] + 12;
      this.blip(voice, def.arpType, midiToFreq(note), midiToFreq(note), this.stepDur * 1.4, def.arpGain, 2600);
    }
  }

  private blip(
    v: VoiceContext, type: OscillatorType, freq: number, freqEnd: number,
    dur: number, gain: number, filter?: number,
  ): void {
    const { ctx } = v;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, v.time);
    if (freqEnd !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), v.time + dur);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, v.time);
    g.gain.linearRampToValueAtTime(gain, v.time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, v.time + dur);

    if (filter) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = filter;
      osc.connect(lp).connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(v.dest);
    osc.start(v.time);
    osc.stop(v.time + dur + 0.05);
  }

  private hiss(v: VoiceContext, dur: number, gain: number, freq: number): void {
    const { ctx } = v;
    const src = ctx.createBufferSource();
    src.buffer = v.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, v.time);
    g.gain.exponentialRampToValueAtTime(0.0001, v.time + dur);
    src.connect(bp).connect(g).connect(v.dest);
    src.start(v.time, Math.random() * 0.5);
    src.stop(v.time + dur + 0.02);
  }

  private pad(v: VoiceContext, chord: number[], dur: number): void {
    const { ctx, def } = this;
    for (const note of chord) {
      for (const detune of [-4, 5]) {
        const osc = ctx.createOscillator();
        osc.type = def.padType;
        osc.frequency.value = midiToFreq(note);
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, v.time);
        g.gain.linearRampToValueAtTime(def.padGain, v.time + def.padAttack);
        g.gain.linearRampToValueAtTime(0.0001, v.time + dur);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        osc.connect(lp).connect(g).connect(v.dest);
        osc.start(v.time);
        osc.stop(v.time + dur + 0.05);
      }
    }
  }
}

// ==================== Audio manager ====================

/**
 * Central audio engine.
 *
 * - One AudioContext for the whole game, created on the first user gesture
 *   (browsers block audio before that) and reused forever.
 * - Three gain buses: master → { music, sfx } so the sliders are independent.
 * - `play()` is safe to call every frame: unknown cues, a missing context, a
 *   muted game or a throttled cue all become no-ops.
 * - Never throws into the game loop.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  private settings: AudioSettings;
  private readonly supported: boolean;

  private lastPlayed = new Map<string, number>();
  private activeVoices = 0;

  private tracks: { track: MusicTrack; endsAt: number }[] = [];
  private scene: MusicScene = 'menu';
  private musicPaused = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;

  private unlockBound = false;

  constructor() {
    this.settings = AudioManager.loadSettings();
    this.supported = typeof window !== 'undefined' &&
      (typeof AudioContext !== 'undefined' || typeof (window as any).webkitAudioContext !== 'undefined');
    if (this.supported) this.bindUnlock();
  }

  // ---------- lifecycle ----------

  /** Start listening for the first gesture that lets us create an AudioContext. */
  private bindUnlock(): void {
    if (this.unlockBound) return;
    this.unlockBound = true;
    const unlock = () => {
      this.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('touchstart', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    window.addEventListener('touchstart', unlock, { passive: true });
  }

  /** Create/resume the context. Safe to call repeatedly. */
  unlock(): void {
    if (!this.supported) return;
    if (!this.ctx) {
      try {
        const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
        const ctx: AudioContext = new Ctor();
        this.ctx = ctx;
        this.noise = makeNoiseBuffer(ctx);

        this.masterGain = ctx.createGain();
        this.musicGain = ctx.createGain();
        this.sfxGain = ctx.createGain();
        this.musicGain.connect(this.masterGain);
        this.sfxGain.connect(this.masterGain);
        this.masterGain.connect(ctx.destination);

        // A compressor keeps a horde + shotgun blasts from clipping.
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -12;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.004;
        comp.release.value = 0.2;
        this.masterGain.disconnect();
        this.masterGain.connect(comp);
        comp.connect(ctx.destination);

        this.applyVolumes();
        this.startScene(this.scene);

        this.tickTimer = setInterval(() => this.tick(), 100);
      } catch (err) {
        console.warn('[Audio] Web Audio unavailable, running silent:', err);
        this.ctx = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => { /* user gesture will come later */ });
    }
  }

  dispose(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    for (const { track } of this.tracks) track.dispose();
    this.tracks = [];
    if (this.ctx) {
      void this.ctx.close().catch(() => { /* already closed */ });
      this.ctx = null;
    }
  }

  // ---------- volume / persistence ----------

  get values(): AudioSettings {
    return { ...this.settings };
  }

  get isReady(): boolean {
    return this.ctx !== null;
  }

  setMaster(v: number): void {
    this.settings.master = AudioManager.clamp01(v);
    this.applyVolumes();
    this.save();
  }

  setMusic(v: number): void {
    this.settings.music = AudioManager.clamp01(v);
    this.applyVolumes();
    this.save();
  }

  setSfx(v: number): void {
    this.settings.sfx = AudioManager.clamp01(v);
    this.applyVolumes();
    this.save();
  }

  toggleMute(): boolean {
    this.settings.muted = !this.settings.muted;
    this.applyVolumes();
    this.save();
    return this.settings.muted;
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted;
    this.applyVolumes();
    this.save();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const master = this.settings.muted ? 0 : this.settings.master;
    this.rampGain(this.masterGain.gain, master, now);
    this.rampGain(this.musicGain.gain, this.settings.music, now);
    this.rampGain(this.sfxGain.gain, this.settings.sfx, now);
  }

  private rampGain(param: AudioParam, value: number, now: number): void {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + 0.05);
  }

  private static clamp01(v: number): number {
    if (!Number.isFinite(v)) return 0;
    return Math.max(0, Math.min(1, v));
  }

  private static loadSettings(): AudioSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULTS };
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      return {
        master: AudioManager.clamp01(parsed.master ?? DEFAULTS.master),
        music: AudioManager.clamp01(parsed.music ?? DEFAULTS.music),
        sfx: AudioManager.clamp01(parsed.sfx ?? DEFAULTS.sfx),
        muted: parsed.muted ?? DEFAULTS.muted,
      };
    } catch {
      return { ...DEFAULTS };
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Private mode / quota — settings simply won't persist.
    }
  }

  // ---------- one-shot effects ----------

  /**
   * Play a cue. `volume` scales this single trigger (e.g. distance attenuation
   * for remote gunfire). Unknown cues and throttled repeats are ignored.
   */
  play(name: SfxName, opts: { volume?: number; pitch?: number } = {}): void {
    if (!this.ctx || !this.sfxGain || !this.noise) return;
    if (this.settings.muted || this.settings.master <= 0 || this.settings.sfx <= 0) return;
    if (this.activeVoices >= MAX_VOICES) return;

    const recipe = RECIPES[name];
    if (!recipe) return;

    const now = performance.now();
    const throttle = THROTTLE_MS[name] ?? 0;
    if (throttle > 0) {
      const last = this.lastPlayed.get(name) ?? -Infinity;
      if (now - last < throttle) return;
      this.lastPlayed.set(name, now);
    }

    try {
      const volume = opts.volume ?? 1;
      if (volume <= 0.001) return;

      // Per-trigger gain so one cue can be attenuated without touching the bus.
      const gate = this.ctx.createGain();
      gate.gain.value = Math.min(1, volume);
      gate.connect(this.sfxGain);

      this.activeVoices++;
      const voice: VoiceContext = {
        ctx: this.ctx,
        dest: gate,
        time: this.ctx.currentTime + 0.005,
        noise: this.noise,
        pitch: opts.pitch ?? (0.94 + Math.random() * 0.12),
      };
      recipe(voice);

      // The gate is only referenced by nodes that stop themselves; drop it once
      // the longest possible tail (1.2s) has passed.
      setTimeout(() => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
        try { gate.disconnect(); } catch { /* already gone */ }
      }, 1300);
    } catch (err) {
      // A failed cue must never break the game loop.
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      console.warn('[Audio] Failed to play', name, err);
    }
  }

  /** Weapon id → gunshot cue. */
  weaponShot(weaponId: string): void {
    const map: Record<string, SfxName> = { pistol: 'pistol', shotgun: 'shotgun', smg: 'smg', rifle: 'rifle' };
    const cue = map[weaponId];
    if (cue) this.play(cue);
  }

  /** Schema only carries the weapon's display name to remote clients. */
  weaponShotByName(weaponName: string): void {
    const map: Record<string, SfxName> = { Pistol: 'pistol', Shotgun: 'shotgun', SMG: 'smg', Rifle: 'rifle' };
    const cue = map[weaponName];
    if (cue) this.play(cue);
  }

  /**
   * Another player's gunshot. The wire format exposes a projectile's colour
   * (each weapon has a unique one) rather than its weapon id, so map back.
   * `distance` attenuates it like any world sound.
   */
  remoteShot(color: string, distance: number): void {
    const byColor: Record<string, SfxName> = {
      '#ffd54f': 'pistol',
      '#ff8a65': 'shotgun',
      '#4dd0e1': 'smg',
      '#ce93d8': 'rifle',
    };
    const cue = byColor[color.toLowerCase()];
    if (!cue) return;
    const volume = Math.max(0.25, Math.min(1, 1 - distance / 1400)) * 0.85;
    this.play(cue, { volume });
  }

  // ---------- music ----------

  setMusicScene(scene: MusicScene): void {
    if (scene === this.scene && this.tracks.length > 0) {
      // Same track (e.g. resuming from pause) — just unpause it.
      this.resumeMusic();
      return;
    }
    this.scene = scene;
    this.musicPaused = false;
    if (this.ctx) this.startScene(scene);
  }

  get musicScene(): MusicScene {
    return this.scene;
  }

  pauseMusic(): void {
    this.musicPaused = true;
    for (const { track } of this.tracks) track.setPaused(true);
  }

  resumeMusic(): void {
    if (!this.musicPaused) return;
    this.musicPaused = false;
    for (const { track } of this.tracks) track.setPaused(false);
  }

  private startScene(scene: MusicScene): void {
    if (!this.ctx || !this.musicGain || !this.noise) return;
    // Fade the old track out over 0.8s instead of cutting it dead.
    for (const entry of this.tracks) {
      if (entry.endsAt === Infinity) entry.endsAt = entry.track.fadeOut(0.8);
    }
    const track = new MusicTrack(this.ctx, this.musicGain, this.noise, SCENES[scene]);
    track.start(1.2);
    this.tracks.push({ track, endsAt: Infinity });
  }

  /** Called on a timer: top up the music scheduling horizon and reap faded tracks. */
  private tick(): void {
    if (!this.ctx) return;
    const horizon = this.ctx.currentTime + 0.3;

    for (const entry of this.tracks) {
      if (entry.endsAt !== Infinity) continue;
      try {
        entry.track.update(this.musicPaused ? this.ctx.currentTime : horizon);
      } catch (err) {
        console.warn('[Audio] Music scheduling error:', err);
      }
    }

    for (let i = this.tracks.length - 1; i >= 0; i--) {
      const entry = this.tracks[i];
      if (entry.endsAt !== Infinity && entry.track.finished) {
        entry.track.dispose();
        this.tracks.splice(i, 1);
      }
    }
  }
}
