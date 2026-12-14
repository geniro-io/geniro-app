import { describe, expect, it } from 'vitest';

import {
  type AgentMessage,
  finalMessageOf,
  foldThreadTail,
  STAGE_REMINDER_ROW,
  type ThreadTail,
  type WakeKind,
  wakeKindOf,
  wakesIn,
} from './thread-answer';

const MOVE_STAGE = 'mcp__geniro__move_stage';
const GOALS = 'mcp__geniro__goals';
const EXECUTE = 'mcp__geniro__execute';

const ANSWER =
  'The cache is cleared: 4 keys were stale, the job now deletes them on write.';

const message = (seq: number, text: string) => ({ seq, text });
const wake = (seq: number, kind: WakeKind) => ({ seq, kind });
const call = (seq: number, name: string) => ({ seq, name });

function tail(part: Partial<ThreadTail>): ThreadTail {
  return {
    userSeq: null,
    messages: [],
    wakes: [],
    calls: [],
    declared: [],
    ends: [],
    readFrom: 0,
    ...part,
  };
}

const freshOf = (part: Partial<ThreadTail>): string | undefined =>
  foldThreadTail(tail(part)).fresh?.text;

describe('foldThreadTail', () => {
  it('keeps the answer when a stage-reminder turn only moves the stage, however long its closing line is', () => {
    const closing =
      'Stage closed. The report is above, nothing else is left to do in this stage.'.repeat(
        3,
      );

    expect(
      freshOf({
        messages: [message(1, ANSWER), message(4, closing)],
        wakes: [wake(2, 'reminder')],
        calls: [call(3, MOVE_STAGE)],
      }),
    ).toBe(ANSWER);
  });

  it('keeps a short answer a longer closing line of a stage turn followed', () => {
    expect(
      freshOf({
        messages: [
          message(1, 'Yes, done.'),
          message(4, 'The stage is closed now, the report stands above it.'),
        ],
        wakes: [wake(2, 'reminder')],
        calls: [call(3, MOVE_STAGE)],
      }),
    ).toBe('Yes, done.');
  });

  it('keeps the answer over "see above" written after a record-keeping call in the same turn', () => {
    expect(
      freshOf({
        messages: [message(1, ANSWER), message(3, 'See above.')],
        calls: [call(2, GOALS)],
      }),
    ).toBe(ANSWER);
  });

  it('keeps the answer through several monitor wakes that each said a short line, once the work was declared done', () => {
    expect(
      freshOf({
        messages: [
          message(2, ANSWER),
          message(4, 'Still green.'),
          message(6, 'Green again.'),
          message(8, 'Merged.'),
        ],
        wakes: [wake(3, 'signal'), wake(5, 'signal'), wake(7, 'signal')],
        declared: [1],
      }),
    ).toBe(ANSWER);
  });

  const REMARK = 'The indexing command ended, the answer stands above it.';
  /** A short answer, declared done, then a turn background work opened. */
  const remarked: Partial<ThreadTail> = {
    messages: [message(2, 'Yes, done.'), message(5, REMARK)],
    wakes: [wake(4, 'signal')],
    declared: [1],
    ends: [3, 6],
  };

  it('keeps a declared answer over a longer line of a turn background work opened', () => {
    expect(freshOf(remarked)).toBe('Yes, done.');
    expect(foldThreadTail(tail(remarked)).quiet(3, 6)).toBe(true);
  });

  it('takes that line when its turn did work or declared something new, or nothing was declared before it', () => {
    expect(freshOf({ ...remarked, calls: [call(4, 'bash')] })).toBe(REMARK);
    expect(freshOf({ ...remarked, declared: [1, 4.5] })).toBe(REMARK);
    expect(freshOf({ ...remarked, declared: [] })).toBe(REMARK);
  });

  it('keeps it too when the work ended while the answering turn was closing', () => {
    const raced = { ...remarked, wakes: [wake(2.5, 'signal')] };

    expect(freshOf(raced)).toBe('Yes, done.');
    expect(foldThreadTail(tail(raced)).quiet(3, 6)).toBe(true);
  });

  it('takes a short monitor line as the news while nothing was declared done', () => {
    const waiting =
      'Waiting for CI: the pull request is open and green so far.';
    const script = {
      messages: [message(1, waiting), message(3, 'CI failed: 3 tests')],
      wakes: [wake(2, 'signal')],
    };

    expect(freshOf(script)).toBe('CI failed: 3 tests');
    expect(freshOf({ ...script, declared: [0] })).toBe(waiting);
  });

  it('does not count what was declared before the user wrote, or after the wake', () => {
    const script = {
      messages: [message(5, ANSWER), message(7, 'Ok.')],
      wakes: [wake(6, 'signal')],
    };

    expect(freshOf({ ...script, userSeq: 3, declared: [2] })).toBe('Ok.');
    expect(freshOf({ ...script, declared: [8] })).toBe('Ok.');
    expect(freshOf({ ...script, userSeq: 3, declared: [4] })).toBe(ANSWER);
  });

  it('takes the line of a reminder turn that did not move the stage, saying what blocks it', () => {
    expect(
      freshOf({
        messages: [message(1, ANSWER), message(3, 'Blocked: CI is red.')],
        wakes: [wake(2, 'reminder')],
      }),
    ).toBe('Blocked: CI is red.');
  });

  it('shows a lone service line rather than nothing', () => {
    expect(
      freshOf({
        messages: [message(3, 'Stage closed.')],
        wakes: [wake(1, 'reminder')],
        calls: [call(2, MOVE_STAGE)],
      }),
    ).toBe('Stage closed.');
    expect(freshOf({})).toBeUndefined();
  });

  it.each([
    'Bash',
    'Edit',
    'mcp__geniro__call_agent',
    'mcp__geniro__show_chart',
    'mcp__geniro__get_task',
    'mcp__geniro__list_tasks',
    'mcp__geniro__memory_search',
    'mcp__geniro__memory_read',
    'mcp__geniro__team_notes',
    'mcp__geniro__list_monitors',
  ])(
    'takes the newest message when real work (%s) came between, however short',
    (name) => {
      expect(
        freshOf({
          messages: [message(2, ANSWER), message(5, 'Fixed.')],
          wakes: [wake(3, 'signal')],
          calls: [call(4, name.toLowerCase())],
          declared: [1],
        }),
      ).toBe('Fixed.');
    },
  );

  it('takes the newest message when two follow with neither a wake nor a call between', () => {
    expect(
      freshOf({ messages: [message(1, ANSWER), message(2, 'And one more.')] }),
    ).toBe('And one more.');
  });

  it('takes the newest message after the user wrote between', () => {
    expect(
      freshOf({
        userSeq: 3,
        messages: [message(1, ANSWER), message(6, 'Ok.')],
        wakes: [wake(5, 'signal')],
        declared: [4],
      }),
    ).toBe('Ok.');
  });

  it('takes the newest message of a wake that brought the agent something new', () => {
    expect(
      freshOf({
        messages: [message(1, ANSWER), message(3, 'Ok.')],
        wakes: [wake(2, 'news')],
      }),
    ).toBe('Ok.');
  });

  it('treats a stretch reaching past what was read as work', () => {
    const script = {
      messages: [message(1, ANSWER), message(3, 'Ok.')],
      wakes: [wake(2, 'signal')],
      declared: [0],
    };

    expect(freshOf(script)).toBe(ANSWER);
    expect(freshOf({ ...script, readFrom: 2 })).toBe('Ok.');
  });

  it.each([
    ['claude', MOVE_STAGE],
    ['claude behind a renamed server', 'mcp__geniro-83139c58__move_stage'],
    ['cursor', 'geniro-move_stage: move_stage'],
    [
      'cursor behind a renamed server',
      'geniro-83139c58-move_stage: move_stage',
    ],
  ])('reads a stage move by %s as record keeping', (_cli, name) => {
    expect(
      freshOf({
        messages: [message(1, ANSWER), message(4, 'Stage closed.')],
        wakes: [wake(2, 'reminder')],
        calls: [call(3, name)],
      }),
    ).toBe(ANSWER);
  });

  it('reads the calls made inside an execute script, not the script that made them', () => {
    const script = {
      messages: [message(1, ANSWER), message(5, 'Stage closed.')],
      wakes: [wake(2, 'reminder')],
    };

    expect(
      freshOf({
        ...script,
        calls: [call(3, EXECUTE), call(4, MOVE_STAGE)],
      }),
    ).toBe(ANSWER);
    expect(
      freshOf({
        messages: [message(1, ANSWER), message(4, 'Fixed.')],
        calls: [call(2, EXECUTE), call(3, 'bash')],
      }),
    ).toBe('Fixed.');
  });

  it('calls a turn quiet only when a wake opened it and the news was written outside it', () => {
    const reading = foldThreadTail(
      tail({
        messages: [message(2, ANSWER), message(6, 'Stage closed.')],
        wakes: [wake(4, 'reminder')],
        calls: [call(5, MOVE_STAGE)],
      }),
    );

    expect(reading.quiet(3, 7)).toBe(true);
    expect(reading.quiet(1, 3)).toBe(false);

    const declaring = foldThreadTail(
      tail({
        messages: [message(2, ANSWER), message(6, 'Stage closed.')],
        wakes: [wake(4, 'reminder')],
        calls: [call(5, MOVE_STAGE)],
        declared: [5],
      }),
    );

    expect(declaring.quiet(3, 7)).toBe(false);

    const unwoken = foldThreadTail(
      tail({
        messages: [message(2, ANSWER), message(6, 'Ok.')],
        calls: [call(4, GOALS)],
      }),
    );

    expect(unwoken.quiet(3, 7)).toBe(false);
  });
});

