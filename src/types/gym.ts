export type EquipmentCategory = 'machine' | 'free_weight' | 'cardio' | 'bodyweight';

export type WeightUnit = 'lbs' | 'kg';

export type MovementPattern =
  | 'upper_push'
  | 'upper_pull'
  | 'upper_isolation'
  | 'lower_squat'
  | 'lower_hinge'
  | 'core'
  | 'cardio'
  | 'mobility'
  | 'stretch';

/** Strength movement plane used to balance sessions against recent history. */
export type MovementPlane =
  | 'horizontal_push'
  | 'vertical_push'
  | 'horizontal_pull'
  | 'vertical_pull'
  | 'squat'
  | 'hinge';

export type MuscleGroup =
  | 'chest'
  | 'shoulders'
  | 'triceps'
  | 'lats'
  | 'mid_back'
  | 'rear_delts'
  | 'biceps'
  | 'quads'
  | 'glutes'
  | 'hamstrings'
  | 'core';

/** User-selectable macro focus areas on Today screen. Empty array = Balanced full-body. */
export type TargetArea = 'legs' | 'chest' | 'back' | 'shoulders' | 'arms' | 'abs';

export type SessionIntensity = 'light' | 'medium' | 'hard';

export interface SessionOptions {
  targets?: TargetArea[];
  intensity?: SessionIntensity;
  gymId?: string;
  gymName?: string;
  isTemporaryGym?: boolean;
}

export type BlockType = 'warmup' | 'strength' | 'core' | 'cardio' | 'stretch';

export type SessionDuration = 20 | 30 | 45 | 60;

export type EffortRating = 'easy' | 'just_right' | 'too_hard';

export type SessionStatus = 'planned' | 'in_progress' | 'completed';

export type VisualKey =
  | 'cat_cow'
  | 'worlds_greatest'
  | 'squat_to_stand'
  | 'wall_slides'
  | 'chest_press'
  | 'pushup'
  | 'pike_pushup'
  | 'overhead_press'
  | 'lateral_raise'
  | 'lat_pulldown'
  | 'seated_row'
  | 'bent_row'
  | 'face_pull'
  | 'prone_ytw'
  | 'arm_curl'
  | 'tricep_extension'
  | 'squat'
  | 'leg_press'
  | 'leg_extension'
  | 'leg_curl'
  | 'lunge_split'
  | 'lateral_lunge'
  | 'hinge'
  | 'glute_bridge'
  | 'dead_bug'
  | 'core_plank'
  | 'core_rotation'
  | 'suitcase_carry'
  | 'cardio_stride'
  | 'bike_spin'
  | 'hip_flexor_stretch'
  | 'childs_pose'
  | 'chest_opener'
  | 'figure_four'
  | 'mobility_flow'
  | 'stretch_reach';

export type GymTemplateId = 'hotel' | 'commercial' | 'bodyweight';

