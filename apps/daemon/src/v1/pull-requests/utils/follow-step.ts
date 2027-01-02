import {
  PULL_REQUEST_MAX_TRIES,
  type PullRequestFollowPhase,
  type PullRequestNeedsUser,
  type PullRequestProblem,
  type PullRequestWait,
} from '../../agents/chat.types';
import { greenIsNews } from '../../agents/utils/pull-request-news-text';
import type { ReadingTrack, ReadingVerdict } from './reading-verdict';
import type { ThreadGate } from './thread-gate';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** How long the agent may be done before unchanged trouble means it changed nothing. */
export const NO_PUSH_AFTER_MS = 5 * MINUTE_MS;
/** Without a person in the thread for this long, geniro calls once and stops. */
export const UNATTENDED_AFTER_MS = 7 * DAY_MS;

const READ_SOON_MS = MINUTE_MS;
const READ_CALM_MS = 5 * MINUTE_MS;
export const READ_RARELY_MS = 30 * MINUTE_MS;
const YOUNG_COMMIT_MS = 10 * MINUTE_MS;

/** What a followed pull request's record says before a reading. */
export interface FollowState extends ReadingTrack {
  phase: PullRequestFollowPhase;
  waitsFor: PullRequestWait | null;
  needsUser: PullRequestNeedsUser | null;
  problem: PullRequestProblem | null;
  tries: number;
  toldKey: string | null;
  toldNames: readonly string[];
  toldSha: string | null;
  greenSha: string | null;
  greenSkipped: readonly string[];
  sendNow: boolean;
  startFailures: number;
  openedAt: string;
  personAt: string | null;
}

export interface StepFacts {
  gate: ThreadGate;
  fixOn: boolean;
  /** A wake for this thread is still on its way. */
  waking: boolean;
  /** When the thread last became free; null while it works. */
  freeSince: number | null;
  updatedAt: string;
}

export interface FollowStep {
  patch: Partial<Omit<FollowState, 'toldNames' | 'greenSkipped'>> & {
    toldNames?: readonly string[];
  };
  /** `send`: open the thread a turn. `call`: the user is needed. */
  action: 'none' | 'send' | 'call' | 'end';
  nextReadAt: number | null;
}

/** A merged or closed pull request is not read again. */
export const ENDED_FOLLOW = {
  phase: 'ended',
  waitsFor: null,
  needsUser: null,
  problem: null,
  sendNow: false,
  tries: 0,
} as const satisfies FollowStep['patch'];

export function isUnattended(
  follow: Pick<FollowState, 'openedAt' | 'personAt'>,
  now: number,
): boolean {
  return (
    now - Date.parse(follow.personAt ?? follow.openedAt) >= UNATTENDED_AFTER_MS
  );
}

