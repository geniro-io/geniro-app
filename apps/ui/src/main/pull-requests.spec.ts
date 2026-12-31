import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accounts, chosen, NO_ACCOUNT } from './__tests__/fake-code-accounts';
import { ALL_AGENT_ENV_KEYS } from './probe-env';
import { readPullRequestsByRef } from './pull-requests';
import { parsePullRequests } from './pull-requests-github';

vi.mock('./code-account-env', async (importOriginal) =>
  (await import('./__tests__/fake-code-accounts')).fakeCodeAccounts(
    importOriginal,
  ),
);

/**
 * Driven against a REAL `gh` subprocess — a shim script put on `$PATH` —
 * rather than a mocked `execFile`, the doctrine
 * `git-info.spec.ts` states and for the same reason: what is under test is the
 * argv this code sends and what it does with the bytes that come back, and a
 * mock would only replay this file's own assumptions about both.
 *
 * The shim is what makes the happy path testable at all. Driving the real `gh`
 * would need a GitHub repository, an installed binary and a logged-in account,
 * so without it the seam that turns gh's output into the feature's data — the
 * `--json` field list especially, which is coupled to the parser's required-field
 * check — could be deleted with a green suite.
 */
vi.setConfig({ testTimeout: 30_000 });

let dir = '';
let binDir = '';
let argsLog = '';
let headJson = '';
let originalPath = '';

/** A `gh api graphql` answer about one repository, one alias per row. */
function answer(rows: readonly unknown[]): string {
  return JSON.stringify({
    data: {
      repository: Object.fromEntries(rows.map((row, at) => [`p${at}`, row])),
    },
  });
}

/** One pull request shaped as GitHub's GraphQL answers it. */
function ghRow(
  number: number,
  state: string,
  updatedAt: string,
): Record<string, unknown> {
  return {
    number,
    title: `PR ${number}`,
    state,
    isDraft: false,
    headRefName: `feat/${number}`,
    isCrossRepository: false,
    headRepositoryOwner: { id: 'o', login: 'acme' },
    author: { id: 'x', is_bot: false, login: 'someone', name: 'Some One' },
    url: `https://github.com/o/r/pull/${number}`,
    updatedAt,
  };
}

/**
 * Put a fake `gh` in front of whatever this machine has.
 *
 * PREPENDED, never replacing `$PATH`: the shell the shim runs in has to keep
 * resolving its own tools. Prepending is also what makes the shim win on a machine that HAS a real
 * `gh` — `resolveBinary` walks `$PATH` before the well-known install dirs, so a
 * Homebrew `gh` would otherwise answer instead.
 */
function installGhShim(body: string): void {
  writeFileSync(join(binDir, 'gh'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  process.env.PATH = `${binDir}:${originalPath}`;
}

/** A shim answering from the fixture file, logging its argv. */
const RECORDING_SHIM = `printf '%s\\n' "$*" >> "ARGS_LOG"
cat "HEAD_JSON"`;

function recordingShim(): string {
  return RECORDING_SHIM.replace('ARGS_LOG', argsLog).replace(
    'HEAD_JSON',
    headJson,
  );
}

const ghCalls = (): string[] =>
  readFileSync(argsLog, 'utf8').trim().split('\n').filter(Boolean);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-gh-'));
  binDir = mkdtempSync(join(tmpdir(), 'geniro-bin-'));
  argsLog = join(binDir, 'args.log');
  headJson = join(binDir, 'head.json');
  writeFileSync(argsLog, '');
  writeFileSync(headJson, '[]');
  originalPath = process.env.PATH ?? '';
});

afterEach(() => {
  // In the hook, not at the end of the one test that stubs: a failing assertion
  // would otherwise leave fake credentials in `process.env` for every case after
  // it, turning one red test into a confusing cascade.
  vi.unstubAllEnvs();
  process.env.PATH = originalPath;
  rmSync(dir, { recursive: true, force: true });
  rmSync(binDir, { recursive: true, force: true });
});

