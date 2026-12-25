import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { kindRowsPassthrough } from '../../agents/__tests__/kind-rows-passthrough';
import { freshVocabularyStore } from '../../agents/adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { claudeToolCallMetric } from '../../agents/adapters/claude/utils/claude-mcp-tool-name.utils';
import { CodexAdapter } from '../../agents/adapters/codex/codex.adapter';
import { CursorAcpAdapter } from '../../agents/adapters/cursor-acp/cursor-acp.adapter';
import {
  type AnalysisTurn,
  HISTORY_RESULT_PREFACE,
  type RecommendationChoices,
  type RecommendationItem,
  type RecommendationsPayload,
} from '../../agents/chat.types';
import { AgentFlagDao } from '../../agents/dao/agent-flag.dao';
import { GoalDao } from '../../agents/dao/goal.dao';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { WallTurnDao } from '../../agents/dao/wall-turn.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AnalysisBroker } from '../../agents/services/analysis.broker';
import { AnalysisReportsService } from '../../agents/services/analysis-reports.service';
import type { ChatService } from '../../agents/services/chat.service';
import { ChatWaterfallService } from '../../agents/services/chat-waterfall.service';
import type { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import type { PolledSpendService } from '../../agents/services/polled-spend.service';
import { RecommendationsApplyService } from '../../agents/services/recommendations-apply.service';
import { RunOutcomeHistoryService } from '../../agents/services/run-outcome-history.service';
import { TeamBuilderBroker } from '../../agents/services/team-builder.broker';
import { ThreadReaderService } from '../../agents/services/thread-reader.service';
import { ThreadTimelineService } from '../../agents/services/thread-timeline.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectInstructionChange } from '../../projects/entity/project-instruction-change.entity';
import type { ProjectRootsService } from '../../projects/services/project-roots.service';
import { ProjectScopeService } from '../../projects/services/project-scope.service';
import type { ProjectsService } from '../../projects/services/projects.service';
import { AgentFlag } from '../../runs/entity/agent-flag.entity';
import { Goal } from '../../runs/entity/goal.entity';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { WallTurn } from '../../runs/entity/wall-turn.entity';
import type { ItemKind } from '../../runs/runs.types';
import { TaskDao } from '../../tasks/dao/task.dao';
import { Task } from '../../tasks/entity/task.entity';
import { knownCliProfiles } from '../../teams/__tests__/known-cli-profiles';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import type { TeamChangeLogDao } from '../../teams/dao/team-change-log.dao';
import type { FreshSessionBaseService } from '../../teams/services/fresh-session-base.service';
import { InstructionSizesService } from '../../teams/services/instruction-sizes.service';
import { RuleMoveCheckService } from '../../teams/services/rule-move-check.service';
import { TeamChangeService } from '../../teams/services/team-change.service';
import { TeamChangeLogService } from '../../teams/services/team-change-log.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import { TeamInstructionReviewService } from '../../teams/services/team-instruction-review.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamOverlayStoreService } from '../../teams/services/team-overlay-store.service';
import { TeamProposalService } from '../../teams/services/team-proposal.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { Team, TeamChangeLogRecord } from '../../teams/teams.types';
import { TEAM_BACKUP_DIR } from '../../teams/utils/team-backup';
import { teamTextFields } from '../../teams/utils/team-text-fields';
import type { McpCallContext } from '../mcp.types';
import { ProposeTeamTool } from './propose-team/propose-team.tool';
import { ReadAnalyzedThreadTool } from './read-analyzed-thread/read-analyzed-thread.tool';
import { ReportRecommendationsTool } from './report-recommendations/report-recommendations.tool';
import { SaveTeamChangeTool } from './save-team-change/save-team-change.tool';

const SUITE = 'Always run the full test suite before you hand work over.';
const BRIEF_LEAD =
  'Report progress to the user in short sentences after each finished step.';
const BRIEF_REVIEWER =
  'After each completed step, tell the user briefly what was done.';
const SKIP_QA = 'Skip the QA review after a self-review.';
const STAGE_RULE = 'Every pull request gets a QA review.';
const STAGE_NEW =
  'A pull request reviewed by its own author needs no QA review.';

