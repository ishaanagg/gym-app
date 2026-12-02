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

const PLANE_SHORT_LABEL: Record<MovementPlane, string> = {
  horizontal_push: 'Chest Push',
  vertical_push: 'Overhead Push',
  horizontal_pull: 'Row Pull',
  vertical_pull: 'Vertical Pull',
  squat: 'Squat',
  hinge: 'Hinge',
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
 * Generates a calm, human-readable 1-line explanation of today's session plan.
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
      const label = PLANE_SHORT_LABEL[plane];
      if (!labels.includes(label)) labels.push(label);
    }
  }

  const focusList = labels.slice(0, 3).join(' · ');
  const recentCount = getRecentCompletedSessions(recentSessions, 2).length;
  const paceSuffix = intensity !== 'medium' ? ` (${intensity})` : '';

  if (recentCount === 0) {
    return `${focusList}${paceSuffix} — balanced full-body baseline.`;
  }
  return `${focusList}${paceSuffix} — complements your last ${
    recentCount === 1 ? 'workout' : '2 workouts'
  }.`;
}