describe('wakeKindOf', () => {
  it.each([
    [{ monitors: [{ id: 'm1' }] }, 'signal'],
    [{ commandEnd: true, woke: true }, 'signal'],
    [{ message: STAGE_REMINDER_ROW }, 'reminder'],
    [{ woke: true }, 'news'],
    [{ wake: { id: 'w' } }, 'news'],
    [{ toldWorking: true }, 'news'],
    [{ lateResult: { callId: 'c1' } }, 'news'],
    [{ threadWake: true, woke: true }, 'news'],
    [{ severity: 'info', message: 'Compacted', woke: false }, null],
    [{ monitors: [] }, null],
    ['not an object', null],
    [null, null],
  ])('reads %j as %s', (payload, kind) => {
    expect(wakeKindOf('system', payload)).toBe(kind);
  });

  it.each([
    ['shell_info', { id: 't1', workId: 'w1' }, 'signal'],
    ['shell_info', { id: 't1', stoppedByShutdown: true }, null],
    ['subagent_info', { id: 't1', backgroundOpen: false }, 'signal'],
    ['subagent_info', { id: 't1', backgroundOpen: true }, null],
    ['subagent_info', { id: 't1', backgroundOpen: null }, null],
  ] as const)('reads a %s of %j as %s', (rowKind, payload, kind) => {
    expect(wakeKindOf(rowKind, payload)).toBe(kind);
  });
});

