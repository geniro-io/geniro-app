import { describe, expect, it } from 'vitest';

import type { GoalStatus, ThreadOutcomeKind } from '../chat.types';
import {
  openGoalsRefusal,
  outcomeDivergesFromGoals,
  outcomeKindFromGoals,
  readThreadOutcome,
  threadOutcomeOf,
} from './run-goals';

const goals = (...statuses: GoalStatus[]) =>
  statuses.map((status) => ({ status }));

describe('outcomeKindFromGoals', () => {
  it('reads all achieved as success, some as partial, none as failed', () => {
    expect(outcomeKindFromGoals(goals('achieved', 'achieved'))).toBe('success');
    expect(outcomeKindFromGoals(goals('achieved', 'not_achieved'))).toBe(
      'partial',
    );
    expect(outcomeKindFromGoals(goals('not_achieved', 'not_achieved'))).toBe(
      'failed',
    );
  });

  it('gives no outcome while a goal is open, and leaves dropped ones out', () => {
    expect(outcomeKindFromGoals(goals('achieved', 'open'))).toBeNull();
    expect(outcomeKindFromGoals(goals('not_achieved', 'open'))).toBeNull();
    expect(outcomeKindFromGoals(goals('achieved', 'dropped'))).toBe('success');
  });

  it('has no outcome without a counted goal', () => {
    expect(outcomeKindFromGoals([])).toBeNull();
    expect(outcomeKindFromGoals(goals('dropped'))).toBeNull();
  });
});

const recordedAs = (kind: ThreadOutcomeKind) => ({
  kind,
  summary: 'done',
  source: 'recorded' as const,
  seq: 9,
});

describe('readThreadOutcome', () => {
  it('still reads an outcome stored before it could say what the user must do', () => {
    expect(
      threadOutcomeOf(
        readThreadOutcome(
          JSON.stringify({
            kind: 'success',
            summary: 'done',
            source: 'recorded',
            seq: 9,
            at: '2026-12-04T12:00:00.000Z',
          }),
        ),
        [],
      ),
    ).toMatchObject({ kind: 'success', needsYou: null, mainPage: null });
  });
});

describe('threadOutcomeOf', () => {
  it('prefers the recorded outcome over the goals', () => {
    expect(threadOutcomeOf(recordedAs('abandoned'), goals('achieved'))).toEqual(
      {
        ...recordedAs('abandoned'),
        at: null,
        divergesFromGoals: false,
        needsYou: null,
        mainPage: null,
      },
    );
    expect(threadOutcomeOf(null, goals('achieved'))).toEqual({
      kind: 'success',
      summary: null,
      source: 'goals',
      seq: null,
      at: null,
      divergesFromGoals: false,
      needsYou: null,
      mainPage: null,
    });
    expect(threadOutcomeOf(null, [])).toBeNull();
  });

  it('serves what the user must do and the main page as recorded, empty kept apart from not said', () => {
    expect(
      threadOutcomeOf(
        { ...recordedAs('success'), needsYou: '', mainPage: 'accept-1' },
        [],
      ),
    ).toMatchObject({ needsYou: '', mainPage: 'accept-1' });
    expect(
      threadOutcomeOf(
        { ...recordedAs('success'), needsYou: 'Merge PR #87.' },
        [],
      ),
    ).toMatchObject({ needsYou: 'Merge PR #87.', mainPage: null });
  });

  it('dates a recorded outcome by its row, and one the goals derive by the last counted goal to close', () => {
    expect(
      threadOutcomeOf(
        { ...recordedAs('success'), at: '2026-12-04T12:00:00.000Z' },
        [],
      )?.at,
    ).toBe('2026-12-04T12:00:00.000Z');
    expect(
      threadOutcomeOf(null, [
        { status: 'achieved', closedAt: '2026-12-04T11:54:58.583Z' },
        { status: 'achieved', closedAt: '2026-12-04T11:55:01.531Z' },
        { status: 'not_achieved', closedAt: '2026-12-04T11:55:00.476Z' },
        { status: 'dropped', closedAt: '2026-12-04T13:00:00.000Z' },
      ])?.at,
    ).toBe('2026-12-04T11:55:01.531Z');
  });

  it('marks a recorded success that a goal not achieved or still open contradicts', () => {
    expect(
      threadOutcomeOf(recordedAs('success'), goals('achieved', 'not_achieved'))
        ?.divergesFromGoals,
    ).toBe(true);
    expect(
      threadOutcomeOf(recordedAs('success'), goals('achieved', 'open'))
        ?.divergesFromGoals,
    ).toBe(true);
  });

  it('does not mark a success the goals bear out, nor any other outcome', () => {
    expect(
      threadOutcomeOf(recordedAs('success'), goals('achieved', 'dropped'))
        ?.divergesFromGoals,
    ).toBe(false);
    expect(threadOutcomeOf(recordedAs('success'), [])?.divergesFromGoals).toBe(
      false,
    );
    expect(
      threadOutcomeOf(recordedAs('partial'), goals('not_achieved'))
        ?.divergesFromGoals,
    ).toBe(false);
    expect(
      threadOutcomeOf(null, goals('achieved', 'not_achieved'))
        ?.divergesFromGoals,
    ).toBe(false);
  });
});

describe('outcomeDivergesFromGoals', () => {
  it('never marks an outcome the goals derived', () => {
    expect(
      outcomeDivergesFromGoals(
        { kind: 'success', source: 'goals' },
        goals('not_achieved'),
      ),
    ).toBe(false);
  });
});

describe('openGoalsRefusal', () => {
  it('lists each id with its text and says how to close it', () => {
    const text = openGoalsRefusal([
      { id: 'g1', text: 'Cover the board' },
      { id: 'g7', text: '  Report  ' },
    ]);

    expect(text).toContain(
      'goals g1 ("Cover the board"), g7 ("Report") are still open',
    );
    expect(text).toContain('goals complete');
  });

  it('speaks of one goal in the singular and cuts a long text', () => {
    const text = openGoalsRefusal([{ id: 'g2', text: 'x'.repeat(200) }]);

    expect(text).toContain(`goal g2 ("${'x'.repeat(80)}…") is still open`);
  });
});
