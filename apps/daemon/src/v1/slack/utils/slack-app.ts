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

const MANIFEST = {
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

/** Slack's own page for creating an app, filled in; the user presses Create there. */
export const CREATE_SLACK_APP_URL = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(MANIFEST))}`;
