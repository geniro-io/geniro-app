/** What the app must be allowed to do, and what each is for: `docs/features/slack.md`. */
export const SLACK_BOT_SCOPES = [
  'app_mentions:read',
  'assistant:write',
  'chat:write',
  'reactions:write',
  'im:history',
  'channels:history',
  'groups:history',
  'channels:read',
  'groups:read',
] as const;

/** The app Geniro asks Slack to make, whichever way it is made. */
export const SLACK_APP_MANIFEST = {
  display_information: {
    name: 'Geniro',
    description: 'Starts agents in Geniro on your Mac',
  },
  features: {
    agent_view: {
      agent_description:
        'Starts your team of agents in Geniro on your Mac and brings its questions and answers back here. Listens to you alone.',
    },
    app_home: {
      home_tab_enabled: false,
      messages_tab_enabled: true,
      messages_tab_read_only_enabled: false,
      agent_tasks_enabled: false,
    },
    bot_user: { display_name: 'Geniro', always_online: false },
  },
  oauth_config: { scopes: { bot: SLACK_BOT_SCOPES } },
  settings: {
    event_subscriptions: {
      bot_events: [
        'agent_session_stopped',
        'app_mention',
        'message.channels',
        'message.groups',
        'message.im',
      ],
    },
    interactivity: { is_enabled: true },
    org_deploy_enabled: false,
    socket_mode_enabled: true,
    token_rotation_enabled: false,
  },
};

/** The same app under a name of the user's own. */
export function slackAppManifestNamed(name: string): object {
  const { display_information: display, features } = SLACK_APP_MANIFEST;
  return {
    ...SLACK_APP_MANIFEST,
    display_information: { ...display, name },
    features: {
      ...features,
      bot_user: { ...features.bot_user, display_name: name },
    },
  };
}

/** The app a pair of tokens belongs to, as its app token names it. */
export function appIdOf(appToken: string): string | undefined {
  return appToken.split('-')[2];
}

/** What the app cannot do without each permission, in the words after "The app may not". */
export const SCOPE_WORDS: Record<(typeof SLACK_BOT_SCOPES)[number], string> = {
  'app_mentions:read': 'see its mentions',
  'assistant:write': 'show that it works',
  'chat:write': 'write messages',
  'reactions:write': 'add reactions',
  'im:history': 'read direct messages',
  'channels:history': 'read public channels',
  'groups:history': 'read private channels',
  'channels:read': 'list public channels',
  'groups:read': 'list private channels',
};

/** Slack's own page for creating an app, filled in; the user presses Create there. */
export const CREATE_SLACK_APP_URL = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(SLACK_APP_MANIFEST))}`;
