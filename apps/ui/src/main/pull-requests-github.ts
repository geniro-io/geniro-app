import type {
  GitChange,
  GitChangeStatus,
  PullRequestAccess,
  PullRequestChecks,
  PullRequestInfo,
  PullRequestState,
  PullRequestUnread,
} from '../shared/contracts';
import { GITHUB_HOST, type PullRequestRef } from '../shared/pull-request-ref';
import { boundedDiff } from './git-changes';
import {
  collectCommits,
  COMMITS_PER_PAGE,
  COMMITS_UNREAD,
  githubCommit,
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
 * The GraphQL selection {@link readPullRequestRow} reads. A row missing any of
 * the REQUIRED fields is dropped; the three diff figures, `mergedAt`,
 * `baseRefName`, `headRefOid` and the head commit's checks are optional and
 * their absence costs those fields alone.
 *
 * The names are gh's own `--json` names, which are GitHub's GraphQL field
 * names, so the row reader is the same for both.
 */
const PULL_REQUEST_SELECTION =
  'number title state isDraft headRefName headRefOid baseRefName isCrossRepository headRepositoryOwner { login } author { login } url updatedAt mergedAt closedAt additions deletions changedFiles commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 100) { totalCount nodes { __typename ... on CheckRun { conclusion status } ... on StatusContext { state } } } } } } }';

/**
 * GitHub's `StatusState`, which a head commit's rollup and a status context
 * both answer in, folded to the three states a row draws. Anything outside it
 * is no reading at all.
 */
const CHECK_STATES: Record<string, PullRequestChecks> = {
  SUCCESS: 'passing',
  FAILURE: 'failing',
  ERROR: 'failing',
  PENDING: 'running',
  EXPECTED: 'running',
};

/**
 * A check run's `CheckConclusionState` once it has one. NEUTRAL, SKIPPED and
 * STALE count as satisfied; ACTION_REQUIRED is in neither table, so it neither
 * fails a check nor passes one.
 */
const CHECK_RUN_CONCLUSIONS: Record<string, PullRequestChecks> = {
  SUCCESS: 'passing',
  NEUTRAL: 'passing',
  SKIPPED: 'passing',
  STALE: 'passing',
  FAILURE: 'failing',
  TIMED_OUT: 'failing',
  STARTUP_FAILURE: 'failing',
  CANCELLED: 'failing',
};

/** A check run's `CheckStatusState` while it has not finished. */
const UNFINISHED_CHECK_STATUSES = new Set([
  'QUEUED',
  'IN_PROGRESS',
  'PENDING',
  'REQUESTED',
  'WAITING',
]);

/** gh's own `PullRequestState` enum, which has exactly these three members. */
const PULL_REQUEST_STATES: Record<string, PullRequestState> = {
  OPEN: 'open',
  MERGED: 'merged',
  CLOSED: 'closed',
};

function loginOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>).login
    : undefined;
}

function foldedState(
  table: Record<string, PullRequestChecks>,
  key: unknown,
): PullRequestChecks | null {
  return typeof key === 'string' && Object.hasOwn(table, key)
    ? (table[key] ?? null)
    : null;
}

/** What one listed check context says: a check run, or a commit status. */
function contextChecksOf(context: unknown): PullRequestChecks | null {
  if (typeof context !== 'object' || context === null) {
    return null;
  }
  const node = context as Record<string, unknown>;
  if (node.__typename === 'StatusContext') {
    return foldedState(CHECK_STATES, node.state);
  }
  if (node.__typename !== 'CheckRun') {
    return null;
  }
  const concluded = foldedState(CHECK_RUN_CONCLUSIONS, node.conclusion);
  if (concluded !== null) {
    return concluded;
  }
  return typeof node.status === 'string' &&
    UNFINISHED_CHECK_STATUSES.has(node.status)
    ? 'running'
    : null;
}

/** A failing reading decides the set, then a running one, then a passing one. */
function foldChecks(
  readings: readonly (PullRequestChecks | null)[],
): PullRequestChecks | null {
  if (readings.includes('failing')) {
    return 'failing';
  }
  if (readings.includes('running')) {
    return 'running';
  }
  if (readings.includes('passing')) {
    return 'passing';
  }
  return null;
}

