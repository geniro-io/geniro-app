import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DaemonHandle } from '../shared/contracts';
import type { PullRequestRef as ParsedRef } from '../shared/pull-request-ref';
import {
  pullRequestFixConfigOf,
  PullRequestFixConfigPush,
} from './pull-request-fix-config-push';
import {
  type FollowedAnswer,
  PullRequestFollowReader,
} from './pull-request-follow-reader';
import {
  PullRequestFollowWatcher,
  READS_PER_MINUTE,
} from './pull-request-follow-watcher';
import type { CliResult, FollowTarget } from './pull-requests';
import { GITHUB_PROVIDER } from './pull-requests-github';
import { GITLAB_PROVIDER } from './pull-requests-gitlab';

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-12-16T12:00:00.000Z',
};

const github = (number: number) => ({
  followId: `gh-${number}`,
  pullRequest: {
    owner: 'acme',
    repo: 'web',
    number,
    url: `https://github.com/acme/web/pull/${number}`,
  },
});

const gitlab = (number: number) => ({
  followId: `gl-${number}`,
  pullRequest: {
    owner: 'acme',
    repo: 'web',
    number,
    url: `https://gitlab.example.com/acme/web/-/merge_requests/${number}`,
    kind: 'gitlab',
    host: 'gitlab.example.com',
    path: 'acme/web',
  },
});

const read = (ref: ParsedRef): FollowedAnswer => ({
  reading: null,
  why: `read ${ref.number}`,
  failure: 'pull-request',
});

interface Posted {
  readings: { followId: string; reading: unknown; why?: string }[];
}

describe('PullRequestFollowWatcher', () => {
  const asked = vi.fn<typeof fetch>();
  let follows: unknown[] = [];
  let anyOpen = false;
  let broken = false;
  const holds: boolean[] = [];
  const posted = (): Posted[] =>
    asked.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(String(init!.body)) as Posted);
  const reported = (): string[] =>
    posted().flatMap((body) => body.readings.map((row) => row.followId));

  beforeEach(() => {
    follows = [];
    anyOpen = false;
    broken = false;
    holds.length = 0;
    asked
      .mockReset()
      .mockImplementation((_url, init) =>
        broken
          ? Promise.reject(new Error('daemon gone'))
          : Promise.resolve(
              init?.method === 'POST'
                ? new Response(null, { status: 204 })
                : Response.json({ follows, anyOpen }),
            ),
      );
    vi.stubGlobal('fetch', asked);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function watcher(
    reader: ConstructorParameters<typeof PullRequestFollowWatcher>[0]['reader'],
    clock: { now: number } = { now: 1_000_000 },
  ): PullRequestFollowWatcher {
    return new PullRequestFollowWatcher({
      handle: () => handle,
      holdDaemon: (held) => holds.push(held),
      log: () => undefined,
      reader,
      now: () => clock.now,
    });
  }

  const everything = {
    read: (ref: ParsedRef) => Promise.resolve(read(ref)),
    isHeld: () => false,
  };

  it('reads at most 30 in any minute over all hosts, in the order given, and reports only those', async () => {
    follows = Array.from({ length: 40 }, (_, at) =>
      at % 2 === 0 ? github(at) : gitlab(at),
    );
    const clock = { now: 1_000_000 };
    const sweeping = watcher(everything, clock);

    await sweeping.tick();
    expect(reported().sort()).toEqual(
      follows
        .slice(0, READS_PER_MINUTE)
        .map((row) => (row as { followId: string }).followId)
        .sort(),
    );

    asked.mockClear();
    clock.now += 59_999;
    await sweeping.tick();
    expect(reported()).toEqual([]);

    clock.now += 1;
    await sweeping.tick();
    expect(reported()).toHaveLength(READS_PER_MINUTE);
  });

  it('leaves a follow on a held host out of the report, so it stays due', async () => {
    follows = [gitlab(1), github(2)];

    await watcher({
      read: everything.read,
      isHeld: (host) => host === 'gitlab.example.com',
    }).tick();

    expect(reported()).toEqual(['gh-2']);
  });

  it('holds the daemon open while something is followed, lets it go after, and changes nothing on a failed ask', async () => {
    const sweeping = watcher(everything);
    anyOpen = true;
    await sweeping.tick();
    anyOpen = false;
    await sweeping.tick();
    broken = true;
    await sweeping.tick();

    expect(holds).toEqual([true, false]);
  });

  it('reads GitHub while a silent GitLab server keeps its own reads waiting', async () => {
    follows = [gitlab(1), github(2)];
    const silent = new Promise<CliResult>(() => {
      // never answers
    });
    const target = (kind: 'github' | 'gitlab'): FollowTarget => ({
      provider: kind === 'gitlab' ? GITLAB_PROVIDER : GITHUB_PROVIDER,
      run: () =>
        kind === 'gitlab'
          ? silent
          : Promise.resolve({
              stdout: JSON.stringify({
                data: { repository: { pullRequest: null } },
              }),
              stderr: '',
            }),
    });
    const sweeping = watcher(new PullRequestFollowReader({ target }));

    void sweeping.tick();
    await vi.waitFor(() => expect(reported()).toEqual(['gh-2']));
    asked.mockClear();
    void sweeping.tick();
    await vi.waitFor(() => expect(reported()).toEqual(['gh-2']));
  });

  it('asks nothing while no daemon is running', async () => {
    const idle = new PullRequestFollowWatcher({
      handle: () => null,
      holdDaemon: (held) => holds.push(held),
      log: () => undefined,
      reader: everything,
    });

    await idle.tick();

    expect(asked).not.toHaveBeenCalled();
    expect(holds).toEqual([]);
  });
});

describe('the pull request fix switch sent to the daemon', () => {
  const settings = {
    autoFix: true,
    offSince: null,
    followSince: '2026-12-25T10:00:00.000Z',
  };

  it('is not sent before this Geniro knows when it began following', () => {
    expect(
      pullRequestFixConfigOf({
        pullRequests: { ...settings, followSince: null, mergeMethods: {} },
      }),
    ).toBeNull();
    expect(
      pullRequestFixConfigOf({
        pullRequests: { ...settings, mergeMethods: { repo: 'squash' } },
      }),
    ).toEqual(settings);
  });

  it('goes to the daemon route that reads it', async () => {
    const sent = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(null, { status: 204 })),
    );

    await new PullRequestFixConfigPush(() => undefined, sent).push(
      handle,
      settings,
    );

    expect(sent).toHaveBeenCalledWith(
      'http://127.0.0.1:47615/v1/pull-requests/follows/config',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify(settings),
      }),
    );
  });
});
