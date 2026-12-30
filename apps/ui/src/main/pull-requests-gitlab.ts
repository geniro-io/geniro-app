import type {
  GitChange,
  GitChangeStatus,
  PullRequestAccess,
  PullRequestChecks,
  PullRequestInfo,
  PullRequestLanding,
} from '../shared/contracts';
import type { PullRequestRef } from '../shared/pull-request-ref';
import { boundedDiff, countDiffLines } from './git-changes';
import {
  collectCommits,
  COMMITS_PER_PAGE,
  COMMITS_UNREAD,
  gitlabCommit,
  type ProviderCommits,
} from './pull-request-commits';
import { numberOrNull, objectOf, timeOrUndefined } from './pull-request-fields';
import {
  collectFiles,
  failureSentence,
  FILES_PER_PAGE,
  parseJson,
  readSideBySide,
} from './pull-request-files';
import { readGitlabFollowed } from './pull-request-follow-gitlab';
import {
  apiPath,
  gitlabConflict,
  gitlabLandingChecks,
  gitlabUnchecked,
  MERGE_REQUEST_STATES,
  startMergeCheck,
} from './pull-request-gitlab-checks';
import type {
  ProviderAnswer,
  ProviderChanges,
  ProviderContext,
  PullRequestProvider,
} from './pull-requests';

/**
 * GitLab refuses a whole query whose complexity passes this for a signed-in user
 * (`AUTHENTICATED_MAX_COMPLEXITY` in its `gitlab_schema.rb`); glab always asks signed in.
 */
const COMPLEXITY_LIMIT = 250;

export interface FieldSet {
  selection: string;
  /** What one alias selecting these adds to a query's complexity, measured on gitlab.com; a changed selection is measured again. */
  complexity: number;
  /** The names a server refuses these fields by. */
  fields: readonly string[];
  /** What the set asks once per query rather than once per merge request. */
  root?: string;
}

/** What the query itself costs beside its aliases. */
const QUERY_COMPLEXITY = 5;

const MERGE_REQUEST_FIELDS: FieldSet = {
  selection:
    'iid title state draft webUrl sourceBranch targetBranch diffHeadSha updatedAt mergedAt closedAt author { username } sourceProject { fullPath }',
  complexity: 26,
  fields: [],
};

/** Selected apart because an older GitLab lacks them; their absence costs size and checks alone. */
const OPTIONAL_FIELDS: FieldSet = {
  selection:
    'headPipeline { status } diffStatsSummary { additions deletions fileCount }',
  complexity: 7,
  fields: ['headPipeline', 'diffStatsSummary'],
};

/** What `landing` reads. The failed jobs of a pipeline show what `MANUAL` hides. */
const LANDING_FIELDS: FieldSet = {
  selection:
    'conflicts detailedMergeStatus userPermissions { canMerge } headPipeline { id status warnings jobs(statuses: [FAILED], retried: false, first: 20) { nodes { status allowFailure } } }',
  complexity: 14,
  fields: [
    'headPipeline',
    'conflicts',
    'detailedMergeStatus',
    'userPermissions',
    'canMerge',
    'warnings',
    'jobs',
    'allowFailure',
    'currentUser',
  ],
  root: 'currentUser { username }',
};

const DISCUSSION_FIELDS: FieldSet = {
  selection: 'resolvableDiscussionsCount resolvedDiscussionsCount',
  complexity: 2,
  fields: ['resolvableDiscussionsCount', 'resolvedDiscussionsCount'],
};

const EXTRA_FIELDS = [OPTIONAL_FIELDS, LANDING_FIELDS, DISCUSSION_FIELDS];

const MERGE_REQUESTS_PER_QUERY = Math.floor(
  (COMPLEXITY_LIMIT - QUERY_COMPLEXITY) /
    [MERGE_REQUEST_FIELDS, ...EXTRA_FIELDS].reduce(
      (sum, set) => sum + set.complexity,
      0,
    ),
);

