import { Injectable, type OnModuleInit } from '@nestjs/common';

import { ProjectEventBus } from '../../projects/services/project-events.bus';
import type { Task } from '../entity/task.entity';
import type { TaskStatus } from '../tasks.types';
import { TaskEventBus } from './task-events.bus';

interface RefusedStart {
  projectId: string;
  status: TaskStatus;
  reason: string;
  /** What the refused start was made from; a card made from anything else is tried again. */
  startedFrom: string;
}

/**
 * The cards whose autopilot start was refused for a reason waiting does not
 * change (a 4xx other than a 409), left alone until a person does something
 * about them: the card, or the run settings of its project or team, changes;
 * the card leaves its column, which a Run press does too; the project's
 * autopilot is switched; or the app restarts, which is why this is kept in
 * memory only.
 */
@Injectable()
export class RefusedStartsService implements OnModuleInit {
  private readonly held = new Map<string, RefusedStart>();

  constructor(
    private readonly taskEvents: TaskEventBus,
    private readonly projectEvents: ProjectEventBus,
  ) {}

  onModuleInit(): void {
    this.taskEvents.allChanges().subscribe(({ taskId, status, reason }) => {
      const start = this.held.get(taskId);
      if (
        start !== undefined &&
        (start.status !== status || reason === 'deleted')
      ) {
        this.held.delete(taskId);
      }
    });
    this.projectEvents.autopilotSwitches().subscribe((projectId) => {
      for (const [taskId, start] of this.held) {
        if (start.projectId === projectId) {
          this.held.delete(taskId);
        }
      }
    });
  }

  hold(
    task: Pick<Task, 'id' | 'projectId' | 'status'>,
    refused: Pick<RefusedStart, 'reason' | 'startedFrom'>,
  ): void {
    this.held.set(task.id, {
      projectId: task.projectId,
      status: task.status,
      ...refused,
    });
  }

  /** Why this card is held, or null when it is not or no longer. */
  reasonOf(taskId: string, startedFrom: string): string | null {
    const start = this.held.get(taskId);
    if (start === undefined) {
      return null;
    }
    if (start.startedFrom !== startedFrom) {
      this.held.delete(taskId);
      return null;
    }
    return start.reason;
  }
}
