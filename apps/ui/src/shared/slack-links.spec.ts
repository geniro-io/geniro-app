import { describe, expect, it } from 'vitest';

import { isSlackAppLink, SLACK_APP_URL, slackChatUrl } from './slack-links';

describe('links into the Slack app', () => {
  it('hands the system the two addresses Geniro makes', () => {
    expect(isSlackAppLink(SLACK_APP_URL)).toBe(true);
    expect(isSlackAppLink(slackChatUrl('T0ABC', 'U0BOT'))).toBe(true);
  });

  it.each([
    'slack://channel?team=T0ABC&id=C0ABC',
    'slack://user?team=T0ABC&id=U0BOT&message=hi',
    'slack://open?team=T0ABC',
    'https://slack.com',
    'file:///etc/passwd',
  ])('refuses %s', (url) => {
    expect(isSlackAppLink(url)).toBe(false);
  });
});
