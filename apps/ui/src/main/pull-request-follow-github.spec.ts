import { describe, expect, it } from 'vitest';

import type { PullRequestRef } from '../shared/pull-request-ref';
import type { PullRequestReading } from './pull-request-follow-reader';
import type { CliResult, ProviderContext } from './pull-requests';
import { GITHUB_PROVIDER } from './pull-requests-github';

type Row = Record<string, unknown>;

const ref: PullRequestRef = {
  kind: 'github',
  host: 'github.com',
  path: 'acme/web',
  owner: 'acme',
  repo: 'web',
  number: 5,
  url: 'https://github.com/acme/web/pull/5',
};

const SHA = 'a'.repeat(40);

const run = (name: string, conclusion: string | null, over: Row = {}): Row => ({
  __typename: 'CheckRun',
  databaseId: Number(over.databaseId ?? name.length * 1000 + 1),
  name,
  status: conclusion === null ? 'IN_PROGRESS' : 'COMPLETED',
  conclusion,
  detailsUrl: `https://github.com/acme/web/runs/${name}`,
  isRequired: false,
  ...over,
});

const workflow = (runId: number): Row => ({
  checkSuite: {
    workflowRun: {
      databaseId: runId,
      event: 'pull_request',
      workflow: { name: 'CI' },
    },
  },
});

const suite = (status: string, withRun = true, over: Row = {}): Row => ({
  status,
  conclusion: null,
  workflowRun: withRun ? { databaseId: 1 } : null,
  ...over,
});

interface Page {
  contexts?: Row[];
  suites?: Row[];
  more?: boolean;
  oid?: string;
}

function answer(page: Page, pull: Row = {}): Row {
  const paged = (nodes: Row[] | undefined, more: boolean): Row => ({
    pageInfo: { hasNextPage: more, endCursor: 'c' },
    nodes: nodes ?? [],
  });
  return {
    data: {
      viewer: { login: 'ada' },
      repository: {
        pullRequest: {
          state: 'OPEN',
          isDraft: false,
          createdAt: '2026-12-25T10:00:00Z',
          updatedAt: '2026-12-25T11:00:00Z',
          headRefOid: page.oid ?? SHA,
          baseRefName: 'main',
          mergeable: 'MERGEABLE',
          author: { login: 'ada' },
          commits: {
            nodes: [
              {
                commit: {
                  oid: page.oid ?? SHA,
                  statusCheckRollup: {
                    contexts: paged(page.contexts, page.more ?? false),
                  },
                  checkSuites: paged(page.suites, false),
                },
              },
            ],
          },
          ...pull,
        },
      },
    },
  };
}

function gh(answers: (Row | CliResult)[]): {
  context: ProviderContext;
  calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    context: {
      run: (args) => {
        calls.push(args.join(' '));
        const next = answers[Math.min(calls.length, answers.length) - 1]!;
        return Promise.resolve(
          'stdout' in next
            ? (next as CliResult)
            : { stdout: JSON.stringify(next), stderr: '' },
        );
      },
    },
  };
}

async function reading(...pages: Row[]): Promise<PullRequestReading> {
  const { context } = gh(pages);
  const read = await GITHUB_PROVIDER.readFollowed(ref, context, '');
  if (read.reading === null) {
    throw new Error(read.why);
  }
  return read.reading;
}

const stateOf = (read: PullRequestReading): string[] =>
  read.checks.list.map((check) => `${check.name}:${check.state}`);