const CHECK_STATES: Record<string, PullRequestChecks> = {
  SUCCESS: 'passing',
  RUNNING: 'running',
  PENDING: 'running',
  CREATED: 'running',
  PREPARING: 'running',
  WAITING_FOR_RESOURCE: 'running',
  WAITING_FOR_CALLBACK: 'running',
  SCHEDULED: 'running',
  FAILED: 'failing',
};

/** What `glab` says when no host is signed in at all, in place of the JSON. */
const NO_LOGIN = /glab auth login/i;

/** Why `glab` failed on a host, when the login is the reason rather than the way to the server. */
const LOGIN_REFUSED = /\b401\b|no token/iu;

interface HostLogin {
  state: string;
  error: string;
  subfolder: string;
}

/**
 * Which hosts `glab` is signed in to, from `glab auth status --output json`,
 * or null when the answer is not that JSON — a `glab` too old to print it.
 * Read from stdout whatever the exit code: `glab` exits non-zero when any one
 * host is signed out.
 */
function parseAuthStatus(stdout: string): Map<string, HostLogin> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  const hosts = objectOf(parsed)?.hosts;
  if (!Array.isArray(hosts)) {
    return null;
  }
  const logins = new Map<string, HostLogin>();
  for (const entry of hosts) {
    const row = objectOf(entry);
    if (row === null || typeof row.host !== 'string') {
      continue;
    }
    logins.set(row.host.toLowerCase(), {
      state: typeof row.state === 'string' ? row.state : '',
      error: typeof row.error === 'string' ? row.error : '',
      subfolder:
        typeof row.subfolder === 'string'
          ? row.subfolder.replace(/^\/+|\/+$/gu, '').toLowerCase()
          : '',
    });
  }
  return logins;
}

function namespaceOf(path: string): string | null {
  const cut = path.lastIndexOf('/');
  return cut > 0 ? path.slice(0, cut) : null;
}

function readMergeRequestRow(
  entry: unknown,
  projectPath: string,
): PullRequestInfo | null {
  const row = objectOf(entry);
  if (row === null) {
    return null;
  }
  const state =
    typeof row.state === 'string' &&
    Object.hasOwn(MERGE_REQUEST_STATES, row.state)
      ? MERGE_REQUEST_STATES[row.state]
      : undefined;
  const number = Number(row.iid);
  const author = objectOf(row.author)?.username;
  if (
    !Number.isSafeInteger(number) ||
    number <= 0 ||
    typeof row.title !== 'string' ||
    state === undefined ||
    typeof row.draft !== 'boolean' ||
    typeof row.sourceBranch !== 'string' ||
    typeof row.webUrl !== 'string' ||
    !row.webUrl.startsWith('https://') ||
    typeof row.updatedAt !== 'string' ||
    typeof author !== 'string'
  ) {
    return null;
  }
  const sourcePath = objectOf(row.sourceProject)?.fullPath;
  const mergedAt =
    state === 'merged' ? timeOrUndefined(row.mergedAt) : undefined;
  const closedAt =
    state === 'closed' ? timeOrUndefined(row.closedAt) : undefined;
  const stats = objectOf(row.diffStatsSummary);
  const pipeline = objectOf(row.headPipeline)?.status;
  const checks =
    typeof pipeline === 'string' && Object.hasOwn(CHECK_STATES, pipeline)
      ? (CHECK_STATES[pipeline] ?? null)
      : null;
  return {
    number,
    title: row.title,
    state,
    isDraft: row.draft,
    headRefName: row.sourceBranch,
    isCrossRepository:
      typeof sourcePath !== 'string' ||
      sourcePath.toLowerCase() !== projectPath.toLowerCase(),
    headRepositoryOwner:
      typeof sourcePath === 'string' ? namespaceOf(sourcePath) : null,
    author,
    url: row.webUrl,
    updatedAt: row.updatedAt,
    ...(mergedAt === undefined ? {} : { mergedAt }),
    ...(closedAt === undefined ? {} : { closedAt }),
    added: numberOrNull(stats?.additions),
    removed: numberOrNull(stats?.deletions),
    changedFiles: numberOrNull(stats?.fileCount),
    checks,
    ...(typeof row.targetBranch === 'string'
      ? { baseRefName: row.targetBranch }
      : {}),
    ...(typeof row.diffHeadSha === 'string'
      ? { headRefOid: row.diffHeadSha }
      : {}),
  };
}

