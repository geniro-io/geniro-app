import { createHash } from 'node:crypto';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { clearSecrets, registerSecret } from '../../diagnostics/utils/redact';
import type { McpCallContext } from '../../mcp/mcp.types';
import { ReadAnalyzedThreadTool } from '../../mcp/tools/read-analyzed-thread/read-analyzed-thread.tool';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectInstructionChange } from '../../projects/entity/project-instruction-change.entity';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import { AgentFlag } from '../../runs/entity/agent-flag.entity';
import { Goal } from '../../runs/entity/goal.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { WallTurn } from '../../runs/entity/wall-turn.entity';
import type { ItemKind } from '../../runs/runs.types';
import { UsageEvent } from '../../stats/entity/usage-event.entity';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import { TeamSchema } from '../../teams/teams.types';
import { teamVersionOf } from '../../teams/utils/team-version';
import { kindRowsPassthrough } from '../__tests__/kind-rows-passthrough';
import { claudeToolCallMetric } from '../adapters/claude/utils/claude-mcp-tool-name.utils';
import type {
  AnalysedTeam,
  AnalysisSource,
  PullRequestLifecycle,
  RecommendationItem,
  RecommendationsTeamPopulation,
} from '../chat.types';
import { AgentFlagDao } from '../dao/agent-flag.dao';
import { GoalDao } from '../dao/goal.dao';
import { ItemDao } from '../dao/item.dao';
import { NodeStateDao } from '../dao/node-state.dao';
import { RunDao } from '../dao/run.dao';
import { WallTurnDao } from '../dao/wall-turn.dao';
import { systemAnalysisTurn } from '../utils/analysed-runs';
import { ReadTimeSpent } from '../utils/before-deadline';
import type { FailureRetry } from '../utils/failure-retry';
import { HOST_MCP_SERVER_NAME } from '../utils/host-question';
import { toolCallHandBackMs } from '../utils/tool-call-hand-back';
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import { AnalysisBroker } from './analysis.broker';
import { checkItems, isProjectFolder } from './analysis-reports.service';
import { ChatWaterfallService } from './chat-waterfall.service';
import type { HeldWorkService } from './held-work.service';
import type { ItemCallIndexService } from './item-call-index.service';
import type { PolledSpendService } from './polled-spend.service';
import type {
  PullRequestAfterDoneService,
  RunPullRequestLife,
} from './pull-request-after-done.service';
import { RunOutcomeHistoryService } from './run-outcome-history.service';
import {
  fitToBudget,
  ITEM_TEXT_CHARS,
  LIFECYCLE_READ_MARGIN_MS,
  OVERVIEW_BYTES,
  PAGE_BYTES,
  ThreadReaderService,
} from './thread-reader.service';
import { ThreadTimelineService } from './thread-timeline.service';

const T0 = Date.parse('2026-10-14T09:00:00.000Z');

describe('fitToBudget', () => {
  const entries = (count: number, size: number, fill: string): string[] =>
    Array.from({ length: count }, () => fill.repeat(size));

  it('shrinks a lastResort list only once every ordinary list is down to one entry', () => {
    const fitted = fitToBudget(
      { ordinary: entries(20, 100, 'o'), last: entries(2, 2_000, 'l') },
      ['ordinary'],
      2_500,
      ['last'],
    );

    expect(fitted.ordinary).toHaveLength(1);
    expect(fitted.last).toHaveLength(1);
    expect(fitted.shortened).toEqual({ ordinary: '1 of 20', last: '1 of 2' });
  });

  it('leaves a lastResort list whole while an ordinary list can still drop an entry', () => {
    const fitted = fitToBudget(
      { ordinary: entries(20, 100, 'o'), last: entries(4, 1, 'a') },
      ['ordinary'],
      500,
      ['last'],
    );

    const kept = (fitted.ordinary as unknown[]).length;
    expect(kept).toBeGreaterThan(1);
    expect(fitted.last).toHaveLength(4);
    expect(fitted.shortened).toEqual({ ordinary: `${kept} of 20` });
  });
});

