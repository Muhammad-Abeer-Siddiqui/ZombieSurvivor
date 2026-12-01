/**
 * Procedural sound synthesis.
 *
 * Every sound in the game is generated with the Web Audio API at runtime, so
 * there are no audio files to download, no licenses to track, and no missing
 * asset paths to 404. Each recipe builds a handful of short-lived nodes and
 * lets them stop themselves, which keeps the graph tidy.
 *
 * A recipe never decides whether a sound should play — AudioManager owns
 * throttling, concurrency limits, volume and mute. A recipe only renders.
 */

/** One pre-generated buffer of white noise, reused by every noisy sound. */
export function makeNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 1);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export interface VoiceContext {
  ctx: AudioContext;
  /** Node the voice connects to (the SFX bus). */
  dest: AudioNode;
  /** AudioContext time the sound starts at. */
  time: number;
  noise: AudioBuffer;
  /** Randomised pitch multiplier (1 = neutral) so repeats don't sound cloned. */
  pitch: number;
}

interface NoiseOptions {
  dur: number;
  gain: number;
  type?: BiquadFilterType;
  freq?: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
}

/** Filtered noise burst — the backbone of gunshots, hits and footsteps. */
function noise(v: VoiceContext, o: NoiseOptions): void {
  const { ctx } = v;
  const attack = o.attack ?? 0.002;
  const src = ctx.createBufferSource();
  src.buffer = v.noise;
  src.loop = true;
  src.playbackRate.value = 0.85 + Math.random() * 0.3;

  const filter = ctx.createBiquadFilter();
  filter.type = o.type ?? 'lowpass';
  filter.frequency.setValueAtTime(Math.max(30, o.freq ?? 1200), v.time);
  if (o.freqEnd) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, o.freqEnd), v.time + o.dur);
  }
  filter.Q.value = o.q ?? 1;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, v.time);
  gain.gain.linearRampToValueAtTime(o.gain, v.time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, v.time + attack + o.dur);

  src.connect(filter).connect(gain).connect(v.dest);
  src.start(v.time, Math.random() * 0.5);
  src.stop(v.time + attack + o.dur + 0.05);
}

interface ToneOptions {
  type?: OscillatorType;
  freq: number;
  freqEnd?: number;
  dur: number;
  gain: number;
  attack?: number;
  /** Optional lowpass on the oscillator, keeps saw/square from biting. */
  filter?: number;
  /** Delay from `time` in seconds — used for multi-note cues. */
  at?: number;
}

/** Short pitched blip with an exponential decay. */
function tone(v: VoiceContext, o: ToneOptions): void {
  const { ctx } = v;
  const start = v.time + (o.at ?? 0);
  const attack = o.attack ?? 0.004;

  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, start);
  if (o.freqEnd) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), start + o.dur);
  }

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(o.gain, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + o.dur);

  if (o.filter) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = o.filter;
    osc.connect(lp).connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(v.dest);

  osc.start(start);
  osc.stop(start + attack + o.dur + 0.05);
}

