import { Seeder } from '@mikro-orm/seeder';
import type { EntityManager } from '@mikro-orm/sqlite';

import {
  HOST_QUESTION_TOOL,
  type HostQuestion,
} from '../../v1/agents/chat.types';
import { NodeStateDao } from '../../v1/agents/dao/node-state.dao';
import { RunDao } from '../../v1/agents/dao/run.dao';
import {
  hostCardQuestions,
  hostQuestionCardInput,
} from '../../v1/agents/utils/host-question';
import { serializePendingQuestion } from '../../v1/agents/utils/pending-question';
import {
  carriesUsage,
  usageFiguresFrom,
} from '../../v1/agents/utils/usage-figures';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import { Item } from '../../v1/runs/entity/item.entity';
import { NodeState } from '../../v1/runs/entity/node-state.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import type { ItemKind } from '../../v1/runs/runs.types';
import { TeamVersionDao } from '../../v1/stats/dao/team-version.dao';
import { UsageActivityDao } from '../../v1/stats/dao/usage-activity.dao';
import { UsageEventDao } from '../../v1/stats/dao/usage-event.dao';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import { TeamLedgerService } from '../../v1/stats/services/team-ledger.service';
import { TeamStoreService } from '../../v1/teams/services/team-store.service';
import { TeamSchema } from '../../v1/teams/teams.types';
import {
  readTeamSnapshot,
  teamSnapshotOf,
} from '../../v1/teams/utils/team-snapshot';
import {
  clearFixtureRuns,
  FIXTURE_ID_PREFIX,
  fixtureId,
  reply,
  say,
  seedCwd,
  type SeedItem,
  turnComplete,
  writeChat,
} from './ui-fixtures.seeder';

/** The environment variable naming the stand scenarios one seed run writes. */
export const STAND_SCENARIOS_ENV = 'GENIRO_SEED_SCENARIOS';

const STAND_PREFIX = `${FIXTURE_ID_PREFIX}stand-`;

export const STAND_SCENARIO_NAMES = [
  'waiting-question',
  'long-transcript',
  'waterfall-figures',
  'large-team-transcript',
] as const;

export type StandScenarioName = (typeof STAND_SCENARIO_NAMES)[number];

/** `teamsDir` is the team library the scenarios write to; unset, it is the profile's own. */
export type StandScenariosContext = {
  scenarios: readonly StandScenarioName[];
  teamsDir?: string;
};

/**
 * The scenarios `GENIRO_SEED_SCENARIOS` names, in the order they are known.
 *
 * Unset or blank means none. `all` means every scenario. Anything unknown
 * throws before a row is written, so a typo never leaves a half-seeded profile.
 */
