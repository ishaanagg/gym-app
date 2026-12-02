import React, { useState } from 'react';
import {
  Building2,
  Check,
  Dumbbell,
  Edit3,
  Luggage,
  Plus,
  Power,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  EQUIPMENT_ARCHETYPES,
  inferArchetypeFromName,
  type EquipmentArchetype,
} from '../data/knowledgeBase';
import type {
  BlockType,
  Equipment,
  EquipmentCategory,
  Exercise,
  GymProfile,
  GymTemplateId,
  MovementPattern,
  MovementPlane,
  VisualKey,
  WeightUnit,
} from '../types/gym';
import { useBackGuard } from '../utils/backNavigation';
import { triggerHaptic } from '../utils/ux';

interface MyGymViewProps {
  gyms: GymProfile[];
  activeGym: GymProfile;
  defaultGymId: string;
  equipment: Equipment[];
  exercises: Exercise[];
  onSelectGym: (gymId: string) => Promise<void>;
  onSetDefaultGym: (gymId: string) => Promise<void>;
  onCreateGym: (opts: {
    name: string;
    isTemporary: boolean;
    template: GymTemplateId;
    makeDefault: boolean;
  }) => Promise<void>;
  onPromoteTemporaryGym: (gymId: string) => Promise<void>;
  onDeleteGym: (gymId: string) => Promise<void>;
  onSaveEquipment: (item: Equipment, archetypeId?: string) => Promise<void>;
  onSaveExercise: (exercise: Exercise) => Promise<void>;
  onDeleteEquipment: (id: string) => Promise<void>;
}

const PATTERN_TO_VISUAL: Record<MovementPattern, VisualKey> = {
  upper_push: 'chest_press',
  upper_pull: 'lat_pulldown',
  upper_isolation: 'arm_curl',
  lower_squat: 'squat',
  lower_hinge: 'hinge',
  core: 'core_plank',
  cardio: 'cardio_stride',
  mobility: 'mobility_flow',
  stretch: 'stretch_reach',
};

const GYM_TEMPLATES: { id: GymTemplateId; title: string; subtitle: string }[] = [
  {
    id: 'hotel',
    title: 'Hotel / Compact Gym',
    subtitle: 'Dumbbells (5–50 lbs), dual cable pulley, treadmill/bike & mat',
  },
  {
    id: 'commercial',
    title: 'Full Building / Commercial Gym',
    subtitle: 'Full Matrix selectorized machines, squat rack, Smith, dumbbells, rig & cardio',
  },
  {
    id: 'bodyweight',
    title: 'Bodyweight / Hotel Room Only',
    subtitle: 'Zero machines — 100% floor, mobility, core & bodyweight sessions',
  },
];

function derivePlane(
  pattern: MovementPattern,
  orientation: 'horizontal' | 'vertical'
): MovementPlane | undefined {
  if (pattern === 'upper_push') return orientation === 'vertical' ? 'vertical_push' : 'horizontal_push';
  if (pattern === 'upper_pull') return orientation === 'vertical' ? 'vertical_pull' : 'horizontal_pull';
  if (pattern === 'lower_squat') return 'squat';
  if (pattern === 'lower_hinge') return 'hinge';
  return undefined;
}