/**
 * The checks state of the commit a pull request's last commit names, or null.
 * Listed contexts decide it when they are all of them, since GitHub's rollup
 * counts ACTION_REQUIRED as a failure; a list cut short leaves it to the rollup,
 * which saw every check.
 */
function checksOf(commits: unknown): PullRequestChecks | null {
  const nodes = (commits as { nodes?: unknown } | null | undefined)?.nodes;
  const head: unknown = Array.isArray(nodes) ? nodes[0] : undefined;
  const commit = (head as { commit?: unknown } | null | undefined)?.commit;
  const rollup = (commit as { statusCheckRollup?: unknown } | null | undefined)
    ?.statusCheckRollup;
  const contexts = (rollup as { contexts?: unknown } | null | undefined)
    ?.contexts;
  const listed = (contexts as { nodes?: unknown } | null | undefined)?.nodes;
  const contextNodes: unknown[] = Array.isArray(listed) ? listed : [];
  const total = (contexts as { totalCount?: unknown } | null | undefined)
    ?.totalCount;
  const whole = typeof total !== 'number' || total <= contextNodes.length;
  if (contextNodes.length > 0 && whole) {
    return foldChecks(contextNodes.map(contextChecksOf));
  }
  const state = (rollup as { state?: unknown } | null | undefined)?.state;
  return foldedState(CHECK_STATES, state);
}

function readPullRequestRow(entry: unknown): PullRequestInfo | null {
  if (typeof entry !== 'object' || entry === null) {
    return null;
  }
  const row = entry as Record<string, unknown>;
  // `hasOwn` before the index: a bare object literal inherits `constructor` and
  // `toString`, so those two keys would otherwise resolve to a function that
  // passes the `undefined` check below and then fails structured clone on its
  // way across IPC.
  const state =
    typeof row.state === 'string' &&
    Object.hasOwn(PULL_REQUEST_STATES, row.state)
      ? PULL_REQUEST_STATES[row.state]
      : undefined;
  // gh nests both logins one level down; the rest of the app only ever wants
  // the names, so they are flattened at the one place that knows the shape.
  const author = loginOf(row.author);
  const headRepositoryOwner = loginOf(row.headRepositoryOwner);
  if (
    typeof row.number !== 'number' ||
    typeof row.title !== 'string' ||
    state === undefined ||
    typeof row.isDraft !== 'boolean' ||
    typeof row.headRefName !== 'string' ||
    typeof row.isCrossRepository !== 'boolean' ||
    // Checked as a URL and not merely as a string: this is the one field that
    // becomes an `href`, and the renderer should never be handed a scheme it
    // would refuse anyway.
    typeof row.url !== 'string' ||
    !row.url.startsWith('https://') ||
    typeof row.updatedAt !== 'string' ||
    typeof author !== 'string' ||
    // NOT required, unlike every other field: GitHub's schema makes the head
    // repository nullable, and a deleted fork is the routine way it happens.
    // Requiring it would drop such a pull request from the panel entirely
    // instead of merely leaving it unmatchable as "this thread's".
    (headRepositoryOwner !== undefined &&
      typeof headRepositoryOwner !== 'string')
  ) {
    return null;
  }
  const mergedAt =
    state === 'merged' ? timeOrUndefined(row.mergedAt) : undefined;
  const closedAt =
    state === 'closed' ? timeOrUndefined(row.closedAt) : undefined;
  return {
    number: row.number,
    title: row.title,
    state,
    isDraft: row.isDraft,
    headRefName: row.headRefName,
    isCrossRepository: row.isCrossRepository,
    headRepositoryOwner: headRepositoryOwner ?? null,
    author,
    url: row.url,
    updatedAt: row.updatedAt,
    // OPTIONAL, and only ever on a MERGED row: an open one has no merge time,
    // whatever gh put in the field. Left out rather than set to undefined, so
    // the key's absence is the whole of "no merge time".
    ...(mergedAt === undefined ? {} : { mergedAt }),
    ...(closedAt === undefined ? {} : { closedAt }),
    // OPTIONAL, unlike everything above: a row that does not carry them is a
    // pull request without its size, never a row to drop. gh omits them on an
    // older version, so requiring them would make one gh upgrade the difference
    // between a populated panel and an empty one.
    added: numberOrNull(row.additions),
    removed: numberOrNull(row.deletions),
    changedFiles: numberOrNull(row.changedFiles),
    checks: checksOf(row.commits),
    ...(typeof row.baseRefName === 'string'
      ? { baseRefName: row.baseRefName }
      : {}),
    ...(typeof row.headRefOid === 'string'
      ? { headRefOid: row.headRefOid }
      : {}),
  };
}

