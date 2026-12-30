import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GhCommandRunner } from '../chat.types';
import type { ManagedCommandResult } from '../utils/managed-command';
import { type CodeAccountService, LOGIN_UNKNOWN } from './code-account.service';
import {
  failureOf,
  GH_QUERY_TIMEOUT_MS,
  LIFECYCLE_READ_CONCURRENCY,
  OPEN_LIFECYCLE_TTL_MS,
  PullRequestLifecycleService,
} from './pull-request-lifecycle.service';

const ok = (stdout: unknown): ManagedCommandResult => ({
  code: 0,
  stdout: JSON.stringify(stdout),
  stderr: '',
  timedOut: false,
});

const pullRequest = (state: 'OPEN' | 'MERGED', isDraft = false) => ({
  data: {
    repository: {
      pullRequest: {
        state,
        isDraft,
        createdAt: '2026-11-19T10:00:00Z',
        mergedAt: state === 'MERGED' ? '2026-11-20T10:00:00Z' : null,
        closedAt: state === 'MERGED' ? '2026-11-20T10:00:00Z' : null,
        headRefOid: 'head',
        headRefName: 'feature/x',
        mergeable: 'MERGEABLE',
        timelineItems: { totalCount: 0, nodes: [] },
        reviewThreads: { totalCount: 0, nodes: [] },
        reviews: { totalCount: 0, nodes: [] },
      },
    },
  },
});

const ref = { owner: 'acme', repo: 'app', number: 7 };

const noGlab: GhCommandRunner = () =>
  Promise.reject(new Error('glab must not be run'));

function serviceAnswering(answer: (args: string[]) => ManagedCommandResult): {
  service: PullRequestLifecycleService;
  calls: string[][];
} {
  const calls: string[][] = [];
  const run: GhCommandRunner = (command) => {
    calls.push(command.args);
    return Promise.resolve(answer(command.args));
  };
  return { service: new PullRequestLifecycleService(run, noGlab), calls };
}

const isGraphql = (args: string[]): boolean => args[1] === 'graphql';

afterEach(() => {
  vi.useRealTimers();
});