describe('the followed reading of a pull request', () => {
  it('does not wait on the suite of an app nothing runs under', async () => {
    const read = await reading(
      answer({
        contexts: [run('lint', 'SUCCESS')],
        suites: [suite('QUEUED', false), suite('COMPLETED')],
      }),
    );

    expect(read.checks.finished).toBe(true);
  });

  it('waits on a suite whose workflow has not finished', async () => {
    const read = await reading(
      answer({
        contexts: [run('lint', 'SUCCESS')],
        suites: [suite('IN_PROGRESS')],
      }),
    );

    expect(read.checks.finished).toBe(false);
  });

  it('separates a required failure from an optional one, and never calls a skipped check passed', async () => {
    const read = await reading(
      answer({
        contexts: [
          run('unit', 'FAILURE', { isRequired: true }),
          run('style', 'TIMED_OUT'),
          run('docs', 'SKIPPED'),
          run('notes', 'NEUTRAL'),
          run('old', 'STALE'),
          run('gate', 'ACTION_REQUIRED'),
          run('e2e', 'CANCELLED'),
          {
            __typename: 'StatusContext',
            id: 'SC_1',
            context: 'deploy',
            state: 'ERROR',
            targetUrl: 'http://insecure.example.com',
            isRequired: true,
          },
        ],
      }),
    );

    expect(stateOf(read)).toEqual([
      'unit:failed',
      'style:optional-failed',
      'docs:skipped',
      'notes:skipped',
      'old:skipped',
      'gate:waits',
      'e2e:cancelled',
      'deploy:failed',
    ]);
    expect(read.checks).toMatchObject({
      finished: true,
      waitsForPress: true,
      cancelled: true,
    });
    expect(read.checks.list.at(-1)).toMatchObject({ id: 'SC_1', url: null });
  });

  it('waits for approval when a whole workflow needs it', async () => {
    const read = await reading(
      answer({
        suites: [suite('COMPLETED', true, { conclusion: 'ACTION_REQUIRED' })],
      }),
    );

    expect(read.checks.waitsForPress).toBe(true);
  });

  it.each([
    ['a status it does not know', { status: 'NEW_STATE', conclusion: null }],
    ['a conclusion it does not know', { conclusion: 'NEW_VERDICT' }],
  ])('never calls %s finished', async (_, over) => {
    const read = await reading(
      answer({ contexts: [run('new', 'SUCCESS', over)] }),
    );

    expect(stateOf(read)).toEqual(['new:running']);
    expect(read.checks.finished).toBe(false);
  });

  it('joins the pages of a long check list', async () => {
    const read = await reading(
      answer({ contexts: [run('one', 'SUCCESS')], more: true }),
      answer({ contexts: [run('two', 'FAILURE')] }),
    );

    expect(stateOf(read)).toEqual(['one:passed', 'two:optional-failed']);
    expect(read.checks.complete).toBe(true);
  });

  it('says the check list was cut short after ten pages', async () => {
    const read = await reading(
      answer({ contexts: [run('one', 'SUCCESS')], more: true }),
    );

    expect(read.checks.complete).toBe(false);
  });

  it('never calls a commit without checks whole when GitHub refused to list them', async () => {
    const read = await reading({
      ...answer({}),
      errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible' }],
    });

    expect(read.checks.complete).toBe(false);
  });

  it('gives up on a commit that changed between two pages', async () => {
    const { context } = gh([
      answer({ contexts: [run('one', 'SUCCESS')], more: true }),
      answer({ oid: 'b'.repeat(40) }),
    ]);

    expect(await GITHUB_PROVIDER.readFollowed(ref, context, '')).toMatchObject({
      reading: null,
      failure: 'pull-request',
    });
  });

  it('drops a cancelled run that a newer run of the same workflow replaced, and keeps the matrix of one run', async () => {
    const read = await reading(
      answer({
        contexts: [
          run('CI Pass', 'CANCELLED', { databaseId: 1, ...workflow(10) }),
          run('CI Pass', 'SUCCESS', { databaseId: 2, ...workflow(11) }),
          run('matrix', 'SUCCESS', { databaseId: 3, ...workflow(11) }),
          run('matrix', 'FAILURE', { databaseId: 4, ...workflow(11) }),
        ],
      }),
    );

    expect(stateOf(read)).toEqual([
      'CI Pass:passed',
      'matrix:passed',
      'matrix:optional-failed',
    ]);
    expect(read.checks.cancelled).toBe(false);
  });

  it.each([
    [
      'a signed-out gh',
      { stdout: '', stderr: 'To get started, run: gh auth login' },
      'unavailable',
    ],
    [
      'a spent budget',
      {
        stdout: JSON.stringify({
          errors: [
            { type: 'RATE_LIMITED', message: 'API rate limit exceeded' },
          ],
        }),
        stderr: '',
      },
      'rate-limit',
    ],
    ['no answer at all', { stdout: '', stderr: '' }, 'host'],
    [
      'a pull request that is gone',
      {
        stdout: JSON.stringify({
          data: { repository: { pullRequest: null } },
        }),
        stderr: '',
      },
      'pull-request',
    ],
  ])('says why it could not read over %s', async (_, result, failure) => {
    const { context } = gh([result]);

    expect(await GITHUB_PROVIDER.readFollowed(ref, context, '')).toMatchObject({
      reading: null,
      failure,
    });
  });
});

