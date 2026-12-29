import type { PullRequestLandingChecks } from '../shared/contracts';
import { httpsUrlOrNull, objectOf } from './pull-request-fields';
import type {
  FollowedCheck,
  FollowedCheckState,
} from './pull-request-follow-reader';

/** The fields both the row and the follow query select for one check context. */
export function githubContextFields(number: number): string {
  return `__typename ... on CheckRun { databaseId name status conclusion detailsUrl isRequired(pullRequestNumber: ${number}) checkSuite { workflowRun { databaseId event workflow { name } } } } ... on StatusContext { id context state targetUrl isRequired(pullRequestNumber: ${number}) }`;
}

export const GITHUB_SUITE_FIELDS =
  'status conclusion workflowRun { databaseId }';

const CONCLUSIONS: Record<string, FollowedCheckState> = {
  SUCCESS: 'passed',
  NEUTRAL: 'skipped',
  SKIPPED: 'skipped',
  STALE: 'skipped',
  FAILURE: 'failed',
  TIMED_OUT: 'failed',
  STARTUP_FAILURE: 'failed',
  ACTION_REQUIRED: 'waits',
  CANCELLED: 'cancelled',
};

const STATUS_STATES: Record<string, FollowedCheckState> = {
  SUCCESS: 'passed',
  FAILURE: 'failed',
  ERROR: 'failed',
};

/** Anything not in the table, a new state of GitHub's included, has not finished. */
function stateIn(
  table: Record<string, FollowedCheckState>,
  key: unknown,
): FollowedCheckState {
  return typeof key === 'string' && Object.hasOwn(table, key)
    ? (table[key] as FollowedCheckState)
    : 'running';
}

interface WorkflowRun {
  id: number;
  event: string;
  workflow: string;
}

function workflowRunOf(node: Record<string, unknown>): WorkflowRun | null {
  const run = objectOf(objectOf(node.checkSuite)?.workflowRun);
  const workflow = objectOf(run?.workflow)?.name;
  return typeof run?.databaseId === 'number' &&
    typeof run.event === 'string' &&
    typeof workflow === 'string'
    ? { id: run.databaseId, event: run.event, workflow }
    : null;
}

function checkOf(node: Record<string, unknown>): FollowedCheck {
  const required = node.isRequired === true;
  const isStatus = node.__typename === 'StatusContext';
  const state = isStatus
    ? stateIn(STATUS_STATES, node.state)
    : node.status === 'COMPLETED'
      ? stateIn(CONCLUSIONS, node.conclusion)
      : 'running';
  const id = isStatus ? node.id : node.databaseId;
  const name = isStatus ? node.context : node.name;
  return {
    id: typeof id === 'string' || typeof id === 'number' ? String(id) : '',
    name: typeof name === 'string' ? name : '',
    url: httpsUrlOrNull(isStatus ? node.targetUrl : node.detailsUrl),
    required,
    state: state === 'failed' && !required ? 'optional-failed' : state,
  };
}

/**
 * The checks of a commit, without the ones a newer run of the same workflow and
 * event replaced: a cancelled run would otherwise stand beside its successor for
 * as long as the commit does.
 */
export function githubChecks(nodes: readonly unknown[]): FollowedCheck[] {
  const listed = nodes.flatMap((node) => {
    const row = objectOf(node);
    return row === null ? [] : [{ row, run: workflowRunOf(row) }];
  });
  const keyOf = ({ row, run }: (typeof listed)[number]): string | null =>
    run === null
      ? null
      : JSON.stringify([run.workflow, run.event, row.name ?? '']);
  const newest = new Map<string, number>();
  for (const entry of listed) {
    const key = keyOf(entry);
    if (key !== null && entry.run !== null) {
      newest.set(key, Math.max(newest.get(key) ?? 0, entry.run.id));
    }
  }
  return listed
    .filter((entry) => {
      const key = keyOf(entry);
      return key === null || entry.run?.id === newest.get(key);
    })
    .map(({ row }) => checkOf(row));
}

/**
 * What a commit's check suites say beside its checks. Only a suite with a
 * workflow run counts: an app's suite nothing runs under stays QUEUED for good.
 */
export function githubSuites(nodes: readonly unknown[]): {
  running: boolean;
  waits: boolean;
} {
  const suites = nodes.flatMap((node) => {
    const row = objectOf(node);
    return row !== null && objectOf(row.workflowRun) !== null ? [row] : [];
  });
  return {
    running: suites.some((suite) => suite.status !== 'COMPLETED'),
    waits: suites.some((suite) => suite.conclusion === 'ACTION_REQUIRED'),
  };
}

export function githubLandingChecks(
  checks: readonly FollowedCheck[],
  suites: ReturnType<typeof githubSuites>,
): PullRequestLandingChecks {
  const some = (test: (check: FollowedCheck) => boolean): boolean =>
    checks.some(test);
  if (suites.running || some((check) => check.state === 'running')) {
    return 'running';
  }
  if (some((check) => check.state === 'failed')) {
    return 'failed';
  }
  if (suites.waits || some((check) => check.state === 'waits')) {
    return 'waits-for-press';
  }
  if (some((check) => check.state === 'cancelled' && check.required)) {
    return 'cancelled';
  }
  if (
    some(
      (check) =>
        check.state === 'optional-failed' || check.state === 'cancelled',
    )
  ) {
    return 'optional-failed';
  }
  if (some((check) => check.state === 'passed')) {
    return 'passed';
  }
  return some((check) => check.state === 'skipped') ? 'skipped' : 'none';
}
