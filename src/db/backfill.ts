import { resolvePlane } from '../engine/balance';
import type { Exercise } from '../types/gym';

/**
 * Pure, idempotent backfill for persisted exercise rows (no IndexedDB imports, unit-testable).
 * - Existing explicit user plane/muscle tags are never overwritten.
 * - Default-library rows pick up upgraded visualKey, plane, and primaryMuscles from the library.
 * - Custom rows fall back to the pattern-derived plane.
 */
export function backfillExercise(row: Exercise, defaultsById: Map<string, Exercise>): Exercise {
  const def = defaultsById.get(row.id);
  const nextPlane = row.plane ?? def?.plane ?? resolvePlane(row);
  const nextMuscles =
    row.primaryMuscles && row.primaryMuscles.length > 0 ? row.primaryMuscles : def?.primaryMuscles;
  const nextVisualKey = def ? def.visualKey : row.visualKey;
  const nextLoadMode = row.loadMode ?? def?.loadMode;
  const nextRepUnit = row.repUnit ?? def?.repUnit;

  // Migrate legacy 8-rep library ranges up to updated 10–15 functional rep ranges
  const shouldUpgradeRepRange =
    Boolean(def) &&
    !row.isTimed &&
    def!.repRange[0] > row.repRange[0];
  const nextRepRange = shouldUpgradeRepRange && def ? def.repRange : row.repRange;

  // Migrate legacy confusing warm-up / dead-bug cues on existing installs while preserving custom renames
  const isLegacyWallSlides =
    row.id === 'ex-scapular-wall-slides' && row.name === 'Scapular Wall Slides & Arm Circles';
  const nextName = isLegacyWallSlides && def ? def.name : row.name;
  const shouldRefreshCues =
    Boolean(def) &&
    (isLegacyWallSlides ||
      (row.id === 'ex-dead-bug' && row.safetyCues[2]?.startsWith('Only lower your leg')));
  const nextCues = shouldRefreshCues && def ? def.safetyCues : row.safetyCues;

  const planeChanged = nextPlane !== row.plane && nextPlane !== undefined;
  const musclesChanged = nextMuscles !== row.primaryMuscles && nextMuscles !== undefined;
  const visualChanged = nextVisualKey !== row.visualKey;
  const loadModeChanged = nextLoadMode !== row.loadMode && nextLoadMode !== undefined;
  const repUnitChanged = nextRepUnit !== row.repUnit && nextRepUnit !== undefined;
  const repRangeChanged =
    nextRepRange[0] !== row.repRange[0] || nextRepRange[1] !== row.repRange[1];
  const nameChanged = nextName !== row.name;
  const cuesChanged = nextCues !== row.safetyCues;

  if (
    !planeChanged &&
    !musclesChanged &&
    !visualChanged &&
    !loadModeChanged &&
    !repUnitChanged &&
    !repRangeChanged &&
    !nameChanged &&
    !cuesChanged
  ) {
    return row;
  }

  return {
    ...row,
    name: nextName,
    repRange: nextRepRange,
    safetyCues: nextCues,
    visualKey: nextVisualKey,
    ...(nextPlane ? { plane: nextPlane } : {}),
    ...(nextMuscles ? { primaryMuscles: nextMuscles } : {}),
    ...(nextLoadMode ? { loadMode: nextLoadMode } : {}),
    ...(nextRepUnit ? { repUnit: nextRepUnit } : {}),
  };
}

/**
 * Backfills stored rows and appends any default exercises whose ids are not stored yet,
 * so future library additions and updated illustrations reach existing installs.
 * User-created exercises and customized names/cues are never replaced.
 */
export function mergeExercisesWithDefaults(
  stored: Exercise[],
  defaults: Exercise[]
): { merged: Exercise[]; changed: Exercise[] } {
  const defaultsById = new Map(defaults.map((d) => [d.id, d]));
  const storedIds = new Set(stored.map((s) => s.id));
  const changed: Exercise[] = [];

  const merged = stored.map((row) => {
    const next = backfillExercise(row, defaultsById);
    if (next !== row) changed.push(next);
    return next;
  });

  for (const d of defaults) {
    if (!storedIds.has(d.id)) {
      merged.push(d);
      changed.push(d);
    }
  }

  return { merged, changed };
}