export interface GymProfile {
  id: string;
  name: string;
  /** True for one-off or travel visits (e.g. a hotel gym) so your Default Gym stays untouched. */
  isTemporary?: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

export interface Equipment {
  id: string;
  gymId: string;
  name: string;
  category: EquipmentCategory;
  weightUnit: WeightUnit;
  /** Exact selectable weights in equipment's weightUnit (empty for bodyweight/cardio). */
  weightOptions: number[];
  isAvailable: boolean;
  notes?: string;
}

export type LoadMode = 'per_hand' | 'single' | 'stack';

export type RepUnit = 'reps' | 'per leg' | 'per arm' | 'per side';

export interface Exercise {
  id: string;
  name: string;
  equipmentId: string;
  /** Optional gym scope for custom or gym-specific auto-linked exercises. */
  gymId?: string;
  /** ISO timestamp when a custom or gym-specific exercise was created. */
  createdAt?: string;
  block: BlockType;
  pattern: MovementPattern;
  /** Optional; falls back to a default derived from `pattern` via resolvePlane(). */
  plane?: MovementPlane;
  primaryMuscles?: MuscleGroup[];
  repRange: [number, number];
  /** Clarifies whether weight is per hand (2 dumbbells), single implement (1 DB/KB), or machine stack. */
  loadMode?: LoadMode;
  /** Clarifies whether rep count is total reps or per leg / per arm / per side. */
  repUnit?: RepUnit;
  /** Used for timed exercises (warmup, cardio, stretches, planks). */
  durationSec?: number;
  isTimed?: boolean;
  visualKey: VisualKey;
  safetyCues: [string, string] | [string, string, string];
}

export interface PlannedSet {
  setNumber: number;
  targetWeight: number;
  targetReps: number;
  actualWeight: number;
  actualReps: number;
  completed: boolean;
  /** Exact ISO timestamp when this set was completed. */
  completedAt?: string;
}

export interface PlannedExercise {
  instanceId: string;
  exerciseId: string;
  isFirstTime: boolean;
  sets: PlannedSet[];
  effort?: EffortRating;
  /** Gym ID where this exercise was performed. */
  gymId?: string;
  /** Exact ISO timestamp when the user started logging this exercise. */
  startedAt?: string;
  /** Exact ISO timestamp when the user finished this exercise. */
  completedAt?: string;
}

export interface WorkoutBlock {
  type: BlockType;
  title: string;
  estimatedMinutes: number;
  exercises: PlannedExercise[];
}

export interface WorkoutSession {
  id: string;
  gymId: string;
  /** Snapshot of gym name at workout time (preserved even if a temporary gym is later removed). */
  gymName?: string;
  /** True if logged at a temporary/hotel gym. */
  isTemporaryGym?: boolean;
  status: SessionStatus;
  createdAt: string;
  /** Exact ISO timestamp when Begin Session was tapped. */
  startedAt?: string;
  /** Exact ISO timestamp when the session was finished and saved. */
  completedAt?: string;
  durationMin: SessionDuration;
  intensity?: SessionIntensity;
  targets?: TargetArea[];
  blocks: WorkoutBlock[];
}

export interface ExerciseProgress {
  exerciseId: string;
  currentWeight: number;
  lastReps: number;
  lastEffort: EffortRating;
  isCalibrated: boolean;
  source: 'default' | 'calibrated' | 'logged';
  totalSessions: number;
  /** Exact ISO timestamp when this exercise was last performed. */
  updatedAt: string;
  /** Gym ID where this exercise was most recently performed. */
  lastGymId?: string;
  /** Human-readable gym name where this exercise was most recently performed. */
  lastGymName?: string;
}

/**
 * Denormalized per-exercise analytics record persisted locally and in backups
 * so future analytics can slice volume, effort, time-of-day, and gym usage even
 * if temporary hotel gyms or custom machines are later deleted.
 */
export interface ExerciseLogEntry {
  id: string;
  sessionId: string;
  exerciseId: string;
  exerciseName: string;
  block: BlockType;
  gymId: string;
  gymName: string;
  isTemporaryGym: boolean;
  startedAt?: string;
  performedAt: string;
  durationSec?: number;
  setsCompleted: number;
  topWeight: number;
  weightUnit: WeightUnit;
  totalReps: number;
  effort?: EffortRating;
}

export interface AppSettings {
  userName: string;
  /** Synced with the currently active gym's name. */
  gymName: string;
  /** ID of the user's primary / home Default Gym. */
  defaultGymId?: string;
  /** ID of the gym currently selected (may be a saved gym or a temporary hotel gym). */
  activeGymId?: string;
  /** True once the user finishes or skips the first-run onboarding flow. */
  onboardingCompleted?: boolean;
  /** Plays 3-2-1 warning ticks and 0:00 completion chime on timers (defaults to true). */
  soundEnabled?: boolean;
  /** ISO timestamp of the last successful cloud backup (any provider). */
  lastCloudBackupAt?: string;
  /** Remembers that the user opted into Google Drive backup (no tokens are stored). */
  driveBackupEnabled?: boolean;
}

export interface GymExportData {
  version: 1;
  exportedAt: string;
  /** Saved and temporary gym profiles (optional when restoring older v1 backups). */
  gyms?: GymProfile[];
  equipment: Equipment[];
  exercises: Exercise[];
  sessions: WorkoutSession[];
  progress: ExerciseProgress[];
  /** Timestamped & gym-tagged exercise analytics ledger (optional on older v1 backups). */
  exerciseLogs?: ExerciseLogEntry[];
  /** Optional so older v1 backups (without settings) still import. */
  settings?: AppSettings;
}
