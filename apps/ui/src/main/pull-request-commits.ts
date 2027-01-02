import { commitMarksOf } from '../shared/commit-trailers';
import {
  type CommitEntry,
  type CommitList,
  COMMITS_MAX,
  type PullRequestAccess,
} from '../shared/contracts';

export const COMMITS_PER_PAGE = 100;
export const COMMITS_UNREAD =
  'The commits of this pull request could not be read.';

export interface ProviderCommits extends CommitList {
  access?: PullRequestAccess;
}

export type CommitPage =
  | { rows: unknown[] }
  | { failure: Pick<ProviderCommits, 'unavailableReason' | 'access'> };

function objectOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function entryOf(
  sha: unknown,
  authorName: unknown,
  authorEmail: unknown,
  committedAt: unknown,
  message: unknown,
  verified: boolean | null,
): CommitEntry | null {
  if (typeof sha !== 'string' || !/^[0-9a-f]{40,64}$/.test(sha)) {
    return null;
  }
  const { subject, coAuthors, agentLine } = commitMarksOf(text(message));
  return {
    sha,
    authorName: text(authorName),
    authorEmail: text(authorEmail),
    committedAt: text(committedAt),
    subject,
    coAuthors,
    agentLine,
    signature: verified === null ? 'unknown' : verified ? 'good' : 'none',
  };
}

/** One row of GitHub's `pulls/N/commits`. */
export function githubCommit(row: unknown): CommitEntry | null {
  const commit = objectOf(objectOf(row)?.commit);
  const author = objectOf(commit?.author);
  const committer = objectOf(commit?.committer);
  const verification = objectOf(commit?.verification);
  return entryOf(
    objectOf(row)?.sha,
    author?.name,
    author?.email,
    committer?.date ?? author?.date,
    commit?.message,
    typeof verification?.verified === 'boolean' ? verification.verified : null,
  );
}

/** One row of GitLab's `merge_requests/N/commits`. */
export function gitlabCommit(row: unknown): CommitEntry | null {
  const value = objectOf(row);
  return entryOf(
    value?.id,
    value?.author_name,
    value?.author_email,
    value?.committed_date ?? value?.authored_date,
    value?.message,
    null,
  );
}

/** Newest first, at most {@link COMMITS_MAX}. */
export function newestCommits(commits: readonly CommitEntry[]): CommitEntry[] {
  return [...commits]
    .sort((a, b) => b.committedAt.localeCompare(a.committedAt))
    .slice(0, COMMITS_MAX);
}

/** Every page of a pull request's commits, newest first, at most {@link COMMITS_MAX}. */
export async function collectCommits(
  readPage: (page: number) => Promise<CommitPage>,
  commitOf: (row: unknown) => CommitEntry | null,
): Promise<ProviderCommits> {
  const commits: CommitEntry[] = [];
  for (let page = 1; ; page += 1) {
    const read = await readPage(page);
    if ('failure' in read) {
      return {
        unavailableReason: read.failure.unavailableReason,
        ...(read.failure.access === undefined
          ? {}
          : { access: read.failure.access }),
        truncated: commits.length > 0,
        commits: newestCommits(commits),
      };
    }
    commits.push(...read.rows.flatMap((row) => commitOf(row) ?? []));
    if (read.rows.length < COMMITS_PER_PAGE || commits.length > COMMITS_MAX) {
      return {
        truncated: commits.length > COMMITS_MAX,
        commits: newestCommits(commits),
        unavailableReason: null,
      };
    }
  }
}
