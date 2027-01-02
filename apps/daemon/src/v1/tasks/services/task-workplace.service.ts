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
import { isChatTeamRun } from '../../agents/utils/run-kind';
import { isFolderGone } from '../../agents/utils/turn-folder';
import { namedPlace } from '../../machines/utils/machine-location';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { taskIdOfWorktree } from '../../projects/utils/task-worktree';
import { Run } from '../../runs/entity/run.entity';
import { type AgentKind, isTerminalRunStatus } from '../../runs/runs.types';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { triggerMemberId } from '../../teams/utils/team-roster';
import { readTeamSnapshot } from '../../teams/utils/team-snapshot';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import type {
  ResolvedRunTarget,
  RunTargetResolution,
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
   * The folder a card's run is made from: its own, else its project's. A card
   * begun in a worktree of its own goes on there after its project moves to
   * another repository (user decision), so that worktree's repository answers.
   */
  async folderOf(
    task: Pick<Task, 'id' | 'folder' | 'worktreePath'>,
    project: { folder: string },
  ): Promise<string> {
    if (task.folder !== null) {
      return task.folder;
    }
    const begun =
      task.worktreePath !== null &&
      taskIdOfWorktree(task.worktreePath) === task.id
        ? await mainRepositoryOfWorktree(join(this.worktreesRoot, task.id))
        : null;
    return begun === null || begun === (await repositoryRootOf(project.folder))
      ? project.folder
      : begun;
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
    return (await this.cardPlaceOf(task, project, em)) !== null;
  }

  /** The machine the card's next run goes to; null for this Mac, and for a card that names nobody. */
  async cardPlaceOf(
    task: Task,
    project: Project,
    em: EntityManager,
  ): Promise<string | null> {
    const { target, places } = await this.targetOf(task, project, em);
    return isRunTargetProblem(target)
      ? null
      : this.locationOf(target, project, places);
  }

  private async targetOf(
    task: Task,
    project: Project,
    em: EntityManager,
  ): Promise<{
    target: RunTargetResolution;
    /** What the card and its initiative say of where it works, nearest first. */
    places: (string | null | undefined)[];
  }> {
    const epic =
      task.parentId === null
        ? null
        : await this.taskDao.getById(task.parentId, em);
    return {
      target: resolveRunTarget([
        task,
        ...epicLevel(epic),
        projectLevel(project),
      ]),
      places: [task.location, epic?.location],
    };
  }

  /**
   * The machine a run for `target` goes to; null for this Mac. What the press,
   * card or schedule names decides (`named`, nearest first), else its saved
   * agent's own place, else the project's. A place of a machine that is gone
   * stays named, so the start says so rather than running here.
   */
  async locationOf(
    target: ResolvedRunTarget,
    project: { id: string; location: string | null },
    named: readonly (string | null | undefined)[] = [],
  ): Promise<string | null> {
    for (const place of named) {
      const said = namedPlace(place);
      if (said !== undefined) {
        return said;
      }
    }
    const own =
      target.kind === 'saved-agent'
        ? await this.overlays.locationOf(target.agentId, project.id)
        : null;
    return own ?? namedPlace(project.location) ?? null;
  }

  /**
   * The card's own run, when a press for `target` goes on in it. Not one never
   * made, deleted, archived or still working, one made for another target, or
   * one that works somewhere other than `target` does now.
   */
  async resumableRun(
    task: Task,
    target: ResolvedRunTarget,
    location: string | null,
    em: EntityManager,
  ): Promise<Run | null> {
    if (task.runId === null) {
      return null;
    }
    const run = await this.runDao.getById(task.runId, em);
    if (
      !run ||
      run.archivedAt !== null ||
      !isTerminalRunStatus(run.status) ||
      run.location !== location ||
      !(await this.isRunOf(run, target, task.projectId))
    ) {
      return null;
    }
    return run;
  }

  /**
   * Whether `run` was made for what `target` means in this project: the same
   * team (the one based on it that worked, when the run recorded one), the
   * same saved agent, or a chat on the same CLI.
   */
  private async isRunOf(
    run: Run,
    target: ResolvedRunTarget,
    projectId: string,
  ): Promise<boolean> {
    switch (target.kind) {
      case 'team': {
        const here = await this.overlays.teamHere(target.teamSlug, projectId);
        return run.teamChild === null
          ? run.teamId === here.base
          : run.teamChild === here.slug;
      }
      case 'saved-agent':
        return (
          run.agentId !== null &&
          run.agentId ===
            (await this.overlays.agentHere(target.agentId, projectId))
        );
      case 'agent':
        return chatCliOf(run) === target.agentKind;
    }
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
    const folder = await this.folderOf(task, project);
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
        continues: true,
        workingThreads: [],
        existing:
          run.cwd === null || isFolderGone(run.cwd)
            ? null
            : await threadFolderOf(run.cwd),
        location: null,
      };
    }
    resolveTaskFolder(folder);
    const { target, places } = await this.targetOf(task, project, em);
    const location = isRunTargetProblem(target)
      ? null
      : await this.locationOf(target, project, places);
    const continues =
      !isRunTargetProblem(target) &&
      (await this.resumableRun(task, target, location, em)) !== null;
    if (location !== null) {
      return {
        place: 'machine',
        folder,
        ...state,
        continues,
        workingThreads: [],
        existing: null,
        location,
      };
    }
    if (!this.usesCheckout(task, project, checkout)) {
      return {
        place: 'worktree',
        folder,
        ...state,
        continues,
        workingThreads: [],
        existing: await this.standingCopyOf(task.id, folder),
        location: null,
      };
    }
    return {
      place: 'checkout',
      folder,
      ...state,
      continues,
      workingThreads: await this.threadsAtWorkIn(root, task.runId),
      existing: null,
      location: null,
    };
  }
}

/** The CLI a chat runs on, one that called agents since included; null for a run of a team or a saved agent. */
function chatCliOf(run: Run): AgentKind | null {
  if (run.teamId === null) {
    return run.agentKind;
  }
  const team = isChatTeamRun(run) ? readTeamSnapshot(run.teamSnapshot) : null;
  const lead = team === null ? null : triggerMemberId(team);
  return team?.members.find((member) => member.id === lead)?.agent ?? null;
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
