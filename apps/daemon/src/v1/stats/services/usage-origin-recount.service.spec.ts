import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Item } from '../../runs/entity/item.entity';
import { metricLedgerDb } from '../__tests__/metric-ledger-db';
import { ToolCallEvent } from '../entity/tool-call-event.entity';
import { USAGE_JOURNAL_PASSES } from '../stats.types';
import { emptyDelta } from '../utils/usage-counter-delta';

type Db = Awaited<ReturnType<typeof metricLedgerDb>>;

const DAY = 24 * 60 * 60_000;

describe('UsageOriginRecountService (through the ledger harness)', () => {
  let db: Db;
  const occurredAt = new Date(Date.now() - DAY);

  beforeEach(async () => {
    db = await metricLedgerDb();
    await db.seedRun('r1', { projectId: 'p1' });
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  const journalScriptReads = async (count: number): Promise<void> => {
    const fork = db.em.fork();
    for (let seq = 1; seq <= count; seq += 1) {
      fork.persist(
        fork.create(ToolCallEvent, {
          runId: 'r1',
          seq,
          occurredAt,
          agentKind: 'claude',
          tool: 'Read',
          mcpServer: null,
          ok: seq !== 1,
          durationMs: 100,
        } as ToolCallEvent),
      );
      fork.persist(
        fork.create(Item, {
          runId: 'r1',
          seq,
          kind: 'tool_result',
          payload: JSON.stringify({ id: `script-a#${seq}` }),
          createdAt: occurredAt,
        } as Item),
      );
    }
    await fork.flush();
  };

  const counted = async () =>
    Object.fromEntries(
      (await db.counterDao.rows()).map((row) => [
        row.origin,
        { calls: row.calls, errors: row.errors, timedCalls: row.timedCalls },
      ]),
    );

  it('never moves more off a direct counter than it holds', async () => {
    await journalScriptReads(3);
    await db.counterDao.add([
      {
        subjectKind: 'tool',
        subject: 'Read',
        source: '',
        agentKind: 'claude',
        origin: 'direct',
        projectId: 'p1',
        ...emptyDelta(),
        calls: 2,
        errors: 0,
        durationMsTotal: 200,
        timedCalls: 2,
      },
    ]);
    await db.counterDao.ensureBackfill(
      USAGE_JOURNAL_PASSES.counterBackfill,
      Date.now(),
    );
    await db.counterDao.finishBackfill(
      USAGE_JOURNAL_PASSES.counterBackfill,
      Date.now(),
    );
    await db.backfill.onModuleInit();
    await db.recount.onModuleInit();

    await db.recount.runQuietly();

    expect(await counted()).toEqual({
      direct: { calls: 0, errors: 0, timedCalls: 0 },
      script: { calls: 2, errors: 0, timedCalls: 2 },
    });
    expect(
      (await db.em.fork().find(ToolCallEvent, {})).map((row) => row.origin),
    ).toEqual(['script', 'script', 'script']);
    expect(db.recount.done).toBe(true);
  });

  it('resumes after a failed window without moving any call twice', async () => {
    await journalScriptReads(3);
    await db.backfill.runQuietly();
    await db.recount.onModuleInit();
    const move = vi
      .spyOn(db.counterDao, 'moveOrigin')
      .mockRejectedValueOnce(new Error('disk full'));

    await db.recount.runQuietly();

    expect(db.recount.done).toBe(false);
    expect(await counted()).toEqual({
      direct: { calls: 3, errors: 1, timedCalls: 3 },
    });
    expect(
      (await db.em.fork().find(ToolCallEvent, {})).map((row) => row.origin),
    ).toEqual([null, null, null]);

    move.mockRestore();
    await db.recount.runQuietly();

    expect(db.recount.done).toBe(true);
    expect(await counted()).toEqual({
      direct: { calls: 0, errors: 0, timedCalls: 0 },
      script: { calls: 3, errors: 1, timedCalls: 3 },
    });
  });
});