describe('parsePullRequests', () => {
  const row = (
    number: number,
    state: string,
    updatedAt = '2026-08-01T00:00:00Z',
  ): Record<string, unknown> => ghRow(number, state, updatedAt);

  it('maps gh’s own state enum and flattens the author to its login', () => {
    const parsed = parsePullRequests(
      answer([row(1, 'OPEN'), row(2, 'MERGED'), row(3, 'CLOSED')]),
    );

    expect(parsed?.map((entry) => entry.state)).toEqual([
      'open',
      'merged',
      'closed',
    ]);
    expect(parsed?.[0]?.author).toBe('someone');
  });

  it('KEEPS a row that carries no figures, rather than dropping it', () => {
    // They are the newest thing this query asks for, so an older `gh` simply
    // does not answer them. Requiring them would make one version gap the
    // difference between a populated panel and an empty one — a pull request
    // without its size is still a pull request.
    const parsed = parsePullRequests(answer([row(1, 'OPEN')]));

    expect(parsed).toHaveLength(1);
    expect(parsed?.[0]).toMatchObject({
      number: 1,
      added: null,
      removed: null,
      changedFiles: null,
    });
  });

  it('reads the branch a pull request merges into and the commit its head is at', () => {
    const parsed = parsePullRequests(
      answer([
        {
          ...row(1, 'OPEN'),
          baseRefName: 'feature/stack',
          headRefOid: 'a'.repeat(40),
        },
      ]),
    );

    expect(parsed?.[0]).toMatchObject({
      baseRefName: 'feature/stack',
      headRefOid: 'a'.repeat(40),
    });
  });

  it('reads the checks of the head commit as passing, running or failing', () => {
    const checksRow = (number: number, state: string) => ({
      ...row(number, 'OPEN'),
      commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] },
    });

    const parsed = parsePullRequests(
      answer([
        checksRow(1, 'SUCCESS'),
        checksRow(2, 'PENDING'),
        checksRow(3, 'EXPECTED'),
        checksRow(4, 'FAILURE'),
        checksRow(5, 'ERROR'),
      ]),
    );

    expect(parsed?.map((entry) => entry.checks)).toEqual([
      'passing',
      'running',
      'running',
      'failing',
      'failing',
    ]);
  });

  it('leaves checks null when gh reports no rollup or a state it does not know, and keeps the row', () => {
    const parsed = parsePullRequests(
      answer([
        {
          ...row(1, 'OPEN'),
          commits: { nodes: [{ commit: { statusCheckRollup: null } }] },
        },
        {
          ...row(2, 'OPEN'),
          commits: {
            nodes: [
              { commit: { statusCheckRollup: { state: 'SOMETHING_NEW' } } },
            ],
          },
        },
        row(3, 'OPEN'),
      ]),
    );

    expect(parsed).toHaveLength(3);
    expect(parsed?.map((entry) => entry.checks)).toEqual([null, null, null]);
  });

  describe('checks read from a head commit’s listed contexts', () => {
    const checkRun = (conclusion: string | null, status = 'COMPLETED') => ({
      __typename: 'CheckRun',
      conclusion,
      status,
    });
    const statusContext = (state: string) => ({
      __typename: 'StatusContext',
      state,
    });
    const checksOfRow = (
      rollup: string,
      contexts: unknown[],
      totalCount: number = contexts.length,
    ) =>
      parsePullRequests(
        answer([
          {
            ...row(1, 'OPEN'),
            commits: {
              nodes: [
                {
                  commit: {
                    statusCheckRollup: {
                      state: rollup,
                      contexts: { totalCount, nodes: contexts },
                    },
                  },
                },
              ],
            },
          },
        ]),
      )?.[0]?.checks;

    it('reads a merge-queue set the rollup calls FAILURE as passing when its checks pass, skip or wait for an action', () => {
      expect(
        checksOfRow('FAILURE', [
          checkRun('SUCCESS'),
          checkRun('SUCCESS'),
          checkRun('SKIPPED'),
          checkRun('ACTION_REQUIRED'),
        ]),
      ).toBe('passing');
    });

    it('leaves a list cut short to the rollup, which saw every check', () => {
      expect(
        checksOfRow('FAILURE', [checkRun('SUCCESS'), checkRun('SUCCESS')], 101),
      ).toBe('failing');
    });

    it.each(['FAILURE', 'TIMED_OUT', 'STARTUP_FAILURE', 'CANCELLED'])(
      'reads a check run concluding %s as failing',
      (conclusion) => {
        expect(
          checksOfRow('FAILURE', [checkRun('SUCCESS'), checkRun(conclusion)]),
        ).toBe('failing');
      },
    );

    it.each(['FAILURE', 'ERROR'])(
      'reads a status context in state %s as failing',
      (state) => {
        expect(
          checksOfRow('FAILURE', [checkRun('SUCCESS'), statusContext(state)]),
        ).toBe('failing');
      },
    );

    it.each([
      ['a check run still in progress', checkRun(null, 'IN_PROGRESS')],
      ['a check run still queued', checkRun(null, 'QUEUED')],
      ['a pending status context', statusContext('PENDING')],
      ['an expected status context', statusContext('EXPECTED')],
    ])('reads %s as running', (_, context) => {
      expect(checksOfRow('PENDING', [checkRun('SUCCESS'), context])).toBe(
        'running',
      );
    });

    it.each(['NEUTRAL', 'SKIPPED', 'STALE'])(
      'reads a check run concluding %s as passing, never failing',
      (conclusion) => {
        expect(checksOfRow('FAILURE', [checkRun(conclusion)])).toBe('passing');
      },
    );

    it('reads an action-required check on its own as no reading at all', () => {
      expect(checksOfRow('FAILURE', [checkRun('ACTION_REQUIRED')])).toBeNull();
    });

    it('lets a failing check outweigh a running one', () => {
      expect(
        checksOfRow('FAILURE', [
          checkRun(null, 'IN_PROGRESS'),
          statusContext('FAILURE'),
        ]),
      ).toBe('failing');
    });

    it('reads a conclusion or state outside GitHub’s enums as no reading, even for an object key', () => {
      expect(
        checksOfRow('FAILURE', [
          checkRun('constructor'),
          statusContext('toString'),
        ]),
      ).toBeNull();
    });

    it('falls back to the rollup state when no contexts are listed', () => {
      const parsed = parsePullRequests(
        answer([
          {
            ...row(1, 'OPEN'),
            commits: {
              nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }],
            },
          },
          {
            ...row(2, 'OPEN'),
            commits: {
              nodes: [
                {
                  commit: {
                    statusCheckRollup: {
                      state: 'SUCCESS',
                      contexts: { nodes: [] },
                    },
                  },
                },
              ],
            },
          },
        ]),
      );

      expect(parsed?.map((entry) => entry.checks)).toEqual([
        'failing',
        'passing',
      ]);
    });
  });

  it('keeps a row with no base or head commit, leaving both keys out', () => {
    const parsed = parsePullRequests(
      answer([{ ...row(1, 'OPEN'), baseRefName: 7, headRefOid: null }]),
    );

    expect(parsed).toHaveLength(1);
    expect(parsed?.[0]).not.toHaveProperty('baseRefName');
    expect(parsed?.[0]).not.toHaveProperty('headRefOid');
  });

  it('reads an unusable figure as NOT MEASURED rather than as zero', () => {
    // gh answering a string, or nothing at all, must not become a confident
    // `+0 −0` — that asserts a pull request changed nothing.
    const parsed = parsePullRequests(
      answer([
        {
          ...row(1, 'OPEN'),
          additions: 'lots',
          deletions: null,
          changedFiles: 4,
        },
      ]),
    );

    expect(parsed?.[0]).toMatchObject({
      added: null,
      removed: null,
      changedFiles: 4,
    });
  });

  it('reads when a MERGED pull request merged, and gives no other row a merge time', () => {
    // The merge watcher ends a card that has been Done before only on a merge
    // that happened after it got there — this time is the whole of that.
    // Measured on gh 2.72.0: `null` for an open pull request.
    const parsed = parsePullRequests(
      answer([
        { ...row(1, 'MERGED'), mergedAt: '2026-09-27T11:45:45Z' },
        { ...row(2, 'OPEN'), mergedAt: null },
        // A time on a row that has not merged is not a merge time.
        { ...row(3, 'CLOSED'), mergedAt: '2026-09-20T08:00:00Z' },
        // Nor is one a `Date` cannot read, whatever the state says.
        { ...row(4, 'MERGED'), mergedAt: 'soon' },
      ]),
    );

    expect(parsed?.[0]?.mergedAt).toBe('2026-09-27T11:45:45Z');
    expect(parsed?.slice(1).map((entry) => 'mergedAt' in entry)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('drops a malformed row and keeps the rest', () => {
    const parsed = parsePullRequests(
      answer([
        row(1, 'OPEN'),
        { number: 2, title: 'every other field missing' },
        row(3, 'OPEN'),
      ]),
    );

    // One unrecognised entry costs that entry, never the whole section.
    expect(parsed?.map((entry) => entry.number)).toEqual([1, 3]);
  });

  it('drops a state outside gh’s enum rather than relabelling it', () => {
    // Relabelling would file a pull request under the wrong heading, and the
    // heading is the entire reading of the section.
    expect(parsePullRequests(answer([row(1, 'SOMETHING_NEW')]))).toEqual([]);
  });

  it('drops a row carrying no isCrossRepository rather than defaulting it', () => {
    // The fork exclusion downstream reads `!isCrossRepository`, so an absent
    // field would read as "not a fork" and every fork pull request would become
    // matchable again — the exact defect the exclusion exists for. This is the
    // runtime link between the `--json` field list and that consumer.
    const withoutField: Record<string, unknown> = { ...row(1, 'OPEN') };
    delete withoutField.isCrossRepository;

    expect(parsePullRequests(answer([withoutField]))).toEqual([]);
  });

  it('KEEPS a row whose head repository is gone', () => {
    // GitHub's own schema makes `headRepositoryOwner` nullable, and a deleted
    // fork is the routine way it happens. Requiring it would drop that pull
    // request from the panel entirely rather than merely leaving it unmatchable
    // as this thread's — which is the twin of the case above, decided the other
    // way on purpose.
    const deletedFork = { ...row(1, 'OPEN'), headRepositoryOwner: null };

    expect(parsePullRequests(answer([deletedFork]))).toEqual([
      expect.objectContaining({ number: 1, headRepositoryOwner: null }),
    ]);
  });

  it('drops a row whose url is not https', () => {
    // The one field that becomes an `href`. Checked here rather than trusted to
    // the renderer's CSP and main's window-open handler alone.
    const hostile = { ...row(1, 'OPEN'), url: 'javascript:alert(1)' };

    expect(parsePullRequests(answer([hostile]))).toEqual([]);
  });

  it('answers null for output that carries no repository', () => {
    expect(parsePullRequests('not json at all')).toBeNull();
    expect(parsePullRequests('[]')).toBeNull();
    expect(parsePullRequests('{"data":{"repository":null}}')).toBeNull();
  });
});

describe('readPullRequestsByRef', () => {
  const ref = (owner: string, repo: string, number: number) => ({
    owner,
    repo,
    number,
    url: `https://github.com/${owner}/${repo}/pull/${number}`,
  });

  it('asks ONE query per repository, naming exactly its pull requests', async () => {
    writeFileSync(
      headJson,
      answer([
        ghRow(1, 'OPEN', '2026-01-01T00:00:00Z'),
        ghRow(2, 'MERGED', '2026-01-02T00:00:00Z'),
        ghRow(3, 'OPEN', '2026-01-03T00:00:00Z'),
      ]),
    );
    installGhShim(recordingShim());

    await readPullRequestsByRef([
      ref('acme', 'platform', 1),
      ref('acme', 'platform', 2),
      ref('acme', 'mobile-app', 3),
    ]);

    const calls = ghCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatch(/^api graphql /u);
    expect(calls[0]).toContain('owner=acme');
    expect(calls[0]).toContain('name=platform');
    expect(calls[0]).toContain('pullRequest(number: 1)');
    expect(calls[0]).toContain('baseRefName');
    expect(calls[0]).toContain('headRefOid');
    expect(calls[0]).toContain('pullRequest(number: 2)');
    expect(calls[0]).not.toContain('pullRequest(number: 3)');
    expect(calls[1]).toContain('name=mobile-app');
    expect(calls[1]).toContain('pullRequest(number: 3)');
  });

  it('answers every pull request of a busy repository, however old', async () => {
    const numbers = Array.from({ length: 10 }, (_, at) => 7600 + at);
    writeFileSync(
      headJson,
      answer(
        numbers.map((number) =>
          ghRow(number, 'CLOSED', '2026-01-01T00:00:00Z'),
        ),
      ),
    );
    installGhShim(recordingShim());

    const results = await readPullRequestsByRef(
      numbers.map((number) => ref('acme', 'platform', number)),
    );

    expect(ghCalls()).toHaveLength(1);
    expect(results.map((row) => row.pullRequest?.number ?? null)).toEqual(
      numbers,
    );
  });

  it('splits a repository past the per-query bound into several queries', async () => {
    const numbers = Array.from({ length: 25 }, (_, at) => at + 1);
    installGhShim(recordingShim());

    await readPullRequestsByRef(
      numbers.map((number) => ref('acme', 'platform', number)),
    );

    const calls = ghCalls();
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain('pullRequest(number: 10)');
    expect(calls[0]).not.toContain('pullRequest(number: 11)');
    expect(calls[1]).toContain('pullRequest(number: 11)');
    expect(calls[2]).toContain('pullRequest(number: 25)');
  });

  it('keeps the answered pull requests when gh exits 1 over one it could not resolve', async () => {
    writeFileSync(
      headJson,
      answer([ghRow(1, 'OPEN', '2026-01-01T00:00:00Z'), null]),
    );
    installGhShim(`${recordingShim()}\nexit 1`);

    const results = await readPullRequestsByRef([
      ref('acme', 'platform', 1),
      ref('acme', 'platform', 99),
    ]);

    expect(results.map((row) => row.pullRequest?.number ?? null)).toEqual([
      1,
      null,
    ]);
  });

  it('asks gh for the merge time and hands it on', async () => {
    writeFileSync(
      headJson,
      answer([
        {
          ...ghRow(1, 'MERGED', '2026-01-01T00:00:00Z'),
          mergedAt: '2026-01-01T00:00:00Z',
        },
      ]),
    );
    installGhShim(recordingShim());

    const results = await readPullRequestsByRef([ref('acme', 'platform', 1)]);

    expect(ghCalls()[0]).toContain(' mergedAt ');
    expect(results[0]?.pullRequest?.mergedAt).toBe('2026-01-01T00:00:00Z');
  });

  it('asks gh for the head commit’s checks and hands them on', async () => {
    writeFileSync(
      headJson,
      answer([
        {
          ...ghRow(1, 'OPEN', '2026-01-01T00:00:00Z'),
          commits: {
            nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }],
          },
        },
      ]),
    );
    installGhShim(recordingShim());

    const results = await readPullRequestsByRef([ref('acme', 'platform', 1)]);

    expect(ghCalls()[0]).toContain(' statusCheckRollup ');
    expect(results[0]?.pullRequest?.checks).toBe('failing');
  });

  it('reads a merge-queue set as passing from the answer gh gives, asking for every context', async () => {
    writeFileSync(
      headJson,
      answer([
        {
          ...ghRow(1, 'OPEN', '2026-01-01T00:00:00Z'),
          commits: {
            nodes: [
              {
                commit: {
                  statusCheckRollup: {
                    state: 'FAILURE',
                    contexts: {
                      nodes: [
                        {
                          __typename: 'CheckRun',
                          conclusion: 'SUCCESS',
                          status: 'COMPLETED',
                        },
                        {
                          __typename: 'CheckRun',
                          conclusion: 'ACTION_REQUIRED',
                          status: 'COMPLETED',
                        },
                      ],
                    },
                  },
                },
              },
            ],
          },
        },
      ]),
    );
    installGhShim(recordingShim());

    const results = await readPullRequestsByRef([ref('acme', 'platform', 1)]);

    expect(ghCalls()[0]).toContain(
      '... on CheckRun { databaseId name status conclusion',
    );
    expect(results[0]?.pullRequest?.checks).toBe('passing');
  });

  it('asks about at most 24 repositories in one resolve and returns every ref', async () => {
    installGhShim(recordingShim());
    const refs = Array.from({ length: 25 }, (_, at) =>
      ref('acme', `repo-${at}`, 1),
    );

    const results = await readPullRequestsByRef(refs);

    expect(ghCalls()).toHaveLength(24);
    expect(ghCalls().some((call) => call.includes('name=repo-24'))).toBe(false);
    expect(results).toHaveLength(25);
    expect(results[24]).toEqual({
      ref: refs[24],
      pullRequest: null,
      unread: 'too-many',
    });
  });

  it('still returns the ref when gh cannot answer at all', async () => {
    // The thread demonstrably opened it — that is why it is in the list — so a
    // logged-out CLI must cost the STATE and not the row.
    installGhShim('exit 1');

    const results = await readPullRequestsByRef([ref('acme', 'platform', 7)]);

    expect(results).toEqual([
      { ref: ref('acme', 'platform', 7), pullRequest: null, unread: 'failed' },
    ]);
  });

  it('says the state went unread because GitHub’s request limit is spent, never that it is a draft', async () => {
    installGhShim(
      `echo "GraphQL: API rate limit already exceeded for user ID 1." >&2; exit 1`,
    );

    const results = await readPullRequestsByRef([ref('acme', 'platform', 7)]);

    expect(results).toEqual([
      {
        ref: ref('acme', 'platform', 7),
        pullRequest: null,
        unread: 'rate-limit',
      },
    ]);
  });

  it('says a pull request GitHub cannot resolve was not found, and reads the others beside it', async () => {
    const found = ghRow(1, 'OPEN', '2026-01-01T00:00:00Z');
    writeFileSync(
      headJson,
      JSON.stringify({
        data: { repository: { p1: found, p9999999: null } },
        errors: [
          {
            type: 'NOT_FOUND',
            path: ['repository', 'p9999999'],
            locations: [{ line: 1, column: 83 }],
            message:
              'Could not resolve to a PullRequest with the number of 9999999.',
          },
        ],
      }),
    );
    installGhShim(
      `cat "${headJson}"
echo "gh: Could not resolve to a PullRequest with the number of 9999999." >&2
exit 1`,
    );

    const results = await readPullRequestsByRef([
      ref('acme', 'platform', 1),
      ref('acme', 'platform', 9999999),
    ]);

    expect(results[0]?.pullRequest?.number).toBe(1);
    expect(results[0]?.unread).toBeUndefined();
    expect(results[1]).toEqual({
      ref: ref('acme', 'platform', 9999999),
      pullRequest: null,
      unread: 'not-found',
    });
  });

  it('says the account has no access to a repository GitHub will not show it', async () => {
    installGhShim(
      `echo '{"data":{"repository":null},"errors":[{"type":"NOT_FOUND","path":["repository"],"message":"Could not resolve to a Repository with the name acme/ghost."}]}'
exit 1`,
    );

    const results = await readPullRequestsByRef([ref('acme', 'ghost', 4)]);

    expect(results).toEqual([
      {
        ref: ref('acme', 'ghost', 4),
        pullRequest: null,
        access: {
          reason: 'no-access',
          cli: 'gh',
          host: 'github.com',
          path: 'acme/ghost',
          command: null,
        },
      },
    ]);
  });

  it('says gh is signed out when it reports a missing login', async () => {
    installGhShim(
      `echo "To get started with GitHub CLI, please run:  gh auth login" >&2; exit 4`,
    );

    const results = await readPullRequestsByRef([ref('acme', 'platform', 7)]);

    expect(results).toEqual([
      {
        ref: ref('acme', 'platform', 7),
        pullRequest: null,
        access: {
          reason: 'signed-out',
          cli: 'gh',
          host: 'github.com',
          command: ['gh', 'auth', 'login'],
        },
      },
    ]);
  });

  it('asks about the pull requests of two projects as each one’s own account, and about none whose account is not known', async () => {
    writeFileSync(headJson, answer([ghRow(1, 'OPEN', '2026-01-01T00:00:00Z')]));
    installGhShim(
      `printf '%s|%s\\n' "$GH_CONFIG_DIR" "$*" >> "${argsLog}"\ncat "${headJson}"`,
    );
    accounts.of = (url) =>
      url.includes('/lost/')
        ? 'unknown'
        : chosen(url.includes('/work/') ? 'work' : 'own');
    try {
      const results = await readPullRequestsByRef([
        ref('acme', 'work', 1),
        ref('acme', 'blog', 1),
        ref('acme', 'lost', 1),
      ]);
      expect(results[0]?.pullRequest).toMatchObject({
        state: 'open',
        account: 'work',
      });
      expect(results[1]?.pullRequest).toMatchObject({
        state: 'open',
        account: 'own',
      });
      expect(results[2]).toMatchObject({ pullRequest: null, unread: 'failed' });
    } finally {
      accounts.of = () => NO_ACCOUNT;
    }
    const calls = ghCalls();
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatch(/^\/data\/work\|.*name=work/u);
    expect(calls[1]).toMatch(/^\/data\/own\|.*name=blog/u);
  });

  it('stops asking after two empty answers in a row, gives every ref the reason, and reads them all once gh answers again', async () => {
    installGhShim(
      `printf '%s\\n' "$*" >> "${argsLog}"
echo "API rate limit exceeded" >&2; exit 1`,
    );
    const refs = [1, 2, 3, 4, 5].map((at) => ref('acme', `repo-${at}`, 1));

    const results = await readPullRequestsByRef(refs);

    expect(ghCalls()).toHaveLength(2);
    expect(results.map((row) => row.unread)).toEqual(
      refs.map(() => 'rate-limit'),
    );

    writeFileSync(headJson, answer([ghRow(1, 'OPEN', '2026-01-01T00:00:00Z')]));
    installGhShim(recordingShim());
    const again = await readPullRequestsByRef(refs);
    expect(again.map((row) => row.pullRequest?.state)).toEqual(
      refs.map(() => 'open'),
    );
  });

  it('reads on past one empty answer, and as another account after the first fell silent', async () => {
    writeFileSync(headJson, answer([ghRow(1, 'OPEN', '2026-01-01T00:00:00Z')]));
    installGhShim(
      `case "$GH_CONFIG_DIR $*" in *silent*) exit 1 ;; esac\ncat "${headJson}"`,
    );
    accounts.of = (url) => chosen(url.includes('/work-') ? 'silent' : 'own');
    try {
      const results = await readPullRequestsByRef(
        [
          'first',
          'silent-1',
          'second',
          'silent-2',
          'third',
          'work-1',
          'work-2',
          'work-3',
        ].map((name) => ref('acme', name, 1)),
      );
      expect(
        results.map((row) => row.pullRequest?.state ?? row.unread),
      ).toEqual([
        'open',
        'failed',
        'open',
        'failed',
        'open',
        'failed',
        'failed',
        'failed',
      ]);
    } finally {
      accounts.of = () => NO_ACCOUNT;
    }
  });

  it('reads every other repository though a large one never answers', async () => {
    writeFileSync(headJson, answer([ghRow(1, 'OPEN', '2026-01-01T00:00:00Z')]));
    installGhShim(
      `printf '%s\\n' "$*" >> "${argsLog}"
case "$*" in *name=large*) exit 1 ;; esac
cat "${headJson}"`,
    );

    const results = await readPullRequestsByRef([
      ...Array.from({ length: 25 }, (_, at) => ref('acme', 'large', at + 1)),
      ref('acme', 'blog', 1),
      ref('acme', 'site', 1),
    ]);

    expect(
      results.slice(-3).map((row) => row.pullRequest?.state ?? row.unread),
    ).toEqual(['failed', 'open', 'open']);
    expect(ghCalls()).toHaveLength(5);
  });

  it('asks to sign in to the chosen account GitHub refuses the login of', async () => {
    installGhShim(
      `echo '{"message":"Bad credentials","status":"401"}'
echo "gh: Bad credentials (HTTP 401)" >&2; exit 1`,
    );
    accounts.of = () => chosen('work');
    try {
      const [result] = await readPullRequestsByRef([ref('acme', 'app', 1)]);
      expect(result).toMatchObject({
        pullRequest: null,
        access: { reason: 'signed-out', account: 'work' },
      });
    } finally {
      accounts.of = () => NO_ACCOUNT;
    }
  });

  it('gives a request GitHub left unanswered the newer reading asked for meanwhile', async () => {
    const go = join(binDir, 'go');
    writeFileSync(headJson, answer([ghRow(1, 'OPEN', '2026-01-01T00:00:00Z')]));
    installGhShim(
      `printf '%s\\n' "$*" >> "${argsLog}"
[ -e "${go}" ] && { cat "${headJson}"; exit; }
while [ ! -e "${go}" ]; do sleep 0.05; done
exit 1`,
    );
    const ask = () => readPullRequestsByRef([ref('acme', 'platform', 1)]);

    const desktop = ask();
    await vi.waitFor(() => expect(ghCalls()).toHaveLength(1));
    const phone = ask();
    writeFileSync(go, '');

    const [[first], [second]] = await Promise.all([desktop, phone]);
    expect(first?.pullRequest?.state).toBe('open');
    expect(second?.pullRequest?.state).toBe('open');
    expect(ghCalls()).toHaveLength(2);
  });

  it('asks twice for twenty requests at once, and one made after a merge reads it as merged', async () => {
    const go = join(binDir, 'go');
    writeFileSync(headJson, answer([ghRow(1, 'OPEN', '2026-01-01T00:00:00Z')]));
    installGhShim(
      `answer=$(cat "${headJson}")
printf '%s\\n' "$*" >> "${argsLog}"
while [ ! -e "${go}" ]; do sleep 0.05; done
printf '%s' "$answer"`,
    );
    const ask = () => readPullRequestsByRef([ref('acme', 'platform', 1)]);

    const first = ask();
    await vi.waitFor(() => expect(ghCalls()).toHaveLength(1));
    writeFileSync(
      headJson,
      answer([ghRow(1, 'MERGED', '2026-01-02T00:00:00Z')]),
    );
    const later = Promise.all(Array.from({ length: 19 }, ask));
    writeFileSync(go, '');

    expect((await first)[0]?.pullRequest?.state).toBe('open');
    expect((await later).map(([row]) => row?.pullRequest?.state)).toEqual(
      Array.from({ length: 19 }, () => 'merged'),
    );
    expect(ghCalls()).toHaveLength(2);
  });

  it('hands gh NONE of the agent CLIs’ credentials', async () => {
    // `gh pr list` / `gh pr view` are authenticated network calls, so by the
    // rule `probe-env.ts` states for the two agent CLIs this is exactly the
    // child that must not be carrying any one's token — and `gh` owns none
    // of them. Looped over every CLI's list rather than a hand-picked pair,
    // so the pin grows with them.
    for (const key of ALL_AGENT_ENV_KEYS) {
      vi.stubEnv(key, `secret-value-of-${key}`);
    }
    const envDump = join(binDir, 'env.dump');
    installGhShim(`env > "${envDump}"`);

    await readPullRequestsByRef([ref('acme', 'platform', 7)]);

    const childEnv = readFileSync(envDump, 'utf8');
    for (const key of ALL_AGENT_ENV_KEYS) {
      expect(childEnv).not.toContain(`secret-value-of-${key}`);
    }
    // A control, so the assertion above cannot pass merely because the child
    // received no environment at all.
    expect(childEnv).toContain('PATH=');
  });
});
