import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { mergeExercisesWithDefaults } from './backfill';
import { DEFAULT_EXERCISES } from '../data/defaultExercises';
import { DEFAULT_EQUIPMENT, DEFAULT_GYM_ID } from '../data/defaultInventory';
import type {
  AppSettings,
  Equipment,
  Exercise,
  ExerciseLogEntry,
  ExerciseProgress,
  GymExportData,
  GymProfile,
  WorkoutSession,
} from '../types/gym';

export interface LoadedGymState {
  gyms: GymProfile[];
  equipment: Equipment[];
  exercises: Exercise[];
  sessions: WorkoutSession[];
  progress: Record<string, ExerciseProgress>;
  exerciseLogs: ExerciseLogEntry[];
  activeSession: WorkoutSession | null;
  settings: AppSettings;
}

export const DEFAULT_SETTINGS: AppSettings = {
  userName: '',
  gymName: 'My Building Gym',
  defaultGymId: DEFAULT_GYM_ID,
  activeGymId: DEFAULT_GYM_ID,
};

/**
 * Extracts denormalized, timestamped, gym-tagged ExerciseLogEntry rows from a completed session
 * so analytics remain intact even if temporary hotel gyms or custom gear are later removed.
 */
export function buildExerciseLogsFromSession(
  session: WorkoutSession,
  exerciseMap: Map<string, Exercise>,
  equipmentMap: Map<string, Equipment>,
  fallbackGymName: string
): ExerciseLogEntry[] {
  const completedIso = session.completedAt ?? session.createdAt;
  const resolvedGymName = session.gymName || fallbackGymName || 'My Building Gym';
  const isTemp = Boolean(session.isTemporaryGym);
  const logs: ExerciseLogEntry[] = [];

  for (const block of session.blocks) {
    for (const pe of block.exercises) {
      const doneSets = pe.sets.filter((s) => s.completed);
      const hasWork = Boolean(pe.effort) || doneSets.length > 0;
      if (!hasWork) continue;

      const refSets = doneSets.length > 0 ? doneSets : pe.sets;
      const ex = exerciseMap.get(pe.exerciseId);
      const eq = ex ? equipmentMap.get(ex.equipmentId) : undefined;
      const topWeight = refSets.length > 0 ? Math.max(...refSets.map((s) => s.actualWeight)) : 0;
      const totalReps = ex?.isTimed
        ? 0
        : refSets.reduce((sum, s) => sum + s.actualReps, 0);

      const firstSetDoneAt = doneSets.find((s) => s.completedAt)?.completedAt;
      const lastSetDoneAt =
        doneSets.length > 0 ? doneSets[doneSets.length - 1].completedAt : undefined;

      logs.push({
        id: `log-${session.id}-${pe.instanceId}`,
        sessionId: session.id,
        exerciseId: pe.exerciseId,
        exerciseName: ex?.name ?? pe.exerciseId,
        block: block.type,
        gymId: pe.gymId ?? session.gymId ?? DEFAULT_GYM_ID,
        gymName: resolvedGymName,
        isTemporaryGym: isTemp,
        startedAt: pe.startedAt ?? firstSetDoneAt ?? session.startedAt ?? session.createdAt,
        performedAt: pe.completedAt ?? lastSetDoneAt ?? completedIso,
        ...(ex?.isTimed && ex.durationSec ? { durationSec: ex.durationSec } : {}),
        setsCompleted: refSets.length,
        topWeight,
        weightUnit: eq?.weightUnit ?? 'lbs',
        totalReps,
        ...(pe.effort ? { effort: pe.effort } : {}),
      });
    }
  }

  return logs;
}

export interface StorageRepository {
  initializeAndLoad(): Promise<LoadedGymState>;
  saveGym(gym: GymProfile): Promise<void>;
  /** Removes a gym plus its equipment and gym-specific custom exercises. Session & exercise analytics are preserved. */
  deleteGym(gymId: string): Promise<void>;
  saveEquipment(item: Equipment): Promise<void>;
  /** Removes a machine plus any custom exercises linked to it. History is kept. */
  deleteEquipment(id: string): Promise<void>;
  saveExercise(exercise: Exercise): Promise<void>;
  saveWorkoutSession(session: WorkoutSession): Promise<void>;
  saveExerciseProgress(entry: ExerciseProgress): Promise<void>;
  saveExerciseLogs(entries: ExerciseLogEntry[]): Promise<void>;
  saveActiveSession(session: WorkoutSession | null): Promise<void>;
  saveSettings(settings: AppSettings): Promise<void>;
  exportAll(): Promise<GymExportData>;
  importAll(data: GymExportData): Promise<void>;
}

