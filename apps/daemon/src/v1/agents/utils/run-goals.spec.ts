import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { foldThreadMetrics } from '../../stats/utils/thread-metrics-fold';
import {
  CHECK_AGENT,
  CHECK_USER,
  goalChecksDb,
  okGoals,
} from '../__tests__/goal-checks-db';
import type { GoalStatus, ThreadOutcomeKind } from '../chat.types';
import {
  openGoalsRefusal,
  outcomeDivergesFromGoals,
  outcomeKindFromGoals,
  readRunGoals,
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

  it('gives no success to a thread that ended with a goal’s check not proven, in the statistics too', () => {
    const left = [
      { status: 'achieved' as const, unprovenAtTurnEnd: true },
      { status: 'achieved' as const, unprovenAtTurnEnd: null },
    ];
    expect(outcomeKindFromGoals(left)).toBeNull();
    expect(outcomeKindFromGoals(left.slice(1))).toBe('success');

    const outcomes = foldThreadMetrics({
      runs: [{ runId: 'silent' }, { runId: 'proven' }],
      goals: [
        { runId: 'silent', memberId: null, ...left[0]! },
        { runId: 'proven', memberId: null, ...left[1]! },
      ],
      threadOutcomes: [],
      toolCalls: [],
      stages: [],
      calls: [],
    }).outcomes;
    expect(outcomes).toMatchObject({ success: 1, derived: 1 });
  });
});

describe('goals from before checks', () => {
  it('reads a stored list with none of the new fields whole', () => {
    const stored = {
      id: 'g1',
      text: 'Ship the export',
      source: 'user',
      status: 'achieved',
      evidence: 'done',
      memberId: null,
      createdAt: '2026-12-04T10:00:00.000Z',
      closedAt: '2026-12-04T11:00:00.000Z',
    };
    expect(readRunGoals(JSON.stringify([stored]))).toEqual([stored]);
  });

  it('opens a database written before them with every goal in place, readable and closable', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'goals-before-'));
    const db = await goalChecksDb(dir);
    try {
      await db.seedRun('run-1');
      okGoals(
        await db.goals.add('run-1', CHECK_AGENT, [
          { text: 'Ship the export', source: 'user' },
          { text: 'The readme is updated', source: 'agent' },
        ]),
      );
      okGoals(
        await db.goals.close('run-1', CHECK_AGENT, 'g1', 'achieved', 'done'),
      );
      const connection = db.em.getConnection();
      for (const column of [
        'closed_by',
        'pending_change',
        'check_since',
        'check_failed_at',
        'unproven_at_turn_end',
      ]) {
        await connection.execute(`alter table run_goals drop column ${column}`);
      }
      await connection.execute('drop table goal_checks');

      await db.orm.schema.update({ safe: true });

      const read = (await db.goals.list('run-1'))!;
      expect(read.map(({ text, status }) => [text, status])).toEqual([
        ['Ship the export', 'achieved'],
        ['The readme is updated', 'open'],
      ]);
      expect(read[0]).not.toHaveProperty('closedBy');
      okGoals(
        await db.goals.close('run-1', CHECK_USER, 'g2', 'achieved', 'read it'),
      );
      expect(outcomeKindFromGoals((await db.goals.list('run-1'))!)).toBe(
        'success',
      );
    } finally {
      await db.orm.close(true);
      rmSync(dir, { recursive: true, force: true });
    }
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
        action: null,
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
      action: null,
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
});
