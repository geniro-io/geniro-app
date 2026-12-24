import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { UsageEvent } from '../entity/usage-event.entity';
import {
  POLLED_SPEND_SEQ,
  PROMPT_CACHE_WARMUP_SEQ,
  type UsageEventInput,
} from '../stats.types';
import { UsageEventDao } from './usage-event.dao';

/**
 * Real-driver DAO spec, mirroring `item.dao.spec.ts`: the aggregation service's
 * own spec runs an in-memory fake that only MIRRORS these queries, so this suite
 * boots MikroORM on an in-memory better-sqlite3 database with the real entity
 * and executes the actual SQL — the half-open range, the projections, and the
 * unique index that is the ledger's last line of defence against counting a
 * turn's spend twice.
 */
describe('UsageEventDao (in-memory sqlite)', () => {
  let orm: MikroORM;
  let dao: UsageEventDao;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [UsageEvent],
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
    dao = new UsageEventDao(orm.em.fork());
  });

  function input(overrides: Partial<UsageEventInput> = {}): UsageEventInput {
    return {
      runId: 'run-a',
      memberId: null,
      seq: 0,
      occurredAt: new Date('2026-08-10T12:00:00.000Z'),
      agentKind: 'claude',
      model: 'claude-opus-5',
      cwd: '/work/project',
      teamName: null,
      costUsd: 0.25,
      estimatedCostUsd: null,
      inputTokens: 1_000,
      outputTokens: 200,
      cacheReadTokens: 50,
      cacheCreationTokens: 10,
      thinkingTokens: 5,
      durationMs: 4_000,
      apiMs: 3_000,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: null,
      ...overrides,
    };
  }

  function warmupRow(
    overrides: Partial<Omit<UsageEventInput, 'seq'>> = {},
  ): Omit<UsageEventInput, 'seq'> {
    return {
      runId: 'run-a',
      memberId: 'lead',
      occurredAt: new Date('2026-08-10T12:00:00.000Z'),
      agentKind: 'claude',
      model: 'claude-sonnet-5',
      cwd: '/work/project',
      teamName: 'dev-team',
      purpose: 'cache_warmup',
      costUsd: 0.014,
      estimatedCostUsd: 0.014,
      inputTokens: 40,
      outputTokens: 0,
      cacheReadTokens: 105_195,
      cacheCreationTokens: 1_216,
      thinkingTokens: null,
      durationMs: null,
      apiMs: null,
      ttftMs: null,
      timeToRequestMs: null,
      numTurns: null,
      ...overrides,
    };
  }

  describe('recordOnce', () => {
    it('writes the turn and round-trips every figure', async () => {
      expect(await dao.recordOnce(input())).toBe(true);

      const rows = await dao.getAll({});
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        runId: 'run-a',
        memberId: null,
        seq: 0,
        agentKind: 'claude',
        model: 'claude-opus-5',
        cwd: '/work/project',
        teamName: null,
        costUsd: 0.25,
        inputTokens: 1_000,
        outputTokens: 200,
        cacheReadTokens: 50,
        cacheCreationTokens: 10,
        thinkingTokens: 5,
        durationMs: 4_000,
        apiMs: 3_000,
      });
      expect(rows[0]!.occurredAt.toISOString()).toBe(
        '2026-08-10T12:00:00.000Z',
      );
    });

    it('round-trips the part of the cost geniro priced itself', async () => {
      await dao.recordOnce(input({ costUsd: 0.25, estimatedCostUsd: 0.25 }));

      const [row] = await dao.getAll({});
      expect(row!.estimatedCostUsd).toBe(0.25);
    });

    it('keeps a null figure null — never coerced to zero', async () => {
      // The cursor-agent shape: tokens reported, everything else not measured.
      await dao.recordOnce(
        input({
          agentKind: 'cursor-agent',
          costUsd: null,
          cacheReadTokens: null,
          cacheCreationTokens: null,
          thinkingTokens: null,
          durationMs: null,
          apiMs: null,
        }),
      );

      const [row] = await dao.getAll({});
      expect(row!.costUsd).toBeNull();
      expect(row!.cacheReadTokens).toBeNull();
      expect(row!.thinkingTokens).toBeNull();
      expect(row!.durationMs).toBeNull();
      expect(row!.apiMs).toBeNull();
    });

    it('refuses a turn it already holds, and reports that it wrote nothing', async () => {
      expect(await dao.recordOnce(input({ seq: 3 }))).toBe(true);
      // A re-record of the SAME turn carrying a different cost — the shape a
      // backfill re-run produces. It must neither add a row nor overwrite one.
      expect(await dao.recordOnce(input({ seq: 3, costUsd: 99 }))).toBe(false);

      const rows = await dao.getAll({});
      expect(rows).toHaveLength(1);
      expect(rows[0]!.costUsd).toBe(0.25);
    });

    it('scopes the idempotency key to the run — same seq in another run is a different turn', async () => {
      await dao.recordOnce(input({ runId: 'run-a', seq: 0 }));

      expect(await dao.recordOnce(input({ runId: 'run-b', seq: 0 }))).toBe(
        true,
      );
      expect(await dao.getAll({})).toHaveLength(2);
    });
  });

  it('has a database-level unique index behind the recordOnce check', async () => {
    // Driven through `create`, deliberately BYPASSING recordOnce's own read —
    // otherwise this would re-test the guard rather than the backstop under it,
    // and dropping @Unique from the entity would leave the suite green.
    await dao.create(input({ seq: 7 }));

    await expect(dao.create(input({ seq: 7 }))).rejects.toThrow();
  });

  describe('inRange', () => {
    it('is half-open — the lower bound is included, the upper excluded', async () => {
      await dao.recordOnce(
        input({ seq: 0, occurredAt: new Date('2026-08-10T00:00:00.000Z') }),
      );
      await dao.recordOnce(
        input({ seq: 1, occurredAt: new Date('2026-08-10T23:59:59.999Z') }),
      );
      await dao.recordOnce(
        input({ seq: 2, occurredAt: new Date('2026-08-11T00:00:00.000Z') }),
      );

      const rows = await dao.inRange(
        new Date('2026-08-10T00:00:00.000Z'),
        new Date('2026-08-11T00:00:00.000Z'),
      );

      // Without the half-open bound, consecutive periods would each claim the
      // midnight turn and every per-day total would count it twice.
      expect(rows.map((row) => row.seq)).toEqual([0, 1]);
    });

    it('orders by when the turn happened, not by when the row was written', async () => {
      // The backfill's shape: rows inserted newest-first, carrying old
      // timestamps. `createdAt` ordering would return these reversed.
      await dao.recordOnce(
        input({ seq: 1, occurredAt: new Date('2026-08-10T18:00:00.000Z') }),
      );
      await dao.recordOnce(
        input({ seq: 0, occurredAt: new Date('2026-08-10T06:00:00.000Z') }),
      );

      const rows = await dao.inRange(
        new Date('2026-08-10T00:00:00.000Z'),
        new Date('2026-08-11T00:00:00.000Z'),
      );

      expect(rows.map((row) => row.seq)).toEqual([0, 1]);
    });

    it('answers an empty list for a period with no turns', async () => {
      await dao.recordOnce(input());

      expect(
        await dao.inRange(
          new Date('2026-01-01T00:00:00.000Z'),
          new Date('2026-01-02T00:00:00.000Z'),
        ),
      ).toEqual([]);
    });
  });

  describe('recordedKeys', () => {
    it('returns one composite key per recorded turn', async () => {
      await dao.recordOnce(input({ runId: 'run-a', seq: 0 }));
      await dao.recordOnce(input({ runId: 'run-a', seq: 4 }));
      await dao.recordOnce(input({ runId: 'run-b', seq: 0 }));

      expect(await dao.recordedKeys()).toEqual(
        new Set(['run-a:0', 'run-a:4', 'run-b:0']),
      );
    });

    it('is empty on a fresh ledger', async () => {
      expect((await dao.recordedKeys()).size).toBe(0);
    });
  });

  describe('earliestOccurredAt', () => {
    it('answers the oldest turn the ledger holds', async () => {
      await dao.recordOnce(
        input({ seq: 0, occurredAt: new Date('2026-08-10T00:00:00.000Z') }),
      );
      await dao.recordOnce(
        input({ seq: 1, occurredAt: new Date('2026-07-01T00:00:00.000Z') }),
      );

      expect((await dao.earliestOccurredAt())?.toISOString()).toBe(
        '2026-07-01T00:00:00.000Z',
      );
    });

    it('answers null when the ledger is empty', async () => {
      expect(await dao.earliestOccurredAt()).toBeNull();
    });
  });

  describe('recordPolledSpend', () => {
    /** One of a run's polled rows, as `polledSpendRows` hands them over. */
    const polled = (
      overrides: Partial<UsageEventInput> = {},
    ): UsageEventInput =>
      input({
        seq: POLLED_SPEND_SEQ,
        agentKind: 'cursor-agent',
        costUsd: 2.5,
        inputTokens: null,
        outputTokens: null,
        cacheReadTokens: null,
        cacheCreationTokens: null,
        thinkingTokens: null,
        durationMs: null,
        apiMs: null,
        ...overrides,
      });

    it('REWRITES the run’s one polled row as the poll moves it, never appends', async () => {
      // The poll restates a RUNNING total. Appended like a turn, a run polled
      // three times would carry its bill three times over.
      expect(
        await dao.recordPolledSpend('run-a', [polled({ costUsd: 2.5 })]),
      ).toBe(true);
      expect(
        await dao.recordPolledSpend('run-a', [polled({ costUsd: 4 })]),
      ).toBe(true);

      const rows = await dao.getAll({ runId: 'run-a' });
      expect(rows.map((row) => [row.seq, row.costUsd])).toEqual([
        [POLLED_SPEND_SEQ, 4],
      ]);
    });

    it('answers false and writes nothing when the total has not moved', async () => {
      // What decides whether an open Stats page is told to re-read.
      await dao.recordPolledSpend('run-a', [polled()]);

      expect(await dao.recordPolledSpend('run-a', [polled()])).toBe(false);
    });

    it('re-dates the row when only the run’s last activity moved', async () => {
      await dao.recordPolledSpend('run-a', [polled()]);
      const later = new Date('2026-08-12T08:00:00.000Z');

      expect(
        await dao.recordPolledSpend('run-a', [polled({ occurredAt: later })]),
      ).toBe(true);
      expect((await dao.getAll({}))[0]!.occurredAt.toISOString()).toBe(
        later.toISOString(),
      );
    });

    it('files under the polled key whatever seq it was handed, beside the run’s turns', async () => {
      // A polled row filed under a turn's seq would be read as that turn — and
      // would collide with the real one on the unique index.
      await dao.recordOnce(input({ seq: 0 }));

      await dao.recordPolledSpend('run-a', [polled({ seq: 0 })]);

      const rows = await dao.getAll({ runId: 'run-a' });
      expect(rows.map((row) => row.seq).sort((a, b) => a - b)).toEqual([
        POLLED_SPEND_SEQ,
        0,
      ]);
    });

    it('REPLACES the run’s whole set of day-and-model rows, deleting a bucket that is gone', async () => {
      // A bill split per day and model is a SET of rows; an update that only
      // upserted would leave yesterday's guess standing beside today's figure.
      await dao.recordPolledSpend('run-a', [
        polled({ seq: POLLED_SPEND_SEQ, model: 'grok-4.7', costUsd: 3 }),
        polled({ seq: POLLED_SPEND_SEQ - 1, model: 'kimi-k3', costUsd: 1 }),
      ]);

      expect(
        await dao.recordPolledSpend('run-a', [
          polled({ seq: POLLED_SPEND_SEQ, model: 'grok-4.7', costUsd: 5 }),
        ]),
      ).toBe(true);

      const rows = await dao.getAll({ runId: 'run-a' });
      expect(rows.map((row) => [row.seq, row.model, row.costUsd])).toEqual([
        [POLLED_SPEND_SEQ, 'grok-4.7', 5],
      ]);
    });

    it('reads every row at or below the polled key as the run’s polled spend', async () => {
      await dao.recordPolledSpend('run-a', [
        polled({ seq: POLLED_SPEND_SEQ }),
        polled({ seq: POLLED_SPEND_SEQ - 1, model: 'kimi-k3' }),
      ]);
      await dao.recordOnce(input({ seq: 2 }));

      const held = await dao.polledSpendRows(['run-a']);
      expect(
        (held.get('run-a') ?? []).map((row) => row.seq).sort((a, b) => b - a),
      ).toEqual([POLLED_SPEND_SEQ, POLLED_SPEND_SEQ - 1]);
    });

    it('leaves a run’s warm-ups in place when the poll rewrites its polled set', async () => {
      await dao.recordPromptCacheWarmup(warmupRow());
      expect((await dao.polledSpendRows(['run-a'])).get('run-a') ?? []).toEqual(
        [],
      );

      await dao.recordPolledSpend('run-a', [polled()]);
      await dao.recordPolledSpend('run-a', []);

      const rows = await dao.inRange(
        new Date('2026-08-01T00:00:00.000Z'),
        new Date('2026-09-01T00:00:00.000Z'),
      );
      expect(rows.map((row) => row.purpose)).toEqual(['cache_warmup']);
    });
  });

  describe('recordPromptCacheWarmup', () => {
    const period = {
      from: new Date('2026-08-01T00:00:00.000Z'),
      to: new Date('2026-09-01T00:00:00.000Z'),
    };

    it('writes a warm-up as its own row, at the warm-up key, with its figures', async () => {
      await dao.recordPromptCacheWarmup(warmupRow());

      const rows = await dao.inRange(period.from, period.to);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        runId: 'run-a',
        memberId: 'lead',
        seq: PROMPT_CACHE_WARMUP_SEQ,
        purpose: 'cache_warmup',
        costUsd: 0.014,
        estimatedCostUsd: 0.014,
        inputTokens: 40,
        cacheReadTokens: 105_195,
        cacheCreationTokens: 1_216,
        durationMs: null,
      });
    });

    it('numbers each warm-up of a run below the lowest one, so two warm-ups are two rows', async () => {
      await dao.recordPromptCacheWarmup(warmupRow({ costUsd: 0.01 }));
      await dao.recordPromptCacheWarmup(warmupRow({ costUsd: 0.02 }));

      const rows = await dao.inRange(period.from, period.to);
      expect(rows.map((row) => row.seq).sort((a, b) => b - a)).toEqual([
        PROMPT_CACHE_WARMUP_SEQ,
        PROMPT_CACHE_WARMUP_SEQ - 1,
      ]);
    });

    it('numbers another run’s warm-ups from the same key, since the key is per run', async () => {
      await dao.recordPromptCacheWarmup(warmupRow());
      await dao.recordPromptCacheWarmup(warmupRow({ runId: 'run-b' }));

      const rows = await dao.inRange(period.from, period.to);
      expect(rows.map((row) => row.seq)).toEqual([
        PROMPT_CACHE_WARMUP_SEQ,
        PROMPT_CACHE_WARMUP_SEQ,
      ]);
    });

    it('takes the next seq down when another writer took the one it had read', async () => {
      await dao.recordPromptCacheWarmup(warmupRow({ costUsd: 0.01 }));

      const writer = dao as unknown as {
        insertRow: (
          row: UsageEventInput,
          txEm?: EntityManager,
        ) => Promise<void>;
      };
      const insertRow = writer.insertRow.bind(dao);
      let raced = false;
      const spy = vi
        .spyOn(writer, 'insertRow')
        .mockImplementation(async (row, txEm) => {
          if (!raced) {
            raced = true;
            await insertRow({ ...row, costUsd: 9 }, txEm);
          }
          await insertRow(row, txEm);
        });

      await dao.recordPromptCacheWarmup(warmupRow({ costUsd: 0.014 }));
      spy.mockRestore();

      const rows = await dao.inRange(period.from, period.to);
      expect(
        rows.sort((a, b) => b.seq - a.seq).map((row) => [row.seq, row.costUsd]),
      ).toEqual([
        [PROMPT_CACHE_WARMUP_SEQ, 0.01],
        [PROMPT_CACHE_WARMUP_SEQ - 1, 9],
        [PROMPT_CACHE_WARMUP_SEQ - 2, 0.014],
      ]);
    });
  });

  describe('latestOccurredAt', () => {
    it('is the newest TURN — a polled row dated later does not move it', async () => {
      // The turn sweep's high-water mark answers which transcript rows the
      // ledger can already hold. A polled row is dated by its run's activity,
      // not by any transcript row, so letting it set the mark could only move
      // the sweep past a turn it never recorded.
      await dao.recordOnce(
        input({ seq: 3, occurredAt: new Date('2026-08-10T00:00:00.000Z') }),
      );
      await dao.recordPolledSpend('run-a', [
        input({
          seq: POLLED_SPEND_SEQ,
          occurredAt: new Date('2026-08-20T00:00:00.000Z'),
        }),
      ]);

      expect((await dao.latestOccurredAt())?.toISOString()).toBe(
        '2026-08-10T00:00:00.000Z',
      );
    });
  });

  describe('the model a turn REPORTED', () => {
    it('answers the newest reported model of one CLI’s turns on a run', async () => {
      await dao.recordOnce(
        input({
          seq: 1,
          agentKind: 'cursor-agent',
          model: 'grok-4.7',
          occurredAt: new Date('2026-08-10T10:00:00.000Z'),
        }),
      );
      await dao.recordOnce(
        input({
          seq: 2,
          agentKind: 'cursor-agent',
          model: 'kimi-k3',
          occurredAt: new Date('2026-08-10T11:00:00.000Z'),
        }),
      );
      await dao.recordOnce(
        input({
          seq: 3,
          agentKind: 'claude',
          model: 'claude-opus-5-5',
          occurredAt: new Date('2026-08-10T12:00:00.000Z'),
        }),
      );

      expect(await dao.latestReportedModel('run-a', 'cursor-agent')).toBe(
        'kimi-k3',
      );
      expect(await dao.latestReportedModel('run-a', null)).toBeNull();
    });
  });

  describe('fillHeld', () => {
    it('fills only the rows holding no card time, and counts them', async () => {
      await dao.recordOnce(input({ seq: 0 }));
      await dao.recordOnce(input({ seq: 1, heldMs: 500 }));
      await dao.recordOnce(input({ seq: 2 }));
      await dao.recordOnce(input({ runId: 'run-b', seq: 0 }));

      const filled = await dao.fillHeld(
        'run-a',
        new Map([
          [0, 2_000],
          [1, 9_000],
        ]),
      );

      expect(filled).toBe(1);
      const held = new Map(
        (await dao.getAll({})).map((row) => [
          `${row.runId}:${row.seq}`,
          row.heldMs,
        ]),
      );
      expect(held.get('run-a:0')).toBe(2_000);
      expect(held.get('run-a:1')).toBe(500);
      expect(held.get('run-a:2')).toBeNull();
      expect(held.get('run-b:0')).toBeNull();
    });
  });

  it('reads every row of many runs as plain rows, dated and figured as recorded, and never one that was deleted', async () => {
    const occurredAt = new Date('2026-11-02T10:00:00.000Z');
    const em = orm.em.fork();
    await em.insertMany(
      UsageEvent,
      Array.from({ length: 60 }, (_, run) =>
        [1, 2].map((seq) =>
          Object.assign(new UsageEvent(), {
            runId: `many-${run}`,
            seq,
            occurredAt,
            memberId: 'dev',
            agentKind: 'claude' as const,
            costUsd: 0.25,
            heldMs: 5,
          }),
        ),
      ).flat(),
    );
    await em.nativeUpdate(
      UsageEvent,
      { runId: 'many-3', seq: 2 },
      { deletedAt: new Date() },
    );

    const rows = await dao.rowsByRuns([
      ...Array.from({ length: 60 }, (_, run) => `many-${run}`),
      'gone',
    ]);

    expect(rows).toHaveLength(119);
    expect(rows[0]).toMatchObject({
      runId: 'many-0',
      memberId: 'dev',
      agentKind: 'claude',
      occurredAt,
      costUsd: 0.25,
      heldMs: 5,
      durationMs: null,
    });
  });

  describe('a period of more rows than one read holds', () => {
    const from = new Date('2026-08-01T00:00:00.000Z');
    const to = new Date('2026-09-01T00:00:00.000Z');
    const minute = (at: number) => new Date(from.getTime() + at * 60_000);

    /** One row a minute, but for 40 that share the minute the first read ends in. */
    async function busyPeriod(): Promise<void> {
      const em = orm.em.fork();
      await em.insertMany(
        UsageEvent,
        Array.from({ length: 4_100 }, (_, seq) =>
          em.create(UsageEvent, {
            runId: 'run-a',
            seq,
            occurredAt: minute(seq >= 1_980 && seq < 2_020 ? 1_980 : seq),
            agentKind: 'claude',
            costUsd: 0.01,
            createdAt: from,
            updatedAt: from,
          }),
        ),
      );
    }

    /** What `work` answers, started on the event loop's next turn. */
    const nextTurn = <T>(work: () => Promise<T>): Promise<T> =>
      new Promise((resolve, reject) => {
        setImmediate(() => {
          work().then(resolve, reject);
        });
      });

    it('answers every row once, oldest first', async () => {
      await busyPeriod();

      const events = await dao.inRange(from, to);

      expect(events).toHaveLength(4_100);
      expect(new Set(events.map((event) => event.seq)).size).toBe(4_100);
      const times = events.map((event) => event.occurredAt.getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(await dao.inRange(minute(4_099), to)).toHaveLength(1);
      expect(await dao.inRange(from, minute(1_980))).toHaveLength(1_980);
    });

    it('answers the rows held when the read began, not the ones recorded meanwhile', async () => {
      await busyPeriod();
      const recorder = new UsageEventDao(orm.em.fork());
      let clock = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => (clock += 60));
      const recorded = nextTurn(() =>
        Promise.all(
          [1_980, 4_050].map((at) =>
            recorder.recordOnce(
              input({ runId: 'run-b', seq: at, occurredAt: minute(at) }),
            ),
          ),
        ),
      );

      const events = await dao.inRange(from, to);
      vi.restoreAllMocks();

      expect(await recorded).toEqual([true, true]);
      expect(events).toHaveLength(4_100);
      expect(await dao.inRange(from, to)).toHaveLength(4_102);
    });

    it.each([
      ['on a day already read', 0],
      ['on a day not read yet', 4_000],
    ])(
      'counts once a polled row %s, dated again while the period is read',
      async (_, day) => {
        await busyPeriod();
        const poll = orm.em.fork();
        await new UsageEventDao(poll).recordOnce(
          input({ seq: POLLED_SPEND_SEQ, occurredAt: minute(day), costUsd: 9 }),
        );
        let clock = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => (clock += 60));
        const redated = nextTurn(() =>
          poll.nativeUpdate(
            UsageEvent,
            { seq: POLLED_SPEND_SEQ },
            { occurredAt: day === 0 ? minute(4_050) : to },
          ),
        );

        const events = await dao.inRange(from, to);
        vi.restoreAllMocks();

        expect(await redated).toBe(1);
        expect(
          events.filter((event) => event.seq === POLLED_SPEND_SEQ),
        ).toHaveLength(1);
        expect(events).toHaveLength(4_101);
      },
    );
  });
});