describe('PullRequestLifecycleService', () => {
  it('reads the timeline by GraphQL and the branch Actions runs by REST', async () => {
    const { service, calls } = serviceAnswering((args) =>
      isGraphql(args)
        ? ok(pullRequest('OPEN'))
        : ok({
            total_count: 1,
            workflow_runs: [
              {
                created_at: '2026-11-19T11:00:00Z',
                head_sha: 'second',
                event: 'pull_request',
                conclusion: 'failure',
                name: 'PR Checks',
                pull_requests: [{ number: 7 }],
              },
            ],
          }),
    );

    const read = await service.read(ref);

    expect(read).toMatchObject({
      lifecycle: {
        actionsRunsRead: true,
        failedChecks: [{ sha: 'second', workflow: 'PR Checks' }],
      },
    });
    expect(calls[0]).toContain('owner=acme');
    expect(calls[0]).toContain('number=7');
    expect(calls[1]![1]).toBe(
      'repos/acme/app/actions/runs?branch=feature%2Fx&per_page=100&page=1',
    );
  });

  it('keeps the lifecycle when the Actions runs cannot be listed', async () => {
    const { service } = serviceAnswering((args) =>
      isGraphql(args)
        ? ok(pullRequest('OPEN'))
        : { code: 1, stdout: '', stderr: 'HTTP 403', timedOut: false },
    );

    expect(await service.read(ref)).toMatchObject({
      lifecycle: { actionsRunsRead: false },
    });
  });

  it.each([
    [{ spawnError: 'ENOENT' }, 'gh-missing'],
    [{ timedOut: true }, 'timed-out'],
    [
      { stderr: 'To get started with GitHub CLI, please run:  gh auth login' },
      'gh-signed-out',
    ],
    [
      {
        stderr:
          "GraphQL: Could not resolve to a Repository with the name 'acme/app'.",
      },
      'not-found',
    ],
    [{ stderr: 'something else' }, 'unreadable'],
  ] as const)(
    'answers %o as unavailable %s, never throwing',
    async (failure, reason) => {
      const { service } = serviceAnswering(() => ({
        code: 1,
        stdout: '',
        stderr: '',
        timedOut: false,
        ...failure,
      }));

      expect(await service.read(ref)).toEqual({ unavailable: reason });
    },
  );

  it('serves a merged pull request from memory and asks again for an open one after its TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-22T10:00:00Z'));
    let state: 'OPEN' | 'MERGED' = 'OPEN';
    const { service, calls } = serviceAnswering((args) =>
      isGraphql(args)
        ? ok(pullRequest(state))
        : ok({ total_count: 0, workflow_runs: [] }),
    );
    const graphqlCalls = (): number => calls.filter(isGraphql).length;

    await service.read(ref);
    await service.read(ref);
    expect(graphqlCalls()).toBe(1);

    vi.setSystemTime(Date.now() + OPEN_LIFECYCLE_TTL_MS + 1);
    state = 'MERGED';
    await service.read(ref);
    expect(graphqlCalls()).toBe(2);

    vi.setSystemTime(Date.now() + 24 * 60 * 60_000);
    await service.read({ ...ref, owner: 'ACME' });
    expect(graphqlCalls()).toBe(2);
  });

  it('reads anew as another account, and not at all when it cannot tell which', async () => {
    const asked: (string | undefined)[] = [];
    let login: string | typeof LOGIN_UNKNOWN = 'alex-rivera';
    const service = new PullRequestLifecycleService(
      ({ args, env }) => {
        asked.push(env?.GH_CONFIG_DIR);
        return Promise.resolve(
          isGraphql(args) ? ok(pullRequest('MERGED')) : ok({}),
        );
      },
      noGlab,
      {
        loginOfPullRequest: async () => login,
        ofLogin: async (name: string) => ({
          login: name,
          folder: `/data/${name}`,
          problem: null,
        }),
      } as unknown as CodeAccountService,
    );
    await service.read(ref);
    login = 'arivera-acme';
    await service.read(ref);
    expect(new Set(asked)).toEqual(
      new Set(['/data/alex-rivera', '/data/arivera-acme']),
    );

    const before = asked.length;
    login = LOGIN_UNKNOWN;
    expect(await service.read(ref)).toEqual({ unavailable: 'unreadable' });
    expect(asked).toHaveLength(before);
  });

  it('does not keep a failure that may pass on the next ask', async () => {
    let fail = true;
    const { service } = serviceAnswering((args) =>
      fail
        ? { code: null, stdout: '', stderr: '', timedOut: true }
        : isGraphql(args)
          ? ok(pullRequest('MERGED'))
          : ok({ total_count: 0, workflow_runs: [] }),
    );

    expect(await service.read(ref)).toEqual({ unavailable: 'timed-out' });
    fail = false;
    expect(await service.read(ref)).toHaveProperty('lifecycle');
  });

  it('serves a cached reading even once the budget is spent', async () => {
    const { service, calls } = serviceAnswering((args) =>
      isGraphql(args)
        ? ok(pullRequest('MERGED'))
        : ok({ total_count: 0, workflow_runs: [] }),
    );
    await service.read(ref);

    const reads = await service.readMany([ref], 0);

    expect([...reads.values()][0]).toHaveProperty('lifecycle');
    expect(calls.filter(isGraphql)).toHaveLength(1);
  });

  it('cuts each gh call to what is left of the read budget', async () => {
    const timeouts: number[] = [];
    const run: GhCommandRunner = (command) => {
      timeouts.push(command.timeoutMs);
      return Promise.resolve(
        command.args[1] === 'graphql'
          ? ok(pullRequest('MERGED'))
          : ok({ total_count: 0, workflow_runs: [] }),
      );
    };

    await new PullRequestLifecycleService(run, noGlab).readMany(
      [ref],
      Date.now() + 12_000,
    );

    expect(timeouts).toHaveLength(2);
    for (const timeout of timeouts) {
      expect(timeout).toBeLessThanOrEqual(12_000);
      expect(timeout).toBeGreaterThan(10_000);
    }
  });

  it('answers read-budget-spent for what it could not start in time', async () => {
    const { service, calls } = serviceAnswering((args) =>
      isGraphql(args)
        ? ok(pullRequest('MERGED'))
        : ok({ total_count: 0, workflow_runs: [] }),
    );

    const reads = await service.readMany([ref, { ...ref, number: 8 }], 0);

    expect([...reads.values()]).toEqual([
      { unavailable: 'read-budget-spent' },
      { unavailable: 'read-budget-spent' },
    ]);
    expect(calls).toEqual([]);
  });

  describe('against a deadline slower than GitHub', () => {
    const START = 1_000_000;

    function slowService(latencyMs: number): {
      service: PullRequestLifecycleService;
      calls: { graphql: boolean; timeoutMs: number; endedAt: number }[];
    } {
      const calls: {
        graphql: boolean;
        timeoutMs: number;
        endedAt: number;
      }[] = [];
      const run: GhCommandRunner = async (command) => {
        const cut = command.timeoutMs < latencyMs;
        await new Promise((resolve) => {
          setTimeout(resolve, cut ? command.timeoutMs : latencyMs);
        });
        calls.push({
          graphql: isGraphql(command.args),
          timeoutMs: command.timeoutMs,
          endedAt: Date.now(),
        });
        if (cut) {
          return { code: null, stdout: '', stderr: '', timedOut: true };
        }
        return isGraphql(command.args)
          ? ok(pullRequest('MERGED'))
          : ok({ total_count: 0, workflow_runs: [] });
      };
      return { service: new PullRequestLifecycleService(run, noGlab), calls };
    }

    it('returns by the deadline with read-budget-spent for every pull request it could not reach, and no call ends after it', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(START);
      const { service, calls } = slowService(4_000);
      const deadline = START + 20_000;
      let returnedAt = 0;

      const reading = service
        .readMany(
          Array.from({ length: 40 }, (_, index) => ({
            ...ref,
            number: index + 1,
          })),
          deadline,
        )
        .then((reads) => {
          returnedAt = Date.now();
          return reads;
        });
      await vi.advanceTimersByTimeAsync(60_000);
      const reads = [...(await reading).values()];

      expect(returnedAt).toBeLessThanOrEqual(deadline);
      expect(
        Math.max(...calls.map((call) => call.endedAt)),
      ).toBeLessThanOrEqual(deadline);
      expect(reads.filter((read) => 'lifecycle' in read)).toHaveLength(
        2 * LIFECYCLE_READ_CONCURRENCY,
      );
      expect(reads.filter((read) => 'unavailable' in read)).toEqual(
        Array.from({ length: 40 - 2 * LIFECYCLE_READ_CONCURRENCY }, () => ({
          unavailable: 'read-budget-spent',
        })),
      );
    });

    it('cuts a call the deadline ends in the middle and answers read-budget-spent, never timed-out, keeping nothing of it', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(START);
      const { service, calls } = slowService(25_000);

      const reading = service.readMany([ref], START + 12_000);
      await vi.advanceTimersByTimeAsync(60_000);

      expect([...(await reading).values()]).toEqual([
        { unavailable: 'read-budget-spent' },
      ]);
      expect(calls.map((call) => call.timeoutMs)).toEqual([12_000]);

      const again = service.readMany([ref], Infinity);
      await vi.advanceTimersByTimeAsync(60_000);
      expect([...(await again).values()]).toEqual([
        expect.objectContaining({ lifecycle: expect.anything() }),
      ]);
      expect(calls.map((call) => call.timeoutMs)).toEqual([
        12_000,
        GH_QUERY_TIMEOUT_MS,
        GH_QUERY_TIMEOUT_MS,
      ]);
    });

    it('answers a call that used its own full time timed-out, as before', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(START);
      const { service } = slowService(GH_QUERY_TIMEOUT_MS + 1);

      const reading = service.read(ref, START + 10 * GH_QUERY_TIMEOUT_MS);
      await vi.advanceTimersByTimeAsync(2 * GH_QUERY_TIMEOUT_MS);

      expect(await reading).toEqual({ unavailable: 'timed-out' });
    });

    it('answers the whole pull request read-budget-spent when too little time is left to list its Actions runs, and never remembers a reading without them', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(START);
      const { service, calls } = slowService(3_000);

      const reading = service.readMany([ref], START + 7_000);
      await vi.advanceTimersByTimeAsync(60_000);

      expect([...(await reading).values()]).toEqual([
        { unavailable: 'read-budget-spent' },
      ]);
      expect(calls.map((call) => call.graphql)).toEqual([true]);

      const later = service.readMany([ref], Infinity);
      await vi.advanceTimersByTimeAsync(60_000);
      expect([...(await later).values()]).toEqual([
        expect.objectContaining({
          lifecycle: expect.objectContaining({ actionsRunsRead: true }),
        }),
      ]);
    });

    it('ends a read that joins a running one at its own earlier deadline: a caller that began first can reach the pull request second', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(START);
      const { service, calls } = slowService(8_000);
      let joinedAt = 0;

      const first = service.read(ref, START + 20_000);
      const joined = service.read(ref, START + 5_000).then((read) => {
        joinedAt = Date.now();
        return read;
      });
      await vi.advanceTimersByTimeAsync(60_000);

      expect(await joined).toEqual({ unavailable: 'read-budget-spent' });
      expect(joinedAt).toBe(START + 5_000);
      expect(await first).toHaveProperty('lifecycle');
      expect(calls.filter((call) => call.graphql)).toHaveLength(1);
    });
  });

  it('reads up to eight pull requests at once and never more', async () => {
    let inFlight = 0;
    let most = 0;
    const run: GhCommandRunner = async (command) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
      inFlight -= 1;
      return command.args[1] === 'graphql'
        ? ok(pullRequest('MERGED'))
        : ok({ total_count: 0, workflow_runs: [] });
    };

    const reads = await new PullRequestLifecycleService(run, noGlab).readMany(
      Array.from({ length: 20 }, (_, index) => ({ ...ref, number: index + 1 })),
      Infinity,
    );

    expect(LIFECYCLE_READ_CONCURRENCY).toBe(8);
    expect(most).toBe(LIFECYCLE_READ_CONCURRENCY);
    expect([...reads.values()].every((read) => 'lifecycle' in read)).toBe(true);
  });
});

