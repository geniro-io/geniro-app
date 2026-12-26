import { describe, expect, it } from 'vitest';

import { readUserFlag, readUserFlagPayload } from './user-flag-payload';

describe('readUserFlagPayload', () => {
  it('reads the message and who raised it', () => {
    expect(
      readUserFlagPayload({
        message: 'Try the search page',
        nodeId: 'lead',
        conversationId: null,
      }),
    ).toEqual({ message: 'Try the search page', nodeId: 'lead' });
  });

  it.each([null, 'text', {}, { message: '   ' }, { message: 4 }])(
    'refuses a payload with no message: %j',
    (raw) => {
      expect(readUserFlagPayload(raw)).toBeNull();
    },
  );
});

describe('readUserFlag', () => {
  const flag = {
    message: 'Approve the plan page',
    seq: 12,
    at: '2026-12-11T10:00:00.000Z',
    memberId: null,
    action: null,
  };

  it('reads a raised flag, and null as a lowered one', () => {
    expect(readUserFlag(flag)).toEqual(flag);
    expect(readUserFlag(null)).toBeNull();
  });

  it('keeps the action it knows that a flag asks for, and reads any other as none', () => {
    expect(readUserFlag({ ...flag, action: 'merge' })?.action).toBe('merge');
    expect(readUserFlag({ ...flag, action: 'deploy' })?.action).toBeNull();
  });

  it('says nothing of an absent or unreadable flag', () => {
    expect(readUserFlag(undefined)).toBeUndefined();
    expect(readUserFlag({ ...flag, seq: '12' })).toBeUndefined();
    expect(readUserFlag({ ...flag, memberId: 3 })).toBeUndefined();
  });
});
