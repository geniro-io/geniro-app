import { describe, expect, it } from 'vitest';

import { postReplyResultText, readPostReplyArgs } from './post-reply.reader';

describe('readPostReplyArgs', () => {
  it('refuses an answer with no words and an argument it does not know', () => {
    expect(readPostReplyArgs({ text: ' \n ' }).ok).toBe(false);
    expect(readPostReplyArgs({ text: 'x', to: 'C1' }).ok).toBe(false);
    expect(readPostReplyArgs({ text: ' Done. ' })).toEqual({
      ok: true,
      query: { text: 'Done.' },
    });
  });
});

describe('postReplyResultText', () => {
  it('names everything the user asked there, so none is left without its answer', () => {
    const text = postReplyResultText({
      status: 'sent',
      place: 'Slack',
      asked: ['run the login check', 'and the export'],
    });
    expect(text).toContain('1. run the login check\n2. and the export');
    expect(text).toContain('Do not end the turn while one has none');
  });

  it('says that nothing was posted, and why', () => {
    expect(
      postReplyResultText({ status: 'refused', reason: 'it is off' }),
    ).toBe('Not posted: it is off.');
  });
});