interface Landing extends Row {
  checks?: Row[];
  suites?: Row[];
}

function row({ checks, suites, ...over }: Landing = {}): Row {
  return {
    number: 5,
    title: 'Change',
    state: 'OPEN',
    isDraft: false,
    headRefName: 'fix',
    headRefOid: SHA,
    baseRefName: 'main',
    isCrossRepository: false,
    headRepositoryOwner: { login: 'acme' },
    author: { login: 'ada' },
    url: ref.url,
    updatedAt: '2026-12-25T11:00:00Z',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'CLEAN',
    reviewDecision: null,
    viewerCanMergeAsAdmin: false,
    isInMergeQueue: false,
    isMergeQueueEnabled: false,
    viewerDidAuthor: true,
    reviewThreads: { totalCount: 0, nodes: [] },
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              state: 'SUCCESS',
              contexts: {
                totalCount: (checks ?? []).length,
                nodes: checks ?? [],
              },
            },
            checkSuites: { nodes: suites ?? [] },
          },
        },
      ],
    },
    ...over,
  };
}

const pulls = (entry: Row, permission = 'ADMIN'): Row => ({
  data: { repository: { viewerPermission: permission, p5: entry } },
});

async function landing(over: Landing, permission?: string): Promise<unknown> {
  const { context } = gh([pulls(row(over), permission)]);
  const [result] = await GITHUB_PROVIDER.read([ref], context);
  return result?.pullRequest?.landing;
}

const PASSED = run('unit', 'SUCCESS', { isRequired: true });

/** A review is missing and this account may merge past it. */
const SKIPPABLE: Landing = {
  mergeStateStatus: 'BLOCKED',
  reviewDecision: 'REVIEW_REQUIRED',
  viewerCanMergeAsAdmin: true,
  checks: [PASSED],
};

