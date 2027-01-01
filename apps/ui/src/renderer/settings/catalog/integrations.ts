import { defineSettings } from '../settings-catalog';

export const INTEGRATIONS_SETTINGS = defineSettings('integrations', {
  linear: {
    label: 'Linear',
    words:
      'linear issue tracker tasks take tasks connect sign in mcp board tickets',
  },
  jira: {
    label: 'Jira',
    words:
      'jira atlassian issue tracker tasks take tasks connect sign in mcp board tickets',
  },
  github: {
    label: 'GitHub accounts',
    words:
      'github and gitlab gh git sign in sign out login account default push pull requests repository',
  },
  gitlab: {
    label: 'GitLab servers',
    words:
      'github and gitlab glab git sign in sign out login self-hosted access token merge requests repository',
  },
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
  slackColleagues: {
    label: 'Slack for your colleagues',
    words: 'company app line join admin workspace everyone team bot client id',
    desktopOnly: true,
  },
  slackTeams: {
    label: 'Teams started from Slack',
    words: 'trigger channel direct message mention start a team',
    desktopOnly: true,
  },
});