describe('ThreadReaderService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let reader: ThreadReaderService;
  let itemDao: ItemDao;
  let runDao: RunDao;
  let wallTurns: WallTurnDao;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [
          Run,
          Item,
          NodeState,
          WallTurn,
          Goal,
          AgentFlag,
          Project,
          ProjectInstructionChange,
          Task,
          UsageEvent,
        ],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  function newReader(
    lives?: PullRequestAfterDoneService,
    held?: Pick<HeldWorkService, 'turnHoldsOf'>,
    toolCallDeadlinesMs: readonly number[] = [60_000, 300_000],
  ): ThreadReaderService {
    const em = orm.em.fork();
    itemDao = new ItemDao(em);
    wallTurns = new WallTurnDao(em);
    runDao = new RunDao(em);
    const waterfall = new ChatWaterfallService(
      em,
      itemDao,
      new NodeStateDao(em),
      runDao,
      { pollsSpend: () => false } as unknown as PolledSpendService,
      kindRowsPassthrough(itemDao),
    );
    return new ThreadReaderService(
      em,
      runDao,
      itemDao,
      new ThreadTimelineService(em, waterfall, itemDao, {
        ensureIndexed: () => Promise.resolve(),
        stampEpochOf: () => 0,
      } as unknown as ItemCallIndexService),
      {
        for: (agent: string) => ({
          userInstructionsFile: (configDir: string | null) => ({
            path: `${configDir ?? `home-of-${agent}`}/RULES.md`,
          }),
          toolCallMetric: claudeToolCallMetric,
        }),
        all: () =>
          new Map([['claude', { toolCallMetric: claudeToolCallMetric }]]),
        shortestToolCallDeadlineMs: () => Math.min(...toolCallDeadlinesMs),
      } as unknown as AgentAdapterRegistry,
      wallTurns,
      new RunOutcomeHistoryService(em, itemDao, {
        all: () =>
          new Map([
            [
              'claude',
              { getConfig: () => ({ questionToolName: 'AskUserQuestion' }) },
            ],
          ]),
      } as unknown as AgentAdapterRegistry),
      kindRowsPassthrough(itemDao),
      new ProjectScopeService(em, new TaskDao(em), new ProjectDao(em), {
        rootsOf: async (cwds: Iterable<string | null>) =>
          new Map(
            [...cwds]
              .filter((cwd): cwd is string => cwd !== null)
              .map((cwd) => [cwd, cwd]),
          ),
      } as unknown as ProjectRootsService),
      new ProjectInstructionChangeDao(em),
      new GoalDao(em),
      lives,
      new AgentFlagDao(em),
      held as HeldWorkService | undefined,
    );
  }

  beforeEach(async () => {
    await orm.schema.clear();
    reader = newReader();
    const run = new Run();
    run.id = 'source';
    run.title = 'Slow thread';
    run.status = 'completed';
    run.agentKind = 'claude';
    run.cwd = '/tmp/project';
    const fork = orm.em.fork();
    fork.persist(run);
    await fork.flush();
  });

  afterEach(() => {
    clearSecrets();
  });

  async function insert(
    seq: number,
    kind: ItemKind,
    payload: unknown,
    seconds: number,
    memberId?: string,
  ): Promise<void> {
    const fork = orm.em.fork();
    const at = new Date(T0 + seconds * 1000);
    fork.create(Item, {
      runId: 'source',
      seq,
      kind,
      payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
      ...(kind === 'message' ? { role: 'user' } : {}),
      ...(memberId === undefined ? {} : { memberId }),
      createdAt: at,
      updatedAt: at,
    });
    await fork.flush();
  }

  describe('view=project', () => {
    async function bindSource(
      project: Partial<Project>,
      snapshot: string | null,
    ): Promise<void> {
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Project(), {
          id: 'p-billing',
          name: 'Billing',
          folder: '/tmp/project',
          taskKey: 'BIL',
          ...project,
        }),
      );
      const run = await fork.findOneOrFail(Run, 'source');
      run.projectId = 'p-billing';
      run.projectSource = 'folder';
      run.projectInstructions = snapshot;
      await fork.flush();
    }

    it('returns current text, differing snapshot and changes, masked', async () => {
      registerSecret('tok-SECRET-1234', 'deploy key');
      await bindSource(
        {
          instructions: 'Use pnpm. Deploy key tok-SECRET-1234.',
          instructionsRevision: 3,
        },
        'Project: Billing\n\nUse yarn.',
      );
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new ProjectInstructionChange(), {
          projectId: 'p-billing',
          changedAt: new Date(T0),
          field: 'instructions',
          source: 'analysis',
          previous: 'Use yarn.',
          next: 'Use pnpm.',
          recommendationIds: JSON.stringify(['P-1']),
          chatRunId: 'analysis-1',
        }),
      );
      await fork.flush();

      const answer = await reader.read(
        { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
        { view: 'project' },
      );

      expect(JSON.stringify(answer)).not.toContain('tok-SECRET-1234');
      expect(answer.projects).toEqual([
        expect.objectContaining({
          projectId: 'p-billing',
          name: 'Billing',
          key: 'BIL',
          instructionsRevision: 3,
          description: null,
          instructionsChars: 'Use pnpm. Deploy key tok-SECRET-1234.'.length,
          instructionsMaxChars: 20_000,
          instructionBlocks: [
            {
              id: 'instructions',
              title: 'Instructions',
              text: expect.stringMatching(/^Use pnpm\. Deploy key /),
            },
          ],
          runs: [
            expect.objectContaining({
              runId: 'source',
              startedWith: 'Project: Billing\n\nUse yarn.',
            }),
          ],
          changes: [
            expect.objectContaining({
              field: 'instructions',
              by: 'analysis',
              previous: 'Use yarn.',
              next: 'Use pnpm.',
              recommendationIds: ['P-1'],
            }),
          ],
        }),
      ]);
    });

    it('reads a start copy that differs only by the project’s old name as the same text', async () => {
      await bindSource(
        { name: 'Billing', instructions: 'Use pnpm.' },
        'Project: Payments\n\nUse pnpm.',
      );

      const answer = await reader.read(
        { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
        { view: 'project' },
      );

      expect(answer.projects).toEqual([
        expect.objectContaining({
          runs: [
            expect.objectContaining({ startedWith: 'the same text as now' }),
          ],
        }),
      ]);
    });

    it('lists every project a team analysis’s runs belong to', async () => {
      await bindSource({ instructions: 'Use pnpm.' }, null);
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Project(), {
          id: 'p-ledger',
          name: 'Ledger',
          folder: '/tmp/ledger',
          taskKey: 'LED',
        }),
      );
      fork.persist(
        Object.assign(new Run(), {
          id: 'other',
          title: 'Ledger run',
          status: 'completed',
          agentKind: 'claude',
          cwd: '/tmp/ledger',
          projectId: 'p-ledger',
          projectSource: 'explicit',
        }),
      );
      await fork.flush();

      const answer = await reader.read(
        {
          sourceRunId: 'source',
          snapshotSeq: 0,
          sourceWorking: false,
          team: {
            slug: 'crew',
            runs: [
              { runId: 'source', snapshotSeq: 0, working: false },
              { runId: 'other', snapshotSeq: 0, working: false },
            ],
          },
        },
        { view: 'project' },
      );

      expect(
        (answer.projects as { projectId: string; runs: { runId: string }[] }[])
          .map((project) => [
            project.projectId,
            project.runs.map((run) => run.runId),
          ])
          .sort(),
      ).toEqual([
        ['p-billing', ['source']],
        ['p-ledger', ['other']],
      ]);
    });

    it('lists every live project under localProjects, the analysed one marked, a deleted one left out and a long description clipped', async () => {
      await bindSource({ instructions: 'Use pnpm.' }, null);
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Project(), {
          id: 'p-ledger',
          name: 'Ledger',
          folder: '/tmp/ledger',
          taskKey: 'LED',
          description: 'L'.repeat(400),
        }),
      );
      fork.persist(
        Object.assign(new Project(), {
          id: 'p-gone',
          name: 'Gone',
          folder: '/tmp/gone',
          taskKey: 'GON',
          deletedAt: new Date(T0),
        }),
      );
      await fork.flush();

      const answer = await reader.read(
        { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
        { view: 'project' },
      );

      expect(answer.localProjects).toEqual([
        {
          projectId: 'p-billing',
          key: 'BIL',
          name: 'Billing',
          folder: '/tmp/project',
          description: null,
          analysed: true,
        },
        {
          projectId: 'p-ledger',
          key: 'LED',
          name: 'Ledger',
          folder: '/tmp/ledger',
          description: `${'L'.repeat(300)}… [list_projects project=p-ledger]`,
        },
      ]);
      expect(answer).not.toHaveProperty('localProjectsLeftOut');
      expect(answer.next).toContain(
        '`localProjects` is every project on this Mac',
      );
    });

    it('lists localProjects when the runs belong to no project, past 40 counting the rest', async () => {
      const fork = orm.em.fork();
      for (let at = 0; at < 42; at += 1) {
        fork.persist(
          Object.assign(new Project(), {
            id: `p-${at}`,
            name: `Project ${at}`,
            folder: `/tmp/many/${at}`,
            taskKey: `K${at}`,
          }),
        );
      }
      await fork.flush();

      const answer = await reader.read(
        { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
        { view: 'project' },
      );

      expect(answer.projects).toEqual([]);
      expect(answer.localProjects).toHaveLength(40);
      expect(answer.localProjectsLeftOut).toBe(2);
      expect(
        (answer.localProjects as Record<string, unknown>[]).some(
          (project) => 'analysed' in project,
        ),
      ).toBe(false);
    });

    it('lists the folders an external item may name: one from localProjects passes checkItems, any other is refused', async () => {
      const listed = realpathSync(mkdtempSync(join(tmpdir(), 'listed-')));
      const unlisted = realpathSync(mkdtempSync(join(tmpdir(), 'unlisted-')));
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Project(), {
          id: 'p-tool',
          name: 'Tool',
          folder: listed,
          taskKey: 'TOO',
          description: 'The CLI the runs call.',
        }),
      );
      await fork.flush();
      const scope = new ProjectScopeService(
        orm.em.fork(),
        new TaskDao(orm.em.fork()),
        new ProjectDao(orm.em.fork()),
        {} as ProjectRootsService,
      );

      const answer = await reader.read(
        { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
        { view: 'project' },
      );
      const folder = (answer.localProjects as { folder: string }[])[0]!.folder;
      const external = (location: string) =>
        ({
          id: 'X-1',
          target: 'external',
          kind: 'code',
          title: 'Fix the tool',
          territory: 'process',
          change: 'Make the tool check its input.',
          location,
          evidence: [],
        }) as unknown as RecommendationItem;
      const locationProblems = async (location: string) =>
        checkItems(
          { hotspots: [], items: [external(location)] },
          'chat',
          true,
          new Set(),
          new Set(),
          false,
          isProjectFolder(await scope.liveFolders()),
        ).filter((problem) => problem.startsWith('X-1: location'));

      expect(folder).toBe(listed);
      expect(await locationProblems(folder)).toEqual([]);
      expect(await locationProblems(unlisted)).toEqual([
        expect.stringContaining(
          'find the project that holds that program or tool under `localProjects` in view=project and send its `folder`',
        ),
      ]);
    });

    it('names a run in no project, and the overview names the run’s project', async () => {
      const none = await reader.read(
        { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
        { view: 'project' },
      );
      expect(none).toMatchObject({
        projects: [],
        runsWithoutProject: ['source'],
      });

      await bindSource({ instructions: 'Use pnpm.' }, null);
      await insert(0, 'message', { text: 'go' }, 0);
      const overview = await reader.read(
        { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
        { view: 'overview' },
      );
      expect(overview.source).toMatchObject({
        project: { id: 'p-billing', name: 'Billing' },
      });
    });
  });

  it('times tool calls in the overview and keeps it inside its budget', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'tool_call', { id: 't1', name: 'Bash' }, 1);
    await insert(2, 'tool_result', { id: 't1', output: 'done' }, 91);
    await insert(3, 'turn_complete', { usage: { durationMs: 95_000 } }, 96);

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 3, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.source).toMatchObject({ kind: 'chat', title: 'Slow thread' });
    expect(answer.slowestTools).toEqual([
      expect.objectContaining({ seq: 1, name: 'Bash', ms: 90_000 }),
    ]);
    expect(answer.timing).toMatchObject({ wallMs: 96_000, toolCalls: 1 });
    expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThanOrEqual(
      OVERVIEW_BYTES,
    );
  });

  it("serves each member's worked time summed over its parallel conversations beside its wall time in turns", async () => {
    const fork = orm.em.fork();
    const run = await fork.findOneOrFail(Run, 'source');
    run.teamId = 'team';
    run.agentKind = null;
    await fork.flush();
    await insert(0, 'message', { text: 'go' }, 0);
    for (const [seq, callId] of [
      [1, 'call-1'],
      [2, 'call-2'],
    ] as const) {
      await insert(
        seq,
        'turn_complete',
        { callId, usage: { durationMs: 60_000 } },
        70,
        'dev',
      );
    }

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 2, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.nodes).toEqual([
      expect.objectContaining({
        node: 'dev',
        workedMs: 120_000,
        inTurnsMs: 60_000,
      }),
    ]);
  });

  it("adds a chat's wall-measured turns through the snapshot to its worked time", async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'turn_complete', { usage: { durationMs: 95_000 } }, 96);
    await insert(2, 'turn_complete', { usage: { costUsd: 0.1 } }, 120);
    await insert(3, 'turn_complete', { usage: { costUsd: 0.1 } }, 150);
    await wallTurns.record('source', [
      { seq: 2, memberId: null, ms: 20_000 },
      { seq: 3, memberId: null, ms: 7_000 },
    ]);

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 2, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.nodes).toEqual([
      expect.objectContaining({ workedMs: 115_000 }),
    ]);
  });

  async function flag(
    runId: string,
    seq: number,
    summary: string,
    extra: Partial<AgentFlag> = {},
  ): Promise<void> {
    const fork = orm.em.fork();
    fork.persist(
      Object.assign(new AgentFlag(), {
        handle: `F-${String(seq).padStart(6, '0')}`,
        runId,
        seq,
        occurredAt: new Date(T0 + seq * 1000),
        memberId: null,
        runKind: 'chat',
        cost: 'work',
        category: 'geniro_tool',
        minutesLost: 10,
        summary,
        ...extra,
      }),
    );
    await fork.flush();
  }

  it('leads the overview with the flags raised up to the snapshot', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'tool_call', { id: 't1', name: 'Bash' }, 1);
    await insert(2, 'turn_complete', { usage: { durationMs: 2_000 } }, 2);
    await flag('source', 1, 'The board tool lost my card', {
      memberId: 'dev',
      callId: 'call-1',
      detail: 'Filed it twice.',
    });
    await flag('source', 2, 'User rejected the plan', {
      cost: 'disagreement',
      category: 'user_instructions',
      minutesLost: null,
    });
    await flag('source', 0, 'Team run interrupted: the daemon crashed', {
      automatic: true,
      autoCause: 'interrupted:crash',
    });
    // Raised after the analysis began: outside its snapshot.
    await flag('source', 5, 'Later problem');

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 2, sourceWorking: false },
      { view: 'overview' },
    );

    expect(Object.keys(answer)[0]).toBe('flags');
    expect(answer.flags).toEqual([
      {
        handle: 'F-000000',
        seq: 0,
        at: new Date(T0).toISOString(),
        cost: 'work',
        category: 'geniro_tool',
        minutesLost: 10,
        summary: 'Team run interrupted: the daemon crashed',
        automatic: true,
      },
      {
        handle: 'F-000001',
        seq: 1,
        at: new Date(T0 + 1000).toISOString(),
        node: 'dev',
        callId: 'call-1',
        cost: 'work',
        category: 'geniro_tool',
        minutesLost: 10,
        summary: 'The board tool lost my card',
        detail: 'Filed it twice.',
        automatic: false,
      },
      {
        handle: 'F-000002',
        seq: 2,
        at: new Date(T0 + 2000).toISOString(),
        node: 'agent',
        cost: 'disagreement',
        category: 'user_instructions',
        summary: 'User rejected the plan',
        automatic: false,
      },
    ]);
    expect(answer.next).toMatch(/^Start from the flags above/);
    expect(answer.next).toContain('marked automatic, one geniro recorded');
  });

  it('names whose instructions a flag is about as the agent’s claim, and leaves the key out for a flag recorded before it', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await flag('source', 0, 'The team rule demanded fresh confirmation', {
      cost: 'disagreement',
      category: 'user_instructions',
      minutesLost: null,
      instructionSource: 'team',
      sourceRef: 'dev-team',
    });
    await flag('source', 1, 'An instruction conflicted', {
      cost: 'disagreement',
      category: 'user_instructions',
      minutesLost: null,
      instructionSource: 'unknown',
    });
    await flag('source', 2, 'Recorded before the source existed', {
      cost: 'disagreement',
      category: 'user_instructions',
      minutesLost: null,
    });

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 2, sourceWorking: false },
      { view: 'overview' },
    );

    expect(
      (answer.flags as Record<string, unknown>[]).map((row) => [
        row.summary,
        row.sourceClaim,
      ]),
    ).toEqual([
      [
        'The team rule demanded fresh confirmation',
        { source: 'team', ref: 'dev-team' },
      ],
      ['An instruction conflicted', { source: 'unknown', ref: null }],
      ['Recorded before the source existed', undefined],
    ]);
    expect(
      Object.keys((answer.flags as Record<string, unknown>[])[2]!),
    ).not.toContain('sourceClaim');
  });

  it('never cuts the flags to fit the overview’s budget', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    for (let i = 0; i < 60; i += 1) {
      await insert(
        1 + i * 2,
        'tool_call',
        { id: `t${i}`, name: `Tool${i}` },
        i,
      );
      await insert(2 + i * 2, 'tool_result', { id: `t${i}` }, i + 1);
    }
    for (let seq = 1; seq <= 10; seq += 1) {
      await flag('source', seq, `Problem ${seq}`, {
        detail: 'd'.repeat(1_500),
      });
    }

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 120, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.shortened).toBeDefined();
    expect(answer.flags).toHaveLength(10);
    expect((answer.flags as { detail: string }[])[9]?.detail).toHaveLength(
      1_500,
    );
  });

  const SIXTY = {
    sourceRunId: 'source',
    snapshotSeq: 80,
    sourceWorking: false,
  };

  /** A thread with 60 long flags and enough tool calls to fill the other lists. */
  async function sixtyFlags(): Promise<string[]> {
    await insert(0, 'message', { text: 'go' }, 0);
    for (let i = 0; i < 40; i += 1) {
      await insert(
        1 + i * 2,
        'tool_call',
        { id: `t${i}`, name: `Tool${i}` },
        i,
      );
      await insert(2 + i * 2, 'tool_result', { id: `t${i}` }, i + 1);
    }
    const handles: string[] = [];
    for (let seq = 1; seq <= 60; seq += 1) {
      await flag('source', seq, `Problem ${seq}`, {
        detail: 'd'.repeat(1_500),
      });
      handles.push(`F-${String(seq).padStart(6, '0')}`);
    }
    return handles;
  }

  /** Follows a chunked overview's `next`, every field of it, to the joined answer. */
  async function joinedOverview(
    first: Record<string, unknown>,
  ): Promise<{ flags: { handle: string }[]; toolTotals: unknown[] }> {
    const parts = [first];
    while (parts.at(-1)!.lastPart !== true && parts.length < 100) {
      const next = parts.at(-1)!.next as Record<string, unknown>;
      parts.push(await reader.read(SIXTY, { view: 'overview', ...next }));
    }
    for (const part of parts) {
      expect(part.pageKind).toBe('jsonChunk');
      expect(Buffer.byteLength(JSON.stringify(part))).toBeLessThanOrEqual(
        PAGE_BYTES,
      );
    }
    return JSON.parse(parts.map((part) => part.text as string).join('')) as {
      flags: { handle: string }[];
      toolTotals: unknown[];
    };
  }

  it('serves all of 60 flags, in parts of one page each, and keeps the rest of the overview', async () => {
    const handles = await sixtyFlags();

    const answer = await joinedOverview(
      await reader.read(SIXTY, { view: 'overview' }),
    );

    expect(answer.flags.map((row) => row.handle)).toEqual(handles);
    expect(answer.toolTotals.length).toBeGreaterThan(1);
  });

  it('asks to start again rather than cut a later part from another overview once the first was dropped', async () => {
    await sixtyFlags();
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000_000);
      const first = await reader.read(SIXTY, { view: 'overview' });
      now.mockReturnValue(1_000_000 + 6 * 60_000);

      const later = await reader.read(SIXTY, {
        view: 'overview',
        ...(first.next as Record<string, unknown>),
      });

      expect(later.error).toBe('OVERVIEW_CHANGED');
      expect(later).not.toHaveProperty('text');
    } finally {
      now.mockRestore();
    }
  });

  it('asks to start again when a newer read of the same overview replaced the one being paged', async () => {
    const handles = await sixtyFlags();
    const first = await reader.read(SIXTY, { view: 'overview' });
    const fork = orm.em.fork();
    (await fork.findOneOrFail(Run, { id: 'source' })).title = 'Renamed thread';
    await fork.flush();
    const newer = await reader.read(SIXTY, { view: 'overview' });

    const stale = await reader.read(SIXTY, {
      view: 'overview',
      ...(first.next as Record<string, unknown>),
    });

    expect(stale.error).toBe('OVERVIEW_CHANGED');
    expect(
      (await joinedOverview(newer)).flags.map((row) => row.handle),
    ).toEqual(handles);
  });

  it('reads no flags in a thread whose agents raised none', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'overview' },
    );
    expect(answer.flags).toEqual([]);
    expect(answer.next).not.toContain('flags above');
  });

  it('counts the team notes up to the snapshot and points at them only when there are some', async () => {
    const note = {
      kind: 'fact',
      text: 'CI is ubuntu',
      memberId: 'a',
      conversationId: null,
    };
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'team_note', note, 1);
    await insert(2, 'team_note', { ...note, kind: 'pitfall' }, 2);
    await insert(3, 'turn_complete', { usage: { durationMs: 3_000 } }, 3);
    // Written after the analysis began: outside its snapshot.
    await insert(4, 'team_note', note, 4);

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 3, sourceWorking: false },
      { view: 'overview' },
    );
    expect(answer.teamNotes).toBe(2);
    expect(answer.next).toContain('kinds=["team_note"]');

    const before = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'overview' },
    );
    expect(before.teamNotes).toBe(0);
    expect(before.next).not.toContain('team_note');
  });

  it('quotes the current pitfall notes up to the snapshot, newest first and clipped', async () => {
    const note = (kind: string, text: string, supersedes?: number) => ({
      kind,
      text,
      nodeId: 'dev',
      conversationId: null,
      ...(supersedes === undefined ? {} : { supersedes }),
    });
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'team_note', note('pitfall', 'old way round'), 1);
    await insert(2, 'team_note', note('fact', 'CI is ubuntu'), 2);
    await insert(3, 'team_note', note('pitfall', 'the right way round', 1), 3);
    await insert(4, 'team_note', note('pitfall', `long ${'x'.repeat(900)}`), 4);
    await insert(5, 'turn_complete', { usage: { durationMs: 3_000 } }, 5);
    await insert(6, 'team_note', note('pitfall', 'after the snapshot'), 6);

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 5, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.pitfallNotes).toBe(2);
    const pitfalls = answer.pitfalls as {
      seq: number;
      by: string;
      text: string;
    }[];
    expect(pitfalls.map(({ seq, by }) => ({ seq, by }))).toEqual([
      { seq: 4, by: 'dev' },
      { seq: 3, by: 'dev' },
    ]);
    expect(pitfalls[1]!.text).toBe('the right way round');
    expect(pitfalls[0]!.text).toMatch(
      /^long x+… \[\+505 chars — view=item seq=4\]$/,
    );
    expect(JSON.stringify(answer)).not.toContain('old way round');
    expect(JSON.stringify(answer)).not.toContain('after the snapshot');
  });

  it('caps the pitfall notes it quotes and keeps the overview inside its budget', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    for (let seq = 1; seq <= 30; seq += 1) {
      await insert(
        seq,
        'team_note',
        {
          kind: 'pitfall',
          text: `trap ${seq} ${'y'.repeat(1_500)}`,
          nodeId: 'dev',
          conversationId: null,
        },
        seq,
      );
    }
    await insert(31, 'turn_complete', { usage: { durationMs: 1_000 } }, 31);

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 31, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.pitfallNotes).toBe(30);
    const seqs = (answer.pitfalls as { seq: number }[]).map(({ seq }) => seq);
    expect(seqs).toEqual([30, 29, 28, 27, 26, 25, 24, 23, 22, 21]);
    expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThanOrEqual(
      OVERVIEW_BYTES,
    );
  });

  it('dates an outcome its goals derive by the last of them to close', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'turn_complete', { usage: { durationMs: 1_000 } }, 1);
    const em = orm.em.fork();
    for (const [number, closedAt] of [
      [1, '2026-12-04T11:54:58.583Z'],
      [2, '2026-12-04T11:55:01.531Z'],
    ] as const) {
      em.persist(
        Object.assign(new Goal(), {
          runId: 'source',
          number,
          text: `goal ${number}`,
          source: 'agent',
          status: 'achieved',
          evidence: 'done',
          closedAt: new Date(closedAt),
        }),
      );
    }
    await em.flush();

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 1, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.outcome).toMatchObject({
      source: 'goals',
      at: '2026-12-04T11:55:01.531Z',
    });
  });

  it('marks a recorded success the goals contradict', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(
      1,
      'thread_outcome',
      {
        kind: 'success',
        summary: 'shipped',
        teamSlug: null,
        nodeId: 'agent',
        conversationId: null,
      },
      1,
    );
    await insert(2, 'turn_complete', { usage: { durationMs: 1_000 } }, 2);
    const em = orm.em.fork();
    em.persist(
      Object.assign(new Goal(), {
        runId: 'source',
        number: 1,
        text: 'goal 1',
        source: 'agent',
        status: 'not_achieved',
        evidence: 'still red',
      }),
    );
    await em.flush();

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 2, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.outcome).toEqual({
      kind: 'success',
      summary: 'shipped',
      source: 'recorded',
      seq: 1,
      at: expect.any(String),
      divergesFromGoals: true,
      needsYou: null,
      action: null,
      mainPage: null,
    });
  });

  it("names the chat agent's own instructions file, failed tool calls and the tokens it spent", async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'tool_call', { id: 't1', name: 'Bash' }, 1);
    await insert(2, 'tool_result', { id: 't1', isError: true }, 2);
    await insert(3, 'tool_call', { id: 't2', name: 'Read' }, 3);
    await insert(4, 'tool_result', { id: 't2' }, 4);
    await insert(
      5,
      'turn_complete',
      {
        usage: {
          durationMs: 5_000,
          inputTokens: 1_200,
          outputTokens: 300,
          cacheReadTokens: 9_000,
          costUsd: 0.25,
        },
      },
      5,
    );

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 5, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.source).toMatchObject({
      userInstructions: [
        { agent: 'claude', configDir: null, path: 'home-of-claude/RULES.md' },
      ],
    });
    expect(answer.timing).toMatchObject({
      failedToolCalls: 1,
      inputTokens: 1_200,
      outputTokens: 300,
      cacheReadTokens: 9_000,
      costUsd: 0.25,
    });
    expect(answer.slowestTools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ seq: 1, failed: true }),
        expect.not.objectContaining({ failed: true }),
      ]),
    );
    expect(answer.toolTotals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Bash', failed: 1 }),
        expect.objectContaining({ name: 'Read', failed: 0 }),
      ]),
    );
  });

  it('lists the goals with their evidence, the outcome, each MCP server and the stage moves', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(
      1,
      'tool_call',
      { id: 't1', name: 'mcp__codegraph__codegraph_explore' },
      1,
    );
    await insert(2, 'tool_result', { id: 't1', isError: true }, 2);
    await insert(3, 'tool_call', { id: 't2', name: 'Bash' }, 3);
    await insert(4, 'tool_result', { id: 't2' }, 4);
    await insert(
      5,
      'stage_change',
      {
        action: 'complete',
        stageId: 'build',
        stageTitle: 'Build',
        text: 'built',
        rev: 1,
        by: { kind: 'agent', nodeId: 'agent' },
      },
      5,
    );
    await insert(6, 'turn_complete', { usage: { durationMs: 1_000 } }, 6);
    await insert(
      7,
      'thread_outcome',
      {
        kind: 'partial',
        summary: 'after the snapshot',
        teamSlug: null,
        nodeId: 'agent',
        conversationId: null,
      },
      7,
    );
    const em = orm.em.fork();
    for (const [number, status, evidence] of [
      [1, 'achieved', 'spec passes'],
      [2, 'achieved', 'csv saved'],
      [3, 'open', null],
    ] as const) {
      em.persist(
        Object.assign(new Goal(), {
          runId: 'source',
          number,
          text: `goal ${number}`,
          source: 'agent',
          status,
          evidence,
        }),
      );
    }
    await em.flush();

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 6, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.goals).toEqual([
      {
        id: 'g1',
        text: 'goal 1',
        source: 'agent',
        status: 'achieved',
        evidence: 'spec passes',
      },
      {
        id: 'g2',
        text: 'goal 2',
        source: 'agent',
        status: 'achieved',
        evidence: 'csv saved',
      },
      {
        id: 'g3',
        text: 'goal 3',
        source: 'agent',
        status: 'open',
        evidence: null,
      },
    ]);
    // The outcome row lies past the snapshot, and a goal is still open, so
    // the thread has no outcome yet.
    expect(answer.outcome).toBeNull();
    const later = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 7, sourceWorking: false },
      { view: 'overview' },
    );
    expect(later.outcome).toEqual({
      kind: 'partial',
      summary: 'after the snapshot',
      source: 'recorded',
      seq: 7,
      at: expect.any(String),
      divergesFromGoals: false,
      needsYou: null,
      action: null,
      mainPage: null,
    });
    expect(answer.mcpServers).toEqual([
      {
        server: 'codegraph',
        calls: 1,
        failed: 1,
        tools: ['codegraph_explore'],
      },
    ]);
    expect(answer.stages).toEqual([
      expect.objectContaining({ seq: 5, action: 'complete', stage: 'build' }),
    ]);
  });

  it('tells the analysis which part of the cost geniro priced itself', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(
      1,
      'turn_complete',
      { usage: { durationMs: 1_000, costUsd: 0.5, estimatedCostUsd: 0.5 } },
      1,
    );

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 1, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.timing).toMatchObject({
      costUsd: 0.5,
      estimatedCostUsd: 0.5,
    });
  });

  it('leaves usage it never measured null, not zero', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'turn_complete', { usage: { durationMs: 1_000 } }, 1);

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 1, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.timing).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      costUsd: null,
    });
  });

  it('counts sub-agent tool calls apart and carries a turn’s cost split', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'tool_call', { id: 't1', name: 'Bash' }, 1);
    await insert(2, 'tool_result', { id: 't1', output: 'done' }, 2);
    await insert(
      3,
      'tool_call',
      { id: 't2', name: 'Read', parentToolUseId: 'toolu_agent' },
      3,
    );
    await insert(4, 'tool_result', { id: 't2', output: 'read' }, 4);
    await insert(
      5,
      'turn_complete',
      {
        usage: {
          durationMs: 6_000,
          costUsd: 3,
          modelCosts: [
            { model: 'haiku', costUsd: 2 },
            { model: 'opus', costUsd: 1 },
          ],
        },
      },
      6,
    );
    const source = {
      sourceRunId: 'source',
      snapshotSeq: 5,
      sourceWorking: false,
    };

    const overview = await reader.read(source, { view: 'overview' });
    expect(overview.timing).toMatchObject({
      toolCalls: 1,
      delegateToolCalls: 1,
    });
    expect(overview.nodes).toEqual([
      expect.objectContaining({ toolCalls: 1, delegateToolCalls: 1 }),
    ]);
    expect(overview.toolTotals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Bash', delegate: false, calls: 1 }),
        expect.objectContaining({ name: 'Read', delegate: true, calls: 1 }),
      ]),
    );
    expect(overview.slowestTools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ seq: 3, delegate: true }),
        expect.objectContaining({ seq: 1, delegate: false }),
      ]),
    );
    const tools = (
      await reader.read(source, { view: 'spans', kinds: ['tool'] })
    ).spans as Record<string, unknown>[];
    expect(tools.map((span) => [span.seq, span.delegate])).toEqual(
      expect.arrayContaining([
        [1, false],
        [3, true],
      ]),
    );

    expect(overview.nodes).toEqual([
      expect.objectContaining({ toolMs: 1_000, delegateToolMs: 1_000 }),
    ]);
    const spans = (
      await reader.read(source, { view: 'spans', kinds: ['turn'] })
    ).spans as Record<string, unknown>[];
    expect(spans).toEqual([
      expect.objectContaining({
        toolCalls: 1,
        delegateToolCalls: 1,
        modelCosts: [
          { model: 'haiku', costUsd: 2 },
          { model: 'opus', costUsd: 1 },
        ],
      }),
    ]);
  });

  it('states how long the callee worked inside each call span, through the snapshot', async () => {
    const started = (callId: string): Record<string, unknown> => ({
      callId,
      callerMemberId: 'lead',
      calleeMemberId: 'dev',
      mode: 'sync',
    });
    await insert(1, 'call_started', started('call-1'), 0);
    await insert(
      2,
      'turn_complete',
      { callId: 'call-1', usage: { durationMs: 4_000 } },
      5,
    );
    await insert(3, 'call_result', { callId: 'call-1', status: 'ok' }, 6);
    await insert(4, 'call_started', started('call-2'), 7);
    await insert(
      5,
      'turn_complete',
      { callId: 'call-2', usage: { costUsd: 0.1 } },
      10,
    );
    await insert(6, 'call_result', { callId: 'call-2', status: 'ok' }, 11);
    await insert(
      7,
      'turn_complete',
      { callId: 'call-2', usage: { durationMs: 9_000 } },
      12,
    );
    await wallTurns.record('source', [{ seq: 5, memberId: 'dev', ms: 2_500 }]);

    const spans = (
      await reader.read(
        { sourceRunId: 'source', snapshotSeq: 6, sourceWorking: false },
        { view: 'spans', kinds: ['call'] },
      )
    ).spans as Record<string, unknown>[];

    expect(spans.map((span) => [span.ms, span.workedMs])).toEqual([
      [6_000, 4_000],
      [4_000, 2_500],
    ]);
  });

  it('states the time a callee worked net of the card time that held its turn', async () => {
    reader = newReader(undefined, {
      turnHoldsOf: async () =>
        new Map([
          [
            2,
            {
              memberId: null,
              kind: 'turn_complete',
              durationMs: 4_000,
              heldMs: 1_000,
            },
          ],
        ]),
    });
    const started = (callId: string): Record<string, unknown> => ({
      callId,
      callerMemberId: 'lead',
      calleeMemberId: 'dev',
      mode: 'sync',
    });
    await insert(1, 'call_started', started('call-1'), 0);
    await insert(
      2,
      'turn_complete',
      { callId: 'call-1', usage: { durationMs: 4_000 } },
      5,
    );
    await insert(3, 'call_result', { callId: 'call-1', status: 'ok' }, 6);
    await insert(4, 'call_started', started('call-2'), 7);
    await insert(
      5,
      'turn_complete',
      { callId: 'call-2', usage: { costUsd: 0.1 } },
      10,
    );
    await insert(6, 'call_result', { callId: 'call-2', status: 'ok' }, 11);
    await insert(
      7,
      'turn_complete',
      { callId: 'call-2', usage: { durationMs: 9_000 } },
      12,
    );
    await wallTurns.record('source', [{ seq: 5, memberId: 'dev', ms: 2_500 }]);

    const spans = (
      await reader.read(
        { sourceRunId: 'source', snapshotSeq: 6, sourceWorking: false },
        { view: 'spans', kinds: ['call'] },
      )
    ).spans as Record<string, unknown>[];

    expect(spans.map((span) => [span.ms, span.workedMs])).toEqual([
      [6_000, 3_000],
      [4_000, 2_500],
    ]);
  });

  it('leaves the cost split out of a turn span that has none', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(
      1,
      'turn_complete',
      { usage: { durationMs: 1_000, costUsd: 1 } },
      1,
    );

    const spans = (
      await reader.read(
        { sourceRunId: 'source', snapshotSeq: 1, sourceWorking: false },
        { view: 'spans', kinds: ['turn'] },
      )
    ).spans as Record<string, unknown>[];
    expect(spans).toHaveLength(1);
    expect(spans[0]).not.toHaveProperty('modelCosts');
  });

  describe('failed tool calls and tool names', () => {
    const source = {
      sourceRunId: 'source',
      snapshotSeq: 7,
      sourceWorking: false,
    };

    beforeEach(async () => {
      await insert(0, 'message', { text: 'go' }, 0);
      await insert(
        1,
        'tool_call',
        { id: 't1', name: 'Bash', input: { command: 'ls' } },
        1,
      );
      await insert(2, 'tool_result', { id: 't1', result: 'listed' }, 2);
      await insert(
        3,
        'tool_call',
        {
          id: 't2',
          name: 'mcp__geniro-x__memory_read',
          input: { handle: 'm12' },
        },
        3,
      );
      await insert(
        4,
        'tool_result',
        { id: 't2', result: 'INVALID_ARGS: ids is required', isError: true },
        4,
      );
      await insert(
        5,
        'tool_call',
        { id: 't3', name: 'Bash', input: { command: 'false' } },
        5,
      );
      await insert(
        6,
        'tool_result',
        { id: 't3', result: 'exit 1 ' + 'y'.repeat(1_000), isError: true },
        6,
      );
      await insert(7, 'turn_complete', { usage: { durationMs: 7_000 } }, 7);
    });

    it('answers only the failed tool calls, each with its input and its clipped error text', async () => {
      const spans = (await reader.read(source, { view: 'spans', failed: true }))
        .spans as Record<string, unknown>[];

      expect(spans.map((span) => [span.type, span.seq])).toEqual([
        ['tool', 3],
        ['tool', 5],
      ]);
      expect(spans[0]).toMatchObject({
        input: JSON.stringify({ handle: 'm12' }),
        error: 'INVALID_ARGS: ids is required',
      });
      expect(spans[1]!.error).toMatch(
        /^exit 1 y+… \[\+\d+ chars — view=item seq=6\]$/,
      );
    });

    it('cuts a failed-calls page of items at the limit and continues from its cursor', async () => {
      const read = async (cursor?: number) =>
        reader.read(source, {
          view: 'items',
          failed: true,
          limit: 1,
          ...(cursor === undefined ? {} : { cursor }),
        });

      const first = await read();
      const second = await read((first.next as { cursor: number }).cursor);

      expect(
        (first.spans as { seq: number }[]).map((span) => span.seq),
      ).toEqual([3]);
      expect(
        (second.spans as { seq: number }[]).map((span) => span.seq),
      ).toEqual([5]);
      expect(second.next).toBeNull();
    });

    it('reads every failed call and result row of a page in one statement', async () => {
      const rowsAtSeqs = vi.spyOn(itemDao, 'rowsAtSeqs');

      await reader.read(source, { view: 'spans', failed: true });

      expect(rowsAtSeqs).toHaveBeenCalledTimes(1);
      expect([...rowsAtSeqs.mock.calls[0]![1]].sort((a, b) => a - b)).toEqual([
        3, 4, 5, 6,
      ]);
    });

    it('answers only the tool calls whose name contains the tool filter, in any case', async () => {
      const geniro = (
        await reader.read(source, {
          view: 'spans',
          failed: true,
          tool: 'MCP__GENIRO',
        })
      ).spans as Record<string, unknown>[];
      const bash = (await reader.read(source, { view: 'spans', tool: 'bash' }))
        .spans as Record<string, unknown>[];

      expect(geniro.map((span) => span.seq)).toEqual([3]);
      expect(bash.map((span) => span.seq)).toEqual([1, 5]);
      expect(bash[0]).not.toHaveProperty('error');
    });

    it('leaves the error text off a page that did not ask for failed calls', async () => {
      const spans = (
        await reader.read(source, { view: 'spans', kinds: ['tool'] })
      ).spans as Record<string, unknown>[];

      expect(spans.find((span) => span.seq === 3)).toMatchObject({
        failed: true,
      });
      for (const span of spans) {
        expect(span).not.toHaveProperty('error');
        expect(span).not.toHaveProperty('input');
      }
    });

    it('reads tool spans only when failed is set, whatever kinds asks for', async () => {
      const spans = (
        await reader.read(source, {
          view: 'spans',
          failed: true,
          kinds: ['tool', 'turn'],
        })
      ).spans as Record<string, unknown>[];

      expect(spans.map((span) => [span.type, span.seq])).toEqual([
        ['tool', 3],
        ['tool', 5],
      ]);
    });

    it('masks a registered secret in the error text', async () => {
      registerSecret('sk-live-supersecret-token', 'api key');
      await insert(
        8,
        'tool_call',
        { id: 't4', name: 'Bash', input: { command: 'curl' } },
        8,
      );
      await insert(
        9,
        'tool_result',
        {
          id: 't4',
          result: 'denied for sk-live-supersecret-token',
          isError: true,
        },
        9,
      );

      const spans = (
        await reader.read(
          { sourceRunId: 'source', snapshotSeq: 9, sourceWorking: false },
          { view: 'spans', failed: true },
        )
      ).spans as Record<string, unknown>[];
      const curl = spans.find((span) => span.seq === 8)!;

      expect(curl.error).toContain('denied for');
      expect(curl.error).not.toContain('sk-live-supersecret-token');
    });

    it('reads an error that came as content blocks as the text the blocks carry, in spans and items alike', async () => {
      await insert(
        8,
        'tool_call',
        { id: 't4', name: 'mcp__geniro__memory_read', input: { ids: [] } },
        8,
      );
      await insert(
        9,
        'tool_result',
        {
          id: 't4',
          result: [
            { type: 'text', text: 'NOT_FOUND: no memory m99' },
            { type: 'text', text: 'try memory_search' },
          ],
          isError: true,
        },
        9,
      );
      const after = {
        sourceRunId: 'source',
        snapshotSeq: 9,
        sourceWorking: false,
      };

      for (const view of ['spans', 'items'] as const) {
        const spans = (
          await reader.read(after, { view, failed: true, tool: 'memory_read' })
        ).spans as Record<string, unknown>[];

        expect(spans.find((span) => span.seq === 8)!.error).toBe(
          'NOT_FOUND: no memory m99\ntry memory_search',
        );
      }
    });

    it('answers items failed=true with each failed call, its input and its error text, as spans failed=true does', async () => {
      const items = await reader.read(source, {
        view: 'items',
        failed: true,
        tool: 'geniro',
      });

      expect(items).toEqual(
        await reader.read(source, {
          view: 'spans',
          failed: true,
          tool: 'geniro',
        }),
      );
      expect(items.spans).toEqual([
        expect.objectContaining({
          seq: 3,
          resultSeq: 4,
          input: JSON.stringify({ handle: 'm12' }),
          error: 'INVALID_ARGS: ids is required',
        }),
      ]);
    });
  });

  it("answers only the user's messages when items asks for role=user", async () => {
    const fork = orm.em.fork();
    for (let seq = 0; seq < 6; seq += 1) {
      const at = new Date(T0 + seq * 1000);
      fork.create(Item, {
        runId: 'source',
        seq,
        kind: 'message',
        role: seq % 2 === 0 ? 'user' : 'assistant',
        payload: JSON.stringify({ text: 'said ' + seq }),
        createdAt: at,
        updatedAt: at,
      });
    }
    await fork.flush();

    const page = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 5, sourceWorking: false },
      { view: 'items', kinds: ['message'], role: 'user' },
    );

    expect(
      (page.items as { seq: number; role: string }[]).map((row) => [
        row.seq,
        row.role,
      ]),
    ).toEqual([
      [0, 'user'],
      [2, 'user'],
      [4, 'user'],
    ]);
  });

  it('never returns a row past the snapshot seq', async () => {
    await insert(0, 'message', { text: 'before' }, 0);
    await insert(1, 'message', { text: 'after the click' }, 1);

    const page = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'items' },
    );
    const item = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'item', seq: 1 },
    );

    expect((page.items as { seq: number }[]).map((row) => row.seq)).toEqual([
      0,
    ]);
    expect(item.error).toBe('PAST_SNAPSHOT');
  });

  it('pages items under the byte budget and continues from the cursor', async () => {
    const long = 'x'.repeat(ITEM_TEXT_CHARS * 2);
    for (let seq = 0; seq < 30; seq += 1) {
      await insert(seq, 'message', { text: `${seq} ${long}` }, seq);
    }

    const first = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 29, sourceWorking: false },
      { view: 'items' },
    );
    const rows = first.items as { seq: number; text: string }[];
    const next = first.next as { afterSeq: number };
    const second = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 29, sourceWorking: false },
      { view: 'items', afterSeq: next.afterSeq },
    );

    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(
      PAGE_BYTES,
    );
    expect(rows.length).toBeLessThan(30);
    expect(rows[0]!.text).toContain('view=item seq=0');
    expect((second.items as { seq: number }[])[0]!.seq).toBe(next.afterSeq + 1);
  });

  it('collapses a base64 image and masks a registered secret in one row', async () => {
    registerSecret('sk-live-0123456789abcdef', 'api key');
    await insert(
      0,
      'tool_result',
      {
        id: 't1',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: 'A'.repeat(4096),
            },
          },
          { type: 'text', text: 'token sk-live-0123456789abcdef' },
        ],
      },
      0,
    );

    const item = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'item', seq: 0 },
    );

    expect(item.text).toContain('[image: image/png, 3 KB]');
    expect(item.text).not.toContain('AAAA');
    expect(item.text).not.toContain('sk-live-0123456789abcdef');
  });

  it('reads one long row in chunks that each fit a page', async () => {
    await insert(0, 'message', { text: 'y'.repeat(PAGE_BYTES * 2) }, 0);

    const first = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'item', seq: 0 },
    );
    const next = first.next as { offset: number };
    const second = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'item', seq: 0, offset: next.offset },
    );

    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(
      PAGE_BYTES,
    );
    const joined = `${first.text as string}${second.text as string}`;
    expect(first.total).toBe(PAGE_BYTES * 2);
    expect(joined).toBe('y'.repeat(joined.length));
    expect(joined.length).toBeGreaterThan(PAGE_BYTES);
  });

  it('marks a message row as plain-text parts and a tool row as JSON parts, the last part of each marked', async () => {
    await insert(0, 'message', { text: 'no, that is wrong' }, 0);
    await insert(
      1,
      'tool_call',
      {
        id: 't1',
        name: 'Bash',
        input: { command: 'x'.repeat(PAGE_BYTES * 2) },
      },
      0,
    );
    const scope = {
      sourceRunId: 'source',
      snapshotSeq: 1,
      sourceWorking: false,
    };

    const message = await reader.read(scope, { view: 'item', seq: 0 });
    expect(message).toMatchObject({
      pageKind: 'textChunk',
      text: 'no, that is wrong',
      lastPart: true,
      next: null,
    });

    const parts = [await reader.read(scope, { view: 'item', seq: 1 })];
    while (parts.at(-1)!.lastPart !== true && parts.length < 20) {
      parts.push(
        await reader.read(scope, {
          view: 'item',
          seq: 1,
          offset: (parts.at(-1)!.next as { offset: number }).offset,
        }),
      );
    }
    expect(parts.length).toBeGreaterThan(1);
    expect(new Set(parts.map((page) => page.pageKind))).toEqual(
      new Set(['jsonChunk']),
    );
    expect(
      JSON.parse(parts.map((page) => page.text as string).join('')),
    ).toMatchObject({ id: 't1', name: 'Bash' });
  });

  it('pages slow tools as spans and continues from the cursor', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    let seq = 1;
    const name = (index: number): string =>
      `${String(index).padStart(4, '0')}-${'n'.repeat(76)}`;
    for (let index = 0; index < 300; index += 1) {
      await insert(
        seq,
        'tool_call',
        { id: `t${index}`, name: name(index) },
        index,
      );
      await insert(
        seq + 1,
        'tool_result',
        { id: `t${index}` },
        index + (index % 2 === 0 ? 30 : 1),
      );
      seq += 2;
    }
    const source = {
      sourceRunId: 'source',
      snapshotSeq: seq - 1,
      sourceWorking: false,
    };
    const read = (cursor?: number) =>
      reader.read(source, {
        view: 'spans',
        kinds: ['tool'],
        minMs: 10_000,
        ...(cursor === undefined ? {} : { cursor }),
      });

    const first = await read();
    const firstSpans = first.spans as {
      type: string;
      ms: number;
      name: string;
    }[];
    const next = first.next as { cursor: number };
    const second = await read(next.cursor);
    const secondSpans = second.spans as { name: string }[];

    expect(first.total).toBe(150);
    expect(
      firstSpans.every((span) => span.type === 'tool' && span.ms >= 10_000),
    ).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(first))).toBeLessThanOrEqual(
      PAGE_BYTES,
    );
    expect(next.cursor).toBe(firstSpans.length);
    expect(second.from).toBe(next.cursor);
    // The page picks up exactly where the first one stopped.
    const lastIndex = Number(firstSpans.at(-1)!.name.slice(0, 4));
    expect(Number(secondSpans[0]!.name.slice(0, 4))).toBe(lastIndex + 2);
  });

  it('masks a secret a page clip would have cut, leaving no prefix of it', async () => {
    registerSecret('sk-live-0123456789abcdef', 'api key');
    await insert(
      0,
      'message',
      {
        text: `${'x'.repeat(ITEM_TEXT_CHARS - 5)}sk-live-0123456789abcdef tail`,
      },
      0,
    );

    const page = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'items' },
    );
    const text = (page.items as { text: string }[])[0]!.text;

    expect(text).not.toContain('sk-li');
  });

  it('says there is more when the read limit, not the byte budget, ended the page', async () => {
    for (let seq = 0; seq < 50; seq += 1) {
      await insert(seq, 'message', { text: `m${seq}` }, seq);
    }

    const page = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 49, sourceWorking: false },
      { view: 'items' },
    );

    expect((page.items as unknown[]).length).toBe(40);
    expect(page.next).toEqual({ afterSeq: 39 });
  });

  it('draws a tool call left open at the snapshot by the working flag it was taken with', async () => {
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'tool_call', { id: 't1', name: 'Bash' }, 10);
    await insert(2, 'message', { text: 'still going' }, 70);
    const spans = async (working: boolean) =>
      (
        await reader.read(
          { sourceRunId: 'source', snapshotSeq: 2, sourceWorking: working },
          { view: 'spans', kinds: ['tool'] },
        )
      ).spans as { open: boolean; ms: number }[];

    expect(await spans(true)).toEqual([
      expect.objectContaining({ open: true, ms: 60_000 }),
    ]);
    expect(await spans(false)).toEqual([
      expect.objectContaining({ open: false, ms: 0 }),
    ]);
  });

  it('shortens the overview to its budget and says what it kept', async () => {
    let seq = 0;
    for (let index = 0; index < 400; index += 1) {
      const name = `Tool-${index}-${'q'.repeat(40)}`;
      await insert(seq, 'tool_call', { id: `t${index}`, name }, index);
      await insert(seq + 1, 'tool_result', { id: `t${index}` }, index + 1);
      seq += 2;
    }

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: seq - 1, sourceWorking: false },
      { view: 'overview' },
    );

    expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThanOrEqual(
      OVERVIEW_BYTES,
    );
    expect((answer.shortened as Record<string, string>).slowestTools).toMatch(
      /^\d+ of 400$/,
    );
  });

  it('keeps every goal, clipping only its evidence past the budget, and keeps the nodes, calls and stages whole', async () => {
    await insert(0, 'message', { text: 'go' }, 0, 'lead');
    await insert(
      1,
      'call_started',
      {
        callId: 'call-1',
        callerMemberId: 'lead',
        calleeMemberId: 'dev',
        mode: 'sync',
      },
      1,
      'lead',
    );
    await insert(
      2,
      'turn_complete',
      { usage: { durationMs: 4_000 } },
      5,
      'dev',
    );
    await insert(
      3,
      'call_result',
      { callId: 'call-1', status: 'ok' },
      6,
      'lead',
    );
    await insert(
      4,
      'call_started',
      {
        callId: 'call-2',
        callerMemberId: 'lead',
        calleeMemberId: 'dev',
        mode: 'sync',
      },
      7,
      'lead',
    );
    await insert(
      5,
      'turn_complete',
      { usage: { durationMs: 9_000 } },
      12,
      'dev',
    );
    await insert(
      6,
      'call_result',
      { callId: 'call-2', status: 'ok' },
      13,
      'lead',
    );
    await insert(
      7,
      'turn_complete',
      { usage: { durationMs: 2_000 } },
      14,
      'qa',
    );
    for (const [seq, stageId, rev] of [
      [8, 'build', 1],
      [9, 'review', 2],
    ] as const) {
      await insert(
        seq,
        'stage_change',
        {
          action: 'complete',
          stageId,
          stageTitle: stageId,
          text: 'done',
          rev,
          by: { kind: 'agent', nodeId: 'lead' },
        },
        14 + seq,
        'lead',
      );
    }
    await insert(
      10,
      'turn_complete',
      { usage: { durationMs: 1_000 } },
      25,
      'lead',
    );
    const em = orm.em.fork();
    for (let number = 1; number <= 6; number += 1) {
      em.persist(
        Object.assign(new Goal(), {
          runId: 'source',
          number,
          text: `goal ${number}`,
          source: 'agent',
          status: 'achieved',
          evidence: 'e'.repeat(3_500),
        }),
      );
    }
    await em.flush();

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 10, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.goals).toHaveLength(6);
    for (const goal of answer.goals as { evidence: string }[]) {
      expect(goal.evidence).toBe(`${'e'.repeat(300)}… [+3200 chars]`);
    }
    expect(answer.shortened).toEqual({
      goalEvidence: 'clipped to 300 characters each',
    });
    expect(answer.nodes).toHaveLength(3);
    expect(answer.calls).toEqual([expect.objectContaining({ calls: 2 })]);
    expect(answer.stages).toHaveLength(2);
    expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThanOrEqual(
      OVERVIEW_BYTES,
    );
  });

  it('shortens the goals themselves when clipped evidence is not enough, saying both, before it touches the nodes', async () => {
    const em = orm.em.fork();
    await insert(0, 'message', { text: 'go' }, 0, 'lead');
    await insert(
      1,
      'turn_complete',
      { usage: { durationMs: 1_000 } },
      1,
      'lead',
    );
    for (let number = 1; number <= 80; number += 1) {
      em.persist(
        Object.assign(new Goal(), {
          runId: 'source',
          number,
          text: `goal ${number}`,
          source: 'agent',
          status: 'achieved',
          evidence: 'e'.repeat(400),
        }),
      );
    }
    await em.flush();

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 1, sourceWorking: false },
      { view: 'overview' },
    );

    const shortened = answer.shortened as Record<string, string>;
    expect(shortened.goalEvidence).toBe('clipped to 300 characters each');
    expect(shortened.goals).toMatch(/^\d+ of 80$/);
    expect(shortened).not.toHaveProperty('nodes');
    expect(answer.nodes).toHaveLength(1);
    expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThanOrEqual(
      OVERVIEW_BYTES,
    );
  });

  it('shrinks a long tool list before it shrinks the nodes, and names only the list it shortened', async () => {
    let seq = 0;
    for (let index = 0; index < 400; index += 1) {
      const name = `Tool-${index}-${'q'.repeat(40)}`;
      await insert(seq, 'tool_call', { id: `t${index}`, name }, index, 'lead');
      await insert(
        seq + 1,
        'tool_result',
        { id: `t${index}` },
        index + 1,
        'lead',
      );
      seq += 2;
    }
    await insert(
      seq,
      'turn_complete',
      { usage: { durationMs: 1_000 } },
      401,
      'dev',
    );
    await insert(
      seq + 1,
      'turn_complete',
      { usage: { durationMs: 1_000 } },
      402,
      'qa',
    );

    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: seq + 1, sourceWorking: false },
      { view: 'overview' },
    );

    expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThanOrEqual(
      OVERVIEW_BYTES,
    );
    const shortened = answer.shortened as Record<string, string>;
    expect(shortened.slowestTools).toMatch(/^\d+ of 400$/);
    expect(shortened).not.toHaveProperty('nodes');
    expect(answer.nodes).toHaveLength(3);
  });

  it('answers view=spend as unsupported, because the tool answers it', async () => {
    const answer = await reader.read(
      { sourceRunId: 'source', snapshotSeq: 0, sourceWorking: false },
      { view: 'spend' },
    );

    expect(answer.error).toBe('UNSUPPORTED');
  });

  it('answers every view of an archived thread as it did while the thread was live', async () => {
    const fork = orm.em.fork();
    fork.persist(
      Object.assign(new Project(), {
        id: 'p-billing',
        name: 'Billing',
        folder: '/tmp/project',
        taskKey: 'BIL',
        instructions: 'Use pnpm.',
      }),
    );
    const source = await fork.findOneOrFail(Run, 'source');
    source.projectId = 'p-billing';
    source.projectSource = 'folder';
    await fork.flush();
    await insert(0, 'message', { text: 'go' }, 0);
    await insert(1, 'tool_call', { id: 't1', name: 'Bash' }, 1);
    await insert(2, 'tool_result', { id: 't1', output: 'done' }, 91);
    await insert(3, 'turn_complete', { usage: { durationMs: 95_000 } }, 96);
    const turn = {
      sourceRunId: 'source',
      snapshotSeq: 3,
      sourceWorking: false,
    };
    const readEveryView = async (from: ThreadReaderService) => ({
      overview: await from.read(turn, { view: 'overview' }),
      spans: await from.read(turn, { view: 'spans', kinds: ['turn', 'tool'] }),
      items: await from.read(turn, { view: 'items' }),
      item: await from.read(turn, { view: 'item', seq: 2 }),
      project: await from.read(turn, { view: 'project' }),
    });

    const live = await readEveryView(reader);

    const shelve = orm.em.fork();
    const row = await shelve.findOneOrFail(Run, 'source');
    row.archivedAt = new Date();
    await shelve.flush();
    const archived = await readEveryView(newReader());

    expect(live.overview.slowestTools).toEqual([
      expect.objectContaining({ seq: 1, name: 'Bash', ms: 90_000 }),
    ]);
    expect(live.spans.error).toBeUndefined();
    expect(live.items.snapshotSeq).toBe(3);
    expect(live.item.seq).toBe(2);
    expect(live.project.projects).toEqual([
      expect.objectContaining({ projectId: 'p-billing' }),
    ]);
    expect(archived).toEqual(live);
  });

  it('answers SOURCE_GONE once the analysed thread is deleted', async () => {
    const answer = await reader.read(
      { sourceRunId: 'deleted', snapshotSeq: 0, sourceWorking: false },
      { view: 'overview' },
    );

    expect(answer.error).toBe('SOURCE_GONE');
  });

  describe('a team analysis', () => {
    async function teamRun(
      id: string,
      createdAt: number,
      title = `Run ${id}`,
    ): Promise<void> {
      const run = new Run();
      run.id = id;
      run.title = title;
      run.status = 'completed';
      run.teamId = 'team';
      run.createdAt = new Date(T0 + createdAt);
      const fork = orm.em.fork();
      fork.persist(run);
      await fork.flush();
    }

    async function row(
      runId: string,
      seq: number,
      kind: ItemKind,
      payload: unknown,
      seconds: number,
      memberId: string,
    ): Promise<void> {
      const fork = orm.em.fork();
      const at = new Date(T0 + seconds * 1000);
      fork.create(Item, {
        runId,
        seq,
        kind,
        memberId,
        payload: JSON.stringify(payload),
        createdAt: at,
        updatedAt: at,
      });
      await fork.flush();
    }

    const outcomeRow = (acceptance: string, reviewRounds: number) => ({
      prOwner: 'o',
      prRepo: 'r',
      prNumber: 7,
      prUrl: 'https://github.com/o/r/pull/7',
      draft: false,
      reviewRounds,
      acceptance,
      questionsAsked: 0,
      teamSlug: 'team',
      nodeId: 'dev',
      conversationId: null,
    });

    const turn = (model: string, costUsd: number, durationMs: number) => ({
      usage: { durationMs, costUsd, contextModel: model },
    });

    const scope = {
      sourceRunId: 'wf-new',
      snapshotSeq: 3,
      sourceWorking: false,
      team: {
        slug: 'team',
        runs: [
          { runId: 'wf-new', snapshotSeq: 3, working: false },
          { runId: 'wf-old', snapshotSeq: 1, working: false },
          { runId: 'wf-gone', snapshotSeq: 4, working: false },
        ],
      },
    };

    beforeEach(async () => {
      await teamRun('wf-new', 2_000);
      await teamRun('wf-old', 1_000);
      await row('wf-new', 0, 'message', { text: 'go' }, 0, 'dev');
      await row('wf-new', 1, 'turn_complete', turn('opus', 3, 6_000), 6, 'dev');
      await row('wf-new', 2, 'turn_complete', turn('opus', 1, 2_000), 9, 'dev');
      await row(
        'wf-new',
        3,
        'run_outcome',
        outcomeRow('accepted', 2),
        10,
        'dev',
      );
      // Past the snapshot too: neither may reach the comparison.
      await row(
        'wf-new',
        5,
        'run_outcome',
        outcomeRow('changes_requested', 3),
        31,
        'dev',
      );
      await row(
        'wf-new',
        6,
        'approval_request',
        { toolName: 'AskUserQuestion', questions: [{ question: 'More?' }] },
        32,
        'dev',
      );
      // Written after the analysis began: past this run's snapshot.
      await row(
        'wf-new',
        4,
        'turn_complete',
        turn('opus', 9, 9_000),
        30,
        'dev',
      );
      await row('wf-old', 0, 'message', { text: 'go' }, 0, 'dev');
      await row(
        'wf-old',
        1,
        'turn_complete',
        turn('sonnet', 1, 4_000),
        4,
        'dev',
      );
    });

    describe('team versions', () => {
      const first = teamOf([member('dev')], { name: 'Team' });
      const second = teamOf([member('dev', { model: 'opus' })], {
        name: 'Team',
      });
      const V1 = teamVersionOf(TeamSchema.parse(first));
      const V2 = teamVersionOf(TeamSchema.parse(second));

      beforeEach(async () => {
        const fork = orm.em.fork();
        const newest = await fork.findOneOrFail(Run, { id: 'wf-new' });
        newest.teamSnapshot = JSON.stringify(second);
        const older = await fork.findOneOrFail(Run, { id: 'wf-old' });
        older.teamSnapshot = JSON.stringify(first);
        await fork.flush();
      });

      it("names each run's team version by its number and compares the runs version by version", async () => {
        const asked: string[] = [];

        const answer = await reader.read(scope, { view: 'runs' }, (slug) => {
          asked.push(slug);
          return Promise.resolve({
            current: V2,
            numbers: new Map([
              [V1, 1],
              [V2, 2],
            ]),
          });
        });

        expect(asked).toEqual(['team']);
        expect(answer.currentVersion).toEqual({
          version: V2,
          number: 2,
          current: true,
        });
        expect(answer.runs).toEqual([
          expect.objectContaining({
            runId: 'wf-new',
            version: { version: V2, number: 2, current: true },
          }),
          expect.objectContaining({
            runId: 'wf-old',
            version: { version: V1, number: 1, current: false },
          }),
          { runId: 'wf-gone', gone: true, flags: 0 },
        ]);
        expect(answer.versions).toEqual([
          expect.objectContaining({
            version: V2,
            number: 2,
            runIds: ['wf-new'],
            avgCostUsd: 4,
          }),
          expect.objectContaining({
            version: V1,
            number: 1,
            runIds: ['wf-old'],
            avgCostUsd: 1,
          }),
        ]);
      });

      it('names the versions by hash alone when their numbers cannot be read', async () => {
        const answer = await reader.read(scope, { view: 'runs' }, () =>
          Promise.reject(new Error('SQLITE_BUSY')),
        );

        expect(answer.currentVersion).toBeNull();
        expect(answer.runs).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              runId: 'wf-new',
              version: { version: V2, number: null, current: false },
            }),
          ]),
        );
      });

      it("answers the team's whole population beside the runs read, from the reader handed in", async () => {
        const population: RecommendationsTeamPopulation = {
          runs: 9,
          perRun: {
            costUsd: 1.5,
            pricedRuns: 9,
            workedMs: 600_000,
            timedRuns: 9,
            turns: 3,
          },
        };
        const asked: string[] = [];

        const answer = await reader.read(
          scope,
          { view: 'runs' },
          null,
          (slug) => {
            asked.push(slug);
            return Promise.resolve(population);
          },
        );

        expect(asked).toEqual(['team']);
        expect(answer).toMatchObject({ runsRead: 3, population });
      });

      it('answers no population when its reader fails', async () => {
        const answer = await reader.read(scope, { view: 'runs' }, null, () =>
          Promise.reject(new Error('SQLITE_BUSY')),
        );

        expect(answer).toMatchObject({ runsRead: 3, population: null });
      });
    });

    describe('pull requests on GitHub', () => {
      const at = (seconds: number): string =>
        new Date(T0 + seconds * 1000).toISOString();
      const lifecycle: PullRequestLifecycle = {
        state: 'merged',
        isDraft: false,
        headSha: 'abc1234def',
        headRef: 'feature/x',
        createdAt: at(1),
        readyAt: at(20),
        readyEvents: [at(20)],
        draftedAt: [],
        mergedAt: at(40),
        closedAt: at(40),
        mergeable: 'UNKNOWN',
        pushes: [{ sha: 'abc1234def', at: at(30), force: true }],
        reviewThreads: [
          {
            openedAt: at(25),
            author: 'coderabbitai',
            bot: true,
            resolved: true,
            outdated: false,
          },
        ],
        changesRequested: [],
        failedChecks: [],
        skippedWhileDraft: ['PR Checks'],
        truncated: [],
        actionsRunsRead: true,
        unread: [],
      };
      const lives: Record<string, RunPullRequestLife[]> = {
        'wf-new': [
          {
            key: 'o/r#7',
            owner: 'o',
            repo: 'r',
            number: 7,
            url: 'https://github.com/o/r/pull/7',
            marks: [
              {
                seq: 3,
                at: at(10),
                source: 'record_outcome',
                memberId: 'dev',
              },
            ],
            read: { lifecycle },
          },
          {
            key: 'o/r#9',
            owner: 'o',
            repo: 'r',
            number: 9,
            url: 'https://github.com/o/r/pull/9',
            marks: [],
            read: { unavailable: 'gh-signed-out' },
          },
        ],
      };
      const asked: string[][] = [];
      const deadlines: number[] = [];
      const fakeLives = {
        forRuns: (
          runs: readonly { run: { id: string } }[],
          deadline: number,
          only?: (key: string) => boolean,
        ) => {
          deadlines.push(deadline);
          const entries = runs.flatMap(({ run }) => lives[run.id] ?? []);
          asked.push(
            entries
              .filter((entry) => only === undefined || only(entry.key))
              .map((entry) => entry.key),
          );
          return Promise.resolve(
            new Map(
              runs.map(({ run }) => [
                run.id,
                (lives[run.id] ?? []).map((entry) =>
                  only === undefined || only(entry.key)
                    ? entry
                    : {
                        ...entry,
                        read: { unavailable: 'read-budget-spent' as const },
                      },
                ),
              ]),
            ),
          );
        },
        mentioned: (
          _at: unknown,
          named: { owner?: string; repo?: string; number: number },
          deadline: number,
        ) => {
          deadlines.push(deadline);
          return Promise.resolve(
            named.number === 8761
              ? {
                  key: 'o/r#8761',
                  owner: 'o',
                  repo: 'r',
                  number: 8761,
                  url: 'https://github.com/o/r/pull/8761',
                  marks: [],
                  read: { lifecycle },
                }
              : null,
          );
        },
      } as unknown as PullRequestAfterDoneService;

      beforeEach(() => {
        asked.length = 0;
        deadlines.length = 0;
        reader = newReader(fakeLives);
      });

      describe('the time GitHub is given', () => {
        afterEach(() => {
          vi.restoreAllMocks();
        });

        const readAt = async (
          start: number,
          args: Parameters<ThreadReaderService['read']>[1],
          slowMs: number,
          toolCallDeadlinesMs?: readonly number[],
        ): Promise<void> => {
          const now = vi.spyOn(Date, 'now').mockReturnValue(start);
          await newReader(fakeLives, undefined, toolCallDeadlinesMs).read(
            scope,
            args,
            () => {
              now.mockReturnValue(start + slowMs);
              return Promise.reject(new Error('the version index was slow'));
            },
          );
        };

        it('ends before the shortest tool-call window of any adapter hands back, counted from the start of the read and not from the end of the fold', async () => {
          await readAt(
            1_000_000,
            { view: 'runs' },
            20_000,
            [300_000, 60_000, 86_400_000],
          );

          expect(deadlines).toEqual([
            1_000_000 + toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS,
          ]);
          expect(deadlines[0]!).toBeLessThan(
            1_000_000 + toolCallHandBackMs(60_000),
          );
        });

        it('asks GitHub while the runs are still folding, so a slow fold leaves GitHub its whole window', async () => {
          let folded = false;
          let askedWhileFolding: boolean | null = null;
          const watching = {
            ...fakeLives,
            forRuns: (
              ...args: Parameters<PullRequestAfterDoneService['forRuns']>
            ) => {
              askedWhileFolding ??= !folded;
              return fakeLives.forRuns(...args);
            },
          } as unknown as PullRequestAfterDoneService;
          const fold = ThreadReaderService.prototype.foldRuns;
          vi.spyOn(
            ThreadReaderService.prototype,
            'foldRuns',
          ).mockImplementation(async function (
            this: ThreadReaderService,
            ...args: Parameters<ThreadReaderService['foldRuns']>
          ) {
            const out = await fold.apply(this, args);
            await new Promise((resolve) => {
              setTimeout(resolve, 0);
            });
            folded = true;
            return out;
          });

          await newReader(watching).read(scope, { view: 'runs' }, () =>
            Promise.reject(new Error('no version index')),
          );

          expect(askedWhileFolding).toBe(true);
          expect(folded).toBe(true);
        });

        it('widens with the shortest window, never with another adapter’s', async () => {
          await readAt(1_000_000, { view: 'runs' }, 0, [300_000, 86_400_000]);

          expect(deadlines).toEqual([
            1_000_000 + toolCallHandBackMs(300_000) - LIFECYCLE_READ_MARGIN_MS,
          ]);
        });

        it.each([
          [
            'view=pr listing a run’s pull requests',
            { view: 'pr', runId: 'wf-new' },
          ],
          [
            'view=pr for one pull request',
            { view: 'pr', runId: 'wf-new', pullRequest: 'o/r#7' },
          ],
          [
            'view=pr for one the run only links to',
            { view: 'pr', runId: 'wf-new', pullRequest: '#8761' },
          ],
        ] as const)('gives %s the same deadline', async (_name, args) => {
          await readAt(2_000_000, args, 15_000);

          expect(deadlines.length).toBeGreaterThan(0);
          for (const deadline of deadlines) {
            expect(deadline).toBe(
              2_000_000 + toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS,
            );
          }
        });
      });

      describe('a read that ran out of time', () => {
        const spentLives = (spent: readonly string[]) =>
          ({
            forRuns: (runs: readonly { run: { id: string } }[]) =>
              Promise.resolve(
                new Map(
                  runs.map(({ run }) => [
                    run.id,
                    (lives[run.id] ?? []).map((entry) =>
                      spent.includes(entry.key)
                        ? {
                            ...entry,
                            read: { unavailable: 'read-budget-spent' as const },
                          }
                        : entry,
                    ),
                  ]),
                ),
              ),
            mentioned: () => Promise.resolve(null),
          }) as unknown as PullRequestAfterDoneService;

        it('says in the comparison which pull requests were not read and how to read them, and words each one’s entry the same way', async () => {
          const answer = await newReader(spentLives(['o/r#7', 'o/r#9'])).read(
            scope,
            { view: 'runs' },
          );

          expect(answer.pullRequestsNotRead).toEqual({
            count: 2,
            listed: [
              { pullRequest: 'o/r#7', runId: 'wf-new' },
              { pullRequest: 'o/r#9', runId: 'wf-new' },
            ],
            why: expect.stringContaining('Not read is not zero'),
            next: expect.stringMatching(
              /again.*kept in memory.*merged one while the daemon runs.*open one for 10 minutes.*view=pr runId=<runId> pullRequest=<pullRequest>/s,
            ),
          });
          expect(answer.runs).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                runId: 'wf-new',
                pullRequests: [
                  expect.objectContaining({
                    pullRequest: 'o/r#7',
                    lifecycle: null,
                    lifecycleUnavailable: 'read-budget-spent',
                    lifecycleUnavailableText: expect.stringContaining(
                      'not read yet, which is not the same as no events',
                    ),
                  }),
                  expect.objectContaining({
                    pullRequest: 'o/r#9',
                    lifecycle: null,
                    lifecycleUnavailable: 'read-budget-spent',
                  }),
                ],
              }),
            ]),
          );
        });

        it('counts a pull request two runs name once, and only those it did not read', async () => {
          const spent = {
            ...lives['wf-new']![1]!,
            read: { unavailable: 'read-budget-spent' as const },
          };
          const answer = await newReader({
            forRuns: (runs: readonly { run: { id: string } }[]) =>
              Promise.resolve(
                new Map(
                  runs.map(({ run }) => [
                    run.id,
                    run.id === 'wf-gone' ? [] : [lives['wf-new']![0]!, spent],
                  ]),
                ),
              ),
            mentioned: () => Promise.resolve(null),
          } as unknown as PullRequestAfterDoneService).read(scope, {
            view: 'runs',
          });

          expect(answer.pullRequestsNotRead).toMatchObject({
            count: 1,
            listed: [{ pullRequest: 'o/r#9', runId: 'wf-new' }],
          });
        });

        it('adds no note when every pull request was read or failed for another reason', async () => {
          const answer = await newReader(spentLives([])).read(scope, {
            view: 'runs',
          });

          expect(answer).not.toHaveProperty('pullRequestsNotRead');
        });

        it('lists them the same way for one run in view=pr, and tells the one asked about how to read it', async () => {
          const listing = await newReader(spentLives(['o/r#7'])).read(scope, {
            view: 'pr',
            runId: 'wf-new',
          });
          const one = await newReader(spentLives(['o/r#7'])).read(scope, {
            view: 'pr',
            runId: 'wf-new',
            pullRequest: 'o/r#7',
          });

          expect(listing.pullRequestsNotRead).toMatchObject({
            count: 1,
            listed: [{ pullRequest: 'o/r#7', runId: 'wf-new' }],
          });
          expect(one).toMatchObject({
            pullRequest: 'o/r#7',
            lifecycle: null,
            lifecycleUnavailable: 'read-budget-spent',
            lifecycleUnavailableText: expect.stringContaining('view=pr'),
          });
        });
      });

      it('gives each pull request of a run its life after the run said done, and lists one the run only touched', async () => {
        const answer = await reader.read(scope, { view: 'runs' });

        expect(answer.runs).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              runId: 'wf-new',
              pullRequests: [
                expect.objectContaining({
                  pullRequest: 'o/r#7',
                  acceptance: 'accepted',
                  lifecycle: expect.objectContaining({
                    readyAt: at(20),
                    mergedAt: at(40),
                    afterDone: {
                      doneSeq: 3,
                      doneAt: at(10),
                      doneSource: 'record_outcome',
                      msDoneToReady: 10_000,
                      msDoneToMerge: 30_000,
                      pushes: 1,
                      forcePushes: 1,
                      botThreads: 1,
                      humanThreads: 0,
                      failedChecks: 0,
                      changesRequested: 0,
                      conflictingNow: false,
                    },
                  }),
                }),
                {
                  pullRequest: 'o/r#9',
                  outcomeRecorded: false,
                  lifecycle: null,
                  lifecycleUnavailable: 'gh-signed-out',
                },
              ],
            }),
          ]),
        );
      });

      it('reads one pull request as a timeline beside the run, asking GitHub about it alone', async () => {
        const answer = await reader.read(scope, {
          view: 'pr',
          runId: 'wf-new',
          pullRequest: 'https://github.com/o/r/pull/7',
        });

        expect(asked.at(-1)).toEqual(['o/r#7']);
        expect(answer).toMatchObject({
          pullRequest: 'o/r#7',
          skippedWhileDraft: ['PR Checks'],
        });
        expect(
          (answer.events as { kind: string }[]).map((event) => event.kind),
        ).toEqual([
          'opened',
          'done-mark',
          'ready',
          'review-thread',
          'force-push',
          'merged',
        ]);
        expect(answer.events).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              kind: 'review-thread',
              runBefore: { seq: 0, memberId: 'dev', role: null },
            }),
          ]),
        );
      });

      it('lists every pull request of the run with its life when no pull request is named', async () => {
        const answer = await reader.read(scope, {
          view: 'pr',
          runId: 'wf-new',
        });

        expect(answer).toMatchObject({
          runId: 'wf-new',
          pullRequests: [
            expect.objectContaining({ pullRequest: 'o/r#7' }),
            expect.objectContaining({
              pullRequest: 'o/r#9',
              lifecycleUnavailable: 'gh-signed-out',
            }),
          ],
        });
      });

      it('answers a pull request GitHub could not be asked about with its done marks and the reason, and no events', async () => {
        const answer = await reader.read(scope, {
          view: 'pr',
          runId: 'wf-new',
          pullRequest: 'o/r#9',
        });

        expect(answer).toEqual({
          pullRequest: 'o/r#9',
          url: 'https://github.com/o/r/pull/9',
          doneMarks: [],
          lifecycle: null,
          lifecycleUnavailable: 'gh-signed-out',
        });
      });

      it('reads a pull request the run only links to from its messages, and says so', async () => {
        const answer = await reader.read(scope, {
          view: 'pr',
          runId: 'wf-new',
          pullRequest: '#8761',
        });

        expect(answer).toMatchObject({
          pullRequest: 'o/r#8761',
          onlyLinkedFromMessages: true,
          lifecycle: expect.objectContaining({ readyAt: at(20) }),
        });
      });

      it('names the pull requests it has when asked about one the run never named', async () => {
        const answer = await reader.read(scope, {
          view: 'pr',
          runId: 'wf-new',
          pullRequest: '#12',
        });

        expect(answer).toMatchObject({
          error: 'UNKNOWN_PULL_REQUEST',
          pullRequests: ['o/r#7', 'o/r#9'],
        });
      });

      describe('on GitLab', () => {
        const merge = {
          key: 'git.acme.dev/g/sub/p!5',
          owner: 'g/sub',
          repo: 'p',
          number: 5,
          url: 'https://git.acme.dev/g/sub/p/-/merge_requests/5',
          kind: 'gitlab' as const,
          host: 'git.acme.dev',
          path: 'g/sub/p',
          marks: [],
          read: { unavailable: 'glab-signed-out' as const },
        };
        const gitlabLives = {
          forRuns: (runs: readonly { run: { id: string } }[]) =>
            Promise.resolve(new Map(runs.map(({ run }) => [run.id, [merge]]))),
          mentioned: () => Promise.resolve(null),
        } as unknown as PullRequestAfterDoneService;

        it.each([
          ['its URL', 'https://git.acme.dev/g/sub/p/-/merge_requests/5'],
          ['its key', 'git.acme.dev/g/sub/p!5'],
        ])(
          'finds a merge request by %s and says in words why glab could not read it',
          async (_name, named) => {
            const answer = await newReader(gitlabLives).read(scope, {
              view: 'pr',
              runId: 'wf-new',
              pullRequest: named,
            });

            expect(answer).toEqual({
              pullRequest: 'git.acme.dev/g/sub/p!5',
              url: 'https://git.acme.dev/g/sub/p/-/merge_requests/5',
              doneMarks: [],
              lifecycle: null,
              lifecycleUnavailable: 'glab-signed-out',
              lifecycleUnavailableText: 'glab is not signed in to git.acme.dev',
            });
          },
        );

        it('names the unread lists of a merge request instead of counting them as none', async () => {
          const unreadLife = {
            ...merge,
            read: {
              lifecycle: {
                ...lifecycle,
                readyAt: null,
                readyEvents: [],
                pushes: [],
                changesRequested: [],
                unread: ['pushes', 'forcePushes', 'changesRequested' as const],
              },
            },
          } as unknown as typeof merge;
          const answer = await newReader({
            forRuns: (runs: readonly { run: { id: string } }[]) =>
              Promise.resolve(
                new Map(runs.map(({ run }) => [run.id, [unreadLife]])),
              ),
            mentioned: () => Promise.resolve(null),
          } as unknown as PullRequestAfterDoneService).read(scope, {
            view: 'pr',
            runId: 'wf-new',
          });

          expect(answer).toMatchObject({
            pullRequests: expect.arrayContaining([
              expect.objectContaining({
                pullRequest: 'git.acme.dev/g/sub/p!5',
                lifecycle: expect.objectContaining({
                  totals: expect.objectContaining({
                    pushes: null,
                    changesRequested: null,
                  }),
                  unread: ['pushes', 'forcePushes', 'changesRequested'],
                }),
              }),
            ]),
          });
        });
      });
    });

    it('counts the questions put to the user up to each run’s snapshot', async () => {
      await teamRun('wf-q', 3_000);
      const question = {
        toolName: 'AskUserQuestion',
        questions: [{ question: 'Ship it?' }],
      };
      await row('wf-q', 0, 'message', { text: 'go' }, 0, 'dev');
      await row('wf-q', 1, 'approval_request', question, 1, 'dev');
      await row('wf-q', 2, 'approval_verdict', { allow: true }, 2, 'dev');
      await row('wf-q', 3, 'turn_complete', turn('opus', 1, 3_000), 3, 'dev');
      await row('wf-q', 4, 'approval_request', question, 4, 'dev');

      const answer = await reader.read(
        {
          sourceRunId: 'wf-q',
          snapshotSeq: 3,
          sourceWorking: false,
          team: {
            slug: 'team',
            runs: [{ runId: 'wf-q', snapshotSeq: 3, working: false }],
          },
        },
        { view: 'runs' },
      );

      expect(answer.runs).toEqual([
        expect.objectContaining({ runId: 'wf-q', questionsAsked: 1 }),
      ]);
    });

    it("compares the runs and each member's models, every turn up to each run's own snapshot", async () => {
      const answer = await reader.read(scope, { view: 'runs' });

      expect(answer.team).toBe('team');
      expect(answer.runs).toEqual([
        expect.objectContaining({
          runId: 'wf-new',
          turns: 2,
          costUsd: 4,
          calls: 0,
          nodes: [
            expect.objectContaining({
              node: 'dev',
              turns: 2,
              workedMs: 8_000,
              costUsd: 4,
            }),
          ],
          questionsAsked: 0,
          pullRequests: [
            {
              pullRequest: 'o/r#7',
              acceptance: 'accepted',
              reviewRounds: 2,
              draft: false,
              changesRequestedRounds: 0,
              msToAccepted: 0,
            },
          ],
        }),
        expect.objectContaining({
          runId: 'wf-old',
          turns: 1,
          costUsd: 1,
          nodes: [
            expect.objectContaining({
              node: 'dev',
              turns: 1,
              workedMs: 4_000,
              costUsd: 1,
            }),
          ],
        }),
        { runId: 'wf-gone', gone: true, flags: 0 },
      ]);
      expect(answer.calls).toEqual([]);
      expect(answer.models).toEqual([
        expect.objectContaining({
          node: 'dev',
          model: 'opus',
          runs: 1,
          turns: 2,
          costUsd: 4,
          costPerTurnUsd: 2,
        }),
        expect.objectContaining({
          node: 'dev',
          model: 'sonnet',
          runs: 1,
          turns: 1,
          costUsd: 1,
        }),
      ]);
    });

    // cursor reports no timing: its working time is the wall clock's ledger,
    // and its completed turn is drawn from its lane's previous row.
    it("times a member its CLI did not time by the wall clock, up to the run's snapshot", async () => {
      await row('wf-old', 2, 'message', { text: 'checking' }, 100, 'qa');
      await row('wf-old', 3, 'turn_complete', { usage: {} }, 100.002, 'qa');
      await row('wf-old', 5, 'turn_complete', { usage: {} }, 100.004, 'qa');
      await wallTurns.record('wf-old', [
        { seq: 3, memberId: 'qa', ms: 90_000 },
        // Past the run's snapshot.
        { seq: 5, memberId: 'qa', ms: 40_000 },
      ]);
      const wider = {
        ...scope,
        team: {
          slug: 'team',
          runs: [{ runId: 'wf-old', snapshotSeq: 4, working: false }],
        },
      };

      const answer = await reader.read(wider, { view: 'runs' });
      const [old] = answer.runs as { nodes: Record<string, unknown>[] }[];

      expect(old!.nodes).toEqual([
        expect.objectContaining({ node: 'dev', workedMs: 4_000 }),
        expect.objectContaining({
          node: 'qa',
          workedMs: 90_000,
          busyMs: null,
          criticalPathMs: null,
        }),
      ]);
      expect(answer.nodes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ node: 'qa', workedMs: 90_000 }),
        ]),
      );
      expect(answer.models).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            node: 'qa',
            turns: 1,
            timedTurns: 0,
            avgTurnMs: null,
          }),
        ]),
      );
    });

    it('pages a long comparison rather than dropping runs, and names a run with no rows yet', async () => {
      const many = Array.from({ length: 30 }, (_, index) => `wf-${index}`);
      for (const [index, id] of many.entries()) {
        await teamRun(id, 10_000 + index, `${id} ${'t'.repeat(600)}`);
        await row(id, 0, 'message', { text: 'go' }, 0, 'dev');
        for (let seq = 1; seq <= 3; seq += 1) {
          await row(
            id,
            seq,
            'turn_complete',
            turn(`model-${seq}`, 1, 1_000),
            seq,
            `node-${seq}-${'x'.repeat(60)}`,
          );
        }
      }
      await teamRun('wf-empty', 9_000);
      const wide = {
        ...scope,
        team: {
          slug: 'team',
          runs: [
            ...many.map((runId) => ({ runId, snapshotSeq: 3, working: false })),
            { runId: 'wf-empty', snapshotSeq: 0, working: false },
          ],
        },
      };

      let text = '';
      let offset: number | undefined = 0;
      while (offset !== undefined) {
        const page = await reader.read(wide, { view: 'runs', offset });
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
          PAGE_BYTES,
        );
        text += page.text as string;
        offset = (page.next as { offset: number } | null)?.offset;
      }
      const whole = JSON.parse(text) as {
        runs: { runId: string; note?: string }[];
        models: unknown[];
      };

      expect(whole.runs).toHaveLength(31);
      expect(whole.runs.at(-1)).toMatchObject({
        runId: 'wf-empty',
        note: 'The run has no rows yet.',
      });
      expect(whole.models).toHaveLength(3);
    });

    it('answers by the read’s deadline on 140 runs of 400 ms each and names the ones it had no time for', async () => {
      const many = Array.from({ length: 140 }, (_, at) => `wf-many-${at}`);
      for (const [at, runId] of many.entries()) {
        await teamRun(runId, at);
        await row(runId, 0, 'message', { text: 'go' }, 0, 'dev');
      }
      const wide = {
        ...scope,
        team: {
          slug: 'team',
          runs: many.map((runId) => ({
            runId,
            snapshotSeq: 0,
            working: false,
          })),
        },
      };
      const start = 1_000_000;
      // The call began 1 ms before its first fold, so the deadline falls inside
      // a fold and only the deadline's own timer can end that wait.
      const called = start - 1;
      const deadline =
        called + toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS;
      const foldMs = 400;
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'Date'],
        now: start,
      });
      const timeline = ThreadTimelineService.prototype.read;
      let folding = Promise.withResolvers<void>();
      vi.spyOn(ThreadTimelineService.prototype, 'read').mockImplementation(
        async function (
          this: ThreadTimelineService,
          ...args: Parameters<ThreadTimelineService['read']>
        ) {
          await new Promise((resolve) => {
            setTimeout(resolve, foldMs);
            folding.resolve();
          });
          return timeline.apply(this, args);
        },
      );

      try {
        const first = reader.read(
          wide,
          { view: 'runs', offset: 0 },
          null,
          null,
          called,
        );
        // Time moves only while a fold waits on it, and stops at the deadline:
        // the reader's own work takes real turns of the event loop, and an
        // answer that waited for a later moment never comes.
        while (Date.now() < deadline) {
          await Promise.race([folding.promise, first]);
          folding = Promise.withResolvers<void>();
          await vi.advanceTimersByTimeAsync(
            Math.min(foldMs, deadline - Date.now()),
          );
        }
        let page = await first;
        let text = '';
        let whole: Record<string, unknown> | null = null;
        for (;;) {
          if (typeof page.text !== 'string') {
            whole = page;
            break;
          }
          text += page.text;
          const offset = (page.next as { offset: number } | null)?.offset;
          if (offset === undefined) {
            break;
          }
          page = await reader.read(wide, { view: 'runs', offset });
        }
        const answer = (whole ?? JSON.parse(text)) as {
          runs: { runId: string; notFolded?: true; turns?: number }[];
          runsNotFolded?: { count: number; listed: string[] };
        };
        const late = answer.runs.filter((run) => run.notFolded === true);

        expect(answer.runs).toHaveLength(140);
        expect(late.length).toBe(
          140 - (Math.ceil((deadline - start) / foldMs) - 1),
        );
        expect(answer.runsNotFolded?.count).toBe(late.length);
        expect(answer.runsNotFolded?.listed).toEqual(
          late.slice(0, 30).map((run) => run.runId),
        );
        expect(late.every((run) => run.turns === undefined)).toBe(true);
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });

    it('answers by the deadline while one run is still folding, marks that run and the rest late, and reads nothing more for it', async () => {
      for (const [at, runId] of ['wf-slow', 'wf-after'].entries()) {
        await teamRun(runId, at);
        await row(runId, 0, 'message', { text: 'go' }, 0, 'dev');
      }
      const start = 5_000_000;
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'Date'],
        now: start,
      });
      const nodeSums = vi.spyOn(WallTurnDao.prototype, 'nodeSums');
      const timeline = ThreadTimelineService.prototype.read;
      const read = vi
        .spyOn(ThreadTimelineService.prototype, 'read')
        .mockImplementation(async function (
          this: ThreadTimelineService,
          ...args: Parameters<ThreadTimelineService['read']>
        ) {
          await new Promise((resolve) => {
            setTimeout(resolve, 1_500);
          });
          return timeline.apply(this, args);
        });

      try {
        let answeredAt: number | null = null;
        const folding = reader
          .foldRuns(
            ['wf-slow', 'wf-after'].map((runId) => ({
              runId,
              snapshotSeq: 0,
              working: false,
            })),
            undefined,
            start + 100,
          )
          .then((folds) => {
            answeredAt = Date.now();
            return folds;
          });
        await vi.advanceTimersByTimeAsync(100);

        expect(answeredAt).toBe(start + 100);

        await vi.advanceTimersByTimeAsync(2_000);
        const folds = await folding;

        expect(
          folds.map(({ analysed, folded, late }) => [
            analysed.runId,
            folded,
            late,
          ]),
        ).toEqual([
          ['wf-slow', null, true],
          ['wf-after', null, true],
        ]);
        expect(read).toHaveBeenCalledTimes(1);
        expect(nodeSums).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
        vi.restoreAllMocks();
      }
    });

    describe('the fold’s deadline at its edges', () => {
      const analysedOf = (ids: readonly string[]) =>
        ids.map((runId) => ({ runId, snapshotSeq: 0, working: false }));
      const seed = async (ids: readonly string[]): Promise<void> => {
        for (const [at, runId] of ids.entries()) {
          await teamRun(runId, at);
          await row(runId, 0, 'message', { text: 'go' }, 0, 'dev');
        }
      };
      const slowRows = (ids: readonly string[], ms: number) => {
        const getById = RunDao.prototype.getById;
        return vi
          .spyOn(RunDao.prototype, 'getById')
          .mockImplementation(async function (
            this: RunDao,
            ...args: Parameters<RunDao['getById']>
          ) {
            if (ids.includes(args[0])) {
              await new Promise((resolve) => {
                setTimeout(resolve, ms);
              });
            }
            return getById.apply(this, args);
          });
      };

      afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
      });

      it('drops a first read that held the event loop past the deadline, marks that run and the rest late, and starts no further read', async () => {
        const ids = ['wf-block', 'wf-block-1', 'wf-block-2'];
        await seed(ids);
        const start = 6_000_000;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        const nodeSums = vi.spyOn(WallTurnDao.prototype, 'nodeSums');
        const timeline = ThreadTimelineService.prototype.read;
        const read = vi
          .spyOn(ThreadTimelineService.prototype, 'read')
          .mockImplementation(function (
            this: ThreadTimelineService,
            ...args: Parameters<ThreadTimelineService['read']>
          ) {
            vi.setSystemTime(Date.now() + 170);
            return timeline.apply(this, args);
          });

        const folds = await reader.foldRuns(
          analysedOf(ids),
          undefined,
          start + 100,
        );

        expect(Date.now()).toBe(start + 170);
        expect(
          folds.map(({ analysed, folded, late }) => [
            analysed.runId,
            folded,
            late,
          ]),
        ).toEqual(ids.map((runId) => [runId, null, true]));
        expect(read).toHaveBeenCalledTimes(1);
        expect(nodeSums).not.toHaveBeenCalled();
      });

      it('reads no more rows past the deadline when none were given and answers by it', async () => {
        const ids = ['wf-meta-0', 'wf-meta-1', 'wf-meta-2', 'wf-meta-3'];
        await seed(ids);
        const start = 7_000_000;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        const rowReads = slowRows(ids, 400);
        const read = vi.spyOn(ThreadTimelineService.prototype, 'read');

        let answeredAt: number | null = null;
        const folding = reader
          .foldRuns(analysedOf(ids), undefined, start + 100)
          .then((folds) => {
            answeredAt = Date.now();
            return folds;
          });
        await vi.advanceTimersByTimeAsync(100);

        expect(answeredAt).toBe(start + 100);

        await vi.advanceTimersByTimeAsync(2_000);
        const folds = await folding;

        expect(rowReads).toHaveBeenCalledTimes(1);
        expect(read).not.toHaveBeenCalled();
        expect(
          folds.map(({ run, folded, late }) => [run, folded, late]),
        ).toEqual(ids.map(() => [null, null, true]));
      });

      it('reads the analysed rows only until the deadline and marks the rest late', async () => {
        const ids = ['wf-rows-0', 'wf-rows-1', 'wf-rows-2'];
        await seed(ids);
        const start = 8_000_000;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        const rowReads = slowRows(ids, 400);

        let answeredAt: number | null = null;
        const reading = reader
          .analysedRows(analysedOf(ids), start + 100)
          .then((rows) => {
            answeredAt = Date.now();
            return rows;
          });
        await vi.advanceTimersByTimeAsync(100);

        expect(answeredAt).toBe(start + 100);

        await vi.advanceTimersByTimeAsync(2_000);
        const rows = await reading;

        expect(rowReads).toHaveBeenCalledTimes(1);
        expect(rows.map(({ run, late }) => [run, late])).toEqual(
          ids.map(() => [null, true]),
        );
      });

      const readWhole = async (
        first: Promise<Record<string, unknown>>,
        wide: Parameters<ThreadReaderService['read']>[0],
      ) => {
        let page = await first;
        let text = '';
        for (;;) {
          if (typeof page.text !== 'string') {
            return page;
          }
          text += page.text;
          const offset = (page.next as { offset: number } | null)?.offset;
          if (offset === undefined) {
            return JSON.parse(text) as Record<string, unknown>;
          }
          page = await reader.read(wide, { view: 'runs', offset });
        }
      };
      const budgetOf = (start: number) =>
        start + toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS;

      it('starts no flags read past the deadline and says the flags were not read, not that there are none', async () => {
        const ids = ['wf-flag-0', 'wf-flag-1', 'wf-flag-2', 'wf-flag-3'];
        await seed(ids);
        const wide = {
          ...scope,
          team: { slug: 'team', runs: analysedOf(ids) },
        };
        const start = 10_000_000;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        slowRows(ids, 20_000);
        const flagReads = vi.spyOn(AgentFlagDao.prototype, 'countsByRun');

        let answeredAt: number | null = null;
        const first = reader
          .read(wide, { view: 'runs', offset: 0 })
          .then((page) => {
            answeredAt = Date.now();
            return page;
          });
        await vi.advanceTimersByTimeAsync(4 * 20_000 + 1_000);
        const answer = (await readWhole(first, wide)) as {
          runs: Record<string, unknown>[];
          notReadInTime?: { parts: string[] };
        };

        expect(answeredAt!).toBeLessThanOrEqual(budgetOf(start));
        expect(flagReads).not.toHaveBeenCalled();
        expect(answer.runs.some((run) => 'flags' in run)).toBe(false);
        expect(answer.notReadInTime?.parts).toEqual([
          expect.stringContaining('unknown, not zero'),
        ]);
      });

      it('reads no version numbers or population past the deadline and says so', async () => {
        const ids = ['wf-index-0'];
        await seed(ids);
        const wide = {
          ...scope,
          team: { slug: 'team', runs: analysedOf(ids) },
        };
        const start = 11_000_000;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        const versionIndex = vi.fn(
          () =>
            new Promise<never>(() => {
              setTimeout(() => undefined, 60_000);
            }),
        );
        const population = vi.fn(() => Promise.resolve(null));

        let answeredAt: number | null = null;
        const first = reader
          .read(
            wide,
            { view: 'runs', offset: 0 },
            versionIndex as unknown as Parameters<
              ThreadReaderService['read']
            >[2],
            population as unknown as Parameters<ThreadReaderService['read']>[3],
          )
          .then((page) => {
            answeredAt = Date.now();
            return page;
          });
        await vi.advanceTimersByTimeAsync(70_000);
        const answer = (await readWhole(first, wide)) as {
          currentVersion: unknown;
          population: unknown;
          runs: { notFolded?: true }[];
          notReadInTime?: { parts: string[] };
        };

        expect(answeredAt).toBe(budgetOf(start));
        expect(population).not.toHaveBeenCalled();
        expect(answer.currentVersion).toBeNull();
        expect(answer.population).toBeNull();
        expect(answer.runs).toEqual([
          expect.objectContaining({ notFolded: true }),
        ]);
        expect(answer.notReadInTime?.parts).toEqual([
          expect.stringContaining('version numbers'),
          expect.stringContaining('population'),
          expect.stringContaining('unknown, not zero'),
        ]);
      });

      it('counts the window from when the tool call began, not from when the reader was reached', async () => {
        const ids = ['wf-entry-0', 'wf-entry-1'];
        await seed(ids);
        const wide = {
          ...scope,
          team: { slug: 'team', runs: analysedOf(ids) },
        };
        const start = 12_000_000;
        const toolStartedAt = start - 40_000;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        slowRows(ids, 5_000);

        let answeredAt: number | null = null;
        const first = reader
          .read(wide, { view: 'runs', offset: 0 }, null, null, toolStartedAt)
          .then((page) => {
            answeredAt = Date.now();
            return page;
          });
        await vi.advanceTimersByTimeAsync(20_000);
        const answer = (await readWhole(first, wide)) as {
          runsNotFolded?: { count: number };
        };

        expect(answeredAt!).toBeLessThanOrEqual(budgetOf(toolStartedAt));
        expect(answer.runsNotFolded?.count).toBe(2);
      });

      it('answers one held step after the deadline at most, starting nothing after it', async () => {
        const ids = ['wf-held-0', 'wf-held-1'];
        await seed(ids);
        const wide = {
          ...scope,
          team: { slug: 'team', runs: analysedOf(ids) },
        };
        const start = 13_000_000;
        const deadline = budgetOf(start);
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        const timeline = ThreadTimelineService.prototype.read;
        vi.spyOn(ThreadTimelineService.prototype, 'read').mockImplementation(
          function (
            this: ThreadTimelineService,
            ...args: Parameters<ThreadTimelineService['read']>
          ) {
            vi.setSystemTime(deadline + 170);
            return timeline.apply(this, args);
          },
        );
        const flagReads = vi.spyOn(AgentFlagDao.prototype, 'countsByRun');
        const nodeSums = vi.spyOn(WallTurnDao.prototype, 'nodeSums');

        let answeredAt: number | null = null;
        const first = reader
          .read(wide, { view: 'runs', offset: 0 })
          .then((page) => {
            answeredAt = Date.now();
            return page;
          });
        await vi.advanceTimersByTimeAsync(1_000);
        await readWhole(first, wide);

        expect(answeredAt).toBe(deadline + 170);
        expect(nodeSums).not.toHaveBeenCalled();
        expect(flagReads).not.toHaveBeenCalled();
      });

      it('starts no read of a run’s fold past its deadline once a read crossed it, the call figures’ own included', async () => {
        const ids = ['wf-calls-0'];
        await seed(ids);
        const start = 14_000_000;
        const deadline = start + 100;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        const began: [string, number][] = [];
        const rowsOfKinds = ItemDao.prototype.rowsOfKinds;
        vi.spyOn(ItemDao.prototype, 'rowsOfKinds').mockImplementation(
          async function (
            this: ItemDao,
            ...args: Parameters<ItemDao['rowsOfKinds']>
          ) {
            began.push([args[1].join(','), Date.now()]);
            if (args[1].length === 1 && args[1][0] === 'call_started') {
              await new Promise((resolve) => {
                setTimeout(resolve, 200);
              });
            }
            return rowsOfKinds.apply(this, args);
          },
        );
        const turnsBySeq = vi.spyOn(WallTurnDao.prototype, 'nodeTurnsBySeq');
        const holds = vi.fn(() => Promise.resolve(new Map()));
        const held = newReader(undefined, { turnHoldsOf: holds });

        let answeredAt: number | null = null;
        const folding = held
          .foldRuns(analysedOf(ids), undefined, deadline)
          .then((folds) => {
            answeredAt = Date.now();
            return folds;
          });
        await vi.advanceTimersByTimeAsync(2_000);
        const folds = await folding;

        expect(answeredAt!).toBeLessThanOrEqual(deadline);
        expect(folds.map(({ late }) => late)).toEqual([true]);
        expect(began.filter(([, at]) => at >= deadline)).toEqual([]);
        expect(turnsBySeq).not.toHaveBeenCalled();
        expect(holds).not.toHaveBeenCalled();
      });

      it('gives view=runs one budget from the start of the read to its answer, rows included', async () => {
        const ids = [
          'wf-slow-row-0',
          'wf-slow-row-1',
          'wf-slow-row-2',
          'wf-slow-row-3',
        ];
        await seed(ids);
        const wide = {
          ...scope,
          team: { slug: 'team', runs: analysedOf(ids) },
        };
        const start = 9_000_000;
        const deadline =
          start + toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS;
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        slowRows(ids, 20_000);

        let answeredAt: number | null = null;
        const first = reader
          .read(wide, { view: 'runs', offset: 0 })
          .then((page) => {
            answeredAt = Date.now();
            return page;
          });
        await vi.advanceTimersByTimeAsync(4 * 20_000 + 1_000);
        let page = await first;
        let text = '';
        let whole: Record<string, unknown> | null = null;
        for (;;) {
          if (typeof page.text !== 'string') {
            whole = page;
            break;
          }
          text += page.text;
          const offset = (page.next as { offset: number } | null)?.offset;
          if (offset === undefined) {
            break;
          }
          page = await reader.read(wide, { view: 'runs', offset });
        }
        const answer = (whole ?? JSON.parse(text)) as {
          runs: { runId: string; notFolded?: true }[];
          runsNotFolded?: { count: number };
        };

        expect(answeredAt).not.toBeNull();
        expect(answeredAt!).toBeLessThanOrEqual(deadline);
        expect(
          answer.runs.map(({ runId, notFolded }) => [runId, notFolded]),
        ).toEqual(ids.map((runId) => [runId, true]));
        expect(answer.runsNotFolded?.count).toBe(4);
      });
    });

    it('masks a registered secret in the comparison before cutting it into pages', async () => {
      const secret = 'ghp_SECRETsecretSECRETsecret0123456789';
      registerSecret(secret, 'github token');
      const many = Array.from({ length: 40 }, (_, index) => `wf-m${index}`);
      for (const [index, id] of many.entries()) {
        await teamRun(
          id,
          20_000 + index,
          `${id} ${secret} ${'p'.repeat(index * 37)}`,
        );
        await row(id, 0, 'message', { text: 'go' }, 0, 'dev');
        await row(id, 1, 'turn_complete', turn('opus', 1, 1_000), 1, 'dev');
      }
      const wide = {
        ...scope,
        team: {
          slug: 'team',
          runs: many.map((runId) => ({
            runId,
            snapshotSeq: 1,
            working: false,
          })),
        },
      };

      const pages: string[] = [];
      let offset: number | undefined = 0;
      while (offset !== undefined) {
        const page = await reader.read(wide, { view: 'runs', offset });
        pages.push(page.text as string);
        offset = (page.next as { offset: number } | null)?.offset;
      }

      expect(pages.length).toBeGreaterThan(1);
      for (const page of pages) {
        expect(page).not.toContain('ghp_SECRET');
        expect(page).not.toContain('0123456789');
      }
    });

    it('cuts every later page from the comparison the first page was cut from, and refuses one that lapsed', async () => {
      const now = vi.spyOn(Date, 'now');
      try {
        now.mockReturnValue(1_000_000);
        const first = await reader.read(scope, { view: 'runs' });
        const fork = orm.em.fork();
        (await fork.findOneOrFail(Run, { id: 'wf-new' })).status = 'failed';
        await fork.flush();
        // A later page within the window is cut from the same text, though a
        // run moved on; a read from the start folds afresh.
        now.mockReturnValue(1_000_000 + 4 * 60_000);
        expect(JSON.stringify(first)).not.toContain('"statusNow":"failed"');
        expect(
          (await reader.read(scope, { view: 'runs', offset: 10 })).error,
        ).toBeUndefined();
        expect(
          JSON.stringify(await reader.read(scope, { view: 'runs' })),
        ).toContain('"statusNow":"failed"');
        // The window is counted from the last read, not the first.
        now.mockReturnValue(1_000_000 + 8 * 60_000);
        expect(
          (await reader.read(scope, { view: 'runs', offset: 10 })).error,
        ).toBeUndefined();

        now.mockReturnValue(1_000_000 + 20 * 60_000);
        expect(
          (await reader.read(scope, { view: 'runs', offset: 10 })).error,
        ).toBe('RUNS_CHANGED');
      } finally {
        now.mockRestore();
      }
    });

    it('keeps the comparison being paged while overviews that fit one page are read', async () => {
      await reader.read(scope, { view: 'runs' });
      for (let snapshotSeq = 0; snapshotSeq < 6; snapshotSeq += 1) {
        await reader.read(
          { sourceRunId: 'source', snapshotSeq, sourceWorking: false },
          { view: 'overview' },
        );
      }

      expect(
        (await reader.read(scope, { view: 'runs', offset: 10 })).error,
      ).toBeUndefined();
    });

    it('reads an archived run of its sample as it read the run while it was live', async () => {
      const readEveryView = async (from: ThreadReaderService) => ({
        runs: await from.read(scope, { view: 'runs' }),
        overview: await from.read(scope, {
          view: 'overview',
          runId: 'wf-old',
        }),
        items: await from.read(scope, { view: 'items', runId: 'wf-old' }),
        team: await from.analysedTeamOf(scope, {
          sourceRunId: 'wf-old',
          snapshotSeq: 1,
          sourceWorking: false,
        }),
      });

      const live = await readEveryView(reader);

      const shelve = orm.em.fork();
      const row = await shelve.findOneOrFail(Run, 'wf-old');
      row.archivedAt = new Date();
      await shelve.flush();
      const archived = await readEveryView(newReader());

      expect(live.items.snapshotSeq).toBe(1);
      expect(live.team?.slug).toBe('team');
      expect(JSON.stringify(live.runs)).toContain('wf-old');
      expect(archived).toEqual(live);
    });

    it('reads one of its runs by runId, and refuses a chat of no team', async () => {
      const older = await reader.read(scope, {
        view: 'items',
        runId: 'wf-old',
      });
      const newest = await reader.read(scope, { view: 'items' });
      const stranger = await reader.read(scope, {
        view: 'items',
        runId: 'source',
      });

      expect(older.snapshotSeq).toBe(1);
      expect(newest.snapshotSeq).toBe(3);
      expect(stranger.error).toBe('NOT_A_TEAM_RUN');
    });

    describe('a run outside the sample', () => {
      const sampleOf = (): AnalysisSource & { team: AnalysedTeam } => ({
        sourceRunId: 'wf-new',
        snapshotSeq: 3,
        sourceWorking: false,
        team: {
          slug: 'team',
          runs: [{ runId: 'wf-new', snapshotSeq: 3, working: false }],
        },
      });

      it('opens an archived run of the team, pinned at its first read while it moves on', async () => {
        const fork = orm.em.fork();
        const shelved = await fork.findOneOrFail(Run, 'wf-old');
        shelved.archivedAt = new Date();
        await fork.flush();
        const turn = sampleOf();

        const first = await reader.read(turn, {
          view: 'items',
          runId: 'wf-old',
        });
        await row('wf-old', 2, 'message', { text: 'later' }, 9, 'dev');
        const again = await reader.read(turn, {
          view: 'items',
          runId: 'wf-old',
        });
        const past = await reader.read(turn, {
          view: 'item',
          runId: 'wf-old',
          seq: 2,
        });

        expect(first.snapshotSeq).toBe(1);
        expect(again).toEqual(first);
        expect(past.error).toBe('PAST_SNAPSHOT');
        expect(turn.team.opened?.get('wf-old')).toEqual({
          runId: 'wf-old',
          snapshotSeq: 1,
          working: false,
        });
        expect(turn.team.runs).toHaveLength(1);
      });

      it('reads a later turn afresh, since a new turn pins again', async () => {
        await reader.read(sampleOf(), { view: 'items', runId: 'wf-old' });
        await row('wf-old', 2, 'message', { text: 'later' }, 9, 'dev');

        const later = await reader.read(sampleOf(), {
          view: 'items',
          runId: 'wf-old',
        });

        expect(later.snapshotSeq).toBe(2);
      });

      it('keeps the pin that landed first when two reads race', async () => {
        const turn = sampleOf();
        const winner = { runId: 'wf-old', snapshotSeq: 0, working: true };

        const racing = reader.readSourceOf(turn, 'wf-old');
        Object.assign(turn.team, { opened: new Map([['wf-old', winner]]) });

        expect(await racing).toEqual({
          sourceRunId: 'wf-old',
          snapshotSeq: 0,
          sourceWorking: true,
        });
      });

      it('refuses another team, a deleted run, a chat of no team and a run with no rows, pinning none', async () => {
        const fork = orm.em.fork();
        fork.persist(
          Object.assign(new Run(), {
            id: 'wf-other',
            title: 'Theirs',
            status: 'completed',
            teamId: 'other-team',
          }),
        );
        await fork.flush();
        await row('wf-other', 0, 'message', { text: 'theirs' }, 0, 'dev');
        await teamRun('wf-empty', 50);
        const turn = sampleOf();
        const errorOf = async (runId: string) =>
          (await reader.read(turn, { view: 'overview', runId })).error;

        expect(await errorOf('wf-other')).toBe('OTHER_TEAM_RUN');
        expect(await errorOf('no-such-run')).toBe('RUN_GONE');
        expect(await errorOf('source')).toBe('NOT_A_TEAM_RUN');
        expect(await errorOf('wf-empty')).toBe('RUN_EMPTY');
        expect(turn.team.opened).toBeUndefined();
      });
    });

    it('names its own team to view=team and the save, with the newest run’s start copy only while that run exists', async () => {
      const fork = orm.em.fork();
      const newest = await fork.findOneOrFail(Run, { id: 'wf-new' });
      newest.teamSnapshot = 'name: Team';
      newest.customInstructions = 'MINE';
      newest.replyLanguage = 'Russian';
      newest.taskInstructions = 'CARD';
      newest.projectInstructions = 'PROJECT';
      newest.memoryIndex = 'INDEX';
      await fork.flush();

      expect(await reader.analysedTeamOf(scope)).toEqual({
        slug: 'team',
        snapshot: 'name: Team',
        baseSnapshot: 'name: Team',
        overlaySnapshot: null,
        projectId: null,
        instructions: {
          customInstructions: 'MINE',
          replyLanguage: 'Russian',
          taskInstructions: 'CARD',
          projectInstructions: 'PROJECT',
          memoryIndex: 'INDEX',
          knowledgeIndex: null,
        },
      });
      expect(
        await reader.analysedTeamOf({ ...scope, sourceRunId: 'wf-gone' }),
      ).toEqual({
        slug: 'team',
        snapshot: null,
        baseSnapshot: null,
        overlaySnapshot: null,
        instructions: null,
      });
      const older = await fork.findOneOrFail(Run, { id: 'wf-old' });
      older.teamSnapshot = 'name: Team v1';
      await fork.flush();
      // A run named reads against its own copy, with its own instructions.
      expect(
        await reader.analysedTeamOf(scope, {
          sourceRunId: 'wf-old',
          snapshotSeq: 1,
          sourceWorking: false,
        }),
      ).toEqual({
        slug: 'team',
        snapshot: 'name: Team v1',
        baseSnapshot: 'name: Team v1',
        overlaySnapshot: null,
        projectId: null,
        instructions: {
          customInstructions: null,
          replyLanguage: null,
          taskInstructions: null,
          projectInstructions: null,
          memoryIndex: null,
          knowledgeIndex: null,
        },
      });
      expect(
        await reader.analysedTeamOf({
          sourceRunId: 'source',
          snapshotSeq: 0,
          sourceWorking: false,
        }),
      ).toBeNull();
    });

    it('answers view=runs only for a team analysis, and a thread analysis no other run', async () => {
      const thread = {
        sourceRunId: 'source',
        snapshotSeq: 0,
        sourceWorking: false,
      };

      expect((await reader.read(thread, { view: 'runs' })).error).toBe(
        'UNSUPPORTED',
      );
      expect(
        (await reader.read(thread, { view: 'overview', runId: 'wf-new' }))
          .error,
      ).toBe('NOT_ANALYSED');
    });
  });

  describe('the card’s runs folded in the time a read has', () => {
    const START = 5_000_000;
    const RUNS = 140;
    const window = toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS;
    const analysed = Array.from({ length: RUNS }, (_, at) => ({
      runId: `run-${at}`,
      snapshotSeq: 10,
      working: false,
    }));
    const rows = analysed.map((entry) => {
      const run = new Run();
      run.id = entry.runId;
      run.title = entry.runId;
      return { analysed: entry, run };
    });
    let clock = START;

    const foldTakes = (ms: number): void => {
      vi.spyOn(ThreadTimelineService.prototype, 'read').mockImplementation(
        () => {
          clock += ms;
          return Promise.resolve({
            fold: {
              turns: [],
              lanes: [],
              calls: [],
              totals: { costUsd: null },
            },
            timeline: {},
          } as never);
        },
      );
    };

    beforeEach(() => {
      clock = START;
      vi.spyOn(Date, 'now').mockImplementation(() => clock);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('stays inside the time of the read when the runs fold slowly, leaving the tail of the runs late rather than folded', async () => {
      foldTakes(1_000);

      const folds = await reader.cardFolds(analysed, rows, START);

      const folded = folds.filter(({ folded: entry }) => entry !== null);
      const late = folds.filter(({ late: unread }) => unread === true);
      expect(folded.length).toBeGreaterThan(0);
      expect(late.length).toBeGreaterThan(0);
      expect(folded.length + late.length).toBe(RUNS);
      expect(late.map(({ analysed: entry }) => entry.runId)).toEqual(
        analysed.slice(folded.length).map((entry) => entry.runId),
      );
      expect(clock - START).toBeLessThanOrEqual(window + 1_000);
    });

    it('hands back the row of every run it had no time to fold, so the team copy of each one stays readable', async () => {
      foldTakes(1_000);

      const folds = await reader.cardFolds(analysed, rows, START);

      const late = folds.filter(({ late: unread }) => unread === true);
      expect(late.length).toBeGreaterThan(1);
      for (const fold of late) {
        expect(fold.folded).toBeNull();
        expect(fold.run).toBe(
          rows.find((row) => row.analysed.runId === fold.analysed.runId)?.run,
        );
      }
    });

    it('leaves a run without its row when the row was not read either, and a deleted run as it was', async () => {
      foldTakes(1_000);
      const unreadRows = rows.map((row, at) =>
        at === 0
          ? { analysed: row.analysed, run: null }
          : at < 50
            ? row
            : { analysed: row.analysed, run: null, late: true as const },
      );

      const folds = await reader.cardFolds(analysed, unreadRows, START);

      expect(folds[0]).toEqual({
        analysed: analysed[0],
        run: null,
        folded: null,
      });
      expect(folds.slice(1, 50).some(({ late }) => late === true)).toBe(true);
      expect(folds.slice(50).every(({ late }) => late === true)).toBe(true);
      expect(folds.slice(50).filter(({ run }) => run !== null)).toEqual([]);
    });

    it('folds every run, and marks none late, when the fold fits the time', async () => {
      foldTakes(100);

      const folds = await reader.cardFolds(analysed, rows, START);

      expect(folds.every(({ folded }) => folded !== null)).toBe(true);
      expect(folds.some(({ late }) => late === true)).toBe(false);
    });
  });

  describe('the card’s reads together, in the time a read has', () => {
    const BEGAN = 9_000_000;
    const FOLDS = 140;
    const ends = toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS;
    const analysed = Array.from({ length: FOLDS }, (_, at) => ({
      runId: `run-${at}`,
      snapshotSeq: 10,
      working: false,
    }));
    const noop = (): void => undefined;
    const arrives = <T>(value: T, ms: number): Promise<T> =>
      new Promise((resolve) => {
        setTimeout(() => resolve(value), ms);
      });

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      vi.setSystemTime(BEGAN);
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    const rowsTake = (ms: number): void => {
      vi.spyOn(RunDao.prototype, 'getById').mockImplementation((runId) => {
        const run = new Run();
        run.id = runId;
        run.title = runId;
        return arrives(run, ms);
      });
    };

    const foldsTake = (ms: number): void => {
      vi.spyOn(ThreadTimelineService.prototype, 'read').mockImplementation(() =>
        arrives(
          {
            fold: {
              turns: [],
              lanes: [],
              calls: [],
              totals: { costUsd: null },
            },
            timeline: {},
          } as never,
          ms,
        ),
      );
    };

    const rowsThenFolds = async () => {
      const rows = await reader.cardRows(analysed, BEGAN);
      return reader.cardFolds(analysed, rows, BEGAN);
    };

    const settle = async <T>(reads: Promise<T>): Promise<T> => {
      let finished = false;
      const settled = reads.finally(() => {
        finished = true;
      });
      for (let second = 0; second < 150 && !finished; second += 1) {
        await vi.advanceTimersByTimeAsync(1_000);
      }
      return settled;
    };

    it('answers a read that outlasts the time with null, one that fits with its answer, and does not start one once the time is gone', async () => {
      await expect(
        reader.withinCardTime(() => Promise.resolve('index'), BEGAN),
      ).resolves.toBe('index');
      let late: string | null | undefined;
      void reader
        .withinCardTime(() => new Promise<string>(noop), BEGAN)
        .then((answer) => {
          late = answer;
        });

      await vi.advanceTimersByTimeAsync(ends - 1);
      expect(late).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(late).toBeNull();
      const never = vi.fn(() => Promise.resolve('never'));
      await expect(reader.withinCardTime(never, BEGAN)).resolves.toBeNull();
      expect(never).not.toHaveBeenCalled();
    });

    it('ends the rows and the fold of 140 runs, the version index and the population all by the same instant, so only the aggregation and the write are left after it', async () => {
      rowsTake(100);
      foldsTake(1_000);

      const [folds, index, population, slow] = await settle(
        Promise.all([
          rowsThenFolds(),
          reader.withinCardTime(() => arrives('index', 7_000), BEGAN),
          reader.withinCardTime(() => arrives('population', 3_000), BEGAN),
          reader.withinCardTime(() => arrives('too slow', 3_600_000), BEGAN),
        ]),
      );

      expect(Date.now() - BEGAN).toBeLessThanOrEqual(ends);
      expect([index, population, slow]).toEqual(['index', 'population', null]);
      const folded = folds.filter(({ folded: entry }) => entry !== null);
      const late = folds.filter(({ late: unread }) => unread === true);
      expect(folded.length).toBeGreaterThan(0);
      expect(late.length).toBeGreaterThan(0);
      expect(folded.length + late.length).toBe(FOLDS);
    });

    it('leaves every run late, none folded, when reading the rows alone takes all the time', async () => {
      rowsTake(1_000);
      foldsTake(1_000);

      const folds = await settle(rowsThenFolds());

      expect(Date.now() - BEGAN).toBeLessThanOrEqual(ends);
      expect(folds).toHaveLength(FOLDS);
      expect(
        folds.every(({ late, folded }) => late === true && folded === null),
      ).toBe(true);
    });
  });

  describe('a system analysis turn', () => {
    const FROZEN_FLAG = {
      handle: 'F-busy1',
      runId: 'source',
      seq: 1,
      occurredAt: '2026-11-05T10:00:00.000Z',
      memberId: null,
      callId: null,
      agentKind: null,
      model: null,
      teamSlug: null,
      projectId: null,
      runKind: 'chat',
      runTitle: 'Slow thread',
      cost: 'work',
      category: 'other',
      minutesLost: null,
      summary: 'the fetch retried',
      detail: null,
      automatic: true,
    };
    const FROZEN_DIGEST = {
      period: {
        from: '2026-11-01T00:00:00.000Z',
        to: '2026-11-08T00:00:00.000Z',
        days: 7,
      },
      totals: {
        threadsWithSignals: 2,
        flags: 1,
        failedToolCalls: 0,
        systemThreads: 1,
      },
      flags: [FROZEN_FLAG],
      goneFlags: [],
      threads: [
        {
          runId: 'source',
          title: 'Slow thread',
          kind: 'chat',
          teamSlug: null,
          projectId: null,
          archived: false,
          lastActivityAt: '2026-11-05T10:00:00.000Z',
          score: 5,
          signals: {
            workFlags: 1,
            disagreementFlags: 0,
            outcome: null,
            unmetGoals: 0,
            refusedApprovals: 0,
            corrections: 0,
            analysisRefusals: 0,
            failedToolCalls: 0,
          },
          failedTools: [],
          snapshotSeq: 0,
        },
      ],
    };
    const TURN = () =>
      systemAnalysisTurn('analysis-1', [
        { runId: 'source', snapshotSeq: 0, working: false },
        { runId: 'pinned-lesson', snapshotSeq: 1, working: false },
      ])!;

    async function insertInto(
      runId: string,
      seq: number,
      text: string,
    ): Promise<void> {
      const fork = orm.em.fork();
      fork.create(Item, {
        runId,
        seq,
        kind: 'message',
        role: 'assistant',
        payload: JSON.stringify({ text }),
        createdAt: new Date(T0 + seq * 1000),
        updatedAt: new Date(T0 + seq * 1000),
      });
      await fork.flush();
    }

    beforeEach(async () => {
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Run(), {
          id: 'pinned-lesson',
          status: 'completed',
          title: 'Lessons reflection',
          analysisPurpose: 'lessons',
        } as Run),
      );
      fork.persist(
        Object.assign(new Run(), {
          id: 'analysis-1',
          status: 'completed',
          title: 'System analysis',
          analysisPurpose: 'system',
          analysisDigest: JSON.stringify(FROZEN_DIGEST),
        } as Run),
      );
      fork.persist(
        Object.assign(new Run(), {
          id: 'outside',
          status: 'completed',
          title: 'Not in the digest',
        } as Run),
      );
      await fork.flush();
      for (const seq of [0, 1, 2, 3]) {
        await insertInto('pinned-lesson', seq, `lesson row ${seq}`);
      }
    });

    it('answers view=digest with the frozen digest, its totals first and its flags after the threads', async () => {
      const answer = await reader.read(TURN(), { view: 'digest' });

      expect(Object.keys(answer)).toEqual([
        'period',
        'totals',
        'threads',
        'flags',
        'goneFlags',
        'next',
      ]);
      expect(answer).toMatchObject({
        flags: [FROZEN_FLAG],
        totals: FROZEN_DIGEST.totals,
        threads: FROZEN_DIGEST.threads,
      });
      expect(answer.error).toBeUndefined();
    });

    it('puts the period totals and geniro tool errors on the first page however many flags follow, and its JSON parts join into the digest', async () => {
      const geniroToolErrors = Array.from({ length: 15 }, (_, index) => ({
        tool: `mcp__geniro__tool_${index}`,
        signature: `TIMEOUT: tool ${index} gave up`,
        count: 40 - index,
        example: { runId: 'source', seq: index },
        threads: 3,
        readable: true,
        error: `TIMEOUT: tool ${index} gave up ` + 'e'.repeat(160),
      }));
      const totals = {
        ...FROZEN_DIGEST.totals,
        flags: 300,
        failedToolCalls: 615,
        failedToolCallsByKind: { geniro: 405, otherMcp: 10, cli: 200 },
        geniroToolErrorGroups: 15,
      };
      const flags = Array.from({ length: 300 }, (_, index) => ({
        ...FROZEN_FLAG,
        handle: `F-${index}`,
        seq: index,
        summary: `flag ${index} ` + 's'.repeat(400),
      }));
      const fork = orm.em.fork();
      const run = await fork.findOneOrFail(Run, { id: 'analysis-1' });
      run.analysisDigest = JSON.stringify({
        ...FROZEN_DIGEST,
        totals,
        flags,
        geniroToolErrors,
      });
      await fork.flush();

      const first = await reader.read(TURN(), { view: 'digest' });
      const pages = Math.ceil(
        (first.total as number) / (first.text as string).length,
      );

      expect(pages).toBeGreaterThan(3);
      expect(first.text).toContain(`"totals":${JSON.stringify(totals)}`);
      expect(first.text).toContain(
        `"geniroToolErrors":${JSON.stringify(geniroToolErrors)}`,
      );
      expect((first.text as string).indexOf('"totals"')).toBeLessThan(
        (first.text as string).indexOf('"flags":['),
      );

      const parts = [first];
      while (parts.at(-1)!.lastPart !== true && parts.length < 100) {
        parts.push(
          await reader.read(TURN(), {
            view: 'digest',
            offset: (parts.at(-1)!.next as { offset: number }).offset,
          }),
        );
      }
      expect(new Set(parts.map((page) => page.pageKind))).toEqual(
        new Set(['jsonChunk']),
      );
      expect(
        JSON.parse(parts.map((page) => page.text as string).join('')),
      ).toMatchObject({ totals, geniroToolErrors });
    });

    it('reads a pinned hidden lessons run only up to the snapshot its digest pinned', async () => {
      const answer = await reader.read(TURN(), {
        view: 'items',
        runId: 'pinned-lesson',
      });

      expect(answer.error).toBeUndefined();
      expect(
        (answer.items as { seq: number }[]).map((item) => item.seq),
      ).toEqual([0, 1]);
    });

    it('reads a pinned run with view=overview', async () => {
      const answer = await reader.read(TURN(), {
        view: 'overview',
        runId: 'pinned-lesson',
      });

      expect(answer.error).toBeUndefined();
    });

    it('reads a pinned earlier system analysis with view=overview', async () => {
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Run(), {
          id: 'past-system',
          status: 'completed',
          title: 'Earlier system analysis',
          analysisPurpose: 'system',
          analysisDigest: JSON.stringify(FROZEN_DIGEST),
        } as Run),
      );
      await fork.flush();
      await insertInto('past-system', 0, 'earlier system row');
      const turn = systemAnalysisTurn('analysis-1', [
        { runId: 'source', snapshotSeq: 0, working: false },
        { runId: 'past-system', snapshotSeq: 0, working: false },
      ])!;

      const answer = await reader.read(turn, {
        view: 'overview',
        runId: 'past-system',
      });

      expect(answer.error).toBeUndefined();
    });

    it('refuses a run the digest does not hold with NOT_IN_DIGEST', async () => {
      expect(
        (await reader.read(TURN(), { view: 'overview', runId: 'outside' }))
          .error,
      ).toBe('NOT_IN_DIGEST');
      expect(
        (await reader.read(TURN(), { view: 'items', runId: 'outside' })).error,
      ).toBe('NOT_IN_DIGEST');
    });

    it('answers view=team, view=runs and view=project with UNSUPPORTED', async () => {
      for (const view of ['team', 'runs', 'project'] as const) {
        expect((await reader.read(TURN(), { view })).error).toBe('UNSUPPORTED');
      }
    });
  });

  describe('reading across every analysed thread', () => {
    const TURN = () =>
      systemAnalysisTurn('analysis-x', [
        { runId: 'source', snapshotSeq: 20, working: false },
        { runId: 'second', snapshotSeq: 5, working: false },
      ])!;

    async function row(
      runId: string,
      seq: number,
      kind: ItemKind,
      payload: unknown,
      role: string | null = null,
    ): Promise<void> {
      const fork = orm.em.fork();
      const at = new Date(T0 + seq * 1000);
      fork.create(Item, {
        runId,
        seq,
        kind,
        role,
        payload: JSON.stringify(payload),
        createdAt: at,
        updatedAt: at,
      });
      await fork.flush();
    }

    async function failedCall(
      runId: string,
      seq: number,
      name: string,
      error: string,
    ): Promise<void> {
      await row(runId, seq, 'tool_call', { id: `t${seq}`, name, input: {} });
      await row(runId, seq + 1, 'tool_result', {
        id: `t${seq}`,
        result: error,
        isError: true,
      });
    }

    beforeEach(async () => {
      const fork = orm.em.fork();
      fork.persist(
        Object.assign(new Run(), {
          id: 'second',
          status: 'completed',
          title: 'Another thread',
          agentKind: 'claude',
        } as Run),
      );
      await fork.flush();
      await row('source', 0, 'message', { text: 'fix the build' }, 'user');
      await row('source', 1, 'message', { text: 'on it' }, 'assistant');
      await failedCall('source', 2, 'Bash', 'Exit code 1\nfirst');
      await failedCall('source', 4, 'Bash', 'Exit code 2\nsecond');
      await row('source', 6, 'tool_call', {
        id: 't6',
        name: 'Read',
        input: {},
      });
      await row('source', 7, 'tool_result', { id: 't6', result: 'fine' });
      await failedCall(
        'source',
        8,
        `mcp__${HOST_MCP_SERVER_NAME}__memory_read`,
        'INVALID_ARGS: ids is required',
      );
      await row('source', 10, 'message', { text: 'x'.repeat(1_000) }, 'user');
      await row('source', 11, 'turn_complete', {
        usage: { durationMs: 1_000 },
      });
      await row('second', 0, 'message', { text: 'why did it stop?' }, 'user');
      await failedCall('second', 1, 'Bash', 'Exit code 127');
      await row('second', 3, 'turn_complete', { usage: { durationMs: 1_000 } });
      await failedCall('second', 6, 'Bash', 'Exit code 1 past the snapshot');
      await row('second', 8, 'message', { text: 'past the snapshot' }, 'user');
    });

    it('answers every failed call of every thread in one read, grouped by tool and error signature', async () => {
      const answer = await reader.read(TURN(), { view: 'failures' });

      expect(answer).toMatchObject({
        threadsRead: 2,
        failedCalls: 4,
        singleCallGroups: 1,
        next: null,
      });
      expect(
        (answer.groups as Record<string, unknown>[]).map((group) => [
          group.tool,
          group.signature,
          group.count,
          group.threads,
        ]),
      ).toEqual([
        ['Bash', 'Exit code #', 3, 2],
        ['mcp__geniro__memory_read', 'INVALID_ARGS: ids is required', 1, 1],
      ]);
      expect((answer.groups as Record<string, unknown>[])[0]!.examples).toEqual(
        [
          {
            runId: 'source',
            seq: 2,
            retry: { seq: 4, failed: true, dropped: [], added: [] },
          },
          { runId: 'second', seq: 1, retry: null },
          { runId: 'source', seq: 4, retry: null },
        ],
      );
      expect(answer.byTool).toEqual([
        { tool: 'Bash', failed: 3, groups: 1 },
        { tool: 'mcp__geniro__memory_read', failed: 1, groups: 1 },
      ]);
    });

    /** Enough failed calls and user messages that either view takes several pages. */
    async function manyRecords(): Promise<void> {
      for (let n = 0; n < 120; n += 1) {
        await failedCall(
          'source',
          100 + n * 2,
          `tool_${n}`,
          `broke ${'w'.repeat(200)}`,
        );
        await row(
          'source',
          400 + n,
          'message',
          { text: 'w'.repeat(300) },
          'user',
        );
      }
    }

    const WIDE = () =>
      systemAnalysisTurn('analysis-x', [
        { runId: 'source', snapshotSeq: 1_000, working: false },
        { runId: 'second', snapshotSeq: 5, working: false },
      ])!;

    const cursorOf = (page: Record<string, unknown>): number =>
      (page.next as { cursor: number }).cursor;

    describe("each example's retry", () => {
      async function call(
        seq: number,
        input: Record<string, unknown>,
        outcome: { error: string } | { result: string },
        memberId: string | null = null,
      ): Promise<void> {
        const fork = orm.em.fork();
        for (const [at, kind, payload] of [
          [seq, 'tool_call', { id: `e${seq}`, name: 'Edit', input }],
          [
            seq + 1,
            'tool_result',
            'error' in outcome
              ? { id: `e${seq}`, result: outcome.error, isError: true }
              : { id: `e${seq}`, result: outcome.result },
          ],
        ] as const) {
          const when = new Date(T0 + at * 1000);
          fork.create(Item, {
            runId: 'source',
            seq: at,
            kind,
            memberId,
            payload: JSON.stringify(payload),
            createdAt: when,
            updatedAt: when,
          });
        }
        await fork.flush();
      }

      const editGroup = async () =>
        (
          (await reader.read(TURN(), { view: 'failures', runId: 'source' }))
            .groups as {
            tool: string;
            examples: Record<string, unknown>[];
          }[]
        ).find((group) => group.tool === 'Edit')!;

      it('names the keys a retry in the same turn left out and sent anew, never their values', async () => {
        await call(
          12,
          { a: 'kept', pr: 'value-of-pr' },
          { error: 'refused: too long' },
        );
        await call(
          14,
          { a: 'kept', summary: 'value-of-summary' },
          { result: 'ok' },
        );

        const answer = await reader.read(TURN(), {
          view: 'failures',
          runId: 'source',
        });
        const group = (
          answer.groups as { tool: string; examples: unknown[] }[]
        ).find((entry) => entry.tool === 'Edit')!;

        expect(group.examples).toEqual([
          {
            runId: 'source',
            seq: 12,
            retry: {
              seq: 14,
              failed: false,
              dropped: ['pr'],
              added: ['summary'],
            },
          },
        ]);
        expect(JSON.stringify(answer)).not.toContain('value-of-pr');
        expect(JSON.stringify(answer)).not.toContain('value-of-summary');
      });

      it('marks a retry that failed too', async () => {
        await call(12, { a: 1 }, { error: 'refused: too long' });
        await call(14, { a: 2 }, { error: 'refused: too long' });

        expect((await editGroup()).examples[0]!.retry).toEqual({
          seq: 14,
          failed: true,
          dropped: [],
          added: [],
        });
      });

      it('reads a call of the tool only in the next turn as no retry', async () => {
        await call(12, { a: 1, pr: 2 }, { error: 'refused: too long' });
        await row('source', 14, 'turn_complete', { usage: { durationMs: 1 } });
        await call(15, { a: 1 }, { result: 'ok' });

        expect((await editGroup()).examples[0]!.retry).toBeNull();
      });

      it("never reads another member's call of the tool as the retry", async () => {
        await call(
          12,
          { a: 1, pr: 2 },
          { error: 'refused: too long' },
          'builder',
        );
        await call(14, { a: 1 }, { result: 'ok' }, 'reviewer');

        expect((await editGroup()).examples[0]!.retry).toBeNull();
      });

      it('takes a later call as making good only when it succeeded and sent what the failed call lost', async () => {
        await call(12, { a: 1, pr: 2 }, { error: 'refused: too long' });
        await call(14, { a: 1, summary: 3 }, { result: 'ok' });
        await call(16, { a: 1, pr: 2 }, { error: 'refused: too long' });
        await call(18, { a: 1, pr: 2 }, { result: 'ok' });
        const run = { runId: 'source', snapshotSeq: 20, working: false };
        const retry = (await editGroup()).examples[0]!.retry as FailureRetry;

        expect(retry).toMatchObject({ seq: 14, dropped: ['pr'] });
        expect(await reader.madeGoodGap(run, 12, 14, retry)).toBe(
          'the call at seq 14 did not send pr either',
        );
        expect(await reader.madeGoodGap(run, 12, 16, retry)).toBe(
          'the call at seq 16 failed too',
        );
        expect(await reader.madeGoodGap(run, 12, 13, retry)).toBe(
          'seq 13 is no tool call after 12',
        );
        expect(await reader.madeGoodGap(run, 12, 18, retry)).toBeNull();
        expect(await reader.madeGoodGap(run, 12, 14, null)).toBe(
          'the call at seq 14 did not send pr either',
        );
      });

      it('leaves retry out when the read ran out of time, rather than calling it none', async () => {
        await call(12, { a: 1, pr: 2 }, { error: 'refused: too long' });
        await call(14, { a: 1 }, { result: 'ok' });
        const rowsAtSeqs = itemDao.rowsAtSeqs.bind(itemDao);
        vi.spyOn(itemDao, 'rowsAtSeqs').mockImplementation(
          (runId, seqs, ...rest) =>
            seqs.includes(12)
              ? Promise.reject(new ReadTimeSpent())
              : rowsAtSeqs(runId, seqs, ...rest),
        );

        expect((await editGroup()).examples[0]).not.toHaveProperty('retry');
      });
    });

    it('signs a script by what it ended in, naming the refused call it handed on and its code, and a script error as its own', async () => {
      const execute = `mcp__${HOST_MCP_SERVER_NAME}__execute`;
      const refusal = 'INVALID_ARGS: a pointer needs `subject`';
      const envelope = (error: Record<string, string>) =>
        JSON.stringify({ logs: [], calls: 1, error });
      await row('source', 12, 'tool_call', {
        id: 'toolu_x',
        name: execute,
        input: {},
      });
      await row('source', 13, 'tool_call', {
        id: 'toolu_x#1',
        name: `mcp__${HOST_MCP_SERVER_NAME}__memory_read`,
        input: {},
        parentCallId: 'toolu_x',
      });
      await row('source', 14, 'tool_result', {
        id: 'toolu_x#1',
        result: refusal,
        isError: true,
        parentCallId: 'toolu_x',
      });
      await row('source', 15, 'tool_result', {
        id: 'toolu_x',
        result: envelope({
          kind: 'tool',
          message: refusal,
          callId: 'toolu_x#1',
        }),
        isError: true,
      });
      await row('source', 16, 'tool_call', {
        id: 'toolu_y',
        name: execute,
        input: {},
      });
      await row('source', 17, 'tool_result', {
        id: 'toolu_y',
        result: envelope({ kind: 'runtime', message: 'x is not defined' }),
        isError: true,
      });

      const answer = await reader.read(TURN(), {
        view: 'failures',
        runId: 'source',
      });
      const groups = answer.groups as Record<string, unknown>[];
      const ofExecute = groups.filter((group) => group.tool === execute);

      expect(ofExecute).toEqual([
        expect.objectContaining({
          signature: 'INVALID_ARGS: a pointer needs <q>',
          rootTool: `mcp__${HOST_MCP_SERVER_NAME}__memory_read`,
          errorCode: 'INVALID_ARGS',
          count: 1,
        }),
        expect.objectContaining({
          signature: 'x is not defined',
          rootTool: execute,
          errorCode: 'runtime',
          count: 1,
        }),
      ]);
      expect(groups.find((group) => group.tool === 'Bash')).not.toHaveProperty(
        'rootTool',
      );
      for (const group of ofExecute) {
        for (const example of group.examples as Record<string, unknown>[]) {
          expect(example).not.toHaveProperty('retry');
        }
      }
    });

    it('keeps the root tool of a script failure when the failures are narrowed to execute, and keeps two causes with the same words apart', async () => {
      const execute = `mcp__${HOST_MCP_SERVER_NAME}__execute`;
      const refusal = 'INVALID_ARGS: a pointer needs `subject`';
      const handedOn = async (
        seq: number,
        executeId: string,
        child: string,
      ): Promise<void> => {
        const childId = `${executeId}#1`;
        await row('source', seq, 'tool_call', {
          id: executeId,
          name: execute,
          input: {},
        });
        await row('source', seq + 1, 'tool_call', {
          id: childId,
          name: `mcp__${HOST_MCP_SERVER_NAME}__${child}`,
          input: {},
          parentCallId: executeId,
        });
        await row('source', seq + 2, 'tool_result', {
          id: childId,
          result: refusal,
          isError: true,
          parentCallId: executeId,
        });
        await row('source', seq + 3, 'tool_result', {
          id: executeId,
          result: JSON.stringify({
            logs: [],
            calls: 1,
            error: { kind: 'tool', message: refusal, callId: childId },
          }),
          isError: true,
        });
      };
      await handedOn(12, 'toolu_a', 'memory_read');
      await handedOn(16, 'toolu_b', 'team_note');
      const ofExecute = (answer: Record<string, unknown>) =>
        (answer.groups as Record<string, unknown>[])
          .filter((group) => group.tool === execute)
          .map((group) => [group.rootTool, group.errorCode, group.count]);

      const all = await reader.read(TURN(), {
        view: 'failures',
        runId: 'source',
      });
      const narrowed = await reader.read(TURN(), {
        view: 'failures',
        runId: 'source',
        tool: 'execute',
      });

      const expected = [
        [`mcp__${HOST_MCP_SERVER_NAME}__memory_read`, 'INVALID_ARGS', 1],
        [`mcp__${HOST_MCP_SERVER_NAME}__team_note`, 'INVALID_ARGS', 1],
      ];
      expect(ofExecute(all)).toEqual(expected);
      expect(ofExecute(narrowed)).toEqual(expected);
      expect(narrowed.failedCalls).toBe(2);
    });

    describe('when the call’s time runs out', () => {
      const THREADS = () =>
        systemAnalysisTurn('analysis-x', [
          { runId: 'source', snapshotSeq: 20, working: false },
          { runId: 'second', snapshotSeq: 5, working: false },
          { runId: 'third', snapshotSeq: 5, working: false },
        ])!;

      beforeEach(async () => {
        const fork = orm.em.fork();
        fork.persist(
          Object.assign(new Run(), {
            id: 'third',
            status: 'completed',
            title: 'The third thread',
            agentKind: 'claude',
          } as Run),
        );
        await fork.flush();
        await failedCall('third', 1, 'Bash', 'Exit code 9');
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      /** The second thread's tool rows arrive only once `release` is called. */
      function slowSecond() {
        const toolCallTimes = itemDao.toolCallTimes.bind(itemDao);
        const started = Promise.withResolvers<void>();
        const released = Promise.withResolvers<void>();
        const reads = vi
          .spyOn(itemDao, 'toolCallTimes')
          .mockImplementation(async (runId, ...rest) => {
            if (runId === 'second') {
              started.resolve();
              await released.promise;
            }
            return toolCallTimes(runId, ...rest);
          });
        return {
          started: started.promise,
          release: () => released.resolve(),
          read: () => reads.mock.calls.map(([runId]) => runId),
        };
      }

      const readUntil = (start: number) =>
        start + toolCallHandBackMs(60_000) - LIFECYCLE_READ_MARGIN_MS - 4_000;

      const countsIn = (answer: Record<string, unknown>) =>
        (answer.groups as { count: number }[]).reduce(
          (sum, group) => sum + group.count,
          0,
        );

      it('answers the threads read with the others named, and the next read goes on from there', async () => {
        const slow = slowSecond();
        const start = Date.now();
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });

        const first = reader.read(
          THREADS(),
          { view: 'failures' },
          null,
          null,
          start,
        );
        await slow.started;
        await vi.advanceTimersByTimeAsync(readUntil(start) - start);
        const part = await first;

        expect(part).toMatchObject({
          threadsRead: 1,
          threadsNotRead: ['second', 'third'],
          failedCalls: 3,
          next: { cursor: 0 },
        });
        expect(countsIn(part)).toBe(3);
        expect(slow.read()).toEqual(['source', 'second']);

        slow.release();
        const whole = await reader.read(
          THREADS(),
          { view: 'failures', cursor: 0 },
          null,
          null,
          Date.now(),
        );

        expect(whole).toMatchObject({
          threadsRead: 3,
          failedCalls: 5,
          next: null,
        });
        expect(whole).not.toHaveProperty('threadsNotRead');
        expect(countsIn(whole)).toBe(5);
        expect(slow.read()).toEqual(['source', 'second', 'third']);
      });

      /** view=failures through the tool, its clock run past the call's read time once `stalled` settles. */
      async function toolFailures(
        stalled: Promise<void>,
        query: Record<string, unknown> = {},
        turn = THREADS(),
      ): Promise<Record<string, unknown>> {
        const analysis = new AnalysisBroker();
        analysis.register('analysis-x', 'agent', {
          turn,
          report: () => Promise.reject(new Error('unused')),
          mark: () => Promise.reject(new Error('unused')),
        });
        const tool = new ReadAnalyzedThreadTool(
          analysis,
          reader,
          {} as never,
          {} as never,
          {} as never,
          {} as never,
        );
        const start = Date.now();
        vi.useFakeTimers({
          toFake: ['setTimeout', 'clearTimeout', 'Date'],
          now: start,
        });
        const answering = tool.call(
          'read_analyzed_thread',
          { view: 'failures', ...query },
          {
            runId: 'analysis-x',
            memberId: 'agent',
            conversationId: null,
            caller: 'agent',
            requestId: 1,
          } as McpCallContext,
        );
        await stalled;
        await vi.advanceTimersByTimeAsync(10_000 + readUntil(start) - start);
        const text = (await answering).content[0]!.text;
        expect(text).not.toContain('READ_TIME_SPENT');
        return JSON.parse(text.slice(text.indexOf('\n') + 1)) as Record<
          string,
          unknown
        >;
      }

      /** A read that never answers, as one the disk holds; `reached` once it is asked. */
      function stalledRead() {
        const reached = Promise.withResolvers<void>();
        const unanswered = Promise.withResolvers<never>();
        return {
          reached: reached.promise,
          never: (): Promise<never> => {
            reached.resolve();
            return unanswered.promise;
          },
        };
      }

      it('answers that part through the tool instead of READ_TIME_SPENT', async () => {
        const slow = slowSecond();

        const answer = await toolFailures(slow.started);
        slow.release();

        expect(answer).toMatchObject({
          threadsNotRead: ['second', 'third'],
          next: { cursor: 0 },
        });
      });

      it('keeps the threads already read when the next one’s metadata read is slow', async () => {
        const stall = stalledRead();
        const getById = runDao.getById.bind(runDao);
        vi.spyOn(runDao, 'getById').mockImplementation((id, ...rest) =>
          id === 'second' ? stall.never() : getById(id, ...rest),
        );

        const answer = await toolFailures(stall.reached);

        expect(answer).toMatchObject({
          threadsRead: 1,
          failedCalls: 3,
          threadsNotRead: ['second', 'third'],
          next: { cursor: 0 },
        });
        expect(countsIn(answer)).toBe(3);
      });

      it('answers every group without a retry when the retry’s inputs do not arrive', async () => {
        const stall = stalledRead();
        const rowsAtSeqs = itemDao.rowsAtSeqs.bind(itemDao);
        vi.spyOn(itemDao, 'rowsAtSeqs').mockImplementation(
          (runId, seqs, ...rest) =>
            runId === 'source' && seqs.includes(2)
              ? stall.never()
              : rowsAtSeqs(runId, seqs, ...rest),
        );

        const answer = await toolFailures(stall.reached);

        expect(answer).toMatchObject({ threadsRead: 3, failedCalls: 5 });
        expect(answer).not.toHaveProperty('threadsNotRead');
        expect(countsIn(answer)).toBe(5);
        expect(
          (answer.groups as { examples: object[] }[])[0]!.examples[0],
        ).not.toHaveProperty('retry');
      });

      it('names every thread as not read when it cannot tell which still exist', async () => {
        const stall = stalledRead();
        vi.spyOn(runDao, 'existingIds').mockImplementation(stall.never);

        const answer = await toolFailures(stall.reached);

        expect(answer).toMatchObject({
          threadsRead: 0,
          threadsNotRead: ['source', 'second', 'third'],
          next: { cursor: 0 },
        });
      });

      it.each([
        { stalls: 'existingIds', runId: undefined },
        { stalls: 'getById', runId: 'source' },
      ] as const)(
        'answers a later page’s own cursor when $stalls does not answer in time',
        async ({ stalls, runId }) => {
          await manyRecords();
          const query = {
            view: 'failures' as const,
            ...(runId === undefined ? {} : { runId }),
          };
          const first = await reader.read(WIDE(), query);
          const cursor = cursorOf(first);
          const stall = stalledRead();
          vi.spyOn(runDao, stalls).mockImplementationOnce(stall.never);

          const unchecked = await toolFailures(
            stall.reached,
            { ...query, cursor },
            WIDE(),
          );
          vi.useRealTimers();

          expect(unchecked).toMatchObject({ groups: [], next: { cursor } });
          expect(unchecked.note).toContain('next.cursor');
          expect(await reader.read(WIDE(), { ...query, cursor })).toMatchObject(
            { from: (first.groups as unknown[]).length },
          );
        },
      );

      it('reads each thread’s failed calls once, whatever the later reads narrow to', async () => {
        const reads = vi.spyOn(itemDao, 'toolCallTimes');

        await reader.read(THREADS(), { view: 'failures' });
        await reader.read(THREADS(), { view: 'failures', tool: 'bash' });
        await reader.read(THREADS(), { view: 'failures', runId: 'second' });

        expect(reads.mock.calls.map(([runId]) => runId)).toEqual([
          'source',
          'second',
          'third',
        ]);
      });

      it('names a thread deleted since its failed calls were read as gone', async () => {
        await reader.read(THREADS(), { view: 'failures' });
        await orm.em.fork().nativeDelete(Run, { id: 'second' });

        const answer = await reader.read(THREADS(), { view: 'failures' });

        expect(answer).toMatchObject({
          threadsRead: 2,
          threadsGone: ['second'],
          failedCalls: 4,
        });
      });
    });

    it.each(['failures', 'userMessages'] as const)(
      'refuses a later page of view=%s once a thread in it is deleted, also after a read afresh',
      async (view) => {
        await manyRecords();
        const cursor = cursorOf(await reader.read(WIDE(), { view }));

        await reader.read(WIDE(), { view });
        expect(await reader.read(WIDE(), { view, cursor })).not.toHaveProperty(
          'error',
        );

        await orm.em.fork().nativeDelete(Run, { id: 'second' });
        expect(await reader.read(WIDE(), { view, cursor })).toMatchObject({
          error: 'RUNS_CHANGED',
        });

        const again = await reader.read(WIDE(), { view });
        expect(again).toMatchObject({ threadsGone: ['second'] });
        expect(await reader.read(WIDE(), { view, cursor })).toMatchObject({
          error: 'RUNS_CHANGED',
        });
        expect(
          await reader.read(WIDE(), { view, cursor: cursorOf(again) }),
        ).not.toHaveProperty('error');
      },
    );

    it('refuses a cursor of another listing whose records’ SHA-256 starts with the same 24 bits', async () => {
      await manyRecords();
      await row('source', 600, 'message', { text: 'said ?' }, 'user');

      async function say(text: string): Promise<void> {
        const fork = orm.em.fork();
        const said = await fork.findOneOrFail(Item, {
          runId: 'source',
          seq: 600,
        });
        said.payload = JSON.stringify({ text });
        await fork.flush();
      }

      async function listing() {
        let page = await reader.read(WIDE(), { view: 'userMessages' });
        const cursor = cursorOf(page);
        const records = [...(page.messages as unknown[])];
        while (page.next !== null) {
          page = await reader.read(WIDE(), {
            view: 'userMessages',
            cursor: cursorOf(page),
          });
          records.push(...(page.messages as unknown[]));
        }
        const json = JSON.stringify(records);
        return {
          cursor,
          json,
          start: createHash('sha256').update(json).digest('hex').slice(0, 6),
        };
      }

      const [before, after] = (await listing()).json.split('said ?');
      const hashed = createHash('sha256').update(before!);
      const seen = new Map<string, string>();
      let pair: [string, string] | null = null;
      for (let n = 0; pair === null; n += 1) {
        const text = `said ${n}`;
        const start = hashed
          .copy()
          .update(`${text}${after}`)
          .digest('hex')
          .slice(0, 6);
        const other = seen.get(start);
        pair = other === undefined ? null : [other, text];
        seen.set(start, text);
      }

      await say(pair[0]);
      const cut = await listing();
      await say(pair[1]);
      const fresh = await listing();

      expect(fresh.json).not.toBe(cut.json);
      expect(fresh.start).toBe(cut.start);
      expect(
        await reader.read(WIDE(), { view: 'userMessages', cursor: cut.cursor }),
      ).toMatchObject({ error: 'RUNS_CHANGED' });
    });

    it('narrows the failures to one tool and to one thread', async () => {
      const geniro = await reader.read(TURN(), {
        view: 'failures',
        tool: 'MCP__GENIRO',
      });
      const second = await reader.read(TURN(), {
        view: 'failures',
        runId: 'second',
      });

      expect(geniro.failedCalls).toBe(1);
      expect(
        await reader.read(TURN(), { view: 'failures', tool: 'bash' }),
      ).toMatchObject({
        failedCalls: 3,
        byTool: [{ tool: 'Bash', failed: 3, groups: 1 }],
      });
      expect(second).toMatchObject({ threadsRead: 1, failedCalls: 1 });
      expect(
        (await reader.read(TURN(), { view: 'failures', runId: 'outside' }))
          .error,
      ).toBe('NOT_IN_DIGEST');
    });

    it('pages the groups under the byte budget, the summary on the first page only, every group once', async () => {
      for (let n = 0; n < 120; n += 1) {
        await failedCall(
          'source',
          100 + n * 2,
          `tool_${n}`,
          `broke ${'w'.repeat(200)}`,
        );
      }
      const turn = systemAnalysisTurn('analysis-x', [
        { runId: 'source', snapshotSeq: 400, working: false },
      ])!;

      const pages: Record<string, unknown>[] = [];
      let cursor: number | undefined;
      do {
        const page = await reader.read(turn, { view: 'failures', cursor });
        pages.push(page);
        cursor = (page.next as { cursor: number } | null)?.cursor;
      } while (cursor !== undefined);

      expect(pages.length).toBeGreaterThan(1);
      for (const page of pages) {
        expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(
          PAGE_BYTES,
        );
      }
      expect(pages[0]).toHaveProperty('byTool');
      expect(pages[1]).not.toHaveProperty('byTool');
      expect(pages.flatMap((page) => page.groups as unknown[]).length).toBe(
        pages[0]!.total,
      );
      expect(pages[0]!.total).toBe(122);
    });

    it("answers what the user said in every thread up to each one's snapshot, a long message clipped with its pointer", async () => {
      const answer = await reader.read(TURN(), { view: 'userMessages' });
      const messages = answer.messages as {
        runId: string;
        seq: number;
        text: string;
      }[];

      expect(answer).toMatchObject({
        threadsRead: 2,
        userMessages: 3,
        next: null,
      });
      expect(messages.map((message) => [message.runId, message.seq])).toEqual([
        ['source', 0],
        ['source', 10],
        ['second', 0],
      ]);
      expect(messages[1]!.text).toMatch(
        /^x{400}… \[\+600 chars — view=item runId=source seq=10\]$/,
      );
    });

    it.each(['failures', 'userMessages'] as const)(
      'cuts every later view=%s page from the answer its first page was cut from, and refuses one that lapsed',
      async (view) => {
        await manyRecords();
        const now = vi.spyOn(Date, 'now');
        try {
          now.mockReturnValue(1_000_000);
          const first = await reader.read(WIDE(), { view });
          const cursor = cursorOf(first);
          // A read afresh of view=userMessages would list this one too.
          await row('source', 600, 'message', { text: 'said later' }, 'user');

          now.mockReturnValue(1_000_000 + 4 * 60_000);
          const kept = await reader.read(WIDE(), { view, cursor });
          expect(kept.error).toBeUndefined();
          expect(kept.total).toBe(first.total);
          // The window is counted from the last read, not the first.
          now.mockReturnValue(1_000_000 + 8 * 60_000);
          expect((await reader.read(WIDE(), { view, cursor })).total).toBe(
            first.total,
          );
          expect(
            (await reader.read(WIDE(), { view, runId: 'second', cursor }))
              .error,
          ).toBe('RUNS_CHANGED');

          now.mockReturnValue(1_000_000 + 20 * 60_000);
          expect((await reader.read(WIDE(), { view, cursor })).error).toBe(
            'RUNS_CHANGED',
          );
          expect((await reader.read(WIDE(), { view })).total).toBe(
            (first.total as number) + (view === 'failures' ? 0 : 1),
          );
        } finally {
          now.mockRestore();
        }
      },
    );

    it('reads the one thread of a thread analysis', async () => {
      const answer = await reader.read(
        { sourceRunId: 'second', snapshotSeq: 5, sourceWorking: false },
        { view: 'userMessages' },
      );

      expect(answer).toMatchObject({ threadsRead: 1, userMessages: 1 });
    });
  });
});