interface QueryTarget {
  path: string;
  number: number;
}

/** Paths and iids ride as variables, never in the query text, so nothing an agent wrote is ever parsed as GraphQL. */
function mergeRequestsQuery(count: number, extra: readonly FieldSet[]): string {
  const selection = [MERGE_REQUEST_FIELDS, ...extra]
    .map((set) => set.selection)
    .join(' ');
  const root = extra
    .flatMap((set) => (set.root === undefined ? [] : [`${set.root} `]))
    .join('');
  const declared = Array.from(
    { length: count },
    (_, at) => `$p${at}: ID!, $i${at}: String!`,
  ).join(', ');
  const aliases = Array.from(
    { length: count },
    (_, at) =>
      `m${at}: project(fullPath: $p${at}) { mergeRequest(iid: $i${at}) { ${selection} } }`,
  ).join(' ');
  return `query(${declared}) { ${root}${aliases} }`;
}

/** `extra` without every set naming a refused field, or without its last one when the server names none. */
function withoutRefused(
  stdout: string,
  extra: readonly FieldSet[],
): readonly FieldSet[] {
  const errors = objectOf(parseJson(stdout))?.errors;
  const named = new Set(
    (Array.isArray(errors) ? (errors as unknown[]) : []).flatMap((error) => {
      const extensions = objectOf(objectOf(error)?.extensions);
      return [extensions?.fieldName, extensions?.name].filter(
        (name) => typeof name === 'string',
      );
    }),
  );
  const kept = extra.filter(
    (set) => !set.fields.some((field) => named.has(field)),
  );
  return kept.length < extra.length ? kept : extra.slice(0, -1);
}

type Answer =
  | {
      data: Record<string, unknown>;
      /** The aliases an error names, or every alias for an error that names none. */
      errored: ReadonlySet<string> | 'all';
    }
  | 'failed'
  | 'no-data';

function readAnswer(stdout: string): Answer {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return 'failed';
  }
  const body = objectOf(parsed);
  const data = objectOf(body?.data);
  const errors: unknown[] = Array.isArray(body?.errors) ? body.errors : [];
  if (data === null) {
    return errors.length > 0 ? 'no-data' : 'failed';
  }
  const errored = new Set<string>();
  for (const error of errors) {
    const path: unknown = objectOf(error)?.path;
    const alias: unknown = Array.isArray(path)
      ? (path as unknown[])[0]
      : undefined;
    if (typeof alias !== 'string') {
      return { data, errored: 'all' };
    }
    errored.add(alias);
  }
  return { data, errored };
}

const PROJECT_METHODS = ['merge', 'rebase_merge', 'ff'] as const;

/** How a project merges; null when GitLab did not say. */
export interface ProjectMerge {
  trains: boolean;
  method: (typeof PROJECT_METHODS)[number];
  squash: unknown;
}

const PROJECT_FRESH_MS = 10 * 60_000;
const PROJECT_UNREAD_MS = 60_000;

const projects = new Map<
  string,
  { until: number; merge: ProjectMerge | null }
>();

/** The settings are kept for ten minutes; a merge must not go by what they were. */
export function forgetProjectMerge(host: string, path: string): void {
  projects.delete(`${host}/${path}`);
}

