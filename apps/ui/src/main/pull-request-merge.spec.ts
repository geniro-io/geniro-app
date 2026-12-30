import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  DaemonHandle,
  PullRequestMergeFacts,
  PullRequestMergeRequest,
  PullRequestRef,
} from '../shared/contracts';
import { chosen, NO_ACCOUNT } from './__tests__/fake-code-accounts';
import type { AccountEnv, ResolvedAccount } from './code-account-env';
import { PullRequestMerger } from './pull-request-merge';
import type { CliResult } from './pull-requests';

const SHA = '4f21c9a0000000000000000000000000000000aa';
const NEWER = '9'.repeat(40);
const NOW = Date.parse('2026-12-25T12:00:00Z');
const LONG_AGO = '2026-12-25T10:00:00Z';

const GITHUB: PullRequestRef = {
  owner: 'atlas',
  repo: 'web',
  number: 482,
  url: 'https://github.com/atlas/web/pull/482',
};
const GITLAB: PullRequestRef = {
  owner: 'group/sub',
  repo: 'web',
  number: 7,
  url: 'https://git.example.com/group/sub/web/-/merge_requests/7',
  kind: 'gitlab',
  host: 'git.example.com',
  path: 'group/sub/web',
};

const handle: DaemonHandle = {
  host: '127.0.0.1',
  port: 47615,
  token: 'tok',
  version: '0.1.0',
  startedAt: '2026-12-25T10:00:00.000Z',
};

type Json = Record<string, unknown>;

const ok = (stdout: unknown): CliResult => ({
  stdout: typeof stdout === 'string' ? stdout : JSON.stringify(stdout),
  stderr: '',
});
const failed = (stderr: string, stdout = ''): CliResult => ({
  stdout,
  stderr,
  ended: 'failed',
});

function check(name: string, over: Json = {}): Json {
  return {
    __typename: 'CheckRun',
    databaseId: 1,
    name,
    status: 'COMPLETED',
    conclusion: 'SUCCESS',
    detailsUrl: null,
    isRequired: true,
    checkSuite: null,
    ...over,
  };
}

interface GithubState {
  row: Json;
  repository: Json;
  checks: Json[];
  /** The commit the checks are of, when it is not the head. */
  checkedSha?: string;
  rules: unknown;
  branch: unknown;
  protection: unknown;
  /** Whether the older protection waits for a deployment. */
  deployments: unknown;
  behindBy: number;
}

/** A pull request GitHub calls clean, and what each endpoint says of its branch. */
function githubState(): GithubState {
  return {
    row: {
      number: 482,
      title: 'Fix the retry key',
      state: 'OPEN',
      isDraft: false,
      headRefName: 'fix/key',
      headRefOid: SHA,
      baseRefName: 'main',
      isCrossRepository: false,
      headRepositoryOwner: { login: 'atlas' },
      author: { login: 'me' },
      url: GITHUB.url,
      updatedAt: LONG_AGO,
      mergeable: 'MERGEABLE',
      mergeStateStatus: 'CLEAN',
      reviewDecision: 'APPROVED',
      viewerCanMergeAsAdmin: false,
      isInMergeQueue: false,
      isMergeQueueEnabled: false,
      viewerDidAuthor: true,
      reviewThreads: { totalCount: 0, nodes: [] },
      latestOpinionatedReviews: {
        nodes: [{ state: 'APPROVED', author: { login: 'dana' } }],
      },
    },
    repository: {
      viewerPermission: 'WRITE',
      squashMergeAllowed: true,
      mergeCommitAllowed: true,
      rebaseMergeAllowed: true,
      viewerDefaultMergeMethod: 'MERGE',
    },
    checks: [check('unit'), check('lint')],
    rules: [],
    branch: { protected: false, protection: { enabled: false } },
    protection: null,
    deployments: false,
    behindBy: 0,
  };
}

