import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Luggage,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  BlockType,
  Equipment,
  Exercise,
  GymProfile,
  PlannedExercise,
  SessionDuration,
  SessionIntensity,
  TargetArea,
  WorkoutSession,
} from '../types/gym';
import { unlockTimerAudio } from '../utils/audio';
import {
  describeSessionFocus,
  formatRepUnit,
  formatWeightUnit,
  shortEquipmentName,
  TARGET_AREA_LABELS,
  triggerHaptic,
} from '../utils/ux';
import { AddExerciseModal } from './AddExerciseModal';
import { SwapModal } from './SwapModal';

interface TodayViewProps {
  duration: SessionDuration;
  onChangeDuration: (d: SessionDuration) => void;
  intensity: SessionIntensity;
  onChangeIntensity: (i: SessionIntensity) => void;
  targets: TargetArea[];
  onToggleTarget: (t: TargetArea) => void;
  onClearTargets: () => void;
  session: WorkoutSession;
  inProgressSession: WorkoutSession | null;
  recentSessions: WorkoutSession[];
  equipment: Equipment[];
  exercises: Exercise[];
  activeGym?: GymProfile;
  defaultGym?: GymProfile;
  onSwitchToDefaultGym?: () => void;
  onRegenerate: () => void;
  onSwapExercise: (blockType: BlockType, instanceId: string, newExercise: Exercise) => void;
  onAddExercise: (newExercise: Exercise) => void;
  onStartWorkout: () => void;
  onResumeWorkout: () => void;
  onDiscardInProgress: () => void;
  userName?: string;
}

const DURATIONS: SessionDuration[] = [20, 30, 45, 60];
const INTENSITIES: { id: SessionIntensity; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];
const TARGET_OPTIONS: TargetArea[] = ['legs', 'chest', 'back', 'shoulders', 'arms', 'abs'];

