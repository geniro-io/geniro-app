import type { EntityManager } from '@mikro-orm/sqlite';

import {
  HOST_RUN_TEAM_TOOL,
  type RunAgentRow,
  SINGLE_AGENT_NODE,
} from '../../v1/agents/chat.types';
import type { PendingAgentCall } from '../../v1/agents/utils/chat-team';
import { CHAT_TEAM_ORIGIN, chatTeamIdOf } from '../../v1/agents/utils/run-kind';
import { Run } from '../../v1/runs/entity/run.entity';
import { AgentKind } from '../../v1/runs/runs.types';
import {
  type PendingTeamProposal,
  type RunStartProposal,
  type RunTeamCardMember,
  type Team,
  TeamSchema,
} from '../../v1/teams/teams.types';
import { teamSnapshotOf } from '../../v1/teams/utils/team-snapshot';
import { WORKING_RUNS_PROFILE } from './stand-epics';
import { questionCardItem, waitingQuestionExtra } from './stand-seed-helpers';
import {
  fixtureId,
  reply,
  say,
  type SeedItem,
  turnComplete,
  writeChat,
} from './ui-fixtures.seeder';

const TAX_TITLE = 'Make EU promo codes apply after VAT';
const LONG_NAME =
  'payments-webhook-retry-and-idempotency-reviewer-for-checkout';
const LONG_TITLE =
  'Retry every payment webhook exactly once and keep the order totals right when the provider sends it twice';

type RowState = Pick<RunAgentRow, 'status'> &
  Partial<Pick<RunAgentRow, 'activity' | 'awaiting' | 'hold' | 'line'>>;

interface Helper {
  name: string;
  title: string;
  agent?: AgentKind;
  row: RowState;
  /** Its start never happened, so no call carries it. */
  unstarted?: true;
}

const waitsOn = (
  kind: 'commands' | 'monitor',
): NonNullable<RunAgentRow['activity']> => ({
  state: 'waiting',
  waitsFor: [
    {
      kind,
      what: kind === 'commands' ? '1 command' : 'the deploy log',
      count: kind === 'commands' ? 1 : null,
      callId: null,
      since: null,
    },
  ],
});

const running = (title: string, name: string): Helper => ({
  name,
  title,
  row: { status: 'running', activity: { state: 'working', waitsFor: [] } },
});

const done = (name: string, title: string, line: string | null): Helper => ({
  name,
  title,
  row: { status: 'completed', line },
});

const pending = (
  name: string,
  title: string,
  hold: RunAgentRow['hold'],
): Helper => ({
  name,
  title,
  row: { status: 'pending', hold },
  unstarted: true,
});

const ONE: readonly Helper[] = [running(TAX_TITLE, 'tax-rules')];

const STARTING: readonly Helper[] = [
  pending('tax-rules', TAX_TITLE, null),
  pending('promo-tests', 'Cover the refunds with tests', {
    kind: 'commands',
    count: 1,
  }),
  pending('copy-review', 'Read the checkout copy', {
    kind: 'monitors',
    count: 1,
  }),
  pending('a11y-audit', 'Check the keyboard path', {
    kind: 'sub-agents',
    count: 2,
  }),
];

const HELD: readonly Helper[] = [
  pending('tax-rules', TAX_TITLE, { kind: 'card', count: null }),
  pending('promo-tests', 'Cover the refunds with tests', {
    kind: 'restart',
    count: null,
  }),
  {
    name: 'copy-review',
    title: 'Read the checkout copy',
    agent: AgentKind.Codex,
    row: { status: 'running', activity: { state: 'queued', waitsFor: [] } },
  },
  running(LONG_TITLE, LONG_NAME),
];

const WAITING: readonly Helper[] = [
  {
    name: 'migration-check',
    title: 'Rehearse the billing migration on a copy',
    row: { status: 'running', activity: waitsOn('commands') },
  },
  {
    name: 'deploy-watch',
    title: 'Watch the first deploy',
    row: { status: 'running', activity: waitsOn('monitor') },
  },
  {
    name: 'tax-rules',
    title: TAX_TITLE,
    row: {
      status: 'running',
      awaiting: 'answer',
      activity: { state: 'waiting', waitsFor: [] },
    },
  },
  {
    name: 'promo-tests',
    title: 'Cover the refunds with tests',
    row: {
      status: 'running',
      awaiting: 'approval',
      activity: { state: 'waiting', waitsFor: [] },
    },
  },
];

