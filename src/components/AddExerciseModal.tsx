import React, { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { BlockType, Equipment, Exercise, WorkoutSession } from '../types/gym';
import { useBackGuard } from '../utils/backNavigation';
import { formatImplementHint, formatRepUnit } from '../utils/ux';

interface AddExerciseModalProps {
  session: WorkoutSession;
  equipment: Equipment[];
  exercises: Exercise[];
  onAdd: (exercise: Exercise) => void;
  onClose: () => void;
}

const BLOCK_FILTERS: { id: 'all' | BlockType; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'strength', label: 'Strength' },
  { id: 'core', label: 'Core' },
  { id: 'warmup', label: 'Warm-up' },
  { id: 'cardio', label: 'Cardio' },
  { id: 'stretch', label: 'Stretch' },
];

const BLOCK_SHORT: Record<BlockType, string> = {
  warmup: 'Warm-up',
  strength: 'Strength',
  core: 'Core',
  cardio: 'Cardio',
  stretch: 'Stretch',
};

export const AddExerciseModal: React.FC<AddExerciseModalProps> = ({
  session,
  equipment,
  exercises,
  onAdd,
  onClose,
}) => {
  useBackGuard(true, onClose, { priority: 'modal' });

  const [query, setQuery] = useState('');
  const [blockFilter, setBlockFilter] = useState<'all' | BlockType>('all');

  const equipmentMap = useMemo(() => new Map(equipment.map((e) => [e.id, e])), [equipment]);

  const inSessionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const b of session.blocks) {
      for (const pe of b.exercises) {
        ids.add(pe.exerciseId);
      }
    }
    return ids;
  }, [session]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    return exercises
      .filter((ex) => {
        if (blockFilter !== 'all' && ex.block !== blockFilter) return false;
        const eq = equipmentMap.get(ex.equipmentId);
        // When browsing without a search term, hide gear explicitly turned off
        if (!q && eq && !eq.isAvailable && ex.equipmentId !== 'eq-mat') return false;

        if (!q) return true;
        const haystack = [
          ex.name,
          eq?.name ?? '',
          BLOCK_SHORT[ex.block],
          ...(ex.primaryMuscles ?? []).map((m) => m.replace('_', ' ')),
        ]
          .join(' ')
          .toLowerCase();

        return haystack.includes(q);
      })
      .sort((a, b) => {
        const aAvail = equipmentMap.get(a.equipmentId)?.isAvailable !== false ? 0 : 1;
        const bAvail = equipmentMap.get(b.equipmentId)?.isAvailable !== false ? 0 : 1;
        if (aAvail !== bAvail) return aAvail - bAvail;

        // Put Strength & Core ahead when browsing All
        const blockOrder: Record<BlockType, number> = {
          strength: 0,
          core: 1,
          warmup: 2,
          cardio: 3,
          stretch: 4,
        };
        if (blockOrder[a.block] !== blockOrder[b.block]) {
          return blockOrder[a.block] - blockOrder[b.block];
        }
        return a.name.localeCompare(b.name);
      });
  }, [exercises, equipmentMap, query, blockFilter]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Add Exercise"
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <div className="sheet-handle" />
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <span className="section-label">Add to Workout</span>
            <h2 style={{ margin: '4px 0 0 0', fontSize: '1.08rem' }}>Choose an Exercise</h2>
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            aria-label="Close add exercise modal"
          >
            <X size={18} />
          </button>
        </div>

        {/* Search Input (16px font-size prevents iOS zoom) */}
        <div style={{ position: 'relative' }}>
          <Search
            size={16}
            color="var(--text-muted)"
            style={{
              position: 'absolute',
              left: 12,
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            className="input-field"
            style={{ paddingLeft: 36 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, muscle (biceps, abs), or gear…"
            aria-label="Search exercises"
            autoFocus
          />
        </div>

        {/* Category Filter Pills */}
        <div className="focus-pills" role="group" aria-label="Filter by block">
          {BLOCK_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`focus-pill ${blockFilter === f.id ? 'active' : ''}`}
              style={{ minHeight: 32, padding: '4px 11px', fontSize: '0.76rem' }}
              onClick={() => setBlockFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <p className="page-subtitle" style={{ padding: '14px 0' }}>
            No matching exercises found. Try clearing filters or adding custom gear in{' '}
            <strong>My Gym</strong>.
          </p>
        ) : (
          <div style={{ maxHeight: '46dvh', overflowY: 'auto' }}>
            {filtered.map((ex) => {
              const eq = equipmentMap.get(ex.equipmentId);
              const hint = formatImplementHint(ex, eq);
              const repLabel = ex.isTimed
                ? `${ex.durationSec ?? 60}s`
                : `${ex.repRange[0]}–${ex.repRange[1]} ${formatRepUnit(ex)}`;
              const alreadyInSession = inSessionIds.has(ex.id);

              return (
                <div key={ex.id} className="exercise-row">
                  <div style={{ minWidth: 0 }}>
                    <div
                      className="exercise-name"
                      style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                    >
                      <span>{ex.name}</span>
                      {alreadyInSession && <span className="badge badge-slate">In session</span>}
                    </div>
                    <div className="exercise-meta">
                      {BLOCK_SHORT[ex.block]} · {eq?.name ?? 'Bodyweight'}
                      {hint ? ` (${hint})` : ''} · <span className="mono">{repLabel}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ minHeight: 40, padding: '8px 13px', fontSize: '0.84rem', flexShrink: 0 }}
                    onClick={() => {
                      onAdd(ex);
                      onClose();
                    }}
                  >
                    <Plus size={14} /> Add
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
