import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recordSentStatements } from '../../../db/__tests__/sent-statements';
import type * as OffThreadRead from '../../../db/off-thread-read';
import { readOffThread } from '../../../db/off-thread-read';
import { metricLedgerDb } from '../__tests__/metric-ledger-db';

type Db = Awaited<ReturnType<typeof metricLedgerDb>>;

vi.mock('../../../db/off-thread-read', async (importOriginal) => {
  const original = await importOriginal<typeof OffThreadRead>();
  return { ...original, readOffThread: vi.fn(original.readOffThread) };
});

describe('MetricLedgerDao — the reads that compare turns with and without scripts', () => {
  let db: Db;

  beforeEach(async () => {
    db = await metricLedgerDb();
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  async function plansOf(read: () => Promise<unknown>): Promise<string[]> {
    const { sent, stop } = await recordSentStatements(db.orm);
    await read();
    stop();
    const plans: string[] = [];
    for (const { sql, params } of sent) {
      const plan = await db.orm.em
        .getConnection()
        .execute<{ detail: string }[]>(`explain query plan ${sql}`, params);
      plans.push(plan.map((step) => step.detail).join(' | '));
    }
    return plans;
  }

  it("reads a window of runs' journal and turn ends through each table's (run_id, seq) index, never a scan", async () => {
    const runs = ['r1', 'r2', 'r3'];

    const plans = [
      ...(await plansOf(() => db.ledger.turnCalls(runs))),
      ...(await plansOf(() => db.ledger.turnEnds(runs))),
    ];

    expect(plans).toHaveLength(2);
    expect(plans[0]).toMatch(
      /^SEARCH tool_call_events USING INDEX \S+ \(run_id=\?\)/,
    );
    expect(plans[1]).toMatch(
      /^SEARCH usage_events USING INDEX \S+ \(run_id=\?/,
    );
  });

  it("reads a window of runs' journal off the event loop, the rest of the page's reads waiting on none of it", async () => {
    vi.mocked(readOffThread).mockClear();

    await db.ledger.turnCalls(['r1', 'r2']);

    expect(readOffThread).toHaveBeenCalledTimes(1);
    expect(vi.mocked(readOffThread).mock.calls[0]![1].compile().sql).toMatch(
      /from "tool_call_events"/,
    );
  });

  it('walks the journal by time and joins each row to its result row through an items index on run and seq, never a scan', async () => {
    const plans = await plansOf(() =>
      db.counterDao.originRecountWindow(Date.now(), null, 100),
    );

    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatch(/^SEARCH call USING INDEX \S+ \(occurred_at<\?\)/);
    expect(plans[0]).toMatch(
      /SEARCH result USING INDEX \S+ \(run_id=\? AND (kind=\? AND )?seq=\?\)/,
    );
    expect(plans[0]).not.toMatch(/\bSCAN\b/);
  });
});

describe('MetricLedgerDao.toolCallTallies', () => {
  it("counts a scope's finished calls per run, member, tool and server, timing only the timed ones", async () => {
    const db = await metricLedgerDb();
    const call = (
      seq: number,
      over: Partial<Parameters<Db['ledger']['insertToolCall']>[0]> = {},
    ) =>
      db.ledger.insertToolCall({
        runId: 'r1',
        seq,
        occurredAt: new Date(1_000 + seq),
        teamSlug: 'dev-team',
        memberId: 'dev',
        agentKind: 'claude',
        tool: 'Read',
        mcpServer: null,
        ok: true,
        durationMs: 40,
        ...over,
      });
    await call(1);
    await call(2, { ok: false, durationMs: null });
    await call(3, { durationMs: 60 });
    await call(4, { mcpServer: 'geniro' });
    await call(5, { memberId: null, durationMs: null });
    await call(6, { runId: 'r2' });
    await call(7, { teamSlug: 'other' });

    const read = { runId: 'r1', memberId: 'dev', tool: 'Read' };
    expect(
      new Set(await db.ledger.toolCallTallies({ teamSlug: 'dev-team' })),
    ).toEqual(
      new Set([
        {
          ...read,
          mcpServer: null,
          calls: 3,
          errors: 1,
          timedCalls: 2,
          timedMs: 100,
        },
        {
          ...read,
          mcpServer: 'geniro',
          calls: 1,
          errors: 0,
          timedCalls: 1,
          timedMs: 40,
        },
        {
          ...read,
          memberId: null,
          mcpServer: null,
          calls: 1,
          errors: 0,
          timedCalls: 0,
          timedMs: 0,
        },
        {
          ...read,
          runId: 'r2',
          mcpServer: null,
          calls: 1,
          errors: 0,
          timedCalls: 1,
          timedMs: 40,
        },
      ]),
    );
    expect(
      await db.ledger.toolCallTallies({
        from: new Date(1_006),
        to: new Date(1_007),
      }),
    ).toMatchObject([{ runId: 'r2', calls: 1 }]);
    await db.orm.close(true);
  });
});
