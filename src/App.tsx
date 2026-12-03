import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  Dumbbell,
  Flame,
  Luggage,
  Settings as SettingsIcon,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { MyGymView } from './components/MyGymView';
import { OnboardingView } from './components/OnboardingView';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';
import { TodayView } from './components/TodayView';
import { WorkoutPlayer } from './components/WorkoutPlayer';
import { DEFAULT_GYM_ID } from './data/defaultInventory';
import {
  buildExercisesForEquipment,
  createGymEquipmentFromTemplate,
} from './data/knowledgeBase';
import {
  buildExerciseLogsFromSession,
  DEFAULT_SETTINGS,
  storageRepo,
} from './db/storage';
import {
  buildPlannedExercise,
  computeUpdatedProgress,
  generateWorkoutSession,
  insertExerciseIntoSession,
} from './engine/workoutGenerator';
import { googleDriveBackup } from './sync/googleDrive';
import type {
  AppSettings,
  BlockType,
  Equipment,
  Exercise,
  ExerciseLogEntry,
  ExerciseProgress,
  GymProfile,
  GymTemplateId,
  SessionDuration,
  SessionIntensity,
  TargetArea,
  WorkoutSession,
} from './types/gym';
import { useBackGuard } from './utils/backNavigation';
import { triggerHaptic } from './utils/ux';

type Tab = 'today' | 'progress' | 'gym' | 'settings';

function scopeCatalogToGym(
  gymId: string,
  allEquipment: Equipment[],
  allExercises: Exercise[]
): { gymEq: Equipment[]; gymEx: Exercise[] } {
  const gymEq = allEquipment.filter((e) => e.gymId === gymId);
  const gymEqIds = new Set(gymEq.map((e) => e.id));
  const gymEx = allExercises.filter(
    (ex) => gymEqIds.has(ex.equipmentId) || ex.equipmentId === 'eq-mat'
  );
  return { gymEq, gymEx };
}

