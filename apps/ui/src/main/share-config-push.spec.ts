import { describe, expect, it } from 'vitest';

import type { DaemonHandle, SharingSettings } from '../shared/contracts';
import { ShareConfigPush } from './share-config-push';

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'launch-token',
  version: '0.0.0',
  startedAt: new Date(0).toISOString(),
};
const SHARING: SharingSettings = {
  destinations: [],
  defaultDestinationId: null,
  agentsMayShare: true,
  autoRevokeAfterDays: null,
};

function recordingFetch(status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(new Response('{}', { status }));
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('ShareConfigPush', () => {
  it('PUTs the settings to the daemon with the launch token', async () => {
    const http = recordingFetch();
    await new ShareConfigPush(() => undefined, http.fetchImpl).push(
      HANDLE,
      SHARING,
    );

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call?.url).toBe('http://127.0.0.1:47615/v1/shares/config');
    expect(call?.init.method).toBe('PUT');
    expect(call?.init.headers).toMatchObject({
      authorization: 'Bearer launch-token',
    });
    expect(JSON.parse(String(call?.init.body))).toEqual(SHARING);
  });
});
