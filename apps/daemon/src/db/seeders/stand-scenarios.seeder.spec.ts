import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ClaudeAdapter } from '../../v1/agents/adapters/claude/claude.adapter';
import {
  ACTION_LABEL_MAX,
  MAX_FILE_VIEW_BYTES,
} from '../../v1/agents/chat.types';
import { CallContextDao } from '../../v1/agents/dao/call-context.dao';
import { GoalDao } from '../../v1/agents/dao/goal.dao';
import { ItemDao } from '../../v1/agents/dao/item.dao';
import { NodeStateDao } from '../../v1/agents/dao/node-state.dao';
import { RunDao } from '../../v1/agents/dao/run.dao';
import { WallTurnDao } from '../../v1/agents/dao/wall-turn.dao';
import { AgentAdapterRegistry } from '../../v1/agents/services/agent-adapter.registry';
import type { ChatService } from '../../v1/agents/services/chat.service';
import { ChatExportService } from '../../v1/agents/services/chat-export.service';
import { ChatMetricsService } from '../../v1/agents/services/chat-metrics.service';
import { ChatWaterfallService } from '../../v1/agents/services/chat-waterfall.service';
import { HeldWorkService } from '../../v1/agents/services/held-work.service';
import type { PolledSpendService } from '../../v1/agents/services/polled-spend.service';
import type { RunKindRowsCache } from '../../v1/agents/services/run-kind-rows.cache';
import { ThreadAnswerService } from '../../v1/agents/services/thread-answer.service';
import { foldActions } from '../../v1/agents/utils/action-fold';
import { checkArtifactMarkup } from '../../v1/agents/utils/artifact-markup-check';
import { readPendingQuestion } from '../../v1/agents/utils/pending-question';
import { parseRecommendationsPayload } from '../../v1/agents/utils/recommendations-card';
import { readRunOutcomes } from '../../v1/agents/utils/run-outcomes';
import { CommandCenterNotice } from '../../v1/command-center/entity/command-center-notice.entity';
import { CommandCenterRosterEntry } from '../../v1/command-center/entity/command-center-roster.entity';
import { KnowledgeDocument } from '../../v1/knowledge/entity/knowledge-document.entity';
import { KnowledgeRevision } from '../../v1/knowledge/entity/knowledge-revision.entity';
import { LessonProposal } from '../../v1/lessons/entity/lesson-proposal.entity';
import { Memory } from '../../v1/memory/entity/memory.entity';
import { Project } from '../../v1/projects/entity/project.entity';
import { PROJECT_FAILURE_BREAKER_THRESHOLD } from '../../v1/projects/projects.types';
import { ProjectRootsService } from '../../v1/projects/services/project-roots.service';
import { Item } from '../../v1/runs/entity/item.entity';
import { NodeState } from '../../v1/runs/entity/node-state.entity';
import { Run } from '../../v1/runs/entity/run.entity';
import { ThreadMessage } from '../../v1/runs/entity/thread-message.entity';
import { UiSurface } from '../../v1/runs/entity/ui-surface.entity';
import { ItemKindSchema } from '../../v1/runs/runs.types';
import { LineBaselineDao } from '../../v1/stats/dao/line-baseline.dao';
import { MemberAssessmentDao } from '../../v1/stats/dao/member-assessment.dao';
import { MemberCommitDao } from '../../v1/stats/dao/member-commit.dao';
import { MetricLedgerDao } from '../../v1/stats/dao/metric-ledger.dao';
import { TeamRecommendationDao } from '../../v1/stats/dao/team-recommendation.dao';
import { TeamVersionDao } from '../../v1/stats/dao/team-version.dao';
import { UsageActivityDao } from '../../v1/stats/dao/usage-activity.dao';
import { UsageEventDao } from '../../v1/stats/dao/usage-event.dao';
import { MemberAssessmentRecord } from '../../v1/stats/entity/member-assessment.entity';
import { UsageEvent } from '../../v1/stats/entity/usage-event.entity';
import { HeldWorkSweepService } from '../../v1/stats/services/held-work-sweep.service';
import { StatsService } from '../../v1/stats/services/stats.service';
import { TeamStatsService } from '../../v1/stats/services/team-stats.service';
import { TeamVersionsService } from '../../v1/stats/services/team-versions.service';
import { UsageEventBus } from '../../v1/stats/services/usage-events.bus';
import { Task } from '../../v1/tasks/entity/task.entity';
import type { TeamChangeLogService } from '../../v1/teams/services/team-change-log.service';
import { TeamExecutorService } from '../../v1/teams/services/team-executor.service';
import { TeamStoreService } from '../../v1/teams/services/team-store.service';
import {
  readTeamSnapshot,
  teamSnapshotOf,
} from '../../v1/teams/utils/team-snapshot';
import { standFixtureDb } from './__tests__/stand-fixture-db';
import {
  ANSWERED_CARDS_RUN_ID,
  ANSWERED_CARDS_TITLE,
  answeredCardItems,
} from './stand-answered-cards';
import {
  ARTIFACT_LOOKS_RUN_ID,
  BUSY_TEAM_CALL_ROWS,
  INBOX_CARDS_RUN_ID,
  INBOX_ONE_PAGE_RUN_ID,
  INBOX_QUESTION_PAGES_RUN_ID,
  INBOX_TWO_PAGES_RUN_ID,
  POOL_FIGURES_CALLS,
  POOL_FIGURES_THREAD,
  RICH_THREAD_RUN_ID,
  STAND_STUB_PROMPTS,
  type StandScenarioName,
  standScenariosFrom,
  StandScenariosSeeder,
} from './stand-scenarios.seeder';
import { fixtureId } from './ui-fixtures.seeder';

type Db = Awaited<ReturnType<typeof standFixtureDb>>;

const PREFIX = 'seed-fixture-stand-';
const THREAD = `${PREFIX}waiting-thread`;
const MANAGER = `${PREFIX}command-center`;
const LONG = `${PREFIX}long-transcript`;
const TEAM = `${PREFIX}waterfall`;
const CHAT = `${PREFIX}waterfall-chat`;
const LIBRARY_TEAM = 'stand-waterfall-team';

const minutesOf = (ms: number | null | undefined): number | null =>
  ms === null || ms === undefined ? null : ms / 60_000;

function textOf(item: Item): string {
  return (JSON.parse(item.payload) as { text: string }).text;
}

describe('standScenariosFrom', () => {
  it('names no scenario while the variable is unset or blank', () => {
    expect(standScenariosFrom(undefined)).toEqual([]);
    expect(standScenariosFrom('')).toEqual([]);
    expect(standScenariosFrom(' , ')).toEqual([]);
  });

  it('reads a comma list in the known order, each name once', () => {
    expect(standScenariosFrom('long-transcript,waiting-question')).toEqual([
      'waiting-question',
      'long-transcript',
    ]);
    expect(standScenariosFrom('waiting-question, waiting-question')).toEqual([
      'waiting-question',
    ]);
  });

  it('reads all as every scenario but the readme profile and the team analysis runs', () => {
    expect(standScenariosFrom('all')).toEqual([
      'waiting-question',
      'waiting-questions',
      'long-transcript',
      'waterfall-figures',
      'large-team-transcript',
      'busy-team-thread',
      'pool-big-figures',
      'board-states',
      'chat-cards',
      'command-center-feed',
      'command-center',
      'inbox-cards',
      'rich-thread',
      'relay-thread',
      'crowded-threads',
      'pinned-cards',
      'question-above-page',
      'artifact-looks',
      'file-links',
      'long-lists',
      'agent-authored',
      'changes-by-pr',
    ]);
  });

  it('names team-analysis-runs, which all leaves out', () => {
    expect(standScenariosFrom('team-analysis-runs')).toEqual([
      'team-analysis-runs',
    ]);
  });

  it('sends working-threads to the stand boot, which needs a live daemon', () => {
    expect(() => standScenariosFrom('long-transcript,working-threads')).toThrow(
      /needs a live daemon[\s\S]*boot\.mjs/,
    );
  });

  it('refuses an unknown name and names the known ones', () => {
    expect(() => standScenariosFrom('waiting-questoin')).toThrow(
      /"waiting-questoin"[\s\S]*waiting-question, waiting-questions, long-transcript/,
    );
  });
});

