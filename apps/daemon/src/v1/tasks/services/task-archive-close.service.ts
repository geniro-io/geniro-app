import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { BadRequestException, BaseException } from '@packages/common';

import type { CardClose } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { ChatService } from '../../agents/services/chat.service';
import { TaskDao } from '../dao/task.dao';
import { isClosedStatus } from '../tasks.types';
import { TaskSettleService } from './task-settle.service';
import { TasksService } from './tasks.service';

/**
 * The board card an archive closes with its thread. The archive claims it
 * before it stops anything, so the stopped turn's ending cannot put the card
 * back to To do ahead of its move, and moves it only once the thread is filed:
 * a refused archive leaves the card's stored state alone.
 */
@Injectable()
export class TaskArchiveCloseService implements OnModuleInit {
  private readonly logger = new Logger(TaskArchiveCloseService.name);

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly taskDao: TaskDao,
    private readonly tasks: TasksService,
    private readonly settle: TaskSettleService,
    private readonly chats: ChatService,
  ) {}

  onModuleInit(): void {
    this.chats.useCardCloser((runId, taskId) => this.claim(runId, taskId));
  }

  async claim(runId: string, taskId: string): Promise<CardClose> {
    const em = this.em.fork();
    const run = await this.runDao.getById(runId, em);
    const task = await this.taskDao.getById(taskId, em);
    if (run?.taskId !== taskId || task?.runId !== runId) {
      throw new BadRequestException(
        'TASK_LINK_CHANGED',
        'the card is no longer linked to this thread',
      );
    }
    if (!this.tasks.claimClose(taskId)) {
      throw new BadRequestException(
        'TASK_CLOSE_IN_PROGRESS',
        'the card is already being closed',
      );
    }
    return {
      close: () => this.close(runId, taskId),
      release: () => this.release(taskId),
    };
  }

  /** From whatever column the card is in by now: its agent, or a person, may have moved it. */
  private async close(runId: string, taskId: string): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      const task = await this.taskDao.getById(taskId, this.em.fork());
      if (task === null || isClosedStatus(task.status)) {
        return;
      }
      if (task.runId !== runId) {
        throw new BadRequestException(
          'TASK_LINK_CHANGED',
          'the card is no longer linked to this thread',
        );
      }
      try {
        await this.tasks.moveStatus(taskId, { from: task.status, to: 'done' });
        return;
      } catch (err) {
        const lostRace =
          err instanceof BaseException &&
          err.errorCode === 'TASK_STATUS_CONFLICT';
        if (!lostRace || attempt > 0) {
          throw err;
        }
      }
    }
  }

  private async release(taskId: string): Promise<void> {
    const held = this.tasks.releaseClose(taskId);
    if (held === null) {
      return;
    }
    await this.settle
      .settle(held.runId, held.status, held.from)
      .catch((error: unknown) => {
        this.logger.warn(
          `could not settle task ${taskId} after its archive: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      });
  }
}
