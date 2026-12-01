import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

import { Seeder } from '@mikro-orm/seeder';
import type { EntityManager } from '@mikro-orm/sqlite';

import { environment } from '../../environments';
import { CODEX_TOOL_NAMES } from '../../v1/agents/adapters/codex/codex.const';
import {
  HOST_QUESTION_TOOL,
  type HostQuestion,
  type RunOutcomePayload,
  SINGLE_AGENT_NODE,
} from '../../v1/agents/chat.types';
import { NodeStateDao } from '../../v1/agents/dao/node-state.dao';
import { RunDao } from '../../v1/agents/dao/run.dao';
import {
  applyA2uiMessages,
  type SurfaceApplied,
} from '../../v1/agents/utils/a2ui/a2ui-apply';
import { readA2uiMessages } from '../../v1/agents/utils/a2ui/a2ui-validate';
import {
  hostCardQuestions,
  hostQuestionCardInput,
} from '../../v1/agents/utils/host-question';
import { serializePendingQuestion } from '../../v1/agents/utils/pending-question';
import { pullRequestOutcomeKey } from '../../v1/agents/utils/pull-request-capture';
import {
  carriesUsage,
  usageFiguresFrom,
} from '../../v1/agents/utils/usage-figures';
import { CommandCenterNotice } from '../../v1/command-center/entity/command-center-notice.entity';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import { LessonProposal } from '../../v1/lessons/entity/lesson-proposal.entity';
import { Project } from '../../v1/projects/entity/project.entity';
import {
  PROJECT_DEFAULT_MAX_CONCURRENT,
  PROJECT_FAILURE_BREAKER_THRESHOLD,
} from '../../v1/projects/projects.types';
import { Item } from '../../v1/runs/entity/item.entity';
import { NodeState } from '../../v1/runs/entity/node-state.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { ThreadMessage } from '../../v1/runs/entity/thread-message.entity';
import { UiSurface } from '../../v1/runs/entity/ui-surface.entity';
import { AgentKind, type ItemKind } from '../../v1/runs/runs.types';
import { TeamVersionDao } from '../../v1/stats/dao/team-version.dao';
import { UsageActivityDao } from '../../v1/stats/dao/usage-activity.dao';
import { UsageEventDao } from '../../v1/stats/dao/usage-event.dao';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import { TeamLedgerService } from '../../v1/stats/services/team-ledger.service';
import { Task } from '../../v1/tasks/entity/task.entity';
import type { TaskStatus } from '../../v1/tasks/tasks.types';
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
  type TeamRunSpec,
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
  'board-states',
  'chat-cards',
  'command-center',
] as const;

export type StandScenarioName = (typeof STAND_SCENARIO_NAMES)[number];