describe('StandScenariosSeeder', () => {
  let db: Db;
  let libraryDir: string;
  let userDataRoot: string;

  beforeEach(async () => {
    db = await standFixtureDb();
    libraryDir = await mkdtemp(join(tmpdir(), 'stand-library-'));
    userDataRoot = await mkdtemp(join(tmpdir(), 'stand-userdata-'));
  });

  afterEach(async () => {
    await db.orm.close(true);
    await rm(libraryDir, { recursive: true, force: true });
    await rm(userDataRoot, { recursive: true, force: true });
  });

  type Line = Record<string, unknown>;
  const STUB_ARGV = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--input-format',
    'stream-json',
  ];

  /** Starts the stub with its stdin open and collects every line it prints. */
  function openStub(stub: string, args: readonly string[] = STUB_ARGV) {
    const child = spawn(stub, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const lines: Line[] = [];
    const invalid: string[] = [];
    let pending = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      const parts = (pending + chunk).split('\n');
      pending = parts.pop() ?? '';
      for (const part of parts) {
        try {
          lines.push(JSON.parse(part) as Line);
        } catch {
          invalid.push(part);
        }
      }
    });
    const exit = new Promise<number | null>((resolve) => {
      child.on('exit', (code) => resolve(code));
    });
    return { child, lines, invalid, exit };
  }

  type Block = {
    type?: string;
    id?: string;
    name?: string;
    text?: string;
    input?: { command?: string };
    tool_use_id?: string;
    content?: unknown;
  };
  const userText = (text: string): string =>
    `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`;
  const blocksOf = (line: Line): Block[] => {
    const content = (line.message as { content?: unknown } | undefined)
      ?.content;
    return Array.isArray(content) ? (content as Block[]) : [];
  };
  const resultsOf = (lines: Line[]) =>
    lines.filter((line) => line.type === 'result');

  /** A geniro endpoint for the stub's `--mcp-config`: it records each request and answers it `started call-N`. */
  async function openGeniroStandIn(
    reply?: (tool: string, nth: number) => string,
  ) {
    const asked = new Map<string, number>();
    const textFor = (params: unknown): string => {
      const tool = (params as { name?: string } | undefined)?.name ?? '';
      const nth = (asked.get(tool) ?? 0) + 1;
      asked.set(tool, nth);
      return reply?.(tool, nth) ?? `started call-${requests.length}`;
    };
    const requests: { method: string; params: unknown; auth?: string }[] = [];
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8');
      });
      request.on('end', () => {
        const rpc = JSON.parse(body) as {
          id: number;
          method: string;
          params: unknown;
        };
        requests.push({
          method: rpc.method,
          params: rpc.params,
          auth: request.headers.authorization,
        });
        response.setHeader('content-type', 'text/event-stream');
        response.end(
          `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { content: [{ type: 'text', text: textFor(rpc.params) }] } })}\n\n`,
        );
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address() as { port: number };
    const config = join(userDataRoot, 'turn-mcp.json');
    writeFileSync(
      config,
      JSON.stringify({
        mcpServers: {
          geniro: {
            type: 'http',
            url: `http://127.0.0.1:${port}/v1/mcp/run-1/lead`,
            headers: { Authorization: 'Bearer stand-token' },
          },
        },
      }),
    );
    return {
      config,
      requests,
      toolCalls: () =>
        requests
          .filter((request) => request.method === 'tools/call')
          .map(
            (request) =>
              request.params as {
                name: string;
                arguments: Record<string, unknown>;
              },
          ),
      close: () =>
        new Promise((resolve) => {
          server.close(resolve);
        }),
    };
  }

  async function until(done: () => boolean, label: string): Promise<void> {
    const deadline = Date.now() + 15_000;
    while (!done()) {
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting for ${label}`);
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 25);
      });
    }
  }

  /**
   * A read the stub holds on: the input goes in and stdin closes, as spawnSync
   * did; the lines are read until `printed` holds, then 300 ms more so a line
   * printed late still shows, and the stub is stopped.
   */
  async function heldRead(
    stub: string,
    input: string,
    printed: (lines: Line[]) => boolean,
    label: string,
  ): Promise<Line[]> {
    const stream = openStub(stub);
    try {
      stream.child.stdin.end(input);
      await until(() => printed(stream.lines), label);
      await new Promise((resolve) => {
        setTimeout(resolve, 300);
      });
      expect(stream.invalid).toEqual([]);
      return stream.lines;
    } finally {
      stream.child.kill('SIGTERM');
      await stream.exit;
    }
  }

  async function seed(scenarios: readonly StandScenarioName[]): Promise<void> {
    const em = db.em.fork();
    await new StandScenariosSeeder().run(em, {
      scenarios,
      teamsDir: libraryDir,
      userDataDir: userDataRoot,
    });
    await em.flush();
  }

  async function standRunIds(): Promise<string[]> {
    const runs = await db.em.fork().find(Run, {
      id: { $like: `${PREFIX}%` },
    });
    return runs.map((run) => run.id).sort();
  }

  async function itemsOf(runId: string): Promise<Item[]> {
    return db.em.fork().find(Item, { runId }, { orderBy: { seq: 'asc' } });
  }

  /** The kind-row cache over this database, serving item rows as the readers read them. */
  function kindRowsOf(): RunKindRowsCache {
    const rowsFor = async (runId: string, kinds: readonly string[]) =>
      (await itemsOf(runId)).filter((row) => kinds.includes(row.kind));
    return {
      rowsOf: (runId: string, kinds: readonly string[]) =>
        rowsFor(runId, kinds),
      rowsOfView: (runId: string, view: { kinds: readonly string[] }) =>
        rowsFor(runId, view.kinds),
    } as unknown as RunKindRowsCache;
  }

  function waterfallServiceOf(em: EntityManager): ChatWaterfallService {
    return new ChatWaterfallService(
      em,
      new ItemDao(em),
      new NodeStateDao(em),
      new RunDao(em),
      { pollsSpend: () => false } as unknown as PolledSpendService,
      kindRowsOf(),
    );
  }

  async function waterfallOf(runId: string) {
    return waterfallServiceOf(db.em).read(runId);
  }

  function chatExportOf(em: EntityManager): ChatExportService {
    return new ChatExportService(
      em,
      new RunDao(em),
      new NodeStateDao(em),
      { getHistory: async () => [] } as unknown as ChatService,
      chatMetricsOf(em),
      new WallTurnDao(em),
      waterfallServiceOf(em),
      kindRowsOf(),
    );
  }

  function chatMetricsOf(em: EntityManager): ChatMetricsService {
    return new ChatMetricsService(
      em,
      new RunDao(em),
      new ItemDao(em),
      new NodeStateDao(em),
      {} as never,
      new AgentAdapterRegistry([]),
      {} as never,
      {
        runHoldsPolledSpend: async () => false,
        refresh: async () => {},
        pollsSpend: () => false,
      } as never,
      {} as never,
      new WallTurnDao(em),
      kindRowsOf(),
      new CallContextDao(em),
      heldWorkOf(em),
    );
  }

  function heldWorkOf(em: EntityManager): HeldWorkService {
    return new HeldWorkService(
      kindRowsOf(),
      new RunDao(em),
      new NodeStateDao(em),
    );
  }

  /**
   * The executor, built for its node-state reading. `getNodeStates` reads the
   * collaborators it is given for real; every other one is never reached by it
   * and is an inert placeholder.
   */
  function teamExecutorOf(em: EntityManager): TeamExecutorService {
    const inert = {} as never;
    return new TeamExecutorService(
      em,
      new RunDao(em),
      inert, // pullRequests
      new ItemDao(em),
      inert, // messageSends
      new NodeStateDao(em),
      new CallContextDao(em),
      inert, // bus
      inert, // registry
      inert, // sessions
      inert, // approvals
      new AgentAdapterRegistry([]),
      inert, // callTokens
      inert, // callBroker
      inert, // skillHarvest
      inert, // mcpHarvest
      inert, // store
      inert, // runTeams
      inert, // teardown
      inert, // groups
      inert, // runtime
      inert, // partials
      inert, // attachments
      inert, // seqs
      { ensureIndexed: async () => undefined } as never, // calls
      inert, // wallWork
      new WallTurnDao(em),
      kindRowsOf(),
      inert, // memory
      inert, // knowledge
      inert, // projectScope
      inert, // overlays
      // The optional collaborators between `overlays` and `heldWork`.
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      heldWorkOf(em),
    );
  }

  /** The team statistics as the app builds them, over this database and the seeded library. */
  function teamStatsOf(em: EntityManager): TeamStatsService {
    const adapters = new AgentAdapterRegistry([new ClaudeAdapter({})]);
    const activityDao = new UsageActivityDao(em);
    const usageDao = new UsageEventDao(em);
    const versionDao = new TeamVersionDao(em);
    const changeLog = {
      entriesOf: () => Promise.resolve([]),
    } as unknown as TeamChangeLogService;
    return new TeamStatsService(
      em,
      activityDao,
      usageDao,
      adapters,
      new MetricLedgerDao(em),
      new GoalDao(em),
      new WallTurnDao(em),
      new MemberAssessmentDao(em),
      new TeamRecommendationDao(em),
      new RunDao(em),
      new TeamVersionsService(
        em,
        activityDao,
        usageDao,
        versionDao,
        adapters,
        new TeamStoreService({ teamsDir: libraryDir }),
        changeLog,
      ),
      versionDao,
      changeLog,
      new MemberCommitDao(em),
    );
  }

  function statsServiceOf(em: EntityManager): StatsService {
    return new StatsService(
      em,
      new UsageEventDao(em),
      new AgentAdapterRegistry([new ClaudeAdapter({})]),
      new ProjectRootsService(em),
      new RunDao(em),
      new UsageActivityDao(em),
      new UsageEventBus(),
      new LineBaselineDao(em),
      new MetricLedgerDao(em),
      new GoalDao(em),
    );
  }

  it('writes no stand row when no scenario is named', async () => {
    await seed([]);

    expect(await standRunIds()).toEqual([]);
  });

  describe('waiting-question', () => {
    it('writes a chat waiting on an answer that a boot can take back', async () => {
      await seed(['waiting-question']);

      const thread = await db.em.fork().findOneOrFail(Run, { id: THREAD });
      expect(thread).toMatchObject({ teamId: null, archivedAt: null });
      const snapshot = readPendingQuestion(thread.pendingQuestion);
      expect(snapshot).toMatchObject({
        kind: 'question',
        title: null,
        questions: [
          expect.objectContaining({
            question: 'Which fix should the login redirect take?',
          }),
          expect.objectContaining({
            question: 'Should the fix cover sign-in on paired devices too?',
          }),
        ],
      });

      const request = (await itemsOf(THREAD)).find(
        (item) => item.kind === 'approval_request',
      );
      const payload = JSON.parse(request?.payload ?? 'null') as {
        id: string;
        toolName: string;
        questions: { question: string }[];
      };
      expect(snapshot).toMatchObject({ requestId: payload.id });
      expect(payload.toolName).toBe('ask_user_question');
      expect(payload.questions).toHaveLength(2);
    });

    it('puts the thread on the manager roster, so a boot relays its question', async () => {
      await seed(['waiting-question']);

      const row = await db.em.fork().findOne(CommandCenterRosterEntry, {
        threadRunId: THREAD,
      });
      expect(row).toMatchObject({ managerRunId: MANAGER, leftAt: null });
    });

    it('writes the command center manager beside it, with no relay row of its own', async () => {
      await seed(['waiting-question']);

      const manager = await db.em.fork().findOneOrFail(Run, { id: MANAGER });
      expect(manager.commandCenter).toBe(true);
      const kinds = (await itemsOf(MANAGER)).map((item) => item.kind);
      expect(kinds).not.toContain('approval_request');
    });
  });

  describe('pinned-cards', () => {
    it('writes a recommendations card and a lessons card, one lesson pending, above a tail longer than a page', async () => {
      await seed(['pinned-cards']);
      const rows = await itemsOf(`${PREFIX}pinned-cards`);

      expect(rows.slice(1, 4).map((row) => row.kind)).toEqual([
        'recommendations',
        'lessons',
        'lesson_outcome',
      ]);
      expect(JSON.parse(rows[3]?.payload ?? 'null')).toMatchObject({
        proposalId: 'stand-lesson-keys',
        status: 'pending',
      });
      expect(rows.length).toBeGreaterThan(200);

      const card = JSON.parse(rows[1]?.payload ?? 'null') as {
        items: { id: string; target: string }[];
      };
      expect(card.items.map((item) => [item.id, item.target])).toEqual([
        ['R-1', 'repo'],
        ['K-1', 'knowledge'],
      ]);
      const parsed = parseRecommendationsPayload(card);
      expect(parsed.success ? [] : parsed.error.issues).toEqual([]);
      const run = await db.em.fork().findOne(Run, {
        id: `${PREFIX}pinned-cards`,
      });
      expect(run?.analysisSourceRunId).toBe(`${PREFIX}pinned-cards-source`);
    });
  });

  describe('question-above-page', () => {
    it('writes a two-question card a boot can take back, above a tail longer than a phone page', async () => {
      await seed(['question-above-page']);
      const runId = `${PREFIX}question-above-page`;
      const rows = await itemsOf(runId);
      const at = rows.findIndex((row) => row.kind === 'approval_request');
      const payload = JSON.parse(rows[at]?.payload ?? 'null') as {
        id: string;
        questions: unknown[];
      };

      expect(payload.questions).toHaveLength(2);
      expect(rows.length - at - 1).toBeGreaterThan(250);
      const run = await db.em.fork().findOneOrFail(Run, { id: runId });
      expect(readPendingQuestion(run.pendingQuestion)).toMatchObject({
        kind: 'question',
        requestId: payload.id,
      });
    });
  });

  describe('long-lists', () => {
    it('writes one thread holding lists longer than the panel shows at once', async () => {
      await seed(['long-lists']);
      const rows = await itemsOf(`${PREFIX}long-lists`);

      expect(rows.filter((row) => row.kind === 'milestone')).toHaveLength(40);
      const tasks = JSON.parse(
        rows.find((row) => row.kind === 'task_list')?.payload ?? 'null',
      ) as { tasks: { status: string }[] };
      expect(tasks.tasks).toHaveLength(35);
      expect(
        tasks.tasks.filter((task) => task.status === 'completed'),
      ).toHaveLength(28);
      const run = await db.em.fork().findOne(Run, {
        id: `${PREFIX}long-lists`,
      });
      expect(JSON.parse(run?.pullRequests ?? '[]')).toHaveLength(28);
    });
  });

  describe('crowded-threads', () => {
    it('writes fourteen threads waiting on an answer, each on its own card of one project, every other one a team run', async () => {
      await seed(['crowded-threads']);

      const runs = await db.em
        .fork()
        .find(
          Run,
          { id: { $like: `${PREFIX}crowded-%` } },
          { orderBy: { taskIdentifier: 'asc' } },
        );
      expect(runs).toHaveLength(14);
      expect(runs.every((run) => run.pendingQuestion !== null)).toBe(true);
      expect(new Set(runs.map((run) => run.projectId)).size).toBe(1);
      expect(runs.map((run) => run.taskIdentifier)).toEqual(
        Array.from({ length: 14 }, (_, index) => `GEN-${479 + index}`),
      );
      expect(runs.filter((run) => run.teamId !== null)).toHaveLength(7);
    });
  });

  describe('waiting-questions', () => {
    const QUESTIONS_THREAD = `${PREFIX}questions-thread`;
    const QUESTIONS_TEAM_RUN = `${PREFIX}questions-team-run`;

    const openCards = async (runId: string) =>
      (await itemsOf(runId))
        .filter((row) => row.kind === 'approval_request')
        .map((row) => {
          const payload = JSON.parse(row.payload) as {
            questions: { header: string | null }[];
          };
          return {
            memberId: row.memberId,
            headers: payload.questions.map((question) => question.header),
          };
        });

    it('leaves two question cards waiting in a chat and one for each of two team members, none answered', async () => {
      await seed(['waiting-questions']);

      expect(await openCards(QUESTIONS_THREAD)).toEqual([
        { memberId: null, headers: ['Tone', 'Audience'] },
        { memberId: null, headers: ['Version'] },
      ]);
      expect(await openCards(QUESTIONS_TEAM_RUN)).toEqual([
        { memberId: 'lead', headers: ['Scope'] },
        { memberId: 'reviewer', headers: ['Owner'] },
      ]);
      for (const runId of [QUESTIONS_THREAD, QUESTIONS_TEAM_RUN]) {
        expect((await itemsOf(runId)).map((row) => row.kind)).not.toContain(
          'approval_verdict',
        );
      }
      const team = await db.em
        .fork()
        .findOneOrFail(Run, { id: QUESTIONS_TEAM_RUN });
      expect(
        readTeamSnapshot(team.teamSnapshot)?.members.map(
          (member) => member.name,
        ),
      ).toEqual(['Lead', 'Reviewer']);
    });

    describe('the stub claude on the questions prompt', () => {
      const prompt = JSON.stringify({
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'text', text: 'stand:ask-questions' }],
        },
      });
      const answer = (requestId: string) =>
        JSON.stringify({
          type: 'control_response',
          response: {
            subtype: 'success',
            request_id: requestId,
            response: { behavior: 'allow', updatedInput: {} },
          },
        });
      const linesOf = (stdout: string) =>
        stdout
          .trim()
          .split('\n')
          .map(
            (line) =>
              JSON.parse(line) as {
                type: string;
                request_id?: string;
                request?: { subtype: string; tool_name: string };
              },
          );

      const asksOf = (printed: Line[]) =>
        printed
          .filter((line) => line.type === 'control_request')
          .map((line) => line.request_id);

      it('asks one question card at once, and the second only once ask-next exists', async () => {
        await seed(['waiting-questions']);
        const stub = join(userDataRoot, 'stand-cli', 'claude');

        const first = await heldRead(
          stub,
          `${prompt}\n`,
          (printed) => asksOf(printed).length >= 1,
          'the first question card',
        );
        const firstAsks = first.filter(
          (line) => line.type === 'control_request',
        );
        expect(firstAsks.map((line) => line.request_id)).toEqual([
          'stand-question-1',
        ]);
        expect(firstAsks[0]!.request).toMatchObject({
          subtype: 'can_use_tool',
          tool_name: 'AskUserQuestion',
        });

        mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
        writeFileSync(join(userDataRoot, 'working-threads', 'ask-next'), '');
        const both = await heldRead(
          stub,
          `${prompt}\n`,
          (printed) => asksOf(printed).length >= 2,
          'the second question card',
        );
        expect(asksOf(both)).toEqual(['stand-question-1', 'stand-question-2']);
      }, 20_000);

      it('finishes its turn once both cards are answered', async () => {
        await seed(['waiting-questions']);
        const stub = join(userDataRoot, 'stand-cli', 'claude');

        const answered = spawnSync(stub, STUB_ARGV, {
          input: [
            prompt,
            answer('stand-question-1'),
            answer('stand-question-2'),
          ].join('\n'),
          encoding: 'utf8',
          timeout: 20_000,
        });

        expect(answered.status).toBe(0);
        expect(linesOf(answered.stdout).at(-1)).toMatchObject({
          type: 'result',
        });
      });

      it('ends the member turn on a background command, then picks the call up again and reports once release and resume exist', async () => {
        await seed(['waiting-questions']);
        const stub = join(userDataRoot, 'stand-cli', 'claude');
        mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
        writeFileSync(join(userDataRoot, 'working-threads', 'release'), '');
        writeFileSync(join(userDataRoot, 'working-threads', 'resume'), '');
        const memberArgv = [
          '-p',
          '--output-format',
          'stream-json',
          '--verbose',
          '--input-format',
          'stream-json',
        ];
        const brief = JSON.stringify({
          type: 'user',
          message: {
            role: 'user',
            content: [
              {
                type: 'text',
                text: `${STAND_STUB_PROMPTS.backgroundTeamMember} Record the demo video.`,
              },
            ],
          },
        });

        const child = spawn(stub, memberArgv, {
          stdio: ['pipe', 'pipe', 'ignore'],
        });
        let stdout = '';
        const reported = new Promise<void>((resolve) => {
          child.stdout.on('data', (chunk: Buffer) => {
            stdout += chunk.toString('utf8');
            if (stdout.includes('"origin"')) {
              resolve();
            }
          });
        });
        child.stdin.write(`${brief}\n`);
        await reported;
        const exited = new Promise((resolve) => {
          child.once('exit', resolve);
        });
        child.kill('SIGTERM');
        await exited;

        const lines = stdout
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as Record<string, unknown>);
        expect(lines.filter((line) => line.type === 'result')).toHaveLength(2);
        expect(stdout).toContain('Video ready at out/v1.mp4');
        const ended = lines.findIndex((line) => line.type === 'result');
        expect(
          lines
            .slice(ended)
            .some((line) => line.subtype === 'task_notification'),
        ).toBe(true);
      }, 15_000);
    });
  });

  describe('project folders', () => {
    it('makes the folder of every seeded board project on disk, inside the profile', async () => {
      await seed(['board-states', 'command-center', 'crowded-threads']);
      const projects = await db.em
        .fork()
        .find(Project, { id: { $like: `${PREFIX}board-project-%` } });

      expect(projects.length).toBeGreaterThanOrEqual(6);
      for (const project of projects) {
        expect(
          statSync(project.folder, { throwIfNoEntry: false })?.isDirectory(),
          project.folder,
        ).toBe(true);
        expect(
          project.folder.startsWith(`${userDataRoot}/`),
          project.folder,
        ).toBe(true);
      }
    });
  });

  describe('board-states', () => {
    const BOARD = `${PREFIX}board-`;

    async function boardProjects(): Promise<Project[]> {
      return db.em.fork().find(Project, { id: { $like: `${BOARD}%` } });
    }

    async function boardCards(): Promise<Task[]> {
      return db.em
        .fork()
        .find(
          Task,
          { projectId: `${BOARD}project-states` },
          { orderBy: { number: 'asc' } },
        );
    }

    it('writes three projects: the cards one unarmed, the stopped one at the breaker trip value, the waiting one armed for 3 hours', async () => {
      await seed(['board-states']);
      const byName = new Map(
        (await boardProjects()).map((project): [string, Project] => [
          project.name,
          project,
        ]),
      );
      expect([...byName.keys()].sort()).toEqual([
        'Atlas (states)',
        'Atlas (stopped)',
        'Atlas (waits)',
      ]);
      expect(byName.get('Atlas (states)')).toMatchObject({
        taskKey: 'ATS',
        autopilotEnabled: false,
        teamSlug: LIBRARY_TEAM,
        description: expect.stringContaining('Payments service'),
      });
      expect(byName.get('Atlas (stopped)')).toMatchObject({
        description: null,
        teamSlug: null,
      });
      expect(byName.get('Atlas (stopped)')).toMatchObject({
        autopilotEnabled: true,
        autopilotFailureStreak: PROJECT_FAILURE_BREAKER_THRESHOLD,
      });
      const untilMs =
        byName.get('Atlas (waits)')?.autopilotLimitUntil?.getTime() ?? 0;
      expect(untilMs - Date.now()).toBeGreaterThan(179 * 60_000);
      expect(untilMs - Date.now()).toBeLessThanOrEqual(181 * 60_000);
    });

    it('puts one run card in each state, each linked to its run both ways, and cards nobody ran in the other columns', async () => {
      await seed(['board-states']);
      const em = db.em.fork();
      const cards = await boardCards();
      expect(
        cards.map((card) => [card.number, card.status, card.runId !== null]),
      ).toEqual([
        [1, 'in_progress', true],
        [2, 'in_review', true],
        [3, 'in_review', true],
        [4, 'failed', true],
        [5, 'todo', false],
        [6, 'todo', false],
        [7, 'backlog', false],
        [8, 'done', false],
        [9, 'done', false],
        [10, 'in_review', true],
      ]);
      for (const card of cards.filter((each) => each.runId !== null)) {
        const run = await em.findOneOrFail(Run, card.runId ?? '');
        expect(run.taskId).toBe(card.id);
        expect(run.taskIdentifier).toBe(`ATS-${card.number}`);
      }
    });

    it('holds the question card on its run, as the waiting-question scenario does', async () => {
      await seed(['board-states']);
      const run = await db.em.fork().findOneOrFail(Run, `${BOARD}question`);
      expect(readPendingQuestion(run.pendingQuestion)?.requestId).toBe(
        `${BOARD}question-request`,
      );
    });

    it('the review card carries its markdown report and when it was written', async () => {
      await seed(['board-states']);
      const review = (await boardCards())[1];
      expect(review?.report).toContain('## Result');
      expect(review?.reportedAt).toBeInstanceOf(Date);
    });

    it('the pull-request card names its pull request, and its outcome reads back from the run', async () => {
      await seed(['board-states']);
      const em = db.em.fork();
      const run = await em.findOneOrFail(Run, `${BOARD}pr`);
      expect(JSON.parse(run.pullRequests ?? 'null')).toEqual([
        expect.objectContaining({ owner: 'cli', repo: 'cli', number: 14294 }),
      ]);
      expect(
        readRunOutcomes(run.runOutcomes).get('cli/cli#14294'),
      ).toMatchObject({ acceptance: 'not_yet', draft: false, reviewRounds: 1 });
      expect(await em.count(Item, { runId: run.id, kind: 'run_outcome' })).toBe(
        1,
      );
    });

    it('the GitLab card names its self-hosted merge request, reported by the glab result', async () => {
      await seed(['board-states']);
      const em = db.em.fork();
      const run = await em.findOneOrFail(Run, `${BOARD}gitlab`);
      const pullRequests = JSON.parse(run.pullRequests ?? 'null') as {
        seq: number;
      }[];
      expect(pullRequests).toEqual([
        expect.objectContaining({
          owner: 'acme/platform',
          repo: 'web',
          number: 42,
          kind: 'gitlab',
          host: 'git.acme.dev',
          path: 'acme/platform/web',
        }),
      ]);
      const reporter = await em.findOneOrFail(Item, {
        runId: run.id,
        seq: pullRequests[0]?.seq,
      });
      expect(reporter.kind).toBe('tool_result');
      expect(JSON.stringify(reporter.payload)).toContain(
        '/-/merge_requests/42',
      );
    });

    it('the failed card is failed with a report, on a run that is failed too', async () => {
      await seed(['board-states']);
      const failed = (await boardCards())[3];
      expect(failed).toMatchObject({ status: 'failed' });
      expect(failed?.report).toContain('## Stopped');
      expect(
        (await db.em.fork().findOneOrFail(Run, `${BOARD}failed`)).status,
      ).toBe('failed');
    });

    it('replaces its projects and cards on a second seed rather than doubling them', async () => {
      await seed(['board-states']);
      const cardIds = (await boardCards()).map((card) => card.id);
      const projectIds = (await boardProjects())
        .map((project) => project.id)
        .sort();

      await seed(['board-states']);

      expect((await boardCards()).map((card) => card.id)).toEqual(cardIds);
      expect(
        (await boardProjects()).map((project) => project.id).sort(),
      ).toEqual(projectIds);
    });

    it('a seed that names no board scenario removes its projects and cards with the other stand rows', async () => {
      await seed(['board-states']);
      await seed(['waiting-question']);
      expect(await boardProjects()).toEqual([]);
      expect(await boardCards()).toEqual([]);
    });
  });

  describe('chat-cards', () => {
    const MIGRATE = `${PREFIX}cards-migrate`;
    const REDIRECT = `${PREFIX}cards-redirect`;
    const LINEAR = `${PREFIX}cards-linear`;
    const RELEASE = `${PREFIX}cards-release`;
    const METRICS = `${PREFIX}cards-metrics`;
    const BUTTONS = `${PREFIX}cards-buttons`;

    it('draws the metrics delta on one line, and paints red only the no cells of the comparison', async () => {
      await seed(['chat-cards']);
      const rows = await itemsOf(METRICS);
      const metrics = JSON.parse(
        rows.find((row) => row.kind === 'show_metrics')?.payload ?? 'null',
      ) as { metrics: { delta: string | null; note: string | null }[] };
      expect(metrics.metrics[0]?.delta).toBe('−100% vs last week');
      expect(metrics.metrics[0]?.note).toBeNull();

      const comparison = JSON.parse(
        rows.find((row) => row.kind === 'show_comparison')?.payload ?? 'null',
      ) as { criteria: { cells: { value: string; verdict: string }[] }[] };
      const red = comparison.criteria
        .flatMap((criterion) => criterion.cells)
        .filter((cell) => cell.verdict === 'bad')
        .map((cell) => cell.value);
      expect(red).toEqual(['no', 'no']);
    });

    it('writes one live button of every kind, the second with a label at the publish limit', async () => {
      await seed(['chat-cards']);
      const { live } = foldActions(await itemsOf(BUTTONS));

      expect(live.map((action) => action.spec.kind).sort()).toEqual([
        'command',
        'message',
        'message',
        'stop',
      ]);
      expect(Math.max(...live.map((action) => action.label.length))).toBe(
        ACTION_LABEL_MAX,
      );
    });

    it('writes the six chats the card pictures draw from, each settled, with the form, the screenshot and the verdicts they show', async () => {
      await seed(['chat-cards']);
      const runs = await db.em
        .fork()
        .find(Run, { id: { $like: `${PREFIX}%` } });
      expect(runs.map((run) => [run.id, run.status]).sort()).toEqual(
        [BUTTONS, LINEAR, METRICS, MIGRATE, REDIRECT, RELEASE].map((id) => [
          id,
          'completed',
        ]),
      );
      expect(runs.find((run) => run.id === MIGRATE)?.agentKind).toBe('codex');

      const kinds = async (runId: string): Promise<string[]> =>
        (await itemsOf(runId)).map((row) => row.kind);
      expect(await kinds(MIGRATE)).toEqual([
        'message',
        'task_list',
        'message',
        'approval_request',
      ]);
      expect(await kinds(REDIRECT)).toEqual([
        'message',
        'message',
        'approval_request',
        'approval_verdict',
        'approval_request',
        'approval_verdict',
        'message',
        'approval_request',
      ]);
      expect(await kinds(LINEAR)).toEqual([
        'message',
        'message',
        'approval_request',
      ]);
      expect(await kinds(METRICS)).toEqual([
        'message',
        'message',
        'show_chart',
        'show_metrics',
        'show_comparison',
        'turn_complete',
      ]);
      expect(await kinds(RELEASE)).toEqual([
        'message',
        'message',
        'show_ui',
        'tool_call',
        'tool_result',
        'tool_call',
        'tool_result',
        'recommendations',
        'recommendation_outcome',
        'message',
        'lessons',
        'lesson_outcome',
        'lesson_outcome',
      ]);

      const verdicts = (await itemsOf(REDIRECT))
        .filter((row) => row.kind === 'approval_verdict')
        .map(
          (row) => JSON.parse(row.payload) as { id: string; allow: boolean },
        );
      expect(verdicts).toEqual([
        { id: 'stand-card-redirect-migrate', allow: true },
        { id: 'stand-card-redirect-first', allow: false },
      ]);

      const surface = await db.em.fork().findOneOrFail(UiSurface, {
        runId: RELEASE,
        surfaceId: 'stand-release-form',
      });
      expect(surface.version).toBe(1);
      expect(surface.title).toBe('Release settings');
      const drawn = JSON.parse(surface.snapshot) as {
        components: { id: string }[];
      };
      expect(drawn.components.map((component) => component.id)).toEqual(
        expect.arrayContaining(['version', 'channel', 'cut', 'dry']),
      );

      const shot = join(
        userDataRoot,
        'attachments',
        RELEASE,
        'stand-sign-in.png',
      );
      expect(existsSync(shot)).toBe(true);
      const result = (await itemsOf(RELEASE)).find(
        (row) =>
          row.kind === 'tool_result' &&
          row.payload.includes('Saved screenshot'),
      );
      expect(result?.payload).toContain(`Saved screenshot: ${shot}`);
    });
  });

  describe('relay-thread', () => {
    const RELAY_RUN_ID = 'seed-fixture-stand-relay-thread';

    it('writes a run whose three passes end cancelled, failed and completed at run level', async () => {
      await seed(['relay-thread']);
      const run = await db.em.fork().findOneOrFail(Run, RELAY_RUN_ID);
      expect(readTeamSnapshot(run.teamSnapshot)).not.toHaveProperty('mode');
      const rows = await itemsOf(RELAY_RUN_ID);
      const endings = rows
        .filter((row) => row.kind === 'turn_complete' && row.memberId === null)
        .map(
          (row) =>
            (JSON.parse(row.payload) as { stopReason: string }).stopReason,
        );
      expect(endings).toEqual([
        'team_cancelled',
        'team_failed',
        'team_completed',
      ]);
    });

    it("follows the reviewer's milestone with its question sequence", async () => {
      await seed(['relay-thread']);
      const rows = await itemsOf(RELAY_RUN_ID);
      const milestone = rows.findIndex(
        (row) => row.kind === 'milestone' && row.memberId === 'reviewer',
      );
      const next = rows.slice(milestone + 1, milestone + 5);
      expect(next.map((row) => [row.kind, row.memberId])).toEqual([
        ['tool_call', 'reviewer'],
        ['approval_request', 'reviewer'],
        ['approval_verdict', 'reviewer'],
        ['tool_result', 'reviewer'],
      ]);
    });

    it("puts the reviewer's milestone and question inside its last turn, and ends every member turn on a row carrying usage", async () => {
      await seed(['relay-thread']);
      const rows = await itemsOf(RELAY_RUN_ID);
      const milestone = rows.findIndex(
        (row) => row.kind === 'milestone' && row.memberId === 'reviewer',
      );
      const reviewerBefore = rows
        .slice(0, milestone)
        .reverse()
        .find((row) => row.memberId === 'reviewer' && row.kind !== 'status');
      expect(reviewerBefore?.kind).toBe('tool_result');
      const ends = rows
        .filter(
          (row) =>
            row.memberId !== null &&
            ['turn_complete', 'turn_cancelled', 'error'].includes(row.kind),
        )
        .map((row) => ({
          member: row.memberId,
          kind: row.kind,
          usage: (JSON.parse(row.payload) as { usage?: { costUsd?: number } })
            .usage,
        }));
      expect(ends.map(({ member, kind }) => [member, kind])).toEqual([
        ['lead', 'turn_cancelled'],
        ['lead', 'turn_complete'],
        ['reviewer', 'error'],
        ['reviewer', 'turn_complete'],
      ]);
      expect(
        ends.every(({ usage }) => typeof usage?.costUsd === 'number'),
      ).toBe(true);
    });

    it("writes a second relay run whose reviewer's open turn ends on its unanswered question", async () => {
      await seed(['relay-thread']);
      const rows = await itemsOf('seed-fixture-stand-relay-question');
      expect(rows.map((row) => [row.kind, row.memberId])).toEqual([
        ['message', null],
        ['status', 'reviewer'],
        ['message', 'reviewer'],
        ['tool_call', 'reviewer'],
        ['tool_result', 'reviewer'],
        ['milestone', 'reviewer'],
        ['tool_call', 'reviewer'],
        ['approval_request', 'reviewer'],
      ]);
    });
  });

  describe('rich-thread', () => {
    const payloadsOf = (rows: Item[], kind: string) =>
      rows
        .filter((row) => row.kind === kind)
        .map((row) => JSON.parse(row.payload) as Record<string, unknown>);

    it('writes one settled team thread holding every item kind the transcript draws', async () => {
      await seed(['rich-thread']);
      const run = await db.em.fork().findOneOrFail(Run, RICH_THREAD_RUN_ID);
      expect(run.status).toBe('completed');
      const kinds = new Set(
        (await itemsOf(RICH_THREAD_RUN_ID)).map((row) => row.kind),
      );
      const undrawn = ['report_findings'];
      expect(
        ItemKindSchema.options.filter(
          (kind) => !kinds.has(kind) && !undrawn.includes(kind),
        ),
      ).toEqual([]);
    });

    it('settles every recommendations card it writes outside an analysis chat, so none waits on an Apply the daemon refuses there', async () => {
      await seed(['rich-thread', 'chat-cards']);
      for (const runId of [RICH_THREAD_RUN_ID, `${PREFIX}cards-release`]) {
        const rows = await itemsOf(runId);
        const card = rows.find((row) => row.kind === 'recommendations');
        const applied = payloadsOf(rows, 'message').flatMap((payload) => {
          const apply = payload.apply as { cardSeq: number } | undefined;
          return apply === undefined ? [] : [apply.cardSeq];
        });
        expect(card).toBeDefined();
        expect(applied).toEqual([card?.seq]);
      }
    });

    it("follows the lead's milestone with claude's own question sequence, ids matching", async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(RICH_THREAD_RUN_ID);
      const milestone = rows.findIndex(
        (row) =>
          row.kind === 'milestone' &&
          (JSON.parse(row.payload) as { text: string }).text ===
            'The plan is approved; building starts.',
      );
      const next = rows.slice(milestone + 1, milestone + 5);
      expect(next.map((row) => row.kind)).toEqual([
        'tool_call',
        'approval_request',
        'approval_verdict',
        'tool_result',
      ]);
      const [call, card, verdict, result] = next.map(
        (row) => JSON.parse(row.payload) as Record<string, unknown>,
      );
      expect(call?.name).toBe('AskUserQuestion');
      expect(card?.toolName).toBe('AskUserQuestion');
      expect((card?.questions as unknown[]).length).toBeGreaterThan(0);
      expect(verdict?.id).toBe(card?.id);
      expect(result?.id).toBe(call?.id);
    });

    it("holds a sub-agent's rows inside the builder's call", async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(RICH_THREAD_RUN_ID);
      const inside = rows
        .map((row) => ({
          row,
          payload: JSON.parse(row.payload) as Record<string, unknown>,
        }))
        .filter(
          ({ row, payload }) =>
            row.memberId === 'builder' &&
            payload.callId === 'call-1' &&
            (payload.parentToolUseId === 'rich-builder-explore' ||
              payload.id === 'rich-builder-explore'),
        );
      expect(inside.map(({ row }) => row.kind)).toEqual(
        expect.arrayContaining([
          'tool_call',
          'subagent_info',
          'message',
          'tool_result',
        ]),
      );
    });

    it('writes call-3 as a whole conversation, with at least three assistant messages', async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(RICH_THREAD_RUN_ID);
      const call3Messages = rows.filter(
        (row) =>
          row.kind === 'message' &&
          row.role === 'assistant' &&
          (JSON.parse(row.payload) as { callId?: string }).callId === 'call-3',
      );
      expect(call3Messages.length).toBeGreaterThanOrEqual(3);
    });

    it('draws the question cards answered and declined, and the page card with the key that opens it', async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(RICH_THREAD_RUN_ID);
      const questions = payloadsOf(rows, 'approval_request').filter((request) =>
        Array.isArray(request.questions),
      );
      expect(questions.map((request) => request.id)).toEqual([
        'rich-question',
        'rich-question-declined',
        'rich-ask-card',
      ]);
      const verdicts = new Map(
        payloadsOf(rows, 'approval_verdict').map((verdict) => [
          verdict.id,
          verdict.allow,
        ]),
      );
      expect(verdicts.get('rich-question')).toBe(true);
      expect(verdicts.get('rich-question-declined')).toBe(false);

      const page = payloadsOf(rows, 'show_artifact')[0];
      const meta = JSON.parse(
        readFileSync(
          join(
            userDataRoot,
            'artifacts',
            RICH_THREAD_RUN_ID,
            'rich-release-plan',
            'meta.json',
          ),
          'utf8',
        ),
      ) as { key: string };
      expect(page?.key).toBe(meta.key);
    });

    it('draws each card in its settled states: allowed, denied and unanswerable approvals, a failed tool, a failed and a finished call', async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(RICH_THREAD_RUN_ID);
      expect(
        payloadsOf(rows, 'approval_verdict').map((verdict) => verdict.allow),
      ).toEqual(expect.arrayContaining([true, false]));
      expect(payloadsOf(rows, 'unanswerable')).toHaveLength(1);
      expect(
        payloadsOf(rows, 'tool_result').some(
          (result) => result.isError === true,
        ),
      ).toBe(true);
      expect(
        payloadsOf(rows, 'call_result')
          .map((result) => result.status)
          .sort(),
      ).toEqual(['error', 'ok', 'ok']);
      expect(
        payloadsOf(rows, 'status')
          .filter((status) => status.nodeId === 'lead')
          .map((status) => status.status),
      ).toEqual(expect.arrayContaining(['failed', 'cancelled', 'completed']));
      expect(
        payloadsOf(rows, 'system').map((system) => system.severity ?? null),
      ).toEqual(expect.arrayContaining(['info', 'warning']));
    });

    it("ends the root flow with a member's lone note, a late result row in its open turn, a wake row and a marked late result row", async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(RICH_THREAD_RUN_ID);
      const at = rows.findIndex(
        (row) =>
          row.kind === 'message' &&
          (JSON.parse(row.payload) as { text?: string }).text ===
            'Please check the build',
      );
      expect(rows[at - 1]?.kind).toBe('status');
      const appended = rows.slice(at);
      expect(
        appended.map((row) => [row.kind, row.memberId, row.inCall]),
      ).toEqual([
        ['message', null, ''],
        ['system', 'builder', ''],
        ['message', null, ''],
        ['message', 'builder', ''],
        ['system', 'builder', ''],
        ['message', 'builder', ''],
        ['message', null, ''],
        ['system', 'builder', ''],
        ['system', 'builder', ''],
      ]);
      const payloads = appended.map(
        (row) => JSON.parse(row.payload) as Record<string, unknown>,
      );
      const late = {
        severity: 'info',
        message:
          'geniro.call_agent finished after the script stopped waiting — its result (1 KB) went to the agent.',
        woke: false,
      };
      expect(payloads[1]).toEqual({
        origin: 'cli',
        message: 'Build cache warmed in the background.',
      });
      expect(payloads[4]).toEqual(late);
      expect(payloads[7]).toMatchObject({
        wake: [{ callId: 'call-1', reason: 'finished' }],
      });
      expect(payloads[8]).toEqual({
        ...late,
        woke: true,
        lateResult: true,
        lateResultTools: ['call_agent'],
      });
      const times = rows.map((row) => new Date(row.createdAt).getTime());
      const lastBefore = times[at - 1] ?? 0;
      expect(times.slice(at).every((time) => time > lastBefore)).toBe(true);
      expect(
        times
          .slice(at)
          .every(
            (time, index, all) => index === 0 || time >= (all[index - 1] ?? 0),
          ),
      ).toBe(true);
    });

    it('stores the pasted picture and the published page under the run, so both open', async () => {
      await seed(['rich-thread']);
      const user = payloadsOf(
        await itemsOf(RICH_THREAD_RUN_ID),
        'message',
      )[0] as {
        images: { id: string }[];
      };
      const attachments = join(userDataRoot, 'attachments', RICH_THREAD_RUN_ID);
      expect(existsSync(join(attachments, user.images[0]?.id ?? ''))).toBe(
        true,
      );
      const page = join(
        userDataRoot,
        'artifacts',
        RICH_THREAD_RUN_ID,
        'rich-release-plan',
      );
      expect(existsSync(join(page, 'v1.html'))).toBe(true);
      expect(
        (
          JSON.parse(readFileSync(join(page, 'meta.json'), 'utf8')) as {
            version: number;
          }
        ).version,
      ).toBe(1);
    });

    it('replaces the thread on a second seed, and a seed without it removes its rows and its files', async () => {
      await seed(['rich-thread']);
      const first = (await itemsOf(RICH_THREAD_RUN_ID)).length;
      await seed(['rich-thread']);
      expect(await itemsOf(RICH_THREAD_RUN_ID)).toHaveLength(first);
      await seed(['long-transcript']);
      expect(await db.em.fork().count(Run, { id: RICH_THREAD_RUN_ID })).toBe(0);
      expect(await itemsOf(RICH_THREAD_RUN_ID)).toHaveLength(0);
      for (const store of ['attachments', 'artifacts']) {
        expect(existsSync(join(userDataRoot, store, RICH_THREAD_RUN_ID))).toBe(
          false,
        );
      }
    });
  });

  describe('changes-by-pr', () => {
    it('writes a thread on a git folder with pull requests and a merge request, and an archived one whose folder is gone', async () => {
      await seed(['changes-by-pr']);
      const runs = await db.em.fork().find(Run, {
        id: { $in: [`${PREFIX}changes-by-pr`, `${PREFIX}changes-gone-folder`] },
      });
      const live = runs.find((run) => run.id.endsWith('changes-by-pr'))!;
      const gone = runs.find((run) => run.id.endsWith('changes-gone-folder'))!;

      expect(existsSync(join(live.cwd!, '.git'))).toBe(true);
      expect(live.startSha).toMatch(/^[0-9a-f]{40}$/);
      expect(
        (JSON.parse(live.pullRequests!) as { url: string }[]).map(
          (row) => row.url,
        ),
      ).toEqual([
        'https://github.com/geniro-io/geniro-app/pull/1014',
        'https://github.com/geniro-io/geniro-app/pull/1015',
        'https://git.acme.dev/acme/platform/web/-/merge_requests/42',
      ]);
      expect(live.archivedAt).toBeNull();
      expect(gone.archivedAt).not.toBeNull();
      expect(existsSync(gone.cwd!)).toBe(false);
    });
  });

  describe('artifact-looks', () => {
    it('publishes one content in three looks, the journal again as a prototype and three component pages, each on disk with its kind and format', async () => {
      await seed(['artifact-looks']);
      const rows = (await itemsOf(ARTIFACT_LOOKS_RUN_ID))
        .filter((row) => row.kind === 'show_artifact')
        .map(
          (row) =>
            JSON.parse(row.payload) as { artifactId: string; kind: string },
        );
      expect(rows.map((row) => [row.artifactId, row.kind])).toEqual([
        ['looks-journal', 'report'],
        ['looks-neon', 'report'],
        ['looks-tailwind', 'report'],
        ['looks-prototype', 'prototype'],
        ['components-catalog', 'report'],
        ['components-empty', 'report'],
        ['components-release', 'acceptance'],
      ]);
      for (const row of rows) {
        const page = join(
          userDataRoot,
          'artifacts',
          ARTIFACT_LOOKS_RUN_ID,
          row.artifactId,
        );
        const html = readFileSync(join(page, 'v1.html'), 'utf8');
        expect(html).toContain('<body');
        const meta = JSON.parse(
          readFileSync(join(page, 'meta.json'), 'utf8'),
        ) as { formatFrom?: number };
        expect(meta).toMatchObject({ version: 1, kind: row.kind });
        const components = row.artifactId.startsWith('components-');
        expect(meta.formatFrom).toBe(components ? 1 : undefined);
        if (components) {
          expect(checkArtifactMarkup(html).warnings, row.artifactId).toEqual(
            [],
          );
        }
      }
    });
  });

  describe('file-links', () => {
    it('links a file of every kind from its own folder, a missing one and one outside it', async () => {
      await seed(['file-links']);
      const folder = join(userDataRoot, 'stand-folders', 'file-links');
      const reply = (await itemsOf(fixtureId('stand-board-files')))
        .filter((row) => row.kind === 'message')
        .map((row) => (JSON.parse(row.payload) as { text: string }).text)
        .at(-1);

      for (const name of [
        'src/gateway-client.ts',
        'config/retry.json',
        'logs/test-run.log',
        'assets/sign-in.png',
        'assets/demo.mp4',
        '.env',
      ]) {
        expect(existsSync(join(folder, name))).toBe(true);
        expect(reply).toContain(join(folder, name));
      }
      expect(reply).toContain(`](<${join(folder, 'release report.md')}>)`);
      expect(reply).toContain(`](open:${join(folder, 'logs/trace.log')})`);
      expect(reply).toContain(`](reveal:${join(folder, 'release report.md')})`);
      expect(statSync(join(folder, 'logs/trace.log')).size).toBeGreaterThan(
        MAX_FILE_VIEW_BYTES,
      );
      expect(existsSync(join(folder, 'notes/removed.md'))).toBe(false);
      expect(reply).toContain('](open:/etc/shells)');
    });

    it('adds a chat of long labels, files with no extension and blanked addresses, and one whose preview holds links', async () => {
      await seed(['file-links']);
      const folder = join(userDataRoot, 'stand-folders', 'file-links');
      const lastReply = async (id: string): Promise<string | undefined> =>
        (await itemsOf(fixtureId(id)))
          .filter((row) => row.kind === 'message')
          .map((row) => (JSON.parse(row.payload) as { text: string }).text)
          .at(-1);

      const labels = await lastReply('stand-board-link-text');
      expect(existsSync(join(folder, 'bin/deploy'))).toBe(true);
      expect(statSync(join(folder, 'build')).isDirectory()).toBe(true);
      expect(labels).toContain(`](${join(folder, 'bin/deploy')})`);
      expect(labels).toContain(`](${join(folder, 'build')})`);
      expect(labels).toContain('](/etc/shells)');
      expect(labels).toContain('](javascript:alert(1))');
      expect(labels).toContain('](open://example.host/x)');

      const preview = await lastReply('stand-board-link-preview');
      expect(preview).toContain('[Release report](');
      expect(preview).toContain('```bash');
    });
  });

  describe('inbox-cards', () => {
    /** Each page the run's `show_artifact` rows name is on disk, with the kind its row and its meta.json give. */
    async function expectPages(
      runId: string,
      expected: [string, string][],
    ): Promise<void> {
      const rows = (await itemsOf(runId))
        .filter((row) => row.kind === 'show_artifact')
        .map(
          (row) =>
            JSON.parse(row.payload) as { artifactId: string; kind: string },
        );
      expect(rows.map((row) => [row.artifactId, row.kind])).toEqual(expected);
      for (const row of rows) {
        const page = join(userDataRoot, 'artifacts', runId, row.artifactId);
        expect(existsSync(join(page, 'v1.html'))).toBe(true);
        expect(
          JSON.parse(readFileSync(join(page, 'meta.json'), 'utf8')),
        ).toMatchObject({ version: 1, kind: row.kind });
      }
    }

    it('writes the four Inbox states: a decision, a finish with no action, a question and a failure', async () => {
      await seed(['inbox-cards']);
      const runs = db.em.fork();
      const decision = await runs.findOneOrFail(Run, INBOX_CARDS_RUN_ID);
      expect(decision.status).toBe('completed');
      expect(JSON.parse(decision.threadOutcome ?? 'null')).toMatchObject({
        kind: 'success',
        summary: 'PR #412 is ready to merge; checks are green.',
        needsYou: 'Decide whether to add the ship label to PR #412.',
        mainPage: 'billing-acceptance',
      });
      const finished = await runs.findOneOrFail(Run, `${PREFIX}inbox-finished`);
      expect(JSON.parse(finished.threadOutcome ?? 'null')).toMatchObject({
        needsYou: '',
      });
      const question = await runs.findOneOrFail(
        Run,
        INBOX_QUESTION_PAGES_RUN_ID,
      );
      expect(readPendingQuestion(question.pendingQuestion)).toMatchObject({
        kind: 'question',
        questions: [{ options: [{}, {}, {}] }],
      });
      const failed = await runs.findOneOrFail(Run, `${PREFIX}inbox-failed`);
      expect(failed.status).toBe('failed');
    });

    it('writes a team thread whose marked answer stands after a stage turn, and a chat whose answer stands before a monitor line', async () => {
      await seed(['inbox-cards']);
      const marked = `${PREFIX}inbox-marked`;
      const unmarked = `${PREFIX}inbox-unmarked`;
      const em = db.em.fork();
      const answers = await new ThreadAnswerService(
        em,
        new ItemDao(em),
      ).answersOf([marked, unmarked]);

      const long = answers.get(marked)!;
      expect(long).toMatchObject({ marked: true, later: null });
      expect(long.text.length).toBeGreaterThan(3_000);
      expect(long.text).toContain('| March | 1,297 |');
      expect(long.text).toContain('](https://example.com/');
      expect(answers.get(unmarked)).toMatchObject({
        marked: false,
        later: null,
      });
      expect(answers.get(unmarked)?.text).toContain('ran overnight');
      const watched = await em.findOneOrFail(Run, unmarked);
      expect(
        await new ThreadAnswerService(em, new ItemDao(em)).newsTurnAfter(
          new Map([[unmarked, JSON.parse(watched.threadOutcome!).seq]]),
        ),
      ).toEqual(new Map());
      const run = await em.findOneOrFail(Run, marked);
      expect(run.teamId).not.toBeNull();
      expect(JSON.parse(run.threadOutcome ?? 'null')).toMatchObject({
        needsYou: 'Decide whether to backfill the March export.',
      });
      expect(
        await new ThreadAnswerService(em, new ItemDao(em)).newsTurnAfter(
          new Map([[marked, JSON.parse(run.threadOutcome!).seq]]),
        ),
      ).toEqual(new Map());
    });

    it('publishes the plan and acceptance pages under the decision run, each with its kind on disk', async () => {
      await seed(['inbox-cards']);
      await expectPages(INBOX_CARDS_RUN_ID, [
        ['billing-plan', 'plan'],
        ['billing-acceptance', 'acceptance'],
      ]);
    });

    it('publishes a two-page decision thread with no main page, each page under its own kind', async () => {
      await seed(['inbox-cards']);
      const run = await db.em.fork().findOneOrFail(Run, INBOX_TWO_PAGES_RUN_ID);
      const outcome = JSON.parse(run.threadOutcome ?? 'null');
      expect(outcome).toMatchObject({
        kind: 'success',
        needsYou:
          'Decide whether the nightly report should go to the whole team.',
      });
      expect(outcome).not.toHaveProperty('mainPage');
      await expectPages(INBOX_TWO_PAGES_RUN_ID, [
        ['nightly-report', 'report'],
        ['nightly-comparison', 'comparison'],
      ]);
    });

    it('writes a finished thread stored before its agent said what it needed, with no needs-you key anywhere', async () => {
      await seed(['inbox-cards']);
      const run = await db.em
        .fork()
        .findOneOrFail(Run, `${PREFIX}inbox-legacy-finished`);
      const outcome = JSON.parse(run.threadOutcome ?? 'null');
      expect(outcome).toMatchObject({
        kind: 'success',
        summary: 'Vendor contacts updated from the March sheet.',
      });
      expect(outcome).not.toHaveProperty('needsYou');
      const outcomeRow = (await itemsOf(run.id)).find(
        (row) => row.kind === 'thread_outcome',
      );
      expect(JSON.parse(outcomeRow?.payload ?? 'null')).not.toHaveProperty(
        'needsYou',
      );
    });

    it('writes a finished thread with one report page and nothing for the user', async () => {
      await seed(['inbox-cards']);
      const run = await db.em.fork().findOneOrFail(Run, INBOX_ONE_PAGE_RUN_ID);
      expect(JSON.parse(run.threadOutcome ?? 'null')).toMatchObject({
        needsYou: '',
      });
      await expectPages(INBOX_ONE_PAGE_RUN_ID, [['invoice-report', 'report']]);
    });

    it("attaches two of the format thread's own pages to its question card, each published under its kind", async () => {
      await seed(['inbox-cards']);
      const card = (await itemsOf(INBOX_QUESTION_PAGES_RUN_ID)).find(
        (row) => row.kind === 'approval_request',
      );
      expect(JSON.parse(card?.payload ?? 'null')).toMatchObject({
        toolName: 'ask_user_question',
        attachments: [
          { kind: 'artifact', artifactId: 'export-format-samples', version: 1 },
          { kind: 'artifact', artifactId: 'export-format-sizes', version: 1 },
        ],
      });
      await expectPages(INBOX_QUESTION_PAGES_RUN_ID, [
        ['export-format-samples', 'comparison'],
        ['export-format-sizes', 'report'],
      ]);
    });

    it('writes a second waiting question beside the first, with its own options', async () => {
      await seed(['inbox-cards']);
      const timeZone = await db.em
        .fork()
        .findOneOrFail(Run, `${PREFIX}inbox-timezone`);
      expect(readPendingQuestion(timeZone.pendingQuestion)).toMatchObject({
        kind: 'question',
        questions: [{ options: [{ label: 'UTC' }, { label: 'Asia/Almaty' }] }],
      });
    });

    it('replaces the threads on a second seed, and a seed without them removes their rows and files', async () => {
      await seed(['inbox-cards']);
      const first = (await itemsOf(INBOX_CARDS_RUN_ID)).length;
      await seed(['inbox-cards']);
      expect(await itemsOf(INBOX_CARDS_RUN_ID)).toHaveLength(first);
      await seed(['long-transcript']);
      expect(await db.em.fork().count(Run, { id: INBOX_CARDS_RUN_ID })).toBe(0);
      expect(
        await db.em.fork().count(Run, { id: INBOX_TWO_PAGES_RUN_ID }),
      ).toBe(0);
      expect(await db.em.fork().count(Run, { id: INBOX_ONE_PAGE_RUN_ID })).toBe(
        0,
      );
      expect(
        (await standRunIds()).filter((id) => id.includes('inbox')),
      ).toEqual([]);
      expect(
        existsSync(join(userDataRoot, 'artifacts', INBOX_CARDS_RUN_ID)),
      ).toBe(false);
      for (const runId of [
        INBOX_TWO_PAGES_RUN_ID,
        INBOX_ONE_PAGE_RUN_ID,
        INBOX_QUESTION_PAGES_RUN_ID,
      ]) {
        expect(await db.em.fork().count(Run, { id: runId })).toBe(0);
        expect(existsSync(join(userDataRoot, 'artifacts', runId))).toBe(false);
      }
    });
  });

  describe('answered cards', () => {
    const payloadsOf = (rows: Item[], kind: string) =>
      rows
        .filter((row) => row.kind === kind)
        .map((row) => ({
          row,
          payload: JSON.parse(row.payload) as Record<string, unknown>,
        }));

    it('writes a second thread beside the rich thread, titled for its answered cards', async () => {
      await seed(['rich-thread']);
      const run = await db.em.fork().findOneOrFail(Run, ANSWERED_CARDS_RUN_ID);
      expect(run.title).toBe(ANSWERED_CARDS_TITLE);
      expect(run.status).toBe('completed');
    });

    it('answers every approval request with exactly one verdict written after it', async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(ANSWERED_CARDS_RUN_ID);
      const requests = payloadsOf(rows, 'approval_request');
      const verdicts = payloadsOf(rows, 'approval_verdict');
      expect(requests.length).toBeGreaterThan(0);
      expect(verdicts).toHaveLength(requests.length);
      for (const { row, payload } of requests) {
        const answers = verdicts.filter(
          (entry) => entry.payload.id === payload.id,
        );
        expect(answers, String(payload.id)).toHaveLength(1);
        expect(answers[0]?.row.seq).toBeGreaterThan(row.seq);
      }
    });

    it('approves and declines every tool that draws a card', async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(ANSWERED_CARDS_RUN_ID);
      const allowOf = new Map(
        payloadsOf(rows, 'approval_verdict').map(({ payload }) => [
          payload.id,
          payload.allow,
        ]),
      );
      const seenByTool = new Map<string, Set<unknown>>();
      for (const { payload } of payloadsOf(rows, 'approval_request')) {
        const tool = String(payload.toolName);
        const seen = seenByTool.get(tool) ?? new Set<unknown>();
        seen.add(allowOf.get(payload.id));
        seenByTool.set(tool, seen);
      }
      expect([...seenByTool.keys()].sort()).toEqual(
        [
          'Bash',
          'ask_user_question',
          'browser_host',
          'delete_team',
          'message_thread',
          'propose_plan',
          'propose_team',
          'run_team',
          'save_plugin',
          'save_project',
          'save_project_instructions',
          'save_settings',
        ].sort(),
      );
      for (const [tool, seen] of seenByTool) {
        expect([...seen].sort(), tool).toEqual([false, true]);
      }
    });

    it('ends the pressed button with an outcome that names its own row', async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(ANSWERED_CARDS_RUN_ID);
      const [action] = payloadsOf(rows, 'action');
      const [outcome] = payloadsOf(rows, 'action_outcome');
      expect(outcome?.payload.actionSeq).toBe(action?.row.seq);
    });

    it('keeps the answered cards synthetic: no home folder but the demo one', async () => {
      await seed(['rich-thread']);
      const rows = await itemsOf(ANSWERED_CARDS_RUN_ID);
      const text = rows.map((row) => row.payload).join('\n');
      expect(text).not.toMatch(/\/Users\/(?!demo\/)/);
      expect(answeredCardItems().length).toBe(rows.length);
    });

    it('replaces its rows on a second seed rather than doubling them', async () => {
      await seed(['rich-thread']);
      const first = (await itemsOf(ANSWERED_CARDS_RUN_ID)).length;
      await seed(['rich-thread']);
      expect(await itemsOf(ANSWERED_CARDS_RUN_ID)).toHaveLength(first);
      expect(await db.em.fork().count(Run, { id: ANSWERED_CARDS_RUN_ID })).toBe(
        1,
      );
    });

    it('is removed by a seed that names no rich thread', async () => {
      await seed(['rich-thread']);
      await seed([]);
      expect(await db.em.fork().count(Run, { id: ANSWERED_CARDS_RUN_ID })).toBe(
        0,
      );
      expect(await itemsOf(ANSWERED_CARDS_RUN_ID)).toHaveLength(0);
    });
  });

  describe('long-transcript', () => {
    it('writes several hundred rows, long replies among them, ending on a short reply', async () => {
      await seed(['long-transcript']);

      const rows = await itemsOf(LONG);
      expect(rows.length).toBeGreaterThanOrEqual(400);
      expect(new Set(rows.map((row) => row.kind))).toEqual(
        new Set(['message', 'tool_call', 'tool_result', 'turn_complete']),
      );
      const messages = rows.filter((row) => row.kind === 'message');
      expect(
        Math.max(...messages.map((row) => textOf(row).length)),
      ).toBeGreaterThan(1000);
      const last = messages.at(-1);
      expect(last?.role).toBe('assistant');
      expect(textOf(last as Item).length).toBeLessThan(200);
    });
  });

  describe('large-team-transcript', () => {
    const LARGE = `${PREFIX}large-team-transcript`;

    it('writes a team run of about 20 000 rows, each tool call naming a worktree of its repository, with large results', async () => {
      await seed(['large-team-transcript']);

      const rows = await itemsOf(LARGE);
      expect(rows.length).toBeGreaterThanOrEqual(20_000);
      const calls = rows.filter((row) => row.kind === 'tool_call');
      expect(calls.length).toBeGreaterThanOrEqual(8_000);
      expect(
        calls.every((row) => row.payload.includes('/.claude/worktrees/')),
      ).toBe(true);
      const results = rows.filter((row) => row.kind === 'tool_result');
      expect(
        Math.min(...results.map((row) => row.payload.length)),
      ).toBeGreaterThan(1_000);
      const run = await db.em.fork().findOneOrFail(Run, { id: LARGE });
      expect(run.teamId).toBe('stand-large-team');
    }, 120_000);
  });

  describe('busy-team-thread', () => {
    it('writes a team run whose five calls hold the rows a long real thread does', async () => {
      await seed(['busy-team-thread']);

      const rows = await itemsOf(`${PREFIX}busy-team-thread`);
      expect(
        BUSY_TEAM_CALL_ROWS.map(
          (_, n) =>
            rows.filter((row) => row.inCall === `busy-call-${n}`).length,
        ),
      ).toEqual([...BUSY_TEAM_CALL_ROWS]);
      expect(
        rows
          .filter((row) => row.kind === 'call_started')
          .map((row) => row.memberId),
      ).toEqual(['lead', 'lead', 'lead', 'lead', 'lead']);
      const run = await db.em
        .fork()
        .findOneOrFail(Run, { id: `${PREFIX}busy-team-thread` });
      expect(run.teamId).toBe('stand-busy-team');
    });
  });

  describe('pool-big-figures', () => {
    const POOL_RUN = fixtureId(POOL_FIGURES_THREAD);
    const bodyOf = (row: Item): Record<string, unknown> =>
      JSON.parse(row.payload) as Record<string, unknown>;

    it('writes a team whose three pool members each have three seats', async () => {
      await seed(['pool-big-figures']);

      const run = await db.em.fork().findOneOrFail(Run, { id: POOL_RUN });
      expect(
        readTeamSnapshot(run.teamSnapshot)?.members.map((member) => [
          member.id,
          1 + (member.pool?.length ?? 0),
        ]),
      ).toEqual([
        ['lead', 1],
        ['builder', 3],
        ['reviewer', 3],
        ['tester', 3],
      ]);
    });

    it('writes one call per entry, each on its own seat and with the clock it names', async () => {
      await seed(['pool-big-figures']);

      const rows = await itemsOf(POOL_RUN);
      expect(
        rows
          .filter((row) => row.kind === 'call_started')
          .map((row) => [bodyOf(row).calleeNodeId, bodyOf(row).member]),
      ).toEqual(POOL_FIGURES_CALLS.map((call) => [call.callee, call.member]));
      POOL_FIGURES_CALLS.forEach((call, n) => {
        const statusAt = (status: string): number | undefined =>
          rows
            .find(
              (row) =>
                row.kind === 'status' &&
                bodyOf(row).callId === `pool-call-${n}` &&
                bodyOf(row).status === status,
            )
            ?.createdAt.getTime();
        expect((statusAt('completed') ?? 0) - (statusAt('running') ?? 0)).toBe(
          call.seconds * 1000,
        );
      });
    });

    it("carries the owner's call: seat 3 of the builder at 436.1k of 1M, $41.57 and 13h 49m 13s", async () => {
      await seed(['pool-big-figures']);

      const rows = await itemsOf(POOL_RUN);
      const turn = rows.find(
        (row) =>
          row.kind === 'turn_complete' && bodyOf(row).callId === 'pool-call-0',
      );
      expect(turn && bodyOf(turn)).toMatchObject({
        turnModel: 'Sonnet 5.5',
        turnPoolMember: 3,
        usage: {
          costUsd: 41.57,
          contextTokens: 436_100,
          contextWindowTokens: 1_000_000,
        },
      });
      expect(POOL_FIGURES_CALLS[0]?.seconds).toBe(13 * 3600 + 49 * 60 + 13);
    });
  });

  describe('pool-big-figures, the seat with no model', () => {
    it('reports a turn on seat 3 of the tester that names no model, and gives the tester none either', async () => {
      await seed(['pool-big-figures']);

      const run = await db.em
        .fork()
        .findOneOrFail(Run, { id: fixtureId(POOL_FIGURES_THREAD) });
      const tester = readTeamSnapshot(run.teamSnapshot)?.members.find(
        (member) => member.id === 'tester',
      );
      expect([
        tester?.model,
        ...(tester?.pool ?? []).map((seat) => seat.model),
      ]).toEqual([undefined, undefined, undefined]);
      const rows = await itemsOf(fixtureId(POOL_FIGURES_THREAD));
      const turn = rows.find(
        (row) =>
          row.kind === 'turn_complete' &&
          (JSON.parse(row.payload) as { callId?: string }).callId ===
            `pool-call-${POOL_FIGURES_CALLS.length - 1}`,
      );
      const body = JSON.parse(turn?.payload ?? '{}') as Record<string, unknown>;
      expect(body.turnPoolMember).toBe(3);
      expect(body).not.toHaveProperty('turnModel');
    });
  });

  describe('command-center-feed', () => {
    it('writes a manager chat of two hundred rows or more, one board read per round', async () => {
      await seed(['command-center-feed']);
      const rows = await itemsOf(`${PREFIX}command-center`);
      expect(rows.length).toBeGreaterThan(200);
      expect(rows.filter((row) => row.kind === 'tool_call')).toHaveLength(50);
    });
  });

  describe('command-center', () => {
    const ATLAS = `${PREFIX}board-project-command-atlas`;
    const QUESTION = `${PREFIX}cc-question`;
    const CRAWLER = `${PREFIX}board-crawler`;
    const FLAKY = `${PREFIX}cc-flaky`;
    const MIGRATE = `${PREFIX}cc-migrate`;
    const COMPARE = `${PREFIX}cc-compare`;
    const AUDIT = `${PREFIX}cc-audit`;
    const RELEASE = `${PREFIX}cc-release-notes`;

    it('writes the Atlas and Geniro app projects with their board keys', async () => {
      await seed(['command-center']);
      const projects = await db.em
        .fork()
        .find(
          Project,
          { id: { $like: `${PREFIX}board-project-command-%` } },
          { orderBy: { name: 'asc' } },
        );
      expect(
        projects.map((project) => [project.name, project.taskKey]),
      ).toEqual([
        ['Atlas', 'ATL'],
        ['Geniro app', 'GEN'],
      ]);
    });

    it('makes the demo thread await the manager reply under a live reply credit', async () => {
      await seed(['command-center']);
      const rows = await db.em
        .fork()
        .find(ThreadMessage, { toRunId: `${PREFIX}cc-seed-demo` });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.fromRunId).toBe(MANAGER);
      expect(rows[0]!.replyCreditSpentAt).toBeNull();
      expect(rows[0]!.replyCreditUntil!.getTime()).toBeGreaterThan(Date.now());
    });

    it('puts the question thread in Atlas, with a two-question card, on the manager roster', async () => {
      await seed(['command-center']);
      const em = db.em.fork();
      const thread = await em.findOneOrFail(Run, { id: QUESTION });
      expect(thread.projectId).toBe(ATLAS);
      expect(readPendingQuestion(thread.pendingQuestion)).toMatchObject({
        kind: 'question',
        questions: [
          expect.objectContaining({
            question: 'Which fix should the login redirect take?',
          }),
          expect.objectContaining({
            question: 'Should the fix cover sign-in on paired devices too?',
          }),
        ],
      });
      const roster = await em.findOneOrFail(CommandCenterRosterEntry, {
        threadRunId: QUESTION,
      });
      expect(roster).toMatchObject({ managerRunId: MANAGER, handle: 't2' });
    });

    it('finishes the crawler thread on a done card whose report carries both long links', async () => {
      await seed(['command-center']);
      const em = db.em.fork();
      const card = await em.findOneOrFail(Task, {
        id: `${PREFIX}board-card-crawler`,
      });
      expect(card).toMatchObject({ status: 'done', number: 39 });
      expect(card.report).toContain('https://docs.example.com/');
      expect(card.report).toContain('https://ci.example.com/');
      const run = await em.findOneOrFail(Run, { id: CRAWLER });
      expect(run.teamId).toBe('stand-dev-team');
      const artifacts = (await itemsOf(CRAWLER)).filter(
        (row) => row.kind === 'show_artifact',
      );
      expect(artifacts).toHaveLength(2);
    });

    it('leaves the flaky thread failed, its last row the interruption', async () => {
      await seed(['command-center']);
      const run = await db.em.fork().findOneOrFail(Run, { id: FLAKY });
      expect(run).toMatchObject({
        status: 'failed',
        agentKind: 'cursor-agent',
      });
      const last = (await itemsOf(FLAKY)).at(-1);
      expect(last?.kind).toBe('error');
      expect(JSON.parse(last?.payload ?? 'null')).toMatchObject({
        message: 'Run interrupted — the CLI exited with code 1.',
      });
    });

    it('waits on a codex approval to run the staging migration, with no verdict yet', async () => {
      await seed(['command-center']);
      const rows = await itemsOf(MIGRATE);
      const request = rows.find((row) => row.kind === 'approval_request');
      expect(JSON.parse(request?.payload ?? 'null')).toMatchObject({
        input: { command: 'pnpm db:migrate --env staging' },
      });
      expect(rows.some((row) => row.kind === 'approval_verdict')).toBe(false);
    });

    it('stops the compare thread two days back, and leaves the audit thread quiet for over a day', async () => {
      await seed(['command-center']);
      const em = db.em.fork();
      expect(await em.findOneOrFail(Run, { id: COMPARE })).toMatchObject({
        status: 'cancelled',
      });
      const lastOf = async (id: string) =>
        Math.max(...(await itemsOf(id)).map((row) => row.createdAt.getTime()));
      expect(Date.now() - (await lastOf(COMPARE))).toBeGreaterThan(
        47 * 3_600_000,
      );
      expect(Date.now() - (await lastOf(AUDIT))).toBeGreaterThan(
        24 * 3_600_000,
      );
    });

    it('leaves the release notes thread with no project and its ready-for-review reply', async () => {
      await seed(['command-center']);
      const run = await db.em.fork().findOneOrFail(Run, { id: RELEASE });
      expect(run.projectId).toBeNull();
      const reply = (await itemsOf(RELEASE)).find(
        (row) => row.kind === 'message' && row.role === 'assistant',
      );
      expect(textOf(reply as Item)).toBe('Notes are ready for review.');
    });

    it('holds six lessons waiting for review, from three threads', async () => {
      await seed(['command-center']);
      const lessons = await db.em
        .fork()
        .find(LessonProposal, { id: { $like: `${PREFIX}cc-lesson-%` } });
      expect(lessons.map((lesson) => lesson.status)).toEqual([
        'proposed',
        'proposed',
        'proposed',
        'proposed',
        'proposed',
        'proposed',
      ]);
      expect(new Set(lessons.map((lesson) => lesson.sourceRunId)).size).toBe(3);
    });

    it('holds a global lesson that refines a project entry, the shape whose Update rule is refused', async () => {
      await seed(['command-center']);
      const em = db.em.fork();
      const lesson = await em.findOneOrFail(LessonProposal, {
        id: `${PREFIX}cc-lesson-bulk-removal`,
      });
      const entry = await em.findOneOrFail(Memory, { handle: 957 });

      expect(JSON.parse(lesson.target)).toMatchObject({ scope: 'global' });
      expect(JSON.parse(lesson.dedup)).toEqual({
        verdict: 'refines',
        handle: 'm957',
      });
      expect(entry.projectId).toBe(lesson.projectId);
    });

    it('draws its lessons as one card in the thread they came from, under the ids of their rows, with the entry each names', async () => {
      await seed(['command-center']);
      const em = db.em.fork();
      const lessons = await em.find(LessonProposal, {
        sourceRunId: `${PREFIX}cc-lessons`,
      });
      const card = (await itemsOf(`${PREFIX}cc-lessons`)).find(
        (row) => row.kind === 'lessons',
      );
      const proposals = JSON.parse(card!.payload).proposals as {
        id: string;
        dedup: { verdict: string; handle: string };
      }[];

      expect(lessons).toHaveLength(3);
      expect(proposals.map((proposal) => proposal.id).sort()).toEqual(
        lessons.map((lesson) => lesson.id).sort(),
      );
      expect(
        proposals.map((proposal) => [
          proposal.dedup.verdict,
          proposal.dedup.handle,
        ]),
      ).toEqual([
        ['refines', 'm957'],
        ['refines', 'm958'],
        ['broken_again', 'm959'],
      ]);
      const entries = await em.find(Memory, {
        handle: { $in: [957, 958, 959] },
      });
      expect(entries.map((entry) => entry.handle).sort()).toEqual([
        957, 958, 959,
      ]);
    });

    it('opens a cursor sign-in notice on the manager chat that nothing has resolved', async () => {
      await seed(['command-center']);
      const notice = await db.em.fork().findOneOrFail(CommandCenterNotice, {
        id: `${PREFIX}cc-notice-cursor`,
      });
      expect(notice).toMatchObject({
        kind: 'agent-sign-in',
        key: 'agent-sign-in:cursor-agent:',
        managerRunId: MANAGER,
        resolvedAt: null,
        dismissedAt: null,
      });
    });

    it('points the stand cursor-agent at a signed-out stub kept in the profile', async () => {
      writeFileSync(
        join(userDataRoot, 'settings.json'),
        JSON.stringify({ onboardingComplete: true }),
      );
      await seed(['command-center']);
      const settings = JSON.parse(
        readFileSync(join(userDataRoot, 'settings.json'), 'utf8'),
      ) as Record<string, unknown>;
      const stub = join(userDataRoot, 'stand-cli', 'cursor-agent');
      expect(settings).toMatchObject({
        onboardingComplete: true,
        cliPaths: { 'cursor-agent': stub },
      });
      expect(statSync(stub).mode & 0o111).not.toBe(0);
      const status = JSON.parse(
        execFileSync(stub, ['status', '--format', 'json'], {
          encoding: 'utf8',
        }),
      ) as { isAuthenticated: boolean };
      expect(status.isAuthenticated).toBe(false);
    });

    it('points the stand grok at a signed-out stub that answers its own probes', async () => {
      writeFileSync(
        join(userDataRoot, 'settings.json'),
        JSON.stringify({ onboardingComplete: true }),
      );
      await seed(['command-center']);
      const settings = JSON.parse(
        readFileSync(join(userDataRoot, 'settings.json'), 'utf8'),
      ) as Record<string, unknown>;
      const stub = join(userDataRoot, 'stand-cli', 'grok');
      expect(settings).toMatchObject({ cliPaths: { grok: stub } });
      expect(statSync(stub).mode & 0o111).not.toBe(0);
      const probe = (args: string[]) =>
        spawnSync(stub, args, { encoding: 'utf8' });
      expect(probe(['--version']).stdout).toBe(
        'grok 2.0.9 (a43f92cc35ed, public 1.0.100) [unified]\n',
      );
      expect(probe(['whoami', '--format', 'json'])).toMatchObject({
        status: 1,
        stdout: 'Not logged in\n',
      });
      expect(JSON.parse(probe(['update', '--check', '--json']).stdout)).toEqual(
        {
          currentVersion: '2.0.9',
          installedVersion: '2.0.9',
          latestVersion: '2.0.9',
          updateAvailable: false,
        },
      );
    });

    it('stops the seed rather than write over a settings.json it cannot read', async () => {
      const file = join(userDataRoot, 'settings.json');
      writeFileSync(file, '{ not json');

      await expect(seed(['command-center'])).rejects.toThrow('cannot be read');
      expect(readFileSync(file, 'utf8')).toBe('{ not json');
    });

    it('stops the compare thread with its stop row and no finished turn', async () => {
      await seed(['command-center']);
      const kinds = (await itemsOf(COMPARE)).map((row) => row.kind);
      expect(kinds).toContain('turn_cancelled');
      expect(kinds).not.toContain('turn_complete');
    });

    it('runs two threads on cursor, the ones the sign-in notice is about', async () => {
      await seed(['command-center']);
      const cursor = await db.em.fork().find(Run, {
        id: { $like: `${PREFIX}cc-%` },
        agentKind: 'cursor-agent',
      });
      expect(cursor.map((run) => run.id).sort()).toEqual([
        `${PREFIX}cc-changelog-links`,
        FLAKY,
      ]);
    });

    it('answers a claude working thread with one running Bash call, and keeps it running until the release file exists', async () => {
      await seed(['command-center']);
      const stub = join(userDataRoot, 'stand-cli', 'claude');
      const turnInput =
        [
          JSON.stringify({
            type: 'control_request',
            request_id: 'r1',
            request: { subtype: 'initialize' },
          }),
          JSON.stringify({
            type: 'user',
            message: {
              role: 'user',
              content: [{ type: 'text', text: 'wait' }],
            },
          }),
        ].join('\n') + '\n';
      const held = await heldRead(
        stub,
        turnInput,
        (printed) => printed.length >= 3,
        'the working thread to print its three opening lines',
      );
      const heldTypes = held.map((line) => line.type);
      expect(heldTypes).toEqual(['control_response', 'system', 'assistant']);

      mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
      writeFileSync(join(userDataRoot, 'working-threads', 'release'), '');
      const released = spawnSync(stub, STUB_ARGV, {
        input: turnInput,
        encoding: 'utf8',
        timeout: 20_000,
      });
      expect(released.status).toBe(0);
      const finishedTypes = released.stdout
        .trim()
        .split('\n')
        .map((line) => (JSON.parse(line) as { type: string }).type);
      expect(finishedTypes).toEqual([
        'control_response',
        'system',
        'assistant',
        'user',
        'assistant',
        'result',
      ]);
      expect(
        readFileSync(
          join(userDataRoot, 'stand-cli', 'invocations.log'),
          'utf8',
        ),
      ).toContain('"-p"');
    }, 20_000);

    it('launches three background commands first when told to, each announced as a running task', async () => {
      await seed(['command-center']);
      const stub = join(userDataRoot, 'stand-cli', 'claude');
      const lines = await heldRead(
        stub,
        JSON.stringify({
          type: 'user',
          message: {
            role: 'user',
            content: [{ type: 'text', text: STAND_STUB_PROMPTS.terminals }],
          },
        }) + '\n',
        (printed) =>
          printed.filter((line) => line.subtype === 'task_started').length >= 3,
        'the three background commands to start',
      );
      const launches = lines.flatMap((line) => {
        const content = (line.message as { content?: unknown[] } | undefined)
          ?.content;
        return line.type === 'assistant' && Array.isArray(content)
          ? content.filter(
              (
                block,
              ): block is { id: string; input: Record<string, unknown> } =>
                (block as { type?: string }).type === 'tool_use' &&
                (block as { input?: { run_in_background?: boolean } }).input
                  ?.run_in_background === true,
            )
          : [];
      });
      const started = lines.filter((line) => line.subtype === 'task_started');
      expect(launches).toHaveLength(3);
      expect(started.map((line) => line.tool_use_id)).toEqual(
        launches.map((launch) => launch.id),
      );
      expect(started.every((line) => line.task_type === 'local_bash')).toBe(
        true,
      );
      // Still held on its foreground wait, as a working thread is.
      expect(lines.at(-1)?.type).toBe('assistant');
    }, 20_000);

    it('writes the manager chat with its short exchange', async () => {
      await seed(['command-center']);
      const manager = await db.em.fork().findOneOrFail(Run, { id: MANAGER });
      expect(manager.commandCenter).toBe(true);
      const messages = (await itemsOf(MANAGER))
        .filter((row) => row.kind === 'message')
        .map((row) => textOf(row));
      expect(messages).toEqual([
        'What needs me right now?',
        'One thread is waiting for your answer, one failed. The rest are working or quiet.',
      ]);
    });
  });

  it('leaves no run that a daemon boot would resume or continue', async () => {
    await seed(standScenariosFrom('all'));
    const em = db.em.fork();
    const runs = new RunDao(em);
    expect(await standRunIds()).not.toEqual([]);
    expect(await runs.listRunningChats(em)).toEqual([]);
    expect(await runs.listRunningTeamRuns(em)).toEqual([]);
    expect(await runs.listRunsWithRestartContinuation(em)).toEqual([]);
    expect(
      await em.find(NodeState, {
        runId: { $like: `${PREFIX}%` },
        status: { $in: ['pending', 'running'] },
      }),
    ).toEqual([]);
  }, 120_000);

  it('replaces its rows on a second seed rather than doubling them', async () => {
    const scenarios: StandScenarioName[] = [
      'waiting-question',
      'long-transcript',
    ];
    await seed(scenarios);
    const runIds = await standRunIds();
    const kinds = (await itemsOf(LONG)).map((row) => row.kind);

    await seed(scenarios);

    expect(await standRunIds()).toEqual(runIds);
    expect((await itemsOf(LONG)).map((row) => row.kind)).toEqual(kinds);
  });

  describe('the stub claude with sub-agents', () => {
    const toolResultFor = (line: Line, toolUseId: unknown) =>
      blocksOf(line).some(
        (block) =>
          block.type === 'tool_result' && block.tool_use_id === toolUseId,
      );
    const subResultCount = (lines: Line[]) =>
      lines.filter(
        (line) =>
          typeof line.parent_tool_use_id === 'string' &&
          blocksOf(line).some((block) => block.type === 'tool_result'),
      ).length;

    it('holds a message sent mid-turn until the synchronous sub-agents return, then answers it', async () => {
      await seed(['command-center']);
      const stub = join(userDataRoot, 'stand-cli', 'claude');
      const releaseFile = join(userDataRoot, 'working-threads', 'release');
      const stream = openStub(stub);
      stream.child.stdin.write(userText(STAND_STUB_PROMPTS.subagents));
      await until(
        () => subResultCount(stream.lines) >= 5,
        'the five sub-agents to finish their first step',
      );
      stream.child.stdin.write(userText('Also check the release notes'));
      await new Promise((resolve) => {
        setTimeout(resolve, 300);
      });
      expect(stream.lines.some((line) => line.isReplay === true)).toBe(false);
      expect(resultsOf(stream.lines)).toHaveLength(0);

      mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
      writeFileSync(releaseFile, '');
      await until(
        () => resultsOf(stream.lines).length === 1,
        'the turn to finish',
      );
      stream.child.stdin.end();
      expect(await stream.exit).toBe(0);
      expect(stream.invalid).toEqual([]);

      expect(
        stream.lines
          .filter((line) => line.subtype === 'task_started')
          .map((line) => line.is_backgrounded),
      ).toEqual([false, false, false, false, true]);
      const echoAt = stream.lines.findIndex((line) => line.isReplay === true);
      const syncIds = stream.lines
        .filter(
          (line) =>
            line.subtype === 'task_started' && line.is_backgrounded === false,
        )
        .map((line) => line.tool_use_id);
      expect(syncIds).toHaveLength(4);
      for (const id of syncIds) {
        const at = stream.lines.findIndex(
          (line) => line.parent_tool_use_id === null && toolResultFor(line, id),
        );
        expect(at).toBeGreaterThan(-1);
        expect(at).toBeLessThan(echoAt);
      }
      const lastCompletion = stream.lines.reduce(
        (last, line, index) =>
          line.subtype === 'task_notification' && line.status === 'completed'
            ? index
            : last,
        -1,
      );
      expect(lastCompletion).toBeLessThan(echoAt);
      expect(stream.lines[echoAt]?.message).toEqual({
        role: 'user',
        content: [{ type: 'text', text: 'Also check the release notes' }],
      });
      expect(resultsOf(stream.lines).map((line) => line.result)).toEqual([
        'Got it — Also check the release notes',
      ]);
      const subLines = stream.lines.filter(
        (line) =>
          line.type === 'assistant' &&
          typeof line.parent_tool_use_id === 'string',
      );
      expect(subLines.length).toBeGreaterThan(0);
      for (const line of subLines) {
        const message = line.message as {
          model: string;
          usage: {
            input_tokens: number;
            output_tokens: number;
            cache_creation_input_tokens: number;
            cache_read_input_tokens: number;
          };
        };
        expect(message.model).toBe('claude-haiku-4-5');
        expect(
          message.usage.input_tokens +
            message.usage.output_tokens +
            message.usage.cache_creation_input_tokens +
            message.usage.cache_read_input_tokens,
        ).toBeGreaterThan(0);
      }
    }, 20_000);

    it('ends its turn once the sub-agents report back, its result pricing the sub-agent model as claude does', async () => {
      await seed(['command-center']);
      const stub = join(userDataRoot, 'stand-cli', 'claude');
      const stream = openStub(stub);
      stream.child.stdin.write(userText(STAND_STUB_PROMPTS.subagents));
      await until(
        () => subResultCount(stream.lines) >= 5,
        'the five sub-agents to finish their first step',
      );
      expect(resultsOf(stream.lines)).toHaveLength(0);

      mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
      writeFileSync(join(userDataRoot, 'working-threads', 'release'), '');
      await until(
        () => resultsOf(stream.lines).length === 1,
        'the turn to finish',
      );
      stream.child.stdin.write(userText('And the changelog?'));
      await until(
        () => resultsOf(stream.lines).length === 2,
        'the next message to be answered as a turn of its own',
      );
      stream.child.stdin.end();
      expect(await stream.exit).toBe(0);
      expect(stream.invalid).toEqual([]);

      const [ended, answered] = resultsOf(stream.lines);
      const endedAt = stream.lines.indexOf(ended as Line);
      const reply = stream.lines[endedAt - 1];
      expect(reply?.type).toBe('assistant');
      expect(reply?.parent_tool_use_id).toBeNull();
      expect(
        (reply?.message as { stop_reason?: string } | undefined)?.stop_reason,
      ).toBe('end_turn');
      expect(ended?.result).toBe('The sub-agents reported back.');
      const modelUsage = ended?.modelUsage as Record<
        string,
        { costUSD: number; outputTokens: number }
      >;
      expect(Object.keys(modelUsage)).toEqual(['claude-haiku-4-5']);
      expect(modelUsage['claude-haiku-4-5']?.outputTokens).toBeGreaterThan(0);
      expect(modelUsage['claude-haiku-4-5']?.costUSD).toBeGreaterThan(0);
      expect(ended?.total_cost_usd).toBe(
        modelUsage['claude-haiku-4-5']?.costUSD,
      );
      expect(answered?.result).toBe('Got it — And the changelog?');
      expect(stream.lines[endedAt + 1]?.subtype).toBe('init');
    }, 20_000);

    it.each([
      ['teamLead', 'teamMember'],
      ['chatterTeamLead', 'chatter'],
    ] as const)(
      'leads a team run (%s): calls the builder and the reviewer through the geniro endpoint with the %s prompt, then ends its turn',
      async (leadPrompt, memberPrompt) => {
        await seed(['command-center']);
        const stub = join(userDataRoot, 'stand-cli', 'claude');
        const geniro = await openGeniroStandIn();
        try {
          const { child, lines, exit } = openStub(stub, [
            ...STUB_ARGV,
            '--mcp-config',
            geniro.config,
          ]);
          child.stdin.write(userText(STAND_STUB_PROMPTS[leadPrompt]));
          await until(
            () => resultsOf(lines).length === 1,
            "the lead's turn to end",
          );
          child.stdin.end();
          expect(await exit).toBe(0);

          expect(
            geniro
              .toolCalls()
              .map((call) => [
                call.name,
                call.arguments.agent,
                String(call.arguments.message).startsWith(
                  STAND_STUB_PROMPTS[memberPrompt],
                ),
                call.arguments.mode,
              ]),
          ).toEqual([
            ['call_agent', 'builder', true, 'async'],
            ['call_agent', 'reviewer', true, 'async'],
          ]);
          expect(
            geniro.requests.every(
              (request) => request.auth === 'Bearer stand-token',
            ),
          ).toBe(true);
          const launch = lines.find(
            (line) =>
              line.type === 'assistant' &&
              blocksOf(line).some((block) => block.type === 'tool_use'),
          );
          const launched = blocksOf(launch as Line)
            .filter((block) => block.type === 'tool_use')
            .map((block) => (block as { id?: string; name?: string }).name);
          expect(launched).toEqual([
            'mcp__geniro__call_agent',
            'mcp__geniro__call_agent',
          ]);
          const answers = lines
            .filter((line) => line.type === 'user')
            .flatMap((line) => blocksOf(line))
            .filter((block) => block.type === 'tool_result')
            .map((block) => (block as { content?: unknown }).content);
          expect(answers).toEqual(['started call-2', 'started call-4']);
        } finally {
          await geniro.close();
        }
      },
      20_000,
    );

    it('hands the recording to the builder, then collects the call with await_agent when woken', async () => {
      await seed(['command-center']);
      const geniro = await openGeniroStandIn();
      const stream = openStub(join(userDataRoot, 'stand-cli', 'claude'), [
        ...STUB_ARGV,
        '--mcp-config',
        geniro.config,
      ]);
      try {
        stream.child.stdin.write(
          userText(STAND_STUB_PROMPTS.backgroundTeamLead),
        );
        await until(
          () => resultsOf(stream.lines).length === 1,
          "the lead's turn to end",
        );
        stream.child.stdin.write(userText('The builder reported.'));
        await until(
          () => resultsOf(stream.lines).length === 2,
          'the call to be collected',
        );
        stream.child.stdin.end();
        expect(await stream.exit).toBe(0);
        expect(geniro.toolCalls()).toEqual([
          {
            name: 'call_agent',
            arguments: {
              agent: 'builder',
              title: 'Record the demo video',
              message: `${STAND_STUB_PROMPTS.backgroundTeamMember} Record the demo video.`,
              mode: 'async',
            },
          },
          { name: 'await_agent', arguments: { timeout_ms: 1000 } },
        ]);
        expect(resultsOf(stream.lines).map((line) => line.result)).toEqual([
          'The builder is recording; its report comes back here.',
          'Noted the report.',
        ]);
      } finally {
        await geniro.close();
      }
    }, 20_000);

    it('records an outcome, starts its monitor, and reports the merge on the wake without recording again', async () => {
      await seed(['command-center']);
      const geniro = await openGeniroStandIn();
      const stream = openStub(join(userDataRoot, 'stand-cli', 'claude'), [
        ...STUB_ARGV,
        '--mcp-config',
        geniro.config,
      ]);
      try {
        stream.child.stdin.write(userText(STAND_STUB_PROMPTS.outcomeMonitor));
        await until(
          () => resultsOf(stream.lines).length === 1,
          'the turn that records and watches',
        );
        stream.child.stdin.write(userText('Pull request #77 merged'));
        await until(
          () => resultsOf(stream.lines).length === 2,
          'the answer to the wake',
        );
        stream.child.stdin.end();
        expect(await stream.exit).toBe(0);
        expect(geniro.toolCalls().map((call) => call.name)).toEqual([
          'record_outcome',
          'monitor',
        ]);
        expect(geniro.toolCalls()[1]?.arguments).toEqual({
          command: expect.stringContaining('echo "Pull request #77 merged"'),
          description: 'Pull request #77',
        });
        expect(resultsOf(stream.lines)[1]?.result).toBe(
          'Pull request #77 merged; the worktree and its database are cleaned up.',
        );
      } finally {
        await geniro.close();
      }
    }, 20_000);

    it.each([
      [
        '',
        expect.objectContaining({ needs_you: expect.stringContaining('#88') }),
      ],
      [
        ' --plain',
        expect.not.objectContaining({ needs_you: expect.anything() }),
      ],
    ])(
      'records the same outcome again on every later message%s',
      async (flag, recorded) => {
        await seed(['command-center']);
        const geniro = await openGeniroStandIn();
        const stream = openStub(join(userDataRoot, 'stand-cli', 'claude'), [
          ...STUB_ARGV,
          '--mcp-config',
          geniro.config,
        ]);
        try {
          stream.child.stdin.write(
            userText(`${STAND_STUB_PROMPTS.outcomeAgain}${flag}`),
          );
          await until(
            () => resultsOf(stream.lines).length === 1,
            'the turn that records and watches',
          );
          stream.child.stdin.write(userText('Any news?'));
          await until(
            () => resultsOf(stream.lines).length === 2,
            'the turn that records again',
          );
          stream.child.stdin.end();
          expect(await stream.exit).toBe(0);
          const calls = geniro.toolCalls();
          expect(calls.map((call) => call.name)).toEqual([
            'record_outcome',
            'monitor',
            'record_outcome',
          ]);
          expect(calls[0]?.arguments).toEqual(recorded);
          expect(calls[2]?.arguments).toEqual(calls[0]?.arguments);
        } finally {
          await geniro.close();
        }
      },
      20_000,
    );

    it('works a team call until the release file exists, then ends its turn', async () => {
      await seed(['command-center']);
      const stub = join(userDataRoot, 'stand-cli', 'claude');
      const stream = openStub(stub);
      stream.child.stdin.write(
        userText(`${STAND_STUB_PROMPTS.teamMember} Build the export button.`),
      );
      await until(
        () =>
          stream.lines.some(
            (line) =>
              line.type === 'assistant' &&
              blocksOf(line).some((block) => block.type === 'tool_use'),
          ),
        'the member to start working',
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 600);
      });
      expect(resultsOf(stream.lines)).toHaveLength(0);

      mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
      writeFileSync(join(userDataRoot, 'working-threads', 'release'), '');
      await until(
        () => resultsOf(stream.lines).length === 1,
        "the member's turn to end",
      );
      stream.child.stdin.end();
      expect(await stream.exit).toBe(0);
      expect(stream.invalid).toEqual([]);
      expect(resultsOf(stream.lines)[0]?.result).toBe('Done: the work is in.');
    }, 20_000);

    it('echoes a message sent while a background sub-agent runs at once, and answers it', async () => {
      await seed(['command-center']);
      const stub = join(userDataRoot, 'stand-cli', 'claude');
      const releaseFile = join(userDataRoot, 'working-threads', 'release');
      const stream = openStub(stub);
      stream.child.stdin.write(userText(STAND_STUB_PROMPTS.backgroundSubagent));
      await until(
        () =>
          resultsOf(stream.lines).length === 1 &&
          stream.lines.some(
            (line) =>
              line.type === 'assistant' &&
              typeof line.parent_tool_use_id === 'string',
          ),
        'the launch turn to end with its sub-agent started',
      );
      stream.child.stdin.write(userText('Also list the changelog'));
      await until(
        () => resultsOf(stream.lines).length === 2,
        'the answer to the message sent mid-turn',
      );
      expect(
        stream.lines.find((line) => line.isReplay === true)?.message,
      ).toEqual({
        role: 'user',
        content: [{ type: 'text', text: 'Also list the changelog' }],
      });
      expect(resultsOf(stream.lines).map((line) => line.result)).toEqual([
        'Launched it in the background.',
        'Got it — Also list the changelog',
      ]);
      expect(subResultCount(stream.lines)).toBe(0);

      mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
      writeFileSync(releaseFile, '');
      await until(
        () => resultsOf(stream.lines).length === 3,
        'the continuation after the sub-agent',
      );
      stream.child.stdin.end();
      expect(await stream.exit).toBe(0);
      expect(stream.invalid).toEqual([]);

      const started = stream.lines.find(
        (line) => line.subtype === 'task_started',
      );
      expect(started?.is_backgrounded).toBe(true);
      const last = resultsOf(stream.lines).at(-1);
      expect(last?.result).toBe('The docs index is done.');
      expect(last?.origin).toEqual({
        kind: 'task-notification',
        producer: 'session-task',
      });
    }, 20_000);
  });

  describe('the stub claude playing a stuck or waiting member', () => {
    const LIMIT_LINE = 'const LIMIT_MS = 45 * 60 * 1000;';
    const release = (): void => {
      mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
      writeFileSync(join(userDataRoot, 'working-threads', 'release'), '');
    };
    const stubPath = async (): Promise<string> => {
      await seed(['command-center']);
      return join(userDataRoot, 'stand-cli', 'claude');
    };
    const contentOf = (lines: Line[], type: string): Block[] =>
      lines
        .flatMap((line) => blocksOf(line))
        .filter((block) => block.type === type);
    const pause = (ms: number) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      });
    const wake =
      '<message from="Stand close-out checks · monitor" monitor="m1">close-out checks ran</message>';

    it('keeps every prompt clear of the others, so a message picks one behaviour', () => {
      const prompts = Object.values(STAND_STUB_PROMPTS);
      expect(
        prompts.filter((prompt) =>
          prompts.some((other) => other !== prompt && prompt.includes(other)),
        ),
      ).toEqual([]);
    });

    it.each([
      ['monitorTeamLead', 'monitorTeamMember'],
      ['silentTeamLead', 'silentTeamMember'],
      ['hangingCommandTeamLead', 'hangingCommandTeamMember'],
    ] as const)(
      'leads a team run (%s): calls the builder alone with the %s prompt, ends its turn, and says one line when woken',
      async (leadPrompt, memberPrompt) => {
        const stub = await stubPath();
        const geniro = await openGeniroStandIn();
        const stream = openStub(stub, [
          ...STUB_ARGV,
          '--mcp-config',
          geniro.config,
        ]);
        try {
          stream.child.stdin.write(userText(STAND_STUB_PROMPTS[leadPrompt]));
          await until(
            () => resultsOf(stream.lines).length === 1,
            "the lead's turn to end",
          );
          stream.child.stdin.write(userText('The builder stalled.'));
          await until(
            () => resultsOf(stream.lines).length === 2,
            'the answer to the wake',
          );
          stream.child.stdin.end();
          expect(await stream.exit).toBe(0);
          expect(geniro.toolCalls()).toEqual([
            {
              name: 'call_agent',
              arguments: {
                agent: 'builder',
                title: expect.any(String),
                message: expect.stringMatching(
                  new RegExp(`^${STAND_STUB_PROMPTS[memberPrompt]} `),
                ),
                mode: 'async',
              },
            },
          ]);
          expect(resultsOf(stream.lines)[1]?.result).toBe(
            'Got it — The builder stalled.',
          );
        } finally {
          await geniro.close();
        }
      },
      20_000,
    );

    it('starts a close-out monitor, ends its turn, and reports on the monitor wake alone', async () => {
      const stub = await stubPath();
      const geniro = await openGeniroStandIn();
      const stream = openStub(stub, [
        ...STUB_ARGV,
        '--mcp-config',
        geniro.config,
      ]);
      try {
        stream.child.stdin.write(
          userText(
            `${STAND_STUB_PROMPTS.monitorTeamMember} Run the close-out checks.`,
          ),
        );
        await until(
          () => resultsOf(stream.lines).length === 1,
          "the member's turn to end",
        );
        const calls = geniro.toolCalls();
        expect(calls).toEqual([
          {
            name: 'monitor',
            arguments: {
              command: expect.any(String),
              description: 'Stand close-out checks',
              timeout_ms: 45 * 60 * 1000,
            },
          },
        ]);
        release();
        expect(
          execFileSync('/bin/sh', ['-c', String(calls[0]?.arguments.command)], {
            encoding: 'utf8',
            timeout: 10_000,
          }),
        ).toBe('close-out checks ran\n');

        stream.child.stdin.write(userText('How is it going?'));
        await until(
          () => resultsOf(stream.lines).length === 2,
          'the answer to a message that is not the wake',
        );
        stream.child.stdin.write(userText(wake));
        expect(await stream.exit).toBe(0);
        expect(resultsOf(stream.lines).map((line) => line.result)).toEqual([
          'Waiting for the checks to finish.',
          'Got it — How is it going?',
          'Checks passed.',
        ]);

        const woken = openStub(stub, [
          ...STUB_ARGV,
          '--mcp-config',
          geniro.config,
          '--resume',
          'a-new-process',
        ]);
        woken.child.stdin.write(userText(wake));
        expect(await woken.exit).toBe(0);
        expect(resultsOf(woken.lines).map((line) => line.result)).toEqual([
          'Checks passed.',
        ]);
      } finally {
        await geniro.close();
      }
    }, 20_000);

    it('says one line and then prints nothing until the release, acknowledging an interrupt', async () => {
      const stream = openStub(await stubPath());
      stream.child.stdin.write(userText(STAND_STUB_PROMPTS.silentTeamMember));
      await until(
        () => contentOf(stream.lines, 'text').length === 1,
        "the member's one line",
      );
      stream.child.stdin.write(
        `${JSON.stringify({ type: 'control_request', request_id: 'interrupt-1', request: { subtype: 'interrupt' } })}\n`,
      );
      await until(
        () => stream.lines.some((line) => line.type === 'control_response'),
        'the interrupt to be acknowledged',
      );
      const printed = stream.lines.length;
      await pause(1_200);
      expect(stream.lines).toHaveLength(printed);
      expect(contentOf(stream.lines, 'tool_use')).toEqual([]);

      release();
      expect(await stream.exit).toBe(0);
      expect(resultsOf(stream.lines).map((line) => line.result)).toEqual([
        'Done: the work is in.',
      ]);
    }, 20_000);

    it('leaves one Bash call unanswered until the release, then answers it and reports', async () => {
      const stream = openStub(await stubPath());
      stream.child.stdin.write(
        userText(STAND_STUB_PROMPTS.hangingCommandTeamMember),
      );
      await until(
        () => contentOf(stream.lines, 'tool_use').length === 1,
        'the command to open',
      );
      await pause(1_200);
      const [call] = contentOf(stream.lines, 'tool_use');
      expect(call?.name).toBe('Bash');
      expect(call?.input?.command).toBe('sleep 100000 # stand hang');
      expect(contentOf(stream.lines, 'tool_result')).toEqual([]);
      expect(resultsOf(stream.lines)).toEqual([]);

      release();
      expect(await stream.exit).toBe(0);
      expect(
        contentOf(stream.lines, 'tool_result').map(
          (block) => block.tool_use_id,
        ),
      ).toEqual([call?.id]);
      expect(resultsOf(stream.lines).map((line) => line.result)).toEqual([
        'Done: the work is in.',
      ]);
    }, 20_000);

    it.each(['silentTeamMember', 'hangingCommandTeamMember'] as const)(
      'reports at once when %s is started again after being stopped',
      async (prompt) => {
        const stub = await stubPath();
        const first = openStub(stub, [...STUB_ARGV, '--session-id', 'call-1']);
        first.child.stdin.write(userText(STAND_STUB_PROMPTS[prompt]));
        await until(
          () => first.lines.some((line) => line.type === 'assistant'),
          'the member to start',
        );
        first.child.kill('SIGTERM');
        await first.exit;

        const second = openStub(stub, [...STUB_ARGV, '--resume', 'call-1']);
        second.child.stdin.write(userText('Continue where you left off.'));
        expect(await second.exit).toBe(0);
        expect(second.lines[0]?.session_id).toBe('call-1');
        expect(resultsOf(second.lines).map((line) => line.result)).toEqual([
          'Continued after the resume.',
        ]);
      },
      20_000,
    );

    it('reports at once when the same conversation is started afresh, and leaves every other process alone', async () => {
      const stub = await stubPath();
      const geniro = await openGeniroStandIn();
      const config = ['--mcp-config', geniro.config];
      try {
        const first = openStub(stub, [...STUB_ARGV, ...config]);
        first.child.stdin.write(userText(STAND_STUB_PROMPTS.silentTeamMember));
        await until(
          () => first.lines.some((line) => line.type === 'assistant'),
          'the member to start',
        );
        first.child.kill('SIGTERM');
        await first.exit;

        const fresh = openStub(stub, [...STUB_ARGV, ...config]);
        fresh.child.stdin.write(
          userText(`${STAND_STUB_PROMPTS.silentTeamMember} Read the log.`),
        );
        expect(await fresh.exit).toBe(0);
        expect(resultsOf(fresh.lines).map((line) => line.result)).toEqual([
          'Continued after the resume.',
        ]);

        const other = openStub(stub, [...STUB_ARGV, '--resume', 'elsewhere']);
        other.child.stdin.write(userText(STAND_STUB_PROMPTS.teamMember));
        await until(
          () => contentOf(other.lines, 'tool_use').length === 1,
          'an unmarked conversation to play its prompt',
        );
        expect(resultsOf(other.lines)).toEqual([]);
        other.child.kill('SIGTERM');
        await other.exit;
      } finally {
        await geniro.close();
      }
    }, 20_000);

    const shortStub = async (): Promise<string> => {
      const stub = await stubPath();
      const source = readFileSync(stub, 'utf8');
      expect(source).toContain(LIMIT_LINE);
      const short = join(userDataRoot, 'stand-cli', 'claude-short');
      writeFileSync(
        short,
        source.replace(LIMIT_LINE, 'const LIMIT_MS = 700;'),
        { mode: 0o755 },
      );
      return short;
    };

    it.each([
      ['askingTeamMember', 'Done: the format is picked.'],
      ['delegatingTeamMember', 'Both sub-agents are back.'],
      ['awaitingTeamMember', 'Done: the review is in.'],
      ['backgroundTeamMember', 'Video ready at out/v1.mp4'],
    ] as const)(
      'lets %s end by itself at the limit, with no release and no answer',
      async (prompt, last) => {
        const geniro = await openGeniroStandIn(
          () => '{"status":"pending","call_id":"call-1"}',
        );
        const stream = openStub(await shortStub(), [
          ...STUB_ARGV,
          '--mcp-config',
          geniro.config,
        ]);
        try {
          stream.child.stdin.write(userText(STAND_STUB_PROMPTS[prompt]));
          await until(
            () => resultsOf(stream.lines).some((line) => line.result === last),
            `${prompt} to give up`,
          );
        } finally {
          stream.child.kill('SIGTERM');
          await stream.exit;
          await geniro.close();
        }
      },
      20_000,
    );

    it('stops waiting by itself at the limit, with no release', async () => {
      const stream = openStub(await shortStub());
      stream.child.stdin.write(userText(STAND_STUB_PROMPTS.silentTeamMember));
      expect(await stream.exit).toBe(0);
      expect(resultsOf(stream.lines).map((line) => line.result)).toEqual([
        'Done: the work is in.',
      ]);
    }, 20_000);
  });

  describe('the stub claude putting a team into named states', () => {
    const QUESTION = 'Stand: which export format ships first?';
    const ALL_STATES = [
      ['working', 'teamMember'],
      ['agents', 'callingTeamMember'],
      ['awaiting', 'awaitingTeamMember'],
      ['monitor', 'monitorTeamMember'],
      ['command', 'backgroundTeamMember'],
      ['left-command', 'leftCommandTeamMember'],
      ['sub-agents', 'delegatingTeamMember'],
      ['question', 'askingTeamMember'],
      ['stalled', 'silentTeamMember'],
      ['stalled-command', 'hangingCommandTeamMember'],
      ['done', 'finishedTeamMember'],
      ['failed', 'failingTeamMember'],
    ] as const;
    const NOTHING_LEFT = '{"status":"error","error":"NO_OPEN_CALLS: none"}';

    const release = (): void => {
      mkdirSync(join(userDataRoot, 'working-threads'), { recursive: true });
      writeFileSync(join(userDataRoot, 'working-threads', 'release'), '');
    };
    const blocks = (lines: Line[], type: string): Block[] =>
      lines
        .flatMap((line) => blocksOf(line))
        .filter((block) => block.type === type);
    const ofSubtype = (lines: Line[], subtype: string) =>
      lines.filter((line) => line.subtype === subtype);
    const cardsOf = (lines: Line[]) =>
      lines.filter((line) => line.type === 'control_request');
    const allow = (card: Line | undefined, answer: string): string =>
      `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: card?.request_id, response: { behavior: 'allow', updatedInput: { answers: { [QUESTION]: answer } } } } })}\n`;
    const resultTexts = (lines: Line[]) =>
      resultsOf(lines).map((line) => line.result);
    const pause = (ms: number) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      });

    async function play(
      message: string,
      reply?: (tool: string, nth: number) => string,
    ) {
      await seed(['command-center']);
      const geniro = await openGeniroStandIn(reply);
      const stream = openStub(join(userDataRoot, 'stand-cli', 'claude'), [
        ...STUB_ARGV,
        '--mcp-config',
        geniro.config,
      ]);
      const send = (text: string) => stream.child.stdin.write(userText(text));
      send(message);
      return {
        ...stream,
        geniro,
        send,
        toolNames: () => geniro.toolCalls().map((call) => call.name),
        results: (count: number, label: string) =>
          until(() => resultsOf(stream.lines).length === count, label),
        close: async () => {
          stream.child.kill('SIGTERM');
          await stream.exit;
          await geniro.close();
          expect(stream.invalid).toEqual([]);
        },
      };
    }

    it('leads: one async call to the builder per named state, in order, each with its own title, then ends its turn', async () => {
      const lead = await play(
        `${STAND_STUB_PROMPTS.teamStates} ${ALL_STATES.map(([state]) => state).join(' ')}`,
      );
      try {
        await lead.results(1, "the lead's turn to end");
        const calls = lead.geniro.toolCalls();
        expect(
          calls.map((call) => [
            call.name,
            call.arguments.agent,
            String(call.arguments.message).split(' ')[0],
            call.arguments.mode,
          ]),
        ).toEqual(
          ALL_STATES.map(([, member]) => [
            'call_agent',
            'builder',
            STAND_STUB_PROMPTS[member],
            'async',
          ]),
        );
        expect(new Set(calls.map((call) => call.arguments.title)).size).toBe(
          ALL_STATES.length,
        );
      } finally {
        await lead.close();
      }
    }, 20_000);

    it('leads: names a state it does not know in one line and calls nobody', async () => {
      const lead = await play(
        `${STAND_STUB_PROMPTS.teamStates} working sleeping`,
      );
      try {
        await lead.results(1, "the lead's turn to end");
        expect(resultTexts(lead.lines)[0]).toContain('sleeping');
        expect(lead.geniro.toolCalls()).toEqual([]);
      } finally {
        await lead.close();
      }
    }, 20_000);

    it('leads with --await: stays in its turn on await_agent until no call is left, then answers a message sent meanwhile', async () => {
      let open = true;
      const lead = await play(
        `${STAND_STUB_PROMPTS.teamStates} --await working`,
        (tool) =>
          tool === 'await_agent' && !open
            ? NOTHING_LEFT
            : '{"status":"pending","call_id":"call-1"}',
      );
      try {
        await until(
          () => lead.toolNames().includes('await_agent'),
          'the wait to begin',
        );
        lead.send('How is it going?');
        await pause(300);
        expect(resultsOf(lead.lines)).toEqual([]);
        open = false;
        await lead.results(2, 'the turn to end once nothing is left');
        expect(lead.toolNames().slice(0, 2)).toEqual([
          'call_agent',
          'await_agent',
        ]);
        expect(lead.geniro.toolCalls()[1]?.arguments).toEqual({
          timeout_ms: 240_000,
        });
        expect(resultTexts(lead.lines)[1]).toBe('Got it — How is it going?');
      } finally {
        await lead.close();
      }
    }, 20_000);

    it('leads: asks the user when woken with a callee question, then answers that call with their pick', async () => {
      const lead = await play(`${STAND_STUB_PROMPTS.teamStates} question`);
      try {
        await lead.results(1, "the lead's turn to end");
        lead.send(
          `- builder is blocked on a question in call-7: "${QUESTION}" (options: CSV / JSON)`,
        );
        await until(() => cardsOf(lead.lines).length === 1, 'the card');
        expect(cardsOf(lead.lines)[0]?.request).toMatchObject({
          subtype: 'can_use_tool',
          tool_name: 'AskUserQuestion',
        });
        await pause(600);
        expect(resultsOf(lead.lines)).toHaveLength(1);
        lead.child.stdin.write(allow(cardsOf(lead.lines)[0], 'JSON'));
        await lead.results(2, 'the answer to be passed on');
        expect(lead.geniro.toolCalls().at(-1)).toEqual({
          name: 'answer_agent',
          arguments: { call_id: 'call-7', answer: 'JSON' },
        });
      } finally {
        await lead.close();
      }
    }, 20_000);

    it('leads with --await: asks the user for a question its wait returned', async () => {
      const lead = await play(
        `${STAND_STUB_PROMPTS.teamStates} --await question`,
        (tool, nth) => {
          if (tool !== 'await_agent') {
            return '{"status":"running","call_id":"call-3"}';
          }
          return nth === 1
            ? JSON.stringify({
                status: 'question',
                call_id: 'call-3',
                question: QUESTION,
              })
            : NOTHING_LEFT;
        },
      );
      try {
        await until(() => cardsOf(lead.lines).length === 1, 'the card');
        lead.child.stdin.write(allow(cardsOf(lead.lines)[0], 'CSV'));
        await lead.results(1, 'the turn to end');
        expect(
          lead.geniro.toolCalls().find((call) => call.name === 'answer_agent')
            ?.arguments,
        ).toEqual({ call_id: 'call-3', answer: 'CSV' });
      } finally {
        await lead.close();
      }
    }, 20_000);

    it('agents: calls the reviewer, ends its turn, and reports when woken', async () => {
      const builder = await play(STAND_STUB_PROMPTS.callingTeamMember);
      try {
        await builder.results(1, "the builder's turn to end");
        expect(builder.geniro.toolCalls()).toEqual([
          {
            name: 'call_agent',
            arguments: {
              agent: 'reviewer',
              title: expect.any(String),
              message: expect.stringMatching(
                new RegExp(`^${STAND_STUB_PROMPTS.teamMember} `),
              ),
              mode: 'async',
            },
          },
        ]);
        builder.send('- reviewer has finished call-2.');
        await builder.results(2, 'the report on the wake');
        expect(resultTexts(builder.lines)[1]).toBe('Done: the review is in.');
      } finally {
        await builder.close();
      }
    }, 20_000);

    it('awaiting: calls the reviewer and waits for it inside its open turn', async () => {
      let open = true;
      const builder = await play(
        STAND_STUB_PROMPTS.awaitingTeamMember,
        (tool) =>
          tool === 'await_agent' && !open
            ? NOTHING_LEFT
            : '{"status":"pending","call_id":"call-2"}',
      );
      try {
        await until(
          () => builder.toolNames().includes('await_agent'),
          'the wait to begin',
        );
        expect(builder.toolNames()[0]).toBe('call_agent');
        expect(resultsOf(builder.lines)).toEqual([]);
        open = false;
        await builder.results(1, 'the report once the reviewer is in');
        expect(resultTexts(builder.lines)).toEqual(['Done: the review is in.']);
      } finally {
        await builder.close();
      }
    }, 20_000);

    it('left-command: reports while its background command still runs, which the release ends', async () => {
      const builder = await play(STAND_STUB_PROMPTS.leftCommandTeamMember);
      try {
        await builder.results(1, 'the report');
        expect(
          ofSubtype(builder.lines, 'task_started').map(
            (line) => line.task_type,
          ),
        ).toEqual(['local_bash']);
        await pause(700);
        expect(ofSubtype(builder.lines, 'task_notification')).toEqual([]);
        release();
        await until(
          () => ofSubtype(builder.lines, 'task_notification').length === 1,
          'the command to end at the release',
        );
        expect(ofSubtype(builder.lines, 'task_notification')[0]?.status).toBe(
          'completed',
        );
        expect(resultsOf(builder.lines)).toHaveLength(1);
      } finally {
        await builder.close();
      }
    }, 20_000);

    it('sub-agents: launches two background sub-agents and says no more until the release', async () => {
      const builder = await play(STAND_STUB_PROMPTS.delegatingTeamMember);
      try {
        await builder.results(1, 'the turn to stop talking');
        expect(
          ofSubtype(builder.lines, 'task_started').map((line) => [
            line.task_type,
            line.is_backgrounded,
          ]),
        ).toEqual([
          ['local_agent', true],
          ['local_agent', true],
        ]);
        await pause(700);
        expect(ofSubtype(builder.lines, 'task_notification')).toEqual([]);
        release();
        await builder.results(2, 'the continuation');
        expect(ofSubtype(builder.lines, 'task_notification')).toHaveLength(2);
        expect(resultsOf(builder.lines)[1]).toMatchObject({
          result: 'Both sub-agents are back.',
          origin: { kind: 'task-notification', producer: 'session-task' },
        });
      } finally {
        await builder.close();
      }
    }, 20_000);

    it('question: raises a question card and reports only once it is answered', async () => {
      const builder = await play(STAND_STUB_PROMPTS.askingTeamMember);
      try {
        await until(() => cardsOf(builder.lines).length === 1, 'the card');
        expect(blocks(builder.lines, 'tool_use')[0]?.name).toBe(
          'AskUserQuestion',
        );
        await pause(600);
        expect(resultsOf(builder.lines)).toEqual([]);
        builder.child.stdin.write(allow(cardsOf(builder.lines)[0], 'CSV'));
        await builder.results(1, 'the report');
        expect(blocks(builder.lines, 'tool_result')).toHaveLength(1);
        expect(builder.geniro.toolCalls()).toEqual([]);
      } finally {
        await builder.close();
      }
    }, 20_000);

    it('done: reports at once', async () => {
      const builder = await play(STAND_STUB_PROMPTS.finishedTeamMember);
      try {
        await builder.results(1, 'the report');
        expect(resultTexts(builder.lines)).toEqual(['Done: the work is in.']);
      } finally {
        await builder.close();
      }
    }, 20_000);

    it('failed: exits with an error and no result', async () => {
      await seed(['command-center']);
      const stream = openStub(join(userDataRoot, 'stand-cli', 'claude'));
      let printed = '';
      stream.child.stderr.setEncoding('utf8');
      stream.child.stderr.on('data', (chunk: string) => {
        printed += chunk;
      });
      stream.child.stdin.write(userText(STAND_STUB_PROMPTS.failingTeamMember));
      expect(await stream.exit).toBe(1);
      expect(printed).toContain('fails on purpose');
      expect(resultsOf(stream.lines)).toEqual([]);
    }, 20_000);
  });

  describe('waterfall-figures', () => {
    const RUN = `${PREFIX}waterfall`;

    async function startOf(): Promise<number> {
      const run = await db.em.fork().findOneOrFail(Run, { id: RUN });
      return run.createdAt.getTime();
    }

    function find(
      kind: Item['kind'],
      match: Record<string, unknown>,
      rows: Item[],
    ): Item {
      const found = rows.find(
        (row) =>
          row.kind === kind &&
          Object.entries(match).every(
            ([key, value]) =>
              (JSON.parse(row.payload) as Record<string, unknown>)[key] ===
              value,
          ),
      );
      if (found === undefined) {
        throw new Error(`no ${kind} row matching ${JSON.stringify(match)}`);
      }
      return found;
    }

    it('writes one completed team run whose members are the lead, a builder and a reviewer', async () => {
      await seed(['waterfall-figures']);

      const run = await db.em.fork().findOneOrFail(Run, { id: RUN });
      expect(run).toMatchObject({
        status: 'completed',
        teamId: 'stand-waterfall-team',
        agentKind: null,
        approval: null,
      });
      expect(
        readTeamSnapshot(run.teamSnapshot)?.members.map((member) => member.id),
      ).toEqual(['lead', 'builder', 'reviewer']);
      expect(run.teamBaseSnapshot).toBe(run.teamSnapshot);

      const states = await db.em
        .fork()
        .find(NodeState, { runId: RUN }, { orderBy: { memberId: 'asc' } });
      expect(states.map((state) => [state.memberId, state.agentKind])).toEqual([
        ['builder', 'claude'],
        ['lead', 'claude'],
        ['reviewer', 'claude'],
      ]);
      expect(states.find((state) => state.memberId === 'lead')).toMatchObject({
        promptCacheWarmups: 1,
        promptCacheWarmupCostUsd: 0.05,
      });
    });

    it('puts four approval cards on the transcript, each answered by its own verdict', async () => {
      await seed(['waterfall-figures']);

      const start = await startOf();
      const rows = await itemsOf(RUN);
      const minutes = (row: Item): number =>
        Math.round((row.createdAt.getTime() - start) / 60_000);
      const cards = rows
        .filter((row) => row.kind === 'approval_request')
        .map((request) => {
          const id = (JSON.parse(request.payload) as { id: string }).id;
          return {
            id,
            memberId: request.memberId,
            asked: minutes(request),
            answered: minutes(find('approval_verdict', { id }, rows)),
          };
        });

      expect(cards).toEqual([
        { id: 'stand-wf-card-1', memberId: 'lead', asked: 30, answered: 210 },
        {
          id: 'stand-wf-card-4',
          memberId: 'builder',
          asked: 80,
          answered: 110,
        },
        { id: 'stand-wf-card-2', memberId: 'lead', asked: 180, answered: 225 },
        { id: 'stand-wf-card-3', memberId: 'lead', asked: 360, answered: 380 },
      ]);
    });

    it('stamps each row with the call it is drawn in, as the insert seam does', async () => {
      await seed(['waterfall-figures']);

      const rows = await itemsOf(RUN);
      expect(
        find(
          'status',
          { nodeId: 'builder', status: 'running', callId: 'call-2' },
          rows,
        ).inCall,
      ).toBe('call-2');
      expect(find('turn_complete', { callId: 'call-1' }, rows).inCall).toBe(
        'call-1',
      );
      expect(find('call_result', { callId: 'call-3' }, rows).inCall).toBe(
        'call-3',
      );
      expect(find('tool_call', { id: 'lead-read-1' }, rows).inCall).toBe('');
      expect(
        find('approval_request', { id: 'stand-wf-card-4' }, rows).inCall,
      ).toBe('');
    });

    it('writes the failed attempt and the cancelled turn with their own usage', async () => {
      await seed(['waterfall-figures']);
      const rows = await itemsOf(RUN);

      expect(find('error', { callId: 'call-3' }, rows)).toMatchObject({
        memberId: 'builder',
      });
      expect(
        JSON.parse(find('error', { callId: 'call-3' }, rows).payload),
      ).toMatchObject({
        usage: { costUsd: 0.7, durationMs: 1_200_000 },
      });
      const cancelled = find('turn_cancelled', {}, rows);
      expect(cancelled).toMatchObject({ memberId: 'reviewer' });
      expect(JSON.parse(cancelled.payload)).toEqual({
        usage: { costUsd: 0.3, durationMs: 600_000 },
      });
    });

    it('folds into the spans the popup draws', async () => {
      await seed(['waterfall-figures']);

      const wire = await waterfallOf(RUN);

      expect(
        wire.waits.map((wait) => [wait.memberId, wait.durationMs / 60_000]),
      ).toEqual([
        ['builder', 30],
        ['lead', 180],
        ['lead', 45],
        ['lead', 20],
      ]);
      expect(wire.turns).toHaveLength(8);
      expect(
        wire.turns
          .filter((turn) => turn.outcome !== 'completed')
          .map((turn) => [
            turn.memberId,
            turn.callId,
            turn.outcome,
            turn.costUsd,
          ]),
      ).toEqual([
        ['builder', 'call-3', 'failed', 0.7],
        ['reviewer', null, 'cancelled', 0.3],
      ]);
      expect(wire.calls.map((call) => [call.callId, call.status])).toEqual([
        ['call-1', 'ok'],
        ['call-2', 'ok'],
        ['call-4', 'ok'],
        ['call-3', 'error'],
      ]);
      expect(wire.lanes.map((lane) => [lane.memberId, lane.turns])).toEqual(
        expect.arrayContaining([
          ['lead', 3],
          ['builder', 3],
          ['reviewer', 2],
        ]),
      );

      const minutes = (ms: number | null | undefined): number | null =>
        ms === null || ms === undefined ? null : ms / 60_000;
      expect(wire.totals.costUsd).toBeCloseTo(7.05, 5);
      expect(
        wire.lanes.map((lane) => [lane.memberId, lane.costUsd?.toFixed(2)]),
      ).toEqual(
        expect.arrayContaining([
          ['lead', '1.75'],
          ['builder', '4.20'],
          ['reviewer', '1.10'],
        ]),
      );
      expect(minutes(wire.totals.workedMs)).toBe(255);
      expect(minutes(wire.waitedOnUserMs)).toBe(275);
      expect(
        wire.turns.map((turn) => [
          turn.memberId,
          turn.callId,
          minutes(turn.durationMs),
          minutes(turn.workedMs),
        ]),
      ).toEqual(
        expect.arrayContaining([
          ['lead', null, 240, 45],
          ['builder', 'call-1', 60, 60],
          ['builder', 'call-2', 60, 30],
          ['builder', 'call-3', 20, 20],
          ['reviewer', 'call-4', 40, 40],
          ['reviewer', null, 10, 10],
        ]),
      );
    });

    it('settles every turn it opens, as the executor does, so a finished run shows no member working', async () => {
      await seed(['waterfall-figures']);

      const last = new Map<string, string>();
      for (const row of await itemsOf(RUN)) {
        if (row.kind !== 'status') {
          continue;
        }
        const payload = JSON.parse(row.payload) as {
          status: string;
          callId?: string;
        };
        last.set(`${row.memberId}#${payload.callId ?? ''}`, payload.status);
      }

      expect(Object.fromEntries(last)).toEqual({
        'lead#': 'completed',
        'builder#call-1': 'completed',
        'builder#call-2': 'completed',
        'builder#call-3': 'failed',
        'reviewer#call-4': 'completed',
        'reviewer#': 'cancelled',
      });
    });

    it('replaces its member rows on a second seed rather than doubling them', async () => {
      await seed(['waterfall-figures']);
      const rowsAfterFirst = (await itemsOf(RUN)).length;

      await seed(['waterfall-figures']);

      expect(await db.em.fork().count(NodeState, { runId: RUN })).toBe(3);
      expect((await itemsOf(RUN)).length).toBe(rowsAfterFirst);
    });
  });

  describe('the team in the library', () => {
    it('is put there for the board states too, whose project runs as it', async () => {
      await seed(['board-states']);

      expect(
        (await new TeamStoreService({ teamsDir: libraryDir }).list()).map(
          (summary) => summary.slug,
        ),
      ).toEqual([LIBRARY_TEAM]);
    });

    it('is listed under its slug, carrying the document its run was made from', async () => {
      await seed(['waterfall-figures']);

      const store = new TeamStoreService({ teamsDir: libraryDir });
      const listed = await store.list();
      expect(listed).toEqual([
        expect.objectContaining({ slug: LIBRARY_TEAM, name: 'Figures team' }),
      ]);
      const { team } = await store.get(LIBRARY_TEAM);
      const run = await db.em.fork().findOneOrFail(Run, { id: TEAM });
      expect(teamSnapshotOf(team)).toBe(run.teamSnapshot);
    });

    it('is replaced by a second seed rather than listed twice', async () => {
      await seed(['waterfall-figures']);
      await seed(['waterfall-figures']);

      expect(
        await new TeamStoreService({ teamsDir: libraryDir }).list(),
      ).toHaveLength(1);
    });
  });

  describe('agent-authored', () => {
    it('files a document, a proposed one and a pending change under the agents that wrote them', async () => {
      await seed(['agent-authored']);

      const em = db.em.fork();
      const documents = await em.find(
        KnowledgeDocument,
        { id: { $like: `${PREFIX}%` } },
        { orderBy: { handle: 'asc' } },
      );
      expect(
        documents.map((row) => [row.handle, row.status, row.sourceAgentKind]),
      ).toEqual([
        ['commit-style', 'active', 'cursor-agent'],
        ['release-checklist', 'active', 'claude'],
        ['review-etiquette', 'proposed', 'claude'],
      ]);
      const pending = await em.find(
        KnowledgeRevision,
        { id: { $like: `${PREFIX}%` }, status: 'pending' },
        { orderBy: { handle: 'asc' } },
      );
      expect(
        pending.map((row) => [row.handle, row.baseRev, row.sourceAgentKind]),
      ).toEqual([
        ['release-checklist', 1, 'cursor-agent'],
        ['review-etiquette', 0, 'claude'],
      ]);
    });

    it('lists two past system analyses, each on the CLI that ran it', async () => {
      await seed(['agent-authored']);

      const em = db.em.fork();
      const analyses = await new RunDao(em).listSystemAnalyses(
        { limit: 5 },
        em,
      );
      expect(analyses.map((run) => [run.status, run.agentKind])).toEqual([
        ['completed', 'claude'],
        ['completed', 'cursor-agent'],
      ]);
    });

    it('marks a member of the library team under a judge on another CLI', async () => {
      await seed(['agent-authored']);

      const marks = await db.em
        .fork()
        .find(MemberAssessmentRecord, { id: { $like: `${PREFIX}%` } });
      expect(
        marks.map((row) => [
          row.slug,
          row.memberId,
          row.judgeAgent,
          row.judgeModel,
        ]),
      ).toEqual([['stand-analysis-team', 'lead', 'cursor-agent', 'gpt-5']]);
      expect(
        (await new TeamStoreService({ teamsDir: libraryDir }).list()).map(
          (summary) => summary.slug,
        ),
      ).toEqual(['stand-analysis-team']);
    });

    it('is replaced by a second seed rather than doubled', async () => {
      await seed(['agent-authored']);
      await seed(['agent-authored']);

      const em = db.em.fork();
      expect(
        await em.count(KnowledgeDocument, { id: { $like: `${PREFIX}%` } }),
      ).toBe(3);
      expect(
        await em.count(KnowledgeRevision, { id: { $like: `${PREFIX}%` } }),
      ).toBe(3);
      expect(
        await em.count(MemberAssessmentRecord, { id: { $like: `${PREFIX}%` } }),
      ).toBe(1);
    });
  });

  describe('worked time of a chat and a team run with a card held', () => {
    beforeEach(async () => {
      await seed(['waterfall-figures']);
      await bootSweep();
    });

    /** The stand's boot sweep, run once per seeded run as on a fresh profile. */
    async function bootSweep(): Promise<void> {
      const em = db.em.fork();
      const sweep = new HeldWorkSweepService(
        heldWorkOf(em),
        new UsageEventDao(em),
        new ItemDao(em),
        em,
      );
      for (const runId of await standRunIds()) {
        await sweep.sweepRun(runId);
      }
    }

    it('the chat totals its worked time net of the card, as its waterfall does: 50 of 3 h 20 m CLI time', async () => {
      const run = await db.em.fork().findOneOrFail(Run, { id: CHAT });
      const figures = await waterfallOf(CHAT);
      const totals = await chatMetricsOf(db.em.fork()).readTotals(CHAT);

      expect(run.workedMs).toBe(12_000_000);
      expect(minutesOf(figures.totals.workedMs)).toBe(50);
      expect(totals.workedMs).toBe(figures.totals.workedMs);
    });

    it('each member of the team run serves the worked time its lane shows', async () => {
      const figures = await waterfallOf(TEAM);
      const nodes = await teamExecutorOf(db.em.fork()).getNodeStates(TEAM);

      expect(
        figures.lanes.map((lane) => [lane.memberId, minutesOf(lane.workedMs)]),
      ).toEqual(
        expect.arrayContaining([
          ['lead', 95],
          ['builder', 110],
          ['reviewer', 50],
        ]),
      );
      expect(
        Object.fromEntries(
          figures.lanes.map((lane) => [lane.memberId, lane.workedMs]),
        ),
      ).toEqual(
        Object.fromEntries(
          figures.lanes.map((lane) => [
            lane.memberId,
            nodes.find((node) => node.memberId === lane.memberId)?.workedMs,
          ]),
        ),
      );
      for (const node of nodes) {
        expect(node.totals.workedMs).toBe(node.workedMs);
      }
      const nodeOf = (memberId: string) =>
        nodes.find((node) => node.memberId === memberId);
      expect(minutesOf(nodeOf('lead')?.mainTotals.workedMs)).toBe(95);
      expect(minutesOf(nodeOf('reviewer')?.mainTotals.workedMs)).toBe(10);
      expect(
        nodeOf('builder')?.callFigures.map((call) => [
          call.callId,
          minutesOf(call.totals.workedMs),
        ]),
      ).toEqual([
        ['call-1', 60],
        ['call-2', 30],
        ['call-3', 20],
      ]);
    });

    it('serves its statistics for its slug after the boot sweep: this run, member by member as the lanes show', async () => {
      const wire = await teamStatsOf(db.em.fork()).read(LIBRARY_TEAM);

      expect(wire.runs).toBe(1);
      expect(minutesOf(wire.workedMs)).toBe(255);
      expect(
        wire.byMember.map((member) => [
          member.memberId,
          minutesOf(member.workedMs),
        ]),
      ).toEqual(
        expect.arrayContaining([
          ['lead', 95],
          ['builder', 110],
          ['reviewer', 50],
        ]),
      );
    });

    it("a card of one parallel call takes nothing out of its sibling call's turn", async () => {
      const rows = await itemsOf(TEAM);
      const seqOfTurn = (callId: string): number =>
        rows.find(
          (row) =>
            row.kind === 'turn_complete' &&
            (JSON.parse(row.payload) as { callId?: string }).callId === callId,
        )?.seq ?? -1;
      const ledgerOf = (callId: string) =>
        db.em
          .fork()
          .findOneOrFail(UsageEvent, { runId: TEAM, seq: seqOfTurn(callId) });

      expect((await ledgerOf('call-1')).heldMs ?? 0).toBe(0);
      expect((await ledgerOf('call-2')).heldMs).toBe(30 * 60_000);
    });

    it('the Stats period totals both runs to the minutes their waterfalls show', async () => {
      const day = 24 * 60 * 60_000;
      const usage = await statsServiceOf(db.em.fork()).usage(
        new Date(Date.now() - day).toISOString(),
        new Date(Date.now() + day).toISOString(),
      );
      const waterfalls = [await waterfallOf(CHAT), await waterfallOf(TEAM)];

      expect(usage.totals.workedMs).toBe(
        waterfalls.reduce(
          (sum, figures) => sum + (figures.totals.workedMs ?? 0),
          0,
        ),
      );
      expect(minutesOf(usage.totals.workedMs)).toBe(305);
    });

    it('the export of the team run serves the builder 3 turns and $4.20, and call-3 $0.70', async () => {
      const exported = await chatExportOf(db.em.fork()).export(TEAM);
      const builder = exported.nodes.find(
        (node) => node.memberId === 'builder',
      );

      expect(builder?.turns).toBe(3);
      expect(builder?.costUsd).toBeCloseTo(4.2);
      expect(
        exported.calls.find((call) => call.callId === 'call-3')?.costUsd,
      ).toBeCloseTo(0.7);
    });
  });
});
