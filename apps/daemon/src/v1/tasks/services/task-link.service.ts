import { randomUUID } from 'node:crypto';
import { basename, dirname } from 'node:path';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  BaseException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import type {
  AttachBriefDelivery,
  HostRowWire,
  TaskAttachAnswer,
  TaskDetachAnswer,
} from '../../agents/chat.types';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ChatService } from '../../agents/services/chat.service';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { TaskLinkBroker } from '../../agents/services/task-link.broker';
import { agentFlagRunKindOf } from '../../agents/utils/agent-flags';
import { joinsRunningTurn } from '../../agents/utils/follow-up-joins';
import { checkedOutBranchOf } from '../../agents/utils/repository-root';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import { taskIdentifier } from '../../projects/utils/project-key';
import type { Run } from '../../runs/entity/run.entity';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { runsUnattended } from '../../teams/utils/unattended';
import { TaskDao } from '../dao/task.dao';
import type { Task } from '../entity/task.entity';
import type { TaskStatus } from '../tasks.types';
import { landsInArmedIntake } from '../utils/armed-intake';
import { composeLabelInstructions } from '../utils/label-instructions-prompt';
import { parseTaskFiles } from '../utils/task-files';
import {
  composeTaskInstructions,
  composeTaskPrompt,
} from '../utils/task-prompt';
import { findTaskByRef, heldCardOf } from '../utils/task-refs';
import { trackerOf } from '../utils/task-tracker';
import { taskWorktreesRoot } from '../utils/task-worktree';
import { LabelInstructionsService } from './label-instructions.service';
import { TasksService } from './tasks.service';

/** A plain-sentence refusal of an attach or a detach. */
export class TaskLinkRefusal extends Error {}

const COLUMNS_KEPT: readonly TaskStatus[] = ['in_progress', 'in_review'];

/**
 * Links a board card to a thread that is already running (`attach_task`) and
 * unlinks it (`detach_task`). The link is the same edge a card start writes
 * (`Run.taskId` ↔ `Task.runId`), marked by `Task.runAttachedAt`; the thread
 * keeps working where it is, and no worktree is prepared for the card.
 */