/**
 * Read a `gh api graphql` answer about one repository's pull requests into the
 * wire shape: every alias under `data.repository` is one pull request.
 *
 * A row that does not parse is DROPPED rather than failing the batch, and an
 * alias GitHub could not resolve (null) is one such row. A state outside gh's
 * enum is dropped too rather than being relabelled as something it might not
 * be. Null when the answer carries no repository at all.
 */
export function parsePullRequests(stdout: string): PullRequestInfo[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  const repository = (
    (parsed as { data?: { repository?: unknown } } | null)?.data ?? null
  )?.repository;
  if (
    typeof repository !== 'object' ||
    repository === null ||
    Array.isArray(repository)
  ) {
    return null;
  }
  const rows: PullRequestInfo[] = [];
  for (const entry of Object.values(repository)) {
    const row = readPullRequestRow(entry);
    if (row !== null) {
      rows.push(row);
    }
  }
  return rows;
}

/**
 * The numbers GitHub said it could not resolve to a pull request: each is an
 * error of type NOT_FOUND on the alias `p<number>` under `repository`. A
 * missing repository errors on `repository` itself and names no number.
 */
function notFoundNumbers(stdout: string): number[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return [];
  }
  const errors = (parsed as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(errors)) {
    return [];
  }
  return errors.flatMap((error: unknown): number[] => {
    const { type, path } = (error ?? {}) as { type?: unknown; path?: unknown };
    if (type !== 'NOT_FOUND' || !Array.isArray(path) || path.length !== 2) {
      return [];
    }
    const [root, alias] = path as unknown[];
    const number =
      root === 'repository' && typeof alias === 'string'
        ? /^p(\d+)$/u.exec(alias)?.[1]
        : undefined;
    return number === undefined ? [] : [Number(number)];
  });
}

/**
 * Whether GitHub answered that this account sees no such repository: a private
 * one it is no member of, one behind a sign-on it has not passed, or none at all.
 */
function repositoryRefused(stdout: string): boolean {
  const errors = (parseJson(stdout) as { errors?: unknown } | null | undefined)
    ?.errors;
  return (
    Array.isArray(errors) &&
    errors.some((error: unknown) => {
      const { type, path } = (error ?? {}) as {
        type?: unknown;
        path?: unknown;
      };
      return (
        (type === 'NOT_FOUND' || type === 'FORBIDDEN') &&
        Array.isArray(path) &&
        path.length === 1 &&
        path[0] === 'repository'
      );
    })
  );
}

function noAccess(owner: string, repo: string): PullRequestAccess {
  return {
    reason: 'no-access',
    cli: 'gh',
    host: GITHUB_HOST,
    path: `${owner}/${repo}`,
    command: null,
  };
}

function pullRequestsQuery(numbers: readonly number[]): string {
  const aliases = numbers
    .map(
      (number) =>
        `p${number}: pullRequest(number: ${number}) { ${PULL_REQUEST_SELECTION} }`,
    )
    .join(' ');
  return `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${aliases} } }`;
}

/** What `gh` prints when no account is signed in; a signed-in `gh` never says any of it. */
const SIGNED_OUT = /gh auth login|not logged in|authentication/iu;

/** What GitHub answers once the account's request budget is spent. */
const RATE_LIMITED = /rate limit/iu;

/**
 * GitHub counts a pull request's figures on first ask, which measured past the
 * CLI timeout for 24 old ones at once, and a timed-out query costs every pull
 * request in it.
 */
const PULL_REQUESTS_PER_QUERY = 10;

