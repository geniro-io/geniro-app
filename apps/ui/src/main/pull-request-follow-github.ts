import type { PullRequestRef } from '../shared/pull-request-ref';
import { objectOf, timeOrUndefined } from './pull-request-fields';
import { parseJson } from './pull-request-files';
import type { FollowedAnswer } from './pull-request-follow-reader';
import {
  GITHUB_SUITE_FIELDS,
  githubChecks,
  githubContextFields,
  githubSuites,
} from './pull-request-github-checks';
import type { ProviderContext } from './pull-requests';

/** A commit with more contexts than this many pages is read as cut short. */
const MAX_PAGES = 10;

const STATES = { OPEN: 'open', MERGED: 'merged', CLOSED: 'closed' } as const;

const SIGNED_OUT = /gh auth login|not logged in|authentication/iu;

const RATE_LIMITED = /rate limit/iu;

const WHY_MAX = 500;

function followQuery(number: number): string {
  return `query($owner: String!, $name: String!, $contexts: String, $suites: String) { viewer { login } repository(owner: $owner, name: $name) { pullRequest(number: ${number}) { state isDraft createdAt updatedAt headRefOid baseRefName mergeable author { login } commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: 100, after: $contexts) { pageInfo { hasNextPage endCursor } nodes { ${githubContextFields(number)} } } } checkSuites(first: 100, after: $suites) { pageInfo { hasNextPage endCursor } nodes { ${GITHUB_SUITE_FIELDS} } } } } } } } }`;
}

interface Paged {
  nodes: unknown[];
  after: string | null;
  done: boolean;
}

function take(into: Paged, connection: unknown): void {
  if (into.done) {
    return;
  }
  const row = objectOf(connection);
  if (row === null) {
    into.done = true;
    return;
  }
  into.nodes.push(
    ...(Array.isArray(row.nodes) ? (row.nodes as unknown[]) : []),
  );
  const page = objectOf(row.pageInfo);
  into.done = page?.hasNextPage !== true;
  into.after =
    typeof page?.endCursor === 'string' ? page.endCursor : into.after;
}

const unread = (
  why: string,
  failure: 'pull-request' | 'host' | 'rate-limit' | 'unavailable',
): FollowedAnswer => ({
  reading: null,
  why: why.slice(0, WHY_MAX),
  failure,
});

function errorsOf(body: Record<string, unknown> | null): string {
  const errors: unknown[] = Array.isArray(body?.errors) ? body.errors : [];
  return errors
    .map((error) => objectOf(error)?.message)
    .filter((message) => typeof message === 'string')
    .join('; ');
}

function refusedRepository(body: Record<string, unknown> | null): boolean {
  const errors: unknown[] = Array.isArray(body?.errors) ? body.errors : [];
  return errors.some((error) => {
    const { type, path } = objectOf(error) ?? {};
    return (
      (type === 'NOT_FOUND' || type === 'FORBIDDEN') &&
      Array.isArray(path) &&
      path[0] === 'repository'
    );
  });
}

export async function readGithubFollowed(
  ref: PullRequestRef,
  { run }: ProviderContext,
): Promise<FollowedAnswer> {
  const contexts: Paged = { nodes: [], after: null, done: false };
  const suites: Paged = { nodes: [], after: null, done: false };
  let head: {
    row: Record<string, unknown>;
    viewer: string;
    oid: string;
    whole: boolean;
  } | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await run([
      'api',
      'graphql',
      '-f',
      `query=${followQuery(ref.number)}`,
      '-f',
      `owner=${ref.owner}`,
      '-f',
      `name=${ref.repo}`,
      ...(contexts.after === null ? [] : ['-f', `contexts=${contexts.after}`]),
      ...(suites.after === null ? [] : ['-f', `suites=${suites.after}`]),
    ]);
    if (result.stdout.length === 0 && SIGNED_OUT.test(result.stderr)) {
      return unread('gh is not signed in', 'unavailable');
    }
    const body = objectOf(parseJson(result.stdout));
    const data = objectOf(body?.data);
    const repository = objectOf(data?.repository);
    const row = objectOf(repository?.pullRequest);
    if (data === null || repository === null || row === null) {
      const said = errorsOf(body) || result.stderr.trim();
      if (RATE_LIMITED.test(said)) {
        return unread(said, 'rate-limit');
      }
      if (data !== null && repository !== null) {
        return unread('GitHub has no such pull request', 'pull-request');
      }
      return refusedRepository(body)
        ? unread('this account cannot see the repository', 'pull-request')
        : unread(said || 'gh gave no answer', 'host');
    }
    const commit = objectOf(
      objectOf((objectOf(row.commits)?.nodes as unknown[] | undefined)?.[0])
        ?.commit,
    );
    const viewer = objectOf(data.viewer)?.login;
    const oid = commit?.oid;
    if (typeof viewer !== 'string' || typeof oid !== 'string') {
      return unread('GitHub named no head commit', 'pull-request');
    }
    if (head !== null && head.oid !== oid) {
      return unread(
        'the head commit changed while it was read',
        'pull-request',
      );
    }
    head ??= { row, viewer, oid, whole: true };
    // A field GitHub refused comes back null, as if there were nothing in it.
    head.whole &&= errorsOf(body) === '';
    take(contexts, objectOf(commit?.statusCheckRollup)?.contexts);
    take(suites, commit?.checkSuites);
    if (contexts.done && suites.done) {
      break;
    }
  }
  return head === null
    ? unread('gh gave no answer', 'host')
    : readingOf(head, contexts, suites);
}

function readingOf(
  {
    row,
    viewer,
    oid,
    whole,
  }: {
    row: Record<string, unknown>;
    viewer: string;
    oid: string;
    whole: boolean;
  },
  contexts: Paged,
  suites: Paged,
): FollowedAnswer {
  const state = STATES[row.state as keyof typeof STATES];
  const createdAt = timeOrUndefined(row.createdAt);
  const updatedAt = timeOrUndefined(row.updatedAt);
  if (
    state === undefined ||
    createdAt === undefined ||
    updatedAt === undefined ||
    typeof row.isDraft !== 'boolean' ||
    typeof row.baseRefName !== 'string' ||
    row.headRefOid !== oid
  ) {
    return unread(
      'GitHub answered with a pull request that cannot be read',
      'pull-request',
    );
  }
  const list = githubChecks(contexts.nodes);
  const suiteState = githubSuites(suites.nodes);
  const running = list.some((check) => check.state === 'running');
  const author = objectOf(row.author)?.login;
  return {
    reading: {
      host: 'github',
      state,
      draft: row.isDraft,
      author: typeof author === 'string' ? author : '',
      viewer,
      createdAt,
      updatedAt,
      headSha: oid,
      base: row.baseRefName,
      checks: {
        finished: !running && !suiteState.running && suites.done,
        complete: contexts.done && whole,
        run: null,
        list,
        waitsForPress:
          suiteState.waits || list.some((check) => check.state === 'waits'),
        cancelled: list.some((check) => check.state === 'cancelled'),
      },
      conflict:
        row.mergeable === 'CONFLICTING'
          ? true
          : row.mergeable === 'MERGEABLE'
            ? false
            : null,
    },
  };
}