export const TodayView: React.FC<TodayViewProps> = ({
  duration,
  onChangeDuration,
  intensity,
  onChangeIntensity,
  targets,
  onToggleTarget,
  onClearTargets,
  session,
  inProgressSession,
  recentSessions,
  equipment,
  exercises,
  activeGym,
  defaultGym,
  onSwitchToDefaultGym,
  onRegenerate,
  onSwapExercise,
  onAddExercise,
  onStartWorkout,
  onResumeWorkout,
  onDiscardInProgress,
  userName,
}) => {
  const [swapTarget, setSwapTarget] = useState<{
    blockType: BlockType;
    planned: PlannedExercise;
    exercise: Exercise;
  } | null>(null);
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [showTuning, setShowTuning] = useState(false);

  const exerciseMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  const equipmentMap = useMemo(() => new Map(equipment.map((e) => [e.id, e])), [equipment]);

  const focusSummary = useMemo(
    () => describeSessionFocus(session, exercises, recentSessions),
    [session, exercises, recentSessions]
  );

  const totalMovements = session.blocks.reduce((sum, b) => sum + b.exercises.length, 0);
  const estimatedMinutes = session.blocks.reduce((sum, b) => sum + b.estimatedMinutes, 0);
  const isVisitingNonDefault =
    Boolean(activeGym) && Boolean(defaultGym) && activeGym!.id !== defaultGym!.id;

  const isCustomizedTuning = intensity !== 'medium' || targets.length > 0;
  const intensityLabel = INTENSITIES.find((i) => i.id === intensity)?.label ?? 'Medium';
  const focusLabel =
    targets.length === 0 ? 'Balanced' : targets.map((t) => TARGET_AREA_LABELS[t]).join(' + ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h1 className="page-title">
          {userName ? `Ready, ${userName}?` : 'Today'}
        </h1>
        <p className="page-subtitle">{focusSummary}</p>
      </div>

      {/* Active Temporary / Secondary Gym Indicator */}
      {isVisitingNonDefault && activeGym && defaultGym && (
        <div
          className="rest-pill-inline"
          style={{
            height: 'auto',
            minHeight: 42,
            padding: '8px 12px',
            background: activeGym.isTemporary
              ? 'var(--accent-amber-soft)'
              : 'var(--bg-elevated)',
            borderColor: activeGym.isTemporary
              ? 'var(--accent-amber-border)'
              : 'var(--border-strong)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <Luggage
              size={15}
              color={activeGym.isTemporary ? 'var(--accent-amber-text)' : 'var(--accent-emerald-bright)'}
              style={{ flexShrink: 0 }}
            />
            <span style={{ fontSize: '0.82rem', fontWeight: 600 }}>
              {activeGym.isTemporary ? 'Visiting' : 'Gym'}: <strong>{activeGym.name}</strong>
            </span>
          </div>
          {onSwitchToDefaultGym && (
            <button
              type="button"
              className="rest-pill-btn"
              onClick={onSwitchToDefaultGym}
              style={{ flexShrink: 0 }}
            >
              Back to {defaultGym.name}
            </button>
          )}
        </div>
      )}

      {/* Paused Workout Recovery */}
      {inProgressSession && (
        <div
          className="card"
          style={{
            borderColor: 'var(--accent-amber-border)',
            background:
              'linear-gradient(180deg, rgba(255, 159, 10, 0.1) 0%, var(--bg-surface) 100%)',
          }}
        >
          <div className="card-header" style={{ marginBottom: 6 }}>
            <span className="badge badge-amber">Paused Session</span>
            <button type="button" className="btn-ghost" onClick={onDiscardInProgress}>
              Discard
            </button>
          </div>
          <p className="page-subtitle" style={{ marginBottom: 12 }}>
            Continue your {inProgressSession.durationMin}-minute workout right where you left off.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              unlockTimerAudio();
              onResumeWorkout();
            }}
          >
            <RotateCcw size={17} /> Resume Workout
          </button>
        </div>
      )}

      {/* Calm Above-the-Fold Hero Card: Duration + Progressive Tuning Pill + Begin */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span className="exercise-meta">
            {totalMovements} movements · <span className="mono">~{estimatedMinutes} min</span>
          </span>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              triggerHaptic(8);
              onRegenerate();
            }}
            title="Shuffle workout"
          >
            <RefreshCw size={14} /> Shuffle
          </button>
        </div>

        {/* Duration */}
        <div className="segmented-control" role="radiogroup" aria-label="Workout duration">
          {DURATIONS.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={duration === d}
              className={`segment-btn ${duration === d ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic(8);
                onChangeDuration(d);
              }}
            >
              <span className="mono">{d}</span>
              <span className="unit">m</span>
            </button>
          ))}
        </div>

        {/* Progressive-Disclosure Tuning Pill */}
        <button
          type="button"
          className={`tuning-pill ${isCustomizedTuning ? 'customized' : ''}`}
          aria-expanded={showTuning}
          aria-label="Tune intensity and focus areas"
          onClick={() => {
            triggerHaptic(6);
            setShowTuning((prev) => !prev);
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <SlidersHorizontal size={14} />
            <span>
              {intensityLabel} · {focusLabel}
            </span>
          </span>
          {showTuning ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {showTuning && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 2 }}>
            <div>
              <div className="section-label" style={{ marginBottom: 6 }}>
                Intensity
              </div>
              <div className="segmented-control cols-3" role="radiogroup" aria-label="Workout intensity">
                {INTENSITIES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={intensity === item.id}
                    className={`segment-btn ${intensity === item.id ? 'active' : ''}`}
                    style={{ fontSize: '0.84rem' }}
                    onClick={() => {
                      triggerHaptic(8);
                      onChangeIntensity(item.id);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="section-label" style={{ marginBottom: 6 }}>
                Focus Areas
              </div>
              <div className="focus-pills" role="group" aria-label="Target muscle groups">
                <button
                  type="button"
                  className={`focus-pill ${targets.length === 0 ? 'active' : ''}`}
                  aria-pressed={targets.length === 0}
                  onClick={() => {
                    triggerHaptic(8);
                    onClearTargets();
                  }}
                >
                  Balanced
                </button>
                {TARGET_OPTIONS.map((area) => {
                  const selected = targets.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      className={`focus-pill ${selected ? 'active' : ''}`}
                      aria-pressed={selected}
                      onClick={() => {
                        triggerHaptic(8);
                        onToggleTarget(area);
                      }}
                    >
                      {TARGET_AREA_LABELS[area]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            unlockTimerAudio();
            triggerHaptic(12);
            onStartWorkout();
          }}
        >
          <Play size={18} fill="currentColor" />
          Begin {duration}-Min Session
        </button>
      </div>

      {/* Unified Continuous Session Flow Sheet */}
      <section className="flow-sheet" aria-label="Session plan">
        {session.blocks.map((block) => (
          <div key={block.type} className="flow-block">
            <div className="flow-block-header">
              <span className="section-label">{block.title}</span>
              <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                {block.estimatedMinutes} min
              </span>
            </div>

            <div>
              {block.exercises.map((pe) => {
                const ex = exerciseMap.get(pe.exerciseId);
                if (!ex) return null;
                const eq = equipmentMap.get(ex.equipmentId);
                const unit = formatWeightUnit(ex, eq);
                const repUnit = formatRepUnit(ex);
                const repSuffix = repUnit === 'reps' ? '' : ` ${repUnit}`;
                const firstSet = pe.sets[0];

                return (
                  <div key={pe.instanceId} className="exercise-row">
                    <div style={{ minWidth: 0 }}>
                      <div
                        className="exercise-name"
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
                      >
                        <span>{ex.name}</span>
                        {pe.isFirstTime && block.type === 'strength' && (
                          <span className="badge badge-amber">Baseline</span>
                        )}
                      </div>
                      <div className="exercise-meta">
                        {shortEquipmentName(eq?.name)} ·{' '}
                        <span className="mono">
                          {ex.isTimed
                            ? `${Math.round(
                                (ex.durationSec ?? 60) >= 60
                                  ? (ex.durationSec ?? 60) / 60
                                  : ex.durationSec ?? 45
                              )}${(ex.durationSec ?? 60) >= 60 ? ' min' : 's'}`
                            : firstSet.targetWeight > 0
                            ? `${pe.sets.length} × ${firstSet.targetReps}${repSuffix} · ${firstSet.targetWeight} ${unit}`
                            : `${pe.sets.length} × ${firstSet.targetReps}${repSuffix}`}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() =>
                        setSwapTarget({ blockType: block.type, planned: pe, exercise: ex })
                      }
                      aria-label={`Swap ${ex.name}`}
                      title={`Swap ${ex.name}`}
                    >
                      <ArrowLeftRight size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        <button
          type="button"
          className="flow-footer-btn"
          onClick={() => {
            triggerHaptic(8);
            setShowAddSheet(true);
          }}
        >
          <Plus size={15} /> Add Move
        </button>
      </section>

      {swapTarget && (
        <SwapModal
          target={swapTarget}
          session={session}
          equipment={equipment}
          exercises={exercises}
          recentSessions={recentSessions}
          onSelect={onSwapExercise}
          onClose={() => setSwapTarget(null)}
        />
      )}

      {showAddSheet && (
        <AddExerciseModal
          session={session}
          equipment={equipment}
          exercises={exercises}
          onAdd={onAddExercise}
          onClose={() => setShowAddSheet(false)}
        />
      )}
    </div>
  );
};