export async function projectMergeOf(
  host: string,
  path: string,
  run: ProviderContext['run'],
): Promise<ProjectMerge | null> {
  const key = `${host}/${path}`;
  const cached = projects.get(key);
  if (cached !== undefined && Date.now() < cached.until) {
    return cached.merge;
  }
  const { stdout } = await run([
    'api',
    '--hostname',
    host,
    `projects/${encodeURIComponent(path)}`,
  ]);
  const body = objectOf(parseJson(stdout));
  const method = PROJECT_METHODS.find((name) => name === body?.merge_method);
  // A project that answers without `merge_trains_enabled` is on an edition that has none.
  const merge =
    method === undefined
      ? null
      : {
          trains: body?.merge_trains_enabled === true,
          method,
          squash: body?.squash_option,
        };
  projects.set(key, {
    until: Date.now() + (merge === null ? PROJECT_UNREAD_MS : PROJECT_FRESH_MS),
    merge,
  });
  return merge;
}

/** Statuses another field of `landing` already says, which block nothing else. */
const EXPLAINED_STATUSES = new Set([
  'MERGEABLE',
  'CONFLICT',
  'DRAFT_STATUS',
  'NOT_APPROVED',
  'APPROVALS_SYNCING',
  'REQUESTED_CHANGES',
]);

const UNAPPROVED = new Set(['NOT_APPROVED', 'APPROVALS_SYNCING']);

function openThreadsOf(row: Record<string, unknown>): number | null {
  const { resolvableDiscussionsCount: all, resolvedDiscussionsCount: done } =
    row;
  return typeof all === 'number' && typeof done === 'number'
    ? Math.max(all - done, 0)
    : null;
}

function ruleOf(
  status: string,
  row: Record<string, unknown>,
  checks: PullRequestLanding['checks'],
  project: ProjectMerge | null,
): PullRequestLanding['rule'] {
  if (status === 'NEED_REBASE') {
    return 'behind';
  }
  if (project === null) {
    return 'unknown';
  }
  if (project.trains) {
    return 'queue';
  }
  if (gitlabUnchecked(row)) {
    return 'unknown';
  }
  if (status === 'CI_MUST_PASS' || status === 'CI_STILL_RUNNING') {
    return checks === 'passed' || checks === 'skipped' || checks === 'none'
      ? 'blocked'
      : 'clear';
  }
  return EXPLAINED_STATUSES.has(status) ? 'clear' : 'blocked';
}

function landingOf(
  row: Record<string, unknown>,
  viewer: unknown,
  project: ProjectMerge | null,
): PullRequestLanding {
  const status = String(row.detailedMergeStatus);
  const checks = gitlabLandingChecks(row.headPipeline);
  return {
    checks,
    conflict: gitlabConflict(row),
    review: UNAPPROVED.has(status)
      ? 'required'
      : status === 'REQUESTED_CHANGES'
        ? 'changes-requested'
        : 'none',
    rule: ruleOf(status, row, checks, project),
    mine:
      typeof viewer === 'string' && objectOf(row.author)?.username === viewer,
    openThreads: openThreadsOf(row),
    mayMerge: objectOf(row.userPermissions)?.canMerge === true,
    // GitLab offers no way past a missing approval.
    maySkipReview: false,
  };
}

/** Null for a closed merge request, and for a row read without these fields. */
async function landingFor(
  entry: Record<string, unknown>,
  viewer: unknown,
  host: string,
  target: QueryTarget,
  run: ProviderContext['run'],
): Promise<PullRequestLanding | null> {
  if (
    MERGE_REQUEST_STATES[String(entry.state)] !== 'open' ||
    typeof entry.detailedMergeStatus !== 'string'
  ) {
    return null;
  }
  if (gitlabUnchecked(entry)) {
    await startMergeCheck(run, host, target.path, target.number);
  }
  return landingOf(entry, viewer, await projectMergeOf(host, target.path, run));
}

/** One merge request's answer, and the fields GitLab sent for it. */
export interface HostRow {
  answer: ProviderAnswer;
  entry: Record<string, unknown> | null;
}

/**
 * A host's merge requests, one per target in order: the row, or null with the
 * reason it is not there. `more` is asked for beside the usual fields, of one
 * target only, since the batch is sized without it.
 */
