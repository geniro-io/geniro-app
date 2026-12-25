import type { PullRequestWait } from '../../agents/chat.types';
import type { PullRequestRef } from '../../agents/utils/pull-request-ref';
import type { RunStatus } from '../../runs/runs.types';

/** How long a thread's own watcher on a pull request may speak first. */
export const AGENT_WATCH_MS = 3 * 60_000;
/** A usage limit is waited out this much longer than its reset. */
export const LIMIT_GRACE_MS = 2 * 60_000;

/** What a thread is doing, as far as it decides whether news may open a turn. */
export interface ThreadFacts {
  status: RunStatus;
  /** The usage limit its last error reports: when it lifts, null when it did not say. */
  limit: { liftsAt: number | null } | null;
  /** Its team goes on by itself once the limit lifts. */
  continuesItself: boolean;
  held: boolean;
  question: boolean;
  working: boolean;
  /** A monitor of its own names this pull request. */
  watches: boolean;
  /** When the checks of this commit were over. */
  checksOverAt: number;
  folderGone: boolean;
}

export type ThreadGate =
  | { open: true }
  | { open: false; waitsFor: PullRequestWait; until: number | null }
  /** Its folder is gone: only the user can help. */
  | { open: false; waitsFor: null };

const closed = (
  waitsFor: PullRequestWait,
  until: number | null = null,
): ThreadGate => ({ open: false, waitsFor, until });

/**
 * Whether a thread may be sent its pull request's news now, first reason
 * first. `pressed` is the user's own Send to agent or Try again, which passes a
 * stop, a failure and the thread's own watcher, never a question or a turn at
 * work.
 */
export function threadGate(
  facts: ThreadFacts,
  now: number,
  pressed = false,
): ThreadGate {
  if (!pressed) {
    if (facts.status === 'cancelled') {
      return closed('stopped');
    }
    if (facts.limit !== null || facts.continuesItself) {
      const liftsAt = facts.limit?.liftsAt ?? null;
      if (facts.continuesItself) {
        return closed('usage_limit', liftsAt);
      }
      if (liftsAt === null) {
        return closed('failed');
      }
      if (now < liftsAt + LIMIT_GRACE_MS) {
        return closed('usage_limit', liftsAt + LIMIT_GRACE_MS);
      }
    } else if (facts.status === 'failed') {
      return closed('failed');
    }
  }
  if (facts.held) {
    return closed('held');
  }
  if (facts.question) {
    return closed('question');
  }
  if (facts.working || facts.status === 'pending') {
    return closed('running_turn');
  }
  const watchedUntil = facts.checksOverAt + AGENT_WATCH_MS;
  if (!pressed && facts.watches && now < watchedUntil) {
    return closed('agent_watches', watchedUntil);
  }
  return facts.folderGone ? { open: false, waitsFor: null } : { open: true };
}

/** Whether a monitor's command or description names this very pull request, by address or by number. */
export function namesPullRequest(text: string, ref: PullRequestRef): boolean {
  const said =
    ref.kind === 'gitlab'
      ? `(?:!|merge_requests/|\\bmr\\s+(?:[a-z-]+\\s+)?)${ref.number}(?!\\d)`
      : `(?:#|/pull/|\\bpr\\s+(?:[a-z-]+\\s+)?)${ref.number}(?!\\d)`;
  return new RegExp(said, 'iu').test(text);
}
