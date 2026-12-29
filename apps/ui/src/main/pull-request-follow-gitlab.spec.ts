import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { PullRequestRef as ParsedRef } from '../shared/pull-request-ref';
import type { PullRequestReading } from './pull-request-follow-reader';
import type { CliResult, ProviderContext } from './pull-requests';
import { GITLAB_PROVIDER } from './pull-requests-gitlab';

type Row = Record<string, unknown>;

/** Live answers of gitlab.com, one merge request per state, sanitized. */
const RECORDED = JSON.parse(
  readFileSync(
    join(__dirname, '__tests__', 'gitlab-follow-answers.json'),
    'utf8',
  ),
) as Record<string, Row>;

const HOST = 'gitlab.example.com';

let projects = 0;

/** A project of its own per case: its settings are cached for ten minutes. */
function refOf(): ParsedRef {
  projects += 1;
  const path = `acme/follow-${projects}`;
  return {
    kind: 'gitlab',
    host: HOST,
    path,
    owner: 'acme',
    repo: `follow-${projects}`,
    number: 7,
    url: `https://${HOST}/${path}/-/merge_requests/7`,
  };
}

interface Answers {
  mergeRequest: Row;
  /** What `projects/:id` answers; absent or null is a refused read. */
  project?: Row | null;
}

function glab({ mergeRequest, project }: Answers): {
  context: ProviderContext;
  calls: string[];
} {
  const calls: string[] = [];
  const answer = (args: readonly string[]): unknown => {
    if (args[0] === 'auth') {
      return { hosts: [{ host: HOST, state: 'success', subfolder: '' }] };
    }
    const endpoint = args[3] ?? '';
    if (endpoint === 'graphql') {
      return args.some((arg) => arg.startsWith('p0='))
        ? {
            data: {
              currentUser: { username: 'ada' },
              m0: { mergeRequest },
            },
          }
        : {
            data: {
              currentUser: { username: 'ada' },
              project: { mergeRequest },
            },
          };
    }
    if (/^projects\/[^/]+$/u.test(endpoint)) {
      return project ?? { message: '403 Forbidden' };
    }
    return {};
  };
  return {
    calls,
    context: {
      run: (args): Promise<CliResult> => {
        calls.push(args.join(' '));
        return Promise.resolve({
          stdout: JSON.stringify(answer(args)),
          stderr: '',
        });
      },
    },
  };
}

async function reading(mergeRequest: Row): Promise<PullRequestReading> {
  const { context } = glab({ mergeRequest });
  const answer = await GITLAB_PROVIDER.readFollowed(refOf(), context, '');
  if (answer.reading === null) {
    throw new Error(answer.why);
  }
  return answer.reading;
}

const states = (read: PullRequestReading): string[] =>
  read.checks.list.map((check) => `${check.name}:${check.state}`).sort();

const recorded = (name: string, over: Row = {}): Row => ({
  ...RECORDED[name],
  ...over,
});

const pipeline = (name: string, over: Row): Row =>
  recorded(name, {
    headPipeline: { ...(RECORDED[name]?.headPipeline as Row), ...over },
  });