describe('what stands between a pull request and its merge', () => {
  it('reads a clean one', async () => {
    expect(await landing({ checks: [PASSED] })).toEqual({
      checks: 'passed',
      conflict: false,
      review: 'none',
      rule: 'clear',
      mine: true,
      openThreads: 0,
      mayMerge: true,
      maySkipReview: false,
    });
  });

  it.each([
    [
      'a required failure',
      { checks: [run('u', 'FAILURE', { isRequired: true })] },
      { checks: 'failed' },
    ],
    [
      'an optional failure',
      { checks: [run('s', 'FAILURE')] },
      { checks: 'optional-failed' },
    ],
    [
      'an optional cancel',
      { checks: [run('s', 'CANCELLED')] },
      { checks: 'optional-failed' },
    ],
    [
      'a required cancel',
      { checks: [run('s', 'CANCELLED', { isRequired: true })] },
      { checks: 'cancelled' },
    ],
    [
      'a check waiting for approval',
      { checks: [run('s', 'ACTION_REQUIRED')] },
      { checks: 'waits-for-press' },
    ],
    [
      'a running check beside a failed one',
      { checks: [run('a', null), run('bb', 'FAILURE')] },
      { checks: 'running' },
    ],
    ['no checks at all', {}, { checks: 'none' }],
    [
      'a queued app suite without a run',
      { suites: [suite('QUEUED', false)] },
      { checks: 'none' },
    ],
    [
      'a workflow still queued',
      { suites: [suite('QUEUED')] },
      { checks: 'running' },
    ],
    [
      'only skipped checks',
      { checks: [run('d', 'SKIPPED')] },
      { checks: 'skipped' },
    ],
    [
      'a branch that must be updated',
      { mergeStateStatus: 'BEHIND' },
      { rule: 'behind' },
    ],
    [
      'a merge queue',
      { isMergeQueueEnabled: true, mergeStateStatus: 'BLOCKED' },
      { rule: 'queue' },
    ],
    [
      'a verdict GitHub has not reached',
      { mergeStateStatus: 'UNKNOWN', mergeable: 'UNKNOWN' },
      { rule: 'unknown', conflict: null },
    ],
    [
      'a rule nothing else explains',
      { mergeStateStatus: 'BLOCKED' },
      { rule: 'blocked' },
    ],
    [
      'a conflict',
      { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' },
      { conflict: true, rule: 'clear' },
    ],
    [
      'changes requested',
      { mergeStateStatus: 'BLOCKED', reviewDecision: 'CHANGES_REQUESTED' },
      { review: 'changes-requested', rule: 'clear' },
    ],
    [
      'threads past the hundred it lists',
      { reviewThreads: { totalCount: 101, nodes: [] } },
      { openThreads: null },
    ],
  ])('tells %s', async (_, over, expected) => {
    expect(await landing(over as Landing)).toMatchObject(expected);
  });

  it('does not let an account without write access merge', async () => {
    expect(await landing({}, 'TRIAGE')).toMatchObject({ mayMerge: false });
  });

  it('offers to merge past a missing review', async () => {
    expect(await landing(SKIPPABLE)).toMatchObject({
      review: 'required',
      rule: 'clear',
      maySkipReview: true,
    });
  });

  it.each([
    [
      'a required check failed',
      { checks: [run('unit', 'FAILURE', { isRequired: true })] },
    ],
    ['a check still runs', { suites: [suite('IN_PROGRESS')] }],
    ['the branch conflicts', { mergeable: 'CONFLICTING' }],
    [
      'a thread is open',
      { reviewThreads: { totalCount: 1, nodes: [{ isResolved: false }] } },
    ],
    ['the merge is queued', { isMergeQueueEnabled: true }],
    ['it is a draft', { isDraft: true }],
    ['changes were requested', { reviewDecision: 'CHANGES_REQUESTED' }],
    ['the account is no admin', { viewerCanMergeAsAdmin: false }],
  ])('does not offer it while %s', async (_, over) => {
    expect(await landing({ ...SKIPPABLE, ...(over as Landing) })).toMatchObject(
      { maySkipReview: false },
    );
  });

  it('keeps CI and size where GitHub refuses the landing fields', async () => {
    const plain = row({ checks: [run('unit', 'FAILURE')] });
    delete plain.mergeStateStatus;
    const { context, calls } = gh([
      {
        errors: [
          {
            message: "Field 'mergeStateStatus' doesn't exist",
            extensions: { code: 'undefinedField' },
          },
        ],
      },
      pulls(plain),
    ]);

    const [result] = await GITHUB_PROVIDER.read([ref], context);

    expect(calls).toHaveLength(2);
    expect(calls[1]).not.toContain('mergeStateStatus');
    expect(result?.pullRequest).toMatchObject({
      checks: 'failing',
      landing: null,
    });
  });

  it('draws no landing for a merged pull request', async () => {
    expect(await landing({ state: 'MERGED' })).toBeNull();
  });
});
