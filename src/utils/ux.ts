import { useEffect } from 'react';
import { getRecentCompletedSessions, resolvePlane } from '../engine/balance';
import type {
  Equipment,
  Exercise,
  MovementPlane,
  SessionIntensity,
  TargetArea,
  WorkoutSession,
} from '../types/gym';

/** Subtle haptic pulse on devices that support Vibration API (safe no-op on iOS/desktop). */
export function triggerHaptic(ms: number | number[] = 10): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore
  }
}

/** Keeps the phone display awake during an active workout session. */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        const wl = await navigator.wakeLock.request('screen');
        if (cancelled) {
          await wl.release();
          return;
        }
        sentinel = wl;
      } catch {
        // Ignore if battery saver or browser policy declines
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        void acquire();
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (sentinel) {
        void sentinel.release();
      }
    };
  }, [active]);
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Resolves whether an exercise uses 2 dumbbells (weight per hand), 1 single dumbbell/kettlebell,
 * or a total stack/barbell weight so the user never has to guess.
 */
export function resolveLoadMode(
  exercise: Exercise,
  equipment?: Equipment
): 'per_hand' | 'single' | 'stack' {
  if (exercise.loadMode) return exercise.loadMode;
  if (!equipment || equipment.weightOptions.length === 0) return 'stack';
  if (equipment.category === 'free_weight') {
    const eqName = equipment.name.toLowerCase();
    if (eqName.includes('barbell')) return 'stack';
    const exName = exercise.name.toLowerCase();
    if (
      exName.includes('single-arm') ||
      exName.includes('goblet') ||
      exName.includes('suitcase') ||
      exName.includes('russian twist') ||
      exName.includes('swing')
    ) {
      return 'single';
    }
    return 'per_hand';
  }
  return 'stack';
}

/**
 * Formats the weight dial & preview unit clearly (e.g., "lbs each" for 2 dumbbells,
 * "lbs (1 DB)" for a single dumbbell, or "lbs" for machines/barbells).
 */
export function formatWeightUnit(exercise: Exercise, equipment?: Equipment): string {
  const baseUnit = equipment?.weightUnit ?? 'lbs';
  const mode = resolveLoadMode(exercise, equipment);
  if (mode === 'per_hand') return `${baseUnit} each`;
  if (mode === 'single') {
    const eqName = (equipment?.name ?? '').toLowerCase();
    if (eqName.includes('kettlebell')) return `${baseUnit} (1 KB)`;
    if (eqName.includes('dumbbell')) return `${baseUnit} (1 DB)`;
    return `${baseUnit} (1 wt)`;
  }
  return baseUnit;
}

/**
 * Returns a short equipment clarify tag for free-weight exercises (e.g. "2 DBs · per hand").
 */
export function formatImplementHint(exercise: Exercise, equipment?: Equipment): string | null {
  if (!equipment || equipment.weightOptions.length === 0) return null;
  const mode = resolveLoadMode(exercise, equipment);
  const eqName = equipment.name.toLowerCase();
  if (mode === 'per_hand') {
    return eqName.includes('kettlebell') ? '2 KBs · per hand' : '2 DBs · per hand';
  }
  if (mode === 'single') {
    return eqName.includes('kettlebell') ? '1 Kettlebell' : '1 Dumbbell';
  }
  return null;
}

/**
 * Formats rep unit ("reps", "per leg", "per arm", "per side") so unilateral/alternating
 * movements like Dead Bug, Split Squat, and Single-Arm Row are completely unambiguous.
 */
export function formatRepUnit(exercise: Exercise): string {
  return exercise.repUnit ?? 'reps';
}

/**
 * Detects whether a weight array forms a uniform arithmetic progression (e.g. 15, 30, ..., 180).
 */
export function detectUniformRange(
  weightOptions: number[]
): { min: number; max: number; step: number } | null {
  const sorted = Array.from(new Set(weightOptions.filter((w) => Number.isFinite(w) && w > 0))).sort(
    (a, b) => a - b
  );
  if (sorted.length < 2) return null;
  const step = Number((sorted[1] - sorted[0]).toFixed(4));
  if (step <= 0) return null;

  for (let i = 2; i < sorted.length; i++) {
    if (Math.abs(sorted[i] - sorted[i - 1] - step) > 1e-3) {
      return null;
    }
  }
  return { min: sorted[0], max: sorted[sorted.length - 1], step };
}

/**
 * Expands a Start / Max / Step range into clean ascending weight options (capped at 100 steps).
 */
export function buildWeightsFromRange(min: number, max: number, step: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(step)) return [];
  if (min <= 0 || step <= 0 || max < min) return min > 0 && max === min ? [min] : [];

  const result: number[] = [];
  let current = min;
  while (current <= max + 1e-4 && result.length < 100) {
    result.push(Number(current.toFixed(2)));
    current += step;
  }
  return result;
}

/**
 * Summarizes an equipment weight array in one calm human phrase instead of 15+ raw database chips
 * (e.g. "15–180 lbs · 15 lb steps", "45–225 lbs · 13 settings", "Bodyweight", or "Duration-based").
 */
