import { defineSettings } from '../settings-catalog';

export const GIT_COMMITS_SETTINGS = defineSettings('git-commits', {
  mode: {
    label: 'Commit marking',
    hint: 'What the commits made by the members of your teams say about who made them. Off leaves them as each agent’s CLI writes them. Co-author keeps you as the author and adds a Co-authored-by line naming the member. Author makes the member the author and keeps you as the committer.\n\nIt applies to commits made by the members of a team from your Teams library; a team put together in a chat, a chat without a team and the command center are never marked. A project or a team can choose differently on its own page, and commits already made are never rewritten.',
  },
  nameTemplate: {
    label: 'Name',
    description: 'Placeholders: {name}, {team}, {agent}, {model}.',
    hint: 'The name a member signs with. {name} is the member’s name, {team} the team’s name, {agent} the agent that ran the turn (such as claude) and {model} its model. A placeholder this does not know stays as typed.\n\nA Co-authored-by line is kept within 100 bytes, the limit commit checks usually set (a letter outside English takes two or more): a long one loses the team first, then the end of the name. The address is never cut.',
  },
  addressTemplate: {
    label: 'Address',
    description:
      'Placeholders: {member} (required), {team}. A member can have its own on its team page.',
    hint: '{member} is the member’s id and {team} the team’s short name, both as lower-case letters, digits and dashes. {member} is required, so each member signs with its own address. The default ends in .invalid, so it belongs to nobody: GitHub and other tools show no avatar for it.\n\nA member can have its own address on its team page — one on your domain that has a Gravatar, or a GitHub App’s noreply address — and that one wins.',
  },
  autoFix: {
    label: 'Fix pull requests automatically',
    description:
      'Failed CI and conflicts go back to the agent, up to 3 tries. Each try uses your subscription.',
    hint: 'On: Geniro watches the pull requests and merge requests your threads open. Once every check has finished, it sends failed checks and conflicts to the agent in the same thread, and calls you after three tries in a row. A thread or a single pull request can be switched off on its own, in its Pull requests tab.\n\nPull requests opened before this version stay off until you switch one on.',
  },
  agentTrailer: {
    label: 'Add CLI and model line',
    description: 'Adds a Geniro-Agent line, such as “claude · opus”.',
    hint: 'On: each marked commit also gets a Geniro-Agent line naming the CLI and the model that made it, so a history read outside Geniro shows them too. Some CLIs already write their own model line; this one is Geniro’s and is off by default.',
  },
});