const SETTLING: readonly Helper[] = [
  {
    name: 'flaky-hunter',
    title: 'Find why the refund test fails on CI',
    row: { status: 'running', activity: { state: 'stalled', waitsFor: [] } },
  },
  done(
    'tax-rules',
    TAX_TITLE,
    'Promo codes now apply after VAT in all 27 countries',
  ),
  done('copy-review', 'Read the checkout copy', null),
  {
    name: 'promo-tests',
    title: 'Cover the refunds with tests',
    row: {
      status: 'failed',
      line: 'The test database refused the connection',
    },
  },
];

const CLOSED: readonly Helper[] = [
  {
    name: 'translator',
    title: 'Translate the help centre into German',
    row: { status: 'cancelled' },
  },
  {
    name: 'glossary',
    title: 'Collect the product words',
    row: { status: 'cancelled' },
    unstarted: true,
  },
  {
    name: 'screenshots',
    title: 'Retake the help pictures',
    agent: AgentKind.Codex,
    row: {
      status: 'failed',
      line: 'Codex is not installed on this Mac',
    },
    unstarted: true,
  },
  done('proofreader', 'Proofread the German pages', 'Fixed 14 typos'),
];

const TWELVE: readonly Helper[] = [
  running('Check the direct dependencies', 'deps-direct'),
  done('deps-dev', 'Check the build tools', 'Three tools are out of support'),
  running('Read every licence', 'licences'),
  {
    name: 'advisories',
    title: 'Match the lockfile with the advisories',
    row: {
      status: 'running',
      awaiting: 'approval',
      activity: { state: 'waiting', waitsFor: [] },
    },
  },
  running('Measure what each package weighs', 'bundle-size'),
  {
    name: 'native-modules',
    title: 'Rebuild the native modules',
    row: { status: 'running', activity: { state: 'stalled', waitsFor: [] } },
  },
  running('Find unused packages', 'unused'),
  {
    name: 'upgrade-plan',
    title: 'Write the upgrade order',
    row: { status: 'running', activity: waitsOn('commands') },
  },
  done('pins', 'Explain every pinned version', 'Four pins still need a reason'),
  {
    name: 'duplicates',
    title: 'Find packages installed twice',
    row: { status: 'failed', line: 'The lockfile could not be parsed' },
  },
  done('changelogs', 'Read the breaking changes', null),
  running('Draft the summary', 'summary'),
];

const slugOf = (name: string): string => name.toLowerCase();

/** A row a called agent wrote in its own conversation. */
const saidIn = (
  callId: string | null,
  memberId: string,
  item: SeedItem,
): SeedItem => ({
  ...item,
  memberId,
  payload: { ...(item.payload as object), callId },
});

const statusWords = (names: readonly string[]): string =>
  names.length > 3
    ? `Started ${names.length} agents.`
    : `Started ${new Intl.ListFormat('en', { type: 'conjunction' }).format(names)}.`;

interface AgentsChat {
  id: string;
  title: string;
  minutesAgo: number;
  ask: string;
  helpers: readonly Helper[];
  /** A helper's question the user has not answered. */
  asking?: string;
}

function teamOf(title: string, helpers: readonly Helper[]): Team {
  return TeamSchema.parse({
    name: title,
    members: [
      {
        id: SINGLE_AGENT_NODE,
        name: 'Claude',
        role: 'Leads this chat',
        agent: AgentKind.Claude,
        approval: 'ask',
      },
      ...helpers.map((helper) => ({
        id: slugOf(helper.name),
        name: helper.name,
        role: helper.title,
        agent: helper.agent ?? AgentKind.Claude,
        approval: 'ask',
      })),
    ],
    triggers: [{ kind: 'first-message', member: SINGLE_AGENT_NODE }],
    instructionBlocks: [],
  });
}

