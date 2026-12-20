import type { EntityManager } from '@mikro-orm/sqlite';

import {
  HOST_BROWSER_HOST_CARD,
  HOST_DELETE_TEAM_TOOL,
  HOST_MESSAGE_THREAD_TOOL,
  HOST_PLAN_TOOL,
  HOST_PLUGIN_TOOL,
  HOST_PROJECT_INSTRUCTIONS_TOOL,
  HOST_PROPOSE_TEAM_TOOL,
  HOST_QUESTION_TOOL,
  HOST_RUN_TEAM_TOOL,
  HOST_SAVE_PROJECT_TOOL,
  HOST_SAVE_SETTINGS_TOOL,
  type HostQuestion,
  SINGLE_AGENT_NODE,
} from '../../v1/agents/chat.types';
import {
  hostCardQuestions,
  hostQuestionCardInput,
} from '../../v1/agents/utils/host-question';
import { TeamSchema } from '../../v1/teams/teams.types';
import {
  reply,
  REPO_ROOT,
  say,
  type SeedItem,
  writeChat,
} from './ui-fixtures.seeder';

/** The rich-thread scenario's second run: one answered card of every approval kind. */
export const ANSWERED_CARDS_RUN_ID = '5eed0000-0000-4000-8000-000000000002';

export const ANSWERED_CARDS_TITLE = 'Answered cards — every approval card';

const SESSION_OPTION = {
  id: 'session',
  label: 'Allow for this session',
  allow: true,
  scope: 'session',
};

const QUESTIONS: HostQuestion[] = [
  {
    header: 'Retries',
    question: 'How many attempts before the order is parked?',
    options: [
      { label: '3 attempts', description: 'Parked after the third failure.' },
      { label: '5 attempts', description: 'Parked after the fifth failure.' },
    ],
  },
];

