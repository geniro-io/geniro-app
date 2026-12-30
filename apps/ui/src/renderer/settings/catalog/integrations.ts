import { defineSettings } from '../settings-catalog';

export const INTEGRATIONS_SETTINGS = defineSettings('integrations', {
  slack: {
    label: 'Slack',
    words:
      'your slack app connect bot token workspace disconnect application command install manifest',
    desktopOnly: true,
  },
  slackOwner: {
    label: 'You in Slack',
    words: 'owner who may start agents code',
    desktopOnly: true,
  },
  slackTeams: {
    label: 'Teams started from Slack',
    words: 'trigger channel direct message mention start a team',
    desktopOnly: true,
  },
});
