import { describe, expect, it } from 'vitest';

import { appPageOf, tokenNote } from './slack-tokens';

describe('the words about a token', () => {
  it.each([
    ['bot', 'xoxp-1-abc', 'user token'],
    ['bot', 'xoxe.xoxp-1-abc', 'Slack’s settings'],
    ['bot', 'hello', 'starts with xoxb-'],
    ['app', 'xoxe-1-abc', 'starts with xapp-'],
  ] as const)('say why the %s field does not take %s', (kind, text, words) => {
    expect(tokenNote(kind, text)).toContain(words);
  });

  it('leads to the app an app token names, and to the list for anything else', () => {
    expect(appPageOf('xapp-1-A0123-1-abc')).toBe(
      'https://api.slack.com/apps/A0123',
    );
    expect(appPageOf('xapp-1-../../evil-1')).toBe('https://api.slack.com/apps');
  });
});
