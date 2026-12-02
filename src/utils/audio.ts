/**
 * Lightweight, 100% offline Web Audio API synthesizer for workout & rest timers.
 * Uses short oscillator envelopes rather than <audio> elements so background music
 * (Spotify, Apple Music, podcasts) on iOS and Android is never paused or hijacked.
 */

type WebkitWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedCtx;
}

/**
 * Call inside any direct user tap/click handler so mobile Safari & Chrome
 * unlock the shared AudioContext before a countdown finishes hands-free.
 */
export function unlockTimerAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function scheduleTone(
  ctx: AudioContext,
  freqHz: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine'
): void {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqHz, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + durationSec + 0.01);
}

/**
 * Crisp warning pip played at 3s, 2s, and 1s remaining.
 */
export function playCountdownTick(enabled = true): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    scheduleTone(ctx, 680, 0, 0.075, 0.16, 'triangle');
  } catch {
    // Ignore audio policy errors
  }
}

/**
 * Distinct two-note ascending chime played when a timer reaches 0:00.
 */
export function playTimerComplete(enabled = true): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    scheduleTone(ctx, 784, 0, 0.13, 0.22, 'triangle');
    scheduleTone(ctx, 1046.5, 0.13, 0.22, 0.25, 'sine');
  } catch {
    // Ignore audio policy errors
  }
}

export function resetAudioForTests(): void {
  sharedCtx = null;
}