@Injectable()
export class TaskLinkService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TaskLinkService.name);
  private readonly worktreesRoot = taskWorktreesRoot();
  private uninstall: (() => void) | null = null;
  private readonly linking = new Set<string>();

  constructor(
    private readonly em: EntityManager,
    private readonly runDao: RunDao,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
    private readonly tasks: TasksService,
    private readonly labelInstructions: LabelInstructionsService,
    private readonly chats: ChatService,
    private readonly executor: TeamExecutorService,
    private readonly adapters: AgentAdapterRegistry,
    private readonly processes: ProcessRegistry,
    private readonly broker: TaskLinkBroker,
    private readonly acts: MachineActs,
  ) {
    this.acts.answers('taskInstructions', async (runId, { text }) => {
      const { cwd } = await this.writeHere(runId, text);
      return {
        written: true,
        branch: cwd === null ? null : await checkedOutBranchOf(cwd),
      };
    });
    this.acts.answers('taskBrief', async (runId, { label, text }) => {
      const run = await this.runDao.getById(runId, this.em.fork());
      return {
        delivery:
          run === null
            ? 'not_delivered'
            : await this.joinHere(run, label, text),
      };
    });
  }

  onModuleInit(): void {
    this.uninstall = this.broker.install({
      attach: (input) => refusedAsAnswer(() => this.attach(input)),
      detach: (input) => refusedAsAnswer(() => this.detach(input)),
    });
  }

  onModuleDestroy(): void {
    this.uninstall?.();
    this.uninstall = null;
  }

  async attach(input: {
    task: string;
    targetRunId: string;
    callerRunId: string;
  }): Promise<TaskAttachAnswer> {
    const em = this.em.fork();
    const run = await this.requireThread(input.targetRunId, em);
    const task = await this.resolveCard(input.task, run.projectId, em);
    return this.holdingThread(run.id, async () => {
      if (!this.tasks.claimStart(task.id)) {
        throw new TaskLinkRefusal(
          `${this.label(task, null)} is starting a run right now — try again once it has started.`,
        );
      }
      try {
        return await this.attachClaimed(task.id, run.id, input.callerRunId);
      } finally {
        this.tasks.releaseStart(task.id);
      }
    });
  }

  async detach(input: {
    task?: string;
    targetRunId: string;
  }): Promise<TaskDetachAnswer> {
    const run = await this.requireThread(
      input.targetRunId,
      this.em.fork(),
      true,
    );
    return this.holdingThread(run.id, () => this.detachHeld(run, input.task));
  }

  private async detachHeld(
    run: Run,
    taskRef: string | undefined,
  ): Promise<TaskDetachAnswer> {
    const em = this.em.fork();
    const held = await heldCardOf(
      run.id,
      { runDao: this.runDao, taskDao: this.taskDao },
      em,
    );
    if (held === null) {
      throw new TaskLinkRefusal('This thread works no board card.');
    }
    const project = await this.projectDao.getById(held.projectId, em);
    if (taskRef !== undefined) {
      const named = await this.resolveCard(taskRef, held.projectId, em);
      if (named.id !== held.id) {
        throw new TaskLinkRefusal(
          `This thread works ${this.label(held, project)}, not ${this.label(named, project)}.`,
        );
      }
    }
    if (held.runAttachedAt === null) {
      throw new TaskLinkRefusal(
        `${this.label(held, project)} was started from the board, so its thread cannot be detached from it — only a card attached with attach_task can.`,
      );
    }
    if (project !== null) {
      this.refuseArmedBoard(project, run);
    }
    if (!this.tasks.claimStart(held.id)) {
      throw new TaskLinkRefusal(
        `${this.label(held, project)} is starting a run right now — try again once it has started.`,
      );
    }
    try {
      await this.em.fork().transactional(async (tx) => {
        const card = await this.taskDao.getById(held.id, tx);
        const thread = await this.runDao.getById(run.id, tx);
        if (card === null || card.runId !== run.id || thread === null) {
          throw new TaskLinkRefusal(
            'The card changed meanwhile; nothing was detached.',
          );
        }
        card.runId = null;
        card.branch = null;
        card.worktreePath = null;
        card.runAttachedAt = null;
        card.attachedRunEnding = null;
        thread.taskId = null;
        thread.taskIdentifier = null;
      });
      try {
        await this.writeTaskInstructions(run, null);
      } catch (error) {
        if (!this.acts.isElsewhere(run.id)) {
          throw error;
        }
        this.logger.warn(
          `thread ${run.id} keeps the detached card’s block: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      this.tasks.announceInPlace(held);
      await this.announceRun(run);
      return {
        key: taskIdentifier(project?.taskKey ?? null, held.number),
        title: held.title,
        status: held.status,
      };
    } finally {
      this.tasks.releaseStart(held.id);
    }
  }

  private async attachClaimed(
    taskId: string,
    runId: string,
    callerRunId: string,
  ): Promise<TaskAttachAnswer> {
    const em = this.em.fork();
    const task = await this.taskDao.getById(taskId, em);
    const run = await this.runDao.getById(runId, em);
    if (task === null || run === null) {
      throw new TaskLinkRefusal('The card or the thread is gone.');
    }
    const project = await this.projectDao.getById(task.projectId, em);
    if (project === null) {
      throw new TaskLinkRefusal(
        `The project of ${this.label(task, null)} is gone.`,
      );
    }
    const label = this.label(task, project);
    await this.refuse(task, project, run, label, em);

    const from = task.status;
    const to =
      COLUMNS_KEPT.includes(from) || landsInArmedIntake(project, 'in_progress')
        ? from
        : 'in_progress';
    const identifier = taskIdentifier(project.taskKey, task.number);
    const labels = composeLabelInstructions(
      await this.labelInstructions.forTask(task),
    );
    const elsewhere = this.acts.isElsewhere(run.id);
    const writeBlock = () => {
      const write = (card: Task) =>
        this.writeTaskInstructions(
          run,
          composeTaskInstructions(
            labels,
            run.teamId === null ? 'agent' : 'team',
            { identifier, title: task.title },
            null,
            task.parentId !== null,
            trackerOf(card),
          ),
        );
      return elsewhere
        ? this.tasks.tellThere(run.id, task.id, write)
        : this.tasks.withCurrentCard(task.id, write);
    };
    // Before anything is linked: a server that does not answer leaves the card as it was.
    const there = elsewhere ? await writeBlock() : null;
    // A chat of a server holds its folder there, so it says which branch is out.
    const branch =
      there !== null
        ? there.branch
        : run.cwd === null
          ? null
          : await checkedOutBranchOf(run.cwd);
    await this.em.fork().transactional(async (tx) => {
      const card = await this.taskDao.getById(task.id, tx);
      const thread = await this.runDao.getById(run.id, tx);
      const threadCard =
        thread === null
          ? null
          : await heldCardOf(
              thread.id,
              { runDao: this.runDao, taskDao: this.taskDao },
              tx,
            );
      if (
        card === null ||
        thread === null ||
        card.runId !== task.runId ||
        (threadCard !== null && threadCard.id !== card.id)
      ) {
        throw new TaskLinkRefusal(
          `${label} changed meanwhile; nothing was attached.`,
        );
      }
      card.runId = thread.id;
      card.worktreePath = thread.cwd;
      card.branch = branch;
      card.runAttachedAt = new Date();
      card.attachedRunEnding =
        thread.status === 'failed' || thread.status === 'cancelled'
          ? thread.status
          : null;
      card.stoppedAt = null;
      card.interruptedBy = null;
      card.prepareFailedAt = null;
      card.prepareFailedReason = null;
      card.prepareFailedCause = null;
      thread.taskId = card.id;
      thread.taskIdentifier = identifier;
    });

    if (!elsewhere) {
      await writeBlock();
    }
    const landed = await this.moveAttached(task, from, to);
    await this.announceRun(run);

    const brief = composeTaskPrompt(task, parseTaskFiles(task.attachments));
    const delivery =
      callerRunId === run.id
        ? 'answer'
        : await this.joinBrief(run, label, brief);
    return {
      key: identifier,
      title: task.title,
      from,
      to: landed,
      branch,
      folder: run.cwd,
      otherCardWorktree:
        run.cwd === null ? null : this.otherCardWorktree(run.cwd, task.id),
      delivery,
      brief: delivery === 'answer' ? brief : null,
    };
  }

  private async moveAttached(
    task: Task,
    from: TaskStatus,
    to: TaskStatus,
  ): Promise<TaskStatus> {
    if (to === from) {
      this.tasks.announceInPlace(task);
      return from;
    }
    try {
      return (await this.tasks.moveStatus(task.id, { from, to })).status;
    } catch (err) {
      if (
        !(err instanceof BaseException) ||
        err.errorCode !== 'TASK_STATUS_CONFLICT'
      ) {
        throw err;
      }
      const card = await this.taskDao.getById(task.id, this.em.fork());
      if (card === null) {
        throw err;
      }
      this.tasks.announceInPlace(card);
      return card.status;
    }
  }

  private async refuse(
    task: Task,
    project: Project,
    run: Run,
    label: string,
    em: EntityManager,
  ): Promise<void> {
    if (task.type === 'epic') {
      throw new TaskLinkRefusal(
        `${label} is an initiative: no thread works it as a task. Attach the thread to one of its tasks.`,
      );
    }
    if (run.projectId !== task.projectId) {
      throw new TaskLinkRefusal(
        `${label} belongs to project ${project.name}, and this thread does not — a card is attached only to a thread of its own project.`,
      );
    }
    const held = await heldCardOf(
      run.id,
      { runDao: this.runDao, taskDao: this.taskDao },
      em,
    );
    if (held !== null) {
      throw new TaskLinkRefusal(
        held.id === task.id
          ? `This thread already works ${label}.`
          : `This thread already works ${this.label(held, project)}; detach it first.`,
      );
    }
    if (task.runId !== null) {
      const holder = await this.runDao.getById(task.runId, em);
      if (holder !== null && holder.archivedAt === null) {
        throw new TaskLinkRefusal(
          `${label} is already worked by another thread (${holder.title ?? holder.id}); a card has one thread at a time.`,
        );
      }
    }
    if (task.startRequestedAt !== null) {
      throw new TaskLinkRefusal(
        `${label} has a start waiting for approval; answer or decline it first.`,
      );
    }
    this.refuseArmedBoard(project, run);
  }

  private refuseArmedBoard(project: Project, run: Run): void {
    if (project.autopilotEnabled && !runsUnattended(run)) {
      throw new TaskLinkRefusal(
        `Project ${project.name} has its autopilot armed, and this thread is not running in \`auto\` approval, so it may not change a card of that board. Nothing was changed.`,
      );
    }
  }

  private async holdingThread<T>(
    runId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    if (this.linking.has(runId)) {
      throw new TaskLinkRefusal(
        'Another card is being attached to or detached from this thread right now — try again once that has finished.',
      );
    }
    this.linking.add(runId);
    try {
      return await work();
    } finally {
      this.linking.delete(runId);
    }
  }

  /** A live, ordinary thread — never a system chat, whose own block attach would replace. */
  private async requireThread(
    runId: string,
    em: EntityManager,
    archivedToo = false,
  ): Promise<Run> {
    const run = await this.runDao.getById(runId, em);
    if (run === null) {
      throw new NotFoundException(
        'RUN_NOT_FOUND',
        `no thread with id ${runId}`,
      );
    }
    if (run.archivedAt !== null && !archivedToo) {
      throw new TaskLinkRefusal('This thread is archived; restore it first.');
    }
    const kind = agentFlagRunKindOf(run);
    if (kind !== 'chat' && kind !== 'team') {
      throw new TaskLinkRefusal(
        "This is one of Geniro's own chats (an analysis, a builder, a project chat or the command center), which works no board card.",
      );
    }
    return run;
  }

  private async resolveCard(
    ref: string,
    preferProjectId: string | null,
    em: EntityManager,
  ): Promise<Task> {
    const value = ref.trim();
    const found = await findTaskByRef(
      value,
      { projectDao: this.projectDao, taskDao: this.taskDao },
      em,
      preferProjectId ?? undefined,
    );
    if (Array.isArray(found)) {
      throw new TaskLinkRefusal(
        `${value} names a card in ${found.length} projects; pass the card id instead (ids: ${found.map((task) => task.id).join(', ')}).`,
      );
    }
    if (found === null) {
      throw new TaskLinkRefusal(
        `There is no card "${value}" — list_tasks finds cards by words, label or column.`,
      );
    }
    return found;
  }

  /** Written on the machine the thread runs on: a copy's row is overwritten by the next one. */
  private writeTaskInstructions(run: Run, text: string | null) {
    return this.acts.ask(run.id, { kind: 'taskInstructions', text });
  }

  /** A chat's block through its settings, a team run's on its row, read at the next pass. */
  private async writeHere(runId: string, text: string | null): Promise<Run> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      throw new NotFoundException('RUN_NOT_FOUND', `run ${runId} not found`);
    }
    if (run.teamId === null) {
      await this.chats.updateSettings(run.id, { taskInstructions: text });
    } else {
      await this.runDao.setTaskInstructions(run.id, text);
    }
    return run;
  }

  /**
   * Join the brief into the thread's running turn, where it runs; an idle thread
   * is not woken and reads its card when it next works.
   */
  private async joinBrief(
    run: Run,
    label: string,
    brief: string,
  ): Promise<AttachBriefDelivery> {
    try {
      const { delivery } = await this.acts.ask(run.id, {
        kind: 'taskBrief',
        label,
        text: brief,
      });
      return delivery;
    } catch (error) {
      this.logger.warn(
        `run ${run.id}: the attached card's brief was not delivered: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 'not_delivered';
    }
  }

  private async joinHere(
    run: Run,
    label: string,
    brief: string,
  ): Promise<AttachBriefDelivery> {
    const prompt = `[geniro] This thread now works the board card ${label}. Its brief:\n\n${brief}`;
    const row: HostRowWire = {
      severity: 'info',
      message: `Board card ${label} was attached to this thread.`,
      woke: false,
    };
    try {
      if (run.teamId !== null) {
        const joined = await this.executor.joinThreadMessage(run.id, {
          words: () => ({ prompt, row }),
          deliveryId: randomUUID(),
          overBudget: false,
          onDropped: () => undefined,
        });
        return joined === 'joined' ? 'joined' : 'not_delivered';
      }
      if (!this.processes.has(run.id) || !this.followsUpQuietly(run)) {
        return 'not_delivered';
      }
      await this.chats.sendMessage(run.id, prompt, [], {
        joinOnly: true,
        hostRow: row,
        deliveryId: randomUUID(),
      });
      return 'joined';
    } catch (error) {
      if (error instanceof ConflictException) {
        return 'not_delivered';
      }
      throw error;
    }
  }

  /** Whether the chat's CLI takes a message into its running turn without interrupting it. */
  private followsUpQuietly(run: Run): boolean {
    const followUp =
      run.agentKind === null
        ? undefined
        : this.adapters.all().get(run.agentKind)?.getConfig().followUp;
    return followUp !== undefined && joinsRunningTurn(followUp);
  }

  /** The other card's worktree a thread's folder is, directly under the worktrees folder. */
  private otherCardWorktree(folder: string, taskId: string): string | null {
    return dirname(folder) === this.worktreesRoot && basename(folder) !== taskId
      ? folder
      : null;
  }

  private announceRun(run: Run): Promise<void> {
    return run.teamId === null
      ? this.chats.announceRun(run.id)
      : this.executor.announceRun(run.id);
  }

  private label(task: Task, project: Project | null): string {
    const key = taskIdentifier(project?.taskKey ?? null, task.number);
    return key === null ? `"${task.title}"` : `${key} "${task.title}"`;
  }
}

async function refusedAsAnswer<T>(
  run: () => Promise<T>,
): Promise<T | { refused: string }> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof TaskLinkRefusal) {
      return { refused: err.message };
    }
    throw err;
  }
}
