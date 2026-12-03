import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GymExportData } from '../types/gym';
import { DRIVE_TOKEN_STORAGE_KEY, GoogleDriveBackupProvider } from './googleDrive';

const sampleBackup: GymExportData = {
  version: 1,
  exportedAt: '2026-11-26T12:00:00Z',
  equipment: [],
  exercises: [],
  sessions: [],
  progress: [],
  settings: { userName: 'John', gymName: 'The Arden', onboardingCompleted: true },
};

describe('GoogleDriveBackupProvider', () => {
  const revokeSpy = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    revokeSpy.mockReset();
    window.google = {
      accounts: {
        oauth2: {
          initTokenClient: (cfg) => ({
            requestAccessToken: () => {
              cfg.callback({ access_token: 'mock-access-token', expires_in: 3600 });
            },
          }),
          revoke: revokeSpy,
        },
      },
    };
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    delete window.google;
  });

  it('persists OAuth token in localStorage across Android/iOS PWA restarts and cleans up on expiry or disconnect', async () => {
    const firstBoot = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    await firstBoot.connect();
    expect(firstBoot.isConnected()).toBe(true);
    expect(localStorage.getItem(DRIVE_TOKEN_STORAGE_KEY)).toBeTruthy();

    // Simulate closing the PWA and launching a brand-new app version / JS runtime
    delete window.google;
    const restartedApp = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    expect(restartedApp.isConnected()).toBe(true);

    // Simulate expired token in localStorage -> auto-cleans and reports false cleanly
    localStorage.setItem(
      DRIVE_TOKEN_STORAGE_KEY,
      JSON.stringify({ accessToken: 'old-token', expiresAt: Date.now() - 5_000 })
    );
    const nextDayApp = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    expect(nextDayApp.isConnected()).toBe(false);
    expect(localStorage.getItem(DRIVE_TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('reports unconfigured and refuses connect when clientId is blank', async () => {
    const provider = new GoogleDriveBackupProvider('   ');
    expect(provider.isConfigured()).toBe(false);
    await expect(provider.connect()).rejects.toThrow(/not configured/);
  });

  it('creates a new file with POST when no Drive backup exists, and updates in-place with PATCH when one exists', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    // 1st backup: search returns empty -> POST multipart upload
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ files: [] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ modifiedTime: '2026-11-26T12:05:00Z' }), { status: 200 })
      );

    const provider = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    await provider.connect();
    expect(provider.isConnected()).toBe(true);

    const first = await provider.backup(sampleBackup);
    expect(first.savedAt).toBe('2026-11-26T12:05:00Z');
    expect(fetchMock.mock.calls[1][1]?.method).toBe('POST');

    // 2nd backup: search finds existing file id -> PATCH multipart update
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ files: [{ id: 'drive-file-42', modifiedTime: '2026-11-26T12:05:00Z' }] }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ modifiedTime: '2026-11-26T12:10:00Z' }), { status: 200 })
      );

    const second = await provider.backup(sampleBackup);
    expect(second.savedAt).toBe('2026-11-26T12:10:00Z');
    expect(String(fetchMock.mock.calls[3][0])).toContain('drive-file-42');
    expect(fetchMock.mock.calls[3][1]?.method).toBe('PATCH');
  });

  it('restores backup JSON when present and returns null when Drive appDataFolder is empty', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const provider = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');

    // Empty Drive
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ files: [] }), { status: 200 }));
    expect(await provider.restore()).toBeNull();

    // Existing Drive backup
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ files: [{ id: 'file-99', modifiedTime: '2026-11-26T12:00:00Z' }] }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(sampleBackup), { status: 200 }));

    const restored = await provider.restore();
    expect(restored?.settings?.userName).toBe('John');
  });

  it('clears expired token on HTTP 401 and revokes token on disconnect()', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const provider = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    await provider.connect();

    fetchMock.mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));
    await expect(provider.restore()).rejects.toThrow(/expired/);
    expect(provider.isConnected()).toBe(false);

    await provider.connect();
    provider.disconnect();
    expect(revokeSpy).toHaveBeenCalledWith('mock-access-token');
    expect(provider.isConnected()).toBe(false);
  });

  it('handles OAuth callback errors, popup error_callback, HTTP 500 errors, and getLastBackupTime()', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    // 1. OAuth callback returns error
    window.google = {
      accounts: {
        oauth2: {
          initTokenClient: (cfg) => ({
            requestAccessToken: () => {
              cfg.callback({ error: 'access_denied', error_description: 'Access denied by user.' });
            },
          }),
          revoke: revokeSpy,
        },
      },
    };
    const deniedProvider = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    await expect(deniedProvider.connect()).rejects.toThrow(/Access denied by user/);

    // 2. OAuth popup closed triggers error_callback
    window.google = {
      accounts: {
        oauth2: {
          initTokenClient: (cfg) => ({
            requestAccessToken: () => {
              cfg.error_callback?.({ type: 'popup_closed' });
            },
          }),
          revoke: revokeSpy,
        },
      },
    };
    const popupClosedProvider = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    await expect(popupClosedProvider.connect()).rejects.toThrow(/popup_closed/);

    // 3. Dynamically loads GIS script tag when window.google is initially absent
    delete window.google;
    const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      const script = node as HTMLScriptElement;
      // Simulate script failure first
      queueMicrotask(() => script.onerror?.(new Event('error')));
      return node;
    });
    const scriptFailProvider = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    await expect(scriptFailProvider.connect()).rejects.toThrow(/Could not load Google sign-in/);

    // Now simulate successful GIS script load
    appendSpy.mockImplementation((node) => {
      const script = node as HTMLScriptElement;
      window.google = {
        accounts: {
          oauth2: {
            initTokenClient: (cfg) => ({
              requestAccessToken: () => {
                cfg.callback({ access_token: 'loaded-token', expires_in: 3600 });
              },
            }),
            revoke: revokeSpy,
          },
        },
      };
      queueMicrotask(() => script.onload?.(new Event('load')));
      return node;
    });

    const workingProvider = new GoogleDriveBackupProvider('client-123.apps.googleusercontent.com');
    await workingProvider.connect();
    expect(workingProvider.isConnected()).toBe(true);

    // 4. getLastBackupTime returns timestamp or null, and non-401 HTTP status throws Drive error
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ files: [{ id: 'f-1', modifiedTime: '2026-12-02T09:30:00Z' }] }),
        { status: 200 }
      )
    );
    expect(await workingProvider.getLastBackupTime()).toBe('2026-12-02T09:30:00Z');

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ files: [] }), { status: 200 }));
    expect(await workingProvider.getLastBackupTime()).toBeNull();

    fetchMock.mockResolvedValueOnce(new Response('Server Error', { status: 503 }));
    await expect(workingProvider.getLastBackupTime()).rejects.toThrow(/Google Drive error \(503\)/);
  });
});