interface GymDB extends DBSchema {
  gyms: {
    key: string;
    value: GymProfile;
  };
  equipment: {
    key: string;
    value: Equipment;
  };
  exercises: {
    key: string;
    value: Exercise;
  };
  sessions: {
    key: string;
    value: WorkoutSession;
  };
  progress: {
    key: string;
    value: ExerciseProgress;
  };
  exerciseLogs: {
    key: string;
    value: ExerciseLogEntry;
  };
  meta: {
    key: string;
    value: { key: string; value: unknown };
  };
}

const DB_NAME = 'gym-copilot-db';
const DB_VERSION = 3;
const ACTIVE_SESSION_KEY = 'activeSession';
const SETTINGS_KEY = 'settings';
/** Set once defaults are seeded so deleting every machine doesn't re-seed them on next load. */
const EQUIPMENT_SEEDED_KEY = 'equipmentSeeded';
/** Tracks default equipment lineup version so v1 installs upgrade to the real Matrix gym catalog once. */
const CATALOG_VERSION_KEY = 'defaultCatalogVersion';
const CURRENT_CATALOG_VERSION = 2;

const LEGACY_REMOVED_EQUIPMENT_IDS = new Set(['eq-cable']);
const LEGACY_REMOVED_EXERCISE_IDS = new Set([
  'ex-cable-chest-press',
  'ex-cable-face-pull',
  'ex-cable-tricep-pushdown',
  'ex-cable-overhead-tricep',
  'ex-cable-pull-through',
  'ex-cable-pallof',
]);

const SETTINGS_STORAGE_FALLBACK_KEY = 'kinetic.settings.v1';

/**
 * Detects iOS Safari / WebKit & Chromium errors thrown when an idle IDBDatabase handle
 * was closed while the tab/PWA was backgrounded (e.g., during Google OAuth or phone lock).
 */
export function isClosingDatabaseError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  const message = 'message' in err && typeof err.message === 'string' ? err.message : '';
  if (name === 'InvalidStateError') return true;
  return /database connection is clos(ing|ed)|connection to indexed database server lost|backing store/i.test(
    message
  );
}

export class IndexedDBStorageRepository implements StorageRepository {
  private dbPromise: Promise<IDBPDatabase<GymDB>> | null = null;
  private readonly dbName: string;

  constructor(dbName: string = DB_NAME) {
    this.dbName = dbName;
  }

