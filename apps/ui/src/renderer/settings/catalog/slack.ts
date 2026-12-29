import { defineSettings } from '../settings-catalog';

export const SLACK_SETTINGS = defineSettings('slack', {
  app: {
    label: 'Your Slack app',
    words: 'connect slack bot token workspace disconnect integration',
    desktopOnly: true,
  },
  owner: {
    label: 'You in Slack',
    words: 'owner who may start agents code',
    desktopOnly: true,
  },
  places: {
    label: 'Where messages start work',
    words: 'trigger channel direct message mention start an agent',
    desktopOnly: true,
  },
});
