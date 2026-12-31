/** Slack's own app, wherever it stands. */
export const SLACK_APP_URL = 'slack://open';

/** The conversation with one bot in the Slack app. */
export function slackChatUrl(teamId: string, userId: string): string {
  return `slack://user?team=${teamId}&id=${userId}`;
}

/** The two addresses above and nothing else of the `slack:` scheme. */
export function isSlackAppLink(url: string): boolean {
  return (
    url === SLACK_APP_URL ||
    /^slack:\/\/user\?team=[TE][A-Z0-9]+&id=[UW][A-Z0-9]+$/.test(url)
  );
}