describe('when the checks of a merge request are finished (recorded answers)', () => {
  it.each([
    ['passed', true, false, ['lint:passed']],
    ['failed', true, false, ['lint:passed', 'unit:failed']],
    ['optional-failed', true, false, ['flaky:optional-failed', 'lint:passed']],
    ['manual', true, true, ['approve:waits']],
    ['manual-hides-failed', true, true, ['approve:waits', 'unit:failed']],
    ['running-after-failed', false, false, ['quick:failed', 'slow:running']],
    ['broken-ci', true, false, ['Pipeline:failed']],
    ['no-ci', true, false, []],
    ['skipped', true, false, []],
    ['canceled', true, false, ['quick:passed', 'slow:cancelled']],
  ])('%s', async (name, finished, waits, list) => {
    const read = await reading(recorded(name));

    expect(read.checks.finished).toBe(finished);
    expect(read.checks.waitsForPress).toBe(waits);
    expect(states(read)).toEqual(list);
    expect(read.checks.complete).toBe(true);
  });

  it('carries the commit, base, author and signed-in account, with no comment text', async () => {
    const read = await reading(recorded('failed'));

    expect(read).toMatchObject({
      host: 'gitlab',
      state: 'open',
      draft: false,
      author: 'ada',
      viewer: 'ada',
      base: 'main',
      headSha: RECORDED.failed?.diffHeadSha,
      conflict: false,
    });
    expect(read.checks.run).toBe('gid://gitlab/Ci::Pipeline/3247605228');
    expect(read.checks.list[0]).toMatchObject({
      required: true,
      url: `https://${HOST}/acme/web/-/jobs/19313593545`,
    });
  });

  it('links a broken .gitlab-ci.yml to its pipeline', async () => {
    const read = await reading(recorded('broken-ci'));

    expect(read.checks.list).toEqual([
      expect.objectContaining({
        url: `https://${HOST}/acme/web/-/pipelines/3247606120`,
        required: true,
      }),
    ]);
  });

  it('marks a draft, a conflict and an optional job', async () => {
    expect((await reading(recorded('draft'))).draft).toBe(true);
    expect((await reading(recorded('conflict'))).conflict).toBe(true);
    expect(
      (await reading(recorded('optional-failed'))).checks.list[0],
    ).toMatchObject({ required: false });
  });

  it('reads the merge request over REST once while GitLab has not looked for a conflict', async () => {
    const { context, calls } = glab({
      mergeRequest: recorded('manual-hides-failed'),
    });

    const answer = await GITLAB_PROVIDER.readFollowed(refOf(), context, '');

    expect(answer.reading?.conflict).toBeNull();
    expect(
      calls.filter((call) => call.includes('/merge_requests/7')),
    ).toHaveLength(1);
  });
});

describe('when the checks of a merge request are finished (from the documentation, not recorded)', () => {
  it('keeps a scheduled pipeline open until a job that had to pass failed', async () => {
    const failed = RECORDED.failed?.headPipeline as Row;
    const scheduled = await reading(
      pipeline('failed', { status: 'SCHEDULED' }),
    );
    const idle = await reading(
      pipeline('failed', {
        status: 'SCHEDULED',
        jobs: { pageInfo: { hasNextPage: false }, nodes: [] },
      }),
    );

    expect(failed).toBeDefined();
    expect(scheduled.checks.finished).toBe(true);
    expect(idle.checks.finished).toBe(false);
  });

  it.each(['CREATED', 'CANCELING', 'WAITING_FOR_RESOURCE', 'SOMETHING_NEW'])(
    'does not call a %s pipeline finished',
    async (status) => {
      expect(
        (await reading(pipeline('passed', { status }))).checks.finished,
      ).toBe(false);
    },
  );

  it('says the job list was cut short after ten pages', async () => {
    const read = await reading(
      pipeline('failed', {
        jobs: {
          pageInfo: { hasNextPage: true, endCursor: 'next' },
          nodes: [],
        },
      }),
    );

    expect(read.checks.complete).toBe(false);
  });
});

const PROJECT = { merge_method: 'merge' };

async function landing(
  mergeRequest: Row,
  project: Row | null = PROJECT,
): Promise<unknown> {
  const ref = refOf();
  const row = {
    iid: '7',
    title: 'Test',
    webUrl: ref.url,
    sourceBranch: 'feat',
    sourceProject: { fullPath: ref.path },
    ...mergeRequest,
  };
  const { context } = glab({ mergeRequest: row, project });
  const [answer] = await GITLAB_PROVIDER.read([ref], context);
  return answer?.pullRequest?.landing;
}

describe('what GitLab says about merging (recorded answers)', () => {
  it.each([
    ['passed', { checks: 'passed', rule: 'clear', conflict: false }],
    ['failed', { checks: 'failed', rule: 'clear' }],
    ['optional-failed', { checks: 'optional-failed', rule: 'clear' }],
    ['manual', { checks: 'waits-for-press', rule: 'clear' }],
    ['manual-hides-failed', { checks: 'failed', rule: 'unknown' }],
    ['running-after-failed', { checks: 'running' }],
    ['broken-ci', { checks: 'failed', rule: 'clear' }],
    ['no-ci', { checks: 'none', rule: 'clear' }],
    ['conflict', { checks: 'none', conflict: true, rule: 'clear' }],
    ['skipped', { checks: 'skipped', rule: 'clear' }],
    ['canceled', { checks: 'cancelled' }],
    ['draft', { checks: 'passed', rule: 'clear', review: 'none' }],
  ])('%s', async (name, expected) => {
    expect(await landing(recorded(name))).toMatchObject({
      mine: true,
      mayMerge: true,
      openThreads: 0,
      maySkipReview: false,
      ...expected,
    });
  });
});

