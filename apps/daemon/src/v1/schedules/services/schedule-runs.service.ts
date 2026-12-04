import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger } from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatService } from '../../agents/services/chat.service';
import { RunLiveWork } from '../../agents/services/run-live-work.service';
import type { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus } from '../../runs/runs.types';
import { ScheduleFireDao } from '../dao/schedule-fire.dao';
import { SCHEDULE_KEPT_CHATS } from '../schedules.types';

/**
 * What a schedule asks of the chats it opened: whether the last one is still
 * at work, and which old ones to put away.
 */
@Injectable()
export class ScheduleRunsService {
  private readonly logger = new Logger(ScheduleRunsService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly fireDao: ScheduleFireDao,
    private readonly approvals: ApprovalRegistry,
    private readonly liveWork: RunLiveWork,
    private readonly chats: ChatService,
  ) {}

  /**
   * Whether a run is still working or waiting on the user: not settled, still
   * holding work outside a turn, or holding a question or an approval nobody
   * has answered. `RunStatus` has no waiting value, so the waiting halves are
   * asked of the row and the registry.
   */
  isBusy(run: Run): boolean {
    return (
      !isTerminalRunStatus(run.status) ||
      this.liveWork.heldBy(run.id) !== null ||
      run.pendingQuestion !== null ||
      this.approvals.listByRun(run.id).length > 0
    );
  }

  /** Whether the chat a schedule opened last is still at work. */
  async previousRunBusy(
    scheduleId: string,
    em: EntityManager = this.em.fork(),
  ): Promise<boolean> {
    const fire = await this.fireDao.latestWithRun(scheduleId, em);
    if (fire === null || fire.runId === null) {
      return false;
    }
    const run = await this.runDao.getById(fire.runId, em);
    return run !== null && run.archivedAt === null && this.isBusy(run);
  }

  /**
   * Archive a schedule's chats past the newest few — only ones that are
   * settled, idle and already seen, since archiving stops a running run and
   * hides one the user has not read.
   */
  async archiveBeyondKept(scheduleId: string): Promise<void> {
    const fires = await this.fireDao.listWithRuns(scheduleId);
    const em = this.em.fork();
    for (const fire of fires.slice(SCHEDULE_KEPT_CHATS)) {
      const run =
        fire.runId === null ? null : await this.runDao.getById(fire.runId, em);
      if (run === null || run.archivedAt !== null || this.isBusy(run)) {
        continue;
      }
      if (
        run.attentionAt !== null &&
        (run.seenAt === null || run.seenAt < run.attentionAt)
      ) {
        continue;
      }
      try {
        await this.chats.archive(run.id);
      } catch (error) {
        this.logger.warn(
          `could not archive scheduled chat ${run.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
