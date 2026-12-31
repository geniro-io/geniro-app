import { DAEMON_PREFERRED_PORT } from '../../../utils/handshake';

export const SLACK_SIGN_IN_RETURN_PATH = '/v1/slack/oauth/callback';

/** What a company app may do for the person who signs in: make a Slack app, change it and install it. */
export const SLACK_COMPANY_SCOPES = [
  'app_configurations:read',
  'app_configurations:write',
  'managed_apps:install',
] as const;

/** Where Slack sends the browser back; it takes `localhost` and refuses `127.0.0.1`. */
export function slackSignInReturn(port: number | null): string {
  return `http://localhost${port === null ? '' : `:${port}`}${SLACK_SIGN_IN_RETURN_PATH}`;
}

/**
 * The app one person makes for a whole company. It has no bot and no secret of
 * use to Geniro: each colleague signs in through it, and it makes them a bot.
 */
const COMPANY_APP_MANIFEST = {
  display_information: {
    name: 'Geniro company app',
    description: 'Makes a Geniro bot for each colleague who joins',
  },
  oauth_config: {
    // Slack takes any port for the address without one; the usual port stands beside it by name.
    redirect_urls: [
      slackSignInReturn(null),
      slackSignInReturn(DAEMON_PREFERRED_PORT),
    ],
    scopes: { user: SLACK_COMPANY_SCOPES },
    pkce_enabled: true,
  },
  settings: {
    org_deploy_enabled: false,
    socket_mode_enabled: false,
    token_rotation_enabled: false,
  },
};

/** Slack's own page for creating the company app, filled in. */
export const CREATE_COMPANY_APP_URL = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(COMPANY_APP_MANIFEST))}`;

/** Two numbers with a dot between them. Public: every sign-in address shows it. */
export const SLACK_CLIENT_ID = /^\d{6,}\.\d{6,}$/;

/** A name to start from, so that the bots of a company are not all called the same. */
export function suggestedBotName(username: string): string {
  const first = /^\p{L}+/u.exec(username)?.[0] ?? '';
  return `Geniro ${first.charAt(0).toUpperCase()}${first.slice(1)}`
    .trim()
    .slice(0, SLACK_APP_NAME_LENGTH);
}

export const SLACK_APP_NAME_LENGTH = 35;
