import { describe, expect, it } from 'vitest';

import type { PullRequestRef } from '../shared/pull-request-ref';
import { chosen, NO_ACCOUNT } from './__tests__/fake-code-accounts';
import type { ResolvedAccount } from './code-account-env';
import {
  FAILING_WAIT_MS,
  PullRequestFollowReader,
  RATE_LIMIT_WAIT_MS,
} from './pull-request-follow-reader';
import type { CliResult, FollowTarget } from './pull-requests';
import { GITHUB_PROVIDER } from './pull-requests-github';
import { GITLAB_PROVIDER } from './pull-requests-gitlab';

const GITLAB = 'gitlab.example.com';

const gitlabRef: PullRequestRef = {
  kind: 'gitlab',
  host: GITLAB,
  path: 'acme/web',
  owner: 'acme',
  repo: 'web',
  number: 3,
  url: `https://${GITLAB}/acme/web/-/merge_requests/3`,
};

const githubRef: PullRequestRef = {
  kind: 'github',
  host: 'github.com',
  path: 'acme/web',
  owner: 'acme',
  repo: 'web',
  number: 5,
  url: 'https://github.com/acme/web/pull/5',
};

const ok = (stdout: unknown): CliResult => ({
  stdout: JSON.stringify(stdout),
  stderr: '',
});

const signedIn = ok({
  hosts: [{ host: GITLAB, state: 'success', subfolder: '' }],
});

const pipelineFree = ok({
  data: {
    currentUser: { username: 'ada' },
    project: {
      mergeRequest: {
        state: 'opened',
        draft: false,
        createdAt: '2026-12-25T10:00:00Z',
        updatedAt: '2026-12-25T10:00:00Z',
        diffHeadSha: 'a'.repeat(40),
        targetBranch: 'main',
        conflicts: false,
        detailedMergeStatus: 'MERGEABLE',
        author: { username: 'ada' },
        headPipeline: null,
      },
    },
  },
});

let accountOf: (url: string) => ResolvedAccount = () => NO_ACCOUNT;

function reader(answer: (args: readonly string[]) => CliResult): {
  reader: PullRequestFollowReader;
  calls: string[];
  clock: { now: number };
} {
  const calls: string[] = [];
  const clock = { now: 1_000_000 };
  const target = (kind: 'github' | 'gitlab'): FollowTarget => ({
    provider: kind === 'gitlab' ? GITLAB_PROVIDER : GITHUB_PROVIDER,
    run: (args) => {
      calls.push(args.join(' '));
      return Promise.resolve(answer(args));
    },
  });
  return {
    calls,
    clock,
    reader: new PullRequestFollowReader({
      target,
      now: () => clock.now,
      account: async (url) => accountOf(url),
    }),
  };
}

const queries = (calls: string[]): string[] =>
  calls.filter((call) => call.startsWith('api '));

