import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  playCountdownTick,
  playTimerComplete,
  resetAudioForTests,
  unlockTimerAudio,
} from './audio';

describe('offline timer audio cues', () => {
  const originalAudioContext = window.AudioContext;

  afterEach(() => {
    window.AudioContext = originalAudioContext;
    resetAudioForTests();
  });

  it('schedules 1 oscillator for countdown ticks, 2 for completion chime, and respects mute', () => {
    const startSpy = vi.fn();
    const stopSpy = vi.fn();
    const resumeSpy = vi.fn().mockResolvedValue(undefined);

    class MockAudioContext {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      resume = resumeSpy;
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: startSpy,
          stop: stopSpy,
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            linearRampToValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
    }

    window.AudioContext = MockAudioContext as unknown as typeof AudioContext;

    unlockTimerAudio();
    expect(resumeSpy).toHaveBeenCalledTimes(1);

    // Muted calls schedule zero tones
    playCountdownTick(false);
    playTimerComplete(false);
    expect(startSpy).not.toHaveBeenCalled();

    // Enabled tick schedules 1 tone
    playCountdownTick(true);
    expect(startSpy).toHaveBeenCalledTimes(1);

    // Enabled completion chime schedules 2 ascending tones
    playTimerComplete(true);
    expect(startSpy).toHaveBeenCalledTimes(3);
    expect(stopSpy).toHaveBeenCalledTimes(3);
  });
});
