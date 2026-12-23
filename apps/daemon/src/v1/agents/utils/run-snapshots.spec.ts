import type { EntityManager } from '@mikro-orm/sqlite';
import { expect, it, vi } from 'vitest';

import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import type * as eventLoopSlicesModule from './event-loop-slices';
import { teamRunSnapshots } from './run-snapshots';

const { yieldIfHeld } = vi.hoisted(() => ({
  yieldIfHeld: vi.fn<() => Promise<void>>(async () => undefined),
}));

vi.mock('./event-loop-slices', async (importOriginal) => ({
  ...(await importOriginal<typeof eventLoopSlicesModule>()),
  eventLoopSlicer: () => yieldIfHeld,
}));

it('offers the event loop a turn after every run of a team it reads', async () => {
  const em = { fork: () => ({}) } as unknown as EntityManager;
  const candidates = ['a', 'b', 'c'].map((id) => ({ id, cwd: `/work/${id}` }));
  const runDao = {
    newestTeamRuns: () => Promise.resolve(candidates),
    getById: () => Promise.resolve({ status: 'completed' }),
  } as unknown as RunDao;
  const itemDao = {
    maxSeq: (runId: string) => Promise.resolve(runId === 'b' ? -1 : 4),
  } as unknown as ItemDao;

  const runs = await teamRunSnapshots(
    { em, runDao, itemDao },
    'dev-team',
    100,
    null,
  );

  expect(runs.map(({ runId, snapshotSeq }) => [runId, snapshotSeq])).toEqual([
    ['a', 4],
    ['c', 4],
  ]);
  expect(yieldIfHeld).toHaveBeenCalledTimes(3);
});
