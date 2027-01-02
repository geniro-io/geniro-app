import { describe, expect, it } from 'vitest';

import {
  followUpPlaceholder,
  questionWaitingPlaceholder,
} from './composer-placeholder';

const IDLE = { archived: false, working: false, team: false };

describe('questionWaitingPlaceholder', () => {
  it('keeps the short form on a phone', () => {
    expect(questionWaitingPlaceholder(true)).toBe('After your answer…');
    expect(questionWaitingPlaceholder(true, true)).toBe('After your answer…');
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
  it('keeps the phone hints short enough for one line beside the buttons', () => {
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
      questionWaitingPlaceholder(true),
    ];
    expect(phone).toEqual([
      'Message the agent…',
      'Message the team…',
      'Queue a message…',
      'Queue a message…',
      'After your answer…',
    ]);
    for (const text of phone) {
      expect(text.length).toBeLessThanOrEqual(18);
    }
  });

  it('says a message goes after the terminal is closed, for a chat and a team', () => {
    const waiting = { ...IDLE, working: true, awaitsTerminal: true };
    const words = 'Write a message — it goes after you close the terminal…';
    expect(followUpPlaceholder({ ...waiting, narrow: false })).toBe(words);
    expect(followUpPlaceholder({ ...waiting, team: true, narrow: false })).toBe(
      words,
    );
    expect(followUpPlaceholder({ ...waiting, narrow: true })).toBe(
      'Queue a message…',
    );
  });

  it('keeps the archived chat’s short form on a phone', () => {
    expect(followUpPlaceholder({ ...IDLE, archived: true, narrow: true })).toBe(
      'Archived — unarchive to continue',
    );
  });
});
