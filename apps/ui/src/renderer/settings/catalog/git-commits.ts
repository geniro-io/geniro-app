import { defineSettings } from '../settings-catalog';

export const GIT_COMMITS_SETTINGS = defineSettings('git-commits', {
  mode: {
    label: 'Who is named',
    words: 'commit marking sign agents commits co-author author off',
    help: 'It applies to commits made by the agents of a team from your Teams library, in chats started after the change; a team put together in a chat, a chat without a team and the Manager are never named. A project or a team can choose differently on its own page. Commits already made are never rewritten.\n\nWith Author, repositories that check sign-offs, contributor agreements or commit authors may refuse the commit.',
  },
  nameTemplate: {
    label: 'Name',
    within: 'Sign agents’ commits',
    description: 'Fills in {name}, {team}, {agent} and {model}.',
    words: 'commit name template placeholders',
  },
  addressTemplate: {
    label: 'Email',
    within: 'Sign agents’ commits',
    description: 'Fills in {member}, which is required, and {team}.',
    words: 'commit address template placeholders',
  },
  agentTrailer: {
    label: 'Add the CLI and model',
    description: 'One more line, such as “claude · opus”.',
    words: 'add cli and model line trailer geniro-agent',
  },
  autoFix: {
    label: 'Fix failed checks and conflicts without asking',
    description:
      'Up to 3 tries, and one message when all checks pass. Each uses your subscription.',
    words: 'fix pull requests automatically ci merge requests',
  },
});