const mergeRequest = (state = 'opened') => ({
  data: {
    project: {
      mergeRequest: {
        state,
        draft: false,
        createdAt: '2026-11-19T10:00:00Z',
        mergedAt: null,
        closedAt: null,
        diffHeadSha: 'head',
        sourceBranch: 'feature/x',
        detailedMergeStatus: 'MERGEABLE',
        headPipeline: { status: 'SUCCESS' },
        pipelines: { nodes: [] },
        discussions: { nodes: [] },
      },
    },
  },
});

const hosts = (
  ...entries: { host: string; state: string; subfolder?: string }[]
) => ok({ hosts: entries.map((entry) => ({ subfolder: '', ...entry })) });

const gitlabRef = {
  owner: 'acme/platform',
  repo: 'web',
  number: 42,
  url: 'https://gitlab.acme.dev/acme/platform/web/-/merge_requests/42',
  kind: 'gitlab' as const,
  host: 'gitlab.acme.dev',
  path: 'acme/platform/web',
};

function gitlabService(glab: (args: string[]) => ManagedCommandResult): {
  service: PullRequestLifecycleService;
  glabCalls: string[][];
} {
  const glabCalls: string[][] = [];
  const runGlab: GhCommandRunner = (command) => {
    glabCalls.push(command.args);
    return Promise.resolve(glab(command.args));
  };
  return {
    service: new PullRequestLifecycleService(
      () => Promise.reject(new Error('gh must not be run')),
      runGlab,
    ),
    glabCalls,
  };
}

