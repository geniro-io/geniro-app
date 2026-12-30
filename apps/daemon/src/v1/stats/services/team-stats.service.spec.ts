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
import { freshVocabularyStore } from '../../agents/adapters/__tests__/fresh-vocabulary-store';
import { ClaudeAdapter } from '../../agents/adapters/claude/claude.adapter';
import { CodexAdapter } from '../../agents/adapters/codex/codex.adapter';
import { CursorAcpAdapter } from '../../agents/adapters/cursor-acp/cursor-acp.adapter';
import { GoalDao } from '../../agents/dao/goal.dao';
import type { RunDao } from '../../agents/dao/run.dao';
import {
  WallTurnDao,
  type WallTurnRecord,
} from '../../agents/dao/wall-turn.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ID_BATCH } from '../../agents/utils/id-batches';
import { Goal } from '../../runs/entity/goal.entity';
import { Item } from '../../runs/entity/item.entity';
import { WallTurn } from '../../runs/entity/wall-turn.entity';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import type { TeamChangeLogService } from '../../teams/services/team-change-log.service';
import type { TeamStoreService } from '../../teams/services/team-store.service';
import type { TeamChangeLogRecord } from '../../teams/teams.types';
import {
  canonicalGraphJson,
  canonicalGraphOf,
} from '../../teams/utils/team-version';
import { MemberAssessmentDao } from '../dao/member-assessment.dao';
import { MemberCommitDao } from '../dao/member-commit.dao';
import { MetricLedgerDao } from '../dao/metric-ledger.dao';
import { TeamRecommendationDao } from '../dao/team-recommendation.dao';
import { TeamVersionDao } from '../dao/team-version.dao';
import { UsageActivityDao } from '../dao/usage-activity.dao';
import { UsageEventDao } from '../dao/usage-event.dao';
import { MemberAssessmentRecord } from '../entity/member-assessment.entity';
import { MemberCommit } from '../entity/member-commit.entity';
import { TeamRecommendation } from '../entity/team-recommendation.entity';
import { TeamVersion } from '../entity/team-version.entity';
import { ToolCallEvent } from '../entity/tool-call-event.entity';
import { UsageActivity } from '../entity/usage-activity.entity';
import { UsageEvent } from '../entity/usage-event.entity';
import type {
  MemberAssessmentRow,
  RunOutcomeLedgerRow,
  TeamVersionsWire,
  UsageEventInput,
} from '../stats.types';
import { POLLED_SPEND_SEQ } from '../stats.types';
import { threadFact } from '../utils/activity-facts';
import { TeamStatsService } from './team-stats.service';
import type { TeamVersionsService } from './team-versions.service';