export function summarizeEquipmentWeights(
  item: Pick<Equipment, 'category' | 'weightUnit' | 'weightOptions'>
): string {
  const weights = Array.from(
    new Set(item.weightOptions.filter((w) => Number.isFinite(w) && w > 0))
  ).sort((a, b) => a - b);

  if (weights.length === 0) {
    return item.category === 'cardio' ? 'Duration-based' : 'Bodyweight';
  }
  if (weights.length === 1) {
    return `${weights[0]} ${item.weightUnit}`;
  }

  const uniform = detectUniformRange(weights);
  const stepUnit = item.weightUnit === 'lbs' ? 'lb' : 'kg';
  if (uniform) {
    return `${uniform.min}–${uniform.max} ${item.weightUnit} · ${uniform.step} ${stepUnit} steps`;
  }

  return `${weights[0]}–${weights[weights.length - 1]} ${item.weightUnit} · ${weights.length} settings`;
}

/**
 * Trims parenthetical station subtitles (e.g. "Matrix Multi-Press (Chest / Incline / Shoulder)" -> "Matrix Multi-Press")
 * so inline workout badges and session rows stay crisp on a single line.
 */
export function shortEquipmentName(name?: string): string {
  if (!name) return 'Mat & Floor Space';
  const trimmed = name.replace(/\s*\([^)]*\)\s*$/g, '').trim();
  return trimmed || name;
}

/**
 * Summarizes time-of-day workout habits and multi-location / travel gym rhythm from stored timestamps.
 */
export function computeTrainingRhythm(
  sessions: WorkoutSession[],
  exerciseLogs: { performedAt: string; gymId: string; isTemporaryGym?: boolean }[] = []
): {
  peakWindow: string | null;
  uniqueGymsCount: number;
  travelSessionsCount: number;
} {
  const completed = sessions.filter((s) => Boolean(s.completedAt));
  const timestamps =
    completed.length > 0
      ? completed.map((s) => s.startedAt ?? s.completedAt ?? s.createdAt)
      : exerciseLogs.map((l) => l.performedAt);

  let peakWindow: string | null = null;
  if (timestamps.length > 0) {
    const buckets: Record<'Mornings' | 'Midday' | 'Evenings' | 'Late Night', number> = {
      Mornings: 0,
      Midday: 0,
      Evenings: 0,
      'Late Night': 0,
    };
    for (const iso of timestamps) {
      const hr = new Date(iso).getHours();
      if (Number.isNaN(hr)) continue;
      if (hr >= 5 && hr < 11) buckets.Mornings += 1;
      else if (hr >= 11 && hr < 16) buckets.Midday += 1;
      else if (hr >= 16 && hr < 21) buckets.Evenings += 1;
      else buckets['Late Night'] += 1;
    }
    const sorted = Object.entries(buckets).sort((a, b) => b[1] - a[1]);
    if (sorted[0][1] > 0) {
      peakWindow = sorted[0][0];
    }
  }

  const gymKeys = new Set<string>();
  for (const s of completed) {
    gymKeys.add(s.gymId || s.gymName || 'default');
  }
  for (const l of exerciseLogs) {
    if (l.gymId) gymKeys.add(l.gymId);
  }

  const travelSessionsCount = completed.filter((s) => Boolean(s.isTemporaryGym)).length;

  return {
    peakWindow,
    uniqueGymsCount: gymKeys.size,
    travelSessionsCount,
  };
}

const PLANE_COACH_LABEL: Record<MovementPlane, string> = {
  horizontal_push: 'Chest & Press',
  vertical_push: 'Shoulders & Press',
  horizontal_pull: 'Back & Row',
  vertical_pull: 'Lats & Pull',
  squat: 'Legs & Squat',
  hinge: 'Glutes & Hinge',
};

export const TARGET_AREA_LABELS: Record<TargetArea, string> = {
  legs: 'Legs',
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  arms: 'Arms',
  abs: 'Abs',
};

const INTENSITY_DESC: Record<SessionIntensity, string> = {
  light: 'Light restorative pace',
  medium: 'Steady working effort',
  hard: 'High-volume push',
};

/**
 * Generates a calm, coach-voiced 1-line explanation of today's session plan.
 */
export function describeSessionFocus(
  session: WorkoutSession,
  exercises: Exercise[],
  recentSessions: WorkoutSession[]
): string {
  const targets = session.targets ?? [];
  const intensity = session.intensity ?? 'medium';

  if (targets.length > 0) {
    const areaNames = targets.map((t) => TARGET_AREA_LABELS[t]).join(' + ');
    return `${areaNames} · ${INTENSITY_DESC[intensity]}.`;
  }

  const strengthBlock = session.blocks.find((b) => b.type === 'strength');
  if (!strengthBlock || strengthBlock.exercises.length === 0) {
    return 'Mobility, cardio, and recovery flow.';
  }

  const exMap = new Map(exercises.map((e) => [e.id, e]));
  const labels: string[] = [];
  for (const pe of strengthBlock.exercises) {
    const plane = resolvePlane(exMap.get(pe.exerciseId));
    if (plane) {
      const label = PLANE_COACH_LABEL[plane];
      if (!labels.includes(label)) labels.push(label);
    }
  }

  const focusList = labels.slice(0, 3).join(' · ');
  const recentCount = getRecentCompletedSessions(recentSessions, 2).length;
  const paceSuffix = intensity !== 'medium' ? ` (${intensity})` : '';

  if (session.isTemporaryGym && session.gymName) {
    return `Tailored for ${session.gymName}${paceSuffix} — ${focusList.toLowerCase()}.`;
  }

  if (recentCount === 0) {
    return `${focusList}${paceSuffix} — balanced full-body baseline.`;
  }
  return `${focusList}${paceSuffix} — complements your last ${
    recentCount === 1 ? 'workout' : '2 workouts'
  }.`;
}

