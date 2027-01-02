import { describe, expect, it } from 'vitest';

import { COMMITS_MAX } from '../shared/contracts';
import {
  collectCommits,
  COMMITS_PER_PAGE,
  githubCommit,
  gitlabCommit,
} from './pull-request-commits';
import type { ProviderContext } from './pull-requests';
import { GITHUB_PROVIDER } from './pull-requests-github';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);

/** Two rows as `gh api repos/o/r/pulls/7/commits` answers them. */
const GITHUB_ROWS = [
  {
    sha: SHA_A,
    commit: {
      author: {
        name: 'Sam User',
        email: 'sam@example.com',
        date: '2026-12-20T09:00:00Z',
      },
      committer: {
        name: 'Sam User',
        email: 'sam@example.com',
        date: '2026-12-20T09:00:00Z',
      },
      message:
        'feat: one\n\nCo-authored-by: Peter Parker (Dev Team) <middle.dev-team@agents.geniro.io>',
      verification: { verified: true },
    },
  },
  {
    sha: SHA_B,
    commit: {
      author: {
        name: 'Tony Stark (Dev Team)',
        email: 'engineer.dev-team@agents.geniro.io',
        date: '2026-12-20T10:00:00Z',
      },
      committer: {
        name: 'Sam User',
        email: 'sam@example.com',
        date: '2026-12-20T10:00:00Z',
      },
      message: 'fix: two',
      verification: { verified: false },
    },
  },
];

describe('hosted pull request commits', () => {
  it("maps GitHub's rows to commits with their member marks, newest first", async () => {
    const list = await collectCommits(
      () => Promise.resolve({ rows: GITHUB_ROWS }),
      githubCommit,
    );

    expect(list).toEqual({
      truncated: false,
      unavailableReason: null,
      commits: [
        {
          sha: SHA_B,
          authorName: 'Tony Stark (Dev Team)',
          authorEmail: 'engineer.dev-team@agents.geniro.io',
          committedAt: '2026-12-20T10:00:00Z',
          subject: 'fix: two',
          coAuthors: [],
          agentLine: null,
          signature: 'none',
        },
        {
          sha: SHA_A,
          authorName: 'Sam User',
          authorEmail: 'sam@example.com',
          committedAt: '2026-12-20T09:00:00Z',
          subject: 'feat: one',
          coAuthors: [
            {
              name: 'Peter Parker (Dev Team)',
              address: 'middle.dev-team@agents.geniro.io',
            },
          ],
          agentLine: null,
          signature: 'good',
        },
      ],
    });
  });

  it('reads GitLab rows, whose signatures it does not check', () => {
    expect(
      gitlabCommit({
        id: SHA_A,
        author_name: 'Sam',
        author_email: 'sam@example.com',
        committed_date: '2026-12-20T09:00:00Z',
        message: 'feat: x',
      }),
    ).toMatchObject({ sha: SHA_A, subject: 'feat: x', signature: 'unknown' });
    expect(gitlabCommit({ id: 'not-a-sha' })).toBeNull();
  });

  it('walks every full page and keeps what it read before a failure, marked cut', async () => {
    const pages: unknown[][] = [
      Array.from({ length: COMMITS_PER_PAGE }, (_, at) => ({
        sha: at.toString(16).padStart(40, '0'),
        commit: { message: 'x', committer: { date: '2026-12-20T09:00:00Z' } },
      })),
    ];
    const list = await collectCommits(
      (page) =>
        Promise.resolve(
          page <= pages.length
            ? { rows: pages[page - 1]! }
            : { failure: { unavailableReason: 'rate limited' } },
        ),
      githubCommit,
    );
    expect(list).toMatchObject({
      truncated: true,
      unavailableReason: 'rate limited',
    });
    expect(list.commits).toHaveLength(COMMITS_PER_PAGE);
  });
});

describe('commits of a GitHub pull request', () => {
  const BASE = 'c'.repeat(40);
  const HEAD = 'd'.repeat(40);

  const rowAt = (index: number): unknown => ({
    sha: index.toString(16).padStart(40, '0'),
    commit: {
      message: `commit ${index}`,
      committer: {
        date: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      },
    },
  });

  /** gh as GitHub answers: `pulls/7/commits` holds only the newest 250, compare all of them, both oldest first. */
  function gh(
    count: number,
    over: { compare?: 'fails'; span?: 'fails' } = {},
  ): { run: ProviderContext['run']; asked: string[] } {
    const all = Array.from({ length: count }, (_, at) => rowAt(at));
    const asked: string[] = [];
    const answer = (body: unknown) =>
      Promise.resolve({ stdout: JSON.stringify(body), stderr: '', code: 0 });
    const run: ProviderContext['run'] = (args) => {
      const endpoint = args[1]!;
      asked.push(endpoint);
      const page = Number(/&page=(\d+)/.exec(endpoint)?.[1] ?? 1);
      const slice = (rows: unknown[]) =>
        rows.slice((page - 1) * COMMITS_PER_PAGE, page * COMMITS_PER_PAGE);
      if (endpoint.includes('/compare/')) {
        return answer(
          over.compare === 'fails' ? { message: 'Not Found' } : slice(all),
        );
      }
      if (endpoint.includes('/commits?')) {
        return answer(slice(all.slice(-250)));
      }
      return answer(
        over.span === 'fails'
          ? { message: 'Server Error' }
          : { commits: count, base: BASE, head: HEAD },
      );
    };
    return { run, asked };
  }

  const read = async (run: ProviderContext['run']) => {
    const [list] = await GITHUB_PROVIDER.readCommits(
      [
        {
          kind: 'github',
          host: 'github.com',
          path: 'o/r',
          owner: 'o',
          repo: 'r',
          number: 7,
          url: 'https://github.com/o/r/pull/7',
        },
      ],
      { run },
    );
    return list!;
  };

  it('reads every commit past the 250 its own listing stops at', async () => {
    const { run } = gh(495);

    const list = await read(run);

    expect(list.commits).toHaveLength(495);
    expect(list.commits.at(0)?.subject).toBe('commit 494');
    expect(list.commits.at(-1)?.subject).toBe('commit 0');
    expect(list.truncated).toBe(false);
  });

  it('keeps the newest of a pull request past the most one read returns, with the total', async () => {
    const { run } = gh(1200);

    const list = await read(run);

    expect(list.commits).toHaveLength(COMMITS_MAX);
    expect(list.commits.at(0)?.subject).toBe('commit 1199');
    expect(list.commits.at(-1)?.subject).toBe('commit 700');
    expect(list).toMatchObject({ truncated: true, total: 1200 });
  });

  it('never calls a cut list whole when the rest cannot be read', async () => {
    const noCompare = await read(gh(495, { compare: 'fails' }).run);
    const noTotal = await read(gh(495, { span: 'fails' }).run);

    expect(noCompare.commits).toHaveLength(250);
    expect(noCompare).toMatchObject({ truncated: true, total: 495 });
    expect(noTotal.commits).toHaveLength(250);
    expect(noTotal.truncated).toBe(true);
  });

  it('reads a short pull request whole from its own listing', async () => {
    const { run, asked } = gh(12);

    const list = await read(run);

    expect(list).toMatchObject({ truncated: false });
    expect(list.commits).toHaveLength(12);
    expect(asked.filter((endpoint) => endpoint.includes('/compare/'))).toEqual(
      [],
    );
  });
});
