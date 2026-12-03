import { describe, expect, it } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { GeniroToolsPush } from './geniro-tools-push';

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'launch-token',
  version: '0.0.0',
  startedAt: new Date(0).toISOString(),
};

function recordingFetch(status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response('{}', { status }));
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('GeniroToolsPush', () => {
  it('PUTs the tools mode to the daemon with the launch token', async () => {
    const http = recordingFetch();
    await new GeniroToolsPush(() => undefined, http.fetchImpl).push(HANDLE, {
      mode: 'classic',
    });

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call?.url).toBe('http://127.0.0.1:47615/v1/agents/geniro-tools');
    expect(call?.init.method).toBe('PUT');
    expect(call?.init.headers).toMatchObject({
      authorization: 'Bearer launch-token',
    });
    expect(JSON.parse(String(call?.init.body))).toEqual({ mode: 'classic' });
  });

  it('sends only a mode the daemon does not already hold', async () => {
    const http = recordingFetch();
    const push = new GeniroToolsPush(() => undefined, http.fetchImpl);
    await push.push(HANDLE, { mode: 'code' });

    await push.pushIfChanged(HANDLE, { mode: 'code' });
    await push.pushIfChanged(HANDLE, { mode: 'classic' });

    expect(http.calls).toHaveLength(2);
    expect(JSON.parse(String(http.calls[1]?.init.body))).toEqual({
      mode: 'classic',
    });
  });

  it('names the refused mode and retries it on the next write', async () => {
    const reports: string[] = [];
    const refusing = recordingFetch(400);
    const push = new GeniroToolsPush(
      (m) => reports.push(m),
      refusing.fetchImpl,
    );

    await push.push(HANDLE, { mode: 'classic' });
    await push.pushIfChanged(HANDLE, { mode: 'classic' });

    expect(reports[0]).toContain(
      'the daemon refused the Geniro tools mode (400)',
    );
    expect(refusing.calls).toHaveLength(2);
  });
});