const REVIEW_TEAM = TeamSchema.parse({
  name: 'Review team',
  members: [
    {
      id: 'lead',
      name: 'Lead',
      role: 'Plans the review and answers the user',
      agent: 'claude',
      approval: 'ask',
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      role: 'Reads the change before it ships',
      agent: 'codex',
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [],
  stages: [
    {
      id: 'review',
      title: 'Review',
      goal: 'The reviewer found nothing left to fix.',
      responsible: ['reviewer'],
    },
  ],
});

const SETTINGS_CARD = {
  resource: 'settings',
  action: 'change',
  name: 'Settings',
  summary: 'Change 2 settings',
  primary: 'Save changes',
  changes: [
    {
      label: 'Theme',
      was: 'System',
      becomes: 'Dark',
      tag: 'changed',
      vocabulary: 'theme',
    },
    {
      label: 'Keep archived chats for',
      was: 'Forever',
      becomes: '90 days',
      tag: 'changed',
    },
  ],
  notices: ['Archived chats older than 90 days are deleted.'],
  settings: {
    patch: { theme: 'dark' },
    expected: { theme: 'system' },
    macOnly: [],
  },
};

const DELETE_TEAM_CARD = {
  resource: 'team',
  action: 'delete',
  name: 'Review team',
  summary: 'Delete team Review team',
  primary: 'Delete team',
  consequences: [
    { kind: 'deleted', label: 'Review team.team.yaml' },
    { kind: 'kept', label: 'Chats that ran this team' },
  ],
};

const PROJECT_CARD = {
  resource: 'project',
  action: 'create',
  name: 'Atlas',
  summary: 'Create project Atlas',
  primary: 'Create project',
  rows: [
    { label: 'Folder', value: '/Users/demo/acme-app', path: true },
    { label: 'Card key', value: 'ATL' },
    { label: 'Model', value: 'claude-opus-5-5', modelAgent: 'claude' },
  ],
  changes: [{ label: 'Name', was: null, becomes: 'Atlas', tag: 'added' }],
};

const TEAM_CREATE = {
  slug: 'review-team',
  mode: 'create',
  team: REVIEW_TEAM,
  autoAgents: ['reviewer'],
  summary: 'A review team for payment changes',
  reason: 'Payment changes want a second reader before they ship.',
};

const TEAM_REPLACE = {
  slug: 'review-team',
  mode: 'replace',
  replacesName: 'Review team',
  team: REVIEW_TEAM,
  autoAgents: ['reviewer'],
  summary: 'The reviewer moves to opus',
  reason: 'The reviewer missed a retry edge case on the last change.',
  diff: {
    identical: false,
    teamFields: [],
    addedMembers: [],
    removedMembers: [],
    changedMembers: [],
    addedBlocks: [],
    removedBlocks: [],
    changedBlocks: [],
    addedStages: ['Review'],
    removedStages: [],
    changedStages: [],
  },
};

const RUN_START = {
  slug: 'answered-run-team',
  mode: 'run-start',
  team: REVIEW_TEAM,
  autoAgents: ['reviewer'],
  summary: 'Review the retry change with a second agent',
  reason: 'The change touches payments, so a reviewer reads it first.',
  plan: ['Lead reads the webhook handler', 'Reviewer checks the retry'],
  lead: {
    memberId: 'lead',
    name: 'Lead',
    role: 'Plans the review and answers the user',
    agent: 'claude',
    model: null,
    profile: null,
    approval: 'ask',
  },
  members: [
    {
      member: {
        memberId: 'reviewer',
        name: 'Reviewer',
        role: 'Reads the change before it ships',
        agent: 'codex',
        model: 'gpt-5.5',
        profile: 'Work account',
        approval: 'auto',
      },
      task: 'Read the retry diff and the tests for it',
    },
  ],
};

const RUN_CHANGE = {
  slug: 'answered-run-team',
  mode: 'run-change',
  team: REVIEW_TEAM,
  autoAgents: [],
  summary: 'Give the reviewer a stronger model for this run',
  reason: 'The first review pass missed the double-charge case.',
  changes: [
    {
      op: 'update',
      memberId: 'reviewer',
      name: 'Reviewer',
      fields: [{ field: 'model', before: null, after: 'opus' }],
      task: null,
      profile: 'Work account',
    },
  ],
};

const PLUGIN_CARD = {
  summary: 'Show the nightly backup result in the right panel',
  slug: 'nightly-backup',
  name: 'Nightly backup',
  command: 'cat backup-status.json',
  folders: ['/Users/demo/acme-app'],
  refreshMinutes: 15,
  timeoutSeconds: 10,
  buttons: [
    { id: 'retry', command: 'node scripts/backup.mjs --retry', confirm: true },
  ],
  view: [],
  new_string: 'name: Nightly backup\ncommand: cat backup-status.json\n',
};

const PROJECT_INSTRUCTIONS_CARD = {
  summary: 'Cap payment retries in the project instructions',
  old_string:
    'Run the payment tests against the gateway fake.\nKeep retries off in tests.\n',
  new_string:
    'Run the payment tests against the gateway fake.\nKeep retries off in tests, and cap them at five attempts.\nName every idempotency key after its order.\n',
  diff: [
    '--- a/instructions',
    '+++ b/instructions',
    '@@ -1,2 +1,3 @@',
    ' Run the payment tests against the gateway fake.',
    '-Keep retries off in tests.',
    '+Keep retries off in tests, and cap them at five attempts.',
    '+Name every idempotency key after its order.',
  ].join('\n'),
  ids: ['P-1', 'P-2'],
};

const PLAN = {
  title: 'Retry the payment webhook with backoff',
  steps: [
    { title: 'Wrap the gateway call', detail: 'At most 5 attempts.' },
    { title: 'Reuse the order idempotency key on every attempt' },
  ],
};

const THREAD_MESSAGE = {
  threadTitle: 'Billing cache — two agents asking',
  threadText:
    'The cache key changed. Can you check the invalidation before I ship?',
};

const BROWSER_HOST = {
  host: 'staging.acme-app.test',
  url: 'https://staging.acme-app.test/sign-in',
  memberName: 'Builder',
};

/** One approval request row, as an agent's card is stored. */
function ask(
  id: string,
  toolName: string,
  input: unknown,
  extra: Record<string, unknown> = {},
): SeedItem {
  return {
    kind: 'approval_request',
    payload: { id, toolName, input, ...extra },
  };
}

/** The verdict row that answers one request, written after it. */
function verdict(
  id: string,
  allow: boolean,
  extra: Record<string, unknown> = {},
): SeedItem {
  return { kind: 'approval_verdict', payload: { id, allow, ...extra } };
}

/** The rows of the answered-cards chat, in order: each card and its verdict, with text between groups. */
export function answeredCardItems(): SeedItem[] {
  const rows: SeedItem[] = [
    say('Every card kind, once approved and once declined.'),
    reply(
      'First, a question the agent asks before it changes the retry budget.',
    ),
    ask(
      'answered-question-approved',
      HOST_QUESTION_TOOL,
      hostQuestionCardInput(null, QUESTIONS),
      {
        questions: hostCardQuestions(QUESTIONS),
      },
    ),
    verdict('answered-question-approved', true, { answer: '3 attempts' }),
    ask(
      'answered-question-declined',
      HOST_QUESTION_TOOL,
      hostQuestionCardInput(null, QUESTIONS),
      {
        questions: hostCardQuestions(QUESTIONS),
      },
    ),
    verdict('answered-question-declined', false),
    reply(
      'Next, the resource cards: settings, a team delete and a new project.',
    ),
    ask('answered-settings-approved', HOST_SAVE_SETTINGS_TOOL, SETTINGS_CARD),
    verdict('answered-settings-approved', true, { outcome: 'saved' }),
    ask('answered-settings-declined', HOST_SAVE_SETTINGS_TOOL, SETTINGS_CARD),
    verdict('answered-settings-declined', false),
    ask(
      'answered-team-delete-approved',
      HOST_DELETE_TEAM_TOOL,
      DELETE_TEAM_CARD,
    ),
    verdict('answered-team-delete-approved', true, {
      outcome: 'not-saved',
      answer: 'the team file changed on disk',
    }),
    ask(
      'answered-team-delete-declined',
      HOST_DELETE_TEAM_TOOL,
      DELETE_TEAM_CARD,
    ),
    verdict('answered-team-delete-declined', false),
    ask('answered-project-approved', HOST_SAVE_PROJECT_TOOL, PROJECT_CARD),
    verdict('answered-project-approved', true, { outcome: 'saved' }),
    ask('answered-project-declined', HOST_SAVE_PROJECT_TOOL, PROJECT_CARD),
    verdict('answered-project-declined', false),
    reply(
      'Then the team proposals: a new team, a change to a team, and a run.',
    ),
    ask('answered-team-create-approved', HOST_PROPOSE_TEAM_TOOL, TEAM_CREATE),
    verdict('answered-team-create-approved', true, {
      outcome: { kind: 'saved', slug: 'review-team' },
    }),
    ask('answered-team-replace-approved', HOST_PROPOSE_TEAM_TOOL, TEAM_REPLACE),
    verdict('answered-team-replace-approved', true, {
      outcome: { kind: 'saved', slug: 'review-team' },
      answer: 'move the reviewer to codex too',
    }),
    ask('answered-team-replace-declined', HOST_PROPOSE_TEAM_TOOL, TEAM_REPLACE),
    verdict('answered-team-replace-declined', false, {
      answer: 'keep the reviewer on opus',
    }),
    ask('answered-run-start-approved', HOST_RUN_TEAM_TOOL, RUN_START),
    verdict('answered-run-start-approved', true, {
      outcome: { kind: 'started' },
    }),
    ask('answered-run-change-approved', HOST_RUN_TEAM_TOOL, RUN_CHANGE),
    verdict('answered-run-change-approved', true, {
      outcome: { kind: 'changed' },
    }),
    ask('answered-run-start-declined', HOST_RUN_TEAM_TOOL, RUN_START),
    verdict('answered-run-start-declined', false),
    reply('Plans, plugins and project instructions next.'),
    ask('answered-plan-approved', HOST_PLAN_TOOL, PLAN),
    verdict('answered-plan-approved', true, {
      answer: 'Start with the gateway fake',
    }),
    ask('answered-plan-declined', HOST_PLAN_TOOL, PLAN),
    verdict('answered-plan-declined', false, {
      answer: 'do the migration first',
    }),
    ask('answered-plugin-approved', HOST_PLUGIN_TOOL, PLUGIN_CARD),
    verdict('answered-plugin-approved', true, { outcome: 'saved' }),
    ask('answered-plugin-declined', HOST_PLUGIN_TOOL, PLUGIN_CARD),
    verdict('answered-plugin-declined', false),
    ask(
      'answered-instructions-approved',
      HOST_PROJECT_INSTRUCTIONS_TOOL,
      PROJECT_INSTRUCTIONS_CARD,
    ),
    verdict('answered-instructions-approved', true, {
      outcome: 'saved',
      answer: 'saved as revision 4',
    }),
    ask(
      'answered-instructions-declined',
      HOST_PROJECT_INSTRUCTIONS_TOOL,
      PROJECT_INSTRUCTIONS_CARD,
    ),
    verdict('answered-instructions-declined', false),
    reply('Last: a thread message, a browser host and a plain command.'),
    ask(
      'answered-thread-approved',
      HOST_MESSAGE_THREAD_TOOL,
      { thread: 'billing-cache', message: THREAD_MESSAGE.threadText },
      THREAD_MESSAGE,
    ),
    verdict('answered-thread-approved', true),
    ask(
      'answered-thread-denied',
      HOST_MESSAGE_THREAD_TOOL,
      { thread: 'billing-cache', message: THREAD_MESSAGE.threadText },
      THREAD_MESSAGE,
    ),
    verdict('answered-thread-denied', false),
    ask('answered-browser-approved', HOST_BROWSER_HOST_CARD, BROWSER_HOST, {
      options: [SESSION_OPTION],
    }),
    verdict('answered-browser-approved', true, { option: SESSION_OPTION }),
    ask('answered-browser-denied', HOST_BROWSER_HOST_CARD, BROWSER_HOST, {
      options: [SESSION_OPTION],
    }),
    verdict('answered-browser-denied', false),
    ask('answered-bash-approved', 'Bash', { command: 'pnpm db:migrate' }),
    verdict('answered-bash-approved', true),
    ask('answered-bash-denied', 'Bash', { command: 'pnpm db:migrate' }),
    verdict('answered-bash-denied', false),
  ];
  rows.push(reply('One agent button, pressed once.'));
  // A row's seq is its place in the chat, counted from 1.
  const actionSeq = rows.length + 1;
  rows.push(
    {
      kind: 'action',
      payload: {
        actionId: 'run-smoke',
        label: 'Run the smoke test',
        description: 'Sends a message asking for the staging smoke test.',
        once: true,
        spec: { kind: 'message', text: 'Run the smoke test against staging.' },
        publisher: { nodeId: SINGLE_AGENT_NODE, conversationId: '' },
      },
    },
    {
      kind: 'action_outcome',
      payload: {
        actionSeq,
        actionId: 'run-smoke',
        nodeId: SINGLE_AGENT_NODE,
        conversationId: '',
        state: 'succeeded',
        via: 'desktop',
      },
    },
    {
      kind: 'message',
      role: 'user',
      payload: { text: 'Run the smoke test against staging.' },
    },
    reply('That is every card kind, each once approved and once declined.'),
  );
  return rows.map((row, index) => ({
    ...row,
    secondsAgo: (rows.length - index) * 2,
  }));
}

/** Writes the answered-cards chat; called from the rich-thread scenario. */
export function writeAnsweredCards(em: EntityManager): void {
  writeChat(em, {
    id: 'stand-answered-cards',
    runId: ANSWERED_CARDS_RUN_ID,
    title: ANSWERED_CARDS_TITLE,
    minutesAgo: 5,
    cwd: REPO_ROOT,
    items: answeredCardItems(),
  });
}