describe('wakesIn', () => {
  const monitor = (seq: number, part: object) => ({
    seq,
    kind: 'system' as const,
    payload: { monitors: [{ id: 'm1', lines: [], omitted: 0, ...part }] },
  });
  const batch = monitor(1, { event: 'batch', lines: ['passed'] });
  const end = (code: number, part = {}) =>
    monitor(3, { event: 'end', end: { kind: 'exit', code }, ...part });
  const kinds = (...rows: Parameters<typeof wakesIn>[0]) =>
    wakesIn(rows).map(({ kind }) => kind);

  it('calls a monitor’s bare end spent only after output it already brought', () => {
    expect(kinds(batch, end(0))).toEqual(['signal', 'spent']);
    expect(kinds(end(0))).toEqual(['signal']);
    expect(kinds(batch, end(1))).toEqual(['signal', 'signal']);
    expect(kinds(batch, end(0, { lines: ['last'] }))).toEqual([
      'signal',
      'signal',
    ]);
  });
});

describe('finalMessageOf', () => {
  const textOf = (turn: (AgentMessage | 'signal' | 'work')[]) =>
    finalMessageOf(turn)?.text;

  it('is the last message, none when the turn wrote none', () => {
    expect(textOf([message(1, ANSWER), message(2, 'And this.')])).toBe(
      'And this.',
    );
    expect(textOf(['work', 'signal'])).toBeUndefined();
  });

  it('keeps the answer over a shorter line on work that ended in the same turn, not over one after real work', () => {
    expect(textOf([message(1, ANSWER), 'signal', message(2, 'Ended.')])).toBe(
      ANSWER,
    );
    expect(
      textOf([message(1, ANSWER), 'signal', 'work', message(2, 'Fixed.')]),
    ).toBe('Fixed.');
    expect(
      textOf([message(1, 'Checking.'), 'signal', message(2, ANSWER)]),
    ).toBe(ANSWER);
  });
});
