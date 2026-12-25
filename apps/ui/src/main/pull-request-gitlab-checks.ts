import type { PullRequestLanding, PullRequestState } from '../shared/contracts';
import { objectOf } from './pull-request-fields';
import type { FollowedCheckState } from './pull-request-follow-reader';
import type { ProviderContext } from './pull-requests';

export const MERGE_REQUEST_STATES: Record<string, PullRequestState> = {
  opened: 'open',
  locked: 'open',
  merged: 'merged',
  closed: 'closed',
};

/** The project path as the GraphQL API knows it, without the host's own subfolder. */
export function apiPath(path: string, subfolder: string): string {
  return subfolder !== '' && path.toLowerCase().startsWith(`${subfolder}/`)
    ? path.slice(subfolder.length + 1)
    : path;
}

/** Merge statuses under which GitLab has not looked for a conflict yet. */
const UNCHECKED = new Set(['UNCHECKED', 'CHECKING', 'PREPARING']);

export function gitlabUnchecked(row: Record<string, unknown>): boolean {
  return (
    typeof row.detailedMergeStatus === 'string' &&
    UNCHECKED.has(row.detailedMergeStatus)
  );
}

export function gitlabConflict(row: Record<string, unknown>): boolean | null {
  return gitlabUnchecked(row) || typeof row.conflicts !== 'boolean'
    ? null
    : row.conflicts;
}

/** Reading one merge request over REST is what starts GitLab's merge check. */
export async function startMergeCheck(
  run: ProviderContext['run'],
  host: string,
  path: string,
  number: number,
): Promise<void> {
  await run([
    'api',
    '--hostname',
    host,
    `projects/${encodeURIComponent(path)}/merge_requests/${number}`,
  ]);
}

const JOB_STATES: Record<string, FollowedCheckState> = {
  SUCCESS: 'passed',
  MANUAL: 'waits',
  SKIPPED: 'skipped',
  CANCELED: 'cancelled',
};

export function gitlabJobState(
  status: unknown,
  allowFailure: boolean,
): FollowedCheckState {
  if (status === 'FAILED') {
    return allowFailure ? 'optional-failed' : 'failed';
  }
  return typeof status === 'string' && Object.hasOwn(JOB_STATES, status)
    ? (JOB_STATES[status] as FollowedCheckState)
    : 'running';
}

/**
 * Whether nothing runs in a pipeline, by its own status. `MANUAL` waits for a
 * person and `SCHEDULED` for a clock, but a job that already failed is over
 * either way. A status not named here has not finished.
 */
export function gitlabPipelineFinished(
  status: unknown,
  failedRequired: boolean,
): boolean {
  switch (status) {
    case 'SUCCESS':
    case 'FAILED':
    case 'CANCELED':
    case 'SKIPPED':
    case 'MANUAL':
      return true;
    case 'SCHEDULED':
      return failedRequired;
    default:
      return false;
  }
}

export function gitlabLandingChecks(
  headPipeline: unknown,
): PullRequestLanding['checks'] {
  const pipeline = objectOf(headPipeline);
  if (pipeline === null) {
    return 'none';
  }
  const jobs = objectOf(pipeline.jobs)?.nodes;
  const failedRequired =
    Array.isArray(jobs) &&
    jobs.some((job) => {
      const row = objectOf(job);
      return row?.status === 'FAILED' && row.allowFailure === false;
    });
  switch (pipeline.status) {
    case 'SUCCESS':
      return pipeline.warnings === true ? 'optional-failed' : 'passed';
    case 'FAILED':
      return 'failed';
    case 'CANCELED':
      return 'cancelled';
    case 'SKIPPED':
      return 'skipped';
    case 'MANUAL':
      return failedRequired ? 'failed' : 'waits-for-press';
    case 'SCHEDULED':
      return failedRequired ? 'failed' : 'running';
    default:
      return 'running';
  }
}
