import { describe, expect, it } from 'vitest';

import type {
  RestartContinuation,
  RestartContinuationCall,
  RestartContinuationFailedCall,
  RestartContinuationMonitor,
} from '../chat.types';
import {
  isEmptyContinuation,
  mergeRestartContinuations,
  readRestartContinuation,
  restartContinuationColumn,
  restartContinuationPrompt,
  untakenMessageNote,
} from './run-restart-continuation';

const call: RestartContinuationCall = {
  callId: 'call-3',
  callerMemberId: 'orch',
  callerConversationId: null,
  calleeMemberId: 'critic',
  conversationId: 'call-1',
  mode: 'async',
  sessionId: 'sess-1',
  member: 2,
};

const failed: RestartContinuationFailedCall = {
  callId: 'call-2',
  callerMemberId: 'orch',
  callerConversationId: null,
  calleeMemberId: 'writer',
  again: true,
  resumable: true,
};

const monitor: RestartContinuationMonitor = {
  memberId: 'agent',
  conversationId: null,
  id: 'm1',
  description: 'CI',
  command: 'npm run watch',
  remainingMs: 360_000,
};

const record: RestartContinuation = {
  cause: 'self-update',
  held: false,
  turns: [{ memberId: 'agent' }],
  calls: [call],
  failedCalls: [failed],
  monitors: [monitor],
  commands: [],
};

describe('the members owed a report', () => {
  const owing = (...memberIds: string[]): RestartContinuation => ({
    ...record,
    turns: [],
    calls: [],
    failedCalls: [],
    monitors: [],
    owedReports: memberIds,
  });

  it('keep a record alone, are read back whole, and join another record’s once each', () => {
    expect(isEmptyContinuation(owing('lead'))).toBe(false);
    expect(
      readRestartContinuation(restartContinuationColumn(owing('lead'))),
    ).toEqual(owing('lead'));
    expect(
      mergeRestartContinuations(owing('lead', 'a'), owing('a', 'b'))
        .owedReports,
    ).toEqual(owing('lead', 'a', 'b').owedReports);
  });

  it('are absent from a record that owes none', () => {
    expect(mergeRestartContinuations(record, record)).not.toHaveProperty(
      'owedReports',
    );
    expect(isEmptyContinuation(owing())).toBe(true);
  });
});

