import { afterEach, describe, expect, it, vi } from 'vitest';

import { type CardReport, CardReportsService } from './card-reports.service';

const REPORT: CardReport = {
  runId: 'run-1',
  requestId: 'req-1',
  outcome: 'saved',
  revision: 'rev-2',
};

describe('CardReportsService', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('hands a report to the write waiting on its card', async () => {
    const reports = new CardReportsService();
    const waiting = reports.waitFor('req-1');

    reports.report(REPORT);

    await expect(waiting).resolves.toEqual(REPORT);
  });

  it('keeps a report that lands before its write begins to wait', async () => {
    const reports = new CardReportsService();

    reports.report(REPORT);

    await expect(reports.waitFor('req-1')).resolves.toEqual(REPORT);
  });

  it("never hands one card's report to another card", async () => {
    vi.useFakeTimers();
    const reports = new CardReportsService();
    const waiting = reports.waitFor('req-2', 1_000);

    reports.report(REPORT);
    vi.advanceTimersByTime(1_000);

    await expect(waiting).resolves.toBeNull();
  });

  it('answers null once the window never reported', async () => {
    vi.useFakeTimers();
    const reports = new CardReportsService();
    const waiting = reports.waitFor('req-1', 5_000);

    vi.advanceTimersByTime(5_000);

    await expect(waiting).resolves.toBeNull();
  });

  it('tells every listener of each report', () => {
    const reports = new CardReportsService();
    const seen: CardReport[] = [];
    const stop = reports.onReport((report) => seen.push(report));

    reports.report(REPORT);
    stop();
    reports.report({ ...REPORT, requestId: 'req-2' });

    expect(seen).toEqual([REPORT]);
  });
});
