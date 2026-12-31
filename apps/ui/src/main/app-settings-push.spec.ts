import { describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { DEFAULT_SETTINGS } from '../shared/contracts';
import { appSettingsSnapshotOf } from './app-settings';
import { AppSettingsSnapshotPush } from './app-settings-push';

const handle = {
  host: '127.0.0.1',
  port: 47625,
  token: 'launch-token',
} as unknown as DaemonHandle;

function answering(status: number): typeof fetch {
  return vi.fn(async () => new Response(null, { status }));
}

describe('AppSettingsSnapshotPush', () => {
  it('PUTs the snapshot to the daemon with the launch token', async () => {
    const fetchImpl = answering(200);
    const push = new AppSettingsSnapshotPush(vi.fn(), fetchImpl);
    const snapshot = appSettingsSnapshotOf(DEFAULT_SETTINGS);

    expect(await push.push(handle, snapshot)).toBe(true);

    const [url, init] = vi.mocked(fetchImpl).mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://127.0.0.1:47625/v1/app-settings/snapshot');
    expect(init.method).toBe('PUT');
    expect(init.headers).toEqual({
      authorization: 'Bearer launch-token',
      'content-type': 'application/json',
    });
    expect(JSON.parse(String(init.body))).toEqual(snapshot);
  });

  it('carries the limit of agents working at once, which the daemon reads from this copy', async () => {
    const fetchImpl = answering(200);
    const push = new AppSettingsSnapshotPush(vi.fn(), fetchImpl);

    await push.push(
      handle,
      appSettingsSnapshotOf({ ...DEFAULT_SETTINGS, agentsAtOnce: 2 }),
    );

    const [, init] = vi.mocked(fetchImpl).mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toMatchObject({
      settings: { agentsAtOnce: 2 },
    });
  });

  it('pushes after a write only when the snapshot changed', async () => {
    const fetchImpl = answering(200);
    const push = new AppSettingsSnapshotPush(vi.fn(), fetchImpl);
    const snapshot = appSettingsSnapshotOf(DEFAULT_SETTINGS);

    expect(await push.pushIfChanged(handle, snapshot)).toBe(true);
    expect(await push.pushIfChanged(handle, snapshot)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const themed = appSettingsSnapshotOf({
      ...DEFAULT_SETTINGS,
      theme: 'dark',
    });
    expect(await push.pushIfChanged(handle, themed)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