describe('readRestartContinuation', () => {
  it('reads no column, an empty one, or one that is not JSON as no record', () => {
    expect(readRestartContinuation(null)).toBeNull();
    expect(readRestartContinuation('')).toBeNull();
    expect(readRestartContinuation('{not json')).toBeNull();
  });

  it.each(['mystery', '', 7])(
    'reads a record whose cause is %s as no record',
    (cause) => {
      expect(
        readRestartContinuation(
          JSON.stringify({
            cause,
            turns: [{ memberId: 'agent' }],
            calls: [],
            monitors: [],
          }),
        ),
      ).toBeNull();
    },
  );

  it.each(['quit', 'self-update', 'restart', 'crash', 'unknown'] as const)(
    'reads a record cut off by a %s with whether it waits for the user as written',
    (cause) => {
      for (const held of [true, false]) {
        expect(
          readRestartContinuation(
            JSON.stringify({ cause, held, turns: [{ memberId: 'agent' }] }),
          ),
        ).toMatchObject({ cause, held });
      }
    },
  );

  it('reads a record that does not say it waits as one that does not', () => {
    expect(
      readRestartContinuation(
        JSON.stringify({ cause: 'crash', turns: [{ memberId: 'agent' }] }),
      ),
    ).toMatchObject({ held: false });
  });

  it('reads a record that owes nothing as no record', () => {
    expect(
      readRestartContinuation(
        JSON.stringify({
          cause: 'restart',
          turns: [],
          calls: [],
          monitors: [],
        }),
      ),
    ).toBeNull();
  });

  it('reads a record that owes only its monitors', () => {
    const monitorsOnly: RestartContinuation = {
      cause: 'restart',
      held: false,
      turns: [],
      calls: [],
      failedCalls: [],
      monitors: [monitor],
      commands: [],
    };
    expect(readRestartContinuation(JSON.stringify(monitorsOnly))).toEqual(
      monitorsOnly,
    );
  });

  it('drops each entry that cannot say what it continues, and keeps the rest', () => {
    const json = JSON.stringify({
      cause: 'restart',
      turns: [{}, { memberId: 'agent' }],
      calls: [
        { ...call, callId: undefined },
        { ...call, mode: undefined },
        call,
      ],
      monitors: [
        { ...monitor, id: undefined },
        { ...monitor, description: undefined },
        monitor,
        'm9',
      ],
    });
    expect(readRestartContinuation(json)).toEqual({
      cause: 'restart',
      held: false,
      turns: [{ memberId: 'agent' }],
      calls: [call],
      failedCalls: [],
      monitors: [monitor],
      commands: [],
    });
  });

  it('drops a failed call that cannot name its caller or callee, and reads a missing again as false', () => {
    const json = JSON.stringify({
      cause: 'restart',
      turns: [],
      calls: [],
      failedCalls: [
        { ...failed, callerMemberId: undefined },
        { ...failed, calleeMemberId: undefined },
        { callId: 'call-7', callerMemberId: 'orch', calleeMemberId: 'poet' },
      ],
      monitors: [],
    });
    expect(readRestartContinuation(json)).toEqual({
      cause: 'restart',
      held: false,
      turns: [],
      calls: [],
      failedCalls: [
        {
          callId: 'call-7',
          callerMemberId: 'orch',
          callerConversationId: null,
          calleeMemberId: 'poet',
          again: false,
          resumable: false,
        },
      ],
      monitors: [],
      commands: [],
    });
  });

  it('reads a pool member that is not a whole number of at least one as none', () => {
    const json = JSON.stringify({
      cause: 'restart',
      turns: [],
      calls: [
        { ...call, member: 0 },
        { ...call, callId: 'call-4', member: 1.5 },
        { ...call, callId: 'call-5', member: 'two' },
      ],
      monitors: [],
    });
    expect(readRestartContinuation(json)).toEqual({
      cause: 'restart',
      held: false,
      turns: [],
      calls: [
        { ...call, member: null },
        { ...call, callId: 'call-4', member: null },
        { ...call, callId: 'call-5', member: null },
      ],
      failedCalls: [],
      monitors: [],
      commands: [],
    });
  });

  it('reads a time left that is negative or not a number as unknown', () => {
    const json = JSON.stringify({
      cause: 'restart',
      turns: [],
      calls: [],
      monitors: [
        { ...monitor, remainingMs: -5 },
        { ...monitor, id: 'm2', remainingMs: 'soon' },
      ],
    });
    expect(readRestartContinuation(json)).toEqual({
      cause: 'restart',
      held: false,
      turns: [],
      calls: [],
      failedCalls: [],
      monitors: [
        { ...monitor, remainingMs: null },
        { ...monitor, id: 'm2', remainingMs: null },
      ],
      commands: [],
    });
  });

  it('reads the optional fields of a call and a monitor as absent when they are missing', () => {
    const json = JSON.stringify({
      cause: 'self-update',
      turns: [],
      calls: [
        {
          callId: 'call-3',
          callerMemberId: 'orch',
          calleeMemberId: 'critic',
          conversationId: 'call-1',
          mode: 'async',
        },
      ],
      monitors: [{ id: 'm1', description: 'CI' }],
    });
    expect(readRestartContinuation(json)).toEqual({
      cause: 'self-update',
      held: false,
      turns: [],
      calls: [
        {
          callId: 'call-3',
          callerMemberId: 'orch',
          callerConversationId: null,
          calleeMemberId: 'critic',
          conversationId: 'call-1',
          mode: 'async',
          sessionId: null,
          member: null,
        },
      ],
      failedCalls: [],
      monitors: [
        {
          memberId: null,
          conversationId: null,
          id: 'm1',
          description: 'CI',
          command: null,
          remainingMs: null,
        },
      ],
      commands: [],
    });
  });
});

describe('restartContinuationColumn', () => {
  it('stores nothing for no record, or for one that owes nothing', () => {
    expect(restartContinuationColumn(null)).toBeNull();
    expect(
      restartContinuationColumn({
        cause: 'restart',
        held: false,
        turns: [],
        calls: [],
        failedCalls: [],
        monitors: [],
        commands: [],
      }),
    ).toBeNull();
  });

  it('stores a record the reader gives back whole', () => {
    expect(readRestartContinuation(restartContinuationColumn(record))).toEqual(
      record,
    );
  });
});

describe('isEmptyContinuation', () => {
  const none: RestartContinuation = {
    cause: 'restart',
    held: false,
    turns: [],
    calls: [],
    failedCalls: [],
    monitors: [],
    commands: [],
  };

  it('is true only when no turn, call or monitor is owed', () => {
    expect(isEmptyContinuation(none)).toBe(true);
    expect(
      isEmptyContinuation({ ...none, turns: [{ memberId: 'agent' }] }),
    ).toBe(false);
    expect(isEmptyContinuation({ ...none, calls: [call] })).toBe(false);
    expect(isEmptyContinuation({ ...none, failedCalls: [failed] })).toBe(false);
    expect(isEmptyContinuation({ ...none, monitors: [monitor] })).toBe(false);
  });
});