function writeAgentsChat(
  em: EntityManager,
  cwd: string,
  spec: AgentsChat,
): void {
  const runId = fixtureId(spec.id);
  const at = new Date(Date.now() - spec.minutesAgo * 60_000).toISOString();
  const helpers = spec.helpers.map((helper, index) => ({
    helper,
    memberId: slugOf(helper.name),
    launchId: `${runId}-launch-${index + 1}`,
    callId: helper.unstarted ? null : `c${index + 1}`,
  }));
  const begun = helpers.filter((one) => one.callId !== null);
  const members = spec.helpers.filter((helper) => !helper.unstarted);
  const asked = helpers.find(({ helper }) => helper.name === spec.asking);
  const questions = [
    {
      header: 'Rounding',
      question: 'Should VAT be rounded per line or per order?',
      options: [
        { label: 'Per line', description: 'What the invoices show today.' },
        { label: 'Per order', description: 'What the law allows.' },
      ],
    },
  ];
  const items: SeedItem[] = [
    say(spec.ask),
    {
      ...reply('I will hand parts of this to agents.'),
      memberId: begun.length > 0 ? SINGLE_AGENT_NODE : null,
    },
    ...(begun.length === 0
      ? []
      : [
          {
            kind: 'system' as const,
            memberId: null,
            payload: {
              severity: 'info',
              message: statusWords(begun.map(({ helper }) => helper.name)),
              agentCalls: {
                phase: 'started',
                calls: begun.map((one) => ({
                  callId: one.callId,
                  launchId: one.launchId,
                  memberId: one.memberId,
                  agent: one.helper.agent ?? AgentKind.Claude,
                  name: one.helper.name,
                  title: one.helper.title,
                })),
              },
            },
          },
        ]),
    ...begun.flatMap((one): SeedItem[] => [
      {
        kind: 'call_started',
        memberId: SINGLE_AGENT_NODE,
        payload: {
          callId: one.callId,
          callerNodeId: SINGLE_AGENT_NODE,
          calleeNodeId: one.memberId,
          mode: 'async',
          message: `${one.helper.title}. Report back what you changed.`,
          title: one.helper.title,
          launchId: one.launchId,
        },
      },
      {
        kind: 'status',
        memberId: one.memberId,
        payload: {
          nodeId: one.memberId,
          status: 'running',
          callId: one.callId,
        },
      },
      saidIn(
        one.callId,
        one.memberId,
        reply(`Reading what ${one.helper.name} needs to change.`),
      ),
    ]),
    ...(asked === undefined
      ? []
      : [
          saidIn(
            asked.callId,
            asked.memberId,
            questionCardItem(`${runId}-question`, questions),
          ),
        ]),
    ...begun
      .filter(({ helper }) => helper.row.status !== 'running')
      .flatMap((one): SeedItem[] => [
        saidIn(one.callId, one.memberId, {
          kind: 'status',
          payload: { nodeId: one.memberId, status: one.helper.row.status },
        }),
        {
          kind: 'call_result',
          memberId: SINGLE_AGENT_NODE,
          payload: {
            callId: one.callId,
            callerNodeId: SINGLE_AGENT_NODE,
            calleeNodeId: one.memberId,
            mode: 'async',
            sessionId: null,
            ...(one.helper.row.status === 'completed'
              ? {
                  status: 'ok',
                  result: {
                    call_id: one.callId,
                    agent: one.memberId,
                    text: one.helper.row.line ?? '',
                  },
                }
              : {
                  status: 'error',
                  error:
                    one.helper.row.status === 'cancelled'
                      ? 'CALLEE_CANCELLED: you stopped it'
                      : (one.helper.row.line ?? 'failed'),
                }),
          },
        },
      ]),
  ];
  const working = spec.helpers.some(
    ({ row }) => row.status === 'running' || row.status === 'pending',
  );
  // Older than the run row, so a replay of this ended turn settles nothing
  // while agents still work.
  items.push({
    ...turnComplete(),
    ...(working ? { secondsAgo: spec.minutesAgo * 60 + 60 } : {}),
  });
  writeChat(em, {
    id: spec.id,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    cwd,
    status: working ? 'running' : 'completed',
    items,
    ...(members.length === 0
      ? {}
      : {
          team: {
            teamId: chatTeamIdOf(runId),
            snapshot: teamSnapshotOf(teamOf(spec.title, members)),
            members: [
              { id: SINGLE_AGENT_NODE, agentKind: AgentKind.Claude },
              ...members.map((helper) => ({
                id: slugOf(helper.name),
                agentKind: helper.agent ?? AgentKind.Claude,
              })),
            ],
          },
        }),
    ...(asked === undefined
      ? {}
      : {
          extra: waitingQuestionExtra(
            `${runId}-question`,
            questions,
            asked.memberId,
          ),
        }),
  });
  const rows: RunAgentRow[] = helpers.map((one) => ({
    id: one.launchId,
    launchId: one.helper.row.status === 'pending' ? one.launchId : null,
    callId: one.callId,
    memberId: one.callId === null ? null : one.memberId,
    name: one.helper.name,
    title: one.helper.title,
    activity: null,
    awaiting: null,
    hold: null,
    line: null,
    ...one.helper.row,
    startedAt: one.callId === null ? null : at,
  }));
  const waiting: PendingAgentCall[] = helpers
    .filter(({ helper }) => helper.row.status === 'pending')
    .map((one, index) => ({
      callId: `c${begun.length + index + 1}`,
      launchId: one.launchId,
      agentId: null,
      described: { name: one.helper.name },
      name: one.helper.name,
      title: one.helper.title,
      message: `${one.helper.title}. Report back what you changed.`,
      mode: 'async',
      ...(one.helper.row.hold ? { hold: one.helper.row.hold } : {}),
    }));
  const run = em.getUnitOfWork().getById(Run, runId);
  if (run === undefined) {
    throw new Error(`the seeded run ${runId} was not written`);
  }
  Object.assign(run, {
    agentRows: JSON.stringify(rows),
    pendingAgentCalls: waiting.length === 0 ? null : JSON.stringify(waiting),
    ...(members.length === 0
      ? {}
      : {
          teamOrigin: CHAT_TEAM_ORIGIN,
          teamJoined: JSON.stringify(
            members.map((helper) => ({
              memberId: slugOf(helper.name),
              agentId: null,
              callable: false,
              joinedAt: at,
              by: 'agent',
            })),
          ),
        }),
    // Another profile's run is left alone by a boot: its agents stay as drawn.
    profileId: WORKING_RUNS_PROFILE,
  });
}

