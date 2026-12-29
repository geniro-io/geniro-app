import type { PullRequestInfo, PullRequestLanding } from './contracts';

/** A pull request nobody touched for this long has had its chance to start CI. */
const NO_CHECKS_YET_MS = 5 * 60_000;

/** Whether CI still runs, or has yet to start: right after a push a host lists no check and calls the merge clean. */
export function checksUnderWay(
  info: Pick<PullRequestInfo, 'updatedAt'>,
  landing: PullRequestLanding,
  now: number,
): boolean {
  return (
    landing.checks === 'running' ||
    (landing.checks === 'none' &&
      !(now - Date.parse(info.updatedAt) >= NO_CHECKS_YET_MS))
  );
}

/** `skip-review`: only past the missing review, on a host that lets this account do so. */
export type MergeOffer = 'merge' | 'skip-review';

const MERGEABLE_CHECKS: ReadonlySet<PullRequestLanding['checks']> = new Set([
  'passed',
  'optional-failed',
  'skipped',
  'none',
]);

/**
 * The merge the user may be offered now, or null. The one answer to it: the row
 * draws its button by it, and Electron main asks it again right before the
 * command.
 */
export function mergeOfferOf(
  info: PullRequestInfo,
  now: number,
): MergeOffer | null {
  const { landing } = info;
  if (
    info.state !== 'open' ||
    info.isDraft ||
    landing === null ||
    landing === undefined ||
    landing.conflict !== false ||
    landing.rule !== 'clear' ||
    !landing.mayMerge ||
    !MERGEABLE_CHECKS.has(landing.checks) ||
    checksUnderWay(info, landing, now)
  ) {
    return null;
  }
  switch (landing.review) {
    case 'changes-requested':
      return null;
    case 'required':
      return landing.maySkipReview ? 'skip-review' : null;
    default:
      return 'merge';
  }
}
