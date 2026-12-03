import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Download,
  RotateCcw,
  Share2,
  Upload,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { storageRepo } from '../db/storage';
import { shareOrDownloadBackup } from '../sync/backupProvider';
import { googleDriveBackup } from '../sync/googleDrive';
import type { AppSettings, GymExportData } from '../types/gym';
import { triggerHaptic } from '../utils/ux';

interface SettingsViewProps {
  settings: AppSettings;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onDataRestored: () => Promise<void>;
}

type Status = { kind: 'ok' | 'error'; text: string } | null;

interface PendingRestore {
  sourceLabel: string;
  data: GymExportData;
}

function formatTime(iso?: string | null): string {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onSaveSettings,
  onDataRestored,
}) => {
  const [userName, setUserName] = useState(settings.userName);
  const [savedFlash, setSavedFlash] = useState(false);

  const [driveConnected, setDriveConnected] = useState(googleDriveBackup.isConnected());
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveStatus, setDriveStatus] = useState<Status>(null);

  const [localStatus, setLocalStatus] = useState<Status>(null);
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const driveConfigured = googleDriveBackup.isConfigured();
  const soundEnabled = settings.soundEnabled !== false;
  const isDriveLinked = driveConnected || Boolean(settings.driveBackupEnabled);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const scheduleAutoSave = (nextName: string) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void onSaveSettings({
        ...settings,
        userName: nextName.trim(),
      });
      setSavedFlash(true);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setSavedFlash(false), 1600);
    }, 350);
  };

  const toggleSound = async () => {
    triggerHaptic(8);
    await onSaveSettings({
      ...settings,
      userName: userName.trim(),
      soundEnabled: !soundEnabled,
    });
  };

  const runDrive = async (action: () => Promise<void>) => {
    setDriveBusy(true);
    setDriveStatus(null);
    try {
      await action();
    } catch (err) {
      setDriveStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Something went wrong.' });
    } finally {
      setDriveConnected(googleDriveBackup.isConnected());
      setDriveBusy(false);
    }
  };

  const connectDrive = () =>
    runDrive(async () => {
      await googleDriveBackup.connect();
      const last = await googleDriveBackup.getLastBackupTime();
      await onSaveSettings({
        ...settings,
        userName: userName.trim(),
        driveBackupEnabled: true,
        lastCloudBackupAt: last ?? settings.lastCloudBackupAt,
      });
      setDriveStatus({
        kind: 'ok',
        text: last ? `Connected. Last Drive backup: ${formatTime(last)}.` : 'Connected. Ready to back up.',
      });
    });

  const backupToDrive = () =>
    runDrive(async () => {
      // Refresh token synchronously on user gesture BEFORE awaiting IndexedDB so mobile browsers never block GIS
      if (!googleDriveBackup.isConnected()) {
        await googleDriveBackup.connect();
      }
      const data = await storageRepo.exportAll();
      const { savedAt } = await googleDriveBackup.backup(data);
      await onSaveSettings({
        ...settings,
        userName: userName.trim(),
        driveBackupEnabled: true,
        lastCloudBackupAt: savedAt,
      });
      setDriveStatus({ kind: 'ok', text: 'Backed up to Google Drive.' });
    });

  const restoreFromDrive = () =>
    runDrive(async () => {
      if (!googleDriveBackup.isConnected()) {
        await googleDriveBackup.connect();
      }
      const data = await googleDriveBackup.restore();
      if (!data) {
        setDriveStatus({ kind: 'error', text: 'No Kinetic backup found in this Google account.' });
        return;
      }
      setPendingRestore({
        sourceLabel: `Google Drive backup (${formatTime(data.exportedAt)})`,
        data,
      });
    });

  const confirmRestore = async () => {
    if (!pendingRestore) return;
    const isDrive = pendingRestore.sourceLabel.startsWith('Google Drive');
    try {
      await storageRepo.importAll(pendingRestore.data);
      await onDataRestored();
      if (pendingRestore.data.settings) {
        setUserName(pendingRestore.data.settings.userName);
      }
      const msg: Status = { kind: 'ok', text: 'Backup restored on this device.' };
      if (isDrive) setDriveStatus(msg);
      else setLocalStatus(msg);
    } catch (err) {
      const msg: Status = {
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not restore backup.',
      };
      if (isDrive) setDriveStatus(msg);
      else setLocalStatus(msg);
    } finally {
      setPendingRestore(null);
    }
  };

  const disconnectDrive = async () => {
    googleDriveBackup.disconnect();
    setDriveConnected(false);
    await onSaveSettings({ ...settings, driveBackupEnabled: false });
    setDriveStatus({ kind: 'ok', text: 'Disconnected. Your Drive backup was not deleted.' });
  };

  const handleShare = async () => {
    try {
      const data = await storageRepo.exportAll();
      const how = await shareOrDownloadBackup(data);
      setLocalStatus({ kind: 'ok', text: how === 'shared' ? 'Backup shared.' : 'Backup downloaded.' });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setLocalStatus({ kind: 'error', text: 'Could not create backup.' });
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as GymExportData;
      if (!parsed || parsed.version !== 1) {
        throw new Error('Unsupported backup file format.');
      }
      setPendingRestore({
        sourceLabel: `file "${file.name}" (${formatTime(parsed.exportedAt)})`,
        data: parsed,
      });
    } catch (err) {
      setLocalStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Invalid backup file.' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const statusLine = (s: Status) =>
    s && (
      <p
        className="exercise-meta"
        style={{ marginTop: 10, color: s.kind === 'ok' ? 'var(--accent-emerald-bright)' : 'var(--accent-danger-text)' }}
        role="status"
      >
        {s.text}
      </p>
    );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div>
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">Stored privately on your phone unless you choose to back up.</p>
      </div>

      {/* Auto-Saving Personal Profile & Preferences */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <User size={14} /> Profile &amp; Preferences
          </span>
          {savedFlash && (
            <span className="badge badge-emerald">
              <Check size={11} /> Saved
            </span>
          )}
        </div>

        <div>
          <label htmlFor="settings-user-name" className="section-label" style={{ display: 'block', marginBottom: 6 }}>
            Your name
          </label>
          <input
            id="settings-user-name"
            className="input-field"
            value={userName}
            onChange={(e) => {
              const next = e.target.value;
              setUserName(next);
              scheduleAutoSave(next);
            }}
            placeholder="e.g., John"
            maxLength={40}
            autoComplete="given-name"
          />
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            paddingTop: 12,
            borderTop: '1px solid var(--border-hairline)',
          }}
        >
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>Timer Countdown Sounds</div>
            <div className="exercise-meta">Soft 3-2-1 ticks &amp; completion chime</div>
          </div>
          <button
            type="button"
            className={`availability-pill ${soundEnabled ? 'on' : 'off'}`}
            onClick={() => void toggleSound()}
            aria-label="Toggle timer countdown sounds"
          >
            {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            {soundEnabled ? 'On' : 'Off'}
          </button>
        </div>
      </div>

      {/* Google Drive */}
      <div className="card">
        <div className="card-header">
          <span className="section-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {isDriveLinked ? <Cloud size={14} /> : <CloudOff size={14} />} Google Drive Backup
          </span>
          {driveConfigured && (
            <span className={`badge ${isDriveLinked ? 'badge-emerald' : 'badge-slate'}`}>
              {isDriveLinked ? 'Connected' : 'Off'}
            </span>
          )}
        </div>

        {!driveConfigured ? (
          <p className="page-subtitle">
            Use <strong>Share Backup</strong> below and pick <strong>Save to Drive</strong> from your
            phone&apos;s share sheet.
          </p>
        ) : (
          <>
            <p className="page-subtitle" style={{ marginBottom: 12 }}>
              Saves your gyms, machines, workouts, and settings to a hidden app folder in your Google
              Drive. Kinetic cannot access any other Drive files.
            </p>
            <div className="exercise-meta" style={{ marginBottom: 12 }}>
              Last backup: <span className="mono">{formatTime(settings.lastCloudBackupAt)}</span>
            </div>

            {!isDriveLinked ? (
              <button type="button" className="btn btn-primary" onClick={connectDrive} disabled={driveBusy}>
                <Cloud size={16} /> {driveBusy ? 'Connecting…' : 'Connect Google Drive'}
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={backupToDrive} disabled={driveBusy}>
                    <Upload size={16} /> {driveBusy ? 'Working…' : 'Back Up Now'}
                  </button>
                  <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={restoreFromDrive} disabled={driveBusy}>
                    <RotateCcw size={16} /> Restore
                  </button>
                </div>
                <button type="button" className="btn-ghost" onClick={disconnectDrive} style={{ alignSelf: 'flex-start' }}>
                  Disconnect
                </button>
              </div>
            )}
          </>
        )}
        {statusLine(driveStatus)}
      </div>

      {/* Local file backup */}
      <div className="card">
        <div className="card-header">
          <span className="section-label">Backup File</span>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={handleShare}>
            <Share2 size={16} /> Share Backup
          </button>
          <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => fileInputRef.current?.click()}>
            <Download size={16} /> Restore File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={handleImport}
          />
        </div>
        {statusLine(localStatus)}
      </div>

      {pendingRestore && (
        <div className="modal-backdrop" onClick={() => setPendingRestore(null)}>
          <div
            className="modal-sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            <div className="sheet-handle" />
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Restore Backup?</h2>
            <p className="page-subtitle">
              This will replace all gyms, machines, workout history, and settings on this device with your{' '}
              <strong>{pendingRestore.sourceLabel}</strong>.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setPendingRestore(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1 }}
                onClick={confirmRestore}
              >
                Restore Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
