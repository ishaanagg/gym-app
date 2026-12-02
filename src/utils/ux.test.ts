import { describe, expect, it } from 'vitest';
import { DEFAULT_EXERCISES } from '../data/defaultExercises';
import { DEFAULT_EQUIPMENT } from '../data/defaultInventory';
import { generateWorkoutSession } from '../engine/workoutGenerator';
import {
  describeSessionFocus,
  formatClock,
  formatImplementHint,
  formatRepUnit,
  formatWeightUnit,
} from './ux';

describe('ux helpers', () => {
  it('formats countdown seconds as M:SS cleanly', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(30)).toBe('0:30');
    expect(formatClock(45)).toBe('0:45');
    expect(formatClock(60)).toBe('1:00');
    expect(formatClock(300)).toBe('5:00');
  });

  it('distinguishes 2-dumbbell per-hand weight, 1-dumbbell goblet weight, machine stack, and per-leg reps', () => {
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

    expect(formatRepUnit(deadBug)).toBe('per leg');
    expect(formatRepUnit(singleArmRow)).toBe('per arm');
    expect(formatRepUnit(machineChest)).toBe('reps');
  });

  it('describes session focus for fresh baseline vs complementary history', () => {
    const rng = () => 0;
    const fresh = generateWorkoutSession(30, DEFAULT_EQUIPMENT, DEFAULT_EXERCISES, [], {}, rng);
    expect(describeSessionFocus(fresh, DEFAULT_EXERCISES, [])).toContain('baseline');

    const completed = {
      ...fresh,
      status: 'completed' as const,
      completedAt: '2026-11-25T12:00:00Z',
    };
    expect(describeSessionFocus(fresh, DEFAULT_EXERCISES, [completed])).toContain(
      'complements your last workout'
    );
  });
});
