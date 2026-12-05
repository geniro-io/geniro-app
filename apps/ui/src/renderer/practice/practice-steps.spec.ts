import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PRACTICE,
  EMPTY_PRACTICE_SAMPLE,
  type PracticeProgress,
} from '../../shared/contracts';
import {
  currentStep,
  doneCount,
  hasSampleItems,
  minutesLeft,
  practiceActive,
  practiceSettled,
  reachedSteps,
  type SampleRunFacts,
  withReachedSteps,
} from './practice-steps';

function run(overrides: Partial<SampleRunFacts> = {}): SampleRunFacts {
  return {
    id: 'r1',
    pinnedPosition: null,
    color: null,
    groupId: null,
    ...overrides,
  };
}

function practice(overrides: Partial<PracticeProgress> = {}): PracticeProgress {
  return {
    ...DEFAULT_PRACTICE,
    startedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('reachedSteps', () => {
  it('reads nothing from untouched sample threads', () => {
    expect([...reachedSteps([run()], EMPTY_PRACTICE_SAMPLE)]).toEqual([]);
  });

  it('ticks pin from a pinned position, including position 0', () => {
    const reached = reachedSteps(
      [run(), run({ id: 'r2', pinnedPosition: 0 })],
      EMPTY_PRACTICE_SAMPLE,
    );
    expect([...reached]).toEqual(['pin']);
  });

  it('ticks color from a set color', () => {
    const reached = reachedSteps(
      [run({ color: 'red' })],
      EMPTY_PRACTICE_SAMPLE,
    );
    expect([...reached]).toEqual(['color']);
  });

  it('ticks group only for a group made after the practice started', () => {
    const sample = { ...EMPTY_PRACTICE_SAMPLE, groupIdsAtStart: ['old'] };

    expect([...reachedSteps([run({ groupId: 'old' })], sample)]).toEqual([]);
    expect([...reachedSteps([run({ groupId: 'new' })], sample)]).toEqual([
      'group',
    ]);
  });
});

describe('withReachedSteps', () => {
  it('marks reached steps done and records the new group once', () => {
    const start = practice({
      sample: { ...EMPTY_PRACTICE_SAMPLE, groupIdsAtStart: ['old'] },
    });
    const runs = [run({ pinnedPosition: 1, groupId: 'new' })];

    const next = withReachedSteps(start, runs);

    expect(next?.steps).toEqual({ pin: 'done', group: 'done' });
    expect(next?.sample.groupIds).toEqual(['new']);
    expect(withReachedSteps(next as PracticeProgress, runs)).toBeNull();
  });

  it('turns a skipped step into done when it is reached', () => {
    const start = practice({ steps: { color: 'skipped' } });

    const next = withReachedSteps(start, [run({ color: 'blue' })]);

    expect(next?.steps.color).toBe('done');
  });

  it('records a new group in groupIds even when its step is already done', () => {
    const start = practice({ steps: { group: 'done' } });

    const next = withReachedSteps(start, [run({ groupId: 'g1' })]);

    expect(next?.sample.groupIds).toEqual(['g1']);
  });

  it('returns null when nothing changes', () => {
    expect(withReachedSteps(practice(), [run()])).toBeNull();
    expect(
      withReachedSteps(practice({ steps: { pin: 'done' } }), [
        run({ pinnedPosition: 0 }),
      ]),
    ).toBeNull();
  });
});

describe('step progress', () => {
  it('currentStep is the first step with no state, skipping done and skipped ones', () => {
    expect(currentStep(practice())).toBe('pin');
    expect(currentStep(practice({ steps: { pin: 'done' } }))).toBe('color');
    expect(
      currentStep(practice({ steps: { pin: 'done', color: 'skipped' } })),
    ).toBe('group');
    expect(
      currentStep(
        practice({ steps: { pin: 'done', color: 'skipped', group: 'done' } }),
      ),
    ).toBeNull();
  });

  it('doneCount counts done steps and not skipped ones', () => {
    expect(
      doneCount(practice({ steps: { pin: 'done', color: 'skipped' } })),
    ).toBe(1);
  });

  it('practiceSettled holds once every step is done or skipped', () => {
    expect(practiceSettled(practice({ steps: { pin: 'done' } }))).toBe(false);
    expect(
      practiceSettled(
        practice({ steps: { pin: 'done', color: 'skipped', group: 'done' } }),
      ),
    ).toBe(true);
  });

  it('minutesLeft counts open steps and never drops under one', () => {
    expect(minutesLeft(practice())).toBe(3);
    expect(minutesLeft(practice({ steps: { pin: 'done' } }))).toBe(2);
    expect(
      minutesLeft(
        practice({ steps: { pin: 'done', color: 'done', group: 'done' } }),
      ),
    ).toBe(1);
  });
});

describe('practiceActive', () => {
  it('needs a start and an open outcome', () => {
    expect(practiceActive(practice())).toBe(true);
    expect(practiceActive(DEFAULT_PRACTICE)).toBe(false);
    expect(practiceActive(practice({ outcome: 'kept' }))).toBe(false);
    expect(practiceActive(practice({ outcome: 'removed' }))).toBe(false);
  });
});

describe('hasSampleItems', () => {
  it('is true for a recorded thread, group or folder', () => {
    expect(
      hasSampleItems(
        practice({ sample: { ...EMPTY_PRACTICE_SAMPLE, runIds: ['a'] } }),
      ),
    ).toBe(true);
    expect(
      hasSampleItems(
        practice({ sample: { ...EMPTY_PRACTICE_SAMPLE, groupIds: ['g'] } }),
      ),
    ).toBe(true);
    expect(
      hasSampleItems(
        practice({ sample: { ...EMPTY_PRACTICE_SAMPLE, folder: '/p' } }),
      ),
    ).toBe(true);
  });

  it('is false for an empty sample, and once the items are removed', () => {
    expect(hasSampleItems(practice())).toBe(false);
    expect(
      hasSampleItems(
        practice({
          outcome: 'removed',
          sample: { ...EMPTY_PRACTICE_SAMPLE, runIds: ['a'] },
        }),
      ),
    ).toBe(false);
  });
});