/** What one reading of a followed pull request changes, and what geniro does about it. */
export function followStep(
  follow: FollowState,
  verdict: ReadingVerdict,
  facts: StepFacts,
  now: number,
): FollowStep {
  if (verdict.kind === 'ended') {
    return {
      patch: { ...ENDED_FOLLOW, toldNames: [] },
      action: 'end',
      nextReadAt: null,
    };
  }
  const { track } = verdict;
  const sameCommit = follow.headSha === track.headSha;
  const phase = standingPhase(follow, facts, track.headSha);
  const unattended = isUnattended(follow, now);
  const young = now - Date.parse(track.headSeenAt ?? '') < YOUNG_COMMIT_MS;
  const cadence = unattended
    ? READ_RARELY_MS
    : verdict.kind === 'wait' || young
      ? READ_SOON_MS
      : now - Date.parse(facts.updatedAt) >= DAY_MS
        ? READ_RARELY_MS
        : READ_CALM_MS;
  const step = (
    action: FollowStep['action'],
    patch: FollowStep['patch'],
    nextReadAt: number | null = null,
  ): FollowStep => ({
    patch: { ...track, phase, ...patch },
    action,
    nextReadAt: Math.min(now + cadence, nextReadAt ?? Infinity),
  });
  const cleared = {
    phase: phase === 'owed' || phase === 'told' ? phase : 'watching',
    waitsFor: null,
    needsUser: null,
  } as const;
  if (verdict.kind === 'wait') {
    return step('none', {
      ...cleared,
      problem: sameCommit ? follow.problem : null,
    });
  }
  const settled = {
    phase: 'watching',
    waitsFor: null,
    needsUser: null,
    problem: null,
    sendNow: false,
  } as const;
  if (verdict.kind === 'neutral') {
    return step('none', {
      ...settled,
      ...(verdict.conflictFree ? { toldKey: null } : {}),
    });
  }
  if (verdict.kind === 'healthy') {
    const passed = new Set(verdict.passed);
    const fixed =
      facts.freeSince !== null &&
      track.headSha !== follow.toldSha &&
      follow.toldNames.every((name) => passed.has(name));
    const healthy = {
      ...settled,
      toldKey: null,
      ...(fixed ? { tries: 0, toldNames: [] } : {}),
    };
    if (
      verdict.green === null ||
      !greenIsNews(follow, verdict.green) ||
      !facts.fixOn ||
      unattended ||
      follow.startFailures >= PULL_REQUEST_MAX_TRIES
    ) {
      return step('none', healthy);
    }
    if (phase === 'owed' && follow.problem === null) {
      return step('none', { ...healthy, phase: 'owed' });
    }
    return facts.gate.open
      ? step('send', { ...healthy, phase: 'owed' })
      : step(
          'none',
          healthy,
          facts.gate.waitsFor === null ? null : facts.gate.until,
        );
  }
  const { key, trouble } = verdict;
  const problem = trouble.failed.length > 0 ? 'checks' : 'conflict';
  const told = key === follow.toldKey;
  if (!facts.fixOn && !follow.sendNow) {
    if (told && phase === 'told' && facts.freeSince === null) {
      return step('none', { problem });
    }
    return step('none', {
      phase: 'watching',
      waitsFor: 'off',
      needsUser: null,
      problem,
    });
  }
  if (phase === 'owed') {
    return step('none', { problem });
  }
  const call = (needsUser: PullRequestNeedsUser): FollowStep =>
    step('call', {
      phase: 'needs_user',
      waitsFor: null,
      needsUser,
      problem,
      sendNow: false,
    });
  const { gate } = facts;
  if (!gate.open && gate.waitsFor !== null) {
    if (told && gate.waitsFor === 'running_turn' && !follow.sendNow) {
      return step('none', { problem });
    }
    return step(
      'none',
      {
        phase: 'waiting',
        waitsFor: gate.waitsFor,
        needsUser: null,
        problem,
        // The limit cut off the turn that had this news: it goes out again.
        ...(gate.waitsFor === 'usage_limit' ? { toldKey: null } : {}),
      },
      gate.until,
    );
  }
  if (unattended && !follow.sendNow) {
    return call('unattended');
  }
  if (!gate.open) {
    return call('folder');
  }
  if (follow.startFailures >= PULL_REQUEST_MAX_TRIES) {
    return call('start_failed');
  }
  if (follow.sendNow) {
    return step('send', {
      phase: 'owed',
      waitsFor: null,
      needsUser: null,
      problem,
    });
  }
  if (told) {
    const doneAt = (facts.freeSince ?? now) + NO_PUSH_AFTER_MS;
    return now >= doneAt
      ? call(follow.tries >= PULL_REQUEST_MAX_TRIES ? 'tries' : 'no_push')
      : step(
          'none',
          {
            // A person's own message started the count again: nothing is being tried.
            ...(phase === 'waiting'
              ? { phase: follow.tries > 0 ? 'told' : 'watching' }
              : {}),
            waitsFor: null,
            problem,
          },
          doneAt,
        );
  }
  return follow.tries >= PULL_REQUEST_MAX_TRIES
    ? call('tries')
    : step('send', { phase: 'owed', waitsFor: null, needsUser: null, problem });
}

/**
 * The phase the record is still in: what the agent was told, or what was on its
 * way, is about one commit, and news whose wake is gone is not on its way.
 */
function standingPhase(
  follow: FollowState,
  facts: StepFacts,
  headSha: string | null,
): PullRequestFollowPhase {
  if (
    (follow.phase === 'told' && follow.toldSha !== headSha) ||
    (follow.phase === 'owed' && (follow.headSha !== headSha || !facts.waking))
  ) {
    return 'watching';
  }
  return follow.phase;
}
