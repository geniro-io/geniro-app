import type { PullRequestRef } from '../shared/contracts';

/** The GitLab identity a row carries, when it carries one; a GitHub row has none. */
export function refHostFields(row: {
  kind?: unknown;
  host?: unknown;
  path?: unknown;
}): Pick<PullRequestRef, 'kind' | 'host' | 'path'> {
  return row.kind === 'gitlab' &&
    typeof row.host === 'string' &&
    typeof row.path === 'string'
    ? { kind: 'gitlab', host: row.host, path: row.path }
    : {};
}

/**
 * One pull request a daemon listing names, or nothing when it names none.
 *
 * TWIN PARSER: `RunPullRequestSchema` and `PullRequestRefSchema` in the daemon.
 */
export function readRef(entry: unknown): PullRequestRef[] {
  if (typeof entry !== 'object' || entry === null) {
    return [];
  }
  const row = entry as Record<string, unknown>;
  return typeof row.owner === 'string' &&
    typeof row.repo === 'string' &&
    typeof row.number === 'number' &&
    typeof row.url === 'string'
    ? [
        {
          owner: row.owner,
          repo: row.repo,
          number: row.number,
          url: row.url,
          ...refHostFields(row),
        },
      ]
    : [];
}
