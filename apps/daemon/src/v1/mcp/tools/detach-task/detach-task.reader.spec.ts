import { describe, expect, it } from 'vitest';

import type { TaskDetachAnswer } from '../../../agents/chat.types';
import { detachTaskResultText, readDetachTaskArgs } from './detach-task.reader';

const ANSWER: TaskDetachAnswer = {
  key: 'GEN-12',
  title: 'Ship it',
  status: 'In progress',
};

describe('readDetachTaskArgs', () => {
  it('reads no argument at all, since the card is optional', () => {
    expect(readDetachTaskArgs({})).toEqual({ ok: true, query: {} });
  });

  it('reads the card and the thread when they are named', () => {
    expect(readDetachTaskArgs({ task: 'GEN-12', thread: 'billing' })).toEqual({
      ok: true,
      query: { task: 'GEN-12', thread: 'billing' },
    });
  });

  it('reads null arguments as absent', () => {
    expect(readDetachTaskArgs({ task: null, thread: null })).toEqual({
      ok: true,
      query: {},
    });
  });

  it('refuses a blank card or thread, and an argument the schema does not name', () => {
    expect(readDetachTaskArgs({ task: ' ' }).ok).toBe(false);
    expect(readDetachTaskArgs({ thread: '' }).ok).toBe(false);
    expect(readDetachTaskArgs({ task: 'GEN-12', all: true }).ok).toBe(false);
  });
});

describe('detachTaskResultText', () => {
  it('says the card stays in its column and the thread no longer works it', () => {
    expect(detachTaskResultText(ANSWER)).toBe(
      'Unlinked GEN-12 "Ship it" from the thread. The card stays in In progress; the thread no longer works it.',
    );
  });

  it('names a card without a key by its title', () => {
    expect(detachTaskResultText({ ...ANSWER, key: null })).toBe(
      'Unlinked the card "Ship it" from the thread. The card stays in In progress; the thread no longer works it.',
    );
  });
});
