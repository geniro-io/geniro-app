import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { DaemonConfigPush, PUSH_RETRY_DELAYS_MS } from './daemon-config-push';

const HANDLE: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'launch-token',
  version: '0.0.0',
  startedAt: new Date(0).toISOString(),
};

type Answer = number | 'unreachable';

function pushOver(answers: Answer[]) {
  const sent: { url: string; body: unknown }[] = [];
  const reports: string[] = [];
  const push = new DaemonConfigPush<{ mode: string }>(
    { path: '/v1/x/config', what: 'the x settings', untilSaved: 'defaults' },
    (message) => reports.push(message),
    ((url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      const answer = answers.shift() ?? 200;
      return answer === 'unreachable'
        ? Promise.reject(new Error('connect ECONNREFUSED'))
        : Promise.resolve(new Response('{}', { status: answer }));
    }) as unknown as typeof fetch,
  );
  return { push, sent, reports };
}

const LONGEST = PUSH_RETRY_DELAYS_MS.at(-1)!;

describe('DaemonConfigPush', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('tries a push that did not land again until the daemon takes it, reporting the failure once', async () => {
    const { push, sent, reports } = pushOver(['unreachable', 503, 200]);

    expect(await push.push(HANDLE, { mode: 'review' })).toBe(false);
    await vi.advanceTimersByTimeAsync(LONGEST * 5);

    expect(sent.map(({ body }) => body)).toEqual([
      { mode: 'review' },
      { mode: 'review' },
      { mode: 'review' },
    ]);
    expect(reports).toHaveLength(1);
    expect(await push.pushIfChanged(HANDLE, { mode: 'review' })).toBe(true);
    expect(sent).toHaveLength(3);
  });

  it('drops the old value’s tries once a newer push, or another daemon’s, takes its place', async () => {
    const { push, sent } = pushOver(['unreachable', 200]);
    await push.push(HANDLE, { mode: 'direct' });

    await push.push({ ...HANDLE, port: 47616 }, { mode: 'review' });
    await vi.advanceTimersByTimeAsync(LONGEST * 5);

    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({
      url: 'http://127.0.0.1:47616/v1/x/config',
      body: { mode: 'review' },
    });
  });

  it('does not repeat a value the daemon refused', async () => {
    const { push, sent } = pushOver([400]);

    await push.push(HANDLE, { mode: 'nonsense' });
    await vi.advanceTimersByTimeAsync(LONGEST * 5);

    expect(sent).toHaveLength(1);
  });
});
