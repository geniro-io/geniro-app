import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunDao } from '../../agents/dao/run.dao';
import {
  backgroundServices,
  noPins,
} from '../../background-jobs/__tests__/background-services';
import type { RunStatus } from '../../runs/runs.types';
import type { LessonSegmentDao } from '../dao/lesson-segment.dao';
import type { LessonSegment } from '../entity/lesson-segment.entity';
import {
  DEFAULT_LESSONS_CONFIG,
  LESSON_SEGMENT_LEASE_MS,
  LESSON_SEGMENT_MAX_ATTEMPTS,
  type LessonSegmentCloser,
  type LessonSegmentStatus,
} from '../lessons.types';
import { LessonAutoRunner } from './lesson-auto-runner.service';
import type { LessonCheckService } from './lesson-check.service';
import type { LessonReflectionService } from './lesson-reflection.service';
import { LessonsConfigService } from './lessons-config.service';
import { LessonsEventBus } from './lessons-events.bus';

const NOW = new Date('2026-06-01T12:00:00.000Z');

type SegmentSeed = {
  id: string;
  runId?: string;
  status?: LessonSegmentStatus;
  closedBy?: LessonSegmentCloser;
  closedAt?: Date;
  leaseUntil?: Date | null;
  reflectionRunId?: string | null;
  checkRunId?: string | null;
  attempts?: number;
  waitsFor?: string;
};

function segmentOf(seed: SegmentSeed): LessonSegment {
  return {
    id: seed.id,
    runId: seed.runId ?? `run-${seed.id}`,
    status: seed.status ?? 'queued',
    closedBy: seed.closedBy ?? 'manual',
    closedAt: seed.closedAt ?? new Date(NOW.getTime() - 60_000),
    leaseUntil: seed.leaseUntil ?? null,
    reflectionRunId: seed.reflectionRunId ?? null,
    checkRunId: seed.checkRunId ?? null,
    attempts: seed.attempts ?? 0,
    skipReason: null,
    failReason: null,
    waitsFor: seed.waitsFor ?? null,
    runsOn: null,
  } as LessonSegment;
}

function setUp(options: {
  segments: SegmentSeed[];
  runs?: Record<string, RunStatus>;
  startError?: (runId: string) => Error | null;
  /** The user's settings have not arrived yet. */
  unconfigured?: boolean;
}) {
  const rows = new Map(
    options.segments.map((seed) => [seed.id, segmentOf(seed)]),
  );
  const runs = options.runs ?? {};
  const em = { fork: () => em };
  const started: { runId: string; closer: LessonSegmentCloser }[] = [];
  const reflectionAbandoned: string[] = [];
  const checkAbandoned: string[] = [];
  const resumed: string[] = [];
  const published: (string | null)[] = [];

  const segments = {
    listByStatus: async (statuses: readonly LessonSegmentStatus[]) =>
      [...rows.values()]
        .filter((row) => statuses.includes(row.status))
        .map((row) => ({ ...row })),
    listQueued: async () =>
      [...rows.values()]
        .filter((row) => row.status === 'queued')
        .sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime())
        .map((row) => ({ ...row })),
    getById: async (id: string) => {
      const row = rows.get(id);
      return row === undefined ? null : { ...row };
    },
    updateById: async (id: string, patch: Partial<LessonSegment>) => {
      Object.assign(rows.get(id)!, patch);
    },
  } as unknown as LessonSegmentDao;
  const runDao = {
    getById: async (id: string) => {
      const status = runs[id] ?? (id.startsWith('run-') ? 'running' : null);
      return status === null ? null : { id, status };
    },
  } as unknown as RunDao;
  const reflections = {
    start: async (runId: string, _input: unknown, by: LessonSegmentCloser) => {
      const error = options.startError?.(runId) ?? null;
      if (error !== null) {
        throw error;
      }
      started.push({ runId, closer: by });
    },
    abandon: async (segment: LessonSegment) => {
      reflectionAbandoned.push(segment.id);
      rows.get(segment.id)!.status = 'failed';
    },
  } as unknown as LessonReflectionService;
  const checks = {
    abandon: async (segment: LessonSegment) => {
      checkAbandoned.push(segment.id);
      rows.get(segment.id)!.status = 'failed';
    },
    releaseDeleted: async () => undefined,
    resume: async (segment: LessonSegment) => {
      resumed.push(segment.id);
    },
  } as unknown as LessonCheckService;
  const events = new LessonsEventBus();
  events.allChanges().subscribe(({ runId }) => published.push(runId));

  const { accounts, standIns } = backgroundServices();
  const config = new LessonsConfigService(standIns, noPins);
  if (options.unconfigured !== true) {
    config.set(DEFAULT_LESSONS_CONFIG);
  }
  const runner = new LessonAutoRunner(
    em as never,
    runDao,
    segments,
    reflections,
    checks,
    events,
    config,
    accounts,
  );
  return {
    runner,
    config,
    rows,
    started,
    reflectionAbandoned,
    checkAbandoned,
    resumed,
    published,
    async look() {
      runner.kick();
      await runner.idle();
    },
  };
}