/** The same, held only by a review nobody gave, which this account may skip. */
function reviewMissing(): GithubState {
  const state = githubState();
  Object.assign(state.row, {
    mergeStateStatus: 'BLOCKED',
    reviewDecision: 'REVIEW_REQUIRED',
    viewerCanMergeAsAdmin: true,
    latestOpinionatedReviews: { nodes: [] },
  });
  state.rules = [
    { type: 'deletion' },
    { type: 'non_fast_forward' },
    {
      type: 'pull_request',
      parameters: { allowed_merge_methods: ['merge', 'squash'] },
    },
    {
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: false,
        required_status_checks: [{ context: 'unit', integration_id: 1 }],
      },
    },
  ];
  return state;
}

function githubAnswer(state: GithubState, args: readonly string[]): CliResult {
  const [, endpoint = ''] = args;
  if (args.some((arg) => arg.includes('branchProtectionRule'))) {
    return ok({
      data: {
        repository: {
          ref: {
            branchProtectionRule: { requiresDeployments: state.deployments },
          },
        },
      },
    });
  }
  if (endpoint === 'graphql') {
    return ok({
      data: {
        repository: {
          ...state.repository,
          pullRequest: {
            ...state.row,
            commits: {
              nodes: [
                {
                  commit: {
                    oid: state.checkedSha ?? state.row.headRefOid,
                    statusCheckRollup: {
                      state: 'SUCCESS',
                      contexts: {
                        totalCount: state.checks.length,
                        nodes: state.checks,
                      },
                    },
                    checkSuites: { nodes: [] },
                  },
                },
              ],
            },
          },
        },
      },
    });
  }
  const answer = endpoint.includes('/rules/branches/')
    ? state.rules
    : endpoint.includes('/compare/')
      ? { behind_by: state.behindBy }
      : endpoint.endsWith('/protection')
        ? state.protection
        : state.branch;
  return answer === undefined
    ? failed('gh: Upgrade to GitHub Pro (HTTP 403)', '{"status":"403"}')
    : ok(answer);
}

interface GitlabState {
  row: Json;
  project: Json;
}

function gitlabState(): GitlabState {
  return {
    row: {
      iid: '7',
      title: 'Fix the retry key',
      state: 'opened',
      draft: false,
      webUrl: GITLAB.url,
      sourceBranch: 'fix/key',
      targetBranch: 'main',
      diffHeadSha: SHA,
      updatedAt: LONG_AGO,
      author: { username: 'me' },
      sourceProject: { fullPath: 'group/sub/web' },
      conflicts: false,
      detailedMergeStatus: 'MERGEABLE',
      userPermissions: { canMerge: true },
      headPipeline: { status: 'SUCCESS', warnings: false, jobs: { nodes: [] } },
      resolvableDiscussionsCount: 0,
      resolvedDiscussionsCount: 0,
      squashOnMerge: false,
      squashReadOnly: false,
      approvedBy: { nodes: [] },
    },
    project: { merge_method: 'merge', squash_option: 'default_off' },
  };
}

function gitlabAnswer(state: GitlabState, args: readonly string[]): CliResult {
  if (args[0] === 'auth') {
    return ok({
      hosts: [{ host: 'git.example.com', state: 'success', subfolder: '' }],
    });
  }
  return args.includes('graphql')
    ? ok({
        data: {
          currentUser: { username: 'me' },
          m0: { mergeRequest: state.row },
        },
      })
    : ok(state.project);
}

const posted = vi.fn<(url: string, body: unknown) => void>();

