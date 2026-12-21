import { describe, expect, it } from 'vitest';

import { callErrorOf, callFailureOf, callStopReasonOf } from './call-error';

describe('callErrorOf', () => {
  it.each([
    ['CALLEE_FAILED[crashed]: it broke', 'it broke'],
    ['CALLEE_FAILED: exit 1', 'exit 1'],
    ['FOLDER_UNAVAILABLE: no such folder', 'no such folder'],
  ])('takes the code off %s and keeps the raw text', (raw, text) => {
    expect(callErrorOf(raw)).toEqual({ text, detail: raw });
  });

  it.each(['call failed', 'CALLEE_CANCELLED', 'CALLEE_FAILED: '])(
    'has nothing to add to %s',
    (raw) => {
      expect(callErrorOf(raw)).toEqual({ text: raw, detail: null });
    },
  );
});

describe('callErrorOf — one plain line for how a call ended', () => {
  const THREAD =
    " — its conversation survives: thread: 'call-3' continues it instead of starting over";

  it.each([
    [
      'a usage limit and when it resets',
      `CALLEE_FAILED[rate_limited]: You've hit your session limit · resets 7:30pm (Asia/Almaty)${THREAD}`,
      'Usage limit reached · resets 7:30pm (Asia/Almaty)',
    ],
    [
      'a reset the envelope adds to the message',
      'CALLEE_FAILED[rate_limited]: Usage limit reached — resets Sun 16:00',
      'Usage limit reached · resets Sun 16:00',
    ],
    [
      'a reset the vendor writes on the line after the limit',
      `CALLEE_FAILED[rate_limited]: Usage limit reached\nPlan resets 11:59pm (UTC)${THREAD}`,
      'Usage limit reached · resets 11:59pm (UTC)',
    ],
    [
      'the reset the envelope adds after a message of several lines that names none',
      'CALLEE_FAILED[rate_limited]: Usage limit reached\nTry again later — resets Mon 09:00',
      'Usage limit reached · resets Mon 09:00',
    ],
    [
      'a sentence that uses the word resets without naming a time',
      'CALLEE_FAILED[rate_limited]: Usage limit reached\nThe counter resets for every customer on the first day of each billing month, whatever the plan',
      'Usage limit reached',
    ],
    [
      'a usage limit that names no reset',
      'CALLEE_FAILED[rate_limited]: Weekly usage limit reached before the review finished.',
      'Usage limit reached',
    ],
    [
      'a lapsed sign-in',
      'CALLEE_FAILED[auth_expired]: Not logged in · Please run /login',
      'Signed out — sign in to this agent again',
    ],
    [
      'a CLI exit with its last stderr line, and not the path it ran from',
      `CALLEE_FAILED[crashed]: /Users/me/bin/claude exited with code 1: warming up\nstand: this member fails on purpose${THREAD}`,
      'CLI exited with code 1: stand: this member fails on purpose',
    ],
    [
      'a CLI exit with no stderr',
      'CALLEE_FAILED[crashed]: claude exited with code 137',
      'CLI exited with code 137',
    ],
    [
      'a CLI that ended without finishing the turn',
      'CALLEE_FAILED[crashed]: codex exited without completing the turn: broken pipe',
      'CLI ended before it finished the turn: broken pipe',
    ],
    [
      'a turn given up on after silence',
      'CALLEE_FAILED[crashed]: claude produced nothing for 60 minutes — giving up on the turn',
      'Timed out — nothing from the CLI for 60 minutes',
    ],
    [
      'a refused connection',
      'CALLEE_FAILED[crashed]: API Error: Unable to connect to API (ECONNRESET)',
      'Network error — API Error: Unable to connect to API (ECONNRESET)',
    ],
    [
      'a call the user stopped',
      'CALLEE_CANCELLED: Helper was stopped by the user while it was working',
      'Stopped by you',
    ],
    [
      'a call the user stopped after it went quiet',
      'CALLEE_CANCELLED: Helper was stopped by the user — it had produced nothing for 10m',
      'Stopped by you — it had produced nothing for 10m',
    ],
    [
      'a call its caller stopped',
      'CALLEE_CANCELLED: Engineer was stopped by manager — wrong branch',
      'Stopped by manager: wrong branch',
    ],
    [
      'a call stopped with the call it worked for',
      "CALLEE_CANCELLED: Engineer was stopped because the call it was working for ('call-2') was cancelled",
      'Stopped — the call it was working for was cancelled',
    ],
    [
      'a stop that gave no reason',
      'CALLEE_CANCELLED: the callee turn was cancelled',
      'Stopped',
    ],
    [
      'a call an app quit cut off',
      'CALLEE_FAILED: interrupted — the app quit before the call finished',
      'Cut off — the app quit before the call finished',
    ],
    [
      'a call cut off again while it was continued',
      `CALLEE_FAILED[daemon_restart]: the daemon stopped again (the app quit) while this call was being continued after an earlier restart${THREAD}`,
      'Cut off again — the app quit',
    ],
    [
      'a turn Geniro lost without a message',
      'CALLEE_FAILED[daemon_restart]: the callee turn ended without reporting why — this is geniro’s own side, not the callee',
      'Ended without a reason — Geniro’s own side, not the agent',
    ],
  ])('words %s', (_what, raw, line) => {
    expect(callErrorOf(raw)).toEqual({ text: line, detail: raw });
  });

  it('keeps a failure it has no words for as the one line its message is, and the whole text behind it', () => {
    const raw = `CALLEE_FAILED[crashed]: the model refused\nsecond line\nthird line${THREAD}`;

    expect(callErrorOf(raw)).toEqual({
      text: 'the model refused',
      detail: raw,
    });
  });

  it('keeps a very long first line to one line’s worth', () => {
    const text = callErrorOf(
      `CALLEE_FAILED[crashed]: ${'word '.repeat(80)}`,
    ).text;

    expect(text.length).toBeLessThanOrEqual(200);
    expect(text.endsWith('…')).toBe(true);
  });

  it('takes the caller’s hints off a reason without a code of its own too', () => {
    expect(callErrorOf(`it broke${THREAD}`)).toEqual({
      text: 'it broke',
      detail: `it broke${THREAD}`,
    });
  });
});

describe('callStopReasonOf', () => {
  it('stays the reason as the broker worded it, for the line under a Stopped turn', () => {
    expect(
      callStopReasonOf(
        'CALLEE_CANCELLED: Helper was stopped by the user — it had produced nothing for 10m',
      ),
    ).toBe('Helper was stopped by the user — it had produced nothing for 10m');
    expect(
      callStopReasonOf(
        'CALLEE_FAILED: interrupted — the app quit before the call finished',
      ),
    ).toBe('the app quit before the call finished');
    expect(
      callStopReasonOf('CALLEE_CANCELLED: the callee turn was cancelled'),
    ).toBeNull();
  });
});

describe('callFailureOf', () => {
  it('reads the reason out of a failed call’s envelope alone', () => {
    const envelope = {
      status: 'error',
      error: 'CALLEE_FAILED[crashed]: broke',
    };
    expect(callFailureOf(JSON.stringify(envelope))).toEqual({
      reason: 'broke',
      callId: null,
    });
    expect(
      callFailureOf(JSON.stringify({ ...envelope, call_id: 'call-3' })),
    ).toEqual({ reason: 'broke', callId: 'call-3' });
    expect(callFailureOf('{"status":"ok","error":"x"}')).toBeNull();
    expect(callFailureOf('{"status":"error"}')).toBeNull();
    expect(callFailureOf('{broken')).toBeNull();
    expect(callFailureOf('boom')).toBeNull();
  });
});