export const MyGymView: React.FC<MyGymViewProps> = ({
  gyms,
  activeGym,
  defaultGymId,
  equipment,
  exercises,
  onSelectGym,
  onSetDefaultGym,
  onCreateGym,
  onPromoteTemporaryGym,
  onDeleteGym,
  onSaveEquipment,
  onSaveExercise,
  onDeleteEquipment,
}) => {
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [isNewEquipment, setIsNewEquipment] = useState(false);
  const [selectedArchetypeId, setSelectedArchetypeId] = useState<string | undefined>(undefined);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [weightsInput, setWeightsInput] = useState('');

  const [addingExerciseFor, setAddingExerciseFor] = useState<Equipment | null>(null);
  const [exName, setExName] = useState('');
  const [exPattern, setExPattern] = useState<MovementPattern>('upper_push');
  const [exCue, setExCue] = useState('');
  const [exOrientation, setExOrientation] = useState<'horizontal' | 'vertical'>('horizontal');

  const [showNewGymModal, setShowNewGymModal] = useState(false);
  const [newGymTemporary, setNewGymTemporary] = useState(true);
  const [newGymName, setNewGymName] = useState('');
  const [newGymTemplate, setNewGymTemplate] = useState<GymTemplateId>('hotel');
  const [newGymMakeDefault, setNewGymMakeDefault] = useState(false);
  const [confirmDeleteGym, setConfirmDeleteGym] = useState(false);

  useBackGuard(Boolean(editing), () => setEditing(null), { priority: 'modal' });
  useBackGuard(Boolean(addingExerciseFor), () => setAddingExerciseFor(null), {
    priority: 'modal',
  });
  useBackGuard(showNewGymModal, () => setShowNewGymModal(false), { priority: 'modal' });

  const defaultGym = gyms.find((g) => g.id === defaultGymId) ?? gyms[0];
  const isDefaultActive = activeGym.id === defaultGymId;

  const openNewGymSheet = (temporary: boolean) => {
    triggerHaptic(8);
    setNewGymTemporary(temporary);
    setNewGymName('');
    setNewGymTemplate(temporary ? 'hotel' : 'commercial');
    setNewGymMakeDefault(false);
    setShowNewGymModal(true);
  };

  const handleCreateGymSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fallbackName = newGymTemporary ? 'Hotel Gym' : 'Secondary Gym';
    await onCreateGym({
      name: newGymName.trim() || fallbackName,
      isTemporary: newGymTemporary,
      template: newGymTemplate,
      makeDefault: !newGymTemporary && newGymMakeDefault,
    });
    setShowNewGymModal(false);
  };

  const openEditor = (item?: Equipment) => {
    const creating = !item;
    const target: Equipment = item ?? {
      id: `eq-${Math.random().toString(36).slice(2, 8)}`,
      gymId: activeGym.id,
      name: '',
      category: 'machine',
      weightUnit: 'lbs',
      weightOptions: [15, 30, 45, 60, 75, 90, 105, 120],
      isAvailable: true,
      notes: '',
    };
    setIsNewEquipment(creating);
    setSelectedArchetypeId(undefined);
    setEditing(target);
    setConfirmDelete(false);
    setWeightsInput(target.weightOptions.join(', '));
  };

  const applyPreset = (arch: EquipmentArchetype) => {
    if (!editing) return;
    setSelectedArchetypeId(arch.id);
    setEditing({
      ...editing,
      name: arch.label,
      category: arch.category,
      weightOptions: arch.defaultWeightsLbs,
    });
    setWeightsInput(arch.defaultWeightsLbs.join(', '));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;

    const parsedWeights = weightsInput
      .split(',')
      .map((v) => Number(v.trim()))
      .filter((n) => !Number.isNaN(n) && n > 0)
      .sort((a, b) => a - b);

    const uniqueWeights = Array.from(new Set(parsedWeights));

    await onSaveEquipment(
      {
        ...editing,
        gymId: activeGym.id,
        name: editing.name.trim(),
        weightOptions: uniqueWeights,
      },
      isNewEquipment ? selectedArchetypeId : undefined
    );
    setEditing(null);
  };

  const handleSaveNewExercise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addingExerciseFor || !exName.trim()) return;

    const block: BlockType =
      exPattern === 'core'
        ? 'core'
        : exPattern === 'cardio'
        ? 'cardio'
        : exPattern === 'mobility'
        ? 'warmup'
        : exPattern === 'stretch'
        ? 'stretch'
        : 'strength';

    const newExercise: Exercise = {
      id: `ex-${Math.random().toString(36).slice(2, 8)}`,
      name: exName.trim(),
      equipmentId: addingExerciseFor.id,
      gymId: activeGym.id,
      createdAt: new Date().toISOString(),
      block,
      pattern: exPattern,
      plane: derivePlane(exPattern, exOrientation),
      repRange: [12, 15],
      visualKey: PATTERN_TO_VISUAL[exPattern],
      safetyCues: [
        exCue.trim() || 'Move through a smooth, controlled range of motion.',
        'Keep your core braced and posture tall.',
      ],
    };

    await onSaveExercise(newExercise);
    setAddingExerciseFor(null);
    setExName('');
    setExCue('');
    setExOrientation('horizontal');
  };

  const toggleAvailable = async (item: Equipment) => {
    await onSaveEquipment({ ...item, isAvailable: !item.isAvailable });
  };

  const detectedArchetype =
    editing && isNewEquipment
      ? selectedArchetypeId
        ? EQUIPMENT_ARCHETYPES.find((a) => a.id === selectedArchetypeId)
        : inferArchetypeFromName(editing.name)
      : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
            {isDefaultActive && <span className="badge badge-emerald">Default Gym</span>}
            {activeGym.isTemporary && <span className="badge badge-amber">Temporary / Hotel Visit</span>}
          </div>
          <h1 className="page-title">{activeGym.name}</h1>
          <p className="page-subtitle">
            Add or remove gear anytime — workouts adapt automatically offline.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: '10px 14px', fontSize: '0.86rem', flexShrink: 0 }}
          onClick={() => openEditor()}
        >
          <Plus size={16} /> Add
        </button>
      </div>

      {/* Multi-Gym & Temporary Hotel Gym Switcher Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Building2 size={14} /> Your Gyms &amp; Travel Visits
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className="btn-ghost"
              style={{ color: 'var(--accent-emerald-bright)' }}
              onClick={() => openNewGymSheet(true)}
            >
              <Luggage size={14} /> + Hotel / Temp
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => openNewGymSheet(false)}
            >
              <Plus size={14} /> Saved Gym
            </button>
          </div>
        </div>

        <div className="focus-pills" role="group" aria-label="Select active gym">
          {gyms.map((g) => {
            const isSelected = g.id === activeGym.id;
            const isDef = g.id === defaultGymId;
            return (
              <button
                key={g.id}
                type="button"
                className={`focus-pill ${isSelected ? 'active' : ''}`}
                aria-pressed={isSelected}
                onClick={() => {
                  triggerHaptic(8);
                  setConfirmDeleteGym(false);
                  void onSelectGym(g.id);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                {isSelected && <Check size={13} />}
                <span>{g.name}</span>
                {isDef && (
                  <span style={{ fontSize: '0.68rem', opacity: 0.85 }}>· Default</span>
                )}
                {g.isTemporary && (
                  <span style={{ fontSize: '0.68rem', color: '#fbbf24' }}>· Temp</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Contextual Controls for Temporary or Secondary Gyms */}
        {activeGym.isTemporary ? (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 38, padding: '6px 12px', fontSize: '0.8rem' }}
              onClick={() => void onSelectGym(defaultGym.id)}
            >
              Back to {defaultGym.name}
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void onPromoteTemporaryGym(activeGym.id)}
              >
                Save Permanently
              </button>
              <button
                type="button"
                className="btn-ghost"
                style={{ color: '#fda4af' }}
                onClick={() => void onDeleteGym(activeGym.id)}
              >
                End Visit
              </button>
            </div>
          </div>
        ) : !isDefaultActive ? (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <button
              type="button"
              className="btn btn-secondary"
              style={{ minHeight: 38, padding: '6px 12px', fontSize: '0.8rem' }}
              onClick={() => void onSetDefaultGym(activeGym.id)}
            >
              <Star size={14} /> Set as Default Gym
            </button>

            {gyms.length > 1 &&
              (!confirmDeleteGym ? (
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ color: '#fda4af' }}
                  onClick={() => setConfirmDeleteGym(true)}
                >
                  <Trash2 size={14} /> Remove Gym
                </button>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="exercise-meta" style={{ color: '#fda4af' }}>
                    Remove gym? (History kept)
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setConfirmDeleteGym(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ minHeight: 34, padding: '4px 10px', fontSize: '0.78rem' }}
                    onClick={async () => {
                      setConfirmDeleteGym(false);
                      await onDeleteGym(activeGym.id);
                    }}
                  >
                    Confirm
                  </button>
                </div>
              ))}
          </div>
        ) : null}
      </div>

      {equipment.map((item) => {
        const isFloorMat =
          item.id === 'eq-mat' || (item.category === 'bodyweight' && /mat|floor/i.test(item.name));
        const linkedCount = exercises.filter(
          (ex) => ex.equipmentId === item.id || (isFloorMat && ex.equipmentId === 'eq-mat')
        ).length;

        return (
          <div
            key={item.id}
            className="card"
            style={{ opacity: item.isAvailable ? 1 : 0.52, transition: 'opacity 0.15s ease' }}
          >
            <div className="card-header" style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Dumbbell size={16} color="var(--accent-emerald)" />
                <span style={{ fontWeight: 700, fontSize: '0.98rem' }}>{item.name}</span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => openEditor(item)}
                  aria-label={`Edit ${item.name}`}
                >
                  <Edit3 size={14} /> Edit
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => toggleAvailable(item)}
                  aria-label={`Toggle ${item.name}`}
                  style={{ color: item.isAvailable ? 'var(--accent-emerald-bright)' : 'var(--text-muted)' }}
                >
                  <Power size={14} /> {item.isAvailable ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            {item.notes && (
              <div className="exercise-meta" style={{ marginBottom: 8 }}>
                {item.notes}
              </div>
            )}

            {item.weightOptions.length > 0 ? (
              <div className="chip-list" style={{ marginBottom: 10 }}>
                {item.weightOptions.map((w) => (
                  <span key={w} className="weight-chip">
                    {w} {item.weightUnit}
                  </span>
                ))}
              </div>
            ) : (
              <div style={{ marginBottom: 10 }}>
                <span className="badge badge-slate">Bodyweight / Duration-based</span>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: 8,
                borderTop: '1px solid var(--border-hairline)',
              }}
            >
              <span className="exercise-meta">
                {linkedCount} {linkedCount === 1 ? 'movement' : 'movements'} linked
              </span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setAddingExerciseFor(item)}
                style={{ color: 'var(--accent-emerald-bright)' }}
              >
                <Plus size={14} /> Custom Move
              </button>
            </div>
          </div>
        );
      })}

      {/* Create Saved Gym or Temporary / Hotel Gym Sheet */}
      {showNewGymModal && (
        <div className="modal-backdrop" onClick={() => setShowNewGymModal(false)}>
          <form
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Add Gym or Temporary Visit"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateGymSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div className="sheet-handle" />
            <div className="card-header" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0, fontSize: '1.08rem' }}>
                {newGymTemporary ? 'Attend Temporary / Hotel Gym' : 'Save a New Gym'}
              </h2>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setShowNewGymModal(false)}
                aria-label="Close new gym modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="segmented-control" style={{ gridTemplateColumns: '1fr 1fr' }} role="radiogroup" aria-label="Gym persistence mode">
              <button
                type="button"
                role="radio"
                aria-checked={newGymTemporary}
                className={`segment-btn ${newGymTemporary ? 'active' : ''}`}
                style={{ fontSize: '0.83rem' }}
                onClick={() => {
                  setNewGymTemporary(true);
                  setNewGymTemplate('hotel');
                }}
              >
                Temporary / Hotel
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!newGymTemporary}
                className={`segment-btn ${!newGymTemporary ? 'active' : ''}`}
                style={{ fontSize: '0.83rem' }}
                onClick={() => setNewGymTemporary(false)}
              >
                Saved Gym
              </button>
            </div>

            <div>
              <label className="section-label" style={{ display: 'block', marginBottom: 6 }} htmlFor="new-gym-name">
                Gym Name
              </label>
              <input
                id="new-gym-name"
                className="input-field"
                value={newGymName}
                onChange={(e) => setNewGymName(e.target.value)}
                placeholder={
                  newGymTemporary
                    ? 'e.g., Marriott Hotel Gym'
                    : 'e.g., Office Gym or Downtown Club'
                }
              />
              {newGymTemporary && (
                <div className="exercise-meta" style={{ marginTop: 4 }}>
                  Keeps <strong>{defaultGym.name}</strong> as your Default Gym while tracking workouts at this location.
                </div>
              )}
            </div>

            <div>
              <div className="section-label" style={{ marginBottom: 6 }}>
                Starting Equipment Template
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {GYM_TEMPLATES.map((tmpl) => {
                  const active = newGymTemplate === tmpl.id;
                  return (
                    <button
                      key={tmpl.id}
                      type="button"
                      onClick={() => setNewGymTemplate(tmpl.id)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        border: active
                          ? '1px solid rgba(16, 185, 129, 0.5)'
                          : '1px solid var(--border-hairline)',
                        background: active ? 'var(--accent-emerald-soft)' : 'var(--bg-base)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        fontFamily: 'var(--font-sans)',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{tmpl.title}</div>
                      <div style={{ fontSize: '0.77rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                        {tmpl.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {!newGymTemporary && (
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  fontSize: '0.86rem',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={newGymMakeDefault}
                  onChange={(e) => setNewGymMakeDefault(e.target.checked)}
                  style={{ width: 18, height: 18, accentColor: 'var(--accent-emerald)' }}
                />
                <span>Make this my Default Gym</span>
              </label>
            )}

            <button type="submit" className="btn btn-primary">
              {newGymTemporary ? 'Start Hotel / Temp Visit' : 'Save & Switch to Gym'}
            </button>
          </form>
        </div>
      )}

      {/* Equipment Editor / Preset Picker Modal */}
      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <form
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={isNewEquipment ? 'Add Gym Equipment' : `Edit ${editing.name}`}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSave}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div className="sheet-handle" />
            <div className="card-header" style={{ marginBottom: 0 }}>
              <h2 style={{ margin: 0, fontSize: '1.08rem' }}>
                {isNewEquipment ? 'Add Gym Equipment' : `Edit ${editing.name}`}
              </h2>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setEditing(null)}
                aria-label="Close editor"
              >
                <X size={18} />
              </button>
            </div>

            {isNewEquipment && (
              <div>
                <div className="section-label" style={{ marginBottom: 6 }}>
                  Quick-Add Presets (Auto-Links Exercises)
                </div>
                <div className="focus-pills">
                  {EQUIPMENT_ARCHETYPES.map((arch) => (
                    <button
                      key={arch.id}
                      type="button"
                      className={`focus-pill ${selectedArchetypeId === arch.id ? 'active' : ''}`}
                      onClick={() => applyPreset(arch)}
                    >
                      {arch.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                Machine / Equipment Name
              </label>
              <input
                className="input-field"
                value={editing.name}
                onChange={(e) => {
                  setSelectedArchetypeId(undefined);
                  setEditing({ ...editing, name: e.target.value });
                }}
                placeholder="e.g., LifeFitness Leg Curl or Kettlebells"
                required
              />
              {detectedArchetype && (
                <div
                  className="exercise-meta"
                  style={{ marginTop: 6, color: 'var(--accent-emerald-bright)', display: 'flex', alignItems: 'center', gap: 5 }}
                >
                  <Sparkles size={13} />
                  <span>
                    Auto-adds {detectedArchetype.exercises.length} coach-cued{' '}
                    {detectedArchetype.exercises.length === 1 ? 'movement' : 'movements'}
                  </span>
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
              <div>
                <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                  Category
                </label>
                <select
                  className="input-field"
                  value={editing.category}
                  onChange={(e) =>
                    setEditing({ ...editing, category: e.target.value as EquipmentCategory })
                  }
                >
                  <option value="machine">Pin-Loaded Machine</option>
                  <option value="free_weight">Free Weight</option>
                  <option value="cardio">Cardio Machine</option>
                  <option value="bodyweight">Bodyweight / Bands / TRX</option>
                </select>
              </div>
              <div>
                <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                  Unit
                </label>
                <select
                  className="input-field"
                  value={editing.weightUnit}
                  onChange={(e) =>
                    setEditing({ ...editing, weightUnit: e.target.value as WeightUnit })
                  }
                >
                  <option value="lbs">lbs</option>
                  <option value="kg">kg</option>
                </select>
              </div>
            </div>

            <div>
              <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                Exact Weight Plates ({editing.weightUnit}, comma-separated)
              </label>
              <input
                className="input-field mono"
                value={weightsInput}
                onChange={(e) => setWeightsInput(e.target.value)}
                placeholder="15, 30, 45, 60, 75, 90"
              />
              <div className="exercise-meta" style={{ marginTop: 4 }}>
                Leave empty for cardio, bodyweight, TRX, or bands.
              </div>
            </div>

            <div>
              <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                Notes (optional)
              </label>
              <input
                className="input-field"
                value={editing.notes ?? ''}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                placeholder="e.g., Seat setting 4"
              />
            </div>

            <button type="submit" className="btn btn-primary">
              Save Equipment
            </button>

            {!isNewEquipment &&
              (!confirmDelete ? (
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ alignSelf: 'center', color: 'var(--accent-rose)' }}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={14} /> Remove from My Gym
                </button>
              ) : (
                <div
                  style={{
                    background: 'var(--accent-rose-soft)',
                    borderRadius: 'var(--radius-md)',
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <span style={{ fontSize: '0.86rem' }}>
                    Remove <strong>{editing.name}</strong> from your gym? Past workouts are kept.
                    Tip: use <strong>Off</strong> if it&apos;s only temporarily out of order.
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: 1 }}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ flex: 1 }}
                      onClick={async () => {
                        await onDeleteEquipment(editing.id);
                        setEditing(null);
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
          </form>
        </div>
      )}

      {/* Link Custom Exercise Modal */}
      {addingExerciseFor && (
        <div className="modal-backdrop" onClick={() => setAddingExerciseFor(null)}>
          <form
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Link Custom Movement"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveNewExercise}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div className="sheet-handle" />
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <span className="section-label">{addingExerciseFor.name}</span>
                <h2 style={{ margin: '4px 0 0 0', fontSize: '1.08rem' }}>Link Custom Movement</h2>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setAddingExerciseFor(null)}
                aria-label="Close exercise modal"
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                Exercise Name
              </label>
              <input
                className="input-field"
                value={exName}
                onChange={(e) => setExName(e.target.value)}
                placeholder="e.g., Seated Shoulder Press"
                required
              />
            </div>

            <div>
              <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                Movement Pattern
              </label>
              <select
                className="input-field"
                value={exPattern}
                onChange={(e) => setExPattern(e.target.value as MovementPattern)}
              >
                <option value="upper_push">Upper Push (Chest / Shoulders)</option>
                <option value="upper_pull">Upper Pull (Back)</option>
                <option value="upper_isolation">Arms (Biceps / Triceps)</option>
                <option value="lower_squat">Lower Squat</option>
                <option value="lower_hinge">Lower Hinge</option>
                <option value="core">Abs &amp; Core</option>
              </select>
            </div>

            {(exPattern === 'upper_push' || exPattern === 'upper_pull') && (
              <div>
                <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                  Direction
                </label>
                <select
                  className="input-field"
                  value={exOrientation}
                  onChange={(e) => setExOrientation(e.target.value as 'horizontal' | 'vertical')}
                >
                  <option value="horizontal">
                    Horizontal ({exPattern === 'upper_push' ? 'chest press' : 'row'})
                  </option>
                  <option value="vertical">
                    Vertical ({exPattern === 'upper_push' ? 'overhead press' : 'pulldown'})
                  </option>
                </select>
              </div>
            )}

            <div>
              <label className="section-label" style={{ display: 'block', marginBottom: 6 }}>
                Primary Safety Cue (optional)
              </label>
              <input
                className="input-field"
                value={exCue}
                onChange={(e) => setExCue(e.target.value)}
                placeholder="e.g., Keep lower back pressed into the pad"
              />
            </div>

            <button type="submit" className="btn btn-primary">
              Add Movement
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