const isAuth = (args: string[]): boolean => args[0] === 'auth';

describe('PullRequestLifecycleService on GitLab', () => {
  it('reads a merge request through one glab api call, its path and iid as variables only', async () => {
    const { service, glabCalls } = gitlabService((args) =>
      isAuth(args)
        ? hosts({ host: 'gitlab.acme.dev', state: 'success' })
        : ok(mergeRequest()),
    );

    const read = await service.read(gitlabRef);

    expect(read).toMatchObject({
      lifecycle: { state: 'open', headSha: 'head', unread: expect.any(Array) },
    });
    expect(glabCalls[0]).toEqual([
      'auth',
      'status',
      '--all',
      '--output',
      'json',
    ]);
    const api = glabCalls[1]!;
    expect(api.slice(0, 4)).toEqual([
      'api',
      '--hostname',
      'gitlab.acme.dev',
      'graphql',
    ]);
    expect(api).toContain('path=acme/platform/web');
    expect(api).toContain('iid=42');
    const query = api.find((arg) => arg.startsWith('query='))!;
    expect(query).not.toContain('acme/platform');
    expect(query).not.toContain('42');
  });

  it('strips a self-hosted instance subfolder from the project path', async () => {
    const { service, glabCalls } = gitlabService((args) =>
      isAuth(args)
        ? hosts({
            host: 'gitlab.acme.dev',
            state: 'success',
            subfolder: '/gitlab',
          })
        : ok(mergeRequest()),
    );

    await service.read({ ...gitlabRef, path: 'gitlab/acme/platform/web' });

    expect(glabCalls[1]).toContain('path=acme/platform/web');
  });

  it('answers glab-signed-out for a host glab is not signed in to, without any api call', async () => {
    const { service, glabCalls } = gitlabService((args) =>
      isAuth(args)
        ? hosts(
            { host: 'gitlab.com', state: 'success' },
            { host: 'gitlab.acme.dev', state: 'error' },
          )
        : ok(mergeRequest()),
    );

    expect(await service.read(gitlabRef)).toEqual({
      unavailable: 'glab-signed-out',
    });
    expect(glabCalls.filter((args) => args[0] === 'api')).toEqual([]);
  });

  it('answers glab-signed-out for a host glab does not list at all', async () => {
    const { service, glabCalls } = gitlabService((args) =>
      isAuth(args)
        ? hosts({ host: 'gitlab.com', state: 'success' })
        : ok(mergeRequest()),
    );

    expect(await service.read(gitlabRef)).toEqual({
      unavailable: 'glab-signed-out',
    });
    expect(glabCalls).toHaveLength(1);
  });

  it('reads the host list from stdout even when glab exits non-zero', async () => {
    const { service } = gitlabService((args) =>
      isAuth(args)
        ? { ...hosts({ host: 'gitlab.acme.dev', state: 'success' }), code: 1 }
        : { ...ok(mergeRequest()), code: 1 },
    );

    expect(await service.read(gitlabRef)).toMatchObject({
      lifecycle: { state: 'open' },
    });
  });

  it('answers glab-missing when glab cannot be started', async () => {
    const { service } = gitlabService(() => ({
      code: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      spawnError: 'spawn glab ENOENT',
    }));

    expect(await service.read(gitlabRef)).toEqual({
      unavailable: 'glab-missing',
    });
  });

  it('asks glab which hosts are signed in once for several merge requests', async () => {
    const { service, glabCalls } = gitlabService((args) =>
      isAuth(args)
        ? hosts({ host: 'gitlab.acme.dev', state: 'success' })
        : ok(mergeRequest()),
    );

    await service.readMany([gitlabRef, { ...gitlabRef, number: 43 }], Infinity);

    expect(glabCalls.filter(isAuth)).toHaveLength(1);
  });

  it('answers not-found for a project or merge request GitLab returns null for', async () => {
    const { service } = gitlabService((args) =>
      isAuth(args)
        ? hosts({ host: 'gitlab.acme.dev', state: 'success' })
        : ok({ data: { project: null } }),
    );

    expect(await service.read(gitlabRef)).toEqual({ unavailable: 'not-found' });
  });

  it('keeps a GitHub reading of the same number apart from the merge request', async () => {
    const { service } = serviceAnswering((args) =>
      isGraphql(args)
        ? ok(pullRequest('OPEN'))
        : ok({ total_count: 0, workflow_runs: [] }),
    );

    expect(await service.read(ref)).toMatchObject({
      lifecycle: { unread: [] },
    });
  });
});

describe('failureOf', () => {
  it.each([
    [{ spawnError: 'ENOENT' }, 'glab-missing'],
    [{ stderr: 'x: run glab auth login' }, 'glab-signed-out'],
    [{ stderr: 'HTTP 401 Unauthorized' }, 'glab-signed-out'],
    [{ stderr: '404 Project Not Found' }, 'not-found'],
    [{ stderr: 'boom' }, 'unreadable'],
  ])('reads glab output %j as %s', (partial, reason) => {
    expect(
      failureOf(
        { code: 1, stdout: '', stderr: '', timedOut: false, ...partial },
        'glab',
      ),
    ).toBe(reason);
  });

  it('keeps gh words for gh', () => {
    expect(
      failureOf({
        code: 1,
        stdout: '',
        stderr: 'run glab auth login',
        timedOut: false,
      }),
    ).toBe('unreadable');
  });
});
