import { describe, expect, it } from 'vitest';

import {
  collectCommits,
  COMMITS_PER_PAGE,
  githubCommit,
  gitlabCommit,
} from './pull-request-commits';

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
        'feat: one\n\nCo-authored-by: Peter Parker (Dev Team) <middle.dev-team@agents.geniro.invalid>',
      verification: { verified: true },
    },
  },
  {
    sha: SHA_B,
    commit: {
      author: {
        name: 'Tony Stark (Dev Team)',
        email: 'engineer.dev-team@agents.geniro.invalid',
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
          authorEmail: 'engineer.dev-team@agents.geniro.invalid',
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
              address: 'middle.dev-team@agents.geniro.invalid',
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