describe('TeamStatsService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let activityDao: UsageActivityDao;
  let usageDao: UsageEventDao;
  let service: TeamStatsService;
  let liveChats: Set<string>;
  let followedAnalyses: Set<string>;
  let teamAnalyses: Map<
    string,
    Awaited<ReturnType<RunDao['teamAnalysisFacts']>>
  >;
  let changeLog: TeamChangeLogRecord[];
  let versionTable: TeamVersionsWire | Error;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [
          UsageActivity,
          UsageEvent,
          ToolCallEvent,
          Goal,
          WallTurn,
          Item,
          MemberAssessmentRecord,
          TeamRecommendation,
          TeamVersion,
          MemberCommit,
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

  beforeEach(async () => {
    await orm.schema.clear();
    const em = orm.em.fork();
    activityDao = new UsageActivityDao(em);
    usageDao = new UsageEventDao(em);
    service = new TeamStatsService(
      em,
      activityDao,
      usageDao,
      new AgentAdapterRegistry([
        new ClaudeAdapter(),
        new CodexAdapter(),
        new CursorAcpAdapter({ vocabularyStore: freshVocabularyStore() }),
      ]),
      new MetricLedgerDao(em),
      new GoalDao(em),
      new WallTurnDao(em),
      new MemberAssessmentDao(em),
      new TeamRecommendationDao(em),
      {
        existingIds: (ids: readonly string[]) =>
          Promise.resolve(new Set(ids.filter((id) => liveChats.has(id)))),
        followedTeamAnalyses: () => Promise.resolve(followedAnalyses),
        teamAnalysisFacts: (slug: string) =>
          Promise.resolve(teamAnalyses.get(slug) ?? []),
      } as unknown as RunDao,
      {
        read: () =>
          versionTable instanceof Error
            ? Promise.reject(versionTable)
            : Promise.resolve(versionTable),
      } as unknown as TeamVersionsService,
      new TeamVersionDao(em),
      {
        entriesOf: () => Promise.resolve(changeLog),
      } as unknown as TeamChangeLogService,
      new MemberCommitDao(em),
      {
        baseSlugOf: (slug: string) =>
          Promise.resolve(slug === 'dev-team-p1' ? 'dev-team' : null),
        nameOf: () => Promise.resolve('Dev Team'),
      } as unknown as TeamStoreService,
    );
    changeLog = [];
    liveChats = new Set();
    followedAnalyses = new Set();
    teamAnalyses = new Map();
    versionTable = {
      currentVersion: 'v2',
      versions: [
        { version: 'v2', ordinal: 2 },
        { version: 'v1', ordinal: 1 },
      ],
    } as unknown as TeamVersionsWire;
  });

  const started = new Date(2026, 9, 1, 10);

  async function teamRun(
    runId: string,
    slug = 'dev-team',
    at = started,
  ): Promise<void> {
    await activityDao.stampThreadVersion(runId, at, {
      slug,
      child: null,
      version: 'v1',
      inferred: false,
    });
  }

  let nextSeq = 0;
  async function turn(
    runId: string,
    overrides: Partial<UsageEventInput> = {},
  ): Promise<void> {
    await usageDao.recordOnce(turnRow(runId, overrides));
  }

  function turnRow(
    runId: string,
    overrides: Partial<UsageEventInput> = {},
  ): UsageEventInput {
    nextSeq += 1;
    return {
      runId,
      memberId: 'lead',
      seq: nextSeq,
      occurredAt: started,
      agentKind: 'claude',
      model: null,
      cwd: null,
      teamName: 'Dev Team',
      costUsd: 1,
      estimatedCostUsd: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      thinkingTokens: null,
      durationMs: 1000,
      apiMs: null,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: null,
      ...overrides,
    };
  }

  async function measure(
    runId: string,
    measured: readonly WallTurnRecord[],
  ): Promise<void> {
    await orm.em.fork().insertMany(
      Item,
      measured.map(({ seq }) =>
        Object.assign(new Item(), {
          runId,
          seq,
          kind: 'turn_complete',
          payload: '{}',
        }),
      ),
    );
    await new WallTurnDao(orm.em.fork()).record(runId, measured);
  }

  const SEED_CHUNK = 500;

  async function insertAll<Entity extends object>(
    entity: new () => Entity,
    rows: readonly Entity[],
  ): Promise<void> {
    for (let at = 0; at < rows.length; at += SEED_CHUNK) {
      await orm.em.fork().insertMany(entity, rows.slice(at, at + SEED_CHUNK));
    }
  }

  /** The thread rows {@link teamRun} writes, for many runs in a few statements. */
  async function teamRuns(
    runIds: readonly string[],
    { measured = false } = {},
  ): Promise<void> {
    await insertAll(
      UsageActivity,
      runIds.map((runId) =>
        Object.assign(new UsageActivity(), threadFact(runId, started), {
          teamSlug: 'dev-team',
          teamVersion: 'v1',
          teamVersionInferred: false,
          metricsLedger: measured ? true : null,
        }),
      ),
    );
  }

  /** The ledger rows {@link turn} writes, for many turns in a few statements. */
  async function turns(
    rows: readonly (readonly [string, Partial<UsageEventInput>])[],
  ): Promise<void> {
    await insertAll(
      UsageEvent,
      rows.map(([runId, overrides]) =>
        Object.assign(new UsageEvent(), turnRow(runId, overrides)),
      ),
    );
  }

  function outcome(
    runId: string,
    prNumber: number,
    acceptance: RunOutcomeLedgerRow['acceptance'],
    occurredAt = started,
    teamSlug = 'dev-team',
  ): RunOutcomeLedgerRow {
    return {
      runId,
      sourceSeq: prNumber,
      occurredAt,
      teamSlug,
      prOwner: 'o',
      prRepo: 'r',
      prNumber,
      prUrl: `https://github.com/o/r/pull/${prNumber}`,
      draft: false,
      reviewRounds: 1,
      acceptance,
      questionsAsked: 0,
      changesRequestedRounds: null,
      msToAccepted: null,
    };
  }

  it('fills a turn no CLI timed with geniro’s clock, and says how much it measured', async () => {
    await teamRun('dev-1');
    await turn('dev-1', { durationMs: 1_000 });
    const timed = nextSeq;
    await turn('dev-1', {
      memberId: 'qa',
      agentKind: 'cursor-agent',
      costUsd: null,
      durationMs: null,
    });
    const untimed = nextSeq;
    await measure('dev-1', [
      { seq: untimed, memberId: 'qa', ms: 60_000 },
      { seq: timed, memberId: 'lead', ms: 999_999 },
    ]);

    const stats = await service.read('dev-team');

    expect(stats.workedMs).toBe(61_000);
    expect(stats.measuredWorkedMs).toBe(60_000);
    expect(
      stats.byMember.find((member) => member.memberId === 'qa'),
    ).toMatchObject({
      workedMs: 60_000,
      measuredWorkedMs: 60_000,
    });
    expect(
      stats.byMember.find((member) => member.memberId === 'lead'),
    ).toMatchObject({ workedMs: 1_000, measuredWorkedMs: 0 });
  });

  it('counts every run of the team, not a page of them', async () => {
    const RUNS = ID_BATCH + 10;
    const runIds = Array.from({ length: RUNS }, (_, i) => `dev-${i}`);
    await teamRuns(runIds);
    await turns(
      runIds.flatMap((runId) => [
        [runId, { costUsd: 2, durationMs: 500 }] as const,
        [runId, { costUsd: 1, durationMs: 500 }] as const,
      ]),
    );
    await teamRun('ops-1', 'ops-team');
    await turn('ops-1', { costUsd: 50 });

    const stats = await service.read('dev-team');

    expect(stats.runs).toBe(RUNS);
    expect(stats.turns).toBe(RUNS * 2);
    expect(stats.costUsd).toBeCloseTo(RUNS * 3);
    expect(stats.workedMs).toBe(RUNS * 1000);
    expect(stats.byMember).toEqual([
      {
        memberId: 'lead',
        agentKind: 'claude',
        costUsd: expect.closeTo(RUNS * 3),
        turns: RUNS * 2,
        workedMs: RUNS * 1000,
        measuredWorkedMs: 0,
        commits: 0,
        runs: RUNS,
        perRun: {
          costUsd: { min: 3, median: 3, max: 3 },
          workedMs: { min: 1000, median: 1000, max: 1000 },
        },
        work: null,
        changes: [],
        assessments: [],
      },
    ]);
  });

  it("counts each member's commits over every run of the team, a commit posted twice once", async () => {
    await teamRuns(['dev-1', 'dev-2']);
    await turn('dev-1', { durationMs: 1_000 });
    const commits = new MemberCommitDao(orm.em.fork());
    const row = (runId: string, memberId: string, sha: string) => ({
      runId,
      teamSlug: 'dev-team',
      memberId,
      sha: sha.repeat(40),
      committedAt: new Date('2026-12-20T10:00:00Z'),
    });
    await commits.record([row('dev-1', 'lead', 'a'), row('dev-1', 'qa', 'b')]);
    await commits.record([
      row('dev-1', 'lead', 'a'),
      row('dev-2', 'lead', 'c'),
    ]);
    await commits.record([
      { ...row('ops-1', 'lead', 'd'), teamSlug: 'ops-team' },
    ]);

    const stats = await service.read('dev-team');

    expect(
      stats.byMember.find((member) => member.memberId === 'lead')?.commits,
    ).toBe(2);
    expect(
      stats.byMember.find((member) => member.memberId === 'qa'),
    ).toMatchObject({ commits: 1, turns: 0 });
  });

  it('counts a commit two runs in one folder both listed once for its member', async () => {
    await teamRuns(['dev-1', 'dev-2']);
    await turn('dev-1', { durationMs: 1_000 });
    const commits = new MemberCommitDao(orm.em.fork());
    const row = (runId: string, sha: string) => ({
      runId,
      teamSlug: 'dev-team',
      memberId: 'lead',
      sha: sha.repeat(40),
      committedAt: new Date('2026-12-20T10:00:00Z'),
    });
    await commits.record([row('dev-1', 'a')]);
    await commits.record([row('dev-2', 'a'), row('dev-2', 'b')]);

    const stats = await service.read('dev-team');

    expect(
      stats.byMember.find((member) => member.memberId === 'lead')?.commits,
    ).toBe(2);
  });

  it('keeps unmeasured cost null', async () => {
    await teamRun('quiet');
    await turn('quiet', { costUsd: null, durationMs: null });

    const stats = await service.read('dev-team');

    expect(stats).toMatchObject({
      runs: 1,
      turns: 1,
      costUsd: null,
      estimatedCostUsd: null,
      workedMs: null,
    });
    expect(stats.days).toEqual([
      {
        day: '2026-10-01',
        runs: 1,
        costUsd: null,
        turns: 1,
        workedMs: null,
        outcomes: 0,
      },
    ]);
    expect(stats.byMember[0]).toMatchObject({ costUsd: null, workedMs: null });
  });

  it('reads a team with no runs as zeros and nulls', async () => {
    expect(await service.read('nobody')).toEqual({
      slug: 'nobody',
      from: expect.any(String),
      to: expect.any(String),
      runs: 0,
      costUsd: null,
      estimatedCostUsd: null,
      turns: 0,
      workedMs: null,
      measuredWorkedMs: 0,
      outcomes: {
        total: 0,
        accepted: 0,
        changesRequested: 0,
        notYet: 0,
        notNeeded: 0,
        sentBackOnce: 0,
        firstTimeShare: null,
      },
      days: [],
      byMember: [],
      metrics: {
        goals: {
          recorded: 0,
          achieved: 0,
          notAchieved: 0,
          dropped: 0,
          open: 0,
          achievedShare: null,
          runsWithGoals: 0,
          measuredRuns: 0,
          coverage: null,
        },
        outcomes: {
          success: 0,
          partial: 0,
          failed: 0,
          abandoned: 0,
          recorded: 0,
          derived: 0,
        },
        tools: [],
        toolCalls: 0,
        mcpServers: [],
        stages: [],
        calls: [],
      },
    });
  });

  describe('thread metrics', () => {
    async function goal(
      runId: string,
      number: number,
      status: Goal['status'],
      teamSlug = 'dev-team',
    ): Promise<void> {
      const em = orm.em.fork();
      em.persist(
        Object.assign(new Goal(), {
          runId,
          number,
          teamSlug,
          text: `goal ${number}`,
          source: 'agent',
          status,
        }),
      );
      await em.flush();
    }

    it('reports goals achieved as achieved over every goal not dropped, an open one counted as not achieved', async () => {
      await teamRun('r1');
      await activityDao.markMetricsMeasured('r1');
      await teamRun('r2');
      await activityDao.markMetricsMeasured('r2');
      await goal('r1', 1, 'achieved');
      await goal('r1', 2, 'achieved');
      await goal('r1', 3, 'not_achieved');
      await goal('r2', 1, 'achieved');
      await goal('r2', 2, 'dropped');
      await goal('r2', 3, 'open');
      await goal('other-team-run', 1, 'not_achieved', 'other');

      const { metrics } = await service.read('dev-team');

      expect(metrics.goals).toEqual({
        recorded: 6,
        achieved: 3,
        notAchieved: 1,
        dropped: 1,
        open: 1,
        achievedShare: 0.6,
        runsWithGoals: 2,
        measuredRuns: 2,
        coverage: 1,
      });
      expect(metrics.outcomes).toMatchObject({
        partial: 1,
        success: 0,
        derived: 1,
      });
    });

    it('counts calls between members', async () => {
      await teamRun('r1');
      await activityDao.markMetricsMeasured('r1');
      const ledger = new MetricLedgerDao(orm.em);
      const call = (seq: number, caller: string, callee: string, ok: boolean) =>
        ledger.insertCall({
          runId: 'r1',
          seq,
          callId: `call-${seq}`,
          occurredAt: started,
          teamSlug: 'dev-team',
          caller,
          callee,
          durationMs: 1000 * seq,
          costUsd: 0.5,
          turns: 2,
          ok,
        });
      await call(1, 'lead', 'dev', true);
      await call(2, 'lead', 'dev', false);
      await call(3, 'dev', 'reviewer', true);
      for (const [seq, action] of [
        [10, 'handoff'],
        [11, 'complete'],
        [12, 'handoff'],
      ] as const) {
        await ledger.insertStage({
          runId: 'r1',
          seq,
          occurredAt: started,
          teamSlug: 'dev-team',
          memberId: null,
          lead: 'dev',
          stageId: 'build',
          action,
          enteredAt: null,
          durationMs: action === 'complete' ? 60_000 : null,
        });
      }

      const { metrics } = await service.read('dev-team');

      expect(metrics.calls).toEqual([
        {
          caller: 'lead',
          callee: 'dev',
          calls: 2,
          failed: 1,
          turns: 4,
          costUsd: 1,
          avgMs: 1500,
        },
        {
          caller: 'dev',
          callee: 'reviewer',
          calls: 1,
          failed: 0,
          turns: 2,
          costUsd: 0.5,
          avgMs: 3000,
        },
      ]);
      expect(metrics.stages).toEqual([
        {
          stageId: 'build',
          completed: 1,
          skipped: 0,
          reopened: 0,
          avgMs: 60_000,
        },
      ]);
    });

    it('keeps metrics of runs before the ledger null', async () => {
      await teamRun('old-run');

      const { metrics } = await service.read('dev-team');

      expect(metrics.goals.measuredRuns).toBe(0);
      expect(metrics.goals.coverage).toBeNull();
      expect(metrics.goals.achievedShare).toBeNull();
      expect(metrics.tools).toEqual([]);
    });
  });

  it('splits by member, most expensive first, and keeps memberless rows in the totals', async () => {
    await teamRun('r1');
    await turn('r1', { memberId: 'dev', costUsd: 1, durationMs: 100 });
    await turn('r1', {
      memberId: 'reviewer',
      costUsd: 4,
      durationMs: 300,
      agentKind: 'cursor-agent',
    });
    await turn('r1', {
      memberId: 'reviewer',
      costUsd: 2,
      durationMs: 200,
      agentKind: 'cursor-agent',
    });
    await turn('r1', { memberId: null, costUsd: 10, durationMs: 1000 });

    const stats = await service.read('dev-team');

    expect(stats.byMember).toEqual([
      {
        memberId: 'reviewer',
        agentKind: 'cursor-agent',
        costUsd: 6,
        turns: 2,
        workedMs: 500,
        measuredWorkedMs: 0,
        commits: 0,
        runs: 1,
        perRun: {
          costUsd: { min: 6, median: 6, max: 6 },
          workedMs: { min: 500, median: 500, max: 500 },
        },
        work: null,
        changes: [],
        assessments: [],
      },
      {
        memberId: 'dev',
        agentKind: 'claude',
        costUsd: 1,
        turns: 1,
        workedMs: 100,
        measuredWorkedMs: 0,
        commits: 0,
        runs: 1,
        perRun: {
          costUsd: { min: 1, median: 1, max: 1 },
          workedMs: { min: 100, median: 100, max: 100 },
        },
        work: null,
        changes: [],
        assessments: [],
      },
    ]);
    expect(stats.costUsd).toBe(17);
    expect(stats.turns).toBe(4);
    expect(stats.workedMs).toBe(1600);
  });

  it('reads the headline figures as the full read does: every run, its polled spend and clock-timed turns', async () => {
    await teamRuns(['dev-1', 'dev-2']);
    await turn('dev-1', { costUsd: 2, durationMs: 1_000 });
    await turn('dev-1', { costUsd: null, durationMs: null });
    await measure('dev-1', [{ seq: nextSeq, memberId: 'lead', ms: 60_000 }]);
    await turn('dev-2', {
      memberId: null,
      seq: POLLED_SPEND_SEQ,
      agentKind: 'cursor-agent',
      costUsd: 7,
      durationMs: null,
    });
    await teamRun('ops-1', 'ops-team');
    await turn('ops-1', { costUsd: 50 });

    const figures = await service.figures('dev-team');
    const stats = await service.read('dev-team');

    expect(figures).toEqual({
      slug: 'dev-team',
      runs: 2,
      costUsd: 9,
      workedMs: 61_000,
      waitingSuggestions: 0,
    });
    expect(figures).toMatchObject({
      slug: stats.slug,
      runs: stats.runs,
      costUsd: stats.costUsd,
      workedMs: stats.workedMs,
    });
  });

  it('reads the headline figures of a team with no runs as zero and nulls', async () => {
    expect(await service.figures('nobody')).toEqual({
      slug: 'nobody',
      runs: 0,
      costUsd: null,
      workedMs: null,
      waitingSuggestions: 0,
    });
  });

  it('counts polled spend in the totals and leaves a memberless row out of byMember', async () => {
    await teamRun('polled');
    await turn('polled', {
      memberId: 'dev',
      agentKind: 'cursor-agent',
      costUsd: null,
      durationMs: null,
    });
    await turn('polled', {
      memberId: null,
      seq: POLLED_SPEND_SEQ,
      agentKind: 'cursor-agent',
      costUsd: 7,
      durationMs: null,
    });

    const stats = await service.read('dev-team');

    expect(stats.costUsd).toBe(7);
    expect(stats.turns).toBe(1);
    expect(stats.byMember).toEqual([
      {
        memberId: 'dev',
        agentKind: 'cursor-agent',
        costUsd: null,
        turns: 1,
        workedMs: null,
        measuredWorkedMs: 0,
        commits: 0,
        runs: 1,
        perRun: { costUsd: null, workedMs: null },
        work: null,
        changes: [],
        assessments: [],
      },
    ]);
    expect(stats.days[0]).toMatchObject({ costUsd: 7, turns: 1 });
  });

  it('folds a daily series, oldest first, and counts a run whose chat is gone', async () => {
    const day1 = new Date(2026, 9, 1, 10);
    const day2 = new Date(2026, 9, 3, 10);
    await teamRun('gone', 'dev-team', day2);
    await teamRun('kept', 'dev-team', day1);
    await turn('gone', { occurredAt: day2, costUsd: 3, durationMs: 30 });
    await turn('kept', { occurredAt: day1, costUsd: 1, durationMs: 10 });
    await turn('kept', { occurredAt: day2, costUsd: 2, durationMs: 20 });
    await activityDao.upsertRunOutcome(outcome('kept', 1, 'accepted', day2));

    const stats = await service.read('dev-team');

    expect(stats.runs).toBe(2);
    expect(stats.days).toEqual([
      {
        day: '2026-10-01',
        runs: 1,
        costUsd: 1,
        turns: 1,
        workedMs: 10,
        outcomes: 0,
      },
      {
        day: '2026-10-03',
        runs: 1,
        costUsd: 5,
        turns: 2,
        workedMs: 50,
        outcomes: 1,
      },
    ]);
  });

  it('counts each pull request outcome of the team once, by acceptance', async () => {
    await teamRun('r1');
    await teamRun('r2');
    await teamRun('other', 'ops-team');
    await activityDao.upsertRunOutcome(outcome('r1', 1, 'accepted'));
    await activityDao.upsertRunOutcome(outcome('r1', 2, 'changes_requested'));
    await activityDao.upsertRunOutcome(outcome('r2', 3, 'not_yet'));
    await activityDao.upsertRunOutcome(outcome('r2', 4, 'not_needed'));
    await activityDao.upsertRunOutcome(
      outcome('other', 5, 'accepted', started, 'ops-team'),
    );

    const stats = await service.read('dev-team');

    expect(stats.outcomes).toEqual({
      total: 4,
      accepted: 1,
      changesRequested: 1,
      notYet: 1,
      notNeeded: 1,
      sentBackOnce: 1,
      firstTimeShare: null,
    });
  });

  it('reports the part geniro priced', async () => {
    await teamRun('r1');
    await turn('r1', { costUsd: 3, estimatedCostUsd: 1 });
    await turn('r1', { costUsd: 2, estimatedCostUsd: null });

    const stats = await service.read('dev-team');

    expect(stats.costUsd).toBe(5);
    expect(stats.estimatedCostUsd).toBe(1);
  });
  describe('member work', () => {
    async function memberGoal(
      runId: string,
      number: number,
      memberId: string | null,
      status: Goal['status'],
    ): Promise<void> {
      const em = orm.em.fork();
      em.persist(
        Object.assign(new Goal(), {
          runId,
          number,
          teamSlug: 'dev-team',
          memberId,
          text: `goal ${number}`,
          source: 'agent',
          status,
        }),
      );
      await em.flush();
    }

    it("counts each member's calls, tool errors, goals and reopened completions over every measured run", async () => {
      const RUNS = ID_BATCH + 5;
      const ledger = new MetricLedgerDao(orm.em);
      const runIds = Array.from({ length: RUNS }, (_, i) => `r-${i}`);
      await teamRuns(runIds, { measured: true });
      await turns(runIds.map((runId) => [runId, { memberId: 'dev' }] as const));
      await insertAll(
        UsageActivity,
        runIds.map((runId, i) =>
          Object.assign(new UsageActivity(), {
            kind: 'call',
            runId,
            occurredAt: started,
            dedupKey: `call:${runId}:call-${i}`,
            teamSlug: 'dev-team',
            sourceSeq: 1,
            memberId: 'lead',
            peerMemberId: 'dev',
            durationMs: i === 0 ? null : 2_000,
            costUsd: null,
            turns: 1,
            ok: i !== 1,
          }),
        ),
      );
      for (const [seq, ok] of [
        [10, true],
        [11, false],
        [12, false],
      ] as const) {
        await ledger.insertToolCall({
          runId: 'r-0',
          seq,
          occurredAt: started,
          teamSlug: 'dev-team',
          memberId: 'dev',
          agentKind: 'claude',
          tool: 'Bash',
          mcpServer: null,
          ok,
          durationMs: 10,
        });
      }
      const stage = (id: string, responsible: string[]) => ({
        id,
        title: id,
        goal: `${id} done`,
        responsible,
      });
      await new TeamVersionDao(orm.em.fork()).register(
        'dev-team',
        'v1',
        canonicalGraphJson(
          canonicalGraphOf(
            teamOf([member('lead'), member('dev'), member('reviewer')], {
              stages: [stage('build', ['dev']), stage('review', ['reviewer'])],
            }),
          ),
        ),
        started,
      );
      for (const [seq, memberId, stageId, action] of [
        [20, 'lead', 'build', 'complete'],
        [21, 'reviewer', 'build', 'reopen'],
        [22, 'lead', 'build', 'complete'],
        [23, null, 'review', 'complete'],
        [24, 'lead', 'build', 'reopen'],
        [25, 'lead', 'build', 'reopen'],
        [26, null, 'build', 'complete'],
      ] as const) {
        await ledger.insertStage({
          runId: 'r-0',
          seq,
          occurredAt: started,
          teamSlug: 'dev-team',
          memberId,
          lead: null,
          stageId,
          action,
          enteredAt: null,
          durationMs: null,
        });
      }
      await memberGoal('r-0', 1, 'dev', 'achieved');
      await memberGoal('r-0', 2, 'dev', 'open');
      await memberGoal('r-0', 3, 'dev', 'dropped');
      await memberGoal('r-0', 4, null, 'not_achieved');

      const { byMember } = await service.read('dev-team');
      const dev = byMember.find((entry) => entry.memberId === 'dev');

      expect(dev).toMatchObject({
        runs: RUNS,
        work: {
          measuredRuns: RUNS,
          callsAnswered: RUNS,
          callsFailed: 1,
          avgAnswerMs: 2_000,
          callsMade: 0,
          toolCalls: 3,
          toolErrors: 2,
          goals: {
            recorded: 3,
            achieved: 1,
            notAchieved: 0,
            open: 1,
            dropped: 1,
            achievedShare: 0.5,
          },
          cleanRuns: RUNS - 2,
          stagesCompleted: 3,
          completionsReopened: 2,
        },
      });
      expect(
        byMember.find((entry) => entry.memberId === 'reviewer')?.work,
      ).toMatchObject({ stagesCompleted: 1, completionsReopened: 0 });
      expect(
        byMember.find((entry) => entry.memberId === 'lead')?.work,
      ).toMatchObject({ stagesCompleted: 0, completionsReopened: 0 });
    });

    it('keeps the work of a member the ledgers never watched null', async () => {
      await teamRun('old-run');
      await turn('old-run', { memberId: 'dev' });

      const [dev] = (await service.read('dev-team')).byMember;

      expect(dev).toMatchObject({ memberId: 'dev', runs: 1, work: null });
    });
  });

  describe('member assessments', () => {
    const assessment = (
      overrides: Partial<MemberAssessmentRow>,
    ): MemberAssessmentRow => ({
      slug: 'dev-team',
      chatRunId: 'analysis-1',
      chatKind: 'analysis',
      cardSeq: 5,
      filedAt: new Date('2026-10-20T10:00:00.000Z'),
      libraryVersion: 'v1',
      runs: 6,
      runIds: ['r1'],
      memberId: 'reviewer',
      usefulness: 3,
      quality: 2,
      verdict: 'tune',
      summary: 'Reviews are read, but it re-reads the diff every round',
      evidence: [{ runId: 'r1', seq: 4, quote: 'reading the diff again' }],
      items: [{ id: 'W-1', title: 'Review the diff once' }],
      judge: { agent: 'claude', model: 'opus' },
      ...overrides,
    });

    async function filed(
      chatRunId: string,
      itemId: string,
      fate: { selectedAt?: Date; outcome?: string },
    ): Promise<void> {
      const dao = new TeamRecommendationDao(orm.em.fork());
      await dao.file([
        {
          slug: 'dev-team',
          chatRunId,
          chatKind: 'analysis',
          cardSeq: 5,
          filedAt: new Date('2026-10-20T10:00:00.000Z'),
          libraryVersion: 'v1',
          itemId,
          target: 'team',
          territory: 'process',
          kind: 'instructions',
          location: 'reviewer',
          title: 'Review the diff once',
          change: 'x',
          rootCause: 'y',
          minutesSaved: 5,
          costSavedUsd: null,
          expectedOutcome: null,
          confidence: 3,
          risk: 'low',
        },
      ]);
      if (fate.selectedAt !== undefined) {
        await dao.markSelected(chatRunId, 5, [itemId], fate.selectedAt);
      }
      if (fate.outcome !== undefined) {
        await dao.markOutcome(
          chatRunId,
          5,
          { itemId, outcome: fate.outcome, note: null },
          { seq: 9, at: new Date('2026-10-21T10:00:00.000Z') },
        );
      }
    }

    it('reads an item of an analysis a newer one followed as unanswered, though its chat is kept', async () => {
      await teamRun('r1');
      await turn('r1', { memberId: 'reviewer' });
      await filed('analysis-2', 'W-1', {});
      liveChats.add('analysis-2');
      followedAnalyses.add('analysis-2');
      await new MemberAssessmentDao(orm.em.fork()).file([
        assessment({ chatRunId: 'analysis-2' }),
      ]);

      const reviewer = (await service.read('dev-team')).byMember.find(
        (member) => member.memberId === 'reviewer',
      );

      expect(
        reviewer?.assessments.map((entry) =>
          entry.items.map((item) => item.status),
        ),
      ).toEqual([['unanswered']]);
    });

    it('lists every assessment of a member newest first, with the versions its runs ran and what became of the items that carry it out', async () => {
      await teamRun('r1');
      await turn('r1', { memberId: 'reviewer' });
      await activityDao.stampThreadVersion('r2', started, {
        slug: 'dev-team',
        child: null,
        version: 'v2',
        inferred: false,
      });
      await filed('analysis-1', 'W-1', {
        selectedAt: new Date('2026-10-20T11:00:00.000Z'),
        outcome: 'applied',
      });
      await filed('analysis-2', 'W-1', {});
      liveChats.add('analysis-2');
      await new MemberAssessmentDao(orm.em.fork()).file([
        assessment({}),
        assessment({
          chatRunId: 'analysis-2',
          filedAt: new Date('2026-10-25T10:00:00.000Z'),
          libraryVersion: 'v2',
          runIds: ['r2', 'r1', 'gone-run'],
          usefulness: 4,
          quality: 4,
        }),
        assessment({
          chatRunId: 'thread-1',
          chatKind: 'thread',
          filedAt: new Date('2026-10-26T10:00:00.000Z'),
          libraryVersion: 'v-gone',
          runs: 1,
          runIds: ['r2'],
          usefulness: null,
          quality: null,
          verdict: 'keep',
          items: [],
        }),
      ]);

      const reviewer = (await service.read('dev-team')).byMember.find(
        (member) => member.memberId === 'reviewer',
      );

      expect(
        reviewer?.assessments.map((entry) => [
          entry.chatRunId,
          entry.chatKind,
          entry.runs,
          entry.versions,
          entry.usefulness,
          entry.quality,
          entry.items.map((item) => item.status),
        ]),
      ).toEqual([
        [
          'thread-1',
          'thread',
          1,
          [{ number: 2, current: true }],
          null,
          null,
          [],
        ],
        [
          'analysis-2',
          'analysis',
          6,
          [
            { number: 1, current: false },
            { number: 2, current: true },
          ],
          4,
          4,
          ['open'],
        ],
        [
          'analysis-1',
          'analysis',
          6,
          [{ number: 1, current: false }],
          3,
          2,
          ['applied'],
        ],
      ]);
      expect(reviewer?.assessments[2]).toMatchObject({
        verdict: 'tune',
        summary: 'Reviews are read, but it re-reads the diff every round',
        evidence: [{ runId: 'r1', seq: 4, quote: 'reading the diff again' }],
        items: [{ id: 'W-1', title: 'Review the diff once' }],
      });
    });

    it('lists a member assessed but gone from the usage ledger, and names versions by nothing when the table cannot be read', async () => {
      versionTable = new Error('library unreadable');
      await new MemberAssessmentDao(orm.em.fork()).file([assessment({})]);

      const stats = await service.read('dev-team');

      expect(stats.byMember).toEqual([
        expect.objectContaining({
          memberId: 'reviewer',
          turns: 0,
          runs: 0,
          work: null,
          assessments: [
            expect.objectContaining({
              versions: [],
              items: [
                { id: 'W-1', title: 'Review the diff once', status: null },
              ],
            }),
          ],
        }),
      ]);
    });
  });

  describe('member changes, judges and verdicts', () => {
    const graphOf = (team: ReturnType<typeof teamOf>) =>
      canonicalGraphJson(canonicalGraphOf(team));
    const V1 = teamOf([
      member('lead'),
      { ...member('reviewer'), model: 'opus' },
    ]);
    const V2 = teamOf([
      member('lead'),
      { ...member('reviewer'), agent: 'codex', model: 'gpt-6.1-sol' },
    ]);

    async function versionedRun(
      runId: string,
      version: string,
      minute: number,
      reviewerCost: number,
    ): Promise<void> {
      const at = new Date(2026, 9, 1, 10, minute);
      await activityDao.stampThreadVersion(runId, at, {
        slug: 'dev-team',
        child: null,
        version,
        inferred: false,
      });
      await turn(runId, {
        memberId: 'reviewer',
        occurredAt: at,
        costUsd: reviewerCost,
      });
    }

    it("measures a member's change across the versions its runs ran, names who judged it, and whether the judge shares the member's vendor", async () => {
      const versions = new TeamVersionDao(orm.em.fork());
      await versions.register(
        'dev-team',
        'v1',
        graphOf(V1),
        new Date(2026, 9, 1),
      );
      await versions.register(
        'dev-team',
        'v2',
        graphOf(V2),
        new Date(2026, 9, 2),
      );
      await versionedRun('a1', 'v1', 1, 4);
      await versionedRun('a2', 'v1', 2, 4);
      await versionedRun('b1', 'v2', 3, 1);
      await versionedRun('b2', 'v2', 4, 1);
      changeLog = [
        {
          slug: 'dev-team',
          projectId: null,
          teamChild: null,
          changedAt: new Date(2026, 9, 1, 10, 2, 30),
          source: 'builder',
          fromVersion: 'v1',
          toVersion: 'v2',
          summary: 'Review on codex',
          reason: null,
          userNote: null,
          recommendationIds: ['W-2'],
          chatRunId: 'builder-1',
          cardSeq: 3,
          backup: null,
        },
      ];
      const assessments = new MemberAssessmentDao(orm.em.fork());
      const row = (chatRunId: string, judge: MemberAssessmentRow['judge']) => ({
        slug: 'dev-team',
        chatRunId,
        chatKind: 'analysis' as const,
        cardSeq: 5,
        filedAt: new Date('2026-10-20T10:00:00.000Z'),
        libraryVersion: 'v2',
        runs: 2,
        runIds: ['b1', 'a1'],
        memberId: 'reviewer',
        usefulness: 4,
        quality: 3,
        verdict: 'keep' as const,
        summary: 'Fine',
        evidence: [],
        items: [],
        judge,
      });
      await assessments.file([
        row('by-claude', { agent: 'claude', model: 'opus' }),
        row('by-codex', { agent: 'codex', model: null }),
        row('by-cursor-auto', { agent: 'cursor-agent', model: 'auto' }),
      ]);

      const stats = await service.read('dev-team');
      const reviewer = stats.byMember.find(
        (entry) => entry.memberId === 'reviewer',
      );

      expect(reviewer?.changes).toEqual([
        expect.objectContaining({
          kinds: ['agent', 'model'],
          source: 'builder',
          summary: 'Review on codex',
          recommendationIds: ['W-2'],
          before: expect.objectContaining({ runs: 2, costPerRunUsd: 4 }),
          after: expect.objectContaining({ runs: 2, costPerRunUsd: 1 }),
          effect: 'better',
        }),
      ]);
      expect(
        Object.fromEntries(
          reviewer!.assessments.map((entry) => [
            entry.chatRunId,
            entry.judge.sameVendor,
          ]),
        ),
      ).toEqual({
        'by-claude': false,
        'by-codex': true,
        'by-cursor-auto': null,
      });
    });
  });

  it('gives a team based on another its own share of the base’s runs, counted with no chat left', async () => {
    await teamRun('base-run');
    await turn('base-run', { costUsd: 1 });
    await activityDao.stampThreadVersion('child-run', started, {
      slug: 'dev-team',
      child: 'dev-team-p1',
      version: 'v1',
      inferred: false,
    });
    await turn('child-run', { costUsd: 4 });

    expect(await service.figures('dev-team')).toMatchObject({
      runs: 2,
      costUsd: 5,
    });
    expect(await service.figures('dev-team-p1')).toMatchObject({
      runs: 1,
      costUsd: 4,
    });
  });

  describe('results over a period', () => {
    const at = (day: number, hour = 12, month = 9): Date =>
      new Date(2026, month, day, hour);
    const iso = (date: Date): string => date.toISOString();
    const NOW = at(30, 18);

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const sum = (values: readonly (number | null)[]): number =>
      values.reduce<number>((total, value) => total + (value ?? 0), 0);

    async function call(
      runId: string,
      seq: number,
      occurredAt: Date,
      ok = true,
    ): Promise<void> {
      await new MetricLedgerDao(orm.em.fork()).insertCall({
        runId,
        seq,
        callId: `call-${seq}`,
        occurredAt,
        teamSlug: 'dev-team',
        caller: 'lead',
        callee: 'dev',
        durationMs: 1_000,
        costUsd: 1,
        turns: 1,
        ok,
      });
    }

    it('files money under the day it was spent and a chat under the day it began', async () => {
      await teamRun('before', 'dev-team', at(1));
      await teamRun('within', 'dev-team', at(25));
      await turn('before', { occurredAt: at(1), costUsd: 1 });
      await turn('before', { occurredAt: at(26), costUsd: 10 });
      await turn('within', { occurredAt: at(27), costUsd: 100 });

      const results = await service.results('dev-team', 7);

      expect(results.runs).toBe(1);
      expect(results.costUsd).toBe(110);
      expect(results.perChat.costUsd).toBe(100);
      expect(
        results.days.map((day) => [day.day, day.runs, day.costUsd]),
      ).toEqual([
        ['2026-10-24', 0, 0],
        ['2026-10-25', 1, 0],
        ['2026-10-26', 0, 10],
        ['2026-10-27', 0, 100],
        ['2026-10-28', 0, 0],
        ['2026-10-29', 0, 0],
        ['2026-10-30', 0, 0],
      ]);
    });

    it('adds up: the columns and the agents’ shares come to the period’s totals, and the whole history to the full read', async () => {
      await teamRun('r1', 'dev-team', at(2));
      await teamRun('r2', 'dev-team', at(20));
      for (const [runId, memberId, day] of [
        ['r1', 'lead', 2],
        ['r1', 'dev', 3],
        ['r1', null, 21],
        ['r2', 'dev', 22],
        ['r2', 'lead', 23],
      ] as const) {
        await turn(runId, { memberId, occurredAt: at(day), costUsd: day });
      }

      const month = await service.results('dev-team', 11);
      const all = await service.results('dev-team');
      const full = await service.read('dev-team');

      for (const results of [month, all]) {
        expect(sum(results.days.map((day) => day.costUsd))).toBe(
          results.costUsd,
        );
        expect(sum(results.days.map((day) => day.workedMs))).toBe(
          results.workedMs,
        );
        expect(sum(results.days.map((day) => day.runs))).toBe(results.runs);
        for (const { memberId, costUsd } of results.byMember) {
          expect(
            sum(
              results.days.flatMap((day) =>
                day.byMember
                  .filter((part) => part.memberId === memberId)
                  .map((part) => part.costUsd),
              ),
            ),
          ).toBe(costUsd);
        }
      }
      expect(month.costUsd).toBe(66);
      expect([all.runs, all.costUsd, all.turns, all.workedMs]).toEqual([
        full.runs,
        full.costUsd,
        full.turns,
        full.workedMs,
      ]);
      expect([all.previous, all.from, all.to]).toEqual([
        null,
        '2026-10-02',
        '2026-10-30',
      ]);
    });

    it('leaves a day whose replies reported no cost unmeasured, and a quiet one at nothing', async () => {
      await teamRun('r1', 'dev-team', at(28));
      await turn('r1', { occurredAt: at(28), costUsd: null, durationMs: null });

      const { days, costUsd } = await service.results('dev-team', 3);

      expect(costUsd).toBeNull();
      expect(days.map((day) => [day.costUsd, day.workedMs])).toEqual([
        [null, null],
        [0, 0],
        [0, 0],
      ]);
    });

    it('compares with as much of the period before, and with nothing the team is too young for', async () => {
      await teamRun('old', 'dev-team', at(10));
      await turn('old', { occurredAt: at(10), costUsd: 1 });
      await teamRun('early', 'dev-team', at(17));
      await turn('early', { occurredAt: at(17), costUsd: 4 });
      await turn('early', { occurredAt: at(29), costUsd: 6 });
      await teamRun('late-that-day', 'dev-team', at(23, 20));
      await teamRun('now', 'dev-team', at(25));
      await turn('now', { occurredAt: at(25), costUsd: 2 });

      const week = await service.results('dev-team', 7);
      const month = await service.results('dev-team', 30);

      expect(week.previous).toMatchObject({
        runs: 1,
        perChat: { costUsd: 10 },
      });
      expect(week.perChat.costUsd).toBe(2);
      expect(month.previous).toBeNull();
    });

    it('tells a pull request accepted at once from one sent back first', async () => {
      await teamRun('r1', 'dev-team', at(20));
      for (const [prNumber, acceptance, rounds] of [
        [1, 'accepted', 0],
        [2, 'accepted', 0],
        [3, 'accepted', 2],
        [4, 'changes_requested', 1],
        [5, 'not_needed', 0],
        [6, 'not_yet', 0],
      ] as const) {
        await activityDao.upsertRunOutcome({
          ...outcome('r1', prNumber, acceptance, at(21)),
          changesRequestedRounds: rounds,
        });
      }

      const { outcomes, days } = await service.results('dev-team', 11);

      expect(outcomes).toEqual({
        total: 6,
        accepted: 3,
        changesRequested: 1,
        notYet: 1,
        notNeeded: 1,
        sentBackOnce: 2,
        firstTimeShare: 0.5,
      });
      expect(days[1]?.outcomes).toEqual({
        accepted: 3,
        changesRequested: 1,
        notYet: 1,
        notNeeded: 1,
      });
    });

    it('counts how each chat of the period ended, one with no outcome among them', async () => {
      const ledger = new MetricLedgerDao(orm.em.fork());
      for (const [index, kind] of (
        ['success', 'partial', null, 'failed'] as const
      ).entries()) {
        await teamRun(`r${index}`, 'dev-team', at(29));
        if (kind !== null) {
          await ledger.upsertThreadOutcome({
            runId: `r${index}`,
            seq: 1,
            occurredAt: at(30),
            teamSlug: 'dev-team',
            memberId: null,
            kind,
          });
        }
      }

      const results = await service.results('dev-team', 2);

      const ended = { done: 1, partial: 1, failed: 1, abandoned: 0, none: 1 };
      expect(results.endings).toEqual(ended);
      expect(results.days[0]?.endings).toEqual(ended);
    });

    it('counts the calls, stages, tools and commits of the period alone, and an agent’s errors in it', async () => {
      await teamRuns(['r1']);
      await activityDao.markMetricsMeasured('r1');
      const ledger = new MetricLedgerDao(orm.em.fork());
      await call('r1', 1, at(2), false);
      await call('r1', 2, at(25));
      for (const [seq, day] of [
        [10, 2],
        [11, 25],
      ] as const) {
        await ledger.insertStage({
          runId: 'r1',
          seq,
          occurredAt: at(day),
          teamSlug: 'dev-team',
          memberId: null,
          lead: null,
          stageId: 'build',
          action: 'complete',
          enteredAt: null,
          durationMs: day * 1_000,
        });
        await ledger.insertToolCall({
          runId: 'r1',
          seq: seq + 10,
          occurredAt: at(day),
          teamSlug: 'dev-team',
          memberId: 'dev',
          agentKind: 'claude',
          tool: 'Bash',
          mcpServer: null,
          ok: true,
          durationMs: 10,
        });
      }
      await new MemberCommitDao(orm.em.fork()).record(
        [2, 25].map((day) => ({
          runId: 'r1',
          teamSlug: 'dev-team',
          memberId: 'dev',
          sha: String(day).padStart(40, '0'),
          committedAt: at(day),
        })),
      );

      const week = await service.results('dev-team', 7);
      const all = await service.results('dev-team');
      const panel = await service.read('dev-team', 7);

      expect(week.calls).toMatchObject([{ calls: 1, failed: 0 }]);
      expect(week.stages).toMatchObject([{ completed: 1, avgMs: 25_000 }]);
      expect(week.toolCalls).toBe(1);
      expect(week.byMember.find((row) => row.memberId === 'dev')).toMatchObject(
        { commits: 1, measuredRuns: 1, cleanRuns: 1 },
      );
      expect(all.toolCalls).toBe(2);
      expect(all.byMember.find((row) => row.memberId === 'dev')).toMatchObject({
        commits: 2,
        measuredRuns: 1,
        cleanRuns: 0,
      });
      expect(week.countedSince.commits).toBe('2026-10-02');
      expect(panel.metrics.toolCalls).toBe(1);
      expect(
        panel.byMember.find((row) => row.memberId === 'dev'),
      ).toMatchObject({
        commits: 1,
        work: { callsAnswered: 1, callsFailed: 0, toolCalls: 1 },
      });
    });

    it('gives a based team its own share alone, its tools too', async () => {
      await teamRun('base-run', 'dev-team', at(20));
      await turn('base-run', { occurredAt: at(20), costUsd: 1 });
      await activityDao.stampThreadVersion('child-run', at(25), {
        slug: 'dev-team',
        child: 'dev-team-p1',
        version: 'v1',
        inferred: false,
      });
      await turn('child-run', { occurredAt: at(25), costUsd: 4 });
      const ledger = new MetricLedgerDao(orm.em.fork());
      for (const [seq, runId] of ['base-run', 'child-run'].entries()) {
        await ledger.insertToolCall({
          runId,
          seq,
          occurredAt: at(26),
          teamSlug: 'dev-team',
          memberId: 'lead',
          agentKind: 'claude',
          tool: 'Bash',
          mcpServer: null,
          ok: true,
          durationMs: 10,
        });
      }

      expect(await service.results('dev-team-p1')).toMatchObject({
        slug: 'dev-team-p1',
        from: '2026-10-25',
        runs: 1,
        costUsd: 4,
        toolCalls: 1,
      });
      expect(await service.results('dev-team')).toMatchObject({
        runs: 2,
        costUsd: 5,
        toolCalls: 2,
      });
    });

    it('orders the agents by all they ever spent, whatever the period, and draws a long one by weeks from Monday', async () => {
      await teamRun('r1', 'dev-team', at(1, 12, 5));
      await turn('r1', {
        memberId: 'once-dear',
        occurredAt: at(1, 12, 5),
        costUsd: 50,
      });
      await turn('r1', { memberId: 'dev', occurredAt: at(29), costUsd: 5 });

      const week = await service.results('dev-team', 7);
      const all = await service.results('dev-team');

      expect(week.byMember.map((row) => row.memberId)[0]).toBe('dev');
      expect(week.spenders).toEqual(['once-dear', 'dev']);
      expect([week.step, all.step]).toEqual(['day', 'week']);
      expect(all.days.slice(0, 2).map((day) => day.day)).toEqual([
        '2026-06-01',
        '2026-06-08',
      ]);
      expect(all.days.at(-1)).toMatchObject({ day: '2026-10-26', costUsd: 5 });
    });

    it('answers a team with no chats as never run, with no columns', async () => {
      expect(await service.results('nobody', 30)).toMatchObject({
        everRan: false,
        runs: 0,
        costUsd: null,
        days: [],
        byMember: [],
        previous: null,
      });
    });

    it('counts a pull request two chats recorded once, by its newest result, and a send-back in either', async () => {
      await teamRun('r1', 'dev-team', at(10));
      await teamRun('r2', 'dev-team', at(28));
      await activityDao.upsertRunOutcome(
        outcome('r1', 1, 'changes_requested', at(11)),
      );
      await activityDao.upsertRunOutcome({
        ...outcome('r2', 1, 'accepted', at(29)),
        prOwner: 'O',
        changesRequestedRounds: 0,
      });

      const all = await service.results('dev-team');
      const days = Object.fromEntries(
        all.days.map((day) => [day.day, day.outcomes]),
      );

      expect(all.outcomes).toEqual({
        total: 1,
        accepted: 1,
        changesRequested: 0,
        notYet: 0,
        notNeeded: 0,
        sentBackOnce: 1,
        firstTimeShare: 0,
      });
      expect(days['2026-10-11']?.changesRequested).toBe(0);
      expect(days['2026-10-29']?.accepted).toBe(1);
      expect((await service.read('dev-team')).outcomes).toEqual(all.outcomes);
    });

    it('counts a pull request two chats recorded once on Improvements too, as Results does', async () => {
      await teamRun('r1', 'dev-team', at(10));
      await teamRun('r2', 'dev-team', at(28));
      await activityDao.upsertRunOutcome(
        outcome('r1', 1, 'changes_requested', at(11)),
      );
      for (const prNumber of [1, 2, 3]) {
        await activityDao.upsertRunOutcome({
          ...outcome('r2', prNumber, 'accepted', at(29)),
          changesRequestedRounds: 0,
        });
      }

      const { sentBack } = (await service.improvements('dev-team', 11)).now;
      const { outcomes } = await service.results('dev-team', 11);

      expect(sentBack).toMatchObject({ part: 1, whole: 3 });
      expect(sentBack.value).toBeCloseTo(1 - outcomes.firstTimeShare!);
    });

    it('gives a based team its own chats’ figures under what was suggested to its base', async () => {
      await teamRun('base-run', 'dev-team', at(28));
      await activityDao.stampThreadVersion('child-run', at(27), {
        slug: 'dev-team',
        child: 'dev-team-p1',
        version: 'v1',
        inferred: false,
      });
      for (const [prNumber, runId] of ['base-run', 'child-run'].entries()) {
        await activityDao.upsertRunOutcome({
          ...outcome(runId, prNumber + 1, 'accepted', at(28)),
          changesRequestedRounds: 0,
        });
      }
      const waiting = {
        slug: 'dev-team',
        chatRunId: 'analysis',
        chatKind: 'analysis' as const,
        cardSeq: 5,
        filedAt: at(26),
        libraryVersion: 'v1',
        itemId: 'W-1',
        target: 'team',
        territory: 'process',
        kind: 'instructions',
        location: 'reviewer',
        title: 'Review the diff once',
        change: 'x',
        rootCause: 'y',
        minutesSaved: 5,
        costSavedUsd: null,
        expectedOutcome: null,
        confidence: 3,
        risk: 'low',
      };
      const recommendations = new TeamRecommendationDao(orm.em.fork());
      await recommendations.file([
        waiting,
        { ...waiting, chatRunId: 'older', itemId: 'W-9', filedAt: at(20) },
      ]);
      await recommendations.markSelected('older', 5, ['W-9'], at(20));
      await recommendations.markOutcome(
        'older',
        5,
        { itemId: 'W-9', outcome: 'applied', note: null },
        { seq: 9, at: at(20) },
      );
      teamAnalyses.set('dev-team', [
        {
          id: 'analysis',
          createdAt: at(26),
          status: 'completed',
          archivedAt: null,
          analysisRuns: null,
        },
      ]);

      const child = await service.improvements('dev-team-p1');

      expect(child).toMatchObject({
        base: { slug: 'dev-team', name: 'Dev Team' },
        analysis: { state: 'waiting', runId: 'analysis' },
        suggestions: [{ itemId: 'W-1', title: 'Review the diff once' }],
        since: { chats: 1 },
        applied: [{ day: '2026-10-20', after: { chats: 1 } }],
      });
      expect(child.now.sentBack.whole).toBe(1);
      expect(await service.figures('dev-team-p1')).toMatchObject({
        runs: 1,
        waitingSuggestions: 1,
      });
      expect(await service.improvements('dev-team')).toMatchObject({
        base: null,
        now: { sentBack: { whole: 2 } },
        since: { chats: 2 },
      });

      const waitingBeside = async (started: Date) => {
        const chatRunId = `gone-${started.getTime()}`;
        await activityDao.insertThreadOnce(chatRunId, started);
        await recommendations.file([
          { ...waiting, chatRunId, filedAt: at(29) },
        ]);
        return (await service.figures('dev-team')).waitingSuggestions;
      };
      expect(await waitingBeside(at(25))).toBe(1);
      expect(await waitingBeside(at(27))).toBe(0);
    });

    it('says a period is active when only an old chat’s tool finished in it, and quiet when nothing did', async () => {
      await teamRun('old', 'dev-team', at(2));
      await new MetricLedgerDao(orm.em.fork()).insertToolCall({
        runId: 'old',
        seq: 1,
        occurredAt: at(30),
        teamSlug: 'dev-team',
        memberId: 'dev',
        agentKind: 'claude',
        tool: 'Bash',
        mcpServer: null,
        ok: true,
        durationMs: 10,
      });

      expect(await service.results('dev-team', 1)).toMatchObject({
        active: true,
        runs: 0,
        turns: 0,
        toolCalls: 1,
      });
      vi.setSystemTime(at(31, 9));
      expect((await service.results('dev-team', 1)).active).toBe(false);
    });

    it('counts a bill the account dates by its day from that day’s morning on, in the total, the column and the share alike', async () => {
      vi.setSystemTime(at(30, 9));
      await teamRun('r1', 'dev-team', at(30, 8));
      await turn('r1', {
        seq: POLLED_SPEND_SEQ,
        memberId: 'cursor',
        agentKind: 'cursor-agent',
        occurredAt: at(30, 12),
        costUsd: 7,
        durationMs: null,
      });

      for (const days of [1, 30, undefined]) {
        const results = await service.results('dev-team', days);
        expect(results.costUsd).toBe(7);
        expect(results.perChat.costUsd).toBe(7);
        expect(results.days.at(-1)).toMatchObject({
          day: '2026-10-30',
          costUsd: 7,
          byMember: [{ memberId: 'cursor', costUsd: 7 }],
        });
        expect(results.byMember).toMatchObject([
          { memberId: 'cursor', costUsd: 7 },
        ]);
      }
      expect((await service.read('dev-team', 1)).costUsd).toBe(7);
    });

    it('says since when tool calls are held, the older ones deleted from the journal', async () => {
      await teamRun('old', 'dev-team', at(1));
      await new MetricLedgerDao(orm.em.fork()).insertToolCall({
        runId: 'old',
        seq: 1,
        occurredAt: at(20),
        teamSlug: 'dev-team',
        memberId: 'dev',
        agentKind: 'claude',
        tool: 'Bash',
        mcpServer: null,
        ok: true,
        durationMs: 10,
      });

      expect(await service.results('dev-team')).toMatchObject({
        toolCalls: 1,
        from: '2026-10-01',
        countedSince: { toolCalls: '2026-10-20' },
      });
    });

    it('keeps the day pull requests began to be counted when the only one gets a newer result', async () => {
      vi.setSystemTime(at(12));
      await teamRun('r1', 'dev-team', at(10));
      await activityDao.upsertRunOutcome(outcome('r1', 1, 'not_yet', at(12)));
      vi.setSystemTime(NOW);
      await activityDao.upsertRunOutcome({
        ...outcome('r1', 1, 'accepted', at(29)),
        sourceSeq: 9,
      });

      const { countedSince } = await service.results('dev-team');

      expect(countedSince.pullRequests).toBe('2026-10-12');
    });

    it('keeps an agent’s last score in a period it did nothing in', async () => {
      await teamRun('r1', 'dev-team', at(2));
      await turn('r1', { memberId: 'qa', occurredAt: at(2) });
      await turn('r1', { memberId: 'dev', occurredAt: at(29) });
      await insertAll(MemberAssessmentRecord, [
        Object.assign(new MemberAssessmentRecord(), {
          slug: 'dev-team',
          chatRunId: 'analysis',
          chatKind: 'analysis' as const,
          cardSeq: 1,
          filedAt: at(3),
          runs: 1,
          runIds: '["r1"]',
          memberId: 'qa',
          usefulness: 4,
          quality: 4,
          verdict: 'keep' as const,
          summary: 'Careful',
          evidence: '[]',
          items: '[]',
          judgeAgent: 'codex' as const,
        }),
      ]);

      const week = await service.results('dev-team', 7);

      expect(week.byMember.map((row) => row.memberId)).toEqual(['dev']);
      expect(week.scores).toEqual([
        {
          memberId: 'qa',
          quality: 4,
          filedAt: iso(at(3)),
          summary: 'Careful',
        },
      ]);
    });

    describe('a completion reopened in another period', () => {
      beforeEach(async () => {
        await new TeamVersionDao(orm.em.fork()).register(
          'dev-team',
          'v1',
          canonicalGraphJson(
            canonicalGraphOf(
              teamOf([member('dev')], {
                stages: [
                  {
                    id: 'build',
                    title: 'Build',
                    goal: 'Built',
                    responsible: ['dev'],
                  },
                ],
              }),
            ),
          ),
          at(1),
        );
        await teamRun('r1', 'dev-team', at(28));
        await activityDao.markMetricsMeasured('r1');
        const ledger = new MetricLedgerDao(orm.em.fork());
        for (const [seq, action, when] of [
          [1, 'complete', at(29)],
          [2, 'reopen', at(29, 13)],
          [3, 'complete', at(29, 14)],
          [4, 'reopen', at(30, 9)],
          [5, 'complete', at(30, 10)],
        ] as const) {
          await ledger.insertStage({
            runId: 'r1',
            seq,
            occurredAt: when,
            teamSlug: 'dev-team',
            memberId: null,
            lead: null,
            stageId: 'build',
            action,
            enteredAt: null,
            durationMs: null,
          });
        }
      });

      it('is a share of the completions of the period, whenever they were undone', async () => {
        const shares = await Promise.all(
          [1, 2].map(async (days) => {
            const results = await service.results('dev-team', days);
            return [
              results.stages[0]?.completed,
              results.stages[0]?.reopenedShare,
            ];
          }),
        );
        expect(shares).toEqual([
          [1, 0],
          [3, 2 / 3],
        ]);
      });

      it('is the same share on Improvements', async () => {
        const { now } = await service.improvements('dev-team', 2);
        expect(now.reopened).toMatchObject({
          part: 2,
          whole: 3,
          value: (await service.results('dev-team', 2)).stages[0]
            ?.reopenedShare,
        });
      });

      it('is counted the same way for the agent responsible', async () => {
        const workOf = async (days: number) =>
          (await service.read('dev-team', days)).byMember.find(
            (row) => row.memberId === 'dev',
          )?.work;
        expect(await workOf(1)).toMatchObject({
          stagesCompleted: 1,
          completionsReopened: 0,
        });
        expect(await workOf(2)).toMatchObject({
          stagesCompleted: 3,
          completionsReopened: 2,
        });
      });
    });

    it('agrees on No errors with the full read where an agent has a finished tool and no reply yet', async () => {
      const ledger = new MetricLedgerDao(orm.em.fork());
      await teamRun('failed', 'dev-team', at(29));
      await teamRun('working', 'dev-team', at(29));
      await activityDao.markMetricsMeasured('failed');
      await activityDao.markMetricsMeasured('working');
      await call('failed', 1, at(29), false);
      await ledger.insertToolCall({
        runId: 'working',
        seq: 2,
        occurredAt: at(30),
        teamSlug: 'dev-team',
        memberId: 'dev',
        agentKind: 'claude',
        tool: 'Bash',
        mcpServer: null,
        ok: true,
        durationMs: 10,
      });

      const light = await service.results('dev-team', 7);
      const full = await service.read('dev-team', 7);

      const measured = { measuredRuns: 1, cleanRuns: 0 };
      expect(
        light.byMember.find((row) => row.memberId === 'dev'),
      ).toMatchObject(measured);
      expect(
        full.byMember.find((row) => row.memberId === 'dev')?.work,
      ).toMatchObject({ ...measured, toolCalls: 1 });
    });

    it('counts every chat of a long history, not a batch of them', async () => {
      const runIds = Array.from(
        { length: ID_BATCH + 10 },
        (_, i) => `run-${i}`,
      );
      await teamRuns(runIds);
      await turns(runIds.map((runId) => [runId, { costUsd: 1 }] as const));

      const all = await service.results('dev-team');

      expect([all.runs, all.costUsd]).toEqual([runIds.length, runIds.length]);
      expect(sum(all.days.map((day) => day.costUsd))).toBe(runIds.length);
    });
  });

  describe('population', () => {
    it('counts every run the team has, one whose chat is gone and one outside any sample included', async () => {
      await teamRun('old-run', 'dev-team', new Date(2025, 0, 1));
      await turn('old-run', { costUsd: 6, durationMs: 3000 });
      await teamRun('dev-1');
      await turn('dev-1', { costUsd: 2, durationMs: 500 });
      await teamRun('quiet');
      await teamRun('ops-1', 'ops-team');
      await turn('ops-1', { costUsd: 50 });

      expect(await service.population('dev-team')).toEqual({
        runs: 3,
        perRun: {
          costUsd: 4,
          pricedRuns: 2,
          workedMs: 1750,
          timedRuns: 2,
          turns: 0.7,
        },
      });
    });

    it('answers each run its own cost from the rows the population sums, none for a run with no cost', async () => {
      await teamRun('dev-1');
      await turn('dev-1', { costUsd: 2 });
      await turn('dev-1', { costUsd: 3 });
      await teamRun('quiet');

      const totals = await service.totalsOf(['dev-1', 'quiet']);

      expect(totals.get('dev-1')?.costUsd).toBe(5);
      expect(totals.get('quiet')?.costUsd ?? null).toBeNull();
    });
  });
});
