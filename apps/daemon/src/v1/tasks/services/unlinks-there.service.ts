import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { RunDao } from '../../agents/dao/run.dao';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { machineIdOf } from '../../machines/utils/machine-location';
import { TaskDao } from '../dao/task.dao';
import { tellsOfTracker, withTrackerUnlinked } from '../utils/task-prompt';
import { trackerOf } from '../utils/task-tracker';
import { TasksService } from './tasks.service';

const AGAIN_MS = 60_000;

/**
 * Tells the threads of cards that work on other machines what an Unlink took
 * back, until each machine has taken it. Nothing is kept of what is owed: a
 * thread whose block still tells of an issue its card has no more is owed it.
 */
@Injectable()
export class UnlinksThereService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(UnlinksThereService.name);
  private telling: Promise<void> | null = null;
  private isAskedAgain = false;
  private again: NodeJS.Timeout | null = null;
  private stop: () => void = () => undefined;

  constructor(
    private readonly em: EntityManager,
    private readonly tasks: TasksService,
    private readonly taskDao: TaskDao,
    private readonly runDao: RunDao,
    private readonly acts: MachineActs,
    private readonly links: MachineLinks,
  ) {}

  onApplicationBootstrap(): void {
    this.tasks.tellUnlinksThere = () => void this.tell();
    this.stop = this.links.onChanged(() => void this.tell());
  }

  onModuleDestroy(): void {
    this.stop();
    clearTimeout(this.again ?? undefined);
  }

  /** Resolves once whatever was owed at this call was tried; never rejects. */
  async tell(): Promise<void> {
    this.isAskedAgain = true;
    this.telling ??= this.tellWhileAsked().finally(() => {
      this.telling = null;
    });
    await this.telling;
  }

  private async tellWhileAsked(): Promise<void> {
    while (this.isAskedAgain) {
      this.isAskedAgain = false;
      await this.tellAll().catch((error: unknown) => this.later(error));
    }
  }

  private async tellAll(): Promise<void> {
    const threads = (await this.runDao.cardThreadsElsewhere()).filter(
      ({ location, taskInstructions }) =>
        tellsOfTracker(taskInstructions) &&
        this.links.open(machineIdOf(location) ?? '') !== null,
    );
    await Promise.all(
      threads.map(({ id, taskId, taskInstructions }) =>
        this.tellOne(id, taskId, taskInstructions).catch((error: unknown) =>
          this.later(error),
        ),
      ),
    );
  }

  private async tellOne(
    runId: string,
    taskId: string,
    block: string,
  ): Promise<void> {
    const known = await this.taskDao.getById(taskId, this.em.fork());
    if (known === null || trackerOf(known) !== null) {
      return;
    }
    await this.tasks.tellThere(runId, taskId, async (card) => {
      if (trackerOf(card) !== null) {
        return;
      }
      const text = withTrackerUnlinked(block);
      await this.acts.ask(runId, { kind: 'taskInstructions', text });
      await this.runDao.setTaskInstructions(runId, text);
    });
  }

  private later(error: unknown): void {
    this.logger.warn(
      `an Unlink was not told to a thread yet: ${String(error)}`,
    );
    this.again ??= setTimeout(() => {
      this.again = null;
      void this.tell();
    }, AGAIN_MS).unref();
  }
}
