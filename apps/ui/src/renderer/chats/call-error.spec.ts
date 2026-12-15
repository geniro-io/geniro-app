import { describe, expect, it } from 'vitest';

import { callErrorOf, callFailureReason } from './call-error';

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

describe('callFailureReason', () => {
  it('reads the reason out of a failed call’s envelope alone', () => {
    const envelope = {
      status: 'error',
      error: 'CALLEE_FAILED[crashed]: broke',
    };
    expect(callFailureReason(JSON.stringify(envelope))).toBe('broke');
    expect(callFailureReason('{"status":"ok","error":"x"}')).toBeNull();
    expect(callFailureReason('{"status":"error"}')).toBeNull();
    expect(callFailureReason('{broken')).toBeNull();
    expect(callFailureReason('boom')).toBeNull();
  });
});
