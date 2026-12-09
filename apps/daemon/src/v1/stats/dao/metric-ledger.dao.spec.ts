import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { recordSentStatements } from '../../../db/__tests__/sent-statements';
import { metricLedgerDb } from '../__tests__/metric-ledger-db';

type Db = Awaited<ReturnType<typeof metricLedgerDb>>;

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
