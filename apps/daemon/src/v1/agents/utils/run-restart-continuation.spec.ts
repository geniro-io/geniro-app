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

  it('reads back every entry of a record as it was written', () => {
    expect(readRestartContinuation(JSON.stringify(record))).toEqual(record);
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
  it('says what stopped a conversation that was working, and that its session is intact', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'turn',
        calls: [],
        monitors: [],
      }),
    ).toBe(
      '[geniro] The daemon was restarted while you were working. That stop was geniro\'s, not the user\'s: a "user doesn\'t want to proceed" or "stop and wait" note it left in your transcript does not apply. Your session is intact — check what is already done, run the interrupted command again, then carry on. The interrupted command may still be running: check for it before you run it again.',
    );
  });

  it('asks a conversation working on a call to answer that call', () => {
    expect(
      restartContinuationPrompt('self-update', {
        working: 'call',
        calls: [],
        monitors: [],
      }),
    ).toBe(
      '[geniro] The app was updated while you were working on this call. That stop was geniro\'s, not the user\'s: a "user doesn\'t want to proceed" or "stop and wait" note it left in your transcript does not apply. Your session is intact — check what is already done, run the interrupted command again, then carry on and answer the call. The interrupted command may still be running: check for it before you run it again.',
    );
  });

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

  it('names a call the boot failed and asks to take it over', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'idle',
        calls: [],
        failedCalls: [{ callId: 'call-2', callee: 'writer', again: true }],
        monitors: [],
      }),
    ).toBe(
      '[geniro] The daemon was restarted while you were waiting. Failed and not continued: call-2 (writer) — the daemon stopped again while it was being continued after an earlier restart. Its work is unfinished — take it over or call again.',
    );
  });

  it('names every call the boot failed, each with its reason', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'idle',
        calls: [],
        failedCalls: [
          { callId: 'call-2', callee: 'writer', again: true },
          { callId: 'call-5', callee: 'critic', again: false },
        ],
        monitors: [],
      }),
    ).toBe(
      '[geniro] The daemon was restarted while you were waiting. Failed and not continued: call-2 (writer) — the daemon stopped again while it was being continued after an earlier restart; call-5 (critic) — it could not be continued. Their work is unfinished — take it over or call again.',
    );
  });

  it('says what stopped a conversation that was waiting', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'idle',
        calls: [],
        monitors: [],
      }),
    ).toBe('[geniro] The daemon was restarted while you were waiting.');
  });

  it('names the one call that continues and says how to collect it', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'turn',
        calls: [{ callId: 'call-3', callee: 'critic' }],
        monitors: [],
      }),
    ).toBe(
      '[geniro] The daemon was restarted while you were working. That stop was geniro\'s, not the user\'s: a "user doesn\'t want to proceed" or "stop and wait" note it left in your transcript does not apply. Your session is intact — check what is already done, run the interrupted command again, then carry on. The interrupted command may still be running: check for it before you run it again. Still open: call-3 (critic) continues; collect it with await_agent(call-3).',
    );
  });

  it('names every call that continues and says to collect them all', () => {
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
      '[geniro] The daemon was restarted while you were working. That stop was geniro\'s, not the user\'s: a "user doesn\'t want to proceed" or "stop and wait" note it left in your transcript does not apply. Your session is intact — check what is already done, run the interrupted command again, then carry on. The interrupted command may still be running: check for it before you run it again. Still open: call-3 (critic), call-4 (writer) continue; collect them with await_agent.',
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

  it('names the background commands the stop ended, each on its own line, and that they were not started again', () => {
    expect(
      restartContinuationPrompt('restart', {
        working: 'turn',
        calls: [],
        monitors: [],
        commands: ['pnpm dev', 'tail -f build.log'],
      }),
    ).toMatch(
      /The stop also ended 2 background commands you had running:\n- pnpm dev\n- tail -f build\.log\nThey were not started again: check whether each is still running before you start it again\.$/,
    );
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
