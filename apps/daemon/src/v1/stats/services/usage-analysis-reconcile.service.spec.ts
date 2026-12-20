import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Run } from '../../runs/entity/run.entity';
import { metricLedgerDb } from '../__tests__/metric-ledger-db';
import { emptyDelta } from '../utils/usage-counter-delta';
import { UsageAnalysisReconcileService } from './usage-analysis-reconcile.service';
import { UsageCounterService } from './usage-counter.service';
import { UsageObserverService } from './usage-observer.service';

type Db = Awaited<ReturnType<typeof metricLedgerDb>>;

const KNOWN_AT = Date.parse('2026-12-03T11:26:02.178Z');

function busy(): Error {
  return Object.assign(new Error('SQLITE_BUSY: database is locked'), {
    code: 'SQLITE_BUSY',
  });
}

/** What one launch of the daemon holds: its own counter buffer, pass and observer. */
interface Launch {
  counters: UsageCounterService;
  reconcile: UsageAnalysisReconcileService;
  observer: UsageObserverService;
}

describe('UsageAnalysisReconcileService (through the ledger harness)', () => {
  let db: Db;

  const launch = (): Launch => {
    const counters = new UsageCounterService(db.counterDao);
    const reconcile = new UsageAnalysisReconcileService(
      db.em,
      db.counterDao,
      db.runDao,
      counters,
    );
    const observer = new UsageObserverService(
      db.em,
      db.bus,
      db.adapters,
      db.facts,
      counters,
      db.registry,
      reconcile,
    );
    return { counters, reconcile, observer };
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

  /** A thread analysis started now in `app`: the row, then the event its observer counts from. */
  const startAnalysis = async (app: Launch, id: string): Promise<void> => {
    await db.seedRun(id, {
      createdAt: new Date(),
      agentKind: 'claude',
      projectId: 'p1',
      analysisSourceRunId: `source-of-${id}`,
    });
    await app.observer.observeRunCreated({
      runId: id,
      createdAt: new Date().toISOString(),
    });
  };

  /** The counter rows on disk: what a launch killed now would leave behind. */
  const written = async (subject: string) =>
    (await db.counterDao.rows()).filter(
      (row) => row.subjectKind === 'capability' && row.subject === subject,
    );

  const writtenCalls = async (subject: string): Promise<number> =>
    (await written(subject)).reduce((sum, row) => sum + row.calls, 0);

  const flushed = async (app: Launch, subject: string): Promise<number> => {
    await app.counters.flush();
    return writtenCalls(subject);
  };

  const knowBoth = () =>
    db.counterDao.registerSubjects(
      ['thread_analysis', 'team_analysis'].map((subject) => ({
        subjectKind: 'capability' as const,
        subject,
        source: '',
      })),
      KNOWN_AT,
    );

  beforeEach(async () => {
    db = await metricLedgerDb({ analysisPass: 'pending' });
    await knowBoth();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.orm.close(true);
  });

  it('counts the analyses a build before the fix left at zero, and one started before the pass only once', async () => {
    const app = launch();
    await analysis('analysis-a', '05');
    await analysis('analysis-b', '08');
    await app.observer.observeRunCreated({
      runId: 'analysis-a',
      createdAt: new Date().toISOString(),
    });

    await app.reconcile.reconcile();

    expect(await flushed(app, 'thread_analysis')).toBe(2);
    expect(await written('thread_analysis')).toMatchObject([
      {
        agentKind: 'claude',
        projectId: 'p1',
        origin: 'direct',
        calls: 2,
        errors: 0,
        firstAt: Date.parse('2026-12-05T10:00:00.000Z'),
      },
    ]);
    expect(app.reconcile.done).toBe(true);
  });

  it('defers every live start until the pass commits, then counts live again', async () => {
    const app = launch();
    await analysis('missed', '05');
    await startAnalysis(app, 'before-pass');
    expect(await flushed(app, 'thread_analysis')).toBe(0);

    await app.reconcile.reconcile();
    expect(await flushed(app, 'thread_analysis')).toBe(2);

    await startAnalysis(app, 'after-pass');
    expect(await flushed(app, 'thread_analysis')).toBe(3);
  });

  it('runs on every start and adds nothing once the counter holds the stored analyses', async () => {
    await analysis('analysis-a', '05');
    await analysis('analysis-b', '08');
    const first = launch();
    await first.reconcile.reconcile();
    expect(await flushed(first, 'thread_analysis')).toBe(2);

    const second = launch();
    await second.reconcile.reconcile();
    await second.reconcile.reconcile();
    expect(await flushed(second, 'thread_analysis')).toBe(2);

    await analysis('analysis-c', '10');
    const third = launch();
    await third.reconcile.reconcile();
    expect(await flushed(third, 'thread_analysis')).toBe(3);
  });

  it('leaves out a run from before the capability was known and every run that is no thread or team analysis', async () => {
    const app = launch();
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

    await app.reconcile.reconcile();
    await app.counters.flush();

    expect(await writtenCalls('thread_analysis')).toBe(1);
    expect(await writtenCalls('team_analysis')).toBe(1);
    for (const other of [
      'system_analysis',
      'lessons_reflection',
      'lessons_check',
    ]) {
      expect(await written(other)).toEqual([]);
    }
  });

  it('counts the team analyses an earlier build left at zero beside one started live', async () => {
    const app = launch();
    const team = { analysisSourceRunId: null, analysisTeamSlug: 'dev-team' };
    await analysis('team-missed-a', '05', team);
    await analysis('team-missed-b', '07', team);
    await analysis('team-live', '09', team);
    await app.observer.observeRunCreated({
      runId: 'team-live',
      createdAt: new Date().toISOString(),
    });

    await app.reconcile.reconcile();
    await app.counters.flush();

    expect(await written('team_analysis')).toMatchObject([
      {
        agentKind: 'claude',
        projectId: 'p1',
        calls: 3,
        firstAt: Date.parse('2026-12-05T10:00:00.000Z'),
      },
    ]);
  });

  it('keeps a row for each agent and project, and raises each by what it lacks', async () => {
    const app = launch();
    await analysis('claude-1', '05');
    await analysis('claude-2', '06');
    await analysis('claude-3', '07');
    await analysis('codex-1', '08', { agentKind: 'codex', projectId: null });

    await app.reconcile.reconcile();
    await app.counters.flush();

    expect(
      (await written('thread_analysis')).map((row) => [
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
    const app = launch();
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

    await app.reconcile.reconcile();

    expect(await writtenCalls('thread_analysis')).toBe(5);
  });

  it('does not count again the lessons runs and team analyses a build already counted', async () => {
    const app = launch();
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

    await app.reconcile.reconcile();

    expect(await writtenCalls('team_analysis')).toBe(1);
    expect(await writtenCalls('lessons_reflection')).toBe(1);
    expect(await writtenCalls('thread_analysis')).toBe(1);
  });

  it('checks only the capabilities it knows, and the next start checks the rest', async () => {
    const fresh = await metricLedgerDb({ analysisPass: 'pending' });
    try {
      await fresh.counterDao.registerSubjects(
        [{ subjectKind: 'capability', subject: 'thread_analysis', source: '' }],
        KNOWN_AT,
      );
      await fresh.seedRun('thread', {
        createdAt: new Date('2026-12-05T10:00:00.000Z'),
        agentKind: 'claude',
        analysisSourceRunId: 'source-of-thread',
      });
      await fresh.seedRun('team', {
        createdAt: new Date('2026-12-05T10:00:00.000Z'),
        agentKind: 'claude',
        analysisTeamSlug: 'dev-team',
      });
      const count = async (subject: string) =>
        (await fresh.counterDao.rows())
          .filter((row) => row.subject === subject)
          .reduce((sum, row) => sum + row.calls, 0);

      await fresh.reconcile.reconcile();
      expect(fresh.reconcile.done).toBe(true);
      expect([
        await count('thread_analysis'),
        await count('team_analysis'),
      ]).toEqual([1, 0]);

      await fresh.counterDao.registerSubjects(
        [{ subjectKind: 'capability', subject: 'team_analysis', source: '' }],
        KNOWN_AT,
      );
      const next = new UsageAnalysisReconcileService(
        fresh.em,
        fresh.counterDao,
        fresh.runDao,
        fresh.counters,
      );
      await next.reconcile();
      expect([
        await count('thread_analysis'),
        await count('team_analysis'),
      ]).toEqual([1, 1]);
    } finally {
      await fresh.orm.close(true);
    }
  });

  it('retries when the read fails, and never throws', async () => {
    const app = launch();
    await analysis('analysis-a', '05');
    const read = vi
      .spyOn(db.runDao, 'analysisUsageFacts')
      .mockRejectedValueOnce(new Error('database is locked'));

    await expect(app.reconcile.runQuietly()).resolves.toBeUndefined();
    expect(app.reconcile.done).toBe(false);
    expect(await writtenCalls('thread_analysis')).toBe(0);

    await app.reconcile.runQuietly();
    expect(read).toHaveBeenCalledTimes(2);
    expect(app.reconcile.done).toBe(true);
    expect(await writtenCalls('thread_analysis')).toBe(1);
  });

  describe('a launch killed at any step leaves the next start with exactly the stored analyses', () => {
    const kills = [
      'before the read',
      'between the reads',
      'before the commit',
      'after the commit, before the flush',
      'after the flush',
    ] as const;
    const starts = [
      'before the pass',
      'during the pass',
      'after the pass',
    ] as const;
    const cases = kills.flatMap((kill) =>
      starts
        .filter(
          (start) => kill !== 'before the read' || start !== 'during the pass',
        )
        .map((start) => [kill, start] as const),
    );

    it.each(cases)('killed %s, a live start %s', async (kill, start) => {
      await analysis('missed-a', '05');
      await analysis('missed-b', '08');
      await analysis('team-missed', '06', {
        analysisSourceRunId: null,
        analysisTeamSlug: 'dev-team',
      });
      const first = launch();
      if (start === 'before the pass') {
        await startAnalysis(first, 'live');
      }
      let during: Promise<void> = Promise.resolve();
      if (start === 'during the pass') {
        const read = db.runDao.analysisUsageFacts.bind(db.runDao);
        vi.spyOn(db.runDao, 'analysisUsageFacts').mockImplementationOnce(
          (from) => {
            during = startAnalysis(first, 'live');
            return read(from);
          },
        );
      }
      if (kill === 'between the reads') {
        vi.spyOn(db.counterDao, 'rowsOfSubject').mockRejectedValueOnce(busy());
      }
      if (kill === 'before the commit') {
        vi.spyOn(db.counterDao, 'add').mockRejectedValueOnce(busy());
      }

      if (kill !== 'before the read') {
        await first.reconcile.runQuietly();
      }
      await during;
      if (start === 'after the pass') {
        await startAnalysis(first, 'live');
      }
      if (kill === 'after the flush') {
        await first.counters.flush();
      }
      vi.restoreAllMocks();

      const second = launch();
      await second.reconcile.reconcile();
      expect(await flushed(second, 'thread_analysis')).toBe(3);
      expect(await flushed(second, 'team_analysis')).toBe(1);

      const third = launch();
      await third.reconcile.reconcile();
      expect(await flushed(third, 'thread_analysis')).toBe(3);
      expect(await flushed(third, 'team_analysis')).toBe(1);
    });
  });
});