/** `teamsDir` is the team library the scenarios write to; unset, it is the profile's own. */
export type StandScenariosContext = {
  scenarios: readonly StandScenarioName[];
  teamsDir?: string;
  /** The profile's data folder the scenarios write files into; unset, it is the profile's own. */
  userDataDir?: string;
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
    await em.nativeDelete(Task, { id: { $like: `${STAND_PREFIX}%` } });
    await em.nativeDelete(Project, { id: { $like: `${STAND_PREFIX}%` } });
    await em.nativeDelete(UiSurface, { runId: { $like: `${STAND_PREFIX}%` } });
    await em.nativeDelete(LessonProposal, {
      id: { $like: `${STAND_PREFIX}%` },
    });
    await em.nativeDelete(CommandCenterNotice, {
      id: { $like: `${STAND_PREFIX}%` },
    });
    await em.nativeDelete(CommandCenterRosterEntry, {
      managerRunId: { $like: `${STAND_PREFIX}%` },
    });
    await em.nativeDelete(ThreadMessage, {
      id: { $like: `${STAND_PREFIX}%` },
    });
    const cwd = seedCwd();
    const userDataDir = context.userDataDir ?? environment.userDataDir;
    for (const name of context.scenarios) {
      SCENARIOS[name](em, cwd, userDataDir);
    }
    await em.flush();
    await replayLiveFigures(em);
    await em.flush();
    await stampTeamRunVersions(em);
    if (
      context.scenarios.includes('waterfall-figures') ||
      context.scenarios.includes('board-states')
    ) {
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

type Scenario = (em: EntityManager, cwd: string, userDataDir: string) => void;

const SCENARIOS: Record<StandScenarioName, Scenario> = {
  'waiting-question': writeWaitingQuestion,
  'long-transcript': writeLongTranscript,
  'waterfall-figures': writeWaterfallFigures,
  'large-team-transcript': writeLargeTeamTranscript,
  'board-states': writeBoardStates,
  'chat-cards': writeChatCards,
  'command-center': writeCommandCenter,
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
    items: waitingQuestionItems(requestId),
    extra: waitingQuestionExtra(requestId),
  });
  const joinedAt = new Date();
  em.create(
    CommandCenterRosterEntry,
    {
      managerRunId: fixtureId(STAND_MANAGER),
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
    id: STAND_MANAGER,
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

/** The waiting-question scenario's thread: a request the user answers, held open on its question card. */
function waitingQuestionItems(requestId: string): SeedItem[] {
  return [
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
  ];
}

/** The run's pointer to its open question card: a boot reads it back to make the card answerable. */
function waitingQuestionExtra(requestId: string): { pendingQuestion: string } {
  return {
    pendingQuestion: serializePendingQuestion({
      kind: 'question',
      requestId,
      title: null,
      questions: WAITING_QUESTIONS,
    }),
  };
}

/** A real public pull request: the renderer resolves it through `gh`, so an invented one would draw the fallback. */
const BOARD_PULL_REQUEST = {
  owner: 'cli',
  repo: 'cli',
  number: 14294,
  url: 'https://github.com/cli/cli/pull/14294',
};

/** How far ahead the waiting project's usage-limit hold runs. */
const BOARD_LIMIT_HOLD_MS = 3 * 60 * 60_000;

const BOARD_REVIEW_REPORT = [
  '## Result',
  '',
  'The retry policy is written up on the webhook page.',
  '',
  '- Backoff: 1 s, 4 s, 16 s, then give up after five attempts.',
  '- Each give-up is logged with its event id.',
].join('\n');

const BOARD_FAILED_REPORT = [
  '## Stopped',
  '',
  'The v2 signature check fails on the test fixtures. The card stays failed until the fixtures are regenerated.',
].join('\n');

/** One card: its run is `stand-board-<key>` and the card itself `stand-board-card-<key>`. */
interface BoardCard {
  key: string;
  number: number;
  title: string;
  status: TaskStatus;
  report?: { markdown: string; reportedAt: Date };
  runStatus?: 'failed';
  /** A card nobody has run yet: no run row to point at. */
  unstarted?: true;
}

interface BoardProject {
  key: string;
  name: string;
  taskKey: string;
  folder: string;
  taskCounter: number;
  description?: string;
  teamSlug?: string;
  autopilotEnabled: boolean;
  autopilotFailureStreak?: number;
  autopilotLimitUntil?: Date;
}

function writeBoardProject(
  em: EntityManager,
  spec: BoardProject,
  at: Date,
): Project {
  return em.create(Project, {
    id: fixtureId(`stand-board-project-${spec.key}`),
    name: spec.name,
    folder: spec.folder,
    taskKey: spec.taskKey,
    taskCounter: spec.taskCounter,
    groupId: null,
    description: spec.description ?? null,
    instructions: null,
    instructionBlocks: null,
    instructionsRevision: 0,
    agentKind: AgentKind.Claude,
    model: null,
    effort: null,
    contextWindow: null,
    modelParameters: null,
    approval: null,
    configDir: null,
    teamSlug: spec.teamSlug ?? null,
    autopilotEnabled: spec.autopilotEnabled,
    autopilotIntakeStatus: 'todo',
    autopilotMaxConcurrent: PROJECT_DEFAULT_MAX_CONCURRENT,
    autopilotFailureStreak: spec.autopilotFailureStreak ?? 0,
    autopilotLimitUntil: spec.autopilotLimitUntil ?? null,
    provider: 'geniro',
    lessons: null,
    createdAt: at,
    updatedAt: at,
  });
}

/** What a seeded run carries beyond what {@link writeChat} takes. */
type RunPatch = Partial<
  Pick<
    Run,
    | 'status'
    | 'projectId'
    | 'projectSource'
    | 'taskId'
    | 'taskIdentifier'
    | 'runOutcomes'
  >
>;

/** Sets what a seeded run carries beyond what {@link writeChat} takes, on the row it just wrote; `id` is its id before {@link fixtureId}. */
function patchSeededRun(em: EntityManager, id: string, patch: RunPatch): void {
  const run = em.getUnitOfWork().getById(Run, fixtureId(id));
  if (run === undefined) {
    throw new Error(
      `the seeded run ${id} was not written before it was patched`,
    );
  }
  Object.assign(run, patch);
}

/** Sets what a board card's run carries, on the row {@link writeBoardStates} wrote as `stand-board-<key>`. */
function linkRun(em: EntityManager, key: string, patch: RunPatch): void {
  patchSeededRun(em, `stand-board-${key}`, patch);
}

/** Writes a card on its project and, once it has been run, points its run at it, both ways. */
function writeBoardCard(
  em: EntityManager,
  project: Project,
  card: BoardCard,
  at: Date,
): void {
  const task = em.create(Task, {
    id: fixtureId(`stand-board-card-${card.key}`),
    projectId: project.id,
    title: card.title,
    number: card.number,
    description: null,
    attachments: '[]',
    status: card.status,
    labels: '[]',
    blockedBy: '[]',
    source: 'geniro',
    sourceRef: null,
    folder: null,
    agentKind: null,
    model: null,
    effort: null,
    modelParameters: null,
    approval: null,
    configDir: null,
    teamSlug: null,
    branch: null,
    worktreePath: null,
    runId: card.unstarted ? null : fixtureId(`stand-board-${card.key}`),
    report: card.report?.markdown ?? null,
    reportedAt: card.report?.reportedAt ?? null,
    stoppedAt: null,
    interruptedBy: null,
    prepareFailedAt: null,
    prepareFailedReason: null,
    lastDoneAt: null,
    position: card.number,
    priority: 'none',
    dueDate: null,
    startRequestedAt: null,
    startRequestedByRunId: null,
    startRequestNote: null,
    startRequestWatch: false,
    startApprovedAt: null,
    startRequestKind: null,
    createdAt: at,
    updatedAt: at,
  });
  if (card.unstarted) {
    return;
  }
  linkRun(em, card.key, {
    taskId: task.id,
    taskIdentifier: `${project.taskKey}-${card.number}`,
    projectId: project.id,
    projectSource: 'card',
    ...(card.runStatus === undefined ? {} : { status: card.runStatus }),
  });
}

/**
 * The board's states, each reached through its run: a card in progress with a
 * question held on its run, one in review with a report, one in review with an
 * open pull request and its outcome, and one failed with a report, plus cards
 * nobody has run in the other columns; the project has a description and runs
 * as the waterfall team, so its gallery card is a full one. Two more projects
 * are armed by the autopilot's own fields, so the board draws Stopped and
 * Waits; they stay bare. No run is left running, which a boot would fail.
 */
function writeBoardStates(em: EntityManager, cwd: string): void {
  const at = new Date();
  const states = writeBoardProject(
    em,
    {
      key: 'states',
      name: 'Atlas (states)',
      taskKey: 'ATS',
      folder: `${cwd}/stand-folders/atlas-states`,
      taskCounter: 9,
      description:
        'Payments service and its admin console: the webhook gateway, the nightly reconciliation and the React admin.',
      teamSlug: WATERFALL_TEAM_ID,
      autopilotEnabled: false,
    },
    at,
  );
  writeBoardProject(
    em,
    {
      key: 'stopped',
      name: 'Atlas (stopped)',
      taskKey: 'ATO',
      folder: `${cwd}/stand-folders/atlas-stopped`,
      taskCounter: 0,
      autopilotEnabled: true,
      autopilotFailureStreak: PROJECT_FAILURE_BREAKER_THRESHOLD,
    },
    at,
  );
  writeBoardProject(
    em,
    {
      key: 'waits',
      name: 'Atlas (waits)',
      taskKey: 'ATW',
      folder: `${cwd}/stand-folders/atlas-waits`,
      taskCounter: 0,
      autopilotEnabled: true,
      autopilotLimitUntil: new Date(at.getTime() + BOARD_LIMIT_HOLD_MS),
    },
    at,
  );

  const questionId = fixtureId('stand-board-question-request');
  writeChat(em, {
    id: 'stand-board-question',
    title: 'Choose the login redirect fix',
    minutesAgo: 6,
    cwd,
    items: waitingQuestionItems(questionId),
    extra: waitingQuestionExtra(questionId),
  });
  writeBoardCard(
    em,
    states,
    {
      key: 'question',
      number: 1,
      title: 'Choose the login redirect fix',
      status: 'in_progress',
    },
    at,
  );

  writeChat(em, {
    id: 'stand-board-review',
    title: 'Document the webhook retry policy',
    minutesAgo: 30,
    cwd,
    items: [
      say('Document how the webhook retries back off.'),
      reply('The retry policy is written on the card.'),
      turnComplete(),
    ],
  });
  writeBoardCard(
    em,
    states,
    {
      key: 'review',
      number: 2,
      title: 'Document the webhook retry policy',
      status: 'in_review',
      report: {
        markdown: BOARD_REVIEW_REPORT,
        reportedAt: new Date(at.getTime() - 30 * 60_000),
      },
    },
    at,
  );

  const outcomePayload: RunOutcomePayload = {
    prOwner: BOARD_PULL_REQUEST.owner,
    prRepo: BOARD_PULL_REQUEST.repo,
    prNumber: BOARD_PULL_REQUEST.number,
    prUrl: BOARD_PULL_REQUEST.url,
    draft: false,
    reviewRounds: 1,
    acceptance: 'not_yet',
    questionsAsked: 0,
    summary: 'Retry on 429 with backoff',
    teamSlug: null,
    nodeId: SINGLE_AGENT_NODE,
    conversationId: null,
  };
  const outcome: SeedItem = { kind: 'run_outcome', payload: outcomePayload };
  const prItems: SeedItem[] = [
    say('Add the retry to the gateway client.'),
    reply('The change is up for review.'),
    outcome,
    turnComplete(),
  ];
  writeChat(em, {
    id: 'stand-board-pr',
    title: 'Add the retry to the gateway client',
    minutesAgo: 60,
    cwd,
    pullRequests: [BOARD_PULL_REQUEST],
    items: prItems,
  });
  writeBoardCard(
    em,
    states,
    {
      key: 'pr',
      number: 3,
      title: 'Add the retry to the gateway client',
      status: 'in_review',
    },
    at,
  );
  linkRun(em, 'pr', {
    runOutcomes: JSON.stringify({
      [pullRequestOutcomeKey(BOARD_PULL_REQUEST)]: {
        seq: prItems.indexOf(outcome) + 1,
        draft: false,
        reviewRounds: 1,
        acceptance: 'not_yet',
        questionsAsked: 0,
      },
    }),
  });

  writeChat(em, {
    id: 'stand-board-failed',
    title: 'Migrate the billing webhook to v2',
    minutesAgo: 120,
    cwd,
    items: [
      say('Move the billing webhook to v2.'),
      reply('The signature check fails on the v2 fixtures, so I stopped here.'),
    ],
  });
  writeBoardCard(
    em,
    states,
    {
      key: 'failed',
      number: 4,
      title: 'Migrate the billing webhook to v2',
      status: 'failed',
      report: {
        markdown: BOARD_FAILED_REPORT,
        reportedAt: new Date(at.getTime() - 120 * 60_000),
      },
      runStatus: 'failed',
    },
    at,
  );
  for (const card of UNSTARTED_BOARD_CARDS) {
    writeBoardCard(em, states, { ...card, unstarted: true }, at);
  }
}

/** Cards on the states board nobody has run: two waiting in its intake column, one in the backlog, two done by hand. */
const UNSTARTED_BOARD_CARDS: readonly BoardCard[] = [
  {
    key: 'todo-limits',
    number: 5,
    title: 'Add rate limits to the export API',
    status: 'todo',
  },
  {
    key: 'todo-guide',
    number: 6,
    title: 'Write the webhook migration guide',
    status: 'todo',
  },
  {
    key: 'backlog-audit',
    number: 7,
    title: 'Audit the admin console permissions',
    status: 'backlog',
  },
  {
    key: 'done-alerts',
    number: 8,
    title: 'Page on a stuck reconciliation',
    status: 'done',
  },
  {
    key: 'done-logs',
    number: 9,
    title: 'Trim the gateway access logs',
    status: 'done',
  },
];

/** The command center's manager chat, before {@link fixtureId}: the question thread's relay lands here. */
const STAND_MANAGER = 'stand-command-center';

const DEV_TEAM_ID = 'stand-dev-team';

const DEV_TEAM = TeamSchema.parse({
  name: 'Dev Team',
  mode: 'lead',
  members: [
    {
      id: 'lead',
      name: 'Lead',
      role: 'Plans and builds the change',
      agent: 'claude',
      approval: 'auto',
    },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [],
});

const DEV_TEAM_RUN: TeamRunSpec = {
  teamId: DEV_TEAM_ID,
  snapshot: teamSnapshotOf(DEV_TEAM),
  members: [{ id: 'lead', agentKind: AgentKind.Claude }],
};

/** The finished crawler thread's last reply and its card's report: two long links and a code span, so Show more and short links have something to fold. */
const CRAWLER_REPORT = [
  'The crawler queue now drains through one scheduler, and the old retry loop is gone. Two pages hold the details.',
  '',
  'Design note: https://docs.example.com/atlas/crawler/queue-design/revision-four/retry-budget-and-backoff-table',
  'Benchmark run: https://ci.example.com/atlas/runs/8842/artifacts/queue-benchmark-report-per-shard-percentiles',
  '',
  '`QueueWorker.drain()` now returns the number of jobs it finished, and `retryBudget` is read from the config.',
  '',
  'What changed, in the order it landed:',
  '',
  '- One scheduler owns every shard, so no two workers claim the same job.',
  '- The old retry loop is gone; a failed job goes back on the queue with its attempt count.',
  '- A job that exhausts its retry budget is parked, with its last error, instead of being dropped.',
  '- The benchmark ran on the staging fleet at 2x the usual crawl rate, and the drain time held under 40 seconds per shard.',
  '- The two pages above list every knob, the default values, and the one dashboard panel that shows the parked jobs.',
  '',
  'Nothing in the public API changed. The migration of the parked-job table is the only schema change, and it runs before the new workers start.',
].join('\n');

const CHECKOUT_REPLY =
  'Retries use a capped backoff and the order stays open between attempts. The pull request is up for review.';

const commandCenterPullRequest = (number: number) => ({
  owner: 'cli',
  repo: 'cli',
  number,
  url: `https://github.com/cli/cli/pull/${number}`,
});

const leadOf = (item: SeedItem): SeedItem => ({ ...item, memberId: 'lead' });

const showArtifact = (
  artifactId: string,
  title: string,
  summary: string,
): SeedItem => ({
  kind: 'show_artifact',
  memberId: 'lead',
  payload: { artifactId, version: 1, title, summary },
});

function writeLessonProposal(
  em: EntityManager,
  spec: {
    id: string;
    sourceRunId: string;
    sourceTitle: string;
    projectId: string;
    title: string;
    type: string;
  },
  at: Date,
): void {
  em.create(
    LessonProposal,
    {
      id: fixtureId(`stand-cc-lesson-${spec.id}`),
      sourceRunId: fixtureId(spec.sourceRunId),
      sourceTitle: spec.sourceTitle,
      reflectionRunId: fixtureId('stand-cc-reflection'),
      segmentId: fixtureId(`stand-cc-segment-${spec.id}`),
      projectId: spec.projectId,
      teamSlug: null,
      title: spec.title,
      rule: spec.title,
      why: 'The same step went wrong earlier in this thread.',
      signalKind: 'user_correction',
      evidenceSeq: 1,
      evidenceQuote: spec.title,
      target: JSON.stringify({
        kind: 'memory',
        scope: 'project',
        type: spec.type,
      }),
      dedup: JSON.stringify({ verdict: 'new', handle: null }),
      status: 'proposed',
      rejectReason: null,
      checkRunId: null,
      checkVerdict: null,
      checkReason: null,
      resultRef: null,
      places: null,
      autoApplied: null,
      decidedAt: null,
      createdAt: at,
      updatedAt: at,
    },
    { partial: true },
  );
}

/** The stand's cursor-agent: a signed-out stub that answers the desktop's own probes, reached only through this profile's settings. */
function writeSignedOutCursorStub(userDataDir: string): string {
  const dir = join(userDataDir, 'stand-cli');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'cursor-agent');
  writeFileSync(
    path,
    [
      '#!/bin/sh',
      'case "$1" in',
      "  --version) echo '2026.11.22-stand' ;;",
      '  status) echo \'{"isAuthenticated": false}\' ;;',
      '  about) echo \'{"latestStatus": "up_to_date", "latestVersion": "2026.11.22-stand"}\' ;;',
      '  update) exit 0 ;;',
      '  *) exit 1 ;;',
      'esac',
      '',
    ].join('\n'),
  );
  chmodSync(path, 0o755);
  return path;
}

/** Points one CLI at `path` in the profile's settings.json, keeping every other key. */
function setStandCliPath(
  userDataDir: string,
  kind: string,
  path: string,
): void {
  const file = join(userDataDir, 'settings.json');
  let settings: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      settings = JSON.parse(readFileSync(file, 'utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      throw new Error(
        `${file} cannot be read; the stand's stub CLIs were not wired (fix or remove the file and seed again)`,
      );
    }
  }
  const cliPaths = isRecord(settings.cliPaths) ? settings.cliPaths : {};
  writeFileSync(
    file,
    `${JSON.stringify({ ...settings, cliPaths: { ...cliPaths, [kind]: path } }, null, 2)}\n`,
  );
}

/** The stand's working-threads directory: `scripts/stand/lib.mjs` holds its release file, which ends every working thread. */
const WORKING_THREADS_DIR = 'working-threads';

/**
 * claude as a stand stub: it answers the desktop's and the daemon's probes, and
 * for a prompt it reports one running Bash call until the release file exists,
 * then a finished turn. It never reaches a model or the network. Every spawn is
 * logged with its argv, so a stand shows which binary a thread ran.
 */
const WORKING_CLAUDE_STUB = `#!/usr/bin/env node
'use strict';
const { appendFileSync, existsSync } = require('node:fs');
const { createInterface } = require('node:readline');
const { randomUUID } = require('node:crypto');
const STOP_FILE = __STOP_FILE__;
const LOG_FILE = __LOG_FILE__;
const SESSION_ID = randomUUID();
const argv = process.argv.slice(2);
appendFileSync(LOG_FILE, JSON.stringify({ argv0: process.argv0, script: process.argv[1], argv: argv, pid: process.pid }) + '\\n');
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const finish = () => setTimeout(() => process.exit(0), 200);
if (argv.includes('--version')) {
  process.stdout.write('2.1.325 (Claude Code)\\n');
  finish();
} else if (argv[0] === 'auth') {
  send({ loggedIn: true, authMethod: 'stand-stub' });
  finish();
} else if (!argv.includes('--input-format')) {
  send({ type: 'result', subtype: 'success', is_error: false, result: '', session_id: SESSION_ID });
  finish();
} else {
  let turnStarted = false;
  const runTurn = () => {
    send({ type: 'system', subtype: 'init', session_id: SESSION_ID, cwd: process.cwd(), model: 'stand-stub', tools: ['Bash'], mcp_servers: [], permissionMode: 'default', apiKeySource: 'none', claude_code_version: '2.1.325' });
    send({ type: 'assistant', session_id: SESSION_ID, parent_tool_use_id: null, message: { id: 'msg_stand_1', type: 'message', role: 'assistant', model: 'stand-stub', content: [{ type: 'text', text: 'Waiting for the release file.' }, { type: 'tool_use', id: 'toolu_stand_1', name: 'Bash', input: { command: 'until [ -f release ]; do sleep 2; done', description: 'Wait for the release file' } }], stop_reason: 'tool_use', stop_sequence: null, usage: usage } });
    const timer = setInterval(() => {
      if (!existsSync(STOP_FILE)) return;
      clearInterval(timer);
      send({ type: 'user', session_id: SESSION_ID, parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_stand_1', content: 'released', is_error: false }] } });
      send({ type: 'assistant', session_id: SESSION_ID, parent_tool_use_id: null, message: { id: 'msg_stand_2', type: 'message', role: 'assistant', model: 'stand-stub', content: [{ type: 'text', text: 'done' }], stop_reason: 'end_turn', stop_sequence: null, usage: usage } });
      send({ type: 'result', subtype: 'success', is_error: false, session_id: SESSION_ID, result: 'done', num_turns: 1, duration_ms: 0, total_cost_usd: 0, usage: usage, permission_denials: [] });
      finish();
    }, 500);
  };
  const reader = createInterface({ input: process.stdin });
  reader.on('line', (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.type === 'control_request') {
      const subtype = message.request && message.request.subtype;
      const response = subtype === 'mcp_status' ? { mcpServers: [] } : subtype === 'initialize' ? { models: [], commands: [] } : {};
      send({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response: response } });
      return;
    }
    if (message.type === 'user' && !turnStarted) {
      turnStarted = true;
      runTurn();
    }
  });
  reader.on('close', () => {
    if (!turnStarted) finish();
  });
}
`;

/** Writes the working-threads claude stub into the profile and returns its path. */
function writeWorkingClaudeStub(userDataDir: string): string {
  const dir = join(userDataDir, 'stand-cli');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'claude');
  writeFileSync(
    path,
    WORKING_CLAUDE_STUB.replace(
      '__STOP_FILE__',
      JSON.stringify(join(userDataDir, WORKING_THREADS_DIR, 'release')),
    ).replace('__LOG_FILE__', JSON.stringify(join(dir, 'invocations.log'))),
  );
  chmodSync(path, 0o755);
  return path;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The command center's board and its Needs you gallery, each card in the state
 * its own reading draws: two projects, a thread per state (a question, a tool
 * approval, a failure, a finish with long text, a cursor sign-in notice, lessons
 * waiting for review), and the threads without a project. Nothing is left running.
 */
function writeCommandCenter(
  em: EntityManager,
  cwd: string,
  userDataDir: string,
): void {
  const at = new Date();
  const atlasFolder = `${cwd}/stand-folders/command-atlas`;
  const appFolder = `${cwd}/stand-folders/command-geniro-app`;
  const atlas = writeBoardProject(
    em,
    {
      key: 'command-atlas',
      name: 'Atlas',
      taskKey: 'ATL',
      folder: atlasFolder,
      taskCounter: 41,
      autopilotEnabled: false,
    },
    at,
  );
  const app = writeBoardProject(
    em,
    {
      key: 'command-geniro-app',
      name: 'Geniro app',
      taskKey: 'GEN',
      folder: appFolder,
      taskCounter: 0,
      autopilotEnabled: false,
    },
    at,
  );
  const onAtlas: RunPatch = { projectId: atlas.id, projectSource: 'explicit' };
  const onApp: RunPatch = { projectId: app.id, projectSource: 'explicit' };
  setStandCliPath(
    userDataDir,
    'cursor-agent',
    writeSignedOutCursorStub(userDataDir),
  );
  setStandCliPath(userDataDir, 'claude', writeWorkingClaudeStub(userDataDir));

  const questionId = fixtureId('stand-cc-question-request');
  writeChat(em, {
    id: 'stand-cc-question',
    title: 'Fix the login redirect loop',
    minutesAgo: 6,
    cwd: atlasFolder,
    items: waitingQuestionItems(questionId),
    extra: waitingQuestionExtra(questionId),
  });
  patchSeededRun(em, 'stand-cc-question', onAtlas);
  em.create(
    CommandCenterRosterEntry,
    {
      managerRunId: fixtureId(STAND_MANAGER),
      threadRunId: fixtureId('stand-cc-question'),
      handle: 't2',
      reason: 'auto',
      note: null,
      joinedAt: at,
      leftAt: null,
      finishNewsSince: at,
    },
    { partial: true },
  );

  writeChat(em, {
    id: 'stand-board-crawler',
    title: 'Refactor the crawler queue',
    minutesAgo: 240,
    cwd: atlasFolder,
    team: DEV_TEAM_RUN,
    pullRequests: [commandCenterPullRequest(479)],
    items: [
      say(
        'Move the crawler queue onto one scheduler and drop the old retry loop.',
      ),
      leadOf(reply(CRAWLER_REPORT)),
      showArtifact(
        'stand-cc-artifact-design',
        'Queue design',
        'How the queue schedules retries',
      ),
      showArtifact(
        'stand-cc-artifact-bench',
        'Queue benchmark',
        'Drain time per shard',
      ),
      leadOf(turnComplete()),
    ],
  });
  writeBoardCard(
    em,
    atlas,
    {
      key: 'crawler',
      number: 39,
      title: 'Refactor the crawler queue',
      status: 'done',
      report: {
        markdown: CRAWLER_REPORT,
        reportedAt: new Date(at.getTime() - 240 * 60_000),
      },
    },
    at,
  );

  writeChat(em, {
    id: 'stand-board-checkout',
    title: 'Checkout: retry failed payments',
    minutesAgo: 90,
    cwd: atlasFolder,
    team: DEV_TEAM_RUN,
    pullRequests: [commandCenterPullRequest(14292)],
    items: [
      say(
        'Retry failed payments with a capped backoff, and keep the order open.',
      ),
      leadOf(reply(CHECKOUT_REPLY)),
      leadOf(turnComplete()),
    ],
  });
  writeBoardCard(
    em,
    atlas,
    {
      key: 'checkout',
      number: 41,
      title: 'Checkout: retry failed payments',
      status: 'in_progress',
    },
    at,
  );

  writeChat(em, {
    id: 'stand-cc-audit',
    title: 'Audit token usage per team',
    minutesAgo: 60 * 24 * 3,
    cwd: atlasFolder,
    items: [
      say('Which team spends the most tokens?'),
      reply('Dev Team spends the most, and most of it is the review step.'),
      turnComplete(),
    ],
  });
  patchSeededRun(em, 'stand-cc-audit', onAtlas);

  writeChat(em, {
    id: 'stand-cc-flaky',
    title: 'Flaky e2e on Safari',
    minutesAgo: 35,
    cwd: appFolder,
    agentKind: AgentKind.CursorAgent,
    items: [
      say('The Safari e2e run fails about one time in three. Find out why.'),
      reply(
        'I have the trace of the failing run and I am looking at the sign-in redirect wait.',
      ),
      {
        kind: 'error',
        payload: {
          message: 'Run interrupted — the CLI exited with code 1.',
          detail: { exitCode: 1 },
        },
      },
    ],
  });
  patchSeededRun(em, 'stand-cc-flaky', { ...onApp, status: 'failed' });

  writeChat(em, {
    id: 'stand-cc-migrate',
    title: 'Migrate billing webhooks to v2',
    minutesAgo: 12,
    cwd: appFolder,
    agentKind: AgentKind.Codex,
    items: [
      say(
        'Move the billing webhooks to v2. Keep the old handlers until staging agrees.',
      ),
      reply(
        'The handlers are ported. I need to run the migration on staging to check the new signature column.',
      ),
      approvalRequest(
        'stand-cc-migrate-request',
        CODEX_TOOL_NAMES.command,
        { command: 'pnpm db:migrate --env staging' },
        [SESSION_APPROVAL_OPTION],
      ),
    ],
  });
  patchSeededRun(em, 'stand-cc-migrate', onApp);

  writeChat(em, {
    id: 'stand-cc-seed-demo',
    title: 'Seed data for the demo stand',
    minutesAgo: 50,
    cwd: appFolder,
    agentKind: AgentKind.Codex,
    items: [
      say('Seed the demo stand with the sample projects and their threads.'),
      reply('Seeded. The demo stand has both projects and their threads.'),
      turnComplete(),
    ],
  });
  patchSeededRun(em, 'stand-cc-seed-demo', onApp);
  em.create(
    ThreadMessage,
    {
      id: fixtureId('stand-cc-awaiting-reply'),
      fromRunId: fixtureId(STAND_MANAGER),
      fromTitle: 'Command center',
      fromMember: null,
      fromSessionKey: fixtureId('stand-cc-manager-session'),
      toRunId: fixtureId('stand-cc-seed-demo'),
      text: 'Is the demo stand seeded with both projects? Reply once it is ready.',
      wake: false,
      status: 'delivered',
      reason: null,
      deliveryId: null,
      wokeAt: null,
      wakes: 0,
      deliveredAt: at,
      replyCreditUntil: new Date(at.getTime() + STAND_REPLY_CREDIT_MS),
      replyCreditSpentAt: null,
    },
    { partial: true },
  );

  writeChat(em, {
    id: 'stand-cc-changelog-links',
    title: 'Check the changelog links',
    minutesAgo: 70,
    cwd: appFolder,
    agentKind: AgentKind.CursorAgent,
    items: [
      say('Check every link in the changelog fragments for this release.'),
      reply('Two links point at a page that moved. The other links answer.'),
      turnComplete(),
    ],
  });
  patchSeededRun(em, 'stand-cc-changelog-links', onApp);

  writeChat(em, {
    id: 'stand-cc-release-notes',
    title: 'Draft release notes 4.12',
    minutesAgo: 25,
    cwd,
    items: [
      say('Draft the release notes for 4.12 from the merged pull requests.'),
      reply('Notes are ready for review.'),
      turnComplete(),
    ],
  });

  writeChat(em, {
    id: 'stand-cc-compare',
    title: 'Compare retry strategies',
    minutesAgo: 60 * 24 * 2,
    cwd,
    items: [
      say('Compare exponential backoff with jitter against a fixed retry.'),
      reply(
        'Backoff with jitter wins on p99 latency. The fixed retry is simpler.',
      ),
      {
        kind: 'turn_cancelled',
        payload: { usage: { costUsd: 0.18, durationMs: 540_000 } },
      },
    ],
  });
  patchSeededRun(em, 'stand-cc-compare', { status: 'cancelled' });

  writeChat(em, {
    id: 'stand-cc-long-title',
    title:
      'A deliberately very long conversation title that has to give way to the chips',
    minutesAgo: 60,
    cwd,
    pullRequests: [commandCenterPullRequest(14292)],
    items: [
      say('Look at the pull request and say whether the retry change is safe.'),
      reply('It is safe to merge once the timeout test passes.'),
      turnComplete(),
    ],
  });

  writeLessonProposal(
    em,
    {
      id: 'dry-run',
      sourceRunId: 'stand-cc-migrate',
      sourceTitle: 'Migrate billing webhooks to v2',
      projectId: app.id,
      title: 'Always dry-run migrations on staging first.',
      type: 'feedback',
    },
    at,
  );
  writeLessonProposal(
    em,
    {
      id: 'gateway',
      sourceRunId: 'stand-board-checkout',
      sourceTitle: 'Checkout: retry failed payments',
      projectId: atlas.id,
      title: 'Use the gateway fake for payment timeouts.',
      type: 'feedback',
    },
    at,
  );
  writeLessonProposal(
    em,
    {
      id: 'old-handlers',
      sourceRunId: 'stand-cc-migrate',
      sourceTitle: 'Migrate billing webhooks to v2',
      projectId: app.id,
      title: 'Keep the old webhook handlers until staging agrees.',
      type: 'project',
    },
    at,
  );

  em.create(
    CommandCenterNotice,
    {
      id: fixtureId('stand-cc-notice-cursor'),
      managerRunId: fixtureId(STAND_MANAGER),
      kind: 'agent-sign-in',
      key: 'agent-sign-in:cursor-agent:',
      items: JSON.stringify(['cursor-agent:']),
      label: null,
      openedAt: at,
      resolvedAt: null,
      dismissedAt: null,
    },
    { partial: true },
  );

  if (em.getUnitOfWork().getById(Run, fixtureId(STAND_MANAGER)) !== undefined) {
    return;
  }
  writeChat(em, {
    id: STAND_MANAGER,
    title: 'Command center',
    minutesAgo: 5,
    cwd,
    items: [
      say('What needs me right now?'),
      reply(
        'One thread is waiting for your answer, one failed. The rest are working or quiet.',
      ),
      turnComplete(),
    ],
    extra: { commandCenter: true },
  });
}

const LONG_TRANSCRIPT_STEPS = 100;
/** Longer than a live manager credit (2 h), so the stand keeps showing it. */
const STAND_REPLY_CREDIT_MS = 24 * 60 * 60_000;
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
function repositoryOf(cwd: string): string {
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

/** The chats the redesign's card references are drawn from, each settled. */
function writeChatCards(
  em: EntityManager,
  cwd: string,
  userDataDir: string,
): void {
  writeApprovalChats(em, cwd);
  writeReleaseChat(em, cwd, userDataDir);
  writeMetricsChat(em, cwd);
}

const SESSION_APPROVAL_OPTION = {
  id: 'session',
  label: 'Allow for this session',
  allow: true,
  scope: 'session',
};

function approvalRequest(
  id: string,
  toolName: string,
  input: unknown,
  options?: readonly unknown[],
): SeedItem {
  return {
    kind: 'approval_request',
    payload: {
      id,
      toolName,
      input,
      ...(options === undefined ? {} : { options }),
    },
  };
}

const EDIT_SESSION_APPROVAL_OPTION = {
  id: 'session',
  label: 'Allow edits for this session',
  allow: true,
  scope: 'session',
};

function approvalVerdict(id: string, allow: boolean): SeedItem {
  return { kind: 'approval_verdict', payload: { id, allow } };
}

const REDIRECT_OLD = [
  'export function afterSignIn(req) {',
  '  return redirect(req.url);',
  '}',
].join('\n');
const REDIRECT_FIRST = [
  'export function afterSignIn(req) {',
  '  return redirect(safeReturnTo(req.query.returnTo));',
  '}',
].join('\n');
const REDIRECT_NEW = [
  'export function afterSignIn(req) {',
  '  const target = safeReturnTo(req.query.returnTo);',
  '  clearStaleSession(req);',
  "  return redirect(target ?? '/');",
  '}',
].join('\n');

/** Three pending approvals of three chats, and two answered ones earlier in the second. */
function writeApprovalChats(em: EntityManager, cwd: string): void {
  writeChat(em, {
    id: 'stand-cards-migrate',
    title: 'Migrate billing webhooks to v2',
    minutesAgo: 14,
    cwd,
    agentKind: AgentKind.Codex,
    items: [
      say(
        'Port the billing webhooks to the v2 signature. Keep the old handlers until staging agrees.',
      ),
      {
        kind: 'task_list',
        payload: {
          tasks: [
            {
              id: '1',
              title: 'Port the webhook handlers to v2',
              status: 'completed',
            },
            { id: '2', title: 'Add the signature column', status: 'completed' },
            {
              id: '3',
              title: 'Run the migration on staging',
              status: 'in_progress',
            },
          ],
        },
      },
      reply(
        'The handlers are ported. I need to run the migration on staging to check the new signature column.',
      ),
      approvalRequest(
        'stand-card-migrate',
        CODEX_TOOL_NAMES.command,
        { command: 'pnpm db:migrate --env staging' },
        [SESSION_APPROVAL_OPTION],
      ),
    ],
  });
  writeChat(em, {
    id: 'stand-cards-redirect',
    title: 'Return address after sign-in',
    minutesAgo: 9,
    cwd,
    items: [
      say(
        'After sign-in the user lands on /, not on the page they asked for. Fix it.',
      ),
      reply(
        'I will run the staging migration first, then change the redirect.',
      ),
      approvalRequest('stand-card-redirect-migrate', 'Bash', {
        command: 'pnpm db:migrate --env staging',
      }),
      approvalVerdict('stand-card-redirect-migrate', true),
      approvalRequest('stand-card-redirect-first', 'Edit', {
        file_path: 'src/auth/redirect.ts',
        old_string: REDIRECT_OLD,
        new_string: REDIRECT_FIRST,
      }),
      approvalVerdict('stand-card-redirect-first', false),
      reply(
        'Understood. I will keep the return address and clear the stale session too.',
      ),
      approvalRequest(
        'stand-card-redirect',
        'Edit',
        {
          file_path: 'src/auth/redirect.ts',
          old_string: REDIRECT_OLD,
          new_string: REDIRECT_NEW,
        },
        [EDIT_SESSION_APPROVAL_OPTION],
      ),
    ],
  });
  writeChat(em, {
    id: 'stand-cards-linear',
    title: 'File the retry worker bug',
    minutesAgo: 5,
    cwd,
    agentKind: AgentKind.Codex,
    items: [
      say(
        'File the retry bug in Linear for Atlas: every attempt mints a new idempotency key.',
      ),
      reply('I will open the issue in Linear.'),
      {
        kind: 'approval_request',
        payload: {
          id: 'stand-card-linear',
          toolName: 'mcp__linear__create_issue',
          input: {
            team: 'Atlas',
            title: 'Retry worker mints a new idempotency key per attempt',
            priority: 'high',
          },
          options: [SESSION_APPROVAL_OPTION],
        },
      },
    ],
  });
}

const RELEASE_SURFACE = 'stand-release-form';

const RELEASE_FORM = [
  {
    version: '1.0',
    createSurface: {
      surfaceId: RELEASE_SURFACE,
      components: [
        { id: 'root', component: 'Column', children: ['fields', 'actions'] },
        { id: 'fields', component: 'Row', children: ['version', 'channel'] },
        {
          id: 'version',
          component: 'TextField',
          label: 'Version',
          value: { '@path': '/release/version' },
        },
        {
          id: 'channel',
          component: 'ChoicePicker',
          label: 'Channel',
          options: [
            { label: 'stable', value: 'stable' },
            { label: 'beta', value: 'beta' },
          ],
          value: { '@path': '/release/channel' },
        },
        { id: 'actions', component: 'Row', children: ['cut', 'dry'] },
        {
          id: 'cut',
          component: 'Button',
          variant: 'primary',
          child: 'cut_label',
          action: { event: { name: 'cut_release', context: {} } },
        },
        { id: 'cut_label', component: 'Text', text: 'Cut the release' },
        {
          id: 'dry',
          component: 'Button',
          child: 'dry_label',
          action: { event: { name: 'dry_run', context: {} } },
        },
        { id: 'dry_label', component: 'Text', text: 'Dry run' },
      ],
    },
  },
  {
    version: '1.0',
    updateDataModel: {
      surfaceId: RELEASE_SURFACE,
      path: '/release',
      value: { version: '4.12.0', channel: 'stable' },
    },
  },
];

/** The form as the live show_ui path stores it: the messages validated whole, then applied to an empty surface. */
function releaseFormSnapshot(): SurfaceApplied {
  const reading = readA2uiMessages(RELEASE_FORM);
  if (!reading.ok) {
    throw new Error(`release form refused: ${reading.error}`);
  }
  return applyA2uiMessages(null, false, reading.messages);
}

function analysisItem(
  fields: Record<string, unknown>,
): Record<string, unknown> {
  return {
    territory: 'process',
    location: 'Team instructions',
    change: fields.title,
    rootCause: 'The payment test waited on the live gateway until its timeout.',
    minutesSaved: 15,
    costSavedUsd: null,
    outcome: null,
    basis: 'The same wait happened on two payment tests in this thread.',
    confidence: 0.8,
    risk: 'low',
    riskNote: 'Changes only what the agent is told before it starts.',
    addressesFlags: [],
    evidence: [
      {
        runId: null,
        seq: 12,
        ts: null,
        nodeId: null,
        quote: 'The payment test waited on the live gateway until the timeout.',
      },
    ],
    ...fields,
  };
}

function writeReleaseChat(
  em: EntityManager,
  cwd: string,
  userDataDir: string,
): void {
  const runId = fixtureId('stand-cards-release');
  const browserTool = (tool: string): string =>
    `mcp__geniro-${runId.slice(0, 8)}__${tool}`;
  const screenshot = writeScreenshotFile(
    join(userDataDir, 'attachments', runId),
    'stand-sign-in.png',
  );
  const form = releaseFormSnapshot();
  const items: SeedItem[] = [
    say('Cut release 4.12.0 on the stable channel once the checks are green.'),
    reply(
      'Here is the release form. Check the values, then cut the release or run a dry run first.',
    ),
    {
      kind: 'show_ui',
      payload: {
        surfaceId: RELEASE_SURFACE,
        version: 1,
        op: 'create',
        title: 'Release settings',
      },
    },
    {
      kind: 'tool_call',
      payload: {
        id: 'stand-open-sign-in',
        name: browserTool('browser_open'),
        input: {
          name: 'Sign-in',
          color: 'blue',
          url: 'http://localhost:3000/sign-in',
        },
      },
    },
    {
      kind: 'tool_result',
      payload: {
        id: 'stand-open-sign-in',
        name: browserTool('browser_open'),
        result: 'Opened tab "Sign-in" at http://localhost:3000/sign-in.',
        isError: false,
      },
    },
    {
      kind: 'tool_call',
      payload: {
        id: 'stand-shot',
        name: browserTool('browser_screenshot'),
        input: { tab: 'Sign-in' },
      },
    },
    {
      kind: 'tool_result',
      payload: {
        id: 'stand-shot',
        name: browserTool('browser_screenshot'),
        result: `Saved screenshot: ${screenshot}`,
        isError: false,
      },
    },
    {
      kind: 'recommendations',
      payload: {
        summary: null,
        timing: null,
        teamStats: null,
        hotspots: [],
        members: [],
        sourceKind: 'chat',
        items: [
          analysisItem({
            id: 'R-1',
            target: 'team',
            kind: 'instruction',
            location: 'QA',
            title:
              'Tell QA to add a gateway fake before writing payment tests.',
          }),
          analysisItem({
            id: 'R-2',
            target: 'team',
            kind: 'instruction',
            location: 'Manager',
            title:
              'Manager: give the callee the failing order id in the brief.',
          }),
          analysisItem({
            id: 'K-1',
            target: 'knowledge',
            kind: 'new_document',
            location: 'Project knowledge',
            title: 'How idempotency keys are built',
            change: 'New document: How idempotency keys are built',
            document: {
              place: 'project',
              handle: null,
              title: 'How idempotency keys are built',
            },
          }),
        ],
      },
    },
    {
      kind: 'lessons',
      payload: {
        reflectionRunId: fixtureId('stand-cards-release-reflection'),
        segmentId: 'stand-cards-release-segment',
        agentKind: AgentKind.Claude,
        model: null,
        proposals: [
          lessonProposal(
            'stand-lesson-timeout',
            'When a payment test needs a timeout, use the gateway fake.',
            'memory',
            'project',
            'feedback',
          ),
          lessonProposal(
            'stand-lesson-keys',
            'Idempotency keys belong to the order and the attempt group.',
            'memory',
            'project',
            'project',
          ),
          lessonProposal(
            'stand-lesson-dry-run',
            'Always dry-run migrations on staging first.',
            'memory',
            'global',
            'feedback',
          ),
        ],
        places: { project: true, team: true, projectId: null, members: [] },
        check: null,
      },
    },
    lessonSaved(
      'stand-lesson-timeout',
      'When a payment test needs a timeout, use the gateway fake.',
      'project',
      'feedback',
    ),
    lessonSaved(
      'stand-lesson-keys',
      'Idempotency keys belong to the order and the attempt group.',
      'project',
      'project',
    ),
  ];
  writeChat(em, {
    id: 'stand-cards-release',
    title: 'Release cards',
    minutesAgo: 7,
    cwd,
    items,
  });
  em.create(UiSurface, {
    runId,
    surfaceId: RELEASE_SURFACE,
    version: 1,
    title: 'Release settings',
    snapshot: JSON.stringify(form.snapshot),
    drafts: '{}',
    agentWrites: JSON.stringify(form.writes),
    overriddenDrafts: '[]',
    oneShotPressed: '[]',
    media: '{}',
    memberId: SINGLE_AGENT_NODE,
    conversationId: null,
    callId: null,
    agentLabel: null,
    firstSeq: items.findIndex((item) => item.kind === 'show_ui') + 1,
    removedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function lessonProposal(
  id: string,
  title: string,
  kind: 'memory',
  scope: string,
  type: string,
): Record<string, unknown> {
  return {
    id,
    title,
    rule: title,
    why: 'The same wait or retry happened earlier in this thread.',
    signalKind: 'user_correction',
    evidence: { seq: 4, quote: title },
    target: { kind, scope, type },
    dedup: { verdict: 'new', handle: null },
  };
}

function lessonSaved(
  proposalId: string,
  title: string,
  scope: string,
  type: string,
): SeedItem {
  return {
    kind: 'lesson_outcome',
    payload: {
      proposalId,
      status: 'saved',
      by: 'auto',
      title,
      rule: title,
      target: { kind: 'memory', scope, type },
      memoryHandle: null,
      resultRef: null,
      reason: null,
    },
  };
}

/** A metrics chat: a daily bar chart, the figures after the fix, and the key comparison. */
function writeMetricsChat(em: EntityManager, cwd: string): void {
  writeChat(em, {
    id: 'stand-cards-metrics',
    title: 'Double charges',
    minutesAgo: 3,
    cwd,
    items: [
      say(
        'Show me double charges per day for the last week, and what the fix changed.',
      ),
      reply(
        'Double charges fell to zero after the fix. Here are the daily count, the scorecard and the key comparison.',
      ),
      {
        kind: 'show_chart',
        payload: {
          title: 'Double charges per day',
          kind: 'bar',
          labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          series: [{ name: 'Double charges', values: [5, 6, 6, 9, 7, 3, 1] }],
          xLabel: null,
          yLabel: null,
        },
      },
      {
        kind: 'show_metrics',
        payload: {
          title: 'After the fix',
          metrics: [
            {
              label: 'Double charges',
              value: '0',
              delta: '−100% vs last week',
              sentiment: 'good',
              note: null,
            },
            {
              label: 'Retries per order',
              value: '1.3',
              delta: '−0.4',
              sentiment: 'good',
              note: null,
            },
            {
              label: 'Suite time',
              value: '14s',
              delta: '+2s',
              sentiment: 'bad',
              note: null,
            },
          ],
        },
      },
      {
        kind: 'show_comparison',
        payload: {
          title: 'Where the key should live',
          options: [
            { name: 'Per attempt', note: null },
            { name: 'Per order', note: null },
            { name: 'Order + group', note: null },
          ],
          criteria: [
            {
              label: 'Stops double charges',
              cells: [
                { value: 'no', verdict: 'bad' },
                { value: 'yes', verdict: 'good' },
                { value: 'yes', verdict: 'good' },
              ],
            },
            {
              label: 'Allows a manual re-charge',
              cells: [
                { value: 'yes', verdict: 'good' },
                { value: 'no', verdict: 'bad' },
                { value: 'yes', verdict: 'good' },
              ],
            },
            {
              label: 'Migration needed',
              cells: [
                { value: 'none', verdict: 'neutral' },
                { value: 'none', verdict: 'neutral' },
                { value: 'one column', verdict: 'neutral' },
              ],
            },
          ],
          recommendation: {
            option: 'Order + group',
            reason:
              'It stops double charges and still allows a manual re-charge. The cost is one column.',
          },
        },
      },
      { kind: 'turn_complete', payload: {} },
    ],
  });
}

/** A solid PNG of a sign-in page, synthetic and small. */
function syntheticScreenshot(width: number, height: number): Buffer {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * stride + 1 + x * 3;
      const [red, green, blue] = screenshotPixel(x, y, width, height);
      raw[at] = red;
      raw[at + 1] = green;
      raw[at + 2] = blue;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function screenshotPixel(
  x: number,
  y: number,
  width: number,
  height: number,
): [number, number, number] {
  const onButton =
    x > width * 0.38 &&
    x < width * 0.62 &&
    y > height * 0.62 &&
    y < height * 0.72;
  if (onButton) {
    return [29, 78, 216];
  }
  const onCard =
    x > width * 0.3 && x < width * 0.7 && y > height * 0.2 && y < height * 0.8;
  return onCard ? [255, 255, 255] : [241, 243, 246];
}

function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(
    crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])),
    0,
  );
  return Buffer.concat([head, data, crc]);
}

function writeScreenshotFile(dir: string, name: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, syntheticScreenshot(480, 300));
  return path;
}