const signedOutAccess: PullRequestAccess = {
  reason: 'signed-out',
  cli: 'gh',
  host: GITHUB_HOST,
  command: ['gh', 'auth', 'login'],
};

const FILE_STATUSES: Record<string, GitChangeStatus> = {
  added: 'added',
  removed: 'deleted',
  modified: 'modified',
  renamed: 'renamed',
  copied: 'copied',
  changed: 'modified',
  unchanged: 'modified',
};

const FILES_UNREAD = 'GitHub did not list the files of this pull request';

// GitHub sends no patch for a binary or a huge file.
function githubFile(row: unknown): GitChange | null {
  if (typeof row !== 'object' || row === null) {
    return null;
  }
  const file = row as Record<string, unknown>;
  if (typeof file.filename !== 'string') {
    return null;
  }
  const status =
    typeof file.status === 'string' && Object.hasOwn(FILE_STATUSES, file.status)
      ? (FILE_STATUSES[file.status] as GitChangeStatus)
      : 'modified';
  const moved = status === 'renamed' || status === 'copied';
  const added = numberOrNull(file.additions);
  const removed = numberOrNull(file.deletions);
  const untouched = moved && added === 0 && removed === 0;
  return {
    path: file.filename,
    status,
    oldPath:
      moved && typeof file.previous_filename === 'string'
        ? file.previous_filename
        : null,
    diff:
      typeof file.patch === 'string'
        ? boundedDiff(file.patch)
        : untouched
          ? ''
          : null,
    added,
    removed,
    ...(typeof file.patch !== 'string' && typeof file.sha === 'string'
      ? { stamp: file.sha }
      : {}),
  };
}

// `encodeURIComponent` leaves dots, and a URL path reads `..` as a step.
const climbs = (segment: string): boolean =>
  segment === '' || segment === '.' || segment === '..';

const noFiles = (
  failure: Pick<ProviderChanges, 'unavailableReason' | 'access'>,
): ProviderChanges => ({ ...failure, changes: [], truncated: false });

async function readGithubFiles(
  ref: PullRequestRef,
  run: ProviderContext['run'],
): Promise<ProviderChanges> {
  if (climbs(ref.owner) || climbs(ref.repo)) {
    return noFiles({ unavailableReason: `${FILES_UNREAD}.` });
  }
  const endpoint = `repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pulls/${ref.number}/files?per_page=${FILES_PER_PAGE}`;
  return collectFiles(async (page) => {
    const result = await run(['api', `${endpoint}&page=${page}`]);
    if (result.stdout.length === 0 && SIGNED_OUT.test(result.stderr)) {
      return {
        failure: {
          unavailableReason: `${FILES_UNREAD}.`,
          access: signedOutAccess,
        },
      };
    }
    const body = parseJson(result.stdout);
    if (Array.isArray(body)) {
      return { rows: body };
    }
    const message = (body as { message?: unknown } | null | undefined)?.message;
    if (message === 'Not Found') {
      return {
        failure: {
          unavailableReason: `${FILES_UNREAD}.`,
          access: noAccess(ref.owner, ref.repo),
        },
      };
    }
    return {
      failure: { unavailableReason: failureSentence(FILES_UNREAD, message) },
    };
  }, githubFile);
}

async function readGithubCommits(
  ref: PullRequestRef,
  run: ProviderContext['run'],
): Promise<ProviderCommits> {
  if (climbs(ref.owner) || climbs(ref.repo)) {
    return {
      commits: [],
      truncated: false,
      unavailableReason: `${COMMITS_UNREAD}`,
    };
  }
  const endpoint = `repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/pulls/${ref.number}/commits?per_page=${COMMITS_PER_PAGE}`;
  return collectCommits(async (page) => {
    const result = await run(['api', `${endpoint}&page=${page}`]);
    if (result.stdout.length === 0 && SIGNED_OUT.test(result.stderr)) {
      return {
        failure: { unavailableReason: COMMITS_UNREAD, access: signedOutAccess },
      };
    }
    const body = parseJson(result.stdout);
    if (Array.isArray(body)) {
      return { rows: body };
    }
    const message = (body as { message?: unknown } | null | undefined)?.message;
    return {
      failure: {
        unavailableReason: failureSentence(
          COMMITS_UNREAD.slice(0, -1),
          message,
        ),
      },
    };
  }, githubCommit);
}

