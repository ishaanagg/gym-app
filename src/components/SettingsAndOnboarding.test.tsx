import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { storageRepo } from '../db/storage';
import * as backupProvider from '../sync/backupProvider';
import { googleDriveBackup } from '../sync/googleDrive';
import type { GymExportData } from '../types/gym';
import { OnboardingView } from './OnboardingView';
import { SettingsView } from './SettingsView';

describe('SettingsView & OnboardingView Backup, Profile, and Cloud Sync Journeys', () => {
  beforeEach(async () => {
    localStorage.clear();
    await storageRepo.clearAllForTests();
    googleDriveBackup.disconnect();
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    googleDriveBackup.disconnect();
  });

  it('auto-saves profile edits, exports local backup files, validates corrupt files, and restores valid JSON backups', async () => {
    await storageRepo.initializeAndLoad();
    await storageRepo.saveSettings({
      userName: 'John',
      gymName: 'The Arden',
      onboardingCompleted: true,
    });

    const shareSpy = vi
      .spyOn(backupProvider, 'shareOrDownloadBackup')
      .mockResolvedValueOnce('downloaded')
      .mockResolvedValueOnce('shared')
      .mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'))
      .mockRejectedValueOnce(new Error('Disk full'));

    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByRole('heading', { name: /Ready, John\?/i });

    // Open Settings tab
    await user.click(screen.getByRole('button', { name: /Settings/i }));
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();

    // 1. Debounced auto-save on personal name + Timer Countdown Sounds preference toggle
    const nameInput = screen.getByLabelText(/Your name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Johnny');

    expect(await screen.findByText(/^Saved$/i)).toBeInTheDocument();
    await waitFor(async () => {
      const saved = await storageRepo.initializeAndLoad();
      expect(saved.settings.userName).toBe('Johnny');
    });

    const soundToggle = screen.getByRole('button', { name: /Toggle timer countdown sounds/i });
    expect(soundToggle).toHaveTextContent('On');
    await user.click(soundToggle);
    await waitFor(() => {
      expect(soundToggle).toHaveTextContent('Off');
    });

    // 2. Share Backup button: downloaded, shared, AbortError (silent), and generic error
    const shareBtn = screen.getByRole('button', { name: /Share Backup/i });
    await user.click(shareBtn);
    expect(await screen.findByText(/Backup downloaded\./i)).toBeInTheDocument();

    await user.click(shareBtn);
    expect(await screen.findByText(/Backup shared\./i)).toBeInTheDocument();

    await user.click(shareBtn); // AbortError -> keeps status quiet
    await user.click(shareBtn); // Error -> shows error status
    expect(await screen.findByText(/Could not create backup\./i)).toBeInTheDocument();
    expect(shareSpy).toHaveBeenCalledTimes(4);

    // 3. Restore File input: test invalid JSON, unsupported version, Cancel modal, and Confirm Restore Data
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).not.toBeNull();

    // Clicking "Restore File" triggers hidden file input click cleanly
    const inputClickSpy = vi.spyOn(fileInput, 'click');
    await user.click(screen.getByRole('button', { name: /Restore File/i }));
    expect(inputClickSpy).toHaveBeenCalled();

    // Invalid JSON file
    const badFile = new File(['{not-json'], 'corrupt.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByRole('status')).toBeInTheDocument();

    // Unsupported backup version
    const wrongVerFile = new File([JSON.stringify({ version: 2 })], 'v2.json', {
      type: 'application/json',
    });
    fireEvent.change(fileInput, { target: { files: [wrongVerFile] } });
    expect(await screen.findByText(/Unsupported backup file format\./i)).toBeInTheDocument();

    // Valid backup file -> Cancel first, then Confirm Restore Data
    const baseExport = await storageRepo.exportAll();
    const validBackup: GymExportData = {
      ...baseExport,
      exportedAt: '2026-12-02T10:00:00Z',
      settings: {
        ...baseExport.settings,
        userName: 'Restored John',
        gymName: 'Restored Harbor Gym',
        onboardingCompleted: true,
      },
    };
    const validFile = new File([JSON.stringify(validBackup)], 'kinetic-backup.json', {
      type: 'application/json',
    });

    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(await screen.findByRole('heading', { name: /Restore Backup\?/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByRole('heading', { name: /Restore Backup\?/i })).not.toBeInTheDocument();

    // Re-upload and confirm Restore Data
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    await user.click(await screen.findByRole('button', { name: /Restore Data/i }));
    expect(await screen.findByText(/Backup restored on this device\./i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Your name/i)).toHaveValue('Restored John');
  });

  it('connects, backs up, restores, handles errors, and disconnects Google Drive in SettingsView (plus unconfigured fallback)', async () => {
    await storageRepo.initializeAndLoad();
    let currentSettings = {
      userName: 'John',
      gymName: 'The Arden',
      onboardingCompleted: true,
    };
    await storageRepo.saveSettings(currentSettings);

    let connected = false;
    vi.spyOn(googleDriveBackup, 'isConfigured').mockReturnValue(true);
    vi.spyOn(googleDriveBackup, 'isConnected').mockImplementation(() => connected);
    const connectSpy = vi.spyOn(googleDriveBackup, 'connect').mockImplementation(async () => {
      connected = true;
    });
    const disconnectSpy = vi.spyOn(googleDriveBackup, 'disconnect').mockImplementation(() => {
      connected = false;
    });
    vi.spyOn(googleDriveBackup, 'getLastBackupTime').mockResolvedValue('2026-12-01T15:00:00Z');
    vi.spyOn(googleDriveBackup, 'backup').mockResolvedValue({ savedAt: '2026-12-02T16:00:00Z' });

    const sampleCloudData = await storageRepo.exportAll();
    const restoreSpy = vi
      .spyOn(googleDriveBackup, 'restore')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...sampleCloudData,
        settings: {
          userName: 'Cloud John',
          gymName: 'Cloud Gym',
          onboardingCompleted: true,
        },
      });

    const onSaveSettings = vi.fn(async (next) => {
      currentSettings = next;
      await storageRepo.saveSettings(next);
    });
    const onDataRestored = vi.fn(async () => {});

    const user = userEvent.setup();
    const { unmount } = render(
      <SettingsView
        settings={currentSettings}
        onSaveSettings={onSaveSettings}
        onDataRestored={onDataRestored}
      />
    );

    // 1. Connect Google Drive
    await user.click(screen.getByRole('button', { name: /Connect Google Drive/i }));
    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Connected\. Last Drive backup:/i)).toBeInTheDocument();

    // 2. Back Up Now
    await user.click(screen.getByRole('button', { name: /Back Up Now/i }));
    expect(await screen.findByText(/Backed up to Google Drive\./i)).toBeInTheDocument();

    // 3. Restore when Drive is empty -> error banner
    await user.click(screen.getByRole('button', { name: /^Restore$/i }));
    expect(
      await screen.findByText(/No Kinetic backup found in this Google account\./i)
    ).toBeInTheDocument();

    // 4. Restore when Drive has backup -> opens confirmation dialog -> Restore Data
    await user.click(screen.getByRole('button', { name: /^Restore$/i }));
    expect(await screen.findByRole('heading', { name: /Restore Backup\?/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Restore Data/i }));
    expect(await screen.findByText(/Backup restored on this device\./i)).toBeInTheDocument();
    expect(onDataRestored).toHaveBeenCalledTimes(1);
    expect(restoreSpy).toHaveBeenCalledTimes(2);

    // 5. Disconnect Google Drive
    await user.click(screen.getByRole('button', { name: /Disconnect/i }));
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/Disconnected\. Your Drive backup was not deleted\./i)
    ).toBeInTheDocument();

    // 6. Drive connect failure surfaces error text
    connectSpy.mockRejectedValueOnce(new Error('Popup blocked'));
    await user.click(screen.getByRole('button', { name: /Connect Google Drive/i }));
    expect(await screen.findByText(/Popup blocked/i)).toBeInTheDocument();

    unmount();

    // 7. Reopening PWA after restart / overnight token expiry keeps Drive linked ("Connected" + Back Up Now)
    connected = false;
    const { unmount: unmountRestart } = render(
      <SettingsView
        settings={{ ...currentSettings, driveBackupEnabled: true }}
        onSaveSettings={onSaveSettings}
        onDataRestored={onDataRestored}
      />
    );
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Connect Google Drive/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Back Up Now/i }));
    expect(await screen.findByText(/Backed up to Google Drive\./i)).toBeInTheDocument();
    unmountRestart();

    // 8. Unconfigured build renders Share Backup guidance
    vi.spyOn(googleDriveBackup, 'isConfigured').mockReturnValue(false);
    render(
      <SettingsView
        settings={currentSettings}
        onSaveSettings={onSaveSettings}
        onDataRestored={onDataRestored}
      />
    );
    expect(screen.getByText(/Save to Drive/i)).toBeInTheDocument();
  });

  it('covers OnboardingView Step 1 Drive restore & Step 2 Turn On Google Drive Backup + Back navigation', async () => {
    await storageRepo.initializeAndLoad();
    const exported = await storageRepo.exportAll();

    vi.spyOn(googleDriveBackup, 'isConfigured').mockReturnValue(true);
    const connectSpy = vi.spyOn(googleDriveBackup, 'connect').mockResolvedValue(undefined);
    const restoreSpy = vi
      .spyOn(googleDriveBackup, 'restore')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...exported,
        settings: { userName: 'John', gymName: 'The Arden', onboardingCompleted: true },
      });
    const backupSpy = vi
      .spyOn(googleDriveBackup, 'backup')
      .mockResolvedValue({ savedAt: '2026-12-02T17:00:00Z' });

    const onComplete = vi.fn(async () => {});
    const onRestoredFromDrive = vi.fn(async () => {});

    const user = userEvent.setup();
    const { unmount } = render(
      <OnboardingView
        initialSettings={{ userName: '', gymName: 'My Building Gym' }}
        onComplete={onComplete}
        onRestoredFromDrive={onRestoredFromDrive}
      />
    );

    // 1. Step 1 Restore when no Drive backup exists -> shows clear message
    await user.click(screen.getByRole('button', { name: /Already have a Google Drive backup\? Restore/i }));
    expect(
      await screen.findByText(/No existing Kinetic backup was found in that Google account\./i)
    ).toBeInTheDocument();

    // 2. Step 1 Restore when Drive backup exists -> imports & invokes onRestoredFromDrive
    await user.click(screen.getByRole('button', { name: /Already have a Google Drive backup\? Restore/i }));
    await waitFor(() => {
      expect(onRestoredFromDrive).toHaveBeenCalledTimes(1);
    });
    expect(restoreSpy).toHaveBeenCalledTimes(2);
    unmount();

    // 3. Fresh OnboardingView -> Advance to Step 2, test "← Back to Profile", then test Step 2 Drive failure & success
    render(
      <OnboardingView
        initialSettings={{ userName: '', gymName: 'My Building Gym' }}
        onComplete={onComplete}
        onRestoredFromDrive={onRestoredFromDrive}
      />
    );
    await user.type(screen.getByLabelText(/What should we call you/i), 'John');
    await user.click(screen.getByRole('button', { name: /Continue/i }));
    expect(await screen.findByRole('heading', { name: /Turn on Google Drive Backup/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Back to Profile/i }));
    expect(await screen.findByLabelText(/What should we call you/i)).toHaveValue('John');

    await user.click(screen.getByRole('button', { name: /Continue/i }));

    // Simulate OAuth error first
    connectSpy.mockRejectedValueOnce(new Error('OAuth cancelled'));
    await user.click(screen.getByRole('button', { name: /Turn On Google Drive Backup/i }));
    expect(await screen.findByText(/OAuth cancelled/i)).toBeInTheDocument();

    // Now succeed
    await user.click(screen.getByRole('button', { name: /Turn On Google Drive Backup/i }));
    await waitFor(() => {
      expect(backupSpy).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          userName: 'John',
          driveBackupEnabled: true,
          lastCloudBackupAt: '2026-12-02T17:00:00Z',
        })
      );
    });

    // 4. Even if storage or upload throws after OAuth succeeds (or when tapping Set Up Later), user is never trapped on Step 2
    onComplete.mockClear();
    vi.spyOn(storageRepo, 'saveSettings').mockRejectedValueOnce(
      new DOMException(
        "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.",
        'InvalidStateError'
      )
    );
    await user.click(screen.getByRole('button', { name: /Turn On Google Drive Backup/i }));
    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledWith(
        expect.objectContaining({
          userName: 'John',
          onboardingCompleted: true,
          driveBackupEnabled: true,
        })
      );
    });

    onComplete.mockRejectedValueOnce(new Error('Simulated Safari Private Mode storage block'));
    await user.click(screen.getByRole('button', { name: /Set Up Later in Settings/i }));
    expect(onComplete).toHaveBeenCalledTimes(2);
  });
});