export function standScenariosFrom(
  value: string | undefined,
): StandScenarioName[] {
  const named = (value ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  if (named.length === 0) {
    return [];
  }
  if (named.includes('working-threads')) {
    throw new Error(
      `"working-threads" needs a live daemon: start it with node scripts/stand/boot.mjs <worktree> --seed working-threads`,
    );
  }
  const unknownNames = named.filter(
    (name) => name !== 'all' && !isStandScenarioName(name),
  );
  if (unknownNames.length > 0) {
    throw new Error(
      `unknown stand scenario ${unknownNames.map((name) => `"${name}"`).join(', ')} in ${STAND_SCENARIOS_ENV} — known: ${[...STAND_SCENARIO_NAMES, 'all'].join(', ')}`,
    );
  }
  const every = named.includes('all');
  return STAND_SCENARIO_NAMES.filter((name) => every || named.includes(name));
}

function isStandScenarioName(name: string): name is StandScenarioName {
  return (STAND_SCENARIO_NAMES as readonly string[]).includes(name);
}

/** Writes the named scenarios under the stand prefix, replacing the previous ones. */
export class StandScenariosSeeder extends Seeder<StandScenariosContext> {
  override async run(
    em: EntityManager,
    context: StandScenariosContext,
  ): Promise<void> {
    await clearFixtureRuns(em, STAND_PREFIX);
    await em.nativeDelete(UsageEvent, { runId: { $like: `${STAND_PREFIX}%` } });
    const cwd = seedCwd();
    for (const name of context.scenarios) {
      SCENARIOS[name](em, cwd);
    }
    await em.flush();
    await replayLiveFigures(em);
    await em.flush();
    await stampTeamRunVersions(em);
    if (context.scenarios.includes('waterfall-figures')) {
      await saveWaterfallTeam(context.teamsDir);
    }
  }
}

/**
 * Writes the figures the live writers keep, read back off the rows just seeded.
 *
 * A turn's CLI time goes onto its run or member, as the chat path and the team
 * executor add it, and a turn's usage goes into the spend ledger, as the usage
 * recorder projects it. A stand then holds the figures a real profile would,
 * and the boot sweep reads them the same way.
 */
async function replayLiveFigures(em: EntityManager): Promise<void> {
  const runs = await em.find(Run, { id: { $like: `${STAND_PREFIX}%` } });
  const runDao = new RunDao(em);
  const nodeStateDao = new NodeStateDao(em);
  const usageDao = new UsageEventDao(em);
  const activityDao = new UsageActivityDao(em);
  for (const run of runs) {
    await activityDao.insertThreadOnce(run.id, run.createdAt, em);
    await activityDao.markMetricsMeasured(run.id, em);
    const states = await em.find(NodeState, { runId: run.id });
    const agentOf = new Map(
      states.map((state) => [state.memberId, state.agentKind]),
    );
    const teamName = readTeamSnapshot(run.teamSnapshot)?.name ?? null;
    const rows = await em.find(
      Item,
      { runId: run.id },
      { orderBy: { seq: 'asc' } },
    );
    for (const row of rows) {
      const figures = usageFiguresFrom(JSON.parse(row.payload));
      if (figures === null) {
        continue;
      }
      if (row.kind === 'turn_complete') {
        if (run.teamId === null) {
          await runDao.rememberWork(run.id, figures.durationMs, null, em);
        } else if (row.memberId !== null) {
          await nodeStateDao.rememberWork(
            run.id,
            row.memberId,
            figures.durationMs,
            null,
            em,
          );
        }
      }
      if (carriesUsage(row.kind)) {
        await usageDao.recordOnce(
          {
            runId: run.id,
            memberId: row.memberId,
            seq: row.seq,
            occurredAt: row.createdAt,
            agentKind:
              row.memberId === null
                ? run.agentKind
                : (agentOf.get(row.memberId) ?? null),
            model: null,
            cwd: run.cwd,
            teamName,
            ...figures,
          },
          em,
        );
      }
    }
  }
}

/**
 * The ledger's boot sweep: it stamps each team run's thread row with its team and
 * version and records the version, as a run's creation does on a live profile. Its
 * bus and change log serve only that live path.
 */
async function stampTeamRunVersions(em: EntityManager): Promise<void> {
  await new TeamLedgerService(
    em,
    {} as never,
    new RunDao(em),
    new UsageActivityDao(em),
    new TeamVersionDao(em),
    {} as never,
  ).sweep();
}

/** Puts the waterfall team in the library, the document its run's snapshot holds. */
async function saveWaterfallTeam(teamsDir: string | undefined): Promise<void> {
  await new TeamStoreService({ teamsDir }).save(
    WATERFALL_TEAM_ID,
    WATERFALL_TEAM,
  );
}

type Scenario = (em: EntityManager, cwd: string) => void;

const SCENARIOS: Record<StandScenarioName, Scenario> = {
  'waiting-question': writeWaitingQuestion,
  'long-transcript': writeLongTranscript,
  'waterfall-figures': writeWaterfallFigures,
  'large-team-transcript': writeLargeTeamTranscript,
};

const WAITING_QUESTIONS: HostQuestion[] = [
  {
    header: 'Fix',
    question: 'Which fix should the login redirect take?',
    options: [
      {
        label: 'Clear the stale session',
        description:
          'Sign the user out first, then send them to the sign-in page. The smaller change.',
      },
      {
        label: 'Follow the return address',
        description:
          'Keep the session and send the user back to the page they asked for.',
      },
    ],
  },
  {
    header: 'Scope',
    question: 'Should the fix cover sign-in on paired devices too?',
    options: [
      {
        label: 'Desktop only',
        description: 'Ship it for the app window now.',
      },
      {
        label: 'Desktop and paired devices',
        description: 'Also change the sign-in a phone or tablet goes through.',
      },
    ],
  },
];

/**
 * A thread waiting on an answer, and the command center that relays it.
 *
 * `pendingQuestion` is what a boot reads back to make the card answerable; the
 * roster row lets the boot's own review relay it. No relay row is seeded: that
 * one is the boot's to write.
 */
function writeWaitingQuestion(em: EntityManager, cwd: string): void {
  const requestId = fixtureId('stand-question');
  writeChat(em, {
    id: 'stand-waiting-thread',
    title: 'Fix the login redirect loop',
    minutesAgo: 6,
    cwd,
    items: [
      say(
        'The sign-in page sends me back to itself after I log in. Please fix it.',
      ),
      reply(
        'There are two ways to fix this. I need your choice before I change the code.',
      ),
      {
        kind: 'approval_request',
        payload: {
          id: requestId,
          toolName: HOST_QUESTION_TOOL,
          input: hostQuestionCardInput(null, WAITING_QUESTIONS),
          questions: hostCardQuestions(WAITING_QUESTIONS),
        },
      },
    ],
    extra: {
      pendingQuestion: serializePendingQuestion({
        kind: 'question',
        requestId,
        title: null,
        questions: WAITING_QUESTIONS,
      }),
    },
  });
  const joinedAt = new Date();
  em.create(
    CommandCenterRosterEntry,
    {
      managerRunId: fixtureId('stand-command-center'),
      threadRunId: fixtureId('stand-waiting-thread'),
      handle: 't1',
      reason: 'auto',
      note: null,
      joinedAt,
      leftAt: null,
      finishNewsSince: joinedAt,
    },
    { partial: true },
  );
  writeChat(em, {
    id: 'stand-command-center',
    title: 'Command center',
    minutesAgo: 5,
    cwd,
    items: [
      say('What is waiting on me?'),
      reply('One thread is waiting for your answer.'),
      turnComplete(),
    ],
    extra: { commandCenter: true },
  });
}

const LONG_TRANSCRIPT_STEPS = 100;
const LONG_REPLY_EVERY = 25;

/** A chat several hundred rows deep, whose last message fits one screen. */
function writeLongTranscript(em: EntityManager, cwd: string): void {
  const items: SeedItem[] = [
    say('Walk the migration plan one file at a time.'),
  ];
  for (let step = 1; step <= LONG_TRANSCRIPT_STEPS; step += 1) {
    const callId = `stand-long-${step}`;
    items.push(
      say(`Check step ${step}.`),
      {
        kind: 'tool_call',
        payload: {
          id: callId,
          name: 'Read',
          input: { file_path: `apps/daemon/src/db/migrations/step-${step}.ts` },
        },
      },
      {
        kind: 'tool_result',
        payload: {
          id: callId,
          name: 'Read',
          result: `export const step${step} = { up: 'ALTER TABLE items ADD COLUMN note TEXT' };`,
          isError: false,
        },
      },
      reply(
        step % LONG_REPLY_EVERY === 0
          ? longReply(step)
          : `Step ${step} is clean.`,
      ),
    );
  }
  items.push(
    reply('All 100 steps check out. The migration is ready for review.'),
    turnComplete(),
  );
  writeChat(em, {
    id: 'stand-long-transcript',
    title: 'Migration plan — every step',
    minutesAgo: 12,
    cwd,
    items,
  });
}

const LARGE_TEAM_ID = 'stand-large-team';

/** The large team thread's id, before {@link fixtureId}. */
export const LARGE_TEAM_TRANSCRIPT = 'stand-large-team-transcript';

const LARGE_TEAM = TeamSchema.parse({
  name: 'Large thread team',
  mode: 'lead',
  members: [
    {
      id: 'lead',
      name: 'Lead',
      role: 'Runs the work and answers the user',
      agent: 'claude',
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [],
});

/** Steps of the large team thread: each adds two tool calls with their results, and a reply. */
const LARGE_TEAM_STEPS = 4_000;
/** How many worktrees of its repository the large team thread names. */
export const LARGE_TEAM_WORKTREES = 12;
const LARGE_RESULT_LINE = 'M src/components/design-card.tsx\n';
const LARGE_RESULT = LARGE_RESULT_LINE.repeat(
  Math.ceil(2_000 / LARGE_RESULT_LINE.length),
);
const LARGE_WRITE_LINE =
  "export const designCard = { title: 'Design card', padding: 12, radius: 10 };\n";
const LARGE_WRITE = LARGE_WRITE_LINE.repeat(
  Math.ceil(16_000 / LARGE_WRITE_LINE.length),
);

/** The `n`th worktree of `repo` the large team thread names. */
export function largeTeamWorktree(repo: string, n: number): string {
  return `${repo}/.claude/worktrees/stand-large-wt-${n}`;
}

/**
 * A linked worktree's repository is the checkout it was made from, so the
 * worktrees a thread names sit under that checkout's `.claude/worktrees`.
 */
export function repositoryOf(cwd: string): string {
  const cut = cwd.indexOf('/.claude/worktrees/');
  return cut === -1 ? cwd : cwd.slice(0, cut);
}

/**
 * A team run of about 20 000 rows, for measuring how long a long team thread
 * takes to open: each step is a `git status` and a file write of about 16 KB
 * in one of the repository's worktrees, each answered by a large result, then
 * a short reply.
 */
function writeLargeTeamTranscript(em: EntityManager, cwd: string): void {
  const repo = repositoryOf(cwd);
  const items: SeedItem[] = [
    say('Implement the design cards one worktree at a time.'),
  ];
  for (let step = 1; step <= LARGE_TEAM_STEPS; step += 1) {
    const worktree = largeTeamWorktree(repo, step % LARGE_TEAM_WORKTREES);
    const callId = `stand-large-${step}`;
    items.push(
      {
        kind: 'tool_call',
        memberId: 'lead',
        payload: {
          id: callId,
          name: 'Bash',
          input: { command: `git -C ${worktree} status --short` },
        },
      },
      {
        kind: 'tool_result',
        memberId: 'lead',
        payload: {
          id: callId,
          name: 'Bash',
          result: `step ${step}\n${LARGE_RESULT}`,
          isError: false,
        },
      },
      {
        kind: 'tool_call',
        memberId: 'lead',
        payload: {
          id: `${callId}-write`,
          name: 'Write',
          input: {
            file_path: `${worktree}/src/step-${step}.ts`,
            content: `// step ${step}\n${LARGE_WRITE}`,
          },
        },
      },
      {
        kind: 'tool_result',
        memberId: 'lead',
        payload: {
          id: `${callId}-write`,
          name: 'Write',
          result: `Wrote src/step-${step}.ts\n${LARGE_RESULT}`,
          isError: false,
        },
      },
      { ...reply(`Step ${step} is clean.`), memberId: 'lead' },
    );
  }
  items.push(turnComplete());
  writeChat(em, {
    id: LARGE_TEAM_TRANSCRIPT,
    title: 'Implement the design cards — large thread',
    minutesAgo: 90,
    cwd,
    team: {
      teamId: LARGE_TEAM_ID,
      snapshot: teamSnapshotOf(LARGE_TEAM),
      members: [{ id: 'lead', agentKind: 'claude' }],
    },
    items,
  });
}

/** The popup's run starts this many minutes before now; every time in the timeline counts minutes from that start. */
const WATERFALL_RUN_MINUTES_AGO = 480;

const WATERFALL_TEAM_ID = 'stand-waterfall-team';

const WATERFALL_TEAM = TeamSchema.parse({
  name: 'Figures team',
  mode: 'lead',
  members: [
    {
      id: 'lead',
      name: 'Lead',
      role: 'Runs the work and answers the user',
      agent: 'claude',
      approval: 'auto',
    },
    {
      id: 'builder',
      name: 'Builder',
      role: 'Makes the change',
      agent: 'claude',
      approval: 'auto',
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      role: 'Reviews the change',
      agent: 'claude',
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [],
});

/**
 * One team run that puts every figure of the "Where the run went" popup on
 * screen: the lead's turns with approval cards open inside them and between
 * them, two builder conversations running side by side, a failed attempt, a
 * cancelled reviewer turn and a prompt-cache warm-up. The same scenario also
 * writes a single-agent chat whose question card is held inside a CLI-timed
 * turn.
 */
function writeWaterfallFigures(em: EntityManager, cwd: string): void {
  writeChat(em, {
    id: 'stand-waterfall',
    title: 'Where the run went — every figure',
    minutesAgo: WATERFALL_RUN_MINUTES_AGO,
    cwd,
    team: {
      teamId: WATERFALL_TEAM_ID,
      snapshot: teamSnapshotOf(WATERFALL_TEAM),
      members: [
        {
          id: 'lead',
          agentKind: 'claude',
          promptCacheWarmups: 1,
          promptCacheWarmupCostUsd: 0.05,
        },
        { id: 'builder', agentKind: 'claude' },
        { id: 'reviewer', agentKind: 'claude' },
      ],
    },
    items: waterfallTimeline(),
  });
  writeChat(em, {
    id: 'stand-waterfall-chat',
    title: 'One chat with a question held',
    minutesAgo: WATERFALL_RUN_MINUTES_AGO,
    cwd,
    items: waterfallChatTimeline(),
  });
}

/** A row that lands `at` minutes after the run's start. */
interface LandedRow {
  at: number;
  item: SeedItem;
}

function landed(
  at: number,
  memberId: string | null,
  kind: ItemKind,
  payload: unknown,
  role: string | null = null,
): LandedRow {
  return {
    at,
    item: {
      kind,
      role,
      payload,
      memberId,
      secondsAgo: (WATERFALL_RUN_MINUTES_AGO - at) * 60,
    },
  };
}

const callTagged = (callId: string | null): { callId?: string } =>
  callId === null ? {} : { callId };

const spendOf = (
  costUsd: number,
  minutes: number,
): { costUsd: number; durationMs: number } => ({
  costUsd,
  durationMs: minutes * 60_000,
});

const tokensOf = (
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number,
): { inputTokens: number; outputTokens: number; cacheReadTokens: number } => ({
  inputTokens,
  outputTokens,
  cacheReadTokens,
});

function askUserInput(question: string): Record<string, unknown> {
  return {
    questions: [
      {
        question,
        header: 'Choice',
        multiSelect: false,
        options: [
          { label: 'Yes', description: 'Go ahead as planned.' },
          { label: 'No', description: 'Hold and ask again.' },
        ],
      },
    ],
  };
}

function card(
  askedAt: number,
  answeredAt: number,
  memberId: string,
  callId: string | null,
  id: string,
  question: string,
  answer: string,
): LandedRow[] {
  return [
    landed(askedAt, memberId, 'approval_request', {
      id,
      toolName: 'AskUserQuestion',
      nodeId: memberId,
      input: askUserInput(question),
      ...callTagged(callId),
    }),
    landed(answeredAt, memberId, 'approval_verdict', {
      id,
      nodeId: memberId,
      allow: true,
      answer,
    }),
  ];
}

function toolPair(
  at: number,
  memberId: string,
  callId: string | null,
  id: string,
  name: string,
  input: Record<string, unknown>,
): LandedRow[] {
  return [
    landed(at, memberId, 'tool_call', {
      id,
      name,
      input,
      ...callTagged(callId),
    }),
    landed(at + 1, memberId, 'tool_result', {
      id,
      name,
      result: 'ok',
      isError: false,
      ...callTagged(callId),
    }),
  ];
}

/** The run's rows in the order they landed. Ties keep the order below, which puts each call's start before its callee's rows and each callee's ending before the caller's result. */
function waterfallTimeline(): SeedItem[] {
  const lead: LandedRow[] = [
    landed(
      0,
      null,
      'message',
      { text: 'Ship the figures for this run.' },
      'user',
    ),
    landed(0, 'lead', 'status', { nodeId: 'lead', status: 'running' }),
    ...toolPair(20, 'lead', null, 'lead-read-1', 'Read', {
      file_path: 'apps/daemon/src/v1/agents/services/chat-waterfall.service.ts',
    }),
    ...card(
      30,
      210,
      'lead',
      null,
      'stand-wf-card-1',
      'Which time is the parallel ratio measured against?',
      'Wall clock',
    ),
    ...toolPair(95, 'lead', null, 'lead-grep-2', 'Grep', {
      pattern: 'approval_request',
    }),
    landed(60, 'lead', 'call_started', {
      callId: 'call-1',
      callerNodeId: 'lead',
      calleeNodeId: 'builder',
      mode: 'async',
    }),
    landed(60, 'lead', 'call_started', {
      callId: 'call-2',
      callerNodeId: 'lead',
      calleeNodeId: 'builder',
      mode: 'async',
    }),
    ...toolPair(135, 'lead', null, 'lead-read-3', 'Read', {
      file_path: 'apps/daemon/src/db/seeders/ui-fixtures.seeder.ts',
    }),
    landed(120, 'lead', 'call_started', {
      callId: 'call-4',
      callerNodeId: 'lead',
      calleeNodeId: 'reviewer',
      mode: 'async',
    }),
    landed(150, 'lead', 'call_started', {
      callId: 'call-3',
      callerNodeId: 'lead',
      calleeNodeId: 'builder',
      mode: 'async',
    }),
    ...card(
      180,
      225,
      'lead',
      null,
      'stand-wf-card-2',
      'Keep the reviewer notes in the card?',
      'Keep them',
    ),
    landed(240, 'lead', 'turn_complete', {
      usage: {
        ...spendOf(1, 240),
        apiMs: 10 * 60_000,
        ...tokensOf(96_000, 18_000, 1_850_000),
      },
    }),
    landed(240, 'lead', 'status', { nodeId: 'lead', status: 'completed' }),
    landed(300, 'lead', 'status', { nodeId: 'lead', status: 'running' }),
    ...toolPair(310, 'lead', null, 'lead-edit-4', 'Edit', {
      file_path: 'apps/daemon/src/db/seeders/stand-scenarios.seeder.ts',
    }),
    landed(330, 'lead', 'turn_complete', {
      usage: { ...spendOf(0.5, 30), ...tokensOf(12_000, 3_000, 240_000) },
    }),
    landed(330, 'lead', 'status', { nodeId: 'lead', status: 'completed' }),
    ...card(
      360,
      380,
      'lead',
      null,
      'stand-wf-card-3',
      'Ship the figures on this branch?',
      'Yes',
    ),
    landed(380, 'lead', 'status', { nodeId: 'lead', status: 'running' }),
    ...toolPair(390, 'lead', null, 'lead-bash-5', 'Bash', {
      command: 'pnpm --filter @geniro/daemon test:unit',
    }),
    landed(400, 'lead', 'turn_complete', {
      usage: { ...spendOf(0.2, 20), ...tokensOf(9_000, 2_000, 180_000) },
    }),
    landed(400, 'lead', 'status', { nodeId: 'lead', status: 'completed' }),
    landed(
      420,
      'lead',
      'message',
      { text: 'The figures are on the card.' },
      'assistant',
    ),
  ];
  const builder: LandedRow[] = [
    landed(60, 'builder', 'status', {
      nodeId: 'builder',
      status: 'running',
      callId: 'call-1',
    }),
    ...toolPair(70, 'builder', 'call-1', 'builder-edit-1', 'Edit', {
      file_path: 'apps/daemon/src/v1/agents/services/chat-waterfall.service.ts',
    }),
    landed(60, 'builder', 'status', {
      nodeId: 'builder',
      status: 'running',
      callId: 'call-2',
    }),
    ...toolPair(65, 'builder', 'call-2', 'builder-read-2', 'Read', {
      file_path: 'apps/daemon/src/db/seeders/stand-scenarios.seeder.ts',
    }),
    ...card(
      80,
      110,
      'builder',
      'call-2',
      'stand-wf-card-4',
      'Extend the existing fixture or add a new one?',
      'Add a new one',
    ),
    landed(120, 'builder', 'turn_complete', {
      callId: 'call-1',
      usage: { ...spendOf(2, 60), ...tokensOf(120_000, 22_000, 2_300_000) },
    }),
    landed(120, 'builder', 'status', {
      nodeId: 'builder',
      status: 'completed',
      callId: 'call-1',
    }),
    landed(120, 'builder', 'turn_complete', {
      callId: 'call-2',
      usage: { ...spendOf(1.5, 60), ...tokensOf(88_000, 15_000, 1_700_000) },
    }),
    landed(120, 'builder', 'status', {
      nodeId: 'builder',
      status: 'completed',
      callId: 'call-2',
    }),
    landed(150, 'builder', 'status', {
      nodeId: 'builder',
      status: 'running',
      callId: 'call-3',
    }),
    ...toolPair(155, 'builder', 'call-3', 'builder-bash-3', 'Bash', {
      command: 'pnpm --filter @geniro/daemon test:unit',
    }),
    landed(170, 'builder', 'error', {
      message: 'Weekly usage limit reached before the attempt finished.',
      callId: 'call-3',
      usage: spendOf(0.7, 20),
    }),
    landed(170, 'builder', 'status', {
      nodeId: 'builder',
      status: 'failed',
      callId: 'call-3',
    }),
  ];
  const reviewer: LandedRow[] = [
    landed(120, 'reviewer', 'status', {
      nodeId: 'reviewer',
      status: 'running',
      callId: 'call-4',
    }),
    ...toolPair(130, 'reviewer', 'call-4', 'reviewer-read-4', 'Read', {
      file_path: 'apps/daemon/src/v1/agents/services/chat-waterfall.service.ts',
    }),
    landed(160, 'reviewer', 'turn_complete', {
      callId: 'call-4',
      usage: { ...spendOf(0.8, 40), ...tokensOf(60_000, 9_000, 900_000) },
    }),
    landed(160, 'reviewer', 'status', {
      nodeId: 'reviewer',
      status: 'completed',
      callId: 'call-4',
    }),
    landed(170, 'reviewer', 'status', {
      nodeId: 'reviewer',
      status: 'running',
    }),
    ...toolPair(175, 'reviewer', null, 'reviewer-grep-5', 'Grep', {
      pattern: 'turn_cancelled',
    }),
    landed(180, 'reviewer', 'turn_cancelled', { usage: spendOf(0.3, 10) }),
    landed(180, 'reviewer', 'status', {
      nodeId: 'reviewer',
      status: 'cancelled',
    }),
  ];
  const results: LandedRow[] = [
    landed(120, 'lead', 'call_result', {
      callId: 'call-1',
      calleeNodeId: 'builder',
      status: 'ok',
      result: 'Edited the waterfall fold.',
    }),
    landed(120, 'lead', 'call_result', {
      callId: 'call-2',
      calleeNodeId: 'builder',
      status: 'ok',
      result: 'Added the new fixture.',
    }),
    landed(160, 'lead', 'call_result', {
      callId: 'call-4',
      calleeNodeId: 'reviewer',
      status: 'ok',
      result: 'No findings.',
    }),
    landed(170, 'lead', 'call_result', {
      callId: 'call-3',
      calleeNodeId: 'builder',
      status: 'error',
      error: 'Weekly usage limit reached before the attempt finished.',
    }),
  ];
  return [...lead, ...builder, ...reviewer, ...results]
    .sort((a, b) => a.at - b.at)
    .map((row) => row.item);
}

/**
 * A single-agent chat: a 20-minute turn, then a 3-hour CLI-timed turn with a
 * question card open for 2 h 30 m inside it. That card is the only hold, so the
 * chat's worked time is 50 minutes of a 3 h 20 m CLI total.
 */
function waterfallChatTimeline(): SeedItem[] {
  const rows: LandedRow[] = [
    landed(
      0,
      null,
      'message',
      { text: 'Walk me through the first figure.' },
      'user',
    ),
    landed(0, null, 'status', { status: 'running' }),
    landed(
      20,
      null,
      'message',
      { text: 'The first figure is in.' },
      'assistant',
    ),
    landed(20, null, 'turn_complete', {
      usage: { ...spendOf(0.3, 20), ...tokensOf(20_000, 4_000, 300_000) },
    }),
    landed(
      30,
      null,
      'message',
      { text: 'Now the second figure, with a question.' },
      'user',
    ),
    landed(30, null, 'status', { status: 'running' }),
    landed(40, null, 'approval_request', {
      id: 'stand-chat-card',
      toolName: 'ask_user_question',
      requiresUserInteraction: true,
      input: askUserInput('Keep the reviewer notes in the card?'),
    }),
    landed(190, null, 'approval_verdict', {
      id: 'stand-chat-card',
      allow: true,
      answer: 'Keep them',
    }),
    landed(
      209,
      null,
      'message',
      { text: 'The second figure is in.' },
      'assistant',
    ),
    landed(210, null, 'turn_complete', {
      usage: { ...spendOf(2.5, 180), ...tokensOf(120_000, 30_000, 2_000_000) },
    }),
  ];
  return rows.sort((a, b) => a.at - b.at).map((row) => row.item);
}

function longReply(step: number): string {
  const paragraph = `Step ${step} changes the column type and keeps the old values readable, so a rollback needs no data copy. The reader accepts both shapes until the next release.`;
  return Array.from(
    { length: 8 },
    (_, index) => `${index + 1}. ${paragraph}`,
  ).join('\n\n');
}