/** MIDI note number → frequency in Hz. */
export function midiToFreq(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

type Recipe = (v: VoiceContext) => void;

/**
 * One recipe per sound. Grouped by what they belong to so the tuning intent
 * stays readable: guns are loud and short, UI is quiet, zombies sit below the
 * guns so a horde can't bury the rest of the mix.
 */
export const RECIPES: Record<string, Recipe> = {
  // ================= Weapons =================
  pistol: (v) => {
    noise(v, { dur: 0.06, gain: 0.4, type: 'highpass', freq: 900, freqEnd: 2200, q: 0.7 });
    tone(v, { type: 'triangle', freq: 220, freqEnd: 70, dur: 0.1, gain: 0.5 });
    tone(v, { type: 'square', freq: 900, freqEnd: 300, dur: 0.03, gain: 0.1 });
  },
  shotgun: (v) => {
    noise(v, { dur: 0.3, gain: 0.8, type: 'lowpass', freq: 1600, freqEnd: 300, q: 0.8 });
    noise(v, { dur: 0.05, gain: 0.45, type: 'highpass', freq: 2500 });
    tone(v, { type: 'sine', freq: 140, freqEnd: 42, dur: 0.28, gain: 0.8 });
    tone(v, { type: 'sawtooth', freq: 180, freqEnd: 60, dur: 0.12, gain: 0.22, filter: 900 });
  },
  smg: (v) => {
    noise(v, { dur: 0.045, gain: 0.3, type: 'bandpass', freq: 2200, q: 1.2 });
    tone(v, { type: 'square', freq: 420, freqEnd: 150, dur: 0.045, gain: 0.16 });
    tone(v, { type: 'sine', freq: 180, freqEnd: 80, dur: 0.05, gain: 0.28 });
  },
  rifle: (v) => {
    noise(v, { dur: 0.11, gain: 0.5, type: 'highpass', freq: 1100, freqEnd: 2400, q: 0.7 });
    tone(v, { type: 'sawtooth', freq: 340, freqEnd: 90, dur: 0.09, gain: 0.26, filter: 1600 });
    tone(v, { type: 'sine', freq: 120, freqEnd: 45, dur: 0.14, gain: 0.55 });
  },
  empty: (v) => {
    noise(v, { dur: 0.02, gain: 0.22, type: 'highpass', freq: 3000 });
    tone(v, { type: 'square', freq: 1200, freqEnd: 600, dur: 0.02, gain: 0.07 });
  },
  reloadStart: (v) => {
    // magazine out → magazine in
    noise(v, { dur: 0.04, gain: 0.24, type: 'bandpass', freq: 1600, q: 2 });
    noise(v, { dur: 0.05, gain: 0.2, type: 'bandpass', freq: 1100, q: 2, attack: 0.09 });
    tone(v, { type: 'square', freq: 320, freqEnd: 220, dur: 0.04, gain: 0.06, at: 0.09 });
  },
  reloadEnd: (v) => {
    // bolt / slide snapping home
    noise(v, { dur: 0.05, gain: 0.26, type: 'bandpass', freq: 2200, q: 2 });
    tone(v, { type: 'triangle', freq: 700, freqEnd: 950, dur: 0.05, gain: 0.1 });
  },
  weaponSwitch: (v) => {
    noise(v, { dur: 0.035, gain: 0.2, type: 'bandpass', freq: 1800, q: 2 });
    tone(v, { type: 'square', freq: 520, freqEnd: 300, dur: 0.04, gain: 0.09 });
  },

  // ================= Grenades =================
  /** Pin pulled / grenade readied — a small metallic double click. */
  grenadePin: (v) => {
    noise(v, { dur: 0.02, gain: 0.18, type: 'highpass', freq: 3200 });
    tone(v, { type: 'square', freq: 1400, freqEnd: 900, dur: 0.03, gain: 0.07, filter: 4000 });
    tone(v, { type: 'triangle', freq: 1800, freqEnd: 1200, dur: 0.025, gain: 0.05, at: 0.06 });
  },
  /** Throw — air whooshing past the ear, short and directionless. */
  grenadeThrow: (v) => {
    noise(v, { dur: 0.26, gain: 0.22, type: 'lowpass', freq: 900, freqEnd: 220, q: 0.9, attack: 0.03 });
    tone(v, { type: 'sine', freq: 320, freqEnd: 140, dur: 0.18, gain: 0.09 });
  },
  /** Detonation — crack, low boom and a tail of falling debris. */
  explosion: (v) => {
    noise(v, { dur: 0.9, gain: 0.85, type: 'lowpass', freq: 1400, freqEnd: 90, q: 0.7 });
    noise(v, { dur: 0.06, gain: 0.4, type: 'highpass', freq: 2600 });
    tone(v, { type: 'sine', freq: 96, freqEnd: 26, dur: 0.8, gain: 0.85 });
    tone(v, { type: 'sawtooth', freq: 150, freqEnd: 40, dur: 0.35, gain: 0.22, filter: 500 });
    noise(v, { dur: 0.5, gain: 0.14, type: 'bandpass', freq: 700, freqEnd: 200, q: 1.2, attack: 0.28 });
  },

  // ================= Zombies =================
  zombieHit: (v) => {
    noise(v, { dur: 0.09, gain: 0.3, type: 'lowpass', freq: 900, freqEnd: 300, q: 2 });
    tone(v, { type: 'sine', freq: 120, freqEnd: 60, dur: 0.07, gain: 0.22 });
  },
  zombieDeath: (v) => {
    noise(v, { dur: 0.45, gain: 0.26, type: 'lowpass', freq: 800, freqEnd: 180, q: 3 });
    tone(v, {
      type: 'sawtooth', freq: 150 * v.pitch, freqEnd: 55 * v.pitch,
      dur: 0.45, gain: 0.2, filter: 700,
    });
  },
  zombieAttack: (v) => {
    noise(v, { dur: 0.18, gain: 0.35, type: 'bandpass', freq: 700, freqEnd: 2200, q: 1.5 });
    tone(v, { type: 'sawtooth', freq: 180, freqEnd: 90, dur: 0.16, gain: 0.18, filter: 900 });
  },
  zombieSpawn: (v) => {
    noise(v, { dur: 0.5, gain: 0.2, type: 'lowpass', freq: 200, freqEnd: 700, attack: 0.15 });
    tone(v, { type: 'sine', freq: 70, freqEnd: 110, dur: 0.5, gain: 0.16, attack: 0.15 });
  },
  zombieGroan: (v) => {
    const p = v.pitch;
    tone(v, {
      type: 'sawtooth', freq: 110 * p, freqEnd: 82 * p,
      dur: 0.85, gain: 0.09, attack: 0.2, filter: 520,
    });
    noise(v, { dur: 0.8, gain: 0.04, type: 'bandpass', freq: 400 * p, q: 4, attack: 0.25 });
  },

  // ================= Pickups / shop =================
  coin: (v) => {
    const f = 1100 * v.pitch;
    tone(v, { type: 'sine', freq: f, dur: 0.08, gain: 0.18 });
    tone(v, { type: 'sine', freq: f * 1.5, dur: 0.12, gain: 0.14, at: 0.05 });
    tone(v, { type: 'triangle', freq: f * 2, dur: 0.05, gain: 0.05, at: 0.05 });
  },
  heal: (v) => {
    tone(v, { type: 'sine', freq: midiToFreq(76), dur: 0.16, gain: 0.12 });
    tone(v, { type: 'sine', freq: midiToFreq(83), dur: 0.22, gain: 0.1, at: 0.08 });
  },
  purchase: (v) => {
    const notes = [72, 76, 79, 84];
    notes.forEach((n, i) => {
      tone(v, { type: 'triangle', freq: midiToFreq(n), dur: 0.12, gain: 0.14, at: i * 0.06 });
    });
  },
  purchaseUpgrade: (v) => {
    const notes = [74, 78, 81, 86];
    notes.forEach((n, i) => {
      tone(v, { type: 'sine', freq: midiToFreq(n), dur: 0.18, gain: 0.14, at: i * 0.07 });
    });
  },
  denied: (v) => {
    tone(v, { type: 'square', freq: 190, dur: 0.09, gain: 0.1, filter: 900 });
    tone(v, { type: 'square', freq: 150, dur: 0.12, gain: 0.1, filter: 900, at: 0.1 });
  },

  // ================= Player =================
  playerHurt: (v) => {
    tone(v, { type: 'sawtooth', freq: 200, freqEnd: 90, dur: 0.18, gain: 0.26, filter: 800 });
    noise(v, { dur: 0.15, gain: 0.22, type: 'lowpass', freq: 600, freqEnd: 200 });
  },
  playerDeath: (v) => {
    tone(v, { type: 'sawtooth', freq: 280, freqEnd: 50, dur: 1.0, gain: 0.28, filter: 900 });
    noise(v, { dur: 0.6, gain: 0.18, type: 'lowpass', freq: 500, freqEnd: 120 });
  },
  footstep: (v) => {
    noise(v, { dur: 0.05, gain: 0.1, type: 'lowpass', freq: 340 * v.pitch, q: 0.7 });
    tone(v, { type: 'sine', freq: 70, freqEnd: 40, dur: 0.04, gain: 0.05 });
  },

  // ================= UI =================
  uiClick: (v) => {
    tone(v, { type: 'square', freq: 660, freqEnd: 520, dur: 0.04, gain: 0.1, filter: 3000 });
  },
  uiSelect: (v) => {
    tone(v, { type: 'sine', freq: 880, dur: 0.05, gain: 0.08 });
  },
  uiOpen: (v) => {
    tone(v, { type: 'triangle', freq: 523, dur: 0.09, gain: 0.1 });
    tone(v, { type: 'triangle', freq: 784, dur: 0.12, gain: 0.09, at: 0.07 });
  },
  uiClose: (v) => {
    tone(v, { type: 'triangle', freq: 784, dur: 0.08, gain: 0.09 });
    tone(v, { type: 'triangle', freq: 523, dur: 0.12, gain: 0.09, at: 0.06 });
  },
  pause: (v) => {
    tone(v, { type: 'triangle', freq: 440, freqEnd: 330, dur: 0.14, gain: 0.12 });
  },
  resume: (v) => {
    tone(v, { type: 'triangle', freq: 330, freqEnd: 440, dur: 0.14, gain: 0.12 });
  },
  waveStart: (v) => {
    tone(v, { type: 'sawtooth', freq: 110, freqEnd: 165, dur: 0.35, gain: 0.16, filter: 900 });
    noise(v, { dur: 0.35, gain: 0.1, type: 'lowpass', freq: 600, freqEnd: 1200, attack: 0.12 });
  },
  gameOver: (v) => {
    [57, 53, 48].forEach((n, i) => {
      tone(v, { type: 'triangle', freq: midiToFreq(n), dur: 0.5, gain: 0.14, at: i * 0.22 });
    });
  },
};