beforeEach(() => {
  Object.assign(account, { now: NO_ACCOUNT, used: [] });
  posted.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      posted(url, JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Whose account the daemon names, and the ones the calls were made as. */
const account: { now: ResolvedAccount; used: AccountEnv[] } = {
  now: NO_ACCOUNT,
  used: [],
};

function merger(
  answer: (args: readonly string[]) => CliResult,
  write: (args: readonly string[]) => CliResult = () => ok(''),
  lastMethod: 'rebase' | null = null,
) {
  const writes: string[][] = [];
  const onMerged = vi.fn();
  const rememberMethod = vi.fn();
  const waits: (() => void)[] = [];
  const instance = new PullRequestMerger({
    handle: () => handle,
    onMerged,
    lastMethod: () => lastMethod,
    rememberMethod,
    log: () => undefined,
    now: () => NOW,
    wait: () =>
      new Promise((resolve) => {
        waits.push(resolve);
      }),
    account: async () => account.now,
    cli: (_kind, env) => ({
      run: async (args) => {
        account.used.push(env);
        return answer(args);
      },
      write: async (args) => {
        account.used.push(env);
        writes.push([...args]);
        return write(args);
      },
    }),
  });
  return { instance, writes, onMerged, rememberMethod, waits };
}

const github = (
  state: GithubState,
  write?: (args: readonly string[]) => CliResult,
  lastMethod: 'rebase' | null = null,
) => merger((args) => githubAnswer(state, args), write, lastMethod);
const gitlab = (
  state: GitlabState,
  write?: (args: readonly string[]) => CliResult,
) => merger((args) => gitlabAnswer(state, args), write);

const pressed = (
  over: Partial<PullRequestMergeRequest> = {},
): PullRequestMergeRequest => ({
  ref: GITHUB,
  runId: 'run-1',
  account: null,
  headSha: SHA,
  base: 'main',
  choice: { method: 'squash' },
  skipReview: false,
  ...over,
});
const pressedGitlab = (
  over: Partial<PullRequestMergeRequest> = {},
): PullRequestMergeRequest =>
  pressed({ ref: GITLAB, choice: { squash: false }, ...over });

const lands = (state: GithubState) => (): CliResult => {
  state.row.state = 'MERGED';
  return ok('');
};
const landsOnGitlab = (state: GitlabState) => (): CliResult => {
  state.row.state = 'merged';
  return ok({ state: 'merged' });
};

async function facts(
  reading: ReturnType<PullRequestMerger['read']>,
): Promise<PullRequestMergeFacts> {
  const answer = await reading;
  if ('unavailable' in answer) {
    throw new Error(`not mergeable: ${answer.unavailable}`);
  }
  return answer;
}

describe('merging a pull request on GitHub', () => {
  it('merges the commit the dialog showed, without a way past any rule, and tells the thread and the cards', async () => {
    const state = githubState();
    const { instance, writes, onMerged, rememberMethod } = github(
      state,
      lands(state),
    );

    expect(await instance.merge(pressed())).toEqual({ status: 'merged' });

    expect(writes).toEqual([
      [
        'pr',
        'merge',
        '482',
        '-R',
        'atlas/web',
        '--squash',
        '--match-head-commit',
        SHA,
      ],
    ]);
    expect(onMerged).toHaveBeenCalledOnce();
    expect(rememberMethod).toHaveBeenCalledWith(
      'github:github.com/atlas/web',
      'squash',
    );
    await vi.waitFor(() =>
      expect(posted).toHaveBeenCalledWith(
        'http://127.0.0.1:47615/v1/pull-requests/follows/merged',
        {
          runId: 'run-1',
          url: GITHUB.url,
          how: 'squashed',
          base: 'main',
          skippedReview: false,
        },
      ),
    );
  });

  it('acts as the account of the project whose agent opened it, and not at all while the daemon does not say which', async () => {
    const state = githubState();
    account.now = chosen('work');
    const { instance, writes } = github(state, lands(state));
    const shown = (await facts(instance.read(GITHUB))).account;
    expect(shown).toBe('work');
    expect(await instance.merge(pressed({ account: shown }))).toEqual({
      status: 'merged',
    });
    expect(
      account.used.every((env) => env?.GH_CONFIG_DIR === '/data/work'),
    ).toBe(true);
    expect(writes).toHaveLength(1);

    account.now = 'unknown';
    const silent = github(githubState());
    expect(await silent.instance.read(GITHUB)).toHaveProperty('unavailable');
    expect(await silent.instance.merge(pressed())).toMatchObject({
      status: 'refused',
      reason: 'failed',
    });
    expect(silent.writes).toEqual([]);
  });

  it('sends nothing once the project uses another account than the dialog was read as', async () => {
    account.now = chosen('work');
    const { instance, writes } = github(githubState());
    const { account: shown } = await facts(instance.read(GITHUB));
    account.now = chosen('own');
    expect(await instance.merge(pressed({ account: shown }))).toMatchObject({
      status: 'refused',
      text: expect.stringContaining('own'),
    });
    expect(writes).toEqual([]);
  });

  it('sends nothing for a commit that is no longer the head', async () => {
    const state = githubState();
    state.row.headRefOid = NEWER;
    const { instance, writes } = github(state);

    expect(await instance.merge(pressed())).toMatchObject({
      status: 'refused',
      reason: 'head-changed',
    });
    expect(writes).toEqual([]);
  });

  it('sends nothing into another branch than the dialog named', async () => {
    const { instance, writes } = github(githubState());

    expect(
      await instance.merge(pressed({ base: 'feat/parent' })),
    ).toMatchObject({
      status: 'refused',
      text: 'its target branch changed, check it again',
    });
    expect(writes).toEqual([]);
  });

  it('gives a second press, from another device, the answer of the first', async () => {
    const state = githubState();
    const { instance, writes } = github(state, lands(state));

    expect(
      await Promise.all([instance.merge(pressed()), instance.merge(pressed())]),
    ).toEqual([{ status: 'merged' }, { status: 'merged' }]);
    expect(writes).toHaveLength(1);
  });

  it('sends nothing while the checks GitHub shows are of another commit', async () => {
    const state = githubState();
    state.checkedSha = NEWER;
    const { instance, writes } = github(state);

    expect(await instance.read(GITHUB)).toHaveProperty('unavailable');
    expect(await instance.merge(pressed())).toMatchObject({
      status: 'refused',
    });
    expect(writes).toEqual([]);
  });

  it('says a new commit arrived when GitHub finds one between the check and the merge', async () => {
    const { instance } = github(githubState(), () =>
      failed(
        'GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)\n',
      ),
    );

    expect(await instance.merge(pressed())).toMatchObject({
      status: 'refused',
      reason: 'head-changed',
    });
  });

  it('answers by what GitHub shows afterwards when the command itself failed after merging', async () => {
    const state = githubState();
    const { instance } = github(state, () => {
      state.row.state = 'MERGED';
      return failed('HTTP 502: Bad Gateway');
    });

    expect(await instance.merge(pressed())).toEqual({ status: 'merged' });
  });

  it('gives GitHub’s reason for a refusal, without gh’s advice to turn on auto-merge', async () => {
    const { instance, rememberMethod } = github(githubState(), () =>
      failed(
        'X Pull request atlas/web#482 is not mergeable: the base branch policy prohibits the merge.\nTo have the pull request merged after all the requirements have been met, add the `--auto` flag.\n',
      ),
    );

    expect(await instance.merge(pressed())).toEqual({
      status: 'refused',
      reason: 'failed',
      text: 'the base branch policy prohibits the merge',
    });
    expect(rememberMethod).not.toHaveBeenCalled();
  });

  it('calls a command that never answered unconfirmed, sends no second one meanwhile, and records the merge once it shows', async () => {
    const state = githubState();
    const { instance, writes, onMerged, waits } = github(state, () => ({
      stdout: '',
      stderr: '',
      ended: 'cut-off',
    }));

    expect(await instance.merge(pressed())).toEqual({ status: 'unknown' });
    expect(await instance.merge(pressed())).toMatchObject({
      status: 'unknown',
    });
    expect(await instance.read(GITHUB)).toHaveProperty('unavailable');
    expect(writes).toHaveLength(1);
    expect(onMerged).not.toHaveBeenCalled();

    state.row.state = 'MERGED';
    waits[0]?.();

    await vi.waitFor(() => expect(posted).toHaveBeenCalledOnce());
    expect(onMerged).toHaveBeenCalledOnce();
  });

  it.each([
    ['a draft', { isDraft: true }],
    ['a conflict', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }],
    ['a merge queue', { isMergeQueueEnabled: true }],
    ['a branch that must be updated', { mergeStateStatus: 'BEHIND' }],
    ['another rule', { mergeStateStatus: 'BLOCKED' }],
    ['no answer yet', { mergeStateStatus: 'UNKNOWN' }],
    ['a state this build does not know', { mergeStateStatus: 'NEW_STATE' }],
    ['requested changes', { reviewDecision: 'CHANGES_REQUESTED' }],
  ])('offers and sends no merge for %s', async (_name, row) => {
    const state = githubState();
    Object.assign(state.row, row);
    const { instance, writes } = github(state);

    expect(await instance.read(GITHUB)).toHaveProperty('unavailable');
    expect(await instance.merge(pressed())).toMatchObject({
      status: 'refused',
    });
    expect(writes).toEqual([]);
  });

  it('waits for CI that has not started right after a push, and merges once it had its chance', async () => {
    const state = githubState();
    state.checks = [];
    state.row.updatedAt = new Date(NOW - 60_000).toISOString();
    const { instance } = github(state);

    expect(await instance.read(GITHUB)).toEqual({
      unavailable: 'CI has not started on this commit yet.',
    });

    state.row.updatedAt = LONG_AGO;
    expect((await facts(instance.read(GITHUB))).checks).toBe('No CI ran');
  });

  it('offers the ways the repository and its rules allow, the last used one first', async () => {
    const state = githubState();
    expect(await facts(github(state).instance.read(GITHUB))).toMatchObject({
      methods: ['squash', 'merge', 'rebase'],
      method: 'merge',
      approvedBy: ['dana'],
      checks: 'All 2 checks passed',
    });

    state.rules = [
      {
        type: 'pull_request',
        parameters: { allowed_merge_methods: ['squash', 'rebase'] },
      },
    ];
    const { instance, writes } = github(state, undefined, 'rebase');
    expect(await facts(instance.read(GITHUB))).toMatchObject({
      methods: ['squash', 'rebase'],
      method: 'rebase',
    });
    expect(
      await instance.merge(pressed({ choice: { method: 'merge' } })),
    ).toMatchObject({ status: 'refused' });
    expect(writes).toEqual([]);
  });

  it('names the optional check that failed', async () => {
    const state = githubState();
    state.row.mergeStateStatus = 'UNSTABLE';
    state.checks = [
      check('unit'),
      check('Docs links', { conclusion: 'FAILURE', isRequired: false }),
    ];

    expect(await facts(github(state).instance.read(GITHUB))).toMatchObject({
      optionalFailed: true,
      checks: '1 check passed, 1 optional failed: Docs links',
    });
  });
});

describe('merging past a missing review', () => {
  it('uses the administrator’s right only from its own press', async () => {
    const state = reviewMissing();
    const { instance, writes } = github(state, lands(state));

    expect(await facts(instance.read(GITHUB))).toMatchObject({
      skipReview: true,
      methods: ['squash', 'merge'],
    });
    expect(await instance.merge(pressed())).toMatchObject({
      status: 'refused',
    });
    expect(writes).toEqual([]);

    expect(await instance.merge(pressed({ skipReview: true }))).toEqual({
      status: 'merged',
    });
    expect(writes[0]).toContain('--admin');
    await vi.waitFor(() =>
      expect(posted).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ skippedReview: true }),
      ),
    );
  });

  it('is not used on a review that came in after the dialog opened', async () => {
    const { instance, writes } = github(githubState());

    expect(await instance.merge(pressed({ skipReview: true }))).toMatchObject({
      status: 'refused',
    });
    expect(writes).toEqual([]);
  });

  const classic = (over: Json = {}): Partial<GithubState> => ({
    branch: { protected: true, protection: { enabled: true } },
    protection: {
      url: 'https://api.github.com/x',
      required_pull_request_reviews: { required_approving_review_count: 1 },
      required_status_checks: { strict: false, contexts: [], checks: [] },
      enforce_admins: { enabled: false },
      required_signatures: { enabled: false },
      allow_force_pushes: { enabled: true },
      ...over,
    },
  });

  it('is offered over the older branch protection that asks for a review and checks alone', async () => {
    const state = Object.assign(reviewMissing(), classic());

    expect(await facts(github(state).instance.read(GITHUB))).toMatchObject({
      skipReview: true,
    });
  });

  const rule = (type: string, parameters: Json = {}): unknown[] => [
    ...(reviewMissing().rules as unknown[]),
    { type, parameters },
  ];
  it.each<[string, Partial<GithubState>]>([
    ['the rules could not be read', { rules: undefined }],
    ['a rule this build does not know', { rules: rule('code_scanning') }],
    ['signed commits are required', { rules: rule('required_signatures') }],
    [
      'a required check is not on the commit',
      {
        rules: rule('required_status_checks', {
          strict_required_status_checks_policy: false,
          required_status_checks: [{ context: 'e2e' }],
        }),
      },
    ],
    [
      'the branch must be up to date and is behind',
      {
        rules: rule('required_status_checks', {
          strict_required_status_checks_policy: true,
          required_status_checks: [{ context: 'unit' }],
        }),
        behindBy: 3,
      },
    ],
    ['the branch could not be read', { branch: undefined }],
    [
      'the older protection could not be read',
      { ...classic(), protection: undefined },
    ],
    [
      'the older protection requires a check that is not on the commit',
      classic({
        required_status_checks: {
          strict: false,
          contexts: ['e2e'],
          checks: [{ context: 'e2e' }],
        },
      }),
    ],
    [
      'the older protection asks for more than a review and checks',
      classic({ required_linear_history: { enabled: true } }),
    ],
    [
      'the older protection waits for a deployment',
      { ...classic(), deployments: true },
    ],
    [
      'the older protection says nothing of deployments',
      { ...classic(), deployments: undefined },
    ],
    [
      'the older protection limits who may push',
      classic({ restrictions: { users: [], teams: [] } }),
    ],
  ])('is refused when %s, and nothing is sent', async (_name, over) => {
    const state = Object.assign(reviewMissing(), over);
    const { instance, writes } = github(state);

    expect(await instance.read(GITHUB)).toEqual({
      unavailable: 'Another rule on GitHub also blocks this merge.',
    });
    expect(await instance.merge(pressed({ skipReview: true }))).toMatchObject({
      status: 'refused',
      reason: 'blocked',
    });
    expect(writes).toEqual([]);
  });

  it.each<[string, (state: GithubState) => void]>([
    [
      'a review comment is still open',
      ({ row }) => {
        row.reviewThreads = { totalCount: 1, nodes: [{ isResolved: false }] };
      },
    ],
    [
      'a required check failed',
      ({ checks }) => {
        checks[0] = check('unit', { conclusion: 'FAILURE' });
      },
    ],
    [
      'the account may not skip it',
      ({ row }) => {
        row.viewerCanMergeAsAdmin = false;
      },
    ],
  ])('is not offered while %s', async (_name, change) => {
    const state = reviewMissing();
    change(state);
    const { instance, writes } = github(state);

    expect(await instance.read(GITHUB)).toHaveProperty('unavailable');
    await instance.merge(pressed({ skipReview: true }));
    expect(writes).toEqual([]);
  });
});

