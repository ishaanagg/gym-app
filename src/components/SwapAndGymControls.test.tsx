import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { DEFAULT_EXERCISES } from '../data/defaultExercises';
import { DEFAULT_EQUIPMENT } from '../data/defaultInventory';
import { storageRepo } from '../db/storage';
import { generateWorkoutSession } from '../engine/workoutGenerator';
import { SwapModal } from './SwapModal';

describe('SwapModal, MyGymView Advanced Controls, TodayView Actions, and Full WorkoutPlayer Controls', () => {
  beforeEach(async () => {
    await storageRepo.clearAllForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('swaps exercises pre-workout in TodayView, shuffles, adds moves, discards paused sessions, and shows empty SwapModal state when no alternatives exist', async () => {
    await storageRepo.initializeAndLoad();
    await storageRepo.saveSettings({
      userName: 'John',
      gymName: 'The Arden',
      onboardingCompleted: true,
    });

    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await screen.findByRole('heading', { name: /Ready, John\?/i });

    // 1. Expand Tune pill -> toggle target pill, Balanced reset, Intensity Hard, and Shuffle
    await user.click(screen.getByRole('button', { name: /Tune intensity and focus areas/i }));
    await user.click(screen.getByRole('button', { name: 'Chest' }));
    await user.click(screen.getByRole('button', { name: 'Balanced' }));
    await user.click(screen.getByRole('radio', { name: /Hard/i }));
    await user.click(screen.getByRole('button', { name: /Shuffle/i }));

    // 2. Pre-workout "+ Add Move" sheet on TodayView
    await user.click(screen.getByRole('button', { name: /Add Move/i }));
    const addDialog = await screen.findByRole('dialog');
    await user.type(within(addDialog).getByLabelText(/Search exercises/i), 'bicep curls');
    const row = within(addDialog).getByText('Dumbbell Bicep Curls').closest('.exercise-row') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: /Add/i }));
    expect(screen.getAllByText('Dumbbell Bicep Curls').length).toBeGreaterThanOrEqual(1);

    // 3. Pre-workout Swap button on a strength exercise opens SwapModal & replaces the exercise
    const swapButtons = screen.getAllByRole('button', { name: /^Swap /i });
    expect(swapButtons.length).toBeGreaterThan(2);
    await user.click(swapButtons[1]); // First strength movement

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Machine Occupied\?/i)).toBeInTheDocument();
    const selectButtons = within(dialog).getAllByRole('button', { name: /^Select$/i });
    expect(selectButtons.length).toBeGreaterThan(0);
    await user.click(selectButtons[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // 4. Start workout, Pause for Later, then click "Discard" on TodayView's Paused Session banner
    await user.click(screen.getByRole('button', { name: /Begin 30-Min Session/i }));
    await user.click(await screen.findByRole('button', { name: /^Pause$/i }));
    await user.click(screen.getByRole('button', { name: /Pause for Later/i }));
    expect(await screen.findByText(/Paused Session/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Discard$/i }));
    expect(screen.queryByText(/Paused Session/i)).not.toBeInTheDocument();

    unmount();

    // 5. Direct SwapModal empty-candidates state when no other equipment is available
    const singleSession = generateWorkoutSession(20, [], DEFAULT_EXERCISES, [], {}, () => 0);
    const warmupPlanned = singleSession.blocks[0].exercises[0];
    const warmupEx = DEFAULT_EXERCISES.find((e) => e.id === warmupPlanned.exerciseId)!;
    const onClose = vi.fn();

    render(
      <SwapModal
        target={{ blockType: 'warmup', planned: warmupPlanned, exercise: warmupEx }}
        session={singleSession}
        equipment={DEFAULT_EQUIPMENT.map((e) => ({ ...e, isAvailable: false }))}
        exercises={[warmupEx]}
        recentSessions={[]}
        onSelect={vi.fn()}
        onClose={onClose}
      />
    );
    expect(screen.getByText(/No other available movements match this slot/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Close swap modal/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('edits & deletes equipment, toggles machines On/Off, links custom vertical/horizontal movements, promotes temp gyms, and removes secondary gyms', async () => {
    await storageRepo.initializeAndLoad();
    await storageRepo.saveSettings({
      userName: 'John',
      gymName: 'The Arden',
      onboardingCompleted: true,
    });

    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: /Ready, John\?/i });

    // Open Header Location Quick-Switcher -> jump to Customize Equipment & Gyms
    await user.click(screen.getByTitle(/Switch or customize your gym/i));
    const switcher = await screen.findByRole('dialog', { name: /Switch Gym Location/i });
    await user.click(within(switcher).getByRole('button', { name: /Customize Equipment & Gyms/i }));
    expect(await screen.findByRole('heading', { name: 'The Arden' })).toBeInTheDocument();

    // Inline Rename Gym in My Gym ("The Arden" -> "The Arden Club" -> back to "The Arden")
    await user.click(screen.getByRole('button', { name: /Rename gym/i }));
    const renameInput = screen.getByLabelText(/Gym name/i);
    await user.clear(renameInput);
    await user.type(renameInput, 'The Arden');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(await screen.findByRole('heading', { name: 'The Arden' })).toBeInTheDocument();

    // 1. Toggle first machine Off and back On
    const firstEqName = DEFAULT_EQUIPMENT[0].name;
    const toggleBtn = screen.getByRole('button', { name: `Toggle ${firstEqName}` });
    await user.click(toggleBtn);
    await waitFor(() => {
      expect(toggleBtn).toHaveTextContent('Off');
    });
    await user.click(toggleBtn);
    await waitFor(() => {
      expect(toggleBtn).toHaveTextContent('On');
    });

    // 2. Open Edit sheet -> test Start/Max/Step Range Builder, personal setup note, and + Custom Move!
    await user.click(screen.getByRole('button', { name: `Edit ${firstEqName}` }));
    const editModal = await screen.findByRole('dialog', { name: `Edit ${firstEqName}` });

    // Adjust Max weight from 50 -> 35 via the Range Builder (zero CSV typing!)
    const maxInput = within(editModal).getByLabelText(/Max \(lbs\)/i);
    await user.clear(maxInput);
    await user.type(maxInput, '35');
    expect(within(editModal).getByText(/5–35 lbs · 5 lb steps/i)).toBeInTheDocument();

    const notesInput = within(editModal).getByPlaceholderText(/Seat setting 4/i);
    await user.clear(notesInput);
    await user.type(notesInput, 'Seat pin 5');
    await user.click(within(editModal).getByRole('button', { name: /Save Equipment/i }));

    expect(await screen.findByText('Seat pin 5')).toBeInTheDocument();
    expect(screen.getByText('5–35 lbs · 5 lb steps')).toBeInTheDocument();

    // Verify IndexedDB saved exact generated array [5, 10, 15, 20, 25, 30, 35]
    const savedState = await storageRepo.initializeAndLoad();
    expect(savedState.equipment.find((e) => e.name === firstEqName)?.weightOptions).toEqual([
      5, 10, 15, 20, 25, 30, 35,
    ]);

    // 3. Re-open Edit -> launch "+ Custom Move" with Vertical Upper Push direction
    await user.click(screen.getByRole('button', { name: `Edit ${firstEqName}` }));
    const editForMove = await screen.findByRole('dialog', { name: `Edit ${firstEqName}` });
    await user.click(within(editForMove).getByRole('button', { name: /Custom Move/i }));

    const customModal = await screen.findByRole('dialog', { name: /Link Custom Movement/i });
    await user.type(
      within(customModal).getByPlaceholderText(/Seated Shoulder Press/i),
      'Matrix Viking Press'
    );
    const selects = within(customModal).getAllByRole('combobox');
    await user.selectOptions(selects[0], 'upper_push');
    await user.selectOptions(selects[1], 'vertical');
    await user.type(
      within(customModal).getByPlaceholderText(/Keep lower back pressed/i),
      'Drive overhead without arching ribs'
    );
    await user.click(within(customModal).getByRole('button', { name: /Add Movement/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /Link Custom Movement/i })).not.toBeInTheDocument();
    });

    // 4. Edit Olympic Barbell (irregular stack -> opens in Custom Plates mode) & remove first machine
    const barbellEq = DEFAULT_EQUIPMENT.find((e) => e.id === 'eq-barbell-rack')!;
    await user.click(screen.getByRole('button', { name: `Edit ${barbellEq.name}` }));
    const bbModal = await screen.findByRole('dialog', { name: `Edit ${barbellEq.name}` });
    expect(within(bbModal).getByRole('radio', { name: /Custom Plates/i })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await user.click(within(bbModal).getByRole('button', { name: /Close editor/i }));

    await user.click(screen.getByRole('button', { name: `Edit ${firstEqName}` }));
    const deleteModal = await screen.findByRole('dialog', { name: `Edit ${firstEqName}` });
    await user.click(within(deleteModal).getByRole('button', { name: /Remove from My Gym/i }));
    await user.click(within(deleteModal).getByRole('button', { name: /^Cancel$/i }));
    await user.click(within(deleteModal).getByRole('button', { name: /Remove from My Gym/i }));
    await user.click(within(deleteModal).getByRole('button', { name: /^Remove$/i }));
    await waitFor(() => {
      expect(screen.queryByText(firstEqName)).not.toBeInTheDocument();
    });

    // 4. Create a Temporary Hotel Gym (Bodyweight template), Promote to Permanent ("Save Permanently"),
    // switch back via Today's "Back to The Arden", then delete the secondary gym!
    await user.click(screen.getByRole('button', { name: /\+ Hotel \/ Temp/i }));
    const gymDialog = await screen.findByRole('dialog', { name: /Add Gym or Temporary Visit/i });
    await user.type(within(gymDialog).getByLabelText(/Gym Name/i), 'Hilton Room');
    await user.click(within(gymDialog).getByText(/Bodyweight \/ Hotel Room Only/i));
    await user.click(within(gymDialog).getByRole('button', { name: /Start Hotel \/ Temp Visit/i }));

    expect(await screen.findByRole('heading', { name: 'Hilton Room' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Save Permanently/i }));

    // Now it's a permanent secondary gym -> shows "Set as Default Gym" and "Remove Gym"
    expect(await screen.findByRole('button', { name: /Set as Default Gym/i })).toBeInTheDocument();

    // Quick detour to Today to exercise 1-tap "Back to The Arden" button
    await user.click(screen.getByRole('button', { name: /Today/i }));
    await user.click(await screen.findByRole('button', { name: /Back to The Arden/i }));
    expect(screen.queryByRole('button', { name: /Back to The Arden/i })).not.toBeInTheDocument();

    // Switch back to Hilton Room in My Gym and remove it cleanly
    await user.click(screen.getByRole('button', { name: /My Gym/i }));
    await user.click(await screen.findByRole('button', { name: /Hilton Room/i }));
    await user.click(await screen.findByRole('button', { name: /Remove Gym/i }));
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    await user.click(screen.getByRole('button', { name: /Remove Gym/i }));
    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    expect(await screen.findByRole('heading', { name: 'The Arden' })).toBeInTheDocument();
  });

  it('exercises WorkoutPlayer timed countdown, sound mute, rest controls (+15s/30s/Dismiss), mid-workout Swap, Previous/Skip, and natural Finish Now', async () => {
    await storageRepo.initializeAndLoad();
    await storageRepo.saveSettings({
      userName: 'John',
      gymName: 'The Arden',
      onboardingCompleted: true,
    });

    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: /Ready, John\?/i });

    await user.click(screen.getByRole('radio', { name: /20/i }));
    await user.click(screen.getByRole('button', { name: /Begin 20-Min Session/i }));

    // 1. Timed warm-up controls: Start Timer -> Pause Timer -> Reset Timer -> Mute/Unmute sound
    await user.click(await screen.findByRole('button', { name: /Start Timer/i }));
    expect(screen.getByRole('button', { name: /Pause Timer/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Pause Timer/i }));
    await user.click(screen.getByRole('button', { name: /Reset timer/i }));

    const muteBtn = screen.getByRole('button', { name: /Mute timer sounds/i });
    await user.click(muteBtn);
    expect(await screen.findByRole('button', { name: /Unmute timer sounds/i })).toBeInTheDocument();

    // 2. Advance to Strength step, test Decrease weight/reps, mid-workout Swap, and Rest timer controls
    await user.click(screen.getByRole('button', { name: /Done — Next Movement/i }));

    await user.click(await screen.findByRole('button', { name: /Decrease weight/i }));
    await user.click(screen.getByRole('button', { name: /Decrease reps/i }));
    await user.click(screen.getByRole('button', { name: /Increase reps/i }));

    // Mid-workout Swap modal
    const midSwapBtn = screen.getByRole('button', { name: /^Swap /i });
    await user.click(midSwapBtn);
    const swapDialog = await screen.findByRole('dialog');
    const swapChoices = within(swapDialog).getAllByRole('button', { name: /^Select$/i });
    await user.click(swapChoices[0]);

    // Complete Set 1 -> exercise +15s, 30s reset, and Dismiss on inline rest bar
    await user.click(await screen.findByRole('button', { name: /Complete Set 1/i }));
    expect(screen.getByRole('status')).toHaveTextContent('0:30');
    await user.click(screen.getByRole('button', { name: /\+15s/i }));
    expect(screen.getByRole('status')).toHaveTextContent('0:45');
    await user.click(screen.getByRole('button', { name: /Reset rest to 30 seconds/i }));
    expect(screen.getByRole('status')).toHaveTextContent('0:30');
    await user.click(screen.getByRole('button', { name: /Dismiss/i }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // 3. Test Previous button -> goes back to step 1, then Skip all the way to the final stretch & Finish!
    await user.click(screen.getByRole('button', { name: /Previous/i }));
    expect(await screen.findByRole('button', { name: /Done — Next Movement/i })).toBeInTheDocument();

    // Skip forward until we reach the last step ("Complete & Finish Workout" / "Finish Now")
    for (let i = 0; i < 12; i++) {
      const finishNowBtn = screen.queryByRole('button', { name: /Complete & Finish Workout/i });
      if (finishNowBtn) {
        await user.click(finishNowBtn);
        break;
      }
      await user.click(screen.getByRole('button', { name: /Skip/i }));
    }

    expect(await screen.findByRole('heading', { name: /Session Complete/i })).toBeInTheDocument();
  });

  it('quick-starts a Hotel Gym visit from the Header Location Switcher and filters Strength Progression by gym in Momentum', async () => {
    await storageRepo.initializeAndLoad();
    await storageRepo.saveSettings({
      userName: 'John',
      gymName: 'The Arden',
      onboardingCompleted: true,
    });

    // Seed progression across two distinct gyms so Momentum renders the gym scope filter
    await storageRepo.saveExerciseProgress({
      exerciseId: 'ex-machine-chest-press',
      currentWeight: 105,
      lastReps: 15,
      lastEffort: 'easy',
      isCalibrated: false,
      source: 'logged',
      totalSessions: 4,
      lastGymId: 'building-gym',
      lastGymName: 'The Arden',
      updatedAt: '2026-12-01T08:00:00Z',
    });
    await storageRepo.saveExerciseProgress({
      exerciseId: 'ex-db-floor-press',
      currentWeight: 35,
      lastReps: 14,
      lastEffort: 'just_right',
      isCalibrated: false,
      source: 'logged',
      totalSessions: 2,
      lastGymId: 'gym-hotel-prev',
      lastGymName: 'Westin Hotel Gym',
      updatedAt: '2026-12-02T08:00:00Z',
    });

    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole('heading', { name: /Ready, John\?/i });

    // 1. Open Header Location Quick-Switcher -> Quick-Start Hotel Gym Visit in 1 tap!
    await user.click(screen.getByTitle(/Switch or customize your gym/i));
    const switcher = await screen.findByRole('dialog', { name: /Switch Gym Location/i });
    await user.click(within(switcher).getByRole('button', { name: /Quick-Start Hotel Gym Visit/i }));

    expect(await screen.findByRole('button', { name: /Back to The Arden/i })).toBeInTheDocument();

    // 2. Re-open Header Location Quick-Switcher -> switch right back to The Arden
    await user.click(screen.getByTitle(/Switch or customize your gym/i));
    const switcher2 = await screen.findByRole('dialog', { name: /Switch Gym Location/i });
    await user.click(within(switcher2).getByRole('button', { name: /The Arden/i }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Back to The Arden/i })).not.toBeInTheDocument();
    });

    // 3. Open Momentum -> filter Strength Progression between All Gyms and The Arden
    await user.click(screen.getByRole('button', { name: /Momentum/i }));
    const filterGroup = await screen.findByRole('group', { name: /Filter progression by gym/i });
    expect(screen.getByText(/Westin Hotel Gym/i)).toBeInTheDocument();

    await user.click(within(filterGroup).getByRole('button', { name: 'The Arden' }));
    expect(screen.queryByText(/Westin Hotel Gym/i)).not.toBeInTheDocument();
    expect(screen.getByText(/105 → 120 lbs/i)).toBeInTheDocument();

    await user.click(within(filterGroup).getByRole('button', { name: 'All Gyms' }));
    expect(screen.getByText(/Westin Hotel Gym/i)).toBeInTheDocument();
  });
});