const cardMember = (
  name: string,
  agent: AgentKind,
  model: string | null,
  over: Partial<RunTeamCardMember> = {},
): RunTeamCardMember => ({
  memberId: slugOf(name),
  name,
  role: `Works on ${name}`,
  agent,
  model,
  profile: null,
  approval: 'ask',
  ...over,
});

interface StartCard {
  id: string;
  title: string;
  minutesAgo: number;
  ask: string;
  asked: boolean;
  summary: string;
  reason?: string;
  plan?: string[];
  leavesPlan?: boolean;
  members: readonly {
    member: RunTeamCardMember;
    task: string;
    otherAccount?: boolean;
  }[];
}

function writeStartCardChat(
  em: EntityManager,
  cwd: string,
  spec: StartCard,
): void {
  const runId = fixtureId(spec.id);
  const lead = cardMember('Claude', AgentKind.Claude, null, {
    memberId: SINGLE_AGENT_NODE,
    role: 'Leads this chat',
  });
  const team = TeamSchema.parse({
    name: spec.title,
    members: [lead, ...spec.members.map(({ member }) => member)].map(
      (member) => ({
        id: member.memberId,
        name: member.name,
        role: member.role,
        agent: member.agent,
        approval: 'ask',
      }),
    ),
    triggers: [{ kind: 'first-message', member: SINGLE_AGENT_NODE }],
    instructionBlocks: [],
  });
  const proposal: RunStartProposal = {
    mode: 'run-start',
    team,
    slug: '',
    summary: spec.summary,
    reason: spec.reason,
    autoAgents: [],
    asked: spec.asked,
    words: null,
    leavesPlan: spec.leavesPlan ?? false,
    plan: spec.plan ?? [],
    lead,
    members: spec.members.map(({ member, task, otherAccount }) => ({
      member,
      task,
      title: task.split('.')[0]!,
      agentId: null,
      otherAccount: otherAccount ?? false,
    })),
  };
  const requestId = `${runId}-card`;
  writeChat(em, {
    id: spec.id,
    title: spec.title,
    minutesAgo: spec.minutesAgo,
    cwd,
    items: [
      say(spec.ask),
      reply('I can split this up. Here is who would take what.'),
      {
        kind: 'approval_request',
        payload: {
          id: requestId,
          toolName: HOST_RUN_TEAM_TOOL,
          input: proposal,
        },
      },
      turnComplete(),
    ],
  });
  const run = em.getUnitOfWork().getById(Run, runId);
  if (run === undefined) {
    throw new Error(`the seeded run ${runId} was not written`);
  }
  run.pendingTeamProposal = JSON.stringify({
    requestId,
    proposal,
  } satisfies PendingTeamProposal);
}

