import { describe, expect, it } from 'vitest';

import type { RunGoal, RunGoalCheck } from '../chat.types';
import { isProven, proofCountOf } from './goal-check-rules';

const CHECK: RunGoalCheck = {
  command: 'true',
  folder: '/repo',
  timeoutMinutes: 10,
  setBy: 'agent',
  setByMember: null,
  approved: true,
  activity: 'none',
  approvalRequestId: null,
  result: 'none',
  lastAttempt: null,
  exitCode: null,
  startedAt: null,
  finishedAt: null,
  touched: [],
  stamp: null,
  stampNote: null,
  proof: 'none',
  neverStale: false,
  proven: false,
};

function goal(
  check?: Partial<RunGoalCheck>,
  extra: Partial<RunGoal> = {},
): RunGoal {
  return {
    id: 'g1',
    text: 'goal',
    source: 'agent',
    status: 'open',
    evidence: null,
    memberId: null,
    createdAt: '2026-12-25T10:00:00.000Z',
    closedAt: null,
    ...(check === undefined ? {} : { check: { ...CHECK, ...check } }),
    ...extra,
  };
}

const SHOWN: RunGoalCheck['shown'] = {
  id: 'a',
  text: 'Look',
  at: '2026-12-25T10:00:00.000Z',
  picture: null,
  page: null,
};
const PROVEN = goal({ proven: true }, { status: 'achieved' });

/** TWIN: `apps/ui/src/renderer/chats/goal-state.spec.ts` holds `proofCount` to the same table. */
describe('proofCountOf', () => {
  it.each<[string, RunGoal, string]>([
    [
      'a command that needs approval',
      goal({ activity: 'waiting_approval' }),
      'waiting',
    ],
    ['a check that failed', goal({ result: 'failed' }), 'failed'],
    ['a check stopped by its limit', goal({ result: 'timed_out' }), 'failed'],
    ['a check that runs', goal({ activity: 'running' }), 'checking'],
    [
      'a check that failed and runs again',
      goal({ activity: 'queued', result: 'failed' }),
      'checking',
    ],
    [
      'a proof out of date',
      goal({ result: 'passed', proof: 'stale' }, { status: 'achieved' }),
      'stale',
    ],
    ['a goal not checked yet', goal({}), 'unproven'],
    [
      'a goal not achieved',
      goal({ result: 'failed' }, { status: 'not_achieved' }),
      'unproven',
    ],
    ['a picture not shown yet', goal({ kind: 'picture' }), 'unproven'],
    ['a picture shown', goal({ kind: 'picture', shown: SHOWN }), 'waiting'],
    [
      'a picture beside a command’s result',
      goal({ kind: 'picture', result: 'failed' }),
      'unproven',
    ],
    [
      'a change the user must answer',
      goal({}, { pendingChange: { kind: 'drop', requestId: 'r' } }),
      'waiting',
    ],
  ])('beside a proven goal, %s', (_name, left, state) => {
    expect(proofCountOf([PROVEN, left])).toEqual({
      proven: 1,
      counted: 2,
      state,
    });
  });

  it('names what waits on the user first, counts no dropped goal and nothing with no check', () => {
    expect(
      proofCountOf([
        goal({ result: 'failed' }),
        goal({ activity: 'waiting_approval' }),
        goal({}, { status: 'dropped' }),
        goal(undefined, { status: 'achieved' }),
      ]),
    ).toEqual({ proven: 1, counted: 3, state: 'waiting' });
    expect(proofCountOf([PROVEN])?.state).toBe('proven');
    expect(proofCountOf([goal(), goal({}, { status: 'dropped' })])).toBeNull();
  });
});

describe('isProven', () => {
  /** What a build that knows commands alone can leave on a goal the user decides. */
  const ran = {
    result: 'passed',
    proof: 'current',
    neverStale: false,
  } as const;

  it.each(['picture', 'page', 'person'] as const)(
    'a passed command never proves a goal by %s: only the user’s close does',
    (kind) => {
      const check = { kind, ...ran };
      expect(isProven({ status: 'achieved', closedBy: 'geniro' }, check)).toBe(
        false,
      );
      expect(isProven({ status: 'achieved', closedBy: 'user' }, check)).toBe(
        true,
      );
    },
  );

  it('a passed command proves a goal by a command, on a row with no kind too', () => {
    for (const kind of ['command', null] as const) {
      expect(
        isProven({ status: 'achieved', closedBy: 'geniro' }, { kind, ...ran }),
      ).toBe(true);
    }
  });
});