export async function readHost(
  host: string,
  targets: readonly QueryTarget[],
  { run }: Pick<ProviderContext, 'run'>,
  more: readonly FieldSet[] = [],
): Promise<HostRow[]> {
  const rows: HostRow[] = [];
  const add = (
    answer: ProviderAnswer,
    entry: Record<string, unknown> | null = null,
  ): void => {
    rows.push({ answer, entry });
  };
  for (let at = 0; at < targets.length; at += MERGE_REQUESTS_PER_QUERY) {
    const chunk = targets.slice(at, at + MERGE_REQUESTS_PER_QUERY);
    const ask = (extra: readonly FieldSet[]): Promise<string> =>
      run([
        'api',
        '--hostname',
        host,
        'graphql',
        '-f',
        `query=${mergeRequestsQuery(chunk.length, extra)}`,
        ...chunk.flatMap((target, index) => [
          '-f',
          `p${index}=${target.path}`,
          '-f',
          `i${index}=${target.number}`,
        ]),
      ]).then((result) => result.stdout);
    let extra: readonly FieldSet[] = [...EXTRA_FIELDS, ...more];
    let stdout = await ask(extra);
    let answer = readAnswer(stdout);
    while (answer === 'no-data' && extra.length > 0) {
      extra = withoutRefused(stdout, extra);
      stdout = await ask(extra);
      answer = readAnswer(stdout);
    }
    const viewer =
      typeof answer === 'string'
        ? undefined
        : objectOf(answer.data.currentUser)?.username;
    for (const [index, target] of chunk.entries()) {
      if (typeof answer === 'string') {
        add({ pullRequest: null });
        continue;
      }
      const alias = `m${index}`;
      const project = objectOf(answer.data[alias]);
      const entry = objectOf(project?.mergeRequest);
      if (entry !== null) {
        const row = readMergeRequestRow(entry, target.path);
        add(
          {
            pullRequest:
              row === null
                ? null
                : {
                    ...row,
                    landing: await landingFor(entry, viewer, host, target, run),
                  },
          },
          entry,
        );
        continue;
      }
      if (answer.errored === 'all' || answer.errored.has(alias)) {
        add({ pullRequest: null, unread: 'failed' });
        continue;
      }
      if (project === null) {
        add({ pullRequest: null, access: noAccess(host, target) });
        continue;
      }
      add(
        project.mergeRequest === null
          ? { pullRequest: null, unread: 'not-found' }
          : { pullRequest: null, unread: 'failed' },
      );
    }
  }
  return rows;
}

const FILES_UNREAD = 'GitLab did not list the files of this merge request';

// GitLab sends an empty `diff` for what it withholds.
function gitlabFile(row: unknown): GitChange | null {
  const file = objectOf(row);
  if (file === null || typeof file.new_path !== 'string') {
    return null;
  }
  const status: GitChangeStatus =
    file.new_file === true
      ? 'added'
      : file.deleted_file === true
        ? 'deleted'
        : file.renamed_file === true
          ? 'renamed'
          : 'modified';
  const withheld = file.too_large === true || file.collapsed === true;
  const body =
    typeof file.diff === 'string' && file.diff !== ''
      ? file.diff
      : status === 'renamed' && !withheld
        ? ''
        : null;
  return {
    path: file.new_path,
    status,
    oldPath:
      status === 'renamed' && typeof file.old_path === 'string'
        ? file.old_path
        : null,
    diff: boundedDiff(body),
    ...countDiffLines(body),
  };
}

function noAccess(host: string, target: QueryTarget): PullRequestAccess {
  return {
    reason: 'no-access',
    cli: 'glab',
    host,
    path: target.path,
    command: null,
  };
}

type HostStanding = HostLogin | 'unread' | 'outdated-cli';

