import { describe, expect, it } from 'vitest';

import {
  followUpPlaceholder,
  questionWaitingPlaceholder,
} from './composer-placeholder';

const IDLE = { archived: false, working: false, team: false };

describe('questionWaitingPlaceholder', () => {
  it('keeps the short form on a phone', () => {
    expect(questionWaitingPlaceholder(true)).toBe('Or write to move on…');
    expect(questionWaitingPlaceholder(true, false, true)).toBe(
      'Your message will queue…',
    );
    expect(questionWaitingPlaceholder(true, true, true)).toBe(
      'Your message will queue…',
    );
  });
});

describe('followUpPlaceholder', () => {
  it('fits one line of a phone field', () => {
    const phone = [
      followUpPlaceholder({ ...IDLE, narrow: true }),
      followUpPlaceholder({ ...IDLE, team: true, narrow: true }),
      followUpPlaceholder({
        ...IDLE,
        working: true,
        team: true,
        narrow: true,
      }),
      followUpPlaceholder({ ...IDLE, working: true, narrow: true }),
      followUpPlaceholder({ ...IDLE, archived: true, narrow: true }),
    ];
    expect(phone).toEqual([
      'Message the agent…',
      'Message the team…',
      'Working — your message will queue…',
      'Working — your message will queue…',
      'Archived — unarchive to continue',
    ]);
    for (const text of phone) {
      expect(text.length).toBeLessThanOrEqual(36);
    }
  });
});