describe('mergeRestartContinuations', () => {
  it('returns the newer record as it is when no record came before it', () => {
    expect(mergeRestartContinuations(null, record)).toEqual(record);
  });

  it('joins two records once per entry, with the newer cause and the newer reading of an entry', () => {
    const older: RestartContinuation = {
      cause: 'self-update',
      held: false,
      turns: [{ memberId: 'agent' }, { memberId: 'writer' }],
      calls: [call],
      failedCalls: [],
      monitors: [monitor],
      commands: [],
    };
    const newer: RestartContinuation = {
      cause: 'restart',
      held: false,
      turns: [{ memberId: 'agent' }],
      calls: [
        { ...call, sessionId: 'sess-2' },
        { ...call, callId: 'call-4' },
      ],
      failedCalls: [],
      monitors: [
        { ...monitor, remainingMs: 120_000 },
        { ...monitor, id: 'm2' },
      ],
      commands: [],
    };

    expect(mergeRestartContinuations(older, newer)).toEqual({
      cause: 'restart',
      held: false,
      turns: [{ memberId: 'agent' }, { memberId: 'writer' }],
      calls: [
        { ...call, sessionId: 'sess-2' },
        { ...call, callId: 'call-4' },
      ],
      failedCalls: [],
      monitors: [
        { ...monitor, remainingMs: 120_000 },
        { ...monitor, id: 'm2' },
      ],
      commands: [],
    });
  });
});

describe('mergeRestartContinuations of a held record', () => {
  const heldRecord: RestartContinuation = {
    cause: 'unknown',
    held: true,
    turns: [{ memberId: 'agent' }],
    calls: [],
    failedCalls: [],
    monitors: [],
    commands: [],
  };

  it('keeps a crash record waiting, under its cause, when a later quit adds to it', () => {
    const merged = mergeRestartContinuations(heldRecord, {
      ...heldRecord,
      cause: 'quit',
      held: false,
      turns: [{ memberId: 'critic' }],
    });
    expect(merged).toMatchObject({ cause: 'unknown', held: true });
    expect(merged.turns).toEqual([
      { memberId: 'agent' },
      { memberId: 'critic' },
    ]);
  });

  it('makes a continuing record wait once a crash adds to it', () => {
    expect(
      mergeRestartContinuations(
        { ...heldRecord, cause: 'quit', held: false },
        heldRecord,
      ),
    ).toMatchObject({ cause: 'unknown', held: true });
  });
});

describe('mergeRestartContinuations with failed calls', () => {
  it('keeps a call the newer boot failed out of the calls that continue', () => {
    const older: RestartContinuation = {
      cause: 'restart',
      held: false,
      turns: [],
      calls: [call],
      failedCalls: [],
      monitors: [],
      commands: [],
    };
    const newer: RestartContinuation = {
      cause: 'restart',
      held: false,
      turns: [],
      calls: [],
      failedCalls: [{ ...failed, callId: 'call-3' }],
      monitors: [],
      commands: [],
    };
    const merged = mergeRestartContinuations(older, newer);
    expect(merged.calls).toEqual([]);
    expect(merged.failedCalls).toEqual([{ ...failed, callId: 'call-3' }]);
  });
});

