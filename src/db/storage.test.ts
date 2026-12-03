import { describe, expect, it } from 'vitest';
import { DEFAULT_EXERCISES } from '../data/defaultExercises';
import { DEFAULT_EQUIPMENT, DEFAULT_GYM_ID } from '../data/defaultInventory';
import type { Exercise, GymExportData, GymProfile, WorkoutSession } from '../types/gym';
import {
  buildExerciseLogsFromSession,
  IndexedDBStorageRepository,
  isClosingDatabaseError,
} from './storage';

describe('IndexedDBStorageRepository', () => {
  it('seeds default equipment and exercises on first load', async () => {
    const repo = new IndexedDBStorageRepository('test-seed-db');
    const state = await repo.initializeAndLoad();

    expect(state.equipment.length).toBe(DEFAULT_EQUIPMENT.length);
    expect(state.exercises.length).toBeGreaterThan(20);
    expect(state.activeSession).toBeNull();
    expect(state.settings.gymName).toBe('My Building Gym');
  });

  it('does NOT re-seed defaults if the user intentionally deletes every machine', async () => {
    const repo = new IndexedDBStorageRepository('test-delete-all-db');
    const initial = await repo.initializeAndLoad();

    for (const eq of initial.equipment) {
      await repo.deleteEquipment(eq.id);
    }

    const afterDelete = await repo.initializeAndLoad();
    expect(afterDelete.equipment).toEqual([]);
  });

  it('cascade-deletes custom exercises linked to a removed machine while keeping workout history', async () => {
    const repo = new IndexedDBStorageRepository('test-cascade-db');
    await repo.initializeAndLoad();

    await repo.saveEquipment({
      id: 'eq-custom-1',
      gymId: DEFAULT_GYM_ID,
      name: 'Custom Preacher Bench',
      category: 'machine',
      weightUnit: 'lbs',
      weightOptions: [20, 40, 60],
      isAvailable: true,
    });

    const customEx: Exercise = {
      id: 'ex-custom-preacher',
      name: 'Preacher Curl',
      equipmentId: 'eq-custom-1',
      block: 'strength',
      pattern: 'upper_isolation',
      repRange: [10, 12],
      visualKey: 'arm_curl',
      safetyCues: ['Keep upper arms on pad.', 'Control the lowering phase.'],
    };
    await repo.saveExercise(customEx);

    const loggedSession: WorkoutSession = {
      id: 'sess-1',
      gymId: DEFAULT_GYM_ID,
      status: 'completed',
      createdAt: '2026-11-26T10:00:00Z',
      completedAt: '2026-11-26T10:30:00Z',
      durationMin: 30,
      blocks: [],
    };
    await repo.saveWorkoutSession(loggedSession);

    await repo.deleteEquipment('eq-custom-1');
    const reloaded = await repo.initializeAndLoad();

    expect(reloaded.equipment.find((e) => e.id === 'eq-custom-1')).toBeUndefined();
    expect(reloaded.exercises.find((e) => e.id === 'ex-custom-preacher')).toBeUndefined();
    expect(reloaded.sessions.length).toBe(1);
  });

  it('persists and clears in-progress activeSession for mid-workout crash recovery', async () => {
    const repo = new IndexedDBStorageRepository('test-active-session-db');
    await repo.initializeAndLoad();

    const active: WorkoutSession = {
      id: 'sess-active',
      gymId: DEFAULT_GYM_ID,
      status: 'in_progress',
      createdAt: '2026-11-26T11:00:00Z',
      durationMin: 20,
      blocks: [],
    };
    await repo.saveActiveSession(active);

    const midState = await repo.initializeAndLoad();
    expect(midState.activeSession?.id).toBe('sess-active');

    await repo.saveActiveSession(null);
    const clearedState = await repo.initializeAndLoad();
    expect(clearedState.activeSession).toBeNull();
  });

  it('round-trips exportAll() and importAll() cleanly and marks legacy backups as onboarded', async () => {
    const sourceRepo = new IndexedDBStorageRepository('test-export-src');
    await sourceRepo.initializeAndLoad();
    await sourceRepo.saveSettings({
      userName: 'John',
      gymName: 'Skyline Gym',
      onboardingCompleted: true,
      driveBackupEnabled: true,
    });
    await sourceRepo.saveExerciseProgress({
      exerciseId: 'ex-machine-chest-press',
      currentWeight: 90,
      lastReps: 10,
      lastEffort: 'just_right',
      isCalibrated: false,
      source: 'logged',
      totalSessions: 4,
      updatedAt: '2026-11-26T12:00:00Z',
    });

    const exported = await sourceRepo.exportAll();

    const targetRepo = new IndexedDBStorageRepository('test-import-dest');
    await targetRepo.importAll(exported);
    const restored = await targetRepo.initializeAndLoad();

    expect(restored.settings.userName).toBe('John');
    expect(restored.settings.gymName).toBe('Skyline Gym');
    expect(restored.settings.onboardingCompleted).toBe(true);
    expect(restored.progress['ex-machine-chest-press']?.currentWeight).toBe(90);

    // Legacy v1 backup without settings field still sets onboardingCompleted: true
    const legacyBackup: GymExportData = { ...exported, settings: undefined };
    await targetRepo.importAll(legacyBackup);
    const legacyRestored = await targetRepo.initializeAndLoad();
    expect(legacyRestored.settings.onboardingCompleted).toBe(true);

    // Invalid backup version throws cleanly
    await expect(
      targetRepo.importAll({ version: 99 as 1, exportedAt: '', equipment: [], exercises: [], sessions: [], progress: [] })
    ).rejects.toThrow(/Unsupported/);
  });

  it('migrates legacy v1 installs to the v2 Matrix gym catalog while removing phantom eq-cable and keeping custom gear', async () => {
    const repo = new IndexedDBStorageRepository('test-v1-migration-db');
    // Simulate a legacy v1 install (importAll writes old equipment without defaultCatalogVersion=2 if we seed manually)
    await repo.saveEquipment({
      id: 'eq-cable',
      gymId: DEFAULT_GYM_ID,
      name: 'Cable / Functional Trainer',
      category: 'machine',
      weightUnit: 'lbs',
      weightOptions: [10, 20, 30],
      isAvailable: true,
    });
    await repo.saveEquipment({
      id: 'eq-chest-press',
      gymId: DEFAULT_GYM_ID,
      name: 'Chest Press Machine',
      category: 'machine',
      weightUnit: 'lbs',
      weightOptions: [15, 30, 45],
      isAvailable: false, // user had toggled this off -> must stay false!
    });
    await repo.saveEquipment({
      id: 'eq-user-custom',
      gymId: DEFAULT_GYM_ID,
      name: 'Ankle Weights',
      category: 'free_weight',
      weightUnit: 'lbs',
      weightOptions: [5, 10],
      isAvailable: true,
    });

    const migrated = await repo.initializeAndLoad();
    const ids = migrated.equipment.map((e) => e.id);

    expect(ids).not.toContain('eq-cable');
    expect(ids).toContain('eq-barbell-rack');
    expect(ids).toContain('eq-smith');
    expect(ids).toContain('eq-leg-ext-curl');
    expect(ids).toContain('eq-kettlebells');
    expect(ids).toContain('eq-trx');
    expect(ids).toContain('eq-user-custom');
    expect(migrated.equipment.find((e) => e.id === 'eq-chest-press')?.isAvailable).toBe(false);
    expect(migrated.equipment.find((e) => e.id === 'eq-chest-press')?.name).toContain('Matrix Multi-Press');
  });

  it('stores multiple gyms, temporary hotel visits, and timestamped ExerciseLogEntry records across deleteGym and backups', async () => {
    const repo = new IndexedDBStorageRepository('test-multigym-backup-db');
    await repo.initializeAndLoad();

    const officeGym: GymProfile = {
      id: 'gym-office',
      name: 'Office Fitness Center',
      isTemporary: false,
      createdAt: '2026-12-01T09:00:00Z',
    };
    const hotelGym: GymProfile = {
      id: 'gym-hotel-marriott',
      name: 'Marriott Hotel Gym',
      isTemporary: true,
      createdAt: '2026-12-02T07:00:00Z',
    };
    await repo.saveGym(officeGym);
    await repo.saveGym(hotelGym);

    await repo.saveEquipment({
      id: 'eq-hotel-db',
      gymId: hotelGym.id,
      name: 'Hotel Dumbbells & Bench',
      category: 'free_weight',
      weightUnit: 'lbs',
      weightOptions: [10, 20, 30, 40, 50],
      isAvailable: true,
    });

    const hotelCurl: Exercise = {
      id: 'ex-hotel-db-curl',
      name: 'Dumbbell Bicep Curls',
      equipmentId: 'eq-hotel-db',
      gymId: hotelGym.id,
      createdAt: '2026-12-02T07:00:00Z',
      block: 'strength',
      pattern: 'upper_isolation',
      repRange: [12, 15],
      visualKey: 'arm_curl',
      safetyCues: ['Pin elbows at sides.', 'Lower under control.'],
    };
    await repo.saveExercise(hotelCurl);

    await repo.saveSettings({
      userName: 'John',
      gymName: hotelGym.name,
      defaultGymId: officeGym.id,
      activeGymId: hotelGym.id,
      onboardingCompleted: true,
    });

    const hotelSession: WorkoutSession = {
      id: 'sess-hotel-1',
      gymId: hotelGym.id,
      gymName: hotelGym.name,
      isTemporaryGym: true,
      status: 'completed',
      createdAt: '2026-12-02T07:15:00Z',
      startedAt: '2026-12-02T07:15:10Z',
      completedAt: '2026-12-02T07:35:00Z',
      durationMin: 20,
      blocks: [
        {
          type: 'strength',
          title: 'Strength',
          estimatedMinutes: 12,
          exercises: [
            {
              instanceId: 'pe-hotel-1',
              exerciseId: hotelCurl.id,
              gymId: hotelGym.id,
              isFirstTime: false,
              startedAt: '2026-12-02T07:18:00Z',
              completedAt: '2026-12-02T07:22:00Z',
              effort: 'just_right',
              sets: [
                {
                  setNumber: 1,
                  targetReps: 15,
                  targetWeight: 25,
                  actualReps: 15,
                  actualWeight: 25,
                  completed: true,
                  completedAt: '2026-12-02T07:19:30Z',
                },
                {
                  setNumber: 2,
                  targetReps: 15,
                  targetWeight: 25,
                  actualReps: 14,
                  actualWeight: 25,
                  completed: true,
                  completedAt: '2026-12-02T07:21:45Z',
                },
              ],
            },
          ],
        },
      ],
    };

    const exMap = new Map<string, Exercise>(
      [...DEFAULT_EXERCISES, hotelCurl].map((e) => [e.id, e])
    );
    const eqMap = new Map(
      [
        ...DEFAULT_EQUIPMENT,
        {
          id: 'eq-hotel-db',
          gymId: hotelGym.id,
          name: 'Hotel Dumbbells & Bench',
          category: 'free_weight' as const,
          weightUnit: 'lbs' as const,
          weightOptions: [10, 20, 30, 40, 50],
          isAvailable: true,
        },
      ].map((e) => [e.id, e])
    );
    const logs = buildExerciseLogsFromSession(hotelSession, exMap, eqMap, hotelGym.name);

    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      sessionId: 'sess-hotel-1',
      exerciseId: 'ex-hotel-db-curl',
      exerciseName: 'Dumbbell Bicep Curls',
      gymId: 'gym-hotel-marriott',
      gymName: 'Marriott Hotel Gym',
      isTemporaryGym: true,
      startedAt: '2026-12-02T07:18:00Z',
      performedAt: '2026-12-02T07:22:00Z',
      setsCompleted: 2,
      topWeight: 25,
      totalReps: 29,
      effort: 'just_right',
    });

    await repo.saveWorkoutSession(hotelSession);
    await repo.saveExerciseLogs(logs);

    // Ending the hotel visit deletes the temporary gym & its equipment/custom exercise,
    // while preserving the completed session AND denormalized exercise analytics!
    await repo.deleteGym(hotelGym.id);
    await repo.saveSettings({
      userName: 'John',
      gymName: officeGym.name,
      defaultGymId: officeGym.id,
      activeGymId: officeGym.id,
      onboardingCompleted: true,
    });

    const afterEndVisit = await repo.initializeAndLoad();
    expect(afterEndVisit.gyms.map((g) => g.id)).toContain('gym-office');
    expect(afterEndVisit.gyms.map((g) => g.id)).not.toContain('gym-hotel-marriott');
    expect(afterEndVisit.equipment.find((e) => e.id === 'eq-hotel-db')).toBeUndefined();
    expect(afterEndVisit.sessions).toHaveLength(1);
    expect(afterEndVisit.exerciseLogs).toHaveLength(1);
    expect(afterEndVisit.exerciseLogs[0].gymName).toBe('Marriott Hotel Gym');

    // Full backup export + restore preserves all gyms, defaultGymId, activeGymId, and exerciseLogs
    const backup = await repo.exportAll();
    expect(backup.gyms?.map((g) => g.id)).toContain('gym-office');
    expect(backup.exerciseLogs).toHaveLength(1);

    const restoredRepo = new IndexedDBStorageRepository('test-multigym-restore-dest');
    await restoredRepo.importAll(backup);
    const restored = await restoredRepo.initializeAndLoad();

    expect(restored.settings.defaultGymId).toBe('gym-office');
    expect(restored.settings.activeGymId).toBe('gym-office');
    expect(restored.settings.gymName).toBe('Office Fitness Center');
    expect(restored.gyms.map((g) => g.id)).toContain('gym-office');
    expect(restored.exerciseLogs).toHaveLength(1);
    expect(restored.exerciseLogs[0]).toMatchObject({
      gymId: 'gym-hotel-marriott',
      gymName: 'Marriott Hotel Gym',
      isTemporaryGym: true,
      performedAt: '2026-12-02T07:22:00Z',
    });
  });

  it('auto-reconnects when iOS Safari closes the cached IDBDatabase handle during an OAuth popup or backgrounding', async () => {
    expect(
      isClosingDatabaseError(
        new DOMException(
          "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.",
          'InvalidStateError'
        )
      )
    ).toBe(true);
    expect(
      isClosingDatabaseError(new Error('Connection to Indexed Database server lost.'))
    ).toBe(true);
    expect(isClosingDatabaseError(new Error('Unsupported backup file format.'))).toBe(false);

    const repo = new IndexedDBStorageRepository('test-safari-closing-db');
    await repo.initializeAndLoad();

    // Simulate iOS WebKit closing the underlying IDBDatabase handle while cached in dbPromise
    const internalRepo = repo as unknown as {
      dbPromise: Promise<{ close: () => void; transaction: () => never }> | null;
    };
    const activeDb = await internalRepo.dbPromise!;
    activeDb.close();

    // Even if Safari hasn't fired onclose yet and throws InvalidStateError on the first transaction:
    let threwOnce = false;
    const staleProxy = new Proxy(activeDb, {
      get(target, prop, receiver) {
        if (prop === 'transaction' && !threwOnce) {
          threwOnce = true;
          return () => {
            throw new DOMException(
              "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.",
              'InvalidStateError'
            );
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    internalRepo.dbPromise = Promise.resolve(staleProxy);

    // saveSettings + exportAll must transparently reopen IndexedDB and succeed without throwing
    await repo.saveSettings({
      userName: 'John',
      gymName: 'The Arden Gym',
      onboardingCompleted: true,
      driveBackupEnabled: true,
    });

    const exported = await repo.exportAll();
    expect(threwOnce).toBe(true);
    expect(exported.settings?.userName).toBe('John');
    expect(exported.settings?.gymName).toBe('The Arden Gym');
    expect(exported.settings?.onboardingCompleted).toBe(true);
    expect(exported.settings?.driveBackupEnabled).toBe(true);

    // Even if IndexedDB is completely blocked (e.g., strict Private Mode), initializeAndLoad returns a working fallback state
    internalRepo.dbPromise = Promise.reject(new Error('IndexedDB disabled'));
    const fallback = await repo.initializeAndLoad();
    expect(fallback.equipment.length).toBeGreaterThan(0);
    expect(fallback.gyms).toHaveLength(1);
  });
});

