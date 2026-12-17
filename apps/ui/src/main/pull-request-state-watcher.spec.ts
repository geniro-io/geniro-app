import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  DaemonHandle,
  PullRequestInfo,
  PullRequestRef,
  PullRequestRefResult,
} from '../shared/contracts';
import { PullRequestStateWatcher } from './pull-request-state-watcher';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-12-16T12:00:00.000Z',
};

const ref = (number: number): PullRequestRef => ({
  owner: 'acme',
  repo: 'web',
  number,
  url: `https://github.com/acme/web/pull/${number}`,
});

function info(
  number: number,
  over: Partial<PullRequestInfo> = {},
): PullRequestInfo {
  return {
    number,
    title: 'Checkout',
    state: 'open',
    isDraft: false,
    headRefName: 'fix/checkout',
    isCrossRepository: false,
    headRepositoryOwner: 'acme',
    author: 'dev',
    url: ref(number).url,
    updatedAt: '2026-12-16T11:00:00Z',
    added: null,
    removed: null,
    changedFiles: null,
    ...over,
  };
}

describe('PullRequestStateWatcher', () => {
  const asked = vi.fn<typeof fetch>();
  let due: unknown = [];

  beforeEach(() => {
    due = [];
    asked
      .mockReset()
      .mockImplementation((_url, init) =>
        Promise.resolve(
          init?.method === 'POST'
            ? new Response(null, { status: 204 })
            : Response.json(due),
        ),
      );
    vi.stubGlobal('fetch', asked);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const log = vi.fn();
  const watcher = (
    answers: PullRequestRefResult[] = [],
    running: DaemonHandle | null = handle,
  ) => {
    const readPullRequests = vi.fn(() => Promise.resolve(answers));
    return {
      readPullRequests,
      watcher: new PullRequestStateWatcher({
        handle: () => running,
        readPullRequests,
        log,
      }),
    };
  };
  const posted = (): unknown => {
    const call = asked.mock.calls.find(([, init]) => init?.method === 'POST');
    return call === undefined ? null : JSON.parse(String(call[1]!.body));
  };

  it('asks no host and reports nothing while no pull request is due', async () => {
    const { watcher: idle, readPullRequests } = watcher();
    await idle.tick();
    expect(readPullRequests).not.toHaveBeenCalled();
    expect(posted()).toBeNull();
  });

  it('reports where each due one stands, its end time by how it ended, and null for one it could not read', async () => {
    due = [ref(1), ref(2), ref(3), ref(4)];
    const { watcher: sweeping, readPullRequests } = watcher([
      {
        ref: ref(1),
        pullRequest: info(1, { isDraft: true, checks: 'failing' }),
      },
      {
        ref: ref(2),
        pullRequest: info(2, {
          state: 'merged',
          mergedAt: '2026-12-16T10:00:00Z',
        }),
      },
      {
        ref: ref(3),
        pullRequest: info(3, {
          state: 'closed',
          closedAt: '2026-12-16T09:00:00Z',
        }),
      },
      { ref: ref(4), pullRequest: null },
    ]);
    await sweeping.tick();
    expect(readPullRequests).toHaveBeenCalledWith([
      ref(1),
      ref(2),
      ref(3),
      ref(4),
    ]);
    expect(posted()).toEqual({
      readings: [
        {
          pullRequest: ref(1),
          standing: {
            state: 'open',
            draft: true,
            checks: 'failing',
            endedAt: null,
          },
        },
        {
          pullRequest: ref(2),
          standing: {
            state: 'merged',
            draft: false,
            checks: null,
            endedAt: '2026-12-16T10:00:00Z',
          },
        },
        {
          pullRequest: ref(3),
          standing: {
            state: 'closed',
            draft: false,
            checks: null,
            endedAt: '2026-12-16T09:00:00Z',
          },
        },
        { pullRequest: ref(4), standing: null },
      ],
    });
  });

  it('does nothing without a daemon, and says so in the log when the daemon refuses', async () => {
    await watcher([], null).watcher.tick();
    expect(asked).not.toHaveBeenCalled();
    asked.mockResolvedValue(new Response(null, { status: 500 }));
    await watcher().watcher.tick();
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('GET /v1/pull-requests/due answered 500'),
    );
  });
});
