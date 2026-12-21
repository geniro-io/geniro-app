import { describe, expect, it, vi } from 'vitest';

import type { DaemonHandle, Settings } from '../shared/contracts';
import { DEFAULT_SETTINGS, IPC } from '../shared/contracts';
import type { SettingsNotifyTarget } from './settings-changed-notify';
import { settingsWritten } from './settings-written';

const handle = {
  host: '127.0.0.1',
  port: 47625,
  token: 'launch-token',
} as unknown as DaemonHandle;

function window(send = vi.fn()): SettingsNotifyTarget {
  return {
    isDestroyed: () => false,
    webContents: { send } as unknown as SettingsNotifyTarget['webContents'],
  };
}

function answering(status: number): typeof fetch {
  return vi.fn(async () => new Response(null, { status }));
}

describe('settingsWritten', () => {
  it('tells the windows, asks the daemon to tell the paired devices, and runs each effect in order', () => {
    const folderOnly: Settings = { ...DEFAULT_SETTINGS, projectFolder: '/mac' };
    const send = vi.fn();
    const fetchImpl = answering(204);
    const order: string[] = [];
    const effects = ['first', 'second'].map((name) =>
      vi.fn(() => order.push(name)),
    );

    settingsWritten(folderOnly, {
      windows: () => [window(send)],
      handle: () => handle,
      reportAnnounce: vi.fn(),
      effects,
      fetchImpl,
    });

    expect(send).toHaveBeenCalledWith(IPC.onSettingsChanged);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://127.0.0.1:47625/v1/app-settings/changed');
    expect(init.method).toBe('POST');
    for (const effect of effects) {
      expect(effect).toHaveBeenCalledWith(folderOnly, handle);
    }
    expect(order).toEqual(['first', 'second']);
  });

  it('still tells the windows and runs the effects while no daemon is up', () => {
    const send = vi.fn();
    const fetchImpl = answering(204);
    const effect = vi.fn();

    settingsWritten(DEFAULT_SETTINGS, {
      windows: () => [window(send)],
      handle: () => null,
      reportAnnounce: vi.fn(),
      effects: [effect],
      fetchImpl,
    });

    expect(send).toHaveBeenCalledWith(IPC.onSettingsChanged);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(effect).toHaveBeenCalledWith(DEFAULT_SETTINGS, null);
  });

  it('reports a refused announcement and still runs the effects', async () => {
    const reportAnnounce = vi.fn();
    const effect = vi.fn();

    settingsWritten(DEFAULT_SETTINGS, {
      windows: () => [],
      handle: () => handle,
      reportAnnounce,
      effects: [effect],
      fetchImpl: answering(500),
    });
    await vi.waitFor(() => expect(reportAnnounce).toHaveBeenCalledTimes(1));

    expect(reportAnnounce).toHaveBeenCalledWith(expect.stringContaining('500'));
    expect(effect).toHaveBeenCalledTimes(1);
  });
});