  private readSettingsFallback(): Partial<AppSettings> {
    if (this.dbName !== DB_NAME || typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_FALLBACK_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeSettingsFallback(settings: AppSettings): void {
    if (this.dbName !== DB_NAME || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(SETTINGS_STORAGE_FALLBACK_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota / private mode restrictions
    }
  }

  private clearSettingsFallback(): void {
    if (this.dbName !== DB_NAME || typeof localStorage === 'undefined') return;
    try {
      localStorage.removeItem(SETTINGS_STORAGE_FALLBACK_KEY);
    } catch {
      // Ignore storage restrictions
    }
  }

  private resetConnection(db?: IDBPDatabase<GymDB> | null): void {
    this.dbPromise = null;
    if (db) {
      try {
        db.close();
      } catch {
        // Ignore errors when closing an already-closing handle
      }
    }
  }

  /** Clears all stores atomically so UI integration tests start from a fresh slate without deleteDatabase blocks. */
  async clearAllForTests(): Promise<void> {
    this.clearSettingsFallback();
    await this.withDB(async (db) => {
      const tx = db.transaction(
        ['gyms', 'equipment', 'exercises', 'sessions', 'progress', 'exerciseLogs', 'meta'],
        'readwrite'
      );
      await Promise.all([
        tx.objectStore('gyms').clear(),
        tx.objectStore('equipment').clear(),
        tx.objectStore('exercises').clear(),
        tx.objectStore('sessions').clear(),
        tx.objectStore('progress').clear(),
        tx.objectStore('exerciseLogs').clear(),
        tx.objectStore('meta').clear(),
      ]);
      await tx.done;
    });
  }

  private getDB(): Promise<IDBPDatabase<GymDB>> {
    if (!this.dbPromise) {
      const pending = openDB<GymDB>(this.dbName, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('gyms')) {
            db.createObjectStore('gyms', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('equipment')) {
            db.createObjectStore('equipment', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('exercises')) {
            db.createObjectStore('exercises', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('sessions')) {
            db.createObjectStore('sessions', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('progress')) {
            db.createObjectStore('progress', { keyPath: 'exerciseId' });
          }
          if (!db.objectStoreNames.contains('exerciseLogs')) {
            db.createObjectStore('exerciseLogs', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' });
          }
        },
        blocking: (_currentVersion, _blockedVersion, event) => {
          const target = event.target as IDBDatabase | null;
          target?.close();
          if (this.dbPromise === pending) {
            this.dbPromise = null;
          }
        },
        terminated: () => {
          if (this.dbPromise === pending) {
            this.dbPromise = null;
          }
        },
      })
        .then((db) => {
          db.addEventListener('close', () => {
            if (this.dbPromise === pending) {
              this.dbPromise = null;
            }
          });
          return db;
        })
        .catch((err) => {
          if (this.dbPromise === pending) {
            this.dbPromise = null;
          }
          throw err;
        });

      this.dbPromise = pending;
    }
    return this.dbPromise;
  }

  /**
   * Executes an IndexedDB operation and transparently re-opens the database if iOS Safari / WebKit
   * closed the underlying connection while the page was backgrounded (e.g. OAuth popup or screen lock).
   */
  private async withDB<T>(op: (db: IDBPDatabase<GymDB>) => Promise<T>): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      let db: IDBPDatabase<GymDB> | null = null;
      try {
        db = await this.getDB();
        return await op(db);
      } catch (err) {
        lastErr = err;
        if (!isClosingDatabaseError(err) || attempt === 2) {
          throw err;
        }
        this.resetConnection(db);
        await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
      }
    }
    throw lastErr;
  }

  private buildInMemoryFallbackState(): LoadedGymState {
    const rawSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...this.readSettingsFallback(),
    };
    const defaultGym: GymProfile = {
      id: DEFAULT_GYM_ID,
      name: rawSettings.gymName || 'My Building Gym',
      isTemporary: false,
      createdAt: new Date().toISOString(),
    };
    return {
      gyms: [defaultGym],
      equipment: DEFAULT_EQUIPMENT.map((item) => ({
        ...item,
        gymId: item.gymId ?? DEFAULT_GYM_ID,
        weightUnit: item.weightUnit ?? 'lbs',
      })),
      exercises: DEFAULT_EXERCISES,
      sessions: [],
      progress: {},
      exerciseLogs: [],
      activeSession: null,
      settings: {
        ...rawSettings,
        defaultGymId: DEFAULT_GYM_ID,
        activeGymId: DEFAULT_GYM_ID,
        gymName: defaultGym.name,
      },
    };
  }

  async initializeAndLoad(): Promise<LoadedGymState> {
    try {
      return await this.withDB((db) => this.loadFromDatabase(db));
    } catch {
      return this.buildInMemoryFallbackState();
    }
  }

  private async loadFromDatabase(db: IDBPDatabase<GymDB>): Promise<LoadedGymState> {
    let equipment = await db.getAll('equipment');
    const seeded = Boolean((await db.get('meta', EQUIPMENT_SEEDED_KEY))?.value);
    const catalogVersion = Number((await db.get('meta', CATALOG_VERSION_KEY))?.value ?? 0);

    if (equipment.length === 0 && !seeded) {
      const tx = db.transaction(['equipment', 'meta'], 'readwrite');
      await Promise.all(DEFAULT_EQUIPMENT.map((item) => tx.objectStore('equipment').put(item)));
      await tx.objectStore('meta').put({ key: EQUIPMENT_SEEDED_KEY, value: true });
      await tx.objectStore('meta').put({ key: CATALOG_VERSION_KEY, value: CURRENT_CATALOG_VERSION });
      await tx.done;
      equipment = DEFAULT_EQUIPMENT;
    } else if (catalogVersion < CURRENT_CATALOG_VERSION) {
      // One-time upgrade for existing v1 installs to the real Matrix building-gym lineup
      if (equipment.length > 0) {
        const existingById = new Map(equipment.map((item) => [item.id, item]));
        const defaultIds = new Set(DEFAULT_EQUIPMENT.map((d) => d.id));

        const migratedDefaults = DEFAULT_EQUIPMENT.map((def) => {
          const prev = existingById.get(def.id);
          return prev ? { ...def, isAvailable: prev.isAvailable } : def;
        });
        const preservedCustom = equipment.filter(
          (item) => !defaultIds.has(item.id) && !LEGACY_REMOVED_EQUIPMENT_IDS.has(item.id)
        );
        const nextEquipment = [...migratedDefaults, ...preservedCustom];

        const tx = db.transaction(['equipment', 'exercises', 'meta'], 'readwrite');
        for (const oldId of LEGACY_REMOVED_EQUIPMENT_IDS) {
          await tx.objectStore('equipment').delete(oldId);
        }
        for (const oldExId of LEGACY_REMOVED_EXERCISE_IDS) {
          await tx.objectStore('exercises').delete(oldExId);
        }
        for (const item of nextEquipment) {
          await tx.objectStore('equipment').put(item);
        }
        await tx.objectStore('meta').put({ key: EQUIPMENT_SEEDED_KEY, value: true });
        await tx.objectStore('meta').put({
          key: CATALOG_VERSION_KEY,
          value: CURRENT_CATALOG_VERSION,
        });
        await tx.done;
        equipment = nextEquipment;
      } else {
        await db.put('meta', { key: EQUIPMENT_SEEDED_KEY, value: true });
        await db.put('meta', { key: CATALOG_VERSION_KEY, value: CURRENT_CATALOG_VERSION });
      }
    }

    // Backfill schema fields added in v2+ for existing local rows
    equipment = equipment.map((item) => ({
      ...item,
      gymId: item.gymId ?? DEFAULT_GYM_ID,
      weightUnit: item.weightUnit ?? 'lbs',
    }));

    const storedExercises = (await db.getAll('exercises')).filter(
      (ex) => !LEGACY_REMOVED_EXERCISE_IDS.has(ex.id)
    );
    const { merged: exercises, changed } = mergeExercisesWithDefaults(
      storedExercises,
      DEFAULT_EXERCISES
    );
    if (changed.length > 0) {
      const tx = db.transaction('exercises', 'readwrite');
      await Promise.all(changed.map((ex) => tx.store.put(ex)));
      await tx.done;
    }

    const settingsMeta = await db.get('meta', SETTINGS_KEY);
    const rawSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...this.readSettingsFallback(),
      ...((settingsMeta?.value as Partial<AppSettings> | undefined) ?? {}),
    };

    let gyms = await db.getAll('gyms');
    if (gyms.length === 0) {
      const initialGym: GymProfile = {
        id: DEFAULT_GYM_ID,
        name: rawSettings.gymName || 'My Building Gym',
        isTemporary: false,
        createdAt: new Date().toISOString(),
      };
      await db.put('gyms', initialGym);
      gyms = [initialGym];
    }

    const gymById = new Map(gyms.map((g) => [g.id, g]));
    const resolvedDefaultGymId =
      rawSettings.defaultGymId && gymById.has(rawSettings.defaultGymId)
        ? rawSettings.defaultGymId
        : (gyms.find((g) => !g.isTemporary) ?? gyms[0]).id;

    const resolvedActiveGymId =
      rawSettings.activeGymId && gymById.has(rawSettings.activeGymId)
        ? rawSettings.activeGymId
        : resolvedDefaultGymId;

    const activeGym = gymById.get(resolvedActiveGymId) ?? gyms[0];

    const settings: AppSettings = {
      ...rawSettings,
      defaultGymId: resolvedDefaultGymId,
      activeGymId: resolvedActiveGymId,
      gymName: activeGym.name,
    };

    const sessions = (await db.getAll('sessions'))
      .map((s) => {
        const sGymId = s.gymId ?? DEFAULT_GYM_ID;
        return {
          ...s,
          gymId: sGymId,
          gymName: s.gymName ?? gymById.get(sGymId)?.name ?? rawSettings.gymName,
          status: s.status ?? (s.completedAt ? 'completed' : 'planned'),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const progressList = await db.getAll('progress');
    const progress: Record<string, ExerciseProgress> = {};
    for (const p of progressList) {
      progress[p.exerciseId] = {
        ...p,
        isCalibrated: p.isCalibrated ?? false,
        source: p.source ?? 'logged',
      };
    }

    let exerciseLogs = await db.getAll('exerciseLogs');
    if (exerciseLogs.length === 0 && sessions.some((s) => Boolean(s.completedAt))) {
      const exMap = new Map(exercises.map((e) => [e.id, e]));
      const eqMap = new Map(equipment.map((e) => [e.id, e]));
      const backfilledLogs: ExerciseLogEntry[] = [];
      for (const s of sessions) {
        if (!s.completedAt) continue;
        const gName = s.gymName ?? gymById.get(s.gymId)?.name ?? settings.gymName;
        backfilledLogs.push(...buildExerciseLogsFromSession(s, exMap, eqMap, gName));
      }
      if (backfilledLogs.length > 0) {
        const tx = db.transaction('exerciseLogs', 'readwrite');
        await Promise.all(backfilledLogs.map((entry) => tx.store.put(entry)));
        await tx.done;
        exerciseLogs = backfilledLogs;
      }
    }
    exerciseLogs.sort(
      (a, b) => new Date(b.performedAt).getTime() - new Date(a.performedAt).getTime()
    );

    const activeMeta = await db.get('meta', ACTIVE_SESSION_KEY);
    const activeSession = (activeMeta?.value as WorkoutSession | undefined) ?? null;

    return {
      gyms,
      equipment,
      exercises,
      sessions,
      progress,
      exerciseLogs,
      activeSession,
      settings,
    };
  }

  async saveGym(gym: GymProfile): Promise<void> {
    await this.withDB((db) => db.put('gyms', gym));
  }

  async deleteGym(gymId: string): Promise<void> {
    await this.withDB(async (db) => {
      const defaultExIds = new Set(DEFAULT_EXERCISES.map((e) => e.id));
      const gymEquipment = (await db.getAll('equipment')).filter((eq) => eq.gymId === gymId);
      const gymEquipmentIds = new Set(gymEquipment.map((eq) => eq.id));
      const linkedExercises = (await db.getAll('exercises')).filter(
        (ex) => (ex.gymId === gymId || gymEquipmentIds.has(ex.equipmentId)) && !defaultExIds.has(ex.id)
      );

      const tx = db.transaction(['gyms', 'equipment', 'exercises'], 'readwrite');
      await tx.objectStore('gyms').delete(gymId);
      for (const eq of gymEquipment) {
        await tx.objectStore('equipment').delete(eq.id);
      }
      for (const ex of linkedExercises) {
        await tx.objectStore('exercises').delete(ex.id);
      }
      await tx.done;
    });
  }

  async saveEquipment(item: Equipment): Promise<void> {
    await this.withDB((db) => db.put('equipment', item));
  }

  async deleteEquipment(id: string): Promise<void> {
    await this.withDB(async (db) => {
      const defaultIds = new Set(DEFAULT_EXERCISES.map((e) => e.id));
      const linkedCustom = (await db.getAll('exercises')).filter(
        (ex) => ex.equipmentId === id && !defaultIds.has(ex.id)
      );
      const tx = db.transaction(['equipment', 'exercises'], 'readwrite');
      await tx.objectStore('equipment').delete(id);
      for (const ex of linkedCustom) await tx.objectStore('exercises').delete(ex.id);
      await tx.done;
    });
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    this.writeSettingsFallback(settings);
    await this.withDB(async (db) => {
      const tx = db.transaction(['gyms', 'meta'], 'readwrite');
      const targetGymId = settings.activeGymId || settings.defaultGymId || DEFAULT_GYM_ID;
      const trimmedName = settings.gymName?.trim();
      if (trimmedName) {
        const existingGym = await tx.objectStore('gyms').get(targetGymId);
        if (existingGym && existingGym.name !== trimmedName) {
          await tx.objectStore('gyms').put({ ...existingGym, name: trimmedName });
        }
      }
      await tx.objectStore('meta').put({ key: SETTINGS_KEY, value: settings });
      await tx.done;
    });
  }

  async saveExercise(exercise: Exercise): Promise<void> {
    await this.withDB((db) => db.put('exercises', exercise));
  }

  async saveWorkoutSession(session: WorkoutSession): Promise<void> {
    await this.withDB((db) => db.put('sessions', session));
  }

  async saveExerciseProgress(entry: ExerciseProgress): Promise<void> {
    await this.withDB((db) => db.put('progress', entry));
  }

  async saveExerciseLogs(entries: ExerciseLogEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.withDB(async (db) => {
      const tx = db.transaction('exerciseLogs', 'readwrite');
      await Promise.all(entries.map((entry) => tx.store.put(entry)));
      await tx.done;
    });
  }

  async saveActiveSession(session: WorkoutSession | null): Promise<void> {
    await this.withDB(async (db) => {
      if (session === null) {
        await db.delete('meta', ACTIVE_SESSION_KEY);
      } else {
        await db.put('meta', { key: ACTIVE_SESSION_KEY, value: session });
      }
    });
  }

  async exportAll(): Promise<GymExportData> {
    const { gyms, equipment, exercises, sessions, progress, exerciseLogs, settings } =
      await this.initializeAndLoad();
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      gyms,
      equipment,
      exercises,
      sessions,
      progress: Object.values(progress),
      exerciseLogs,
      settings,
    };
  }

  async importAll(data: GymExportData): Promise<void> {
    if (!data || data.version !== 1) {
      throw new Error('Unsupported backup file format.');
    }
    const importedSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...(data.settings ?? {}),
      onboardingCompleted: true,
    };
    this.writeSettingsFallback(importedSettings);

    await this.withDB(async (db) => {
      const tx = db.transaction(
        ['gyms', 'equipment', 'exercises', 'sessions', 'progress', 'exerciseLogs', 'meta'],
        'readwrite'
      );
      await Promise.all([
        tx.objectStore('gyms').clear(),
        tx.objectStore('equipment').clear(),
        tx.objectStore('exercises').clear(),
        tx.objectStore('sessions').clear(),
        tx.objectStore('progress').clear(),
        tx.objectStore('exerciseLogs').clear(),
        tx.objectStore('meta').clear(),
      ]);

      const importedGyms: GymProfile[] =
        data.gyms && data.gyms.length > 0
          ? data.gyms
          : [
              {
                id: DEFAULT_GYM_ID,
                name: importedSettings.gymName || 'My Building Gym',
                isTemporary: false,
                createdAt: data.exportedAt || new Date().toISOString(),
              },
            ];

      for (const g of importedGyms) await tx.objectStore('gyms').put(g);
      for (const item of data.equipment ?? []) await tx.objectStore('equipment').put(item);
      for (const ex of data.exercises ?? []) await tx.objectStore('exercises').put(ex);
      for (const s of data.sessions ?? []) await tx.objectStore('sessions').put(s);
      for (const p of data.progress ?? []) await tx.objectStore('progress').put(p);
      for (const log of data.exerciseLogs ?? []) await tx.objectStore('exerciseLogs').put(log);

      await tx.objectStore('meta').put({ key: EQUIPMENT_SEEDED_KEY, value: true });
      await tx.objectStore('meta').put({ key: CATALOG_VERSION_KEY, value: CURRENT_CATALOG_VERSION });
      await tx.objectStore('meta').put({
        key: SETTINGS_KEY,
        value: importedSettings,
      });
      await tx.done;
    });
  }
}

export const storageRepo = new IndexedDBStorageRepository();
