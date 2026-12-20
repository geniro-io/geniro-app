import { describe, expect, it } from 'vitest';

import type { RunWire } from '../../agents/chat.types';
import { boardColumnOf, finishStands } from './board-column';

type BoardRun = Pick<
  RunWire,
  | 'status'
  | 'awaiting'
  | 'outcome'
  | 'pullRequests'
  | 'holdingFor'
  | 'shellsOpen'
  | 'subagentsOut'
  | 'monitorsOpen'
  | 'monitorsStopped'
  | 'scriptWaits'
  | 'newestShellOpenedAt'
  | 'flag'
>;

const OPENED_PR = {
  owner: 'geniro-io',
  repo: 'geniro-app',
  number: 7,
  url: 'https://github.com/geniro-io/geniro-app/pull/7',
  seq: 3,
  opened: true,
} as unknown as RunWire['pullRequests'][number];

function run(over: Partial<BoardRun> = {}): BoardRun {
  return {
    status: 'completed',
    awaiting: null,
    outcome: null,
    pullRequests: [],
    flag: null,
    ...over,
  } as BoardRun;
}

const OUTCOME = {
  kind: 'success',
  summary: null,
  source: 'recorded',
} as unknown as RunWire['outcome'];

describe('boardColumnOf', () => {
  it('keeps a settled thread working while a script call its agent handed back still runs, even past its outcome', () => {
    expect(
      boardColumnOf(
        run({ scriptWaits: ['read_analyzed_thread'], outcome: OUTCOME }),
        null,
      ),
    ).toBe('working');
    expect(
      boardColumnOf(run({ scriptWaits: [], outcome: OUTCOME }), null),
    ).toBe('done');
  });

  it('places a thread waiting on the user first, ahead of working, done and review', () => {
    expect(
      boardColumnOf(run({ status: 'running', awaiting: 'approval' }), 'done'),
    ).toBe('waiting');
    expect(
      boardColumnOf(
        run({ status: 'completed', awaiting: 'question', outcome: OUTCOME }),
        'in_review',
      ),
    ).toBe('waiting');
  });

  it('places a running thread in working, even when its card is Done or it has an outcome', () => {
    expect(boardColumnOf(run({ status: 'running' }), 'done')).toBe('working');
    expect(
      boardColumnOf(run({ status: 'running', outcome: OUTCOME }), null),
    ).toBe('working');
  });

  it('places a thread whose card is Done, or that recorded an outcome, in done', () => {
    expect(boardColumnOf(run(), 'done')).toBe('done');
    expect(boardColumnOf(run({ outcome: OUTCOME }), null)).toBe('done');
  });

  it('prefers done over in review when both hold', () => {
    expect(
      boardColumnOf(
        run({ outcome: OUTCOME, pullRequests: [OPENED_PR] }),
        'in_review',
      ),
    ).toBe('done');
  });

  it('places a thread whose card is In review, or that opened a pull request, in review', () => {
    expect(boardColumnOf(run(), 'in_review')).toBe('in_review');
    expect(boardColumnOf(run({ pullRequests: [OPENED_PR] }), null)).toBe(
      'in_review',
    );
    expect(boardColumnOf(run({ pullRequests: [OPENED_PR] }), 'todo')).toBe(
      'in_review',
    );
  });

  it('leaves a pull request that was never opened out of review', () => {
    const notOpened = {
      ...OPENED_PR,
      opened: false,
    } as RunWire['pullRequests'][number];

    expect(boardColumnOf(run({ pullRequests: [notOpened] }), null)).toBe(
      'idle',
    );
  });

  it('places a thread with nothing behind it in idle', () => {
    expect(boardColumnOf(run(), null)).toBe('idle');
    expect(boardColumnOf(run({ status: 'failed' }), 'backlog')).toBe('idle');
  });

  it('places a settled thread still holding its turn or a background sub-agent in working, even when it is done', () => {
    expect(boardColumnOf(run({ holdingFor: 1 }), 'done')).toBe('working');
    expect(boardColumnOf(run({ subagentsOut: 2 }), null)).toBe('working');
    expect(
      boardColumnOf(run({ subagentsOut: 1, outcome: OUTCOME }), null),
    ).toBe('working');
  });

  it('places a settled thread with a monitor running in working, even when its goals closed, it recorded an outcome or its card is Done', () => {
    expect(boardColumnOf(run({ monitorsOpen: 1 }), null)).toBe('working');
    expect(
      boardColumnOf(run({ monitorsOpen: 2, outcome: OUTCOME }), null),
    ).toBe('working');
    expect(boardColumnOf(run({ monitorsOpen: 1 }), 'done')).toBe('working');
    expect(
      boardColumnOf(run({ monitorsOpen: 1, pullRequests: [OPENED_PR] }), null),
    ).toBe('working');
  });

  it('places a settled thread with a detached command out in working, unless it is already done', () => {
    expect(boardColumnOf(run({ shellsOpen: 1 }), null)).toBe('working');
    expect(
      boardColumnOf(run({ shellsOpen: 1, pullRequests: [OPENED_PR] }), null),
    ).toBe('working');
    expect(boardColumnOf(run({ shellsOpen: 1, outcome: OUTCOME }), null)).toBe(
      'done',
    );
    expect(boardColumnOf(run({ shellsOpen: 1 }), 'done')).toBe('done');
  });

  it('keeps a thread working while a detached command it started after its finish still runs', () => {
    const finishedByGoals = {
      kind: 'success',
      summary: null,
      source: 'goals',
      seq: null,
      at: '2026-12-04T11:55:01.531Z',
    } as unknown as RunWire['outcome'];

    expect(
      boardColumnOf(
        run({
          outcome: finishedByGoals,
          shellsOpen: 1,
          newestShellOpenedAt: '2026-12-04T12:08:33.460Z',
        }),
        null,
      ),
    ).toBe('working');
    expect(
      boardColumnOf(
        run({
          outcome: { ...OUTCOME, at: '2026-12-04T12:00:00.000Z' },
          shellsOpen: 2,
          newestShellOpenedAt: '2026-12-04T12:00:00.001Z',
        } as Partial<BoardRun>),
        'done',
      ),
    ).toBe('working');
  });

  it('keeps a finished thread working while a monitor, a held turn or a background sub-agent is out, whenever it started', () => {
    const finished = {
      ...OUTCOME,
      at: '2026-12-04T12:00:00.000Z',
    } as RunWire['outcome'];

    expect(
      boardColumnOf(run({ outcome: finished, monitorsOpen: 1 }), null),
    ).toBe('working');
    expect(
      boardColumnOf(run({ outcome: finished, holdingFor: 1 }), 'done'),
    ).toBe('working');
    expect(
      boardColumnOf(run({ outcome: finished, subagentsOut: 1 }), null),
    ).toBe('working');
    expect(
      boardColumnOf(run({ status: 'running', outcome: finished }), 'done'),
    ).toBe('working');
  });

  it('leaves a finished thread done when its open command started before the finish, or the finish time is unknown', () => {
    const at = '2026-12-04T12:00:00.000Z';

    expect(
      boardColumnOf(
        run({
          outcome: { ...OUTCOME, at } as RunWire['outcome'],
          shellsOpen: 1,
          newestShellOpenedAt: '2026-12-04T11:00:00.000Z',
        }),
        null,
      ),
    ).toBe('done');
    expect(
      boardColumnOf(
        run({
          outcome: { ...OUTCOME, at } as RunWire['outcome'],
          shellsOpen: 1,
          newestShellOpenedAt: at,
        }),
        null,
      ),
    ).toBe('done');
    expect(
      boardColumnOf(
        run({
          outcome: OUTCOME,
          shellsOpen: 1,
          newestShellOpenedAt: '2026-12-04T13:00:00.000Z',
        }),
        null,
      ),
    ).toBe('done');
    expect(
      boardColumnOf(
        run({ shellsOpen: 1, newestShellOpenedAt: '2026-12-04T13:00:00.000Z' }),
        'done',
      ),
    ).toBe('done');
  });

  it('moves a thread out of working into done or idle once its background work has ended', () => {
    const ended = {
      holdingFor: 0,
      shellsOpen: 0,
      subagentsOut: 0,
      monitorsOpen: 0,
    };

    expect(boardColumnOf(run(ended), 'done')).toBe('done');
    expect(boardColumnOf(run(ended), null)).toBe('idle');
  });

  const FLAG = {
    message: 'The dev server is ready to try.',
    seq: 9,
    at: '2026-12-11T10:00:00.000Z',
    memberId: null,
  };

  it('keeps a flagged thread working while a monitor, a command or a sub-agent is out', () => {
    expect(boardColumnOf(run({ flag: FLAG, monitorsOpen: 1 }), null)).toBe(
      'working',
    );
    expect(
      boardColumnOf(
        run({ flag: FLAG, shellsOpen: 1, holdingFor: 1, subagentsOut: 1 }),
        'in_progress',
      ),
    ).toBe('working');
    expect(boardColumnOf(run({ status: 'running', flag: FLAG }), null)).toBe(
      'working',
    );
    expect(boardColumnOf(run({ awaiting: 'question', flag: FLAG }), null)).toBe(
      'waiting',
    );
  });

  it('never calls a flagged thread done on a monitor the user stopped before its agent heard', () => {
    expect(boardColumnOf(run({ flag: FLAG, monitorsStopped: 1 }), null)).toBe(
      'idle',
    );
    expect(
      boardColumnOf(run({ outcome: OUTCOME, monitorsStopped: 1 }), null),
    ).toBe('done');
  });

  it('places a settled thread with a flag and nothing left running in done', () => {
    expect(boardColumnOf(run({ flag: FLAG }), null)).toBe('done');
    expect(
      boardColumnOf(
        run({ flag: FLAG, pullRequests: [OPENED_PR] }),
        'in_review',
      ),
    ).toBe('done');
  });

  it('leaves a failed or cancelled thread out of working, whatever it still has out', () => {
    expect(
      boardColumnOf(run({ status: 'failed', holdingFor: 1 }), 'backlog'),
    ).toBe('idle');
    expect(
      boardColumnOf(run({ status: 'cancelled', subagentsOut: 1 }), null),
    ).toBe('idle');
    expect(boardColumnOf(run({ status: 'failed', shellsOpen: 1 }), null)).toBe(
      'idle',
    );
    expect(
      boardColumnOf(run({ status: 'failed', monitorsOpen: 1 }), 'done'),
    ).toBe('done');
  });
});

describe('finishStands', () => {
  const FLAG = {
    message: 'The dev server is ready to try.',
    seq: 9,
    at: '2026-12-11T10:00:00.000Z',
    memberId: null,
  };

  it('names a finish for a done thread, flagged or not', () => {
    expect(finishStands({ flag: null }, 'done')).toBe(true);
    expect(finishStands({ flag: FLAG }, 'done')).toBe(true);
  });

  it('names one for a flag standing in working, idle or in review', () => {
    expect(finishStands({ flag: FLAG }, 'working')).toBe(true);
    expect(finishStands({ flag: FLAG }, 'idle')).toBe(true);
    expect(finishStands({ flag: FLAG }, 'in_review')).toBe(true);
    expect(finishStands({ flag: null }, 'working')).toBe(false);
  });

  it('leaves a thread asking the user to its question, flag or not', () => {
    expect(finishStands({ flag: FLAG }, 'waiting')).toBe(false);
  });
});