const TEAM: Team = teamOf(
  [
    member('lead', { role: 'Owns the request.', instructions: BRIEF_LEAD }),
    member('builder', {
      role: `Builds features. ${SUITE}`,
      instructions: `Work in your own worktree.\n${SKIP_QA}`,
    }),
    member('reviewer', {
      role: 'Reviews the diff.',
      instructions: `${BRIEF_REVIEWER}\nRead the whole diff before judging it.`,
    }),
  ],
  {
    instructionBlocks: [
      {
        id: 'delivery',
        title: 'Delivery',
        text: `Keep every commit small and reviewable.\n${SUITE}`,
        audience: 'everyone',
      },
      {
        id: 'release',
        title: 'Release',
        text: 'Tag the release in git only after the build has passed.',
        audience: ['lead', 'builder', 'reviewer'],
      },
    ],
    stages: [
      {
        id: 'review',
        title: 'Review',
        howToWork: STAGE_RULE,
        goal: 'The review is settled.',
      },
    ],
  },
);

const item = (
  id: string,
  extra: Partial<RecommendationItem>,
): RecommendationItem => ({
  id,
  target: 'team',
  territory: 'process',
  kind: 'instructions',
  location: 'builder',
  title: `Item ${id}`,
  evidence: [],
  rootCause: 'the text is at odds with itself',
  impact: {
    minutesSaved: 0,
    costSavedUsd: null,
    basis: "the team's text",
    confidence: 4,
    outcome: 'one rule, one place',
  },
  risk: { level: 'low', note: 'none' },
  ...extra,
});

const CARD_ITEMS: RecommendationItem[] = [
  item('W-1', {
    finding: 'duplicate',
    sources: [
      { path: 'instructionBlocks/delivery/text', quote: SUITE },
      { path: 'members/builder/role', quote: SUITE },
    ],
    edits: [{ find: ` ${SUITE}`, replace: '', path: 'members/builder/role' }],
  }),
  item('W-2', {
    finding: 'duplicate',
    sources: [
      { path: 'members/lead/instructions', quote: BRIEF_LEAD },
      { path: 'members/reviewer/instructions', quote: BRIEF_REVIEWER },
    ],
    edits: [
      {
        find: `${BRIEF_REVIEWER}\n`,
        replace: '',
        path: 'members/reviewer/instructions',
      },
    ],
  }),
  item('W-3', {
    finding: 'audience',
    sources: [
      {
        path: 'instructionBlocks/release/text',
        quote: 'Tag the release in git',
      },
    ],
    edits: [
      {
        path: 'instructionBlocks/release/audience',
        value: ['lead', 'builder'],
      },
    ],
  }),
  item('W-4', {
    finding: 'contradiction',
    sources: [
      { path: 'stages/review/howToWork', quote: STAGE_RULE },
      { path: 'members/builder/instructions', quote: SKIP_QA },
    ],
    options: [
      {
        id: 'a',
        label: 'QA reviews every pull request',
        consequence: 'No self-review skips QA.',
        edits: [
          {
            find: `\n${SKIP_QA}`,
            replace: '',
            path: 'members/builder/instructions',
          },
        ],
      },
      {
        id: 'b',
        label: 'A self-review replaces QA',
        consequence: 'QA reads only unreviewed pull requests.',
        edits: [{ path: 'stages/review/howToWork', value: STAGE_NEW }],
      },
    ],
  }),
];

const withApplied = (team: Team): Team => ({
  ...team,
  members: team.members.map((each) =>
    each.id === 'builder' ? { ...each, role: 'Builds features.' } : each,
  ),
  instructionBlocks: team.instructionBlocks.map((block) =>
    block.id === 'release'
      ? { ...block, audience: ['lead', 'builder'] }
      : block,
  ),
  stages: team.stages!.map((stage) => ({ ...stage, howToWork: STAGE_NEW })),
});

const APPLIED: { ids: string[]; choices: RecommendationChoices } = {
  ids: ['W-1', 'W-3', 'W-4'],
  choices: { 'W-4': 'b' },
};

const textChars = (team: Team): number =>
  teamTextFields(team).reduce((sum, field) => sum + field.text.length, 0);

