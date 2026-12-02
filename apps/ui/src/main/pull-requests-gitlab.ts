import type {
  PullRequestAccess,
  PullRequestChecks,
  PullRequestInfo,
  PullRequestState,
} from '../shared/contracts';
import type { PullRequestRef } from '../shared/pull-request-ref';
import { numberOrNull, timeOrUndefined } from './pull-request-fields';
import type {
  ProviderAnswer,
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
    'iid title state draft webUrl sourceBranch targetBranch diffHeadSha updatedAt mergedAt author { username } sourceProject { fullPath }',
  complexity: 21,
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
 * Which hosts `glab` is signed in to, from `glab auth status --all --output json`,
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

type Answer = { data: Record<string, unknown> } | 'failed' | 'no-data';

function readAnswer(stdout: string): Answer {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return 'failed';
  }
  const body = objectOf(parsed);
  const data = objectOf(body?.data);
  if (data !== null) {
    return { data };
  }
  return Array.isArray(body?.errors) && body.errors.length > 0
    ? 'no-data'
    : 'failed';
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
      const project = objectOf(answer.data[`m${index}`]);
      const entry = project?.mergeRequest;
      if (project === null || entry === null || entry === undefined) {
        answers.push({ pullRequest: null, access: noAccess(host, target) });
        return;
      }
      answers.push({ pullRequest: readMergeRequestRow(entry, target.path) });
    });
  }
  return answers;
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

export const GITLAB_PROVIDER: PullRequestProvider = {
  kind: 'gitlab',
  missing: (ref) => ({
    reason: 'cli-missing',
    cli: 'glab',
    host: ref.host,
    command: ['brew', 'install', 'glab'],
  }),
  async read(refs, context) {
    const status = await context.run([
      'auth',
      'status',
      '--all',
      '--output',
      'json',
    ]);
    const logins =
      parseAuthStatus(status.stdout) ??
      (NO_LOGIN.test(`${status.stderr}\n${status.stdout}`)
        ? new Map<string, HostLogin>()
        : null);
    const answers: ProviderAnswer[] = refs.map(() => ({ pullRequest: null }));
    const byHost = new Map<string, number[]>();
    refs.forEach((ref, at) => {
      byHost.set(ref.host, [...(byHost.get(ref.host) ?? []), at]);
    });
    for (const [host, indices] of byHost) {
      const login = logins?.get(host);
      if (logins === null || login?.state !== 'success') {
        const access: PullRequestAccess =
          logins === null
            ? {
                reason: 'outdated-cli',
                cli: 'glab',
                host,
                command: ['brew', 'upgrade', 'glab'],
              }
            : {
                reason: 'signed-out',
                cli: 'glab',
                host,
                command: ['glab', 'auth', 'login', '--hostname', host],
              };
        for (const at of indices) {
          answers[at] = { pullRequest: null, access };
        }
        continue;
      }
      const targets = indices.map((at): QueryTarget => {
        const ref = refs[at] as PullRequestRef;
        return { path: apiPath(ref.path, login.subfolder), number: ref.number };
      });
      const read = await readHost(host, targets, context);
      indices.forEach((at, index) => {
        answers[at] = read[index] ?? { pullRequest: null };
      });
    }
    return answers;
  },
};
