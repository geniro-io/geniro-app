import { describe, expect, it } from 'vitest';

import {
  followUpPlaceholder,
  questionWaitingPlaceholder,
} from './composer-placeholder';

const IDLE = { archived: false, working: false, team: false };

describe('questionWaitingPlaceholder', () => {
  it('keeps the short form on a phone', () => {
    expect(questionWaitingPlaceholder(true)).toBe('Goes after your answer…');
    expect(questionWaitingPlaceholder(true, true)).toBe(
      'Goes after your answer…',
    );
  });

  it('says a message goes after the answer, or after the permission', () => {
    expect(questionWaitingPlaceholder(false)).toBe(
      'Write a message — it goes after your answer…',
    );
    expect(questionWaitingPlaceholder(false, true)).toBe(
      'Write a message — it goes after you allow it or not…',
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
      'Your message will queue…',
      'Your message will queue…',
      'Archived — unarchive to continue',
    ]);
    for (const text of phone) {
      expect(text.length).toBeLessThanOrEqual(36);
    }
  });
});
