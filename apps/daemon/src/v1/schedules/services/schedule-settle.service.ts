import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { interruptionOf } from '../../agents/utils/run-interruption';
import { rateLimitEndingOf } from '../../agents/utils/run-rate-limit';
import { isTerminalRunStatus, type RunStatus } from '../../runs/runs.types';
import { ScheduleFireDao } from '../dao/schedule-fire.dao';
import { ScheduleEventBus } from './schedule-events.bus';
import { ScheduleFiresService } from './schedule-fires.service';
import { SchedulesService } from './schedules.service';

/**
 * How a scheduled run ended, as its schedule counts it. Only the run's FIRST
 * ending settles its fire: the chat is ordinary and the user may carry it on,
 * and a later turn's ending says nothing about the scheduled one.
 */
@Injectable()
export class ScheduleSettleService implements OnModuleInit {
  private readonly logger = new Logger(ScheduleSettleService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly bus: AgentEventBus,
    private readonly runDao: RunDao,
    private readonly itemDao: ItemDao,
    private readonly adapters: AgentAdapterRegistry,
    private readonly fireDao: ScheduleFireDao,
    private readonly schedules: SchedulesService,
    private readonly fires: ScheduleFiresService,
    private readonly events: ScheduleEventBus,
  ) {}

  onModuleInit(): void {
    this.bus.allStatuses().subscribe((event) => {
      if (
        event.status === null ||
        event.status === undefined ||
        !isTerminalRunStatus(event.status)
      ) {
        return;
      }
      void this.settle(event.runId, event.status).catch((error: unknown) => {
        this.logger.warn(
          `could not settle the scheduled run ${event.runId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    });
  }

  /**
   * Settle the fire a run was opened for. A completion clears the schedule's
   * failure streak; a failure grows it unless a usage limit or the daemon
   * stopping cut the run off; a Stop moves neither.
   */
  async settle(runId: string, status: RunStatus): Promise<void> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    if (run === null || run.scheduleFireId === null) {
      return;
    }
    const fire = await this.fireDao.read(run.scheduleFireId, em);
    if (fire === null) {
      return;
    }
    // The run names its fire before the fire names its run: a daemon that
    // stopped between the two leaves the fire unlinked, and a fire with no run
    // would read as finished to the worktree oracle under a live chat.
    if (fire.runId === null) {
      await this.fireDao.linkRun(fire.id, runId);
    }
    if (fire.state !== 'started') {
      return;
    }
    if (status !== 'failed') {
      if (
        await this.fireDao.transition(fire.id, 'started', {
          state: 'done',
          reason: status === 'cancelled' ? 'stopped' : null,
        })
      ) {
        if (status === 'completed') {
          await this.schedules.recordSuccess(fire.scheduleId);
        }
        this.events.publish({ scheduleId: fire.scheduleId, reason: 'settled' });
      }
      return;
    }
    const interrupted =
      (await interruptionOf(this.itemDao, runId, em)) !== null;
    const limited =
      !interrupted &&
      (await rateLimitEndingOf(
        this.itemDao,
        this.adapters,
        runId,
        run.agentKind,
        em,
      )) !== null;
    const reason = interrupted
      ? 'cut off when Geniro stopped'
      : limited
        ? 'usage limit reached'
        : null;
    if (
      !(await this.fireDao.transition(fire.id, 'started', {
        state: 'failed',
        reason,
      }))
    ) {
      return;
    }
    if (interrupted || limited) {
      this.events.publish({ scheduleId: fire.scheduleId, reason: 'settled' });
      return;
    }
    await this.fires.countFailure(fire.scheduleId);
  }
}