describe('restartContinuationPrompt', () => {
  it('gives a call its brief again when its resumed session never saved it, without calling the session intact', () => {
    const prompt = restartContinuationPrompt('quit', {
      working: 'call',
      brief: 'New task: reply ZEBRA-1',
      calls: [],
      monitors: [],
    });
    expect(prompt).not.toContain('Your session is intact');
    expect(prompt).toContain(
      "Your session holds this conversation up to this call, but this call's brief never reached it: it is given again below. Check what is already done, then carry on and answer the call.",
    );
    expect(prompt).not.toContain('run the interrupted command again');
    expect(prompt).toMatch(/\n\nThis call's brief:\nNew task: reply ZEBRA-1$/);
  });

  it('says a message given again was sent once and may be known already', () => {
    const userMessage = { text: 'rename it', images: [] };
    const prompt = restartContinuationPrompt('restart', {
      working: 'turn',
      calls: [],
      monitors: [],
      userMessage,
    });
    expect(prompt).toContain('run the interrupted command again');
    for (const told of [prompt, untakenMessageNote('restart', userMessage)]) {
      expect(told).toContain('may not hold');
      expect(told.toLowerCase()).toContain(
        'it was sent once, so do not do again what you have already done for it',
      );
      expect(told).toMatch(/The user's message:\nrename it$/);
    }
  });

  it('says of pictures whether they are attached to what gives them again', () => {
    const userMessage = {
      text: '',
      images: [{ mediaType: 'image/png' as const, data: 'cGlj' }],
    };
    expect(
      restartContinuationPrompt('restart', {
        working: 'turn',
        calls: [],
        monitors: [],
        userMessage,
      }),
    ).toMatch(/\(only pictures, attached here\)$/);
    expect(untakenMessageNote('restart', userMessage)).toMatch(
      /ask the user for them if you need them\..*\n\(only pictures, not shown\)$/s,
    );
  });

  it("tells a conversation that was working that the CLI's stop-and-wait note was geniro's, and to run the interrupted command again", () => {
    const prompt = restartContinuationPrompt('self-update', {
      working: 'turn',
      fresh: true,
      calls: [],
      monitors: [],
    });
    expect(prompt).toContain("That stop was geniro's, not the user's");
    expect(prompt).toContain('does not apply');
    expect(prompt).toContain(
      'Check what is already done, run the interrupted command again',
    );
    expect(prompt).toContain(
      'The interrupted command may still be running: check for it before you run it again.',
    );
  });

  it('says nothing of an interrupted command to a conversation that was only waiting', () => {
    expect(
      restartContinuationPrompt('quit', {
        working: 'idle',
        calls: [],
        monitors: [],
      }),
    ).not.toContain('may still be running');
  });

  it('names every call the boot failed, each with its reason', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'idle',
        calls: [],
        failedCalls: [
          { callId: 'call-2', callee: 'writer', again: true, resumable: true },
          { callId: 'call-5', callee: 'critic', again: false },
        ],
        monitors: [],
      }),
    ).toBe(
      "[geniro] The daemon was restarted while you were waiting. Failed and not continued: call-2 (writer) — the daemon stopped again while it was being continued after an earlier restart, and thread: 'call-2' goes on with its conversation; call-5 (critic) — it could not be continued. Their work is unfinished — take it over or call again.",
    );
  });

  it('names every call that continues and says their results come by themselves', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'turn',
        calls: [
          { callId: 'call-3', callee: 'critic' },
          { callId: 'call-4', callee: 'writer' },
        ],
        monitors: [],
      }),
    ).toBe(
      '[geniro] The daemon was restarted while you were working. That stop was geniro\'s, not the user\'s: a "user doesn\'t want to proceed" or "stop and wait" note it left in your transcript does not apply. Your session is intact — check what is already done, answer the last message in it if you have not yet, run the interrupted command again, then carry on. The interrupted command may still be running: check for it before you run it again. Still open: call-3 (critic), call-4 (writer) continue; each result comes to you when that call finishes.',
    );
  });

  it('names the monitors that were not started again, with their command and time left', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'idle',
        calls: [],
        monitors: [
          {
            id: 'm1',
            description: 'CI',
            command: 'npm test',
            remainingMs: 600_000,
          },
        ],
      }),
    ).toBe(
      '[geniro] The daemon was restarted while you were waiting. Stopped monitors (not started again): m1 — CI — `npm test` (~10 min were left); start them again with monitor if you still need them.',
    );
  });
  it('names at most ten stopped commands and counts the rest', () => {
    const commands = Array.from({ length: 12 }, (_, n) => `job-${n + 1}`);
    const prompt = restartContinuationPrompt('restart', {
      working: 'turn',
      calls: [],
      monitors: [],
      commands,
    });
    expect(prompt).toContain('The stop also ended 12 background commands');
    expect(prompt.match(/^- job-\d+$/gm)).toHaveLength(10);
    expect(prompt).toContain('\n- and 2 more\n');
    expect(prompt).not.toContain('job-11');
  });
});

describe('restart continuation commands', () => {
  it('reads each command with its owner, drops one with no text, and reads an older record with none as none', () => {
    const read = readRestartContinuation(
      JSON.stringify({
        cause: 'restart',
        turns: [{ memberId: 'agent' }],
        commands: [
          { memberId: 'agent', callId: 'call-2', command: 'pnpm dev' },
          { memberId: 'agent', callId: null, command: '' },
          { memberId: null },
        ],
      }),
    );
    expect(read?.commands).toEqual([
      { memberId: 'agent', callId: 'call-2', command: 'pnpm dev' },
    ]);
    expect(
      readRestartContinuation(
        JSON.stringify({ cause: 'restart', turns: [{ memberId: 'agent' }] }),
      )?.commands,
    ).toEqual([]);
  });

  it('keeps each command once when a second boot adds what the first already recorded', () => {
    const dev = { memberId: 'agent', callId: null, command: 'pnpm dev' };
    const watch = { memberId: 'agent', callId: null, command: 'pnpm watch' };
    const merged = mergeRestartContinuations(
      { ...record, commands: [dev] },
      { ...record, commands: [dev, watch] },
    );
    expect(merged.commands).toEqual([dev, watch]);
  });

  it('keeps two identical commands one boot recorded, since both were running', () => {
    const dev = { memberId: 'agent', callId: null, command: 'pnpm dev' };
    expect(
      mergeRestartContinuations(
        { ...record, commands: [] },
        { ...record, commands: [dev, dev] },
      ).commands,
    ).toEqual([dev, dev]);
  });
});