/**
 * Ordinary chats with agents under them in the list: every state a row draws,
 * one, four and twelve agents, and the card that starts them.
 */
export function writeChatAgents(em: EntityManager, cwd: string): void {
  const chats: AgentsChat[] = [
    {
      id: 'stand-agents-one',
      title: 'Check the EU tax rules',
      minutesAgo: 2,
      ask: 'Have an agent check the EU tax rules.',
      helpers: ONE,
    },
    {
      id: 'stand-agents-waiting',
      title: 'Ship the billing migration',
      minutesAgo: 4,
      ask: 'Split the billing migration between agents.',
      helpers: WAITING,
      asking: 'tax-rules',
    },
    {
      id: 'stand-agents-held',
      title: 'Review the onboarding copy',
      minutesAgo: 6,
      ask: 'Split the onboarding review between agents.',
      helpers: HELD,
    },
    {
      id: 'stand-agents-settling',
      title: 'Investigate the flaky checkout tests',
      minutesAgo: 9,
      ask: 'Find out why checkout tests are flaky.',
      helpers: SETTLING,
    },
    {
      id: 'stand-agents-closed',
      title: 'Translate the help centre',
      minutesAgo: 14,
      ask: 'Translate the help centre.',
      helpers: CLOSED,
    },
    {
      id: 'stand-agents-twelve',
      title: 'Audit every dependency before the release',
      minutesAgo: 18,
      ask: 'Audit every dependency before the release.',
      helpers: TWELVE,
    },
    {
      id: 'stand-agents-starting',
      title: 'Split the checkout redesign',
      minutesAgo: 22,
      ask: 'Split the checkout redesign between agents.',
      helpers: STARTING,
    },
  ];
  for (const chat of chats) {
    writeAgentsChat(em, cwd, chat);
  }
  writeStartCardChat(em, cwd, {
    id: 'stand-agents-card-suggested',
    title: 'Prepare the release notes',
    minutesAgo: 25,
    ask: 'Prepare the release notes for 2.14.',
    asked: false,
    summary: 'Split the release notes between two agents',
    reason:
      'The notes cover two areas that do not depend on each other, so two agents finish sooner.',
    members: [
      {
        member: cardMember('notes-ui', AgentKind.Claude, null),
        task: 'Write the notes for the screens that changed.',
      },
      {
        member: cardMember('notes-daemon', AgentKind.Codex, 'gpt-5.5'),
        task: 'Write the notes for the server changes.',
      },
    ],
  });
  writeStartCardChat(em, cwd, {
    id: 'stand-agents-card-asked',
    title: 'Move the billing data',
    minutesAgo: 28,
    ask: 'Start five agents to move the billing data.',
    asked: true,
    summary: 'Start the agents that move the billing data',
    plan: ['Copy the tables', 'Check the totals', 'Switch the reads'],
    members: [
      {
        member: cardMember('schema', AgentKind.Claude, null),
        task: 'Draft the new tables.',
      },
      {
        member: cardMember('copy', AgentKind.Codex, 'gpt-5.5'),
        task: 'Copy the old rows.',
      },
      {
        member: cardMember('totals', AgentKind.Claude, 'claude-sonnet-5-6'),
        task: 'Compare the totals before and after.',
      },
      {
        member: cardMember('tax-rules', AgentKind.Claude, null, {
          profile: 'Work',
        }),
        task: 'Check the VAT columns.',
        otherAccount: true,
      },
      {
        member: cardMember('docs', AgentKind.Claude, null),
        task: 'Write down the order of the switch.',
      },
    ],
  });
  writeStartCardChat(em, cwd, {
    id: 'stand-agents-card-plan',
    title: 'Plan the database rename',
    minutesAgo: 31,
    ask: 'Start an agent to rename the database.',
    asked: true,
    summary: 'Start an agent that renames the database',
    leavesPlan: true,
    members: [
      {
        member: cardMember('rename', AgentKind.Claude, null),
        task: 'Rename the database and every place that names it.',
      },
    ],
  });
}