function loginOn(
  logins: ReadonlyMap<string, HostStanding>,
  host: string,
): { login: HostLogin } | { access: PullRequestAccess } | { unread: 'failed' } {
  const login = logins.get(host);
  if (login === 'unread') {
    return { unread: 'failed' };
  }
  if (login === 'outdated-cli') {
    return {
      access: {
        reason: 'outdated-cli',
        cli: 'glab',
        host,
        command: ['brew', 'upgrade', 'glab'],
      },
    };
  }
  return login?.state === 'success'
    ? { login }
    : {
        access: {
          reason: 'signed-out',
          cli: 'glab',
          host,
          command: ['glab', 'auth', 'login', '--hostname', host],
        },
      };
}

/** What one `glab auth status` said; no output at all is a run that was cut short, which says nothing of `glab`'s age. */
function readLogins({
  stdout,
  stderr,
}: Awaited<ReturnType<ProviderContext['run']>>):
  ReadonlyMap<string, HostLogin> | 'unread' | 'outdated-cli' {
  const logins = parseAuthStatus(stdout);
  if (logins !== null) {
    return logins;
  }
  if (NO_LOGIN.test(`${stderr}\n${stdout}`)) {
    return new Map();
  }
  return `${stdout}${stderr}`.trim() === '' ? 'unread' : 'outdated-cli';
}

async function hostLogin(
  host: string,
  run: ProviderContext['run'],
): Promise<ReturnType<typeof readLogins>> {
  return readLogins(
    await run(['auth', 'status', '--hostname', host, '--output', 'json']),
  );
}

/**
 * Where each of `refs`' hosts stands. `--all` asks every server `glab` knows one
 * after another, so one that never answers holds it past its timeout; the hosts
 * these refs are on are then asked one by one.
 */
async function hostLogins(
  refs: readonly { host: string }[],
  { run }: ProviderContext,
): Promise<ReadonlyMap<string, HostStanding>> {
  const hosts = [...new Set(refs.map((ref) => ref.host))];
  const all = readLogins(
    await run(['auth', 'status', '--all', '--output', 'json']),
  );
  if (all === 'outdated-cli') {
    return new Map(hosts.map((host) => [host, all]));
  }
  if (all !== 'unread') {
    return all;
  }
  return new Map(
    await Promise.all(
      hosts.map(async (host): Promise<[string, HostStanding]> => {
        const own = await hostLogin(host, run);
        return [
          host,
          typeof own === 'string'
            ? 'unread'
            : (own.get(host) ?? { state: '', error: '', subfolder: '' }),
        ];
      }),
    ),
  );
}

async function readGitlabFiles(
  ref: PullRequestRef,
  login: HostLogin,
  run: ProviderContext['run'],
): Promise<ProviderChanges> {
  const path = apiPath(ref.path, login.subfolder);
  const endpoint = `projects/${encodeURIComponent(path)}/merge_requests/${ref.number}/diffs?per_page=${FILES_PER_PAGE}`;
  return collectFiles(async (page) => {
    const { stdout } = await run([
      'api',
      '--hostname',
      ref.host,
      `${endpoint}&page=${page}`,
    ]);
    const body = parseJson(stdout);
    if (Array.isArray(body)) {
      return { rows: body };
    }
    const said = objectOf(body)?.message ?? objectOf(body)?.error;
    if (typeof said === 'string' && said.startsWith('404')) {
      return {
        failure: {
          unavailableReason: `${FILES_UNREAD}.`,
          access: noAccess(ref.host, { path, number: ref.number }),
        },
      };
    }
    return {
      failure: { unavailableReason: failureSentence(FILES_UNREAD, said) },
    };
  }, gitlabFile);
}

