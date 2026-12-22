import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createReadReports, READ_REPORT_EVERY_MS } from './read-reports';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('tells the first row at once and the rest of a streaming second as one', async () => {
  const send = vi.fn().mockResolvedValue(undefined);
  const reports = createReadReports(send);

  reports.note('r1', 0);
  reports.note('r1', 2);
  reports.note('r1', 1);
  expect(send.mock.calls).toEqual([['r1', 0]]);

  await vi.advanceTimersByTimeAsync(READ_REPORT_EVERY_MS);
  expect(send.mock.calls).toEqual([
    ['r1', 0],
    ['r1', 2],
  ]);

  await vi.advanceTimersByTimeAsync(READ_REPORT_EVERY_MS * 3);
  expect(send).toHaveBeenCalledTimes(2);
});

it('tells what it holds the moment the reader leaves', () => {
  const send = vi.fn().mockResolvedValue(undefined);
  const reports = createReadReports(send);
  reports.note('r1', 1);
  reports.note('r1', 5);

  reports.flush();

  expect(send).toHaveBeenLastCalledWith('r1', 5);
});

it('keeps a report the connection lost, and tells the furthest one next time', async () => {
  const send = vi.fn().mockRejectedValueOnce(new Error('offline'));
  send.mockResolvedValue(undefined);
  const reports = createReadReports(send);
  reports.note('r1', 7);
  await vi.advanceTimersByTimeAsync(0);

  reports.flush();
  reports.flush();

  expect(send.mock.calls).toEqual([
    ['r1', 7],
    ['r1', 7],
  ]);
});