describe('merging a merge request on GitLab', () => {
  it('sends the commit to the merge request’s own server as a string, with nothing about squashing, trains or the branch', async () => {
    const digits = '1'.repeat(40);
    const state = gitlabState();
    state.row.diffHeadSha = digits;
    const { instance, writes } = gitlab(state, landsOnGitlab(state));

    expect(await instance.merge(pressedGitlab({ headSha: digits }))).toEqual({
      status: 'merged',
    });

    expect(writes).toEqual([
      [
        'api',
        '--hostname',
        'git.example.com',
        '--method',
        'PUT',
        'projects/group%2Fsub%2Fweb/merge_requests/7/merge',
        '-f',
        `sha=${digits}`,
      ],
    ]);
  });

  it('turns squashing on when asked, and shows one already set as locked', async () => {
    const state = gitlabState();
    const { instance, writes } = gitlab(state, landsOnGitlab(state));
    expect((await facts(instance.read(GITLAB))).project).toEqual({
      method: 'merge',
      squash: false,
      mayTurnSquashOn: true,
    });
    await instance.merge(pressedGitlab({ choice: { squash: true } }));
    expect(writes[0]?.slice(-2)).toEqual(['-F', 'squash=true']);

    const locked = gitlabState();
    locked.row.squashOnMerge = true;
    const second = gitlab(locked, landsOnGitlab(locked));
    expect((await facts(second.instance.read(GITLAB))).project).toEqual({
      method: 'merge',
      squash: true,
      mayTurnSquashOn: false,
    });
    await second.instance.merge(pressedGitlab({ choice: { squash: true } }));
    expect(second.writes).toHaveLength(1);
    expect(second.writes[0]?.join(' ')).not.toContain('squash');
  });

  it('sends nothing once the merge request squashes though the dialog said it would not', async () => {
    const state = gitlabState();
    state.row.squashOnMerge = true;
    const { instance, writes } = gitlab(state, landsOnGitlab(state));

    expect(await instance.merge(pressedGitlab())).toMatchObject({
      status: 'refused',
      reason: 'blocked',
    });
    expect(writes).toEqual([]);
  });

  it('never merges past a review', async () => {
    const run = vi.fn((args: readonly string[]) =>
      gitlabAnswer(gitlabState(), args),
    );
    const { instance, writes } = merger(run);

    expect(
      await instance.merge(pressedGitlab({ skipReview: true })),
    ).toMatchObject({ status: 'refused' });
    expect(run).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it.each<[string, Json, Json]>([
    ['a missing approval', { detailedMergeStatus: 'NOT_APPROVED' }, {}],
    ['merge trains', {}, { merge_trains_enabled: true }],
    ['project settings nobody could read', {}, { merge_method: undefined }],
    [
      'a failed pipeline the project does not require',
      { headPipeline: { status: 'FAILED', jobs: { nodes: [] } } },
      {},
    ],
    ['a status this build does not know', { detailedMergeStatus: 'NEW' }, {}],
    ['no right to merge', { userPermissions: { canMerge: false } }, {}],
  ])('offers and sends no merge for %s', async (_name, row, project) => {
    const state = gitlabState();
    Object.assign(state.row, row);
    Object.assign(state.project, project);
    const { instance, writes } = gitlab(state);

    expect(await instance.read(GITLAB)).toHaveProperty('unavailable');
    expect(await instance.merge(pressedGitlab())).toMatchObject({
      status: 'refused',
    });
    expect(writes).toEqual([]);
  });

  it.each([
    [
      401,
      '{"message":"401 Unauthorized"}',
      'no-access',
      'your account can’t merge this on GitLab',
    ],
    [
      409,
      '{"message":"SHA does not match HEAD of source branch: 0a2"}',
      'head-changed',
      expect.stringContaining('new commit'),
    ],
    [
      422,
      '{"message":"Branch cannot be merged"}',
      'failed',
      'Branch cannot be merged',
    ],
  ])('words a %i', async (code, body, reason, text) => {
    const { instance } = gitlab(gitlabState(), () =>
      failed(`glab: said no (HTTP ${code})`, body),
    );

    expect(await instance.merge(pressedGitlab())).toEqual({
      status: 'refused',
      reason,
      text,
    });
  });

  it('explains a 405 by what the merge request reads as afterwards', async () => {
    const state = gitlabState();
    const { instance } = gitlab(state, () => {
      Object.assign(state.row, {
        conflicts: true,
        detailedMergeStatus: 'CONFLICT',
      });
      return failed(
        'glab: 405 Method Not Allowed (HTTP 405)',
        '{"message":"405 Method Not Allowed"}',
      );
    });

    expect(await instance.merge(pressedGitlab())).toEqual({
      status: 'refused',
      reason: 'conflict',
      text: 'it conflicts with main',
    });
  });

  it('waits for a merge GitLab is still working on instead of calling it refused', async () => {
    const state = gitlabState();
    const { instance } = gitlab(state, () => {
      state.row.state = 'locked';
      return failed('glab: 405 Method Not Allowed (HTTP 405)');
    });

    expect(await instance.merge(pressedGitlab())).toEqual({
      status: 'unknown',
    });
  });
});