async function readGitlabCommits(
  ref: PullRequestRef,
  login: HostLogin,
  run: ProviderContext['run'],
): Promise<ProviderCommits> {
  const path = apiPath(ref.path, login.subfolder);
  const endpoint = `projects/${encodeURIComponent(path)}/merge_requests/${ref.number}/commits?per_page=${COMMITS_PER_PAGE}`;
  return collectCommits(async (page) => {
    const { stdout } = await run([
      'api',
      '--hostname',
      ref.host,
      `${endpoint}&page=${page}`,
    ]);
    const body = parseJson(stdout);
    if (Array.isArray(body)) {
      return { rows: body };
    }
    const said = objectOf(body)?.message ?? objectOf(body)?.error;
    if (typeof said === 'string' && said.startsWith('404')) {
      return {
        failure: {
          unavailableReason: COMMITS_UNREAD,
          access: noAccess(ref.host, { path, number: ref.number }),
        },
      };
    }
    return {
      failure: {
        unavailableReason: failureSentence(COMMITS_UNREAD.slice(0, -1), said),
      },
    };
  }, gitlabCommit);
}

export const GITLAB_PROVIDER: PullRequestProvider = {
  kind: 'gitlab',
  missing: (ref) => ({
    reason: 'cli-missing',
    cli: 'glab',
    host: ref.host,
    command: ['brew', 'install', 'glab'],
  }),
  async signIn(host, { run }) {
    const logins = await hostLogin(host, run);
    const standing: HostStanding | undefined =
      typeof logins === 'string' ? logins : logins.get(host);
    if (
      typeof standing === 'object' &&
      standing.state !== 'success' &&
      !LOGIN_REFUSED.test(standing.error)
    ) {
      return 'unread';
    }
    const on = loginOn(
      new Map(standing === undefined ? [] : [[host, standing]]),
      host,
    );
    return 'login' in on ? 'signed-in' : 'access' in on ? on.access : 'unread';
  },
  async followLogin(host, { run }) {
    const logins = await hostLogin(host, run);
    if (logins === 'unread') {
      return { why: 'glab did not answer', failure: 'host' };
    }
    if (logins === 'outdated-cli') {
      return {
        why: 'glab is too old to say whether it is signed in',
        failure: 'unavailable',
      };
    }
    const login = logins.get(host);
    return login?.state === 'success'
      ? { subfolder: login.subfolder }
      : { why: `glab is not signed in to ${host}`, failure: 'unavailable' };
  },
  readFollowed: readGitlabFollowed,
  async read(refs, context) {
    const logins = await hostLogins(refs, context);
    const answers: ProviderAnswer[] = refs.map(() => ({ pullRequest: null }));
    const byHost = new Map<string, number[]>();
    refs.forEach((ref, at) => {
      byHost.set(ref.host, [...(byHost.get(ref.host) ?? []), at]);
    });
    for (const [host, indices] of byHost) {
      const on = loginOn(logins, host);
      if (!('login' in on)) {
        for (const at of indices) {
          answers[at] = { pullRequest: null, ...on };
        }
        continue;
      }
      const targets = indices.map((at): QueryTarget => {
        const ref = refs[at] as PullRequestRef;
        return {
          path: apiPath(ref.path, on.login.subfolder),
          number: ref.number,
        };
      });
      const read = await readHost(host, targets, context);
      indices.forEach((at, index) => {
        answers[at] = read[index]?.answer ?? { pullRequest: null };
      });
    }
    return answers;
  },
  async readCommits(refs, context) {
    const logins = await hostLogins(refs, context);
    return readSideBySide(refs, async (ref): Promise<ProviderCommits> => {
      const on = loginOn(logins, ref.host);
      return 'login' in on
        ? readGitlabCommits(ref, on.login, context.run)
        : {
            commits: [],
            truncated: false,
            unavailableReason: COMMITS_UNREAD,
            ...('access' in on ? { access: on.access } : {}),
          };
    });
  },
  async readChanges(refs, context) {
    const logins = await hostLogins(refs, context);
    return readSideBySide(refs, async (ref): Promise<ProviderChanges> => {
      const on = loginOn(logins, ref.host);
      return 'login' in on
        ? readGitlabFiles(ref, on.login, context.run)
        : {
            changes: [],
            truncated: false,
            unavailableReason: `${FILES_UNREAD}.`,
            ...('access' in on ? { access: on.access } : {}),
          };
    });
  },
};