describe('PullRequestFollowReader', () => {
  it('asks a GitLab server nothing while glab is not signed in to it, and checks again only after a minute', async () => {
    const {
      reader: follow,
      calls,
      clock,
    } = reader(() => ok({ hosts: [{ host: GITLAB, state: 'error' }] }));

    expect(await follow.read(gitlabRef)).toMatchObject({
      reading: null,
      why: `glab is not signed in to ${GITLAB}`,
    });
    await follow.read(gitlabRef);
    expect(queries(calls)).toEqual([]);
    expect(calls).toHaveLength(1);

    clock.now += 60_001;
    await follow.read(gitlabRef);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe(`auth status --hostname ${GITLAB} --output json`);
  });

  it('holds a refused account alone, and asks nothing while the daemon does not say whose pull request it is', async () => {
    const { reader: follow, calls } = reader(() => ({
      stdout: '',
      stderr: 'gh: API rate limit exceeded',
    }));
    accountOf = () => chosen('work');
    await follow.read(githubRef);
    expect(await follow.read(githubRef)).toBeNull();
    expect(follow.isHeld(githubRef.host)).toBe(false);

    const asked = calls.length;
    accountOf = () => 'unknown';
    expect(await follow.read(githubRef)).toMatchObject({
      reading: null,
      failure: 'unavailable',
    });
    expect(calls).toHaveLength(asked);
    accountOf = () => NO_ACCOUNT;
  });

  it.each([
    [
      'GitLab answers 429',
      gitlabRef,
      (args: readonly string[]) =>
        args[0] === 'auth'
          ? signedIn
          : { stdout: 'Retry later\n', stderr: 'glab: HTTP 429' },
    ],
    [
      'GitHub spent the budget',
      githubRef,
      () => ({ stdout: '', stderr: 'gh: API rate limit exceeded' }),
    ],
  ])('holds the host for 15 minutes when %s', async (_, ref, answer) => {
    const { reader: follow, clock } = reader(answer);

    await follow.read(ref);

    clock.now += RATE_LIMIT_WAIT_MS - 1;
    expect(follow.isHeld(ref.host)).toBe(true);
    expect(await follow.read(ref)).toBeNull();
    clock.now += 2;
    expect(follow.isHeld(ref.host)).toBe(false);
  });

  it('holds only the host that failed twice in a row', async () => {
    const {
      reader: follow,
      clock,
      calls,
    } = reader(() => ({ stdout: '', stderr: '' }));

    await follow.read(gitlabRef);
    expect(follow.isHeld(GITLAB)).toBe(false);
    await follow.read(gitlabRef);
    expect(follow.isHeld(GITLAB)).toBe(true);
    expect(follow.isHeld('github.com')).toBe(false);
    const asked = calls.length;
    expect(await follow.read(gitlabRef)).toBeNull();
    expect(calls).toHaveLength(asked);

    clock.now += FAILING_WAIT_MS + 1;
    expect(follow.isHeld(GITLAB)).toBe(false);
  });

  it('forgets one failure once the host answers again', async () => {
    let silent = true;
    const { reader: follow } = reader((args) =>
      silent
        ? { stdout: '', stderr: '' }
        : args[0] === 'auth'
          ? signedIn
          : pipelineFree,
    );

    await follow.read(gitlabRef);
    silent = false;
    expect((await follow.read(gitlabRef))?.reading).not.toBeNull();
    silent = true;
    await follow.read(gitlabRef);

    expect(follow.isHeld(GITLAB)).toBe(false);
  });

  it('cuts a reading to what the daemon accepts, so one long name cannot lose the batch', async () => {
    const { reader: follow } = reader((args) =>
      args[0] === 'auth'
        ? signedIn
        : ok({
            data: {
              currentUser: { username: 'ada' },
              project: {
                mergeRequest: {
                  state: 'opened',
                  draft: false,
                  createdAt: '2026-12-25T10:00:00Z',
                  updatedAt: '2026-12-25T10:00:00Z',
                  diffHeadSha: 'a'.repeat(40),
                  targetBranch: 'b'.repeat(900),
                  conflicts: false,
                  detailedMergeStatus: 'MERGEABLE',
                  author: { username: 'ada' },
                  headPipeline: {
                    id: 'gid://gitlab/Ci::Pipeline/1',
                    status: 'FAILED',
                    jobs: {
                      pageInfo: { hasNextPage: false },
                      nodes: [
                        {
                          id: 'gid://gitlab/Ci::Build/1',
                          name: 'n'.repeat(900),
                          status: 'FAILED',
                          webPath: `/${'p'.repeat(3_000)}`,
                        },
                      ],
                    },
                  },
                },
              },
            },
          }),
    );

    const answer = await follow.read(gitlabRef);

    expect(answer?.reading?.base).toHaveLength(500);
    expect(answer?.reading?.checks.list[0]?.name).toHaveLength(500);
    expect(answer?.reading?.checks.list[0]?.url).toBeNull();
  });
});