export function App() {
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('today');
  const [duration, setDuration] = useState<SessionDuration>(30);
  const [intensity, setIntensity] = useState<SessionIntensity>('medium');
  const [targets, setTargets] = useState<TargetArea[]>([]);

  const [gyms, setGyms] = useState<GymProfile[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [progress, setProgress] = useState<Record<string, ExerciseProgress>>({});
  const [exerciseLogs, setExerciseLogs] = useState<ExerciseLogEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [plannedSession, setPlannedSession] = useState<WorkoutSession | null>(null);
  const [inProgressSession, setInProgressSession] = useState<WorkoutSession | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showGymSwitcher, setShowGymSwitcher] = useState(false);
  const pendingDriveSyncRef = useRef(false);

  const defaultGymId = settings.defaultGymId ?? DEFAULT_GYM_ID;
  const activeGymId = settings.activeGymId ?? defaultGymId;

  const activeGym: GymProfile = useMemo(() => {
    return (
      gyms.find((g) => g.id === activeGymId) ??
      gyms[0] ?? {
        id: DEFAULT_GYM_ID,
        name: settings.gymName || 'My Building Gym',
        isTemporary: false,
        createdAt: '',
      }
    );
  }, [gyms, activeGymId, settings.gymName]);

  const defaultGym: GymProfile = useMemo(() => {
    return gyms.find((g) => g.id === defaultGymId) ?? gyms[0] ?? activeGym;
  }, [gyms, defaultGymId, activeGym]);

  const { gymEq: activeEquipment, gymEx: activeExercises } = useMemo(
    () => scopeCatalogToGym(activeGym.id, equipment, exercises),
    [activeGym.id, equipment, exercises]
  );

  const applyLoadedState = useCallback(
    (data: Awaited<ReturnType<typeof storageRepo.initializeAndLoad>>) => {
      const alreadyActive =
        Boolean(data.settings.onboardingCompleted) ||
        data.sessions.length > 0 ||
        Boolean(data.settings.userName) ||
        data.settings.gymName !== 'My Building Gym';

      const resolvedActiveGymId =
        data.settings.activeGymId ?? data.settings.defaultGymId ?? DEFAULT_GYM_ID;
      const resolvedGym =
        data.gyms.find((g) => g.id === resolvedActiveGymId) ?? data.gyms[0];
      const { gymEq, gymEx } = scopeCatalogToGym(
        resolvedGym.id,
        data.equipment,
        data.exercises
      );

      if (data.settings.driveBackupEnabled) {
        googleDriveBackup.warmClient();
      }

      setGyms(data.gyms);
      setEquipment(data.equipment);
      setExercises(data.exercises);
      setSessions(data.sessions);
      setProgress(data.progress);
      setExerciseLogs(data.exerciseLogs);
      setSettings(
        alreadyActive ? { ...data.settings, onboardingCompleted: true } : data.settings
      );
      setInProgressSession(data.activeSession);
      setPlannedSession(
        generateWorkoutSession(
          30,
          gymEq,
          gymEx,
          data.sessions,
          data.progress,
          Math.random,
          () => new Date(),
          {
            targets: [],
            intensity: 'medium',
            gymId: resolvedGym.id,
            gymName: resolvedGym.name,
            isTemporaryGym: Boolean(resolvedGym.isTemporary),
          }
        )
      );
    },
    []
  );

  const hydrateFromStorage = useCallback(async () => {
    const data = await storageRepo.initializeAndLoad();
    applyLoadedState(data);
  }, [applyLoadedState]);

  useEffect(() => {
    let mounted = true;
    storageRepo
      .initializeAndLoad()
      .then((data) => {
        if (!mounted) return;
        applyLoadedState(data);
        setLoading(false);
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [applyLoadedState]);

  const rebuildPlan = (
    nextDuration: SessionDuration,
    nextTargets: TargetArea[],
    nextIntensity: SessionIntensity,
    allEq = equipment,
    allEx = exercises,
    targetGym: GymProfile = activeGym,
    sess = sessions,
    prog = progress
  ) => {
    const { gymEq, gymEx } = scopeCatalogToGym(targetGym.id, allEq, allEx);
    setPlannedSession(
      generateWorkoutSession(
        nextDuration,
        gymEq,
        gymEx,
        sess,
        prog,
        Math.random,
        () => new Date(),
        {
          targets: nextTargets,
          intensity: nextIntensity,
          gymId: targetGym.id,
          gymName: targetGym.name,
          isTemporaryGym: Boolean(targetGym.isTemporary),
        }
      )
    );
  };

  const handleChangeDuration = (newDuration: SessionDuration) => {
    setDuration(newDuration);
    rebuildPlan(newDuration, targets, intensity);
  };

  const handleChangeIntensity = (newIntensity: SessionIntensity) => {
    setIntensity(newIntensity);
    rebuildPlan(duration, targets, newIntensity);
  };

  const handleToggleTarget = (area: TargetArea) => {
    const nextTargets = targets.includes(area)
      ? targets.filter((t) => t !== area)
      : [...targets, area];
    setTargets(nextTargets);
    rebuildPlan(duration, nextTargets, intensity);
  };

  const handleClearTargets = () => {
    setTargets([]);
    rebuildPlan(duration, [], intensity);
  };

  const handleRegenerate = () => {
    rebuildPlan(duration, targets, intensity);
  };

  const handleSwapExercise = (
    blockType: BlockType,
    instanceId: string,
    newExercise: Exercise
  ) => {
    if (!plannedSession) return;
    const eqMap = new Map(equipment.map((e) => [e.id, e]));
    const activeIntensity = plannedSession.intensity ?? intensity;

    const updated: WorkoutSession = {
      ...plannedSession,
      blocks: plannedSession.blocks.map((b) => {
        if (b.type !== blockType) return b;
        return {
          ...b,
          exercises: b.exercises.map((pe) => {
            if (pe.instanceId !== instanceId) return pe;
            return {
              ...buildPlannedExercise(
                newExercise,
                eqMap,
                progress,
                pe.sets.length,
                Math.random,
                activeIntensity
              ),
              gymId: plannedSession.gymId,
            };
          }),
        };
      }),
    };

    setPlannedSession(updated);
    if (isPlaying) {
      setInProgressSession(updated);
      void storageRepo.saveActiveSession(updated);
    }
  };

  const handleAddExercise = (newExercise: Exercise, afterInstanceId?: string): number => {
    if (!plannedSession) return 0;
    const eqMap = new Map(equipment.map((e) => [e.id, e]));
    const { updatedSession, insertedStepIndex } = insertExerciseIntoSession(
      plannedSession,
      newExercise,
      eqMap,
      progress,
      afterInstanceId,
      Math.random
    );

    setPlannedSession(updatedSession);
    if (isPlaying) {
      setInProgressSession(updatedSession);
      void storageRepo.saveActiveSession(updatedSession);
    }
    return insertedStepIndex;
  };

  const handleStartWorkout = async () => {
    if (!plannedSession) return;
    const nowIso = new Date().toISOString();
    const started: WorkoutSession = {
      ...plannedSession,
      gymId: activeGym.id,
      gymName: activeGym.name,
      isTemporaryGym: Boolean(activeGym.isTemporary),
      status: 'in_progress',
      startedAt: plannedSession.startedAt ?? nowIso,
    };
    setPlannedSession(started);
    setInProgressSession(started);
    setIsPlaying(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await storageRepo.saveActiveSession(started);
  };

  const handleResumeWorkout = () => {
    if (!inProgressSession) return;
    setPlannedSession(inProgressSession);
    setIsPlaying(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDiscardInProgress = async () => {
    setInProgressSession(null);
    await storageRepo.saveActiveSession(null);
  };

  const handleUpdateActiveSession = (updated: WorkoutSession) => {
    setPlannedSession(updated);
    setInProgressSession(updated);
    void storageRepo.saveActiveSession(updated);
  };

  const handleFinishWorkout = async (completed: WorkoutSession) => {
    const completedIso = completed.completedAt ?? new Date().toISOString();
    const sessionGym = gyms.find((g) => g.id === completed.gymId) ?? activeGym;

    const finalized: WorkoutSession = {
      ...completed,
      gymId: sessionGym.id,
      gymName: completed.gymName ?? sessionGym.name,
      isTemporaryGym: completed.isTemporaryGym ?? Boolean(sessionGym.isTemporary),
      status: 'completed',
      startedAt: completed.startedAt ?? completed.createdAt,
      completedAt: completedIso,
    };
    await storageRepo.saveWorkoutSession(finalized);
    await storageRepo.saveActiveSession(null);

    const updatedGym: GymProfile = { ...sessionGym, lastUsedAt: completedIso };
    await storageRepo.saveGym(updatedGym);
    setGyms((prev) => prev.map((g) => (g.id === updatedGym.id ? updatedGym : g)));

    const isLightSession = finalized.intensity === 'light';
    const updatedProgress = { ...progress };

    for (const block of finalized.blocks) {
      if (block.type !== 'strength' && block.type !== 'core') continue;
      for (const pe of block.exercises) {
        const hasActivity = pe.effort || pe.sets.some((s) => s.completed);
        if (!hasActivity) continue;
        const nextEntry = computeUpdatedProgress(pe, pe.effort ?? 'just_right');
        const prevEntry = updatedProgress[pe.exerciseId];
        nextEntry.totalSessions = (prevEntry?.totalSessions ?? 0) + 1;
        nextEntry.updatedAt = pe.completedAt ?? completedIso;
        nextEntry.lastGymId = finalized.gymId;
        nextEntry.lastGymName = finalized.gymName;

        // Safeguard: deliberate Light recovery days never overwrite a higher normal working weight downward
        if (isLightSession && prevEntry && prevEntry.currentWeight > nextEntry.currentWeight) {
          nextEntry.currentWeight = prevEntry.currentWeight;
          nextEntry.lastReps = prevEntry.lastReps;
          nextEntry.lastEffort = prevEntry.lastEffort;
        }

        updatedProgress[pe.exerciseId] = nextEntry;
        await storageRepo.saveExerciseProgress(nextEntry);
      }
    }

    const exMap = new Map(exercises.map((e) => [e.id, e]));
    const eqMap = new Map(equipment.map((e) => [e.id, e]));
    const sessionLogs = buildExerciseLogsFromSession(
      finalized,
      exMap,
      eqMap,
      finalized.gymName ?? sessionGym.name
    );
    await storageRepo.saveExerciseLogs(sessionLogs);

    const nextSessions = [finalized, ...sessions];
    setSessions(nextSessions);
    setProgress(updatedProgress);
    setExerciseLogs((prev) => [...sessionLogs, ...prev]);
    setInProgressSession(null);
    setPlannedSession(finalized);

    if (settings.driveBackupEnabled) {
      if (googleDriveBackup.isConnected()) {
        pendingDriveSyncRef.current = false;
        try {
          const { savedAt } = await googleDriveBackup.backup(await storageRepo.exportAll());
          await handleSaveSettings({ ...settings, lastCloudBackupAt: savedAt });
        } catch {
          pendingDriveSyncRef.current = true;
        }
      } else {
        pendingDriveSyncRef.current = true;
      }
    }
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const resolvedGymId = next.activeGymId ?? settings.activeGymId ?? defaultGymId;
    const currentGym = gyms.find((g) => g.id === resolvedGymId);
    let renamedGym: GymProfile | null = null;
    if (currentGym && next.gymName && next.gymName !== currentGym.name) {
      renamedGym = { ...currentGym, name: next.gymName };
      setGyms((prev) => prev.map((g) => (g.id === renamedGym!.id ? renamedGym! : g)));
      if (resolvedGymId === activeGym.id) {
        rebuildPlan(duration, targets, intensity, equipment, exercises, renamedGym);
      }
    }
    setSettings(next);
    if (renamedGym) {
      await storageRepo.saveGym(renamedGym);
    }
    await storageRepo.saveSettings(next);
  };

  const handleRenameGym = async (gymId: string, nextName: string) => {
    const targetGym = gyms.find((g) => g.id === gymId);
    const cleaned = nextName.trim();
    if (!targetGym || !cleaned) return;
    const renamed: GymProfile = { ...targetGym, name: cleaned };
    await storageRepo.saveGym(renamed);
    setGyms((prev) => prev.map((g) => (g.id === gymId ? renamed : g)));

    if (gymId === activeGym.id) {
      const nextSettings: AppSettings = { ...settings, gymName: cleaned };
      setSettings(nextSettings);
      await storageRepo.saveSettings(nextSettings);
      rebuildPlan(duration, targets, intensity, equipment, exercises, renamed);
    }
  };

  const handleSelectGym = async (gymId: string) => {
    const targetGym = gyms.find((g) => g.id === gymId);
    if (!targetGym) return;
    const nextSettings: AppSettings = {
      ...settings,
      activeGymId: targetGym.id,
      gymName: targetGym.name,
    };
    setSettings(nextSettings);
    await storageRepo.saveSettings(nextSettings);
    rebuildPlan(duration, targets, intensity, equipment, exercises, targetGym);
  };

  const handleSetDefaultGym = async (gymId: string) => {
    const targetGym = gyms.find((g) => g.id === gymId);
    if (!targetGym) return;
    const permanentGym: GymProfile = { ...targetGym, isTemporary: false };
    await storageRepo.saveGym(permanentGym);
    setGyms((prev) => prev.map((g) => (g.id === gymId ? permanentGym : g)));

    const nextSettings: AppSettings = {
      ...settings,
      defaultGymId: gymId,
      activeGymId: gymId,
      gymName: permanentGym.name,
    };
    setSettings(nextSettings);
    await storageRepo.saveSettings(nextSettings);
  };

  const handleCreateGym = async (opts: {
    name: string;
    isTemporary: boolean;
    template: GymTemplateId;
    makeDefault: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    const newGymId = `gym-${Math.random().toString(36).slice(2, 8)}`;
    const newGym: GymProfile = {
      id: newGymId,
      name: opts.name,
      isTemporary: opts.isTemporary,
      createdAt: nowIso,
      lastUsedAt: nowIso,
    };

    const { equipment: seededEq, exercises: seededEx } = createGymEquipmentFromTemplate(
      newGymId,
      opts.template,
      nowIso
    );

    await storageRepo.saveGym(newGym);
    await Promise.all(seededEq.map((eq) => storageRepo.saveEquipment(eq)));
    await Promise.all(seededEx.map((ex) => storageRepo.saveExercise(ex)));

    const nextGyms = [...gyms, newGym];
    const nextEquipment = [...equipment, ...seededEq];
    const nextExercises = [...exercises, ...seededEx];
    const nextDefaultGymId = opts.makeDefault && !opts.isTemporary ? newGymId : defaultGymId;

    const nextSettings: AppSettings = {
      ...settings,
      defaultGymId: nextDefaultGymId,
      activeGymId: newGymId,
      gymName: newGym.name,
    };

    setGyms(nextGyms);
    setEquipment(nextEquipment);
    setExercises(nextExercises);
    setSettings(nextSettings);
    await storageRepo.saveSettings(nextSettings);
    rebuildPlan(duration, targets, intensity, nextEquipment, nextExercises, newGym);
  };

  const handlePromoteTemporaryGym = async (gymId: string) => {
    const targetGym = gyms.find((g) => g.id === gymId);
    if (!targetGym) return;
    const promoted: GymProfile = { ...targetGym, isTemporary: false };
    await storageRepo.saveGym(promoted);
    setGyms((prev) => prev.map((g) => (g.id === gymId ? promoted : g)));
  };

  const handleDeleteGym = async (gymId: string) => {
    if (gyms.length <= 1) return;
    await storageRepo.deleteGym(gymId);

    const remainingGyms = gyms.filter((g) => g.id !== gymId);
    const fallbackGym =
      remainingGyms.find((g) => g.id === defaultGymId) ??
      remainingGyms.find((g) => !g.isTemporary) ??
      remainingGyms[0];

    const data = await storageRepo.initializeAndLoad();
    const nextSettings: AppSettings = {
      ...settings,
      defaultGymId: gymId === defaultGymId ? fallbackGym.id : defaultGymId,
      activeGymId: fallbackGym.id,
      gymName: fallbackGym.name,
    };
    await storageRepo.saveSettings(nextSettings);

    setGyms(remainingGyms);
    setEquipment(data.equipment);
    setExercises(data.exercises);
    setSettings(nextSettings);
    rebuildPlan(duration, targets, intensity, data.equipment, data.exercises, fallbackGym);
  };

  const handleDeleteEquipment = async (id: string) => {
    await storageRepo.deleteEquipment(id);
    const nextEq = equipment.filter((e) => e.id !== id);
    const data = await storageRepo.initializeAndLoad();
    setEquipment(nextEq);
    setExercises(data.exercises);
    rebuildPlan(duration, targets, intensity, nextEq, data.exercises);
  };

  const handleSaveEquipment = async (item: Equipment, archetypeId?: string) => {
    const scopedItem: Equipment = { ...item, gymId: item.gymId || activeGym.id };
    await storageRepo.saveEquipment(scopedItem);
    const exists = equipment.some((e) => e.id === scopedItem.id);
    const nextEq = exists
      ? equipment.map((e) => (e.id === scopedItem.id ? scopedItem : e))
      : [...equipment, scopedItem];

    let nextExercises = exercises;
    if (!exists) {
      const autoExercises = buildExercisesForEquipment(scopedItem, exercises, archetypeId);
      if (autoExercises.length > 0) {
        await Promise.all(autoExercises.map((ex) => storageRepo.saveExercise(ex)));
        nextExercises = [...exercises, ...autoExercises];
        setExercises(nextExercises);
      }
    }

    setEquipment(nextEq);
    rebuildPlan(duration, targets, intensity, nextEq, nextExercises);
  };

  const handleSaveExercise = async (ex: Exercise) => {
    const stamped: Exercise = {
      ...ex,
      gymId: ex.gymId ?? activeGym.id,
      createdAt: ex.createdAt ?? new Date().toISOString(),
    };
    await storageRepo.saveExercise(stamped);
    const nextExercises = [...exercises, stamped];
    setExercises(nextExercises);
    rebuildPlan(duration, targets, intensity, equipment, nextExercises);
  };

  const handleExitPlayer = () => {
    if (
      pendingDriveSyncRef.current &&
      settings.driveBackupEnabled &&
      googleDriveBackup.isConfigured() &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      pendingDriveSyncRef.current = false;
      void (async () => {
        try {
          if (!googleDriveBackup.isConnected()) {
            await googleDriveBackup.connect();
          }
          const { savedAt } = await googleDriveBackup.backup(await storageRepo.exportAll());
          await handleSaveSettings({ ...settings, lastCloudBackupAt: savedAt });
        } catch {
          // Manual backup remains available in Settings.
        }
      })();
    }
    setIsPlaying(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    rebuildPlan(duration, targets, intensity);
  };

  const handleDiscardActiveWorkout = async () => {
    setIsPlaying(false);
    setInProgressSession(null);
    await storageRepo.saveActiveSession(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    rebuildPlan(duration, targets, intensity);
  };

  const switchTab = (tab: Tab) => {
    triggerHaptic(6);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const showOnboarding = !loading && !settings.onboardingCompleted;
  const hideChrome = isPlaying || showOnboarding;

  useBackGuard(showGymSwitcher, () => setShowGymSwitcher(false), { priority: 'modal' });
  useBackGuard(
    !loading && !showOnboarding && !isPlaying && activeTab !== 'today',
    () => switchTab('today'),
    { priority: 'tab' }
  );

  // Scope WorkoutPlayer equipment & exercises to the session's gym so resumed workouts match their gym
  const playerGymScope = useMemo(() => {
    const sGymId = plannedSession?.gymId ?? activeGym.id;
    return scopeCatalogToGym(sGymId, equipment, exercises);
  }, [plannedSession?.gymId, activeGym.id, equipment, exercises]);

  return (
    <div className={`app-shell ${hideChrome ? 'playing' : ''} ${isPlaying ? 'workout-lock' : ''}`}>
      {!hideChrome && (
        <header className="app-header">
          <div className="brand-mark">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="Kinetic" width={30} height={30} />
            <div>
              <div className="brand-title">Kinetic</div>
              <button
                type="button"
                className="brand-sub-btn"
                onClick={() => {
                  triggerHaptic(6);
                  setShowGymSwitcher(true);
                }}
                title="Switch or customize your gym"
              >
                <span>
                  {activeGym.name}
                  {activeGym.isTemporary ? ' (Temp)' : ''}
                </span>
                <ChevronDown size={12} />
              </button>
            </div>
          </div>
        </header>
      )}

      <main className="main-content">
        {loading || !plannedSession ? (
          <div className="card">
            <p className="page-subtitle">Preparing your session…</p>
          </div>
        ) : showOnboarding ? (
          <OnboardingView
            initialSettings={settings}
            onComplete={async (nextSettings) => {
              await handleSaveSettings(nextSettings);
              setActiveTab('today');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onRestoredFromDrive={hydrateFromStorage}
          />
        ) : isPlaying ? (
          <WorkoutPlayer
            session={plannedSession}
            equipment={playerGymScope.gymEq}
            exercises={playerGymScope.gymEx}
            recentSessions={sessions}
            progress={progress}
            soundEnabled={settings.soundEnabled !== false}
            onToggleSound={() => {
              void handleSaveSettings({
                ...settings,
                soundEnabled: settings.soundEnabled === false,
              });
            }}
            onUpdateSession={handleUpdateActiveSession}
            onSwapExercise={handleSwapExercise}
            onAddExercise={handleAddExercise}
            onFinishWorkout={handleFinishWorkout}
            onDiscardSession={handleDiscardActiveWorkout}
            onExit={handleExitPlayer}
          />
        ) : activeTab === 'today' ? (
          <TodayView
            duration={duration}
            onChangeDuration={handleChangeDuration}
            intensity={intensity}
            onChangeIntensity={handleChangeIntensity}
            targets={targets}
            onToggleTarget={handleToggleTarget}
            onClearTargets={handleClearTargets}
            session={plannedSession}
            inProgressSession={inProgressSession}
            recentSessions={sessions}
            equipment={activeEquipment}
            exercises={activeExercises}
            activeGym={activeGym}
            defaultGym={defaultGym}
            onSwitchToDefaultGym={() => {
              void handleSelectGym(defaultGym.id);
            }}
            onRegenerate={handleRegenerate}
            onSwapExercise={handleSwapExercise}
            onAddExercise={(ex) => {
              handleAddExercise(ex);
            }}
            onStartWorkout={handleStartWorkout}
            onResumeWorkout={handleResumeWorkout}
            onDiscardInProgress={handleDiscardInProgress}
            userName={settings.userName}
          />
        ) : activeTab === 'progress' ? (
          <ProgressView
            sessions={sessions}
            progress={progress}
            exercises={exercises}
            equipment={equipment}
            activeGym={activeGym}
            exerciseLogs={exerciseLogs}
          />
        ) : activeTab === 'settings' ? (
          <SettingsView
            settings={settings}
            onSaveSettings={handleSaveSettings}
            onDataRestored={hydrateFromStorage}
          />
        ) : (
          <MyGymView
            gyms={gyms}
            activeGym={activeGym}
            defaultGymId={defaultGym.id}
            equipment={activeEquipment}
            exercises={activeExercises}
            onSelectGym={handleSelectGym}
            onSetDefaultGym={handleSetDefaultGym}
            onRenameGym={handleRenameGym}
            onCreateGym={handleCreateGym}
            onPromoteTemporaryGym={handlePromoteTemporaryGym}
            onDeleteGym={handleDeleteGym}
            onSaveEquipment={handleSaveEquipment}
            onSaveExercise={handleSaveExercise}
            onDeleteEquipment={handleDeleteEquipment}
          />
        )}
      </main>

      {/* AirPods-Style Header Location Quick-Switcher Sheet */}
      {showGymSwitcher && !hideChrome && (
        <div className="modal-backdrop" onClick={() => setShowGymSwitcher(false)}>
          <div
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Switch Gym Location"
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          >
            <div className="sheet-handle" />
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <span className="section-label">Active Location</span>
                <h2 style={{ margin: '4px 0 0 0', fontSize: '1.08rem' }}>Switch Gym</h2>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setShowGymSwitcher(false)}
                aria-label="Close location switcher"
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {gyms.map((g) => {
                const selected = g.id === activeGym.id;
                const isDef = g.id === defaultGym.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={async () => {
                      triggerHaptic(8);
                      await handleSelectGym(g.id);
                      setShowGymSwitcher(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      border: selected
                        ? '1px solid var(--accent-emerald-border)'
                        : '1px solid var(--border-hairline)',
                      background: selected ? 'var(--accent-emerald-soft)' : 'var(--bg-base)',
                      color: 'var(--text-primary)',
                      fontFamily: 'var(--font-sans)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>{g.name}</span>
                      {isDef && <span className="badge badge-emerald">Default</span>}
                      {g.isTemporary && <span className="badge badge-amber">Hotel / Temp</span>}
                    </div>
                    {selected && <Check size={16} color="var(--accent-emerald-bright)" />}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={async () => {
                  setShowGymSwitcher(false);
                  await handleCreateGym({
                    name: 'Hotel Gym',
                    isTemporary: true,
                    template: 'hotel',
                    makeDefault: false,
                  });
                }}
              >
                <Luggage size={16} /> Quick-Start Hotel Gym Visit
              </button>
              <button
                type="button"
                className="btn-ghost"
                style={{ justifyContent: 'center' }}
                onClick={() => {
                  setShowGymSwitcher(false);
                  switchTab('gym');
                }}
              >
                <SlidersHorizontal size={14} /> Customize Equipment &amp; Gyms
              </button>
            </div>
          </div>
        </div>
      )}

      {!hideChrome && (
        <nav className="bottom-nav" aria-label="Main navigation">
          <div className="bottom-nav-inner">
            <button
              type="button"
              className={`nav-item ${activeTab === 'today' ? 'active' : ''}`}
              onClick={() => switchTab('today')}
            >
              <Flame size={20} />
              <span>Today</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'progress' ? 'active' : ''}`}
              onClick={() => switchTab('progress')}
            >
              <BarChart3 size={20} />
              <span>Momentum</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'gym' ? 'active' : ''}`}
              onClick={() => switchTab('gym')}
            >
              <Dumbbell size={20} />
              <span>My Gym</span>
            </button>
            <button
              type="button"
              className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => switchTab('settings')}
            >
              <SettingsIcon size={20} />
              <span>Settings</span>
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}

export default App;
