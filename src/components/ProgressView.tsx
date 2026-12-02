import React, { useMemo, useState } from 'react';
import { Building2, Calendar, Check, Clock, Luggage, TrendingUp } from 'lucide-react';
import { getNextTarget } from '../engine/workoutGenerator';
import type {
  Equipment,
  Exercise,
  ExerciseLogEntry,
  ExerciseProgress,
  GymProfile,
  WorkoutSession,
} from '../types/gym';
import { computeTrainingRhythm, formatRepUnit, formatWeightUnit } from '../utils/ux';

interface ProgressViewProps {
  sessions: WorkoutSession[];
  progress: Record<string, ExerciseProgress>;
  exercises: Exercise[];
  equipment: Equipment[];
  activeGym?: GymProfile;
  exerciseLogs?: ExerciseLogEntry[];
}

function getLast7Days(completedSessions: WorkoutSession[]) {
  const activeDates = new Set(
    completedSessions.map((s) => new Date(s.completedAt ?? s.createdAt).toDateString())
  );
  const todayStr = new Date().toDateString();
  const days: { key: string; label: string; active: boolean; isToday: boolean }[] = [];

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const dateKey = d.toDateString();
    const label = d.toLocaleDateString(undefined, { weekday: 'narrow' });
    days.push({
      key: dateKey,
      label,
      active: activeDates.has(dateKey),
      isToday: dateKey === todayStr,
    });
  }
  return days;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  sessions,
  progress,
  exercises,
  equipment,
  activeGym,
  exerciseLogs = [],
}) => {
  const [gymFilter, setGymFilter] = useState<'active' | 'all'>('all');

  const completedSessions = useMemo(
    () => sessions.filter((s) => Boolean(s.completedAt)),
    [sessions]
  );
  const exerciseMap = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises]);
  const equipmentMap = useMemo(() => new Map(equipment.map((e) => [e.id, e])), [equipment]);

  const totalMinutes = useMemo(
    () => completedSessions.reduce((sum, s) => sum + s.durationMin, 0),
    [completedSessions]
  );

  const weekDays = useMemo(() => getLast7Days(completedSessions), [completedSessions]);

  const rhythm = useMemo(
    () => computeTrainingRhythm(completedSessions, exerciseLogs),
    [completedSessions, exerciseLogs]
  );

  const allTrackedExercises = useMemo(
    () =>
      Object.values(progress)
        .filter((entry) => {
          const ex = exerciseMap.get(entry.exerciseId);
          return ex && (ex.block === 'strength' || ex.block === 'core') && !ex.isTimed;
        })
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [progress, exerciseMap]
  );

  const hasMultiGymProgress = useMemo(() => {
    const gymIds = new Set(
      allTrackedExercises.map((e) => e.lastGymId).filter((id): id is string => Boolean(id))
    );
    return gymIds.size > 1;
  }, [allTrackedExercises]);

  const trackedExercises = useMemo(() => {
    if (gymFilter === 'all' || !activeGym) return allTrackedExercises;
    return allTrackedExercises.filter((entry) => {
      if (entry.lastGymId) return entry.lastGymId === activeGym.id;
      const ex = exerciseMap.get(entry.exerciseId);
      const eq = ex ? equipmentMap.get(ex.equipmentId) : undefined;
      return !eq || eq.gymId === activeGym.id;
    });
  }, [allTrackedExercises, gymFilter, activeGym, exerciseMap, equipmentMap]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h1 className="page-title">Momentum</h1>
        <p className="page-subtitle">
          Steady consistency and gradual strength built on your gym&apos;s exact plates.
        </p>
      </div>

      {/* 7-Day Rhythm + Human Stats + Time/Location Rhythm */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="week-strip" aria-label="Last 7 days">
          {weekDays.map((d) => (
            <div key={d.key} className="week-day">
              <span className="week-day-label">{d.label}</span>
              <div className={`week-dot ${d.active ? 'active' : ''} ${d.isToday ? 'today' : ''}`}>
                {d.active ? <Check size={13} strokeWidth={3} /> : '·'}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 12,
            paddingTop: 14,
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <div>
            <div className="section-label">Sessions</div>
            <div className="mono" style={{ fontSize: '1.6rem', fontWeight: 800, marginTop: 2 }}>
              {completedSessions.length}
            </div>
          </div>
          <div>
            <div className="section-label">Minutes Moved</div>
            <div
              className="mono"
              style={{
                fontSize: '1.6rem',
                fontWeight: 800,
                marginTop: 2,
                color: 'var(--accent-emerald-bright)',
              }}
            >
              {totalMinutes}
            </div>
          </div>
        </div>

        {/* Time-of-Day & Travel Location Insights */}
        {(rhythm.peakWindow || rhythm.uniqueGymsCount > 1 || rhythm.travelSessionsCount > 0) && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 6,
              paddingTop: 12,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            {rhythm.peakWindow && (
              <span className="badge badge-slate">
                <Clock size={11} /> Usual window: {rhythm.peakWindow}
              </span>
            )}
            {rhythm.uniqueGymsCount > 1 && (
              <span className="badge badge-emerald">
                <Building2 size={11} /> {rhythm.uniqueGymsCount} gyms trained
              </span>
            )}
            {rhythm.travelSessionsCount > 0 && (
              <span className="badge badge-amber">
                <Luggage size={11} /> {rhythm.travelSessionsCount}{' '}
                {rhythm.travelSessionsCount === 1 ? 'travel workout' : 'travel workouts'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Strength Trajectory (With Optional Active-Gym Scope Filter) */}
      <div className="card">
        <div className="card-header" style={{ flexWrap: 'wrap' }}>
          <span className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <TrendingUp size={14} /> Strength Progression
          </span>

          {hasMultiGymProgress && activeGym && (
            <div className="focus-pills" role="group" aria-label="Filter progression by gym">
              <button
                type="button"
                className={`focus-pill ${gymFilter === 'all' ? 'active' : ''}`}
                style={{ minHeight: 28, padding: '3px 10px', fontSize: '0.73rem' }}
                onClick={() => setGymFilter('all')}
              >
                All Gyms
              </button>
              <button
                type="button"
                className={`focus-pill ${gymFilter === 'active' ? 'active' : ''}`}
                style={{ minHeight: 28, padding: '3px 10px', fontSize: '0.73rem' }}
                onClick={() => setGymFilter('active')}
              >
                {activeGym.name}
              </button>
            </div>
          )}
        </div>

        {trackedExercises.length === 0 ? (
          <p className="page-subtitle">
            {gymFilter === 'active' && allTrackedExercises.length > 0
              ? `No lifts logged at ${activeGym?.name ?? 'this gym'} yet — switch to All Gyms to view other locations.`
              : 'Finish your first workout to establish baselines and next-session targets.'}
          </p>
        ) : (
          <div>
            {trackedExercises.map((entry) => {
              const ex = exerciseMap.get(entry.exerciseId);
              if (!ex) return null;
              const eq = equipmentMap.get(ex.equipmentId);
              const unit = formatWeightUnit(ex, eq);
              const repUnit = formatRepUnit(ex);
              const repSuffix = repUnit === 'reps' ? '' : ` ${repUnit}`;
              const next = getNextTarget(ex, eq, entry);
              const leveledUp = next.weight > entry.currentWeight && entry.currentWeight > 0;

              return (
                <div key={entry.exerciseId} className="exercise-row">
                  <div>
                    <div className="exercise-name">{ex.name}</div>
                    <div className="exercise-meta mono">
                      {entry.currentWeight > 0
                        ? `${entry.currentWeight} ${unit} × ${entry.lastReps}${repSuffix}`
                        : `${entry.lastReps} ${repUnit}`}
                      {entry.lastGymName ? ` · ${entry.lastGymName}` : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="badge badge-emerald mono">
                      {leveledUp
                        ? `${entry.currentWeight} → ${next.weight} ${unit}`
                        : next.weight > 0
                        ? `Next ${next.weight} ${unit} × ${next.reps}${repSuffix}`
                        : `Next ${next.reps} ${repUnit}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Sessions */}
      {completedSessions.length > 0 && (
        <div className="card">
          <div className="card-header">
            <span className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Calendar size={14} /> Recent History
            </span>
          </div>

          <div>
            {completedSessions.slice(0, 8).map((s) => {
              const dt = new Date(s.completedAt ?? s.createdAt);
              const dateStr = dt.toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              });
              const timeStr = dt.toLocaleTimeString(undefined, {
                hour: 'numeric',
                minute: '2-digit',
              });
              const setsDone = s.blocks.reduce(
                (sum, b) =>
                  sum +
                  b.exercises.reduce(
                    (eSum, pe) => eSum + pe.sets.filter((st) => st.completed).length,
                    0
                  ),
                0
              );
              return (
                <div key={s.id} className="exercise-row">
                  <div>
                    <div className="exercise-name">
                      {dateStr} · {timeStr}
                    </div>
                    <div className="exercise-meta">
                      {setsDone} sets completed
                      {s.gymName ? ` · ${s.gymName}${s.isTemporaryGym ? ' (Temp)' : ''}` : ''}
                    </div>
                  </div>
                  <span className="badge badge-slate mono">{s.durationMin}m</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
