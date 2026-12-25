import type {
  GitChange,
  GitChangeStatus,
  PullRequestAccess,
  PullRequestChecks,
  PullRequestInfo,
  PullRequestState,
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
import { numberOrNull, timeOrUndefined } from './pull-request-fields';
import {
  collectFiles,
  failureSentence,
  FILES_PER_PAGE,
  parseJson,
  readSideBySide,
} from './pull-request-files';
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

interface FieldSet {
  selection: string;
  /** What one alias selecting these adds to a query's complexity, measured on gitlab.com; a changed selection is measured again. */
  complexity: number;
}

const MERGE_REQUEST_FIELDS: FieldSet = {
  selection:
    'iid title state draft webUrl sourceBranch targetBranch diffHeadSha updatedAt mergedAt closedAt author { username } sourceProject { fullPath }',
  complexity: 26,
};

/** Selected apart because an older GitLab lacks them; their absence costs size and checks alone. */
const OPTIONAL_FIELDS: FieldSet = {
  selection:
    'headPipeline { status } diffStatsSummary { additions deletions fileCount }',
  complexity: 7,
};

const MERGE_REQUESTS_PER_QUERY = Math.floor(
  COMPLEXITY_LIMIT /
    (MERGE_REQUEST_FIELDS.complexity + OPTIONAL_FIELDS.complexity),
);

const MERGE_REQUEST_STATES: Record<string, PullRequestState> = {
  opened: 'open',
  locked: 'open',
  merged: 'merged',
  closed: 'closed',
};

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

interface HostLogin {
  state: string;
  subfolder: string;
}

function objectOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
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
      subfolder:
        typeof row.subfolder === 'string'
          ? row.subfolder.replace(/^\/+|\/+$/gu, '').toLowerCase()
          : '',
    });
  }
  return logins;
}

/** The project path as the GraphQL API knows it, without the host's own subfolder. */
function apiPath(path: string, subfolder: string): string {
  return subfolder !== '' && path.toLowerCase().startsWith(`${subfolder}/`)
    ? path.slice(subfolder.length + 1)
    : path;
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
function mergeRequestsQuery(count: number, withOptional: boolean): string {
  const selection = withOptional
    ? `${MERGE_REQUEST_FIELDS.selection} ${OPTIONAL_FIELDS.selection}`
    : MERGE_REQUEST_FIELDS.selection;
  const declared = Array.from(
    { length: count },
    (_, at) => `$p${at}: ID!, $i${at}: String!`,
  ).join(', ');
  const aliases = Array.from(
    { length: count },
    (_, at) =>
      `m${at}: project(fullPath: $p${at}) { mergeRequest(iid: $i${at}) { ${selection} } }`,
  ).join(' ');
  return `query(${declared}) { ${aliases} }`;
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

/** A host's merge requests, one per target in order: the row, or null with the reason it is not there. */
async function readHost(
  host: string,
  targets: readonly QueryTarget[],
  { run }: ProviderContext,
): Promise<ProviderAnswer[]> {
  const answers: ProviderAnswer[] = [];
  for (let at = 0; at < targets.length; at += MERGE_REQUESTS_PER_QUERY) {
    const chunk = targets.slice(at, at + MERGE_REQUESTS_PER_QUERY);
    const ask = (withOptional: boolean): Promise<string> =>
      run([
        'api',
        '--hostname',
        host,
        'graphql',
        '-f',
        `query=${mergeRequestsQuery(chunk.length, withOptional)}`,
        ...chunk.flatMap((target, index) => [
          '-f',
          `p${index}=${target.path}`,
          '-f',
          `i${index}=${target.number}`,
        ]),
      ]).then((result) => result.stdout);
    let answer = readAnswer(await ask(true));
    if (answer === 'no-data') {
      answer = readAnswer(await ask(false));
    }
    chunk.forEach((target, index) => {
      if (typeof answer === 'string') {
        answers.push({ pullRequest: null });
        return;
      }
      const alias = `m${index}`;
      const project = objectOf(answer.data[alias]);
      const entry = project?.mergeRequest;
      if (objectOf(entry) !== null) {
        answers.push({ pullRequest: readMergeRequestRow(entry, target.path) });
        return;
      }
      if (answer.errored === 'all' || answer.errored.has(alias)) {
        answers.push({ pullRequest: null, unread: 'failed' });
        return;
      }
      if (project === null) {
        answers.push({ pullRequest: null, access: noAccess(host, target) });
        return;
      }
      answers.push(
        entry === null
          ? { pullRequest: null, unread: 'not-found' }
          : { pullRequest: null, unread: 'failed' },
      );
    });
  }
  return answers;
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
        const own = readLogins(
          await run(['auth', 'status', '--hostname', host, '--output', 'json']),
        );
        return [
          host,
          typeof own === 'string'
            ? 'unread'
            : (own.get(host) ?? { state: '', subfolder: '' }),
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
        answers[at] = read[index] ?? { pullRequest: null };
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
