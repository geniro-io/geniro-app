import { describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { announceSettingsWritten } from './app-settings-announce';

const handle = {
  host: '127.0.0.1',
  port: 47625,
  token: 'launch-token',
} as unknown as DaemonHandle;

function answering(status: number): typeof fetch {
  return vi.fn(async () => new Response(null, { status }));
}

describe('announceSettingsWritten', () => {
  it('POSTs the empty announcement to the daemon with the launch token', async () => {
    const fetchImpl = answering(204);

    await announceSettingsWritten(handle, vi.fn(), fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('http://127.0.0.1:47625/v1/app-settings/changed');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ authorization: 'Bearer launch-token' });
    expect(init.body).toBeUndefined();
  });

  it('asks nothing while no daemon is up', async () => {
    const fetchImpl = answering(204);

    const report = vi.fn();

    await announceSettingsWritten(null, report, fetchImpl);

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it('reports a refusal and does not throw', async () => {
    const report = vi.fn();

    await announceSettingsWritten(handle, report, answering(500));

    expect(report).toHaveBeenCalledWith(expect.stringContaining('500'));
  });

  it('reports a lost connection and does not throw', async () => {
    const report = vi.fn();
    const lost = vi.fn(async () => {
      throw new Error('socket hang up');
    }) as unknown as typeof fetch;

    await announceSettingsWritten(handle, report, lost);

    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('socket hang up'),
    );
  });
});