describe('LessonAutoRunner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts nothing while another stretch is reflecting under a live lease', async () => {
    const { look, started } = setUp({
      segments: [
        {
          id: 'running',
          status: 'reflecting',
          leaseUntil: new Date(NOW.getTime() + LESSON_SEGMENT_LEASE_MS),
        },
        { id: 'waiting' },
      ],
    });

    await look();

    expect(started).toEqual([]);
  });

  it('starts the oldest queued stretch first and only one per look', async () => {
    const { look, started } = setUp({
      segments: [
        { id: 'newer', closedAt: new Date(NOW.getTime() - 1_000) },
        { id: 'oldest', closedAt: new Date(NOW.getTime() - 90_000) },
        { id: 'middle', closedAt: new Date(NOW.getTime() - 30_000) },
      ],
    });

    await look();

    expect(started).toEqual([{ runId: 'run-oldest', closer: 'manual' }]);
  });

  it('passes over a queued stretch until its wait is over, and starts another meanwhile', async () => {
    const { look, started, rows } = setUp({
      segments: [
        {
          id: 'limited',
          closedAt: new Date(NOW.getTime() - 90_000),
          leaseUntil: new Date(NOW.getTime() + 60_000),
        },
        { id: 'other' },
      ],
    });

    await look();
    rows.get('other')!.status = 'reflected';
    vi.setSystemTime(NOW.getTime() + 60_001);
    await look();

    expect(started.map(({ runId }) => runId)).toEqual([
      'run-other',
      'run-limited',
    ]);
  });

  it('starts an archive stretch the moment it is queued', async () => {
    const { look, started } = setUp({
      segments: [{ id: 'a', closedBy: 'archive', closedAt: new Date(NOW) }],
    });

    await look();

    expect(started).toEqual([{ runId: 'run-a', closer: 'archive' }]);
  });

  it('passes over a stretch whose thread is gone and starts the next one', async () => {
    const { look, started } = setUp({
      segments: [
        {
          id: 'gone',
          runId: 'missing',
          closedAt: new Date(NOW.getTime() - 9_000),
        },
        { id: 'next' },
      ],
    });

    await look();

    expect(started).toEqual([{ runId: 'run-next', closer: 'manual' }]);
  });

  it('takes back a reflecting stretch whose lease ran out, then starts the queue', async () => {
    const { look, reflectionAbandoned, checkAbandoned, started } = setUp({
      segments: [
        {
          id: 'stale',
          status: 'reflecting',
          leaseUntil: new Date(NOW.getTime() - 1),
        },
        { id: 'waiting' },
      ],
    });

    await look();

    expect(reflectionAbandoned).toEqual(['stale']);
    expect(checkAbandoned).toEqual([]);
    expect(started).toEqual([{ runId: 'run-waiting', closer: 'manual' }]);
  });

  it('takes back a checking stretch whose lease ran out through the check', async () => {
    const { look, reflectionAbandoned, checkAbandoned } = setUp({
      segments: [
        {
          id: 'stale',
          status: 'checking',
          leaseUntil: new Date(NOW.getTime() - 1),
        },
      ],
    });

    await look();

    expect(checkAbandoned).toEqual(['stale']);
    expect(reflectionAbandoned).toEqual([]);
  });

  it('starts a check that waited for its account once the reset has passed, and holds up no other stretch before that', async () => {
    const waiting = (leaseUntil: Date) => ({
      id: 'c',
      status: 'checking' as const,
      leaseUntil,
      waitsFor: JSON.stringify({
        hold: {
          account: { agentKind: 'codex', configDir: null },
          cause: 'limit',
          window: 'weekly',
          usedPercent: 100,
          resetsAt: leaseUntil.toISOString(),
        },
        model: null,
      }),
    });
    const before = setUp({
      segments: [
        waiting(new Date(NOW.getTime() + 60_000)),
        { id: 'q', runId: 'run-q' },
      ],
    });
    await before.look();
    expect(before.resumed).toEqual([]);
    expect(before.started.map(({ runId }) => runId)).toEqual(['run-q']);

    const after = setUp({
      segments: [waiting(new Date(NOW.getTime() - 1_000))],
    });
    await after.look();
    expect(after.resumed).toEqual(['c']);
    expect(after.checkAbandoned).toEqual([]);
  });

  it('leaves a stretch alone while its lease has not yet run out', async () => {
    const { look, reflectionAbandoned } = setUp({
      segments: [
        {
          id: 'live',
          status: 'reflecting',
          leaseUntil: new Date(NOW.getTime() + 1),
        },
      ],
    });

    await look();

    expect(reflectionAbandoned).toEqual([]);
  });

  describe('at boot', () => {
    async function boot(options: Parameters<typeof setUp>[0]) {
      const fixture = setUp(options);
      fixture.runner.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(0);
      await fixture.runner.idle();
      fixture.runner.onModuleDestroy();
      return fixture;
    }

    it('takes back a reflecting stretch whose run has ended', async () => {
      const { reflectionAbandoned } = await boot({
        segments: [
          {
            id: 'r',
            status: 'reflecting',
            reflectionRunId: 'refl-1',
            leaseUntil: new Date(NOW.getTime() + LESSON_SEGMENT_LEASE_MS),
          },
        ],
        runs: { 'refl-1': 'completed' },
      });

      expect(reflectionAbandoned).toEqual(['r']);
    });

    it('takes back a reflecting stretch whose run is gone', async () => {
      const { reflectionAbandoned } = await boot({
        segments: [
          {
            id: 'r',
            status: 'reflecting',
            reflectionRunId: 'refl-1',
            leaseUntil: new Date(NOW.getTime() + LESSON_SEGMENT_LEASE_MS),
          },
        ],
      });

      expect(reflectionAbandoned).toEqual(['r']);
    });

    it('takes back a checking stretch by its check run, not its reflection run', async () => {
      const { checkAbandoned, reflectionAbandoned } = await boot({
        segments: [
          {
            id: 'c',
            status: 'checking',
            reflectionRunId: 'refl-1',
            checkRunId: 'check-1',
            leaseUntil: new Date(NOW.getTime() + LESSON_SEGMENT_LEASE_MS),
          },
        ],
        runs: { 'refl-1': 'running', 'check-1': 'failed' },
      });

      expect(checkAbandoned).toEqual(['c']);
      expect(reflectionAbandoned).toEqual([]);
    });

    it('leaves a reflecting stretch whose run is still live', async () => {
      const { reflectionAbandoned, rows } = await boot({
        segments: [
          {
            id: 'r',
            status: 'reflecting',
            reflectionRunId: 'refl-1',
            leaseUntil: new Date(NOW.getTime() + LESSON_SEGMENT_LEASE_MS),
          },
        ],
        runs: { 'refl-1': 'running' },
      });

      expect(reflectionAbandoned).toEqual([]);
      expect(rows.get('r')?.status).toBe('reflecting');
    });
  });

  it('starts nothing queued until the settings that name its model and account arrive', async () => {
    const { runner, config, started } = setUp({
      segments: [{ id: 'q' }],
      unconfigured: true,
    });
    runner.onModuleInit();
    runner.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    await runner.idle();
    expect(started).toEqual([]);

    config.set(DEFAULT_LESSONS_CONFIG);
    await runner.idle();
    runner.onModuleDestroy();

    expect(started).toEqual([{ runId: 'run-q', closer: 'manual' }]);
  });

  describe('a start that is refused', () => {
    it('spends no attempt while the cancelled reflection of the thread is still closing', async () => {
      const { look, rows } = setUp({
        segments: [{ id: 'q', attempts: 1 }],
        startError: () =>
          new ConflictException(
            'LESSONS_REFLECTING',
            'a reflection on this thread is still working',
          ),
      });

      for (let press = 0; press < LESSON_SEGMENT_MAX_ATTEMPTS; press += 1) {
        await look();
      }

      expect(rows.get('q')).toMatchObject({ status: 'queued', attempts: 1 });
    });

    it('marks the stretch empty when nothing has happened since its last reflection', async () => {
      const { look, rows, published } = setUp({
        segments: [{ id: 'q' }],
        startError: () =>
          new Error(
            'nothing has happened in this thread since its last reflection',
          ),
      });

      await look();

      expect(rows.get('q')?.status).toBe('empty');
      expect(rows.get('q')?.attempts).toBe(0);
      expect(published).toContain('run-q');
    });

    it('counts one attempt for any other error and keeps the stretch queued', async () => {
      const { look, rows } = setUp({
        segments: [{ id: 'q' }],
        startError: () => new Error('the CLI is not installed'),
      });

      await look();

      expect(rows.get('q')).toMatchObject({
        status: 'queued',
        attempts: 1,
        failReason: 'the CLI is not installed',
      });
    });

    it('fails the stretch on the last allowed attempt', async () => {
      const { look, rows } = setUp({
        segments: [{ id: 'q', attempts: LESSON_SEGMENT_MAX_ATTEMPTS - 1 }],
        startError: () => new Error('the CLI is not installed'),
      });

      await look();

      expect(rows.get('q')).toMatchObject({
        status: 'failed',
        attempts: LESSON_SEGMENT_MAX_ATTEMPTS,
      });
    });

    it('goes on to the next queued stretch after a refused one', async () => {
      const { look, started, rows } = setUp({
        segments: [
          { id: 'bad', closedAt: new Date(NOW.getTime() - 90_000) },
          { id: 'good', closedAt: new Date(NOW.getTime() - 30_000) },
        ],
        startError: (runId) => (runId === 'run-bad' ? new Error('boom') : null),
      });

      await look();

      expect(rows.get('bad')?.attempts).toBe(1);
      expect(started).toEqual([{ runId: 'run-good', closer: 'manual' }]);
    });
  });
});
