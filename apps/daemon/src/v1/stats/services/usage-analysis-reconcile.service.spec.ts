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

function settleFor(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function busy(): Error {
  return Object.assign(new Error('SQLITE_BUSY: database is locked'), {
    code: 'SQLITE_BUSY',
  });
}

describe('UsageAnalysisReconcileService (through the ledger harness)', () => {
  let db: Db;
  let service: UsageAnalysisReconcileService;

  const nextBoot = async (): Promise<UsageAnalysisReconcileService> => {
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

  const calls = async (subject: string): Promise<number> =>
    (await capability(subject)).reduce((sum, row) => sum + row.calls, 0);

  const startedLive = (runId: string): Promise<void> =>
    db.observer.observeRunCreated({
      runId,
      createdAt: new Date().toISOString(),
    });

  /** A thread analysis started now, as the app starts one: the row, then the bus event. */
  const startAnalysis = async (id: string): Promise<void> => {
    await db.seedRun(id, {
      createdAt: new Date(),
      agentKind: 'claude',
      projectId: 'p1',
      analysisSourceRunId: `source-of-${id}`,
    });
    await startedLive(id);
  };

  beforeEach(async () => {
    db = await metricLedgerDb({ analysisPass: 'pending' });
    await db.counterDao.registerSubjects(
      ['thread_analysis', 'team_analysis'].map((subject) => ({
        subjectKind: 'capability' as const,
        subject,
        source: '',
      })),
      KNOWN_AT,
    );
    service = db.reconcile;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.orm.close(true);
  });

  it('counts the analyses a build before the fix left at zero, and one started before the pass only once', async () => {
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

  it('defers every live start until the pass is done, then counts live again', async () => {
    await analysis('missed', '05');
    await startAnalysis('before-pass');
    expect(await calls('thread_analysis')).toBe(0);

    await service.reconcile();
    expect(await calls('thread_analysis')).toBe(2);

    await startAnalysis('after-pass');
    expect(await calls('thread_analysis')).toBe(3);
  });

  it('adds nothing on a repeat, whether or not its marker survived', async () => {
    await analysis('analysis-a', '05');
    await analysis('analysis-b', '08');
    await service.reconcile();

    await analysis('analysis-c', '10');
    await service.reconcile();
    await (await nextBoot()).reconcile();
    expect(await calls('thread_analysis')).toBe(2);

    await db.em.fork().nativeDelete(UsageCounterBackfill, { source: PASS });
    await db.counterDao.ensureBackfill(PASS, CUTOFF);
    await (await nextBoot()).reconcile();
    expect(await calls('thread_analysis')).toBe(3);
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

  it('counts two analyses an earlier build missed beside one started live after the cutoff, three in all, and stays at three', async () => {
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
    expect(await calls('thread_analysis')).toBe(3);

    await db.em.fork().nativeDelete(UsageCounterBackfill, { source: PASS });
    await db.counterDao.ensureBackfill(PASS, CUTOFF);
    await (await nextBoot()).reconcile();
    expect(await calls('thread_analysis')).toBe(3);
  });

  it('counts the team analyses an earlier build left at zero beside one started live, and adds nothing on a repeat', async () => {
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
    await (await nextBoot()).reconcile();
    expect(await calls('team_analysis')).toBe(3);
  });

  it('counts a start written while the pass reads the analyses exactly once', async () => {
    await analysis('missed-a', '05');
    await analysis('missed-b', '08');
    const read = db.runDao.analysisUsageFacts.bind(db.runDao);
    let concurrent: Promise<void> = Promise.resolve();
    vi.spyOn(db.runDao, 'analysisUsageFacts').mockImplementationOnce(
      async (from, before, em) => {
        const facts = await read(from, before, em);
        concurrent = (async () => {
          await startAnalysis('live-during');
          await db.counters.flush();
        })();
        await Promise.race([concurrent, settleFor(200)]);
        return facts;
      },
    );

    await service.reconcile();
    await concurrent;

    expect(service.done).toBe(true);
    expect(await calls('thread_analysis')).toBe(3);
  });

  it('leaves the pass not done and writes nothing when the counters are busy, and the next pass ends at the stored analyses', async () => {
    await analysis('missed-a', '05');
    await analysis('missed-b', '08');
    await startAnalysis('live-before');
    vi.spyOn(db.counterDao, 'add').mockRejectedValueOnce(busy());

    await service.runQuietly();
    expect(service.done).toBe(false);
    expect(await calls('thread_analysis')).toBe(0);

    await startAnalysis('live-after-failure');
    await service.reconcile();
    expect(await calls('thread_analysis')).toBe(4);
    await (await nextBoot()).reconcile();
    expect(await calls('thread_analysis')).toBe(4);
  });

  it('rolls the shortfall back when the done mark cannot be written', async () => {
    await analysis('missed-a', '05');
    await analysis('missed-b', '08');
    vi.spyOn(db.counterDao, 'finishBackfill').mockRejectedValueOnce(busy());

    await service.runQuietly();
    expect(service.done).toBe(false);
    expect(await calls('thread_analysis')).toBe(0);

    await (await nextBoot()).reconcile();
    expect(await calls('thread_analysis')).toBe(2);
  });

  it('keeps a deferred start for its own flush when the counter write after the pass is busy', async () => {
    await analysis('missed', '05');
    await service.reconcile();
    await startAnalysis('after-pass');
    vi.spyOn(db.counterDao, 'add').mockRejectedValueOnce(busy());

    await db.counters.flush();
    expect(db.counters.pendingCount).toBe(1);
    expect(await calls('thread_analysis')).toBe(2);
  });

  describe('converges on the stored analyses from any order of starts, failures and repeats', () => {
    const moments = ['before', 'during', 'after'] as const;
    const failures = ['none', 'counters', 'done-mark'] as const;
    const repeats = ['same-boot', 'next-boot'] as const;
    const cases = moments.flatMap((moment) =>
      failures.flatMap((failure) =>
        repeats.map((repeat) => [moment, failure, repeat] as const),
      ),
    );

    it.each(cases)(
      'a live start %s the pass, a %s failure, repeated on the %s',
      async (moment, failure, repeat) => {
        await analysis('missed-a', '05');
        await analysis('missed-b', '08');
        await analysis('team-missed', '06', {
          analysisSourceRunId: null,
          analysisTeamSlug: 'dev-team',
        });
        if (moment === 'before') {
          await startAnalysis('live');
        }
        const read = db.runDao.analysisUsageFacts.bind(db.runDao);
        let concurrent: Promise<void> = Promise.resolve();
        if (moment === 'during') {
          vi.spyOn(db.runDao, 'analysisUsageFacts').mockImplementationOnce(
            async (from, before, em) => {
              const facts = await read(from, before, em);
              concurrent = (async () => {
                await startAnalysis('live');
                await db.counters.flush();
              })();
              await Promise.race([concurrent, settleFor(200)]);
              return facts;
            },
          );
        }
        if (failure === 'counters') {
          vi.spyOn(db.counterDao, 'add').mockRejectedValueOnce(busy());
        }
        if (failure === 'done-mark') {
          vi.spyOn(db.counterDao, 'finishBackfill').mockRejectedValueOnce(
            busy(),
          );
        }

        await service.runQuietly();
        await concurrent;
        if (moment === 'after') {
          await startAnalysis('live');
        }
        await (repeat === 'same-boot' ? service : await nextBoot()).reconcile();
        await db.counters.flush();
        await (await nextBoot()).reconcile();

        expect(await calls('thread_analysis')).toBe(3);
        expect(await calls('team_analysis')).toBe(1);
      },
    );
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
    const fresh = await metricLedgerDb({ analysisPass: 'pending' });
    try {
      const waiting = fresh.reconcile;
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