export const GITHUB_PROVIDER: PullRequestProvider = {
  kind: 'github',
  missing: () => ({
    reason: 'cli-missing',
    cli: 'gh',
    host: GITHUB_HOST,
    command: ['brew', 'install', 'gh'],
  }),
  async read(refs, { run }) {
    const byRepo = new Map<
      string,
      { owner: string; name: string; numbers: Set<number> }
    >();
    for (const ref of refs) {
      const key = `${ref.owner}/${ref.repo}`;
      const group = byRepo.get(key);
      if (group === undefined) {
        byRepo.set(key, {
          owner: ref.owner,
          name: ref.repo,
          numbers: new Set([ref.number]),
        });
      } else {
        group.numbers.add(ref.number);
      }
    }

    const found = new Map<string, PullRequestInfo>();
    const unread = new Map<
      string,
      Exclude<PullRequestUnread, 'pending' | 'too-many'>
    >();
    const refused = new Set<string>();
    let signedOut = false;
    // SEQUENTIAL: each iteration is a process talking to GitHub, and a thread spanning six
    // repositories would otherwise open six at once on the first paint.
    for (const [repo, group] of byRepo) {
      const numbers = [...group.numbers];
      for (
        let at = 0;
        at < numbers.length && !signedOut;
        at += PULL_REQUESTS_PER_QUERY
      ) {
        const batch = numbers.slice(at, at + PULL_REQUESTS_PER_QUERY);
        const result = await run([
          'api',
          'graphql',
          '-f',
          `query=${pullRequestsQuery(batch)}`,
          '-f',
          `owner=${group.owner}`,
          '-f',
          `name=${group.name}`,
        ]);
        if (result.stdout.length === 0 && SIGNED_OUT.test(result.stderr)) {
          signedOut = true;
          break;
        }
        const rows = parsePullRequests(result.stdout);
        for (const number of notFoundNumbers(result.stdout)) {
          unread.set(`${repo}#${number}`, 'not-found');
        }
        if (rows === null && repositoryRefused(result.stdout)) {
          refused.add(repo);
          break;
        }
        if (rows === null) {
          const why = RATE_LIMITED.test(`${result.stdout}\n${result.stderr}`)
            ? 'rate-limit'
            : 'failed';
          for (const number of batch) {
            unread.set(`${repo}#${number}`, why);
          }
        }
        for (const row of rows ?? []) {
          found.set(`${repo}#${row.number}`, row);
        }
      }
    }

    return refs.map((ref): ProviderAnswer => {
      const key = `${ref.owner}/${ref.repo}#${ref.number}`;
      const pullRequest = found.get(key) ?? null;
      if (pullRequest !== null) {
        return { pullRequest };
      }
      if (signedOut) {
        return { pullRequest, access: signedOutAccess };
      }
      if (refused.has(`${ref.owner}/${ref.repo}`)) {
        return { pullRequest, access: noAccess(ref.owner, ref.repo) };
      }
      const why = unread.get(key);
      return why === undefined ? { pullRequest } : { pullRequest, unread: why };
    });
  },
  async readCommits(refs, { run }) {
    const [first, ...rest] = refs;
    if (first === undefined) {
      return [];
    }
    const answer = await readGithubCommits(first, run);
    return [
      answer,
      ...(answer.access?.reason === 'signed-out'
        ? rest.map(() => answer)
        : await readSideBySide(rest, (ref) => readGithubCommits(ref, run))),
    ];
  },
  async readChanges(refs, { run }) {
    const [first, ...rest] = refs;
    if (first === undefined) {
      return [];
    }
    // Alone, so a signed-out gh is asked once.
    const answer = await readGithubFiles(first, run);
    return [
      answer,
      ...(answer.access?.reason === 'signed-out'
        ? rest.map(() => answer)
        : await readSideBySide(rest, (ref) => readGithubFiles(ref, run))),
    ];
  },
};