describe('team instruction review, end to end', () => {
  let dir: string;
  let orm: MikroORM;
  let store: TeamStoreService;
  let overlayStore: TeamOverlayStoreService;
  let logged: TeamChangeLogRecord[];
  let itemDao: ItemDao;
  let runDao: RunDao;
  let analysis: AnalysisBroker;
  let builders: TeamBuilderBroker;
  let readTool: ReadAnalyzedThreadTool;
  let reportTool: ReportRecommendationsTool;
  let saveTool: SaveTeamChangeTool;
  let applies: RecommendationsApplyService;
  let review: TeamInstructionReviewService;
  let reader: ThreadReaderService;
  let changes: TeamChangeService;
  let reports: AnalysisReportsService;

  const context = (runId: string): McpCallContext =>
    ({
      runId,
      memberId: 'agent',
      conversationId: null,
      caller: 'agent',
      requestId: 1,
    }) as McpCallContext;

  async function appendRow(
    runId: string,
    kind: string,
    payload: unknown,
    role: string | null = null,
  ): Promise<number> {
    const em = orm.em.fork();
    const seq = await em.count(Item, { runId });
    const at = new Date();
    em.persist(
      Object.assign(new Item(), {
        runId,
        seq,
        kind,
        role,
        payload: JSON.stringify(payload),
        createdAt: at,
        updatedAt: at,
      }),
    );
    await em.flush();
    return seq;
  }

  const rowsOf = async (runId: string, kind: ItemKind) =>
    (await orm.em.fork().find(Item, { runId, kind })).map(
      (row) => JSON.parse(row.payload) as Record<string, unknown>,
    );

  function turnOf(analysisRunId: string): AnalysisTurn {
    return {
      analysisRunId,
      sourceRunId: 'source',
      snapshotSeq: 0,
      sourceWorking: false,
      team: {
        slug: 'dev-team',
        runs: [{ runId: 'source', snapshotSeq: 0, working: false }],
      },
    };
  }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-acceptance-'));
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
        ],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
    const seed = orm.em.fork();
    seed.persist([
      Object.assign(new Run(), {
        id: 'source',
        title: 'A slow thread',
        status: 'completed',
        teamId: 'dev-team',
      }),
      Object.assign(new Run(), {
        id: 'analysis',
        title: 'Analysis',
        status: 'completed',
        analysisTeamSlug: 'dev-team',
      }),
      Object.assign(new Run(), {
        id: 'builder',
        title: 'Builder',
        status: 'completed',
        editsTeamSlug: 'dev-team',
      }),
      Object.assign(new Project(), {
        id: 'p1',
        name: 'Geniro',
        folder: '/work/geniro',
        taskKey: 'GEN',
        teamSlug: 'dev-team',
        instructions: 'Use pnpm only.',
      }),
    ]);
    await seed.flush();
    await appendRow('source', 'message', { text: 'start' }, 'user');

    store = new TeamStoreService({ teamsDir: dir });
    await store.create(TEAM, 'dev-team');
    overlayStore = new TeamOverlayStoreService({ teamsDir: dir });
    const overlayFile = overlayStore.pathOf('dev-team', 'p1');
    await mkdir(dirname(overlayFile), { recursive: true });
    await writeFile(overlayFile, 'members: {}\n');

    const em = orm.em.fork();
    itemDao = new ItemDao(em);
    runDao = new RunDao(em);
    const registry = new AgentAdapterRegistry([
      new ClaudeAdapter(),
      new CursorAcpAdapter({ vocabularyStore: freshVocabularyStore() }),
      new CodexAdapter({ clientVersion: '1.0.0' }),
    ]);
    const sizes = new InstructionSizesService(registry);
    const waterfall = new ChatWaterfallService(
      em,
      itemDao,
      new NodeStateDao(em),
      runDao,
      { pollsSpend: () => false } as unknown as PolledSpendService,
      kindRowsPassthrough(itemDao),
    );
    const projectScope = new ProjectScopeService(
      em,
      new TaskDao(em),
      new ProjectDao(em),
      {
        rootsOf: () => Promise.resolve(new Map()),
      } as unknown as ProjectRootsService,
    );
    reader = new ThreadReaderService(
      orm.em,
      runDao,
      itemDao,
      new ThreadTimelineService(em, waterfall, itemDao, {
        ensureIndexed: () => Promise.resolve(),
        stampEpochOf: () => 0,
      } as unknown as ItemCallIndexService),
      {
        for: () => ({ toolCallMetric: claudeToolCallMetric }),
        all: () =>
          new Map([['claude', { toolCallMetric: claudeToolCallMetric }]]),
        shortestToolCallDeadlineMs: () => 60_000,
      } as unknown as AgentAdapterRegistry,
      new WallTurnDao(em),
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
      projectScope,
      new ProjectInstructionChangeDao(em),
      new GoalDao(em),
      undefined,
      new AgentFlagDao(em),
    );
    review = new TeamInstructionReviewService(orm.em, store, itemDao, sizes);
    logged = [];
    const changeLog = new TeamChangeLogService(
      {
        append: (record: TeamChangeLogRecord) => {
          logged.push(record);
          return Promise.resolve();
        },
        idsWrittenBy: (chatRunId: string, cardSeq: number) =>
          Promise.resolve(
            logged
              .filter(
                (entry) =>
                  entry.chatRunId === chatRunId && entry.cardSeq === cardSeq,
              )
              .flatMap((entry) => entry.recommendationIds),
          ),
      } as unknown as TeamChangeLogDao,
      new ProjectInstructionChangeDao(em),
    );
    changes = new TeamChangeService(
      orm.em,
      store,
      itemDao,
      registry,
      sizes,
      changeLog,
      new TeamOverlayService(overlayStore, store, new ProjectDao(em), em),
      {} as FreshSessionBaseService,
      knownCliProfiles(),
      new RuleMoveCheckService(
        orm.em,
        changeLog,
        new ProjectDao(em),
        overlayStore,
      ),
    );
    reports = new AnalysisReportsService(
      orm.em,
      runDao,
      itemDao,
      {} as ThreadTimelineService,
      { enabled: true } as never,
      reader,
      projectScope,
    );
    analysis = new AnalysisBroker();
    builders = new TeamBuilderBroker();
    for (const runId of ['analysis', 'builder']) {
      analysis.register(
        runId,
        'agent',
        reports.sinkFor(turnOf(runId), async (kind, payload) => {
          const seq = await appendRow(runId, kind, payload);
          return { seq } as never;
        }),
      );
    }
    readTool = new ReadAnalyzedThreadTool(
      analysis,
      reader,
      changes,
      {} as never,
      {} as never,
      review,
    );
    reportTool = new ReportRecommendationsTool(
      analysis,
      { enabled: true },
      {
        versionIndex: () =>
          Promise.resolve({ current: null, numbers: new Map() }),
        population: () => Promise.reject(new Error('not measured here')),
      },
      { agentsMayWrite: false },
      review,
    );
    saveTool = new SaveTeamChangeTool(analysis, builders, reader, changes);
    applies = new RecommendationsApplyService(orm.em, runDao, itemDao, {
      sendMessage: async (
        runId: string,
        text: string,
        _images: unknown,
        options: { apply?: unknown },
      ) => ({
        seq: await appendRow(
          runId,
          'message',
          {
            text,
            ...(options.apply === undefined ? {} : { apply: options.apply }),
          },
          'user',
        ),
      }),
    } as unknown as ChatService);
  });

  afterEach(async () => {
    await orm.close(true);
    await rm(dir, { recursive: true, force: true });
  });

  async function report(
    args: Record<string, unknown>,
    runId = 'analysis',
  ): Promise<{ isError: boolean; text: string }> {
    const result = await reportTool.call(
      'report_recommendations',
      {
        hotspots: [],
        instructionReview: { checked: 'Every field was compared.' },
        items: CARD_ITEMS,
        ...args,
      },
      context(runId),
    );
    return {
      isError: result.isError ?? false,
      text: (result.content[0] as { text: string }).text,
    };
  }

  async function card(runId = 'analysis'): Promise<{
    seq: number;
    payload: RecommendationsPayload;
  }> {
    const rows = await orm.em
      .fork()
      .find(Item, { runId, kind: 'recommendations' });
    const row = rows.at(-1)!;
    return {
      seq: row.seq,
      payload: JSON.parse(row.payload) as RecommendationsPayload,
    };
  }

  async function filed(runId = 'analysis') {
    const answer = await report({}, runId);
    expect(answer.isError, answer.text).toBe(false);
    return card(runId);
  }

  const press = (
    cardSeq: number,
    selection: { ids: string[]; choices?: RecommendationChoices } = APPLIED,
    runId = 'analysis',
  ) =>
    applies.apply(runId, {
      cardSeq,
      ids: selection.ids,
      ...(selection.choices === undefined
        ? {}
        : { choices: selection.choices }),
      clientMessageId: 'press',
    });

  async function save(
    ids: string[] = APPLIED.ids,
  ): Promise<Record<string, unknown>> {
    const result = await saveTool.call(
      'save_team_change',
      { ids },
      context('analysis'),
    );
    const text = (result.content[0] as { text: string }).text;
    return JSON.parse(text.slice(text.indexOf('{'))) as Record<string, unknown>;
  }

  async function view(): Promise<Record<string, any>> {
    const result = await readTool.call(
      'read_analyzed_thread',
      { view: 'instructions' },
      context('analysis'),
    );
    const text = (result.content[0] as { text: string }).text;
    expect(text.startsWith(HISTORY_RESULT_PREFACE)).toBe(true);
    return JSON.parse(text.slice(text.indexOf('{'))) as Record<string, any>;
  }

  const library = async () => (await store.get('dev-team')).team;
  const yaml = () => readFile(join(dir, 'dev-team.team.yaml'), 'utf8');

  async function userSaves(change: (team: Team) => Team): Promise<void> {
    const stored = await store.get('dev-team');
    await store.save('dev-team', change(stored.team), stored.hash);
  }

  it('shows the analysis the repeated rule, who reads every field and the order each member gets', async () => {
    const answer = await view();
    const builder = (
      answer.members as {
        memberId: string;
        receivesInOrder: { part: string }[];
      }[]
    ).find((each) => each.memberId === 'builder')!;

    expect(
      builder.receivesInOrder
        .map((each) => each.part)
        .filter((part) =>
          /^(instructionBlocks\/|stageMap$|instructions$)/.test(part),
        ),
    ).toEqual([
      'instructionBlocks/delivery',
      'instructionBlocks/release',
      'stageMap',
      'instructions',
    ]);

    expect(answer.repeats).toEqual([
      expect.objectContaining({
        text: SUITE,
        paths: ['members/builder/role', 'instructionBlocks/delivery/text'],
      }),
    ]);
    expect(
      (answer.fields as { path: string; readers: string[] }[]).find(
        (field) => field.path === 'instructionBlocks/release/text',
      )?.readers,
    ).toEqual(['lead', 'builder', 'reviewer']);
    expect(answer.scope).toMatchObject({
      members: 3,
      chars: textChars(await library()),
    });
  });

  it('files a card whose items carry what they change and what it does to the text', async () => {
    const before = await yaml();

    const { payload } = await filed();

    const [duplicate, paraphrase, audience, contradiction] = payload.items;
    expect(duplicate!.changes).toEqual([
      {
        path: 'members/builder/role',
        before: ` ${SUITE}`,
        after: null,
      },
    ]);
    expect(duplicate!.textChange?.team.after.chars).toBe(
      textChars(TEAM) - SUITE.length - 1,
    );
    expect(paraphrase!.changes?.[0]?.path).toBe(
      'members/reviewer/instructions',
    );
    expect(audience!.textChange?.team.after.chars).toBe(textChars(TEAM));
    expect(audience!.textChange?.members.map((each) => each.memberId)).toEqual([
      'reviewer',
    ]);
    expect(contradiction!.changes).toBeUndefined();
    expect(
      contradiction!.options?.map((option) => [
        option.id,
        option.changes?.map((change) => change.path),
        option.textChange !== undefined,
      ]),
    ).toEqual([
      ['a', ['members/builder/instructions'], true],
      ['b', ['stages/review/howToWork'], true],
    ]);
    expect(payload.team).toEqual({
      slug: 'dev-team',
      hash: (await review.review('dev-team', []))!.hash,
    });
    expect(payload.instructionReview?.scope).toMatchObject({
      fields: teamTextFields(await library()).length,
      members: 3,
      chars: textChars(TEAM),
    });
    expect(await yaml()).toBe(before);
  });

  it('refuses a team analysis card with no instructionReview, and records one with no items and the scope', async () => {
    const refused = await report({ instructionReview: undefined, items: [] });

    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('instructionReview is missing');
    expect(await rowsOf('analysis', 'recommendations')).toEqual([]);

    const recorded = await report({ items: [] });

    expect(recorded.isError, recorded.text).toBe(false);
    expect((await card()).payload.instructionReview?.scope).toEqual({
      chars: textChars(TEAM),
      approxTokens: expect.any(Number),
      fields: teamTextFields(TEAM).length,
      members: 3,
    });
  });

  it('refuses a card that quotes words the team does not hold, recording nothing', async () => {
    const [first, ...rest] = CARD_ITEMS;
    const answer = await report({
      items: [
        {
          ...first!,
          sources: [
            { path: 'members/builder/role', quote: 'Always run the suite.' },
            { path: 'members/nobody/role', quote: SUITE },
          ],
        },
        ...rest,
      ],
    });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('not in it word for word');
    expect(answer.text).toContain('names members/nobody/role');
    expect(await rowsOf('analysis', 'recommendations')).toEqual([]);
  });

  it('refuses a card that writes new text in another language, recording nothing', async () => {
    const [first, ...rest] = CARD_ITEMS;

    const answer = await report({
      items: [
        {
          ...first!,
          edits: [
            {
              path: 'members/builder/role',
              value: 'Делает фичи.',
            },
          ],
        },
        ...rest,
      ],
    });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('NOT_ENGLISH');
    expect(await rowsOf('analysis', 'recommendations')).toEqual([]);
  });

  it('sends nothing until a pick is made for the contradiction, then keeps the pick on the message', async () => {
    const { seq } = await filed();

    await expect(press(seq, { ids: ['W-4'] })).rejects.toMatchObject({
      errorCode: 'CHOICE_NEEDED',
    });
    expect(
      (await rowsOf('analysis', 'message')).filter((row) => row.apply),
    ).toEqual([]);

    await press(seq);

    expect(
      (await rowsOf('analysis', 'message')).map((row) => row.apply),
    ).toContainEqual({
      cardSeq: seq,
      ids: APPLIED.ids,
      choices: APPLIED.choices,
    });
  });

  it('writes exactly the applied items and the picked option, in one save with one backup', async () => {
    const before = await library();
    const { seq } = await filed();
    await press(seq);
    const measured = await review.measureSelection('analysis', {
      cardSeq: seq,
      ...APPLIED,
    });

    const answer = await save();

    expect(answer).toMatchObject({ saved: true });
    expect(await library()).toEqual(withApplied(before));
    expect(measured.textChange?.team.after.chars).toBe(
      textChars(await library()),
    );
    const other = await mkdtemp(join(tmpdir(), 'geniro-expected-'));
    const expected = new TeamStoreService({ teamsDir: other });
    await expected.create(withApplied(TEAM), 'dev-team');
    expect(await yaml()).toBe(
      await readFile(join(other, 'dev-team.team.yaml'), 'utf8'),
    );
    await rm(other, { recursive: true, force: true });
    expect(await readdir(join(dir, TEAM_BACKUP_DIR))).toHaveLength(1);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      source: 'analysis',
      recommendationIds: APPLIED.ids,
      cardSeq: seq,
    });
    expect(await readFile(overlayStore.pathOf('dev-team', 'p1'), 'utf8')).toBe(
      'members: {}\n',
    );
    expect(
      (await orm.em.fork().findOneOrFail(Project, { id: 'p1' })).instructions,
    ).toBe('Use pnpm only.');
  });

  it('moves a rule out of the team into the overlay of a project that has none yet', async () => {
    const RULE = 'Read the whole diff before judging it.';
    await rm(overlayStore.pathOf('dev-team', 'p1'));
    await orm.em
      .fork()
      .nativeUpdate(
        Run,
        { id: 'source' },
        { projectId: 'p1', projectSource: 'explicit' },
      );
    const quoted = [{ path: 'members/reviewer/instructions', quote: RULE }];
    const answer = await report({
      items: [
        item('W-1', {
          location: 'reviewer',
          finding: 'audience',
          sources: quoted,
          edits: [
            {
              find: `\n${RULE}`,
              replace: '',
              path: 'members/reviewer/instructions',
            },
          ],
        }),
        item('O-1', {
          target: 'overlay',
          location: 'p1',
          change: `members.reviewer.extraInstructions: ${RULE}`,
          movesWith: 'W-1',
          sources: quoted,
        }),
      ],
    });
    expect(answer.isError, answer.text).toBe(false);
    const { seq } = await card();
    await press(seq, { ids: ['W-1', 'O-1'] });

    await expect(save(['W-1'])).resolves.toMatchObject({
      error: 'MOVE_RULE_FIRST',
    });
    const overlaid = await saveTool.call(
      'save_team_change',
      {
        ids: ['O-1'],
        overlay: { members: { reviewer: { extraInstructions: RULE } } },
        overlayProjectId: 'p1',
        overlayHash: null,
      },
      context('analysis'),
    );
    const overlayText = (overlaid.content[0] as { text: string }).text;
    expect(overlaid.isError ?? false, overlayText).toBe(false);
    expect(overlayText).toContain('"saved":true');

    await expect(save(['W-1'])).resolves.toMatchObject({ saved: true });
    expect(
      (await library()).members.find((each) => each.id === 'reviewer')
        ?.instructions,
    ).toBe(BRIEF_REVIEWER);
    expect((await overlayStore.get('dev-team', 'p1'))?.overlay).toEqual({
      members: { reviewer: { extraInstructions: RULE } },
    });
  });

  it('writes nothing once the user rewrote the text an option changes', async () => {
    const { seq } = await filed();
    await press(seq);
    await userSaves((team) => ({
      ...team,
      stages: [{ ...team.stages![0]!, howToWork: 'QA reads every change.' }],
    }));
    const before = await yaml();

    const answer = await save();

    expect(answer).toMatchObject({
      saved: false,
      error: 'CHANGED_UNDER_CARD',
    });
    expect(await yaml()).toBe(before);
    expect(logged).toEqual([]);
  });

  it('saves over an unrelated edit of the library, keeping it', async () => {
    const { seq } = await filed();
    await press(seq);
    const lead = (team: Team) => ({
      ...team,
      members: team.members.map((each) =>
        each.id === 'lead' ? { ...each, role: 'Owns the release too.' } : each,
      ),
    });
    await userSaves(lead);

    const answer = await save();

    expect(answer).toMatchObject({ saved: true });
    expect(await library()).toEqual(withApplied(lead(TEAM)));
  });

  it('finds a rule in another language and writes its English version in its place', async () => {
    const russian = 'Перед сдачей запусти тесты; без зелёных тестов не сдавай.';
    const english =
      'Run the tests before you hand over; never hand over without green tests.';
    const withRule = (rule: string) => (team: Team) => ({
      ...team,
      members: team.members.map((each) =>
        each.id === 'lead'
          ? { ...each, instructions: `${BRIEF_LEAD}\n${rule}` }
          : each,
      ),
    });
    await userSaves(withRule(russian));
    const path = 'members/lead/instructions';

    expect((await view()).notEnglish).toEqual([{ path, line: russian }]);

    const answer = await report({
      items: [
        item('W-1', {
          finding: 'language',
          title: 'Правило о тестах записано не по-английски',
          sources: [{ path, quote: russian }],
          edits: [{ find: russian, replace: english, path }],
        }),
      ],
    });
    expect(answer.isError, answer.text).toBe(false);
    const { seq, payload } = await card();
    expect(payload.items[0]).toMatchObject({
      finding: 'language',
      title: 'Правило о тестах записано не по-английски',
      changes: [{ path, before: russian, after: english }],
    });

    await press(seq, { ids: ['W-1'] });
    await save(['W-1']);

    expect(await library()).toEqual(withRule(english)(TEAM));
    expect((await view()).notEnglish).toEqual([]);
  });

  describe('a rule moved to the member that carries it out', () => {
    const MOVED = 'Push only after the checks pass.';
    const HAND_OUT = 'Hand pushing to the builder once the review is settled.';
    const lead = (rule: string) => (team: Team) => ({
      ...team,
      members: team.members.map((each) =>
        each.id === 'lead'
          ? { ...each, instructions: `${BRIEF_LEAD}\n${rule}` }
          : each,
      ),
    });
    const move = item('W-1', {
      finding: 'audience',
      sources: [{ path: 'members/lead/instructions', quote: MOVED }],
      edits: [
        {
          find: SKIP_QA,
          replace: `${SKIP_QA}\n${MOVED}`,
          path: 'members/builder/instructions',
        },
        {
          find: MOVED,
          replace: HAND_OUT,
          path: 'members/lead/instructions',
        },
      ],
    });

    it('lands with its old copy gone, in one save', async () => {
      await userSaves(lead(MOVED));
      const answer = await report({ items: [move] });
      expect(answer.isError, answer.text).toBe(false);
      const { seq } = await card();
      await press(seq, { ids: ['W-1'] });

      expect(await save(['W-1'])).toMatchObject({ saved: true });

      const [first, builder] = (await library()).members;
      expect(first!.instructions).toBe(`${BRIEF_LEAD}\n${HAND_OUT}`);
      expect(builder!.instructions).toContain(MOVED);
      expect(logged).toHaveLength(1);
    });

    it('lands nowhere once its old copy can no longer be taken out', async () => {
      await userSaves(lead(MOVED));
      await report({ items: [move] });
      const { seq } = await card();
      await press(seq, { ids: ['W-1'] });
      await userSaves(lead('Push whenever you like.'));
      const before = await yaml();

      expect(await save(['W-1'])).toMatchObject({
        saved: false,
        error: 'CHANGED_UNDER_CARD',
      });

      expect(await yaml()).toBe(before);
    });
  });

  it('no longer lists a fixed duplicate, and refuses its old quote as a source', async () => {
    const { seq } = await filed();
    await press(seq, { ids: ['W-1'] });
    await save(['W-1']);

    expect((await view()).repeats).toEqual([]);

    const answer = await report({ items: [CARD_ITEMS[0]!] });

    expect(answer.isError).toBe(true);
    expect(answer.text).toContain('members/builder/role');
    expect(answer.text).toContain('not in it word for word');
  });

  it('raises the same team on a propose_team card from a builder chat that names ids and sends no edits', async () => {
    const { seq } = await filed('builder');
    await press(seq, APPLIED, 'builder');
    builders.register('builder', 'agent', {
      slug: 'dev-team',
      projectId: null,
      turnStartedAt: Date.now(),
      savedHash: null,
      acceptsAnyVersion: false,
    });
    let approve: ((allow: boolean, answer?: string) => void) | null = null;
    const verdicts: unknown[][] = [];
    const em = orm.em.fork();
    const changeLog = new TeamChangeLogService(
      {
        append: (record: TeamChangeLogRecord) => {
          logged.push(record);
          return Promise.resolve();
        },
        idsWrittenBy: (chatRunId: string, cardSeq: number) =>
          Promise.resolve(
            logged
              .filter(
                (entry) =>
                  entry.chatRunId === chatRunId && entry.cardSeq === cardSeq,
              )
              .flatMap((entry) => entry.recommendationIds),
          ),
      } as unknown as TeamChangeLogDao,
      new ProjectInstructionChangeDao(em),
    );
    const proposals = new TeamProposalService(
      store,
      {
        assertRunnable: (team: Team) => Promise.resolve({ team, dropped: [] }),
      } as unknown as TeamExecutorService,
      orm.em,
      runDao,
      itemDao,
      {
        raiseOwnedCard: (
          _runId: string,
          _requestId: string,
          _card: unknown,
          respond: (allow: boolean, answer?: string) => void,
        ) => {
          approve = respond;
          return Promise.resolve();
        },
        trackOwnedCard: vi.fn(),
        retireOwnedCard: vi.fn(() => Promise.resolve()),
        isArchived: () => Promise.resolve(false),
        deliverOwnedCardVerdict: (...args: unknown[]) => {
          verdicts.push(args);
          return Promise.resolve();
        },
      } as unknown as ChatService,
      changeLog,
      new TeamOverlayService(overlayStore, store, new ProjectDao(em), em),
      {} as ProjectsService,
      knownCliProfiles(),
      new RuleMoveCheckService(
        orm.em,
        changeLog,
        new ProjectDao(em),
        overlayStore,
      ),
    );
    const propose = new ProposeTeamTool(
      { canPropose: () => true } as never,
      builders,
      { projectOf: () => null, canEdit: () => false } as never,
      analysis,
      proposals,
    );
    const before = await library();

    const result = await propose.call(
      'propose_team',
      {
        recommendation_ids: APPLIED.ids,
        summary: 'Tidy the team text',
        reason: 'W-1, W-3 and W-4 applied',
      },
      context('builder'),
    );

    expect((result.content[0] as { text: string }).text).toContain(
      'Shown to the user on a card',
    );
    expect(await library()).toEqual(before);
    approve!(true);
    await vi.waitFor(() => expect(verdicts).toHaveLength(1));
    expect(await library()).toEqual(withApplied(before));
  });
});
