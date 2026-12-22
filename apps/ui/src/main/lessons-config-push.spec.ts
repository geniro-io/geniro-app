import { describe, expect, it } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { LessonsConfigPush } from './lessons-config-push';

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

const CODEX_CHOICE = {
  agent: 'codex' as const,
  configDir: null,
  model: 'gpt-5-mini',
  effort: 'low',
  contextWindow: null,
  modelParameters: {},
};

describe('LessonsConfigPush', () => {
  it('PUTs the lessons settings to the daemon with the launch token', async () => {
    const http = recordingFetch();
    await new LessonsConfigPush(() => undefined, http.fetchImpl).push(HANDLE, {
      mode: 'off',
      reflector: CODEX_CHOICE,
      checker: null,
    });

    expect(http.calls).toHaveLength(1);
    const [call] = http.calls;
    expect(call?.url).toBe('http://127.0.0.1:47615/v1/lessons/config');
    expect(call?.init.method).toBe('PUT');
    expect(call?.init.headers).toMatchObject({
      authorization: 'Bearer launch-token',
    });
    expect(JSON.parse(String(call?.init.body))).toEqual({
      mode: 'off',
      reflector: CODEX_CHOICE,
      checker: null,
    });
  });
});
