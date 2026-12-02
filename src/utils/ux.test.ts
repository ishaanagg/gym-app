import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_EXERCISES } from '../data/defaultExercises';
import { DEFAULT_EQUIPMENT, DEFAULT_GYM_ID } from '../data/defaultInventory';
import { generateWorkoutSession } from '../engine/workoutGenerator';
import type { Equipment, Exercise } from '../types/gym';
import {
  describeSessionFocus,
  formatClock,
  formatImplementHint,
  formatRepUnit,
  formatWeightUnit,
  resolveLoadMode,
  triggerHaptic,
  useWakeLock,
} from './ux';

describe('ux helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formats countdown seconds as M:SS cleanly', () => {
    expect(formatClock(-5)).toBe('0:00');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(30)).toBe('0:30');
    expect(formatClock(45)).toBe('0:45');
    expect(formatClock(60)).toBe('1:00');
    expect(formatClock(300)).toBe('5:00');
  });

  it('triggers Vibration API safely and swallows errors on unsupported browsers', () => {
    const vibrateSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', { value: vibrateSpy, configurable: true });

    triggerHaptic(15);
    expect(vibrateSpy).toHaveBeenCalledWith(15);

    vibrateSpy.mockImplementation(() => {
      throw new Error('Blocked');
    });
    expect(() => triggerHaptic([10, 20])).not.toThrow();
  });

  it('acquires, re-acquires on visibilitychange, and releases screen WakeLock cleanly', async () => {
    const releaseSpy = vi.fn().mockResolvedValue(undefined);
    const requestSpy = vi.fn().mockResolvedValue({ release: releaseSpy });
    Object.defineProperty(navigator, 'wakeLock', {
      value: { request: requestSpy },
      configurable: true,
    });

    const { unmount } = renderHook(({ active }) => useWakeLock(active), {
      initialProps: { active: true },
    });

    await vi.waitFor(() => {
      expect(requestSpy).toHaveBeenCalledWith('screen');
    });

    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => {
      expect(requestSpy).toHaveBeenCalledTimes(2);
    });

    unmount();
    expect(releaseSpy).toHaveBeenCalled();

    // Also tolerates wakeLock rejection gracefully (e.g. Low Power Mode)
    requestSpy.mockRejectedValueOnce(new Error('NotAllowedError'));
    const { unmount: unmount2 } = renderHook(() => useWakeLock(true));
    unmount2();
  });

  it('distinguishes 2-dumbbell per-hand, 1-dumbbell, kettlebell, barbell, and generic free-weight load modes', () => {
    const eqMap = new Map(DEFAULT_EQUIPMENT.map((e) => [e.id, e]));
    const exMap = new Map(DEFAULT_EXERCISES.map((e) => [e.id, e]));

    const dbChest = exMap.get('ex-db-floor-press')!;
    const dbGoblet = exMap.get('ex-db-goblet-squat')!;
    const machineChest = exMap.get('ex-machine-chest-press')!;
    const deadBug = exMap.get('ex-dead-bug')!;
    const singleArmRow = exMap.get('ex-db-single-arm-row')!;

    expect(formatWeightUnit(dbChest, eqMap.get(dbChest.equipmentId))).toBe('lbs each');
    expect(formatImplementHint(dbChest, eqMap.get(dbChest.equipmentId))).toBe('2 DBs · per hand');

    expect(formatWeightUnit(dbGoblet, eqMap.get(dbGoblet.equipmentId))).toBe('lbs (1 DB)');
    expect(formatImplementHint(dbGoblet, eqMap.get(dbGoblet.equipmentId))).toBe('1 Dumbbell');

    expect(formatWeightUnit(machineChest, eqMap.get(machineChest.equipmentId))).toBe('lbs');
    expect(formatImplementHint(machineChest, eqMap.get(machineChest.equipmentId))).toBeNull();

    // Barbell free-weight inferred as stack
    const barbellEq: Equipment = {
      id: 'eq-bb',
      gymId: DEFAULT_GYM_ID,
      name: 'Olympic Barbell',
      category: 'free_weight',
      weightUnit: 'lbs',
      weightOptions: [45, 95, 135],
      isAvailable: true,
    };
    const inferredSquat: Exercise = {
      id: 'ex-inf-bb',
      name: 'Back Squat',
      equipmentId: 'eq-bb',
      block: 'strength',
      pattern: 'lower_squat',
      repRange: [8, 10],
      visualKey: 'squat',
      safetyCues: ['Brace core.', 'Drive knees out.'],
    };
    expect(resolveLoadMode(inferredSquat, barbellEq)).toBe('stack');
    expect(formatWeightUnit(inferredSquat, barbellEq)).toBe('lbs');
    expect(formatImplementHint(inferredSquat, barbellEq)).toBeNull();

    // Kettlebell single vs pair + generic free-weight single
    const kbEq: Equipment = {
      id: 'eq-kb',
      gymId: DEFAULT_GYM_ID,
      name: 'Cast Iron Kettlebells',
      category: 'free_weight',
      weightUnit: 'lbs',
      weightOptions: [20, 35, 50],
      isAvailable: true,
    };
    const kbSwing: Exercise = {
      ...inferredSquat,
      id: 'ex-kb-sw',
      name: 'Kettlebell Swing',
      equipmentId: 'eq-kb',
    };
    const kbCarry: Exercise = {
      ...inferredSquat,
      id: 'ex-kb-farmers',
      name: 'Farmers Carry',
      equipmentId: 'eq-kb',
    };
    expect(formatWeightUnit(kbSwing, kbEq)).toBe('lbs (1 KB)');
    expect(formatImplementHint(kbSwing, kbEq)).toBe('1 Kettlebell');
    expect(formatWeightUnit(kbCarry, kbEq)).toBe('lbs each');
    expect(formatImplementHint(kbCarry, kbEq)).toBe('2 KBs · per hand');

    const genericPlateEq: Equipment = {
      ...kbEq,
      id: 'eq-plate',
      name: 'Weighted Plate',
    };
    const twistEx: Exercise = {
      ...inferredSquat,
      id: 'ex-twist',
      name: 'Russian Twist',
      equipmentId: 'eq-plate',
    };
    expect(formatWeightUnit(twistEx, genericPlateEq)).toBe('lbs (1 wt)');

    expect(formatRepUnit(deadBug)).toBe('per leg');
    expect(formatRepUnit(singleArmRow)).toBe('per arm');
    expect(formatRepUnit(machineChest)).toBe('reps');
  });

  it('describes session focus for baseline, complementary 1/2 workouts, explicit targets, light pace, and recovery', () => {
    const rng = () => 0;
    const fresh = generateWorkoutSession(30, DEFAULT_EQUIPMENT, DEFAULT_EXERCISES, [], {}, rng);
    expect(describeSessionFocus(fresh, DEFAULT_EXERCISES, [])).toContain('baseline');

    const completed1 = {
      ...fresh,
      id: 's-1',
      status: 'completed' as const,
      completedAt: '2026-11-25T12:00:00Z',
    };
    const completed2 = {
      ...fresh,
      id: 's-2',
      status: 'completed' as const,
      completedAt: '2026-11-26T12:00:00Z',
    };
    expect(describeSessionFocus(fresh, DEFAULT_EXERCISES, [completed1])).toContain(
      'complements your last workout'
    );
    expect(
      describeSessionFocus({ ...fresh, intensity: 'light' }, DEFAULT_EXERCISES, [
        completed1,
        completed2,
      ])
    ).toContain('complements your last 2 workouts');

    const targeted = { ...fresh, targets: ['chest', 'arms'] as ('chest' | 'arms')[], intensity: 'hard' as const };
    expect(describeSessionFocus(targeted, DEFAULT_EXERCISES, [])).toBe(
      'Chest + Arms · High-volume push.'
    );

    const noStrength = { ...fresh, blocks: fresh.blocks.filter((b) => b.type !== 'strength') };
    expect(describeSessionFocus(noStrength, DEFAULT_EXERCISES, [])).toBe(
      'Mobility, cardio, and recovery flow.'
    );
  });

  it('summarizes uniform weight ranges, irregular plate jumps, bodyweight, and cardio cleanly and expands Start/Max/Step ranges', async () => {
    const { buildWeightsFromRange, detectUniformRange, summarizeEquipmentWeights } = await import('./ux');

    expect(detectUniformRange([15, 30, 45, 60])).toEqual({ min: 15, max: 60, step: 15 });
    expect(detectUniformRange([45, 55, 65, 95, 135])).toBeNull();
    expect(detectUniformRange([25])).toBeNull();

    expect(buildWeightsFromRange(5, 25, 5)).toEqual([5, 10, 15, 20, 25]);
    expect(buildWeightsFromRange(40, 40, 5)).toEqual([40]);
    expect(buildWeightsFromRange(50, 20, 5)).toEqual([]);

    expect(
      summarizeEquipmentWeights({
        category: 'machine',
        weightUnit: 'lbs',
        weightOptions: [15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180],
      })
    ).toBe('15–180 lbs · 15 lb steps');

    expect(
      summarizeEquipmentWeights({
        category: 'free_weight',
        weightUnit: 'kg',
        weightOptions: [4, 8, 12, 16, 20],
      })
    ).toBe('4–20 kg · 4 kg steps');

    expect(
      summarizeEquipmentWeights({
        category: 'free_weight',
        weightUnit: 'lbs',
        weightOptions: [45, 55, 65, 95, 135, 185, 225],
      })
    ).toBe('45–225 lbs · 7 settings');

    expect(
      summarizeEquipmentWeights({
        category: 'free_weight',
        weightUnit: 'lbs',
        weightOptions: [45],
      })
    ).toBe('45 lbs');

    expect(
      summarizeEquipmentWeights({
        category: 'bodyweight',
        weightUnit: 'lbs',
        weightOptions: [],
      })
    ).toBe('Bodyweight');

    expect(
      summarizeEquipmentWeights({
        category: 'cardio',
        weightUnit: 'lbs',
        weightOptions: [],
      })
    ).toBe('Duration-based');

    const { computeTrainingRhythm, shortEquipmentName } = await import('./ux');
    expect(shortEquipmentName('Matrix Multi-Press (Chest / Incline / Shoulder)')).toBe(
      'Matrix Multi-Press'
    );
    expect(shortEquipmentName()).toBe('Mat & Floor Space');

    const morningLocal = new Date(2026, 11, 2, 7, 30, 0).toISOString();
    const eveningLocal = new Date(2026, 11, 1, 18, 0, 0).toISOString();
    const morningLocal2 = new Date(2026, 10, 30, 8, 15, 0).toISOString();
    const rhythm = computeTrainingRhythm([
      {
        id: 's1',
        gymId: 'building-gym',
        status: 'completed',
        createdAt: morningLocal,
        startedAt: morningLocal,
        completedAt: morningLocal,
        durationMin: 30,
        blocks: [],
      },
      {
        id: 's2',
        gymId: 'hotel-1',
        isTemporaryGym: true,
        status: 'completed',
        createdAt: morningLocal2,
        startedAt: morningLocal2,
        completedAt: morningLocal2,
        durationMin: 20,
        blocks: [],
      },
      {
        id: 's3',
        gymId: 'building-gym',
        status: 'completed',
        createdAt: eveningLocal,
        startedAt: eveningLocal,
        completedAt: eveningLocal,
        durationMin: 30,
        blocks: [],
      },
    ]);
    expect(rhythm).toEqual({
      peakWindow: 'Mornings',
      uniqueGymsCount: 2,
      travelSessionsCount: 1,
    });
  });
});

