/**
 * One pull request or merge request, as a thread knows it: which kind of host
 * serves it, the host, the repository's full path, its number and its URL.
 *
 * TWIN PARSER of `apps/daemon/src/v1/agents/utils/pull-request-ref.ts`: everything
 * below this comment is byte-identical to it, which this file's spec checks.
 */

export type PullRequestHostKind = 'github' | 'gitlab';

export interface PullRequestRef {
  kind: PullRequestHostKind;
  /** Lower-cased, with a port when the URL names one. */
  host: string;
  /** `owner/repo` on GitHub; `group/subgroup…/project` on GitLab. */
  path: string;
  /** The path without its last segment — a GitLab namespace. */
  owner: string;
  /** The path's last segment — a GitLab project. */
  repo: string;
  number: number;
  url: string;
}

/** The fields a stored or wire pull request carries; `kind`, `host` and `path` only on a GitLab one. */
export interface PullRequestIdentity {
  owner: string;
  repo: string;
  number: number;
  url?: string;
  kind?: PullRequestHostKind;
  host?: string;
  path?: string;
}

export const GITHUB_HOST = 'github.com';

const GITHUB_PULL_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9][\w.-]*)\/([A-Za-z0-9][\w.-]*)\/pull\/(\d+)$/;

/**
 * A merge request on any host, by GitLab's own URL shape: `/-/merge_requests/<iid>`
 * after a path of two segments or more. No segment may begin with a dash, so a
 * host, path or number taken from agent output can never be read by `glab` as
 * an option; `…/merge_requests/new?…`, the push hint, has no number and fails.
 */
const GITLAB_MERGE_REQUEST_URL =
  /^https:\/\/([A-Za-z0-9][A-Za-z0-9.-]*(?::\d{1,5})?)\/((?:[A-Za-z0-9_.][\w.-]*\/)+[A-Za-z0-9_.][\w.-]*)\/-\/merge_requests\/(\d+)$/;

function positiveNumber(digits: string): number | null {
  const number = Number(digits);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

function splitPath(path: string): { owner: string; repo: string } {
  const cut = path.lastIndexOf('/');
  return { owner: path.slice(0, cut), repo: path.slice(cut + 1) };
}

/** A pull request URL on github.com or a merge request URL on any host, else null. */
export function parsePullRequestUrl(url: string): PullRequestRef | null {
  const github = GITHUB_PULL_URL.exec(url);
  if (github !== null) {
    const [, owner = '', repo = '', digits = ''] = github;
    const number = positiveNumber(digits);
    return number === null
      ? null
      : {
          kind: 'github',
          host: GITHUB_HOST,
          path: `${owner}/${repo}`,
          owner,
          repo,
          number,
          url,
        };
  }
  const gitlab = GITLAB_MERGE_REQUEST_URL.exec(url);
  if (gitlab === null) {
    return null;
  }
  const [, rawHost = '', path = '', digits = ''] = gitlab;
  const host = rawHost.toLowerCase();
  const number = positiveNumber(digits);
  if (number === null || host === GITHUB_HOST) {
    return null;
  }
  return { kind: 'gitlab', host, path, ...splitPath(path), number, url };
}

/**
 * The ref a stored or wire row stands for. A row without `kind` is read by
 * its URL, and one without a readable URL is the GitHub pull request its owner
 * and repo name.
 */
export function pullRequestRefOf(row: PullRequestIdentity): PullRequestRef {
  if (
    row.kind === 'gitlab' &&
    row.host !== undefined &&
    row.path !== undefined
  ) {
    return {
      kind: 'gitlab',
      host: row.host.toLowerCase(),
      path: row.path,
      owner: row.owner,
      repo: row.repo,
      number: row.number,
      url: row.url ?? '',
    };
  }
  const parsed = row.url === undefined ? null : parsePullRequestUrl(row.url);
  if (parsed !== null && parsed.kind === 'gitlab') {
    return parsed;
  }
  return {
    kind: 'github',
    host: GITHUB_HOST,
    path: `${row.owner}/${row.repo}`,
    owner: row.owner,
    repo: row.repo,
    number: row.number,
    url: row.url ?? '',
  };
}

/**
 * The identity two captures of the same pull request share: `owner/repo#n` on
 * GitHub and `host/path!n` on GitLab, so a GitHub pull
 * request and a merge request with the same path and number stay apart.
 */
export function pullRequestKey(row: PullRequestIdentity): string {
  const ref = pullRequestRefOf(row);
  return ref.kind === 'gitlab'
    ? `${ref.host}/${ref.path}!${ref.number}`
    : `${row.owner}/${row.repo}#${row.number}`;
}

/** {@link pullRequestKey} case-folded: both hosts resolve paths in any case. */
export function pullRequestOutcomeKey(row: PullRequestIdentity): string {
  return pullRequestKey(row).toLowerCase();
}

/** One key per repository across both hosts: GitHub `acme/web` and GitLab `acme/web` are two. */
export function pullRequestRepositoryKey(row: PullRequestIdentity): string {
  const ref = pullRequestRefOf(row);
  return `${ref.kind}:${ref.host}/${ref.path}`.toLowerCase();
}

/** `#87` or `!42`; with `withRepo`, `web#87` or `web!42`, for a thread across repositories. */
export function pullRequestLabel(
  row: PullRequestIdentity,
  withRepo = false,
): string {
  const sign = pullRequestRefOf(row).kind === 'gitlab' ? '!' : '#';
  return `${withRepo ? row.repo : ''}${sign}${row.number}`;
}

/** The optional fields a GitLab row is stored with; nothing for a GitHub one. */
export function storedRefFields(
  ref: PullRequestRef,
): Pick<PullRequestIdentity, 'kind' | 'host' | 'path'> {
  return ref.kind === 'gitlab'
    ? { kind: ref.kind, host: ref.host, path: ref.path }
    : {};
}
