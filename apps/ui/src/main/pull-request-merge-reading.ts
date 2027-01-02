import type {
  PullRequestInfo,
  PullRequestMergeFacts,
  PullRequestMergeResult,
} from '../shared/contracts';
import { checksUnderWay } from '../shared/pull-request-offer';
import type { PullRequestHostKind } from '../shared/pull-request-ref';
import { HERE } from './pull-request-fields';

export type MergeRefusal = Extract<
  PullRequestMergeResult,
  { status: 'refused' }
>['reason'];

/** One fresh look at a pull request before, or after, it is merged. */
export type MergeReading =
  | { state: 'merged' }
  /** GitLab is merging it at this moment. */
  | { state: 'merging' }
  | { state: 'ready'; facts: Omit<PullRequestMergeFacts, 'account'> }
  | {
      state: 'held';
      headSha: string | null;
      reason: MergeRefusal;
      /** A clause: it follows "GitHub refused:" or stands alone with its first letter raised. */
      why: string;
    }
  | { state: 'unread'; reason: MergeRefusal; why: string };

/** What the merge command itself said, before the pull request is read again. */
export type MergeAnswer =
  | { kind: 'sent' }
  /** It never answered, so the merge may still happen. */
  | { kind: 'silent' }
  | { kind: 'refused'; reason: MergeRefusal; text: string | null };

export const HOST_NAMES: Record<PullRequestHostKind, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
};

const TEXT_MAX = 300;

/** Words someone else wrote, as one visible line. */
export function oneLine(text: string, max = TEXT_MAX): string {
  const line = text.replace(/[\p{C}\s]+/gu, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

const NAMED = 3;
const NAME_MAX = 80;

/** What CI said of the commit, as one sentence; `what` is a check or a job. */
export function checksSentence(
  passed: string,
  failed: readonly string[],
  what: 'check' | 'job',
): string {
  if (failed.length === 0) {
    return passed;
  }
  const names = failed.slice(0, NAMED).map((name) => oneLine(name, NAME_MAX));
  const more = failed.length - names.length;
  const listed =
    more > 0 ? `${names.join(', ')} and ${more} more` : names.join(', ');
  return `${passed}, ${failed.length} optional ${what === 'job' ? (failed.length === 1 ? 'job ' : 'jobs ') : ''}failed: ${listed}`;
}

export function refusedCommand(text: string): string | null {
  const line = oneLine(text);
  return line === '' ? null : line;
}

export const signedOut = (cli: 'gh' | 'glab'): MergeReading => ({
  state: 'unread',
  reason: 'signed-out',
  why: `${cli} is not signed in on ${HERE}`,
});

export const noAnswer = (kind: PullRequestHostKind): MergeReading => ({
  state: 'unread',
  reason: 'failed',
  why: `${HOST_NAMES[kind]} did not answer`,
});

/** Why the user is not offered this merge, by the same fields `mergeOfferOf` reads. */
export function heldReading(
  info: PullRequestInfo,
  kind: PullRequestHostKind,
  now: number,
): MergeReading {
  const host = HOST_NAMES[kind];
  const base = info.baseRefName ?? 'the base branch';
  const held = (
    why: string,
    reason: MergeRefusal = 'blocked',
  ): MergeReading => ({
    state: 'held',
    headSha: info.headRefOid ?? null,
    reason,
    why,
  });
  const { landing } = info;
  if (info.state === 'merged') {
    return { state: 'merged' };
  }
  if (info.state === 'closed') {
    return held('it is closed');
  }
  if (landing === null || landing === undefined) {
    return held(`${host} did not say whether it can merge`);
  }
  if (landing.conflict === true) {
    return held(`it conflicts with ${base}`, 'conflict');
  }
  if (checksUnderWay(info, landing, now)) {
    return held(
      landing.checks === 'none'
        ? 'CI has not started on this commit yet'
        : 'CI is still running',
    );
  }
  if (info.isDraft) {
    return held('it is still a draft');
  }
  switch (landing.checks) {
    case 'failed':
      return held('CI failed');
    case 'cancelled':
      return held('a check was cancelled');
    case 'waits-for-press':
      return held(
        kind === 'github'
          ? 'a check waits for approval on GitHub'
          : 'a job waits for a manual start on GitLab',
      );
    default:
      break;
  }
  if (landing.rule === 'queue') {
    return held(
      `it merges through a ${kind === 'github' ? 'queue' : 'merge train'} on ${host}`,
    );
  }
  if (landing.review === 'changes-requested') {
    return held('a reviewer asked for changes');
  }
  if (landing.rule === 'behind') {
    return held(`its branch is behind ${base}`);
  }
  if (landing.review === 'required') {
    return held('it needs an approving review');
  }
  if (landing.rule === 'blocked') {
    return held(`a rule on ${host} blocks it`);
  }
  if (landing.rule === 'unknown' || landing.conflict === null) {
    return held(`${host} is still checking whether it can merge`);
  }
  return held(`your account can’t merge this on ${host}`, 'no-access');
}