describe('what GitLab says about merging (from the documentation, not recorded)', () => {
  it.each([
    ['NOT_APPROVED', { review: 'required', rule: 'clear' }],
    ['APPROVALS_SYNCING', { review: 'required', rule: 'clear' }],
    ['REQUESTED_CHANGES', { review: 'changes-requested', rule: 'clear' }],
    ['NEED_REBASE', { rule: 'behind' }],
    ['CHECKING', { rule: 'unknown', conflict: null }],
    ['PREPARING', { rule: 'unknown' }],
    ['CI_MUST_PASS', { rule: 'blocked' }],
    ['CI_STILL_RUNNING', { rule: 'blocked' }],
    ['DISCUSSIONS_NOT_RESOLVED', { rule: 'blocked' }],
    ['A_STATUS_FROM_THE_FUTURE', { rule: 'blocked' }],
  ])('%s', async (detailedMergeStatus, expected) => {
    expect(
      await landing(recorded('passed', { detailedMergeStatus })),
    ).toMatchObject(expected);
  });

  it('leaves a pipeline rule to the pipeline while it has not passed', async () => {
    expect(
      await landing(
        recorded('failed', { detailedMergeStatus: 'CI_MUST_PASS' }),
      ),
    ).toMatchObject({ checks: 'failed', rule: 'clear' });
  });

  it('merges through a train where the project has them on', async () => {
    expect(
      await landing(recorded('passed'), {
        ...PROJECT,
        merge_trains_enabled: true,
      }),
    ).toMatchObject({ rule: 'queue' });
  });

  it('does not say it can merge when the project settings cannot be read', async () => {
    expect(await landing(recorded('passed'), null)).toMatchObject({
      rule: 'unknown',
    });
  });

  it('tells an account that may not merge, and counts open threads', async () => {
    expect(
      await landing(
        recorded('passed', {
          userPermissions: { canMerge: false },
          resolvableDiscussionsCount: 5,
          resolvedDiscussionsCount: 2,
        }),
      ),
    ).toMatchObject({ mayMerge: false, openThreads: 3 });
  });
});

describe('a GitLab that refuses some of the fields', () => {
  async function refusing(fieldName: string): Promise<{
    checks: unknown;
    added: unknown;
    landing: unknown;
    queries: string[];
  }> {
    const ref = refOf();
    const calls: string[] = [];
    const context: ProviderContext = {
      run: (args) => {
        calls.push(args.join(' '));
        const query = args.join(' ');
        const body =
          args[0] === 'auth'
            ? { hosts: [{ host: HOST, state: 'success', subfolder: '' }] }
            : args[3] !== 'graphql'
              ? PROJECT
              : query.includes(fieldName)
                ? {
                    errors: [
                      {
                        message: 'no such field',
                        extensions: { code: 'undefinedField', fieldName },
                      },
                    ],
                  }
                : {
                    data: {
                      m0: {
                        mergeRequest: {
                          ...RECORDED.passed,
                          iid: '7',
                          title: 'Test',
                          webUrl: ref.url,
                          sourceBranch: 'feat',
                          headPipeline: { status: 'SUCCESS' },
                          diffStatsSummary: {
                            additions: 4,
                            deletions: 1,
                            fileCount: 2,
                          },
                          ...(query.includes('detailedMergeStatus')
                            ? {}
                            : { detailedMergeStatus: undefined }),
                          ...(query.includes('resolvableDiscussionsCount')
                            ? {}
                            : {
                                resolvableDiscussionsCount: undefined,
                                resolvedDiscussionsCount: undefined,
                              }),
                        },
                      },
                    },
                  };
        return Promise.resolve({ stdout: JSON.stringify(body), stderr: '' });
      },
    };
    const [answer] = await GITLAB_PROVIDER.read([ref], context);
    return {
      checks: answer?.pullRequest?.checks,
      added: answer?.pullRequest?.added,
      landing: answer?.pullRequest?.landing,
      queries: calls.filter((call) => call.includes(' graphql ')),
    };
  }

  it('keeps CI and size when the landing fields are refused', async () => {
    const read = await refusing('detailedMergeStatus');

    expect(read).toMatchObject({
      checks: 'passing',
      added: 4,
      landing: null,
    });
    expect(read.queries).toHaveLength(2);
  });

  it('keeps landing when only the discussion counts are refused', async () => {
    const read = await refusing('resolvableDiscussionsCount');

    expect(read.landing).toMatchObject({
      checks: 'passed',
      openThreads: null,
    });
    expect(read.queries).toHaveLength(2);
  });
});
