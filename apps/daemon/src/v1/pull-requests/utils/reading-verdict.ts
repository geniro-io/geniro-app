import { createHash } from 'node:crypto';

import type { PullRequestReading } from '../../agents/chat.types';
import {
  checkName,
  type PullRequestFindings,
} from '../../agents/utils/pull-request-news-text';

const MINUTE_MS = 60_000;
/** Two readings this far apart must agree before a commit is judged. */
export const SETTLED_AFTER_MS = MINUTE_MS;
/** A commit no check was ever listed for has no CI once its pull request has been still this long. */
export const NO_CHECKS_AFTER_MS = 5 * MINUTE_MS;
export const CONFLICT_UNKNOWN_MAX_MS = 10 * MINUTE_MS;
/** Checks none of which moved for this long no longer hold back what already failed. */
export const STUCK_CHECKS_AFTER_MS = 60 * MINUTE_MS;

/** What earlier readings of the pull request left. */
export interface ReadingTrack {
  headSha: string | null;
  headSeenAt: string | null;
  settledKey: string | null;
  settledAt: string | null;
  checksKey: string | null;
  checksAt: string | null;
}

export type ReadingVerdict =
  /** Merged, closed, or another account's: nothing is read again. */
  | { kind: 'ended' }
  /** The host is not done, or the reading is too young to act on. */
  | { kind: 'wait'; track: ReadingTrack; checksOver: boolean }
  /** Nothing to fix, for certain. `passed` are the checks that did; `green` is null where none did or one waits for a person. */
  | {
      kind: 'healthy';
      track: ReadingTrack;
      passed: string[];
      key: string;
      green: PullRequestFindings | null;
    }
  /** Neither good nor bad: a cancelled check, a conflict the host cannot tell. */
  | { kind: 'neutral'; track: ReadingTrack; conflictFree: boolean }
  | {
      kind: 'news';
      track: ReadingTrack;
      key: string;
      trouble: PullRequestFindings;
    };

function digest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value))
    .digest('hex')
    .slice(0, 32);
}

/** When a key was first read: it keeps its time while it stays the same. */
function since(
  key: string,
  before: string | null,
  beforeAt: string | null,
  now: number,
): string {
  return key === before && beforeAt !== null
    ? beforeAt
    : new Date(now).toISOString();
}

const ageOf = (at: string, now: number): number => now - Date.parse(at);

/**
 * What one reading says once it is set beside the ones before it. A branch that
 * is only behind its base is in no part of a reading, so it decides nothing.
 */
export function readingVerdict(
  before: ReadingTrack,
  reading: PullRequestReading,
  now: number,
): ReadingVerdict {
  if (reading.state !== 'open' || reading.author !== reading.viewer) {
    return { kind: 'ended' };
  }
  const { checks, conflict, headSha } = reading;
  const states = checks.list
    .map((check) => [check.id, check.state])
    .sort(([a = ''], [b = '']) => (a < b ? -1 : a > b ? 1 : 0));
  const checksKey = digest([headSha, states]);
  const settledKey = digest([
    checksKey,
    checks.finished,
    checks.waitsForPress,
    checks.cancelled,
    conflict,
  ]);
  const track: ReadingTrack = {
    headSha,
    headSeenAt: since(headSha, before.headSha, before.headSeenAt, now),
    checksKey,
    checksAt: since(checksKey, before.checksKey, before.checksAt, now),
    settledKey,
    settledAt: since(settledKey, before.settledKey, before.settledAt, now),
  };
  const failed = checks.list.filter(
    (check) =>
      check.state === 'failed' ||
      (reading.host === 'github' && check.state === 'optional-failed'),
  );
  const running = checks.list.filter((check) => check.state === 'running');
  const listed = checks.list.length > 0;
  const over =
    checks.finished &&
    (listed || ageOf(reading.updatedAt, now) >= NO_CHECKS_AFTER_MS);
  const stuck =
    !checks.finished &&
    (failed.length > 0 || conflict === true) &&
    ageOf(track.checksAt ?? '', now) >= STUCK_CHECKS_AFTER_MS;
  const settledFor = ageOf(track.settledAt ?? '', now);
  if (
    (!over && !stuck) ||
    settledFor < SETTLED_AFTER_MS ||
    (conflict === null && settledFor < CONFLICT_UNKNOWN_MAX_MS)
  ) {
    return { kind: 'wait', track, checksOver: over };
  }
  if (failed.length > 0 || conflict === true) {
    return {
      kind: 'news',
      track,
      key: digest([
        headSha,
        failed.map((check) => check.id).sort(),
        conflict === true,
      ]),
      trouble: {
        host: reading.host,
        sha: headSha,
        base: reading.base,
        failed: failed.map(({ name, url, required }) => ({
          name,
          url,
          required,
        })),
        conflict: conflict === true,
        stuck: stuck ? running.map((check) => check.name) : [],
        green: null,
      },
    };
  }
  if (conflict === null || checks.cancelled || !checks.complete) {
    return { kind: 'neutral', track, conflictFree: conflict === false };
  }
  const passed = checks.list.filter((check) => check.state === 'passed');
  const count = (state: (typeof checks.list)[number]['state']): number =>
    checks.list.filter((check) => check.state === state).length;
  return {
    kind: 'healthy',
    track,
    passed: passed.map((check) => checkName(check.name)),
    key: digest([headSha, 'green']),
    green:
      passed.length > 0 && !checks.waitsForPress
        ? {
            host: reading.host,
            sha: headSha,
            base: reading.base,
            failed: [],
            conflict: false,
            stuck: [],
            green: {
              passed: passed.length,
              skipped: count('skipped'),
              allowedToFail: count('optional-failed'),
              notStarted: count('waits'),
            },
          }
        : null,
  };
}
