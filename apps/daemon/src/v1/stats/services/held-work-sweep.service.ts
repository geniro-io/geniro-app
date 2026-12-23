import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { environment } from '../../../environments';
import { ItemDao } from '../../agents/dao/item.dao';
import { HeldWorkService } from '../../agents/services/held-work.service';
import { eventLoopSlicer } from '../../agents/utils/event-loop-slices';
import { UsageEventDao } from '../dao/usage-event.dao';

/**
 * Bumped to have the boot sweep run again. 2: failed and stopped turns' own
 * time (`unfinishedMs`) is filed too.
 */
export const HELD_WORK_VERSION = 2;

/**
 * Retires the boot sweep once it has run to the end — a file in the userData
 * dir holding {@link HELD_WORK_VERSION}, on `WallWorkService`'s pattern. Every
 * turn settled since is recorded live.
 */
export const HELD_WORK_MARKER_FILE = 'held-work-measured';

/**
 * Files, for the turns that ended before it was recorded, how long cards held
 * each CLI-timed turn and how long failed and stopped turns worked: each such
 * run's per-agent figures (`HeldWorkService.catchUpRun`) and its ledger rows'
 * `heldMs`, which only fills rows holding none. Only runs that still have
 * their rows can be measured; a deleted run's ledger rows keep no hold.
 */
@Injectable()
export class HeldWorkSweepService {
  private readonly logger = new Logger(HeldWorkSweepService.name);

  private readonly markerPath: string;

  constructor(
    private readonly heldWork: HeldWorkService,
    private readonly usageDao: UsageEventDao,
    private readonly itemDao: ItemDao,
    private readonly em: EntityManager,
    /** Test seam only — nothing in the app passes it. */
    @Optional() markerPath?: string,
  ) {
    this.markerPath =
      markerPath ?? join(environment.userDataDir, HELD_WORK_MARKER_FILE);
  }

  /** One run's holds, on its agents' rows and on its ledger rows. */
  async sweepRun(runId: string): Promise<number> {
    const em = this.em.fork();
    const holds = await this.heldWork.catchUpRun(runId, em);
    return this.usageDao.fillHeld(
      runId,
      new Map([...holds].map(([seq, hold]) => [seq, hold.heldMs])),
      em,
    );
  }

  /**
   * The boot entry point: every run that ever raised a card or ended a turn in
   * an `error` or a Stop, once. Never
   * throws. A run that fails is logged and skipped, and keeps the marker
   * unwritten so the next launch tries again; both writes only ever raise a
   * hold to the one measured, so a re-run changes nothing already filed.
   */
  async sweepAllQuietly(): Promise<void> {
    try {
      if ((await this.sweptVersion()) === HELD_WORK_VERSION) {
        return;
      }
      const runIds = await this.itemDao.runIdsWithKinds(
        ['approval_request', 'error', 'turn_cancelled'],
        this.em.fork(),
      );
      let failed = 0;
      let filled = 0;
      const slice = eventLoopSlicer();
      for (const runId of runIds) {
        try {
          filled += await this.sweepRun(runId);
        } catch (err) {
          failed += 1;
          this.logger.warn(
            `card-held time for run ${runId} not measured: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
        await slice();
      }
      if (filled > 0) {
        this.logger.log(
          `card-held time filed on ${filled} ledger row(s) of ${runIds.length} run(s)`,
        );
      }
      if (failed === 0) {
        await writeFile(this.markerPath, String(HELD_WORK_VERSION), 'utf8');
      }
    } catch (err) {
      this.logger.warn(
        `card-held time sweep failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async sweptVersion(): Promise<number | null> {
    try {
      const version = Number.parseInt(
        await readFile(this.markerPath, 'utf8'),
        10,
      );
      return Number.isNaN(version) ? null : version;
    } catch {
      return null;
    }
  }
}
