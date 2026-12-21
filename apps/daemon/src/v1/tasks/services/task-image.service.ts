import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import type { LocalImageWire } from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { LocalImageService } from '../../agents/services/local-image.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import { TaskDao } from '../dao/task.dao';
import { cardFileRoots } from '../utils/card-file-roots';
import { TaskAttachmentService } from './task-attachment.service';

/**
 * A picture a card's description or report shows, read back for its panel —
 * which a paired device opens too. Only from the card's own stored files and
 * the folders a file may be copied onto the card from ({@link cardFileRoots});
 * a picture anywhere else is refused, and the panel shows its reference.
 */
@Injectable()
export class TaskImageService {
  constructor(
    private readonly em: EntityManager,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
    private readonly runDao: RunDao,
    private readonly attachments: TaskAttachmentService,
    private readonly localImages: LocalImageService,
  ) {}

  async read(taskId: string, path: string): Promise<LocalImageWire> {
    return this.localImages.readWithin(path, await this.rootsOf(taskId));
  }

  /** The folders a card's files are read from without a question, the card's own first. */
  async rootsOf(taskId: string): Promise<string[]> {
    const em = this.em.fork();
    const task = await this.taskDao.getById(taskId, em);
    if (task === null) {
      throw new NotFoundException('TASK_NOT_FOUND', `task ${taskId} not found`);
    }
    const project = await this.projectDao.getById(task.projectId, em);
    const run =
      task.runId === null ? null : await this.runDao.getById(task.runId, em);
    return [
      this.attachments.directoryOf(task.id),
      ...cardFileRoots(run?.cwd ?? null, project?.folder ?? null, task),
    ];
  }
}
