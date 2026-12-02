import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GymExportData } from '../types/gym';
import { backupFileName, shareOrDownloadBackup } from './backupProvider';

const sampleData: GymExportData = {
  version: 1,
  exportedAt: '2026-12-02T12:00:00Z',
  gyms: [{ id: 'building-gym', name: 'The Arden', isTemporary: false, createdAt: '2026-12-01T00:00:00Z' }],
  equipment: [],
  exercises: [],
  sessions: [],
  progress: [],
  exerciseLogs: [],
  settings: { userName: 'John', gymName: 'The Arden', onboardingCompleted: true },
};

describe('backupProvider (OS share sheet & local file download)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
  });

  it('formats backup filename with YYYY-MM-DD date stamp', () => {
    expect(backupFileName(new Date('2026-12-02T18:30:00Z'))).toBe('kinetic-backup-2026-12-02.json');
  });

  it('uses Web Share API when navigator.canShare({ files }) succeeds and returns "shared"', async () => {
    const shareSpy = vi.fn().mockResolvedValue(undefined);
    const canShareSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'share', { value: shareSpy, configurable: true });
    Object.defineProperty(navigator, 'canShare', { value: canShareSpy, configurable: true });

    const result = await shareOrDownloadBackup(sampleData);
    expect(result).toBe('shared');
    expect(canShareSpy).toHaveBeenCalledTimes(1);
    expect(shareSpy).toHaveBeenCalledTimes(1);
    expect(shareSpy.mock.calls[0][0].title).toBe('Kinetic backup');
    expect(shareSpy.mock.calls[0][0].files).toHaveLength(1);
  });

  it('rethrows AbortError when the user cancels the native share sheet without triggering a download', async () => {
    const abortErr = new DOMException('User cancelled share', 'AbortError');
    Object.defineProperty(navigator, 'share', {
      value: vi.fn().mockRejectedValue(abortErr),
      configurable: true,
    });
    Object.defineProperty(navigator, 'canShare', {
      value: vi.fn().mockReturnValue(true),
      configurable: true,
    });

    await expect(shareOrDownloadBackup(sampleData)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('falls back cleanly to anchor Blob download when share is unavailable or fails with a non-AbortError', async () => {
    Object.defineProperty(navigator, 'share', {
      value: vi.fn().mockRejectedValue(new Error('Share target failed')),
      configurable: true,
    });
    Object.defineProperty(navigator, 'canShare', {
      value: vi.fn().mockReturnValue(true),
      configurable: true,
    });

    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kinetic-backup');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const result = await shareOrDownloadBackup(sampleData);
    expect(result).toBe('downloaded');
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:kinetic-backup');
  });
});
