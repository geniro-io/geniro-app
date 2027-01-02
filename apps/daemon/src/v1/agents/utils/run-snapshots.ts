import type { EntityManager } from '@mikro-orm/sqlite';

import { readMachineState } from '../../machines/utils/machine-state';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import type { AnalysedRun } from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import type { RunDao } from '../dao/run.dao';
import { eventLoopSlicer } from './event-loop-slices';

/** The folder of this Mac a run worked in: its own, or the one a chat of a server was started in. */
export function folderHereOf(
  run: Pick<Run, 'cwd' | 'remoteState'>,
): string | null {
  return (
    run.cwd ?? readMachineState(run.remoteState ?? null)?.source?.folder ?? null
  );
}

/** What reading a run's snapshot needs. */
export interface RunSnapshotReaders {
  em: EntityManager;
  runDao: RunDao;
  itemDao: ItemDao;
  captured?: (run: Run) => void;
}

/**
 * A run's newest seq and whether it was working at it, read so the two
 * belong together: a turn starting or settling between two separate reads
 * would pair a snapshot with the wrong flag, and the flag is kept for good.
 * Re-read until no row landed in between.
 */
export async function runSnapshotOf(
  readers: RunSnapshotReaders,
  runId: string,
): Promise<{ snapshotSeq: number; working: boolean }> {
  const em = readers.em.fork();
  let before = await readers.itemDao.maxSeq(runId, em);
  for (let attempt = 0; ; attempt += 1) {
    // A fresh fork each pass: one that already holds the run would answer
    // from its identity map with the status read before the loop.
    const run = await readers.runDao.getById(runId, readers.em.fork());
    const after = await readers.itemDao.maxSeq(runId, em);
    if (after === before || attempt >= 4) {
      if (run) {
        readers.captured?.(run);
      }
      return {
        snapshotSeq: after,
        working: run !== null && !isTerminalRunStatus(run.status),
      };
    }
    before = after;
  }
}

/**
 * A team's newest runs, archived ones included, newest first, each read at its own
 * snapshot, with the folder it ran in. Only runs started at or after `since` (null
 * for all of them) count, at most `limit`. A run with no rows yet is skipped.
 */
export async function teamRunSnapshots(
  readers: RunSnapshotReaders,
  slug: string,
  limit: number,
  since: Date | null,
): Promise<(AnalysedRun & { cwd: string | null })[]> {
  const candidates = await readers.runDao.newestTeamRuns(
    slug,
    limit,
    since,
    readers.em.fork(),
  );
  const runs: (AnalysedRun & { cwd: string | null })[] = [];
  const slice = eventLoopSlicer();
  for (const candidate of candidates) {
    const { snapshotSeq, working } = await runSnapshotOf(readers, candidate.id);
    if (snapshotSeq >= 0) {
      runs.push({
        runId: candidate.id,
        snapshotSeq,
        working,
        cwd: folderHereOf(candidate),
      });
    }
    await slice();
  }
  return runs;
}
