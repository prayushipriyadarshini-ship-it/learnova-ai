/**
 * Procedural Web Audio synthesizer for subtle, crisp studio sound effects.
 * Zero external audio files — 100% Web Audio API with persisted mute state.
 */

const MUTE_KEY = 'learnova_sound_muted';

let audioCtx: AudioContext | null = null;
let mutedState = readInitialMuted();
const listeners = new Set<(muted: boolean) => void>();

function readInitialMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined' || mutedState) return null;
  if (!audioCtx) {
    const AudioContextCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return null;
    audioCtx = new AudioContextCtor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundMuted(): boolean {
  return mutedState;
}

export function setSoundMuted(next: boolean): void {
  mutedState = next;
  try {
    window.localStorage.setItem(MUTE_KEY, next ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
  listeners.forEach((cb) => cb(mutedState));
}

export function toggleSoundMuted(): boolean {
  setSoundMuted(!mutedState);
  if (!mutedState) {
    playOptionClick();
  }
  return mutedState;
}

export function subscribeSoundMute(cb: (muted: boolean) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function playTone(
  freq: number,
  endFreq: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = 'sine',
  delaySec = 0
): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, durationSec * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/** Crisp tactile tick for option clicks and button taps */
export function playOptionClick(): void {
  playTone(540, 680, 0.055, 0.055, 'triangle');
}

/** Warm ascending chime for a correct answer */
export function playCorrect(): void {
  playTone(523.25, 523.25, 0.16, 0.08, 'sine', 0);
  playTone(659.25, 659.25, 0.18, 0.08, 'sine', 0.07);
  playTone(783.99, 783.99, 0.26, 0.075, 'triangle', 0.14);
}

/** Soft low muted tone for a wrong answer */
export function playWrong(): void {
  playTone(260, 210, 0.18, 0.075, 'triangle', 0);
  playTone(205, 165, 0.22, 0.06, 'sine', 0.09);
}

/** Light airy step for advancing to the next question */
export function playNextQuestion(): void {
  playTone(440, 587.33, 0.09, 0.05, 'sine');
}

/** Refined resolving chord swell for finishing a quiz */
export function playQuizFinish(): void {
  playTone(392.0, 392.0, 0.45, 0.06, 'sine', 0);
  playTone(493.88, 493.88, 0.48, 0.055, 'sine', 0.08);
  playTone(587.33, 587.33, 0.52, 0.055, 'triangle', 0.16);
  playTone(783.99, 783.99, 0.68, 0.06, 'sine', 0.24);
}

/** Soft filtered swoosh/click for 3D flashcard flips */
export function playFlashcardFlip(): void {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const bufferSize = Math.floor(ctx.sampleRate * 0.09);
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(900, now);
  filter.frequency.exponentialRampToValueAtTime(2200, now + 0.085);
  filter.Q.value = 1.4;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.08, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start(now);
}
