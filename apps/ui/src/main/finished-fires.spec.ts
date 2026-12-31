import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import { readFinishedFires } from './finished-fires';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-09-07T12:00:00.000Z',
};

/** A daemon that answers every request with `status` and `body`. */
function answering(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    } as Response),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readFinishedFires', () => {
  it('answers with the ids the daemon called finished', async () => {
    vi.stubGlobal('fetch', answering(200, { finished: ['t1'] }));

    await expect(readFinishedFires(handle, ['t1', 't2'])).resolves.toEqual(
      new Set(['t1']),
    );
  });

  it('asks the finished route, with the launch token and the ids', async () => {
    const fetchMock = answering(200, { finished: [] });
    vi.stubGlobal('fetch', fetchMock);

    await readFinishedFires(handle, ['t1', 't2']);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:47615/v1/schedules/worktrees/finished');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>).authorization).toBe(
      'Bearer tok',
    );
    expect(JSON.parse(init?.body as string) as unknown).toEqual({
      fireIds: ['t1', 't2'],
    });
  });

  it('asks about a message’s start where messages are kept, and answers for both kinds together', async () => {
    const fetchMock = vi.fn<typeof fetch>((url) =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            finished: String(url).includes('/v1/triggers/')
              ? ['msg-1']
              : ['t1'],
          }),
      } as Response),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      readFinishedFires(handle, ['t1', 'msg-1', 'msg-2']),
    ).resolves.toEqual(new Set(['t1', 'msg-1']));
    expect(
      fetchMock.mock.calls.map(
        ([, init]) => JSON.parse(init?.body as string) as unknown,
      ),
    ).toEqual([{ fireIds: ['t1'] }, { startIds: ['msg-1', 'msg-2'] }]);
  });

  // A reply naming a card this pass never asked about is not an answer to it,
  // and acting on one would collect a worktree nobody asked about.
  it('drops ids it never asked about', async () => {
    vi.stubGlobal('fetch', answering(200, { finished: ['t1', 'stranger', 7] }));

    await expect(readFinishedFires(handle, ['t1'])).resolves.toEqual(
      new Set(['t1']),
    );
  });

  it('answers null when the daemon refuses the question', async () => {
    vi.stubGlobal('fetch', answering(400, { errorCode: 'BAD_REQUEST' }));

    await expect(readFinishedFires(handle, ['t1'])).resolves.toBeNull();
  });

  it('answers null for a reply that is not the answer', async () => {
    vi.stubGlobal('fetch', answering(200, { finished: 't1' }));
    await expect(readFinishedFires(handle, ['t1'])).resolves.toBeNull();

    vi.stubGlobal('fetch', answering(200, null));
    await expect(readFinishedFires(handle, ['t1'])).resolves.toBeNull();
  });

  it('answers null when the daemon cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('connect ECONNREFUSED'))),
    );

    await expect(readFinishedFires(handle, ['t1'])).resolves.toBeNull();
  });
});
