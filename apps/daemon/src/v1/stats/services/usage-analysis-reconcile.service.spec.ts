import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import type { Run } from '../../runs/entity/run.entity';
import { metricLedgerDb } from '../__tests__/metric-ledger-db';
import { UsageCounterBackfill } from '../entity/usage-counter-backfill.entity';
import { USAGE_JOURNAL_PASSES } from '../stats.types';
import { emptyDelta } from '../utils/usage-counter-delta';
import { UsageAnalysisReconcileService } from './usage-analysis-reconcile.service';

type Db = Awaited<ReturnType<typeof metricLedgerDb>>;

const PASS = USAGE_JOURNAL_PASSES.analysisRuns;
const KNOWN_AT = Date.parse('2026-12-03T11:26:02.178Z');
const CUTOFF = Date.parse('2026-12-19T09:00:00.000Z');

describe('UsageAnalysisReconcileService (through the ledger harness)', () => {
  let db: Db;
  let service: UsageAnalysisReconcileService;

  const serviceOver = async (): Promise<UsageAnalysisReconcileService> => {
    const made = new UsageAnalysisReconcileService(
      db.em,
      db.counterDao,
      db.runDao,
      db.counters,
    );
    await made.onModuleInit();
    return made;
  };

  const analysis = (
    id: string,
    day: string,
    extra: Partial<Run> = {},
  ): Promise<void> =>
    db.seedRun(id, {
      createdAt: new Date(`2026-12-${day}T10:00:00.000Z`),
      agentKind: 'claude',
      projectId: 'p1',
      analysisSourceRunId: `source-of-${id}`,
      ...extra,
    });

  const capability = async (subject: string) => {
    await db.counters.flush();
    return (await db.counterDao.rows()).filter(
      (row) => row.subjectKind === 'capability' && row.subject === subject,
    );
  };

  const startedLive = (runId: string): Promise<void> =>
    db.observer.observeRunCreated({
      runId,
      createdAt: new Date().toISOString(),
    });

  beforeEach(async () => {
    db = await metricLedgerDb();
    await db.counterDao.registerSubjects(
      ['thread_analysis', 'team_analysis'].map((subject) => ({
        subjectKind: 'capability' as const,
        subject,
        source: '',
      })),
      KNOWN_AT,
    );
    await db.counterDao.ensureBackfill(PASS, CUTOFF);
    service = await serviceOver();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  it('counts the analyses a build before the fix left at zero, and one it counted already only once', async () => {
    await analysis('analysis-a', '05');
    await analysis('analysis-b', '08');
    await startedLive('analysis-a');

    await service.reconcile();

    expect(await capability('thread_analysis')).toMatchObject([
      {
        agentKind: 'claude',
        projectId: 'p1',
        origin: 'direct',
        calls: 2,
        errors: 0,
        firstAt: Date.parse('2026-12-05T10:00:00.000Z'),
      },
    ]);
    expect(service.done).toBe(true);
  });

  it('adds nothing on a repeat, whether or not its marker survived', async () => {
    await analysis('analysis-a', '05');
    await analysis('analysis-b', '08');
    await service.reconcile();

    await analysis('analysis-c', '10');
    await service.reconcile();
    await (await serviceOver()).reconcile();
    expect((await capability('thread_analysis'))[0]?.calls).toBe(2);

    await db.em.fork().nativeDelete(UsageCounterBackfill, { source: PASS });
    await db.counterDao.ensureBackfill(PASS, CUTOFF);
    await (await serviceOver()).reconcile();
    expect((await capability('thread_analysis'))[0]?.calls).toBe(3);
  });

  it('leaves out a run from before the capability was known and every run that is no thread or team analysis', async () => {
    await analysis('analysis-old', '02');
    await analysis('analysis-in', '06');
    await analysis('lessons', '06', { analysisPurpose: 'lessons' });
    await analysis('lessons-check', '06', { analysisPurpose: 'lessons_check' });
    await analysis('team-analysis', '06', {
      analysisSourceRunId: null,
      analysisTeamSlug: 'dev-team',
    });
    await analysis('system-analysis', '06', {
      analysisSourceRunId: null,
      analysisPurpose: 'system',
    });
    await analysis('plain-chat', '06', { analysisSourceRunId: null });

    await service.reconcile();

    expect(await capability('thread_analysis')).toMatchObject([{ calls: 1 }]);
    expect(await capability('team_analysis')).toMatchObject([{ calls: 1 }]);
    for (const other of [
      'system_analysis',
      'lessons_reflection',
      'lessons_check',
    ]) {
      expect(await capability(other)).toEqual([]);
    }
  });

  it('counts two analyses an earlier build missed beside one this build counted live after its cutoff, three in all, and stays at three', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(CUTOFF + 2 * 60 * 60_000);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    await analysis('missed-a', '05');
    await analysis('missed-b', '08');
    await db.seedRun('live-after-cutoff', {
      createdAt: new Date(CUTOFF + 60 * 60_000),
      agentKind: 'claude',
      projectId: 'p1',
      analysisSourceRunId: 'source-of-live',
    });
    await startedLive('live-after-cutoff');

    await service.reconcile();
    expect((await capability('thread_analysis'))[0]?.calls).toBe(3);

    await db.em.fork().nativeDelete(UsageCounterBackfill, { source: PASS });
    await db.counterDao.ensureBackfill(PASS, CUTOFF);
    await (await serviceOver()).reconcile();
    expect((await capability('thread_analysis'))[0]?.calls).toBe(3);
  });

  it('counts the team analyses an earlier build left at zero beside one counted live, and adds nothing on a repeat', async () => {
    const team = { analysisSourceRunId: null, analysisTeamSlug: 'dev-team' };
    await analysis('team-missed-a', '05', team);
    await analysis('team-missed-b', '07', team);
    await analysis('team-live', '09', team);
    await startedLive('team-live');

    await service.reconcile();
    expect(await capability('team_analysis')).toMatchObject([
      {
        agentKind: 'claude',
        projectId: 'p1',
        calls: 3,
        firstAt: Date.parse('2026-12-05T10:00:00.000Z'),
      },
    ]);

    await db.em.fork().nativeDelete(UsageCounterBackfill, { source: PASS });
    await db.counterDao.ensureBackfill(PASS, CUTOFF);
    await (await serviceOver()).reconcile();
    expect((await capability('team_analysis'))[0]?.calls).toBe(3);
  });

  it('keeps a row for each agent and project, and raises each by what it lacks', async () => {
    await analysis('claude-1', '05');
    await analysis('claude-2', '06');
    await analysis('claude-3', '07');
    await analysis('codex-1', '08', { agentKind: 'codex', projectId: null });
    await startedLive('claude-3');

    await service.reconcile();

    expect(
      (await capability('thread_analysis')).map((row) => [
        row.agentKind,
        row.projectId,
        row.calls,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['claude', 'p1', 3],
        ['codex', '', 1],
      ]),
    );
  });

  it('never lowers a counter that holds more than the analyses still stored', async () => {
    await analysis('analysis-a', '05');
    await db.counterDao.add([
      {
        subjectKind: 'capability',
        subject: 'thread_analysis',
        source: '',
        agentKind: 'claude',
        origin: 'direct',
        projectId: 'p1',
        ...emptyDelta(),
        calls: 5,
        firstAt: 1,
        lastAt: 2,
      },
    ]);

    await service.reconcile();

    expect(await capability('thread_analysis')).toMatchObject([{ calls: 5 }]);
  });

  it('does not count again the lessons runs and team analyses a build already counted', async () => {
    await analysis('analysis-a', '05');
    await analysis('lessons', '06', { analysisPurpose: 'lessons' });
    await analysis('team-analysis', '06', {
      analysisSourceRunId: null,
      analysisTeamSlug: 'dev-team',
    });
    await db.counterDao.add(
      ['team_analysis', 'lessons_reflection'].map((subject) => ({
        subjectKind: 'capability' as const,
        subject,
        source: '',
        agentKind: 'claude',
        origin: 'direct' as const,
        projectId: 'p1',
        ...emptyDelta(),
        calls: 1,
      })),
    );

    await service.reconcile();

    expect(await capability('team_analysis')).toMatchObject([{ calls: 1 }]);
    expect(await capability('lessons_reflection')).toMatchObject([
      { calls: 1 },
    ]);
    expect(await capability('thread_analysis')).toMatchObject([{ calls: 1 }]);
  });

  it('waits while either capability is not known, and files the runs once both are', async () => {
    const fresh = await metricLedgerDb();
    try {
      const waiting = new UsageAnalysisReconcileService(
        fresh.em,
        fresh.counterDao,
        fresh.runDao,
        fresh.counters,
      );
      await fresh.counterDao.ensureBackfill(PASS, CUTOFF);
      await waiting.onModuleInit();
      await fresh.seedRun('analysis-a', {
        createdAt: new Date('2026-12-05T10:00:00.000Z'),
        analysisSourceRunId: 'source-of-a',
      });

      await waiting.reconcile();
      expect(waiting.done).toBe(false);
      expect(await fresh.counterDao.rows()).toEqual([]);

      await fresh.counterDao.registerSubjects(
        [{ subjectKind: 'capability', subject: 'thread_analysis', source: '' }],
        KNOWN_AT,
      );
      await waiting.reconcile();
      expect(waiting.done).toBe(false);

      await fresh.counterDao.registerSubjects(
        [{ subjectKind: 'capability', subject: 'team_analysis', source: '' }],
        KNOWN_AT,
      );
      await waiting.reconcile();
      expect(waiting.done).toBe(true);
      expect(await fresh.counterDao.rows()).toMatchObject([{ calls: 1 }]);
    } finally {
      await fresh.orm.close(true);
    }
  });

  it('retries on the next launch when the read fails, and never throws', async () => {
    await analysis('analysis-a', '05');
    const read = vi
      .spyOn(db.runDao, 'analysisUsageFacts')
      .mockRejectedValueOnce(new Error('database is locked'));

    await expect(service.runQuietly()).resolves.toBeUndefined();
    expect(service.done).toBe(false);
    expect(await capability('thread_analysis')).toEqual([]);

    await service.runQuietly();
    expect(read).toHaveBeenCalledTimes(2);
    expect(service.done).toBe(true);
    expect(await capability('thread_analysis')).toMatchObject([{ calls: 1 }]);
  });
});
