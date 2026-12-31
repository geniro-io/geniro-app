import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import { Injectable, Optional } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { RunDao } from '../../agents/dao/run.dao';
import { RunLiveWork } from '../../agents/services/run-live-work.service';
import {
  type CheckoutState,
  checkoutStateOf,
  mainRepositoryOfWorktree,
  repositoryRootOf,
} from '../../agents/utils/repository-root';
import { isFolderGone } from '../../agents/utils/turn-folder';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import type {
  TaskExistingFolder,
  TaskWorkplaceWire,
  WorkingThread,
} from '../tasks.types';
import { isRunAttached } from '../utils/run-attached';
import { isRunTargetProblem, resolveRunTarget } from '../utils/run-target';
import { resolveTaskFolder } from '../utils/task-folder';
import { taskWorktreesRoot } from '../utils/task-worktree';
import { epicLevel, projectLevel } from '../utils/worker';

/** Where a card's run works: a worktree of its own, or the checkout its folder already is. */
@Injectable()
export class TaskWorkplaceService {
  private readonly worktreesRoot: string;

  constructor(
    private readonly em: EntityManager,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
    private readonly runDao: RunDao,
    private readonly liveWork: RunLiveWork,
    private readonly overlays: TeamOverlayService,
    /** Test seam only — nothing in the app passes it. */
    @Optional() worktreesRoot?: string,
  ) {
    this.worktreesRoot = worktreesRoot ?? taskWorktreesRoot();
  }

  /**
   * Whether the card's next run works in `checkout`, its folder's own. A folder
   * in no repository always does, whatever the option says: no worktree can be
   * cut from it. Elsewhere a card whose worktree still stands keeps it.
   */
  usesCheckout(
    task: { id: string; createWorktree: boolean | null },
    project: { createWorktree: boolean },
    checkout: Pick<CheckoutState, 'cutsWorktrees'>,
  ): boolean {
    return (
      !checkout.cutsWorktrees ||
      (!(task.createWorktree ?? project.createWorktree) &&
        !existsSync(join(this.worktreesRoot, task.id)))
    );
  }

  /** The threads at work in the checkout at `root` ({@link checkoutStateOf}), `exceptRunId`'s left out. */
  async threadsAtWorkIn(
    root: string,
    exceptRunId: string | null,
  ): Promise<WorkingThread[]> {
    const placed = (await this.runDao.placedUnder(root, this.em.fork())).filter(
      (run) =>
        run.id !== exceptRunId &&
        (run.status === 'running' || this.liveWork.heldBy(run.id) !== null),
    );
    const roots = new Map<string, string>();
    for (const cwd of new Set(placed.map((run) => run.cwd))) {
      if (cwd !== null) {
        roots.set(cwd, (await checkoutStateOf(cwd)).root);
      }
    }
    return placed
      .filter((run) => run.cwd !== null && roots.get(run.cwd) === root)
      .map((run) => ({
        runId: run.id,
        title: run.title,
        taskIdentifier: run.taskIdentifier,
      }));
  }

  /** Whether the card's own agent works on another machine; a press that names another worker is asked again at its start. */
  async worksElsewhere(
    task: Task,
    project: Project,
    em: EntityManager,
  ): Promise<boolean> {
    const epic =
      task.parentId === null
        ? null
        : await this.taskDao.getById(task.parentId, em);
    const target = resolveRunTarget([
      task,
      ...epicLevel(epic),
      projectLevel(project),
    ]);
    return (
      !isRunTargetProblem(target) &&
      target.kind === 'saved-agent' &&
      (await this.overlays.worksElsewhere(target.agentId, project.id))
    );
  }

  /** The copy a run would go into, as main's `prepareWorktree` continues one: a worktree of the folder's repository with a branch out. */
  private async standingCopyOf(
    taskId: string,
    folder: string,
  ): Promise<TaskExistingFolder | null> {
    const copy = join(this.worktreesRoot, taskId);
    const worktreeOf = await mainRepositoryOfWorktree(copy);
    if (
      worktreeOf === null ||
      worktreeOf !== (await repositoryRootOf(folder))
    ) {
      return null;
    }
    const { branch } = await checkoutStateOf(copy);
    // A finished card's copy may be removed meanwhile.
    const real = await realpath(copy).catch(() => null);
    return branch === null || real === null
      ? null
      : { folder: real, worktreeOf, branch };
  }

  async read(taskId: string): Promise<TaskWorkplaceWire> {
    const em = this.em.fork();
    const task = await this.taskDao.getById(taskId, em);
    const project =
      task === null ? null : await this.projectDao.getById(task.projectId, em);
    if (task === null || project === null) {
      throw new NotFoundException(
        'TASK_NOT_FOUND',
        `no task with id ${taskId}`,
      );
    }
    const folder = task.folder ?? project.folder;
    const checkout = await checkoutStateOf(folder);
    const { root, ...state } = checkout;
    const run =
      task.runId === null || task.runAttachedAt === null
        ? null
        : await this.runDao.getById(task.runId, em);
    if (run !== null && isRunAttached(task, run.archivedAt !== null)) {
      return {
        place: 'thread',
        folder,
        ...state,
        workingThreads: [],
        existing:
          run.cwd === null || isFolderGone(run.cwd)
            ? null
            : await threadFolderOf(run.cwd),
      };
    }
    resolveTaskFolder(folder);
    if (await this.worksElsewhere(task, project, em)) {
      return {
        place: 'machine',
        folder,
        ...state,
        workingThreads: [],
        existing: null,
      };
    }
    if (!this.usesCheckout(task, project, checkout)) {
      return {
        place: 'worktree',
        folder,
        ...state,
        workingThreads: [],
        existing: await this.standingCopyOf(task.id, folder),
      };
    }
    return {
      place: 'checkout',
      folder,
      ...state,
      workingThreads: await this.threadsAtWorkIn(root, task.runId),
      existing: null,
    };
  }
}

async function threadFolderOf(cwd: string): Promise<TaskExistingFolder> {
  return {
    folder: cwd,
    worktreeOf: await mainRepositoryOfWorktree(cwd),
    branch: (await checkoutStateOf(cwd)).branch,
  };
}

/** Whose work a card waits for, as the board and a refusal name it. */
export function workingThreadsText(threads: readonly WorkingThread[]): string {
  const [first] = threads;
  if (first === undefined) {
    return 'nothing is working in this task’s folder';
  }
  const name =
    first.title === null || first.title.trim() === ''
      ? 'an untitled thread'
      : `"${first.title}"`;
  const others = threads.length - 1;
  return others === 0
    ? `${name} is working in this task’s folder`
    : `${name} and ${others} more ${others === 1 ? 'thread' : 'threads'} are working in this task’s folder`;
}
