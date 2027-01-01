import { existsSync } from 'node:fs';

import { EntityManager } from '@mikro-orm/sqlite';
import {
  Injectable,
  Logger,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@packages/common';

import { environment } from '../../../environments';
import { interruptedReason } from '../../../utils/stop-cause';
import { ChatApprovalModeSchema } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ChatService } from '../../agents/services/chat.service';
import { RunGroupsService } from '../../agents/services/run-groups.service';
import { TurnFolderService } from '../../agents/services/turn-folder.service';
import {
  type CheckoutState,
  checkoutStateOf,
} from '../../agents/utils/repository-root';
import {
  callsClosedBy,
  interruptionOf,
} from '../../agents/utils/run-interruption';
import { assertTeamRun, isChatTeamRun } from '../../agents/utils/run-kind';
import { restartContinuationPrompt } from '../../agents/utils/run-restart-continuation';
import { checkoutPlaceOf } from '../../agents/utils/run-workplace';
import type { ChatAskOf } from '../../machines/machines.types';
import { MachineActs } from '../../machines/services/machine-acts.service';
import { isMachineRun } from '../../machines/utils/machine-location';
import {
  isMachineSilence,
  MACHINE_PLACE_REFUSALS,
} from '../../machines/utils/machine-refusals';
import { branchThere } from '../../machines/utils/machine-state';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { taskIdentifier } from '../../projects/utils/project-key';
import { Run } from '../../runs/entity/run.entity';
import { isTerminalRunStatus, type TaskRunPlace } from '../../runs/runs.types';
import { RunMessagesService } from '../../teams/services/run-messages.service';
import { RunTeamService } from '../../teams/services/run-team.service';
import { TeamExecutorService } from '../../teams/services/team-executor.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import type { TriggerSource } from '../../triggers/triggers.types';
import { TaskDao } from '../dao/task.dao';
import { Task } from '../entity/task.entity';
import {
  type ProjectRunStart,
  type ResolvedAgentTarget,
  type ResolvedRunTarget,
  RUN_PLACE_CHANGED,
  type RunTargetLevel,
  type StartTaskRun,
  type TaskRunStarter,
  type TaskWire,
} from '../tasks.types';
import { leavesFinishedCardsAlone } from '../utils/armed-intake';
import { composeLabelInstructions } from '../utils/label-instructions-prompt';
import {
  isRunTargetProblem,
  resolveRunTarget,
  RUN_TARGET_PROBLEM_CODE,
  RUN_TARGET_PROBLEM_REASON,
} from '../utils/run-target';
import { runTaskStep } from '../utils/run-task-step';
import {
  parseBlockedBy,
  unfinishedBlockers,
  waitingOnBlockersReason,
} from '../utils/task-blockers';
import { parseTaskFiles } from '../utils/task-files';
import {
  checkoutInstructions,
  composeTaskInstructions,
  composeTaskPrompt,
  tellsOfAttachedCard,
  tellsOfCheckout,
  tellsOfTracker,
} from '../utils/task-prompt';
import { trackerOf } from '../utils/task-tracker';
import {
  scheduleFireFolder,
  taskRunFolder,
  taskWorktreesRoot,
} from '../utils/task-worktree';
import { epicLevel, projectLevel } from '../utils/worker';
import { LabelInstructionsService } from './label-instructions.service';
import {
  TaskWorkplaceService,
  workingThreadsText,
} from './task-workplace.service';
import { TasksService } from './tasks.service';

/** A card's start with the folder its run works in, which the daemon decides. */
type PlacedTaskRun = StartTaskRun & {
  cwd: string;
  /** The checkout it works in; null when it has a worktree of its own. */
  inCheckout: CheckoutState | null;
  /** Its agent works on another machine: `cwd` only names the repository. */
  elsewhere?: true;
  /** That machine. */
  location?: string;
  /** There, a copy cut for the card alone; else the folder as it stands. */
  freshCopy?: boolean;
  /** Let the project's next start go while this one waits for its code to get there. */
  leaveLine?: () => void;
};

function placeOf({ inCheckout, elsewhere }: PlacedTaskRun): TaskRunPlace {
  if (elsewhere === true) {
    return 'machine';
  }
  return inCheckout === null ? 'worktree' : checkoutPlaceOf(inCheckout);
}

/** What a new run is made with, whichever start makes it. */
interface NewRunSpec {
  runId?: string;
  /** Where it was judged to run, so what is made ready and what starts agree. */
  location: string | null;
  cwd: string;
  /** See `PlacedTeamRunInput`. */
  openingNote?: string;
  schedule?: { scheduleId: string; fireId: string };
  freshCopy?: boolean;
  title: string;
  prompt: string;
  storedPrompt?: string;
  settings: Pick<
    StartTaskRun,
    | 'customInstructions'
    | 'replyLanguage'
    | 'agentOptions'
    | 'startSha'
    | 'startDirty'
  >;
  groupId: string | null;
  taskInstructions: (kind: 'agent' | 'team') => string | undefined;
  /** The card the run works, or the project a cardless run belongs to. */
  owner:
    | { taskId: string; taskIdentifier?: string; workplace: TaskRunPlace }
    | { projectId: string };
  startedBy: TaskRunStarter;
  startedFrom?: TriggerSource;
}

/**
 * Starting an agent on a task.
 *
 * The card is what the user presses; an ordinary CHAT is what runs. That is
 * the whole design — a task run is not a second execution path, it is
 * `ChatService` called with a worktree as its cwd, which is why this module
 * imports `AgentsModule` rather than growing an engine of its own.
 *
 * It runs no git. The worktree and the branch arrive already made, from the
 * Electron main process, because every git call in this app belongs there.
 */
@Injectable()
export class TaskRunsService implements OnModuleInit {
  private readonly logger = new Logger(TaskRunsService.name);

  /**
   * One project's starts, serialized.
   *
   * `TasksService.claimStart` stops one CARD being started twice; this stops
   * one PROJECT exceeding its cap, which is a different race and is not
   * covered by it. Two conductors picking two DIFFERENT eligible tasks both
   * count the running runs, both find a slot free, and both start — the cap is
   * exceeded without either card being touched twice, so neither the Set nor
   * the status compare-and-set can see it.
   *
   * In-process serialization is sufficient because there is exactly one
   * daemon per userData dir, which `utils/instance-lock.ts` enforces — every
   * window's conductor reaches this one map. A second daemon would defeat it,
   * and is refused at boot for its own reasons.
   */
  private readonly perProject = new Map<string, Promise<unknown>>();
  private readonly worktreesRoot: string;

  constructor(
    private readonly em: EntityManager,
    private readonly taskDao: TaskDao,
    private readonly projectDao: ProjectDao,
    private readonly runDao: RunDao,
    private readonly tasks: TasksService,
    private readonly chats: ChatService,
    private readonly queue: ProjectQueueService,
    private readonly executor: TeamExecutorService,
    private readonly groups: RunGroupsService,
    private readonly labelInstructions: LabelInstructionsService,
    private readonly runTeams: RunTeamService,
    private readonly turnFolders: TurnFolderService,
    private readonly itemDao: ItemDao,
    private readonly bus: AgentEventBus,
    private readonly workplaces: TaskWorkplaceService,
    private readonly libraries: TeamOverlayService,
    private readonly machineActs: MachineActs,
    private readonly messages: RunMessagesService,
    /** Test seam only — nothing in the app passes it. */
    @Optional() worktreesRoot?: string,
  ) {
    this.worktreesRoot = worktreesRoot ?? taskWorktreesRoot();
  }

  onModuleInit(): void {
    this.executor.setStartedByCard((run) => this.startedByCard(run));
    this.machineActs.answers(
      'cardSettings',
      async (runId, { settings, membersInAuto }) => {
        await this.setForNextTurn(runId, settings, membersInAuto);
        return { set: true };
      },
    );
  }

  /** The settings a card puts on its own thread before its next turn, where the thread runs. */
  private async setForNextTurn(
    runId: string,
    { approval, ...settings }: ChatAskOf<'cardSettings'>['settings'],
    membersInAuto: boolean,
  ): Promise<void> {
    const run = await this.runDao.getById(runId, this.em.fork());
    if (run === null) {
      return;
    }
    if (run.teamId === null) {
      await this.chats.updateSettings(runId, {
        ...settings,
        ...(approval === undefined
          ? {}
          : { approval: ChatApprovalModeSchema.parse(approval) }),
      });
    } else if (membersInAuto) {
      await this.executor.putMembersInAuto(runId);
    }
  }

  async start(taskId: string, input: StartTaskRun): Promise<TaskWire> {
    if (!this.tasks.claimStart(taskId)) {
      throw new ConflictException(
        'TASK_RUN_STARTING',
        `task ${taskId} is already starting a run`,
      );
    }
    try {
      const projectId = await this.projectIdOf(taskId);
      const wire = await this.queued(projectId, (leave) =>
        this.startClaimed(taskId, input, leave),
      );
      // A start that WORKED is the answer to a Stop, so the card is the
      // autopilot's again from here — see `Task.stoppedAt`. Only after the run
      // exists: a press that failed leaves the card stopped, since nothing the
      // user asked for has happened yet. The same start proves its worktree
      // could be made, so a prepare failure on record is over too.
      this.announceStart(wire.runId, input.startedBy ?? 'user');
      const em = this.em.fork();
      await this.taskDao.setStoppedAt(taskId, null, em);
      await this.taskDao.setPrepareFailure(taskId, null, em);
      if (!(await this.taskDao.settleStartRequest(taskId, em))) {
        return wire;
      }
      this.tasks.announceInPlace(wire);
      return { ...wire, startRequest: null };
    } finally {
      this.tasks.releaseStart(taskId);
    }
  }

  /**
   * Delete a card, never from under an agent. One at work on it is stopped
   * first when the caller asked for that, and the delete is refused otherwise,
   * with nothing changed: a board that has not read the queue yet, or another
   * agent, does not know. Every delete of a card comes through here.
   */
  async removeCard(
    taskId: string,
    stopAgent = false,
  ): Promise<{ deleted: boolean }> {
    if (this.tasks.isStarting(taskId)) {
      throw new ConflictException(
        'TASK_RUN_STARTING',
        'an agent is being started on this task — delete it once it has started',
      );
    }
    const task = await this.taskDao.getById(taskId, this.em.fork());
    const run = task === null ? null : await this.queue.runAtWorkOn(task);
    if (run !== null) {
      if (!stopAgent) {
        throw new ConflictException(
          'TASK_AGENT_WORKING',
          'an agent is working this task, so it was not deleted — stop the agent first, or delete the task on the board, which stops it',
        );
      }
      if (!(await this.machineActs.done(run.id, { kind: 'stop' }))) {
        await (run.teamId === null
          ? this.chats.cancel(run.id)
          : this.executor.cancel(run.id));
      }
    }
    return this.tasks.remove(taskId);
  }

  /**
   * Run `fn` after every start already queued for this project.
   *
   * The chain is kept on failures too — a start that threw still finished, and
   * dropping the tail there would let the next caller run beside one still in
   * flight. The entry is deleted only when this call is still the tail, so a
   * later start that has already chained onto it is never orphaned. A start
   * that waits for a machine `leave`s the line once its card holds a slot.
   */
  private async queued<T>(
    projectId: string,
    fn: (leave: () => void) => Promise<T>,
  ): Promise<T> {
    const prior = this.perProject.get(projectId) ?? Promise.resolve();
    let leave!: () => void;
    const left = new Promise<void>((resolve) => {
      leave = resolve;
    });
    const run = () => fn(leave);
    const mine = prior.then(run, run);
    this.perProject.set(
      projectId,
      Promise.race([
        left,
        mine.then(
          () => undefined,
          () => undefined,
        ),
      ]),
    );
    try {
      return await mine;
    } finally {
      const tail = this.perProject.get(projectId);
      if (tail !== undefined) {
        void tail.then(() => {
          if (this.perProject.get(projectId) === tail) {
            this.perProject.delete(projectId);
          }
        });
      }
    }
  }

  private async projectIdOf(taskId: string): Promise<string> {
    const em = this.em.fork();
    return (await this.require(taskId, em)).projectId;
  }

  private async startClaimed(
    taskId: string,
    input: StartTaskRun,
    leaveLine: () => void,
  ): Promise<TaskWire> {
    const em = this.em.fork();
    const task = await this.require(taskId, em);
    if (task.type === 'epic') {
      throw new BadRequestException(
        'EPIC_NOT_RUNNABLE',
        'an initiative is not worked as a task: plan it, or run one of its tasks',
      );
    }
    // The card's edge as this press FOUND it, so a failed start can put back
    // exactly what it overwrote — see `abandon`. Copied out rather than read
    // off `task` later, which is a managed entity and not a snapshot.
    const found: RunEdge = {
      runId: task.runId,
      branch: task.branch,
      worktreePath: task.worktreePath,
    };
    const project = await this.requireProject(task.projectId, em);
    const attached = await this.attachedRunOrUnmark(task, em);
    if (attached !== null) {
      return this.continueAttached(task, project, attached, input, em);
    }
    // Most specific first: this press, then the card, then its epic, then the
    // project. The first rung naming a target decides who runs.
    const epic =
      task.parentId === null
        ? null
        : await this.taskDao.getById(task.parentId, em);
    const target = resolveRunTarget(
      [input, task, ...epicLevel(epic), projectLevel(project)],
      input.startedBy,
    );
    if (isRunTargetProblem(target)) {
      throw new BadRequestException(
        RUN_TARGET_PROBLEM_CODE[target.reason],
        `${RUN_TARGET_PROBLEM_REASON[target.reason]} (${project.id})`,
      );
    }
    await this.assertNotAlreadyRunning(task, em);
    await this.assertAutopilotMayStart(project, task, input, em);
    const folder = await this.workplaces.folderOf(task, project);
    if (
      folderMoved(input.folder, task.folder ?? project.folder) &&
      folderMoved(input.folder, folder)
    ) {
      throw new ConflictException(
        'RUN_PROJECT_MOVED',
        'The folder this task works in was changed while it was starting — start it again',
      );
    }
    const location =
      input.startedBy === 'manager' && task.startRequestedAt !== null
        ? task.startRequestLocation
        : await this.workplaces.locationOf(target, project, [
            task.location,
            epic?.location,
          ]);
    if (
      location !== null &&
      (input.checkout === true || input.branch !== undefined)
    ) {
      throw workplaceChanged(task);
    }
    const inCheckout = await checkoutStateOf(folder);
    const ownCopy = !this.workplaces.usesCheckout(task, project, inCheckout);
    if (location !== null) {
      return this.startPlaced(
        task,
        project,
        target,
        {
          ...input,
          cwd: folder,
          inCheckout: null,
          elsewhere: true,
          location,
          freshCopy: ownCopy,
          leaveLine,
        },
        found,
        em,
      );
    }
    if (ownCopy) {
      if (input.checkout === true || input.branch === undefined) {
        throw workplaceChanged(task);
      }
      const cwd = taskRunFolder(task.id, this.worktreesRoot);
      return this.startPlaced(
        task,
        project,
        target,
        { ...input, cwd, inCheckout: null },
        found,
        em,
      );
    }
    if (input.checkout !== true) {
      throw workplaceChanged(task);
    }
    return this.queued(`checkout:${inCheckout.root}`, async () => {
      await this.assertCheckoutFree(task, inCheckout, input);
      return this.startPlaced(
        task,
        project,
        target,
        { ...input, cwd: folder, inCheckout },
        found,
        em,
      );
    });
  }

  /**
   * Refuse a start in a checkout another thread works in or that holds
   * uncommitted changes, unless a person was shown both and confirmed.
   */
  private async assertCheckoutFree(
    task: Task,
    checkout: CheckoutState,
    input: StartTaskRun,
  ): Promise<void> {
    if (
      (input.startedBy ?? 'user') === 'user' &&
      input.checkoutConfirmed === true
    ) {
      return;
    }
    const others = await this.workplaces.threadsAtWorkIn(
      checkout.root,
      task.runId,
    );
    const anyway = `and the task has no worktree of its own. ${capitalized(runTaskStep(task))} to start it anyway`;
    if (others.length > 0) {
      throw new ConflictException(
        'TASK_CHECKOUT_BUSY',
        `${capitalized(workingThreadsText(others))}, ${anyway}`,
      );
    }
    if (checkout.repository && input.startDirty !== false) {
      throw new ConflictException(
        'TASK_CHECKOUT_NOT_CLEAN',
        `Its folder ${input.startDirty === true ? 'has uncommitted changes' : 'may have uncommitted changes (git could not say)'}, ${anyway}`,
      );
    }
  }

  private async startPlaced(
    task: Task,
    project: Project,
    target: ResolvedRunTarget,
    placed: PlacedTaskRun,
    found: RunEdge,
    em: EntityManager,
  ): Promise<TaskWire> {
    const taskId = task.id;
    const input: StartTaskRun = placed;

    // Read before the move below, so a failed lookup has no reservation to
    // undo.
    const labelInstructions = composeLabelInstructions(
      await this.labelInstructions.forTask(task),
    );

    // The MOVE is the reservation, which is why it happens before the chat
    // exists rather than after: a card sitting in `in_progress` is what a
    // second board's start is refused against. Everything after it is undone
    // by `abandon` if the run cannot be made.
    await this.tasks.moveStatus(taskId, {
      from: input.from,
      to: 'in_progress',
    });

    // A card that has already been worked CONTINUES its own thread rather than
    // opening a second one beside it. REPORTED as "now i can run already
    // completed task - and it will create new thread", then settled in one
    // line: "let's even not ask user to create new chat - let's always continue
    // in existing one". The conversation IS the card's history — what was
    // tried, what the user said about it, what the agent found — and starting
    // cold discards all of it and leaves two threads for one card in a sidebar
    // that now labels both `GEN-12`.
    //
    // Before the create arms rather than inside them, because both are the
    // same decision: the run this card already holds is the run it should be
    // worked in, whichever engine made it. `resumableRun` only ever hands back
    // a run of the engine AND the target this press resolved to, so a chat is
    // never sent into a team run, nor the reverse.
    const held = await this.workplaces.resumableRun(
      task,
      target,
      placed.location ?? null,
      em,
    );
    if (held !== null && isMachineRun(held)) {
      return this.resumeElsewhere(
        task,
        placed,
        target,
        held,
        labelInstructions,
        em,
      );
    }
    if (
      held !== null &&
      (held.teamId === null ||
        input.startedBy !== 'autopilot' ||
        (await this.teamIsReadable(held, em)))
    ) {
      // A CLI's chat that called agents since is a team run now, and is
      // continued as one.
      return target.kind === 'agent' && held.teamId === null
        ? await this.resume(task, placed, target, held, labelInstructions, em)
        : await this.resumeTeam(
            task,
            placed,
            target,
            held,
            labelInstructions,
            em,
          );
    }

    // Where the run is FILED in the sidebar: the project's group, else the
    // group whose rule claims the card's REAL folder — never the worktree's.
    const groupId = await this.groupFor(
      project,
      task.folder ?? project.folder,
      target,
    );

    // Held so `abandon` can take the run down with the rest. Without it a
    // failure after creation leaves a run whose `taskId` points at a card that
    // no longer names it, working directory already pruned by the caller.
    let runId: string | null = null;
    const releaseSlot =
      placed.elsewhere === true
        ? this.queue.holdSlot(project.id, taskId)
        : () => undefined;
    try {
      const brief = this.brief(task, input);
      const start = (card: Task): Promise<{ id: string }> =>
        this.newRun(target, {
          location: placed.location ?? null,
          cwd: placed.cwd,
          freshCopy: placed.freshCopy,
          title: task.title,
          prompt: brief,
          settings: input,
          groupId,
          taskInstructions: (kind) =>
            cardInstructions(labelInstructions, kind, placed, card),
          owner: {
            taskId: task.id,
            ...identifierOf(task, project),
            workplace: placeOf(placed),
          },
          startedBy: input.startedBy ?? 'user',
        });
      const run =
        placed.elsewhere === true
          ? await this.startElsewhere(task, placed, start)
          : await this.tasks.withCurrentCard(taskId, start);
      runId = run.id;
      const wire = await this.recordRun(taskId, run.id, placed);
      // A team's seed prompt IS its opening message, persisted by the
      // executor; only a chat is sent its brief.
      if (target.kind === 'agent') {
        await this.openWith(
          run.id,
          brief,
          placed.location ?? null,
          input.startedBy ?? 'user',
        );
      }
      return wire;
    } catch (error) {
      await this.abandon(task, input, runId, target.kind, found);
      throw error;
    } finally {
      releaseSlot();
    }
  }

  /**
   * Start a thread in a project's folder with no board card — the command
   * center's cardless start. Its target is the request's agent or team, else
   * the project's default, resolved as a card's is.
   */
  async startProjectRun(input: ProjectRunStart): Promise<{ runId: string }> {
    const em = this.em.fork();
    const project = await this.requireProject(input.projectId, em);
    if (folderMoved(input.folder, input.ownFolder ?? project.folder)) {
      throw new BadRequestException(
        'RUN_PROJECT_MOVED',
        'its project, or the project’s folder, was changed while the run was being prepared',
      );
    }
    const target = resolveRunTarget(
      [input.target, projectLevel(project)],
      input.startedBy,
    );
    if (isRunTargetProblem(target)) {
      throw new BadRequestException(
        RUN_TARGET_PROBLEM_CODE[target.reason],
        `${RUN_TARGET_PROBLEM_REASON[target.reason]} (${project.id})`,
      );
    }
    const location = await this.workplaces.locationOf(target, project, [
      input.location,
    ]);
    const elsewhere = location !== null;
    if (input.elsewhere !== undefined && input.elsewhere !== elsewhere) {
      throw new ConflictException(
        RUN_PLACE_CHANGED,
        'its agent was moved to another place while the run was being prepared',
      );
    }
    const cwd = this.projectRunFolder(project, input);
    const run = await this.newRun(target, {
      runId: input.runId,
      location,
      cwd,
      openingNote: elsewhere ? input.schedule?.firstRow : undefined,
      schedule: elsewhere ? input.schedule : undefined,
      freshCopy: input.schedule !== undefined,
      title: input.title,
      prompt: input.prompt,
      storedPrompt: input.storedPrompt,
      settings: input,
      groupId: await this.groupFor(project, project.folder, target),
      taskInstructions: () => undefined,
      owner: { projectId: project.id },
      startedBy: input.startedBy,
      startedFrom: input.startedFrom,
    });
    if (input.schedule !== undefined) {
      try {
        await this.runDao.linkSchedule(
          run.id,
          input.schedule.scheduleId,
          input.schedule.fireId,
          em,
        );
        if (!elsewhere) {
          await this.chats.noteInfo(run.id, input.schedule.firstRow);
        }
      } catch (error) {
        await this.discardRun(run.id, target.kind);
        throw error;
      }
    }
    if (target.kind === 'agent') {
      try {
        await this.openWith(run.id, input.prompt, location, input.startedBy, {
          storedText: input.storedPrompt,
        });
      } catch (error) {
        // Its message may be at work there: the fire finds that out by `openFound`.
        if (input.schedule === undefined || !isMachineSilence(error)) {
          await this.discardRun(run.id, target.kind);
        }
        throw error;
      }
    }
    this.announceStart(run.id, input.startedBy);
    return { runId: run.id };
  }

  /**
   * Opens a scheduled chat of another machine that was found after its start
   * was not heard to the end: one of a bare agent app has its first message
   * still to be said, or said once more under the same name.
   */
  async openFound(run: Run, prompt: string): Promise<void> {
    if (run.teamId === null) {
      try {
        await this.openWith(run.id, prompt, run.location, 'schedule');
      } catch (error) {
        if (!isMachineSilence(error)) {
          await this.discardRun(run.id, 'agent');
        }
        throw error;
      }
    }
    this.announceStart(run.id, 'schedule');
  }

  /** A new chat's first message, said where the chat runs; the run's id names it, so a repeated start says it once. */
  private async openWith(
    runId: string,
    text: string,
    location: string | null,
    startedBy: TaskRunStarter,
    options?: { storedText?: string },
  ): Promise<void> {
    if (location === null) {
      await this.chats.sendMessage(runId, text, [], options);
      return;
    }
    await this.messages.send(runId, {
      text,
      byPerson: startedBy !== 'autopilot' && startedBy !== 'schedule',
      messageId: runId,
    });
  }

  /**
   * The folder a cardless run works in: a schedule fire's or an epic check's
   * own worktree when main cut one, else the project's folder.
   */
  private projectRunFolder(
    project: Project,
    { schedule, worktree }: Pick<ProjectRunStart, 'schedule' | 'worktree'>,
  ): string {
    if (worktree !== undefined) {
      const folder = taskRunFolder(worktree, this.worktreesRoot);
      if (!existsSync(folder)) {
        throw new BadRequestException(
          'RUN_WORKTREE_MISSING',
          `the worktree made for this task is not at ${folder}`,
        );
      }
      return folder;
    }
    if (schedule === undefined || !schedule.worktree) {
      return project.folder;
    }
    const folder = scheduleFireFolder(this.worktreesRoot, schedule.fireId);
    if (!existsSync(folder)) {
      throw new BadRequestException(
        'SCHEDULE_WORKTREE_MISSING',
        `the worktree for this scheduled run is not at ${folder}`,
      );
    }
    return folder;
  }

  /** A run started for the board, for the usage counters: the autopilot's, or a person's or the manager's. */
  private announceStart(runId: string | null, startedBy: TaskRunStarter): void {
    this.bus.publishUsageSignal({
      kind: 'capability',
      runId,
      capability:
        startedBy === 'autopilot' ? 'autopilot_card_start' : 'card_start',
      ok: true,
    });
  }

  /**
   * The sidebar group a new run of `project` is filed in: the project's own
   * group while it exists, else the group whose rule claims `folder`.
   */
  private async groupFor(
    project: Project,
    folder: string,
    target: ResolvedRunTarget,
  ): Promise<string | null> {
    if (
      project.groupId !== null &&
      (await this.groups.exists(project.groupId))
    ) {
      return project.groupId;
    }
    const team =
      target.kind === 'team'
        ? await this.libraries.teamHere(target.teamSlug, project.id)
        : null;
    return this.groups.resolveAutoGroupId({
      cwd: folder,
      teamId: team?.base ?? null,
      teamChild: team?.slug ?? null,
    });
  }

  /** Make a new chat or team run, the one place both a card's start and a cardless start create one. */
  private newRun(
    target: ResolvedRunTarget,
    spec: NewRunSpec,
  ): Promise<{ id: string }> {
    const common = {
      ...(spec.runId === undefined ? {} : { runId: spec.runId }),
      cwd: spec.cwd,
      title: spec.title,
      startSha: spec.settings.startSha,
      startDirty: spec.settings.startDirty,
      customInstructions: spec.settings.customInstructions,
      replyLanguage: spec.settings.replyLanguage,
      agentOptions: spec.settings.agentOptions,
      groupId: spec.groupId,
      ...spec.owner,
    };
    const elsewhere = {
      location: spec.location,
      freshCopy: spec.freshCopy,
      openingNote: spec.openingNote,
      ...(spec.schedule && {
        schedule: {
          scheduleId: spec.schedule.scheduleId,
          fireId: spec.schedule.fireId,
        },
      }),
    };
    if (target.kind === 'team') {
      return this.started(spec.startedBy, () =>
        this.executor.startRunBySlug(target.teamSlug, {
          ...common,
          ...elsewhere,
          prompt: spec.prompt,
          storedPrompt: spec.storedPrompt,
          taskInstructions: spec.taskInstructions('team'),
          membersInAuto: 'taskId' in spec.owner,
          startedFrom: spec.startedFrom,
        }),
      );
    }
    if (target.kind === 'saved-agent') {
      return this.started(spec.startedBy, () =>
        this.executor.startAgentRun(target.agentId, {
          ...common,
          ...elsewhere,
          prompt: spec.prompt,
          storedPrompt: spec.storedPrompt,
          taskInstructions: spec.taskInstructions('team'),
          membersInAuto: 'taskId' in spec.owner,
          startedUnattended:
            spec.startedBy === 'autopilot' || spec.startedBy === 'schedule',
        }),
      );
    }
    const chat = {
      ...common,
      agentKind: target.agentKind,
      firstMessage: spec.storedPrompt ?? spec.prompt,
      model: target.model ?? undefined,
      effort: target.effort ?? undefined,
      contextWindow: target.contextWindow ?? undefined,
      ...(Object.keys(target.modelParameters).length === 0
        ? {}
        : { modelParameters: target.modelParameters }),
      approval: this.chats.offeredApproval(target.agentKind, target.approval),
      configDir: target.configDir ?? undefined,
      taskInstructions: spec.taskInstructions('agent'),
      startedUnattended:
        spec.startedBy === 'autopilot' || spec.startedBy === 'schedule',
    };
    return spec.location === null
      ? this.chats.createChat(chat)
      : this.started(spec.startedBy, () =>
          this.chats.startChat({ ...chat, ...elsewhere }),
        );
  }

  /**
   * Continue the card's existing thread, or answer null when there is none to
   * continue and a new one has to be made.
   *
   * The thread is continued only when it is the thread this press RESOLVES to.
   * Continuity is worth having because the conversation is the card's history,
   * but it is worth having only for the target the card now names: a card
   * re-pointed at another agent, or at a team, would otherwise go on
   * running the old one for good, with the panel showing the new one and no
   * way out short of deleting the run.
   *
   * The resolved settings are applied to the thread before the turn starts, for
   * the same reason — a model or an approval mode changed on the card is a
   * change to how the next turn runs, not to how the next NEW thread runs. This
   * is also what makes the autopilot's forced approval hold on this path:
   * `chat.service.ts` reads the mode off the RUN row and falls back to `ask`,
   * so a resumed unattended turn would otherwise park on a permission card
   * forever, holding its slot and its worktree while the failure breaker sees
   * nothing wrong.
   *
   * A run still WORKING is not a disqualifier — `assertNotAlreadyRunning` has
   * already refused the press by the time this is reached.
   *
   * The card's task instructions ride the same settings patch, rewritten from
   * `labelInstructions` — resolved by the caller before the card moved — so a
   * label instruction edited, added or removed since the thread began reaches
   * this turn. The user's own `customInstructions` snapshot is left alone.
   *
   * On failure the card is put back where it came from and the RUN is never
   * deleted. That is the whole difference from `abandon`, which deletes what it
   * started: this thread is the card's history, and a send that failed is not a
   * reason to destroy it. The settings patch is not rolled back either — it
   * describes how the card's next turn should run, which a failed send does
   * not change.
   */
  /** A place an agent cannot work in is told once to who started it unattended, not tried again and again. */
  private async started(
    startedBy: TaskRunStarter,
    start: () => Promise<{ id: string }>,
  ): Promise<{ id: string }> {
    try {
      return await start();
    } catch (error) {
      throw startedBy !== 'user' &&
        error instanceof ConflictException &&
        MACHINE_PLACE_REFUSALS.has(error.errorCode)
        ? new BadRequestException(error.errorCode, error.message)
        : error;
    }
  }

  private async resume(
    task: Task,
    input: PlacedTaskRun,
    target: ResolvedAgentTarget,
    run: Run,
    labelInstructions: string | null,
    em: EntityManager,
  ): Promise<TaskWire> {
    try {
      // Read before the move back into the worktree, whose transcript row
      // would otherwise stand after the interruption as the run's last word.
      const message = await this.continuation(task, input, run, em);
      // The card is re-pointed at its own run BEFORE the turn starts, on the
      // create path's own reasoning: `recordRun` also writes the worktree and
      // branch this press prepared, and the settle path reads them.
      const wire = await this.recordRun(task.id, run.id, input);
      await this.moveToWorkplace(run, input);
      // ONLY the fields that actually resolved, because `updateSettings`
      // branches on a key's PRESENCE and not on its value. A null carried
      // through is not "leave it alone" but an instruction: `configDir: null`
      // reaches `moveToConfigDir`, which refuses outright for a CLI that reads
      // no config directory at all — so every re-press on a cursor-agent card
      // would 400 — and `model: null` is a CLEAR that takes the run's context
      // window and model parameters with it. An unset rung omits the key,
      // which is what the create arm's `?? undefined` already does.
      const resolved = {
        ...this.cardSettingsOf(target, run),
        ...(target.configDir === null ? {} : { configDir: target.configDir }),
      };
      // Before the send, which reads the run row for the turn.
      await this.tasks.withCurrentCard(task.id, (card) =>
        this.chats.updateSettings(run.id, {
          ...resolved,
          // Always present: a card always carries at least the report ask. Text
          // that changed respawns the thread's kept CLI process on this turn —
          // `AgentAdapter.sessionKey` hashes it — which is acceptable on an
          // explicit press of Run, and is the only way the change can reach it.
          taskInstructions: cardInstructions(
            labelInstructions,
            'agent',
            input,
            card,
          ),
        }),
      );
      await this.tell(run, message, input);
      return wire;
    } catch (error) {
      await this.returnCard(task, input);
      throw error;
    }
  }

  /** What a card's own CLI settings change on its thread; only the fields that resolved. */
  private cardSettingsOf(target: ResolvedAgentTarget, run: Run) {
    const approval = this.chats.offeredApproval(
      target.agentKind,
      target.approval,
    );
    return {
      ...(approval === undefined ? {} : { approval }),
      // Omitted when it already IS the run's model, not only when it is
      // unset. `updateSettings` reads a PRESENT `model` as a CHANGE and
      // clears the run's context window and model parameters with it, so a
      // re-press on an unchanged card would silently drop a `1m` window or
      // an `optimize_for` the user picked inside that thread — the very loss
      // the null-vs-absent split above exists to prevent, reached by sending
      // a value rather than a null. `moveToConfigDir` takes the same stance
      // one field over: a picker can re-choose what is already chosen.
      ...(target.model === null || target.model === run.model
        ? {}
        : { model: target.model }),
      ...(target.effort === null ? {} : { effort: target.effort }),
      ...(target.contextWindow === null
        ? {}
        : { contextWindow: target.contextWindow }),
      ...(Object.keys(target.modelParameters).length === 0
        ? {}
        : { modelParameters: target.modelParameters }),
    };
  }

  /**
   * A start on another machine waits for its clone, so it never holds the
   * project's line: its card holds a slot instead, and an Unlink that came
   * meanwhile is told to it afterwards.
   */
  private async startElsewhere(
    task: Task,
    { leaveLine }: PlacedTaskRun,
    start: (card: Task) => Promise<{ id: string }>,
  ): Promise<{ id: string }> {
    const card = await this.tasks.withCurrentCard(
      task.id,
      async (current) => current,
    );
    leaveLine?.();
    const run = await start(card);
    this.tasks.tellUnlinksThere();
    return run;
  }

  /**
   * Put a run that works elsewhere where this press starts it, before the turn
   * reads the row: the worktree just cut for its card, or its folder's checkout.
   */
  private async resumeElsewhere(
    task: Task,
    input: PlacedTaskRun,
    target: ResolvedRunTarget,
    run: Run,
    labelInstructions: string | null,
    em: EntityManager,
  ): Promise<TaskWire> {
    try {
      const message = await this.continuation(task, input, run, em);
      const wire = await this.recordRun(task.id, run.id, input);
      await this.machineActs.ask(run.id, {
        kind: 'cardSettings',
        settings:
          target.kind === 'agent' ? this.cardSettingsOf(target, run) : {},
        membersInAuto:
          target.kind !== 'agent' || input.startedBy === 'autopilot',
      });
      await this.tasks.tellThere(run.id, task.id, (card) =>
        this.machineActs.ask(run.id, {
          kind: 'taskInstructions',
          text: cardInstructions(labelInstructions, 'team', input, card),
        }),
      );
      await this.tell(run, message, input);
      return wire;
    } catch (error) {
      await this.returnCard(task, input);
      throw error;
    }
  }

  private async moveToWorkplace(run: Run, input: PlacedTaskRun): Promise<void> {
    await this.turnFolders.returnTo(
      run.id,
      input.cwd,
      {
        startSha: input.startSha ?? null,
        startDirty: input.startDirty ?? null,
      },
      placeOf(input),
    );
  }

  /**
   * Continue the card's existing TEAM run, or answer null when there is
   * none to continue and a new one has to be made — `resume`'s twin for the
   * team arm.
   *
   * The press goes through `TeamExecutorService.sendMessage`, the channel the
   * run's own composer uses: a settled run starts its trigger member again,
   * every member resuming its own session, so the team remembers the earlier
   * pass instead of starting cold in a second thread beside the first. The
   * text is `continuation`'s, on the agent arm's reasoning.
   *
   * The run keeps the team it was started with — its snapshot, never the
   * library's current copy (`RunTeamService`) — and the settings it was
   * started with: a team run has no settings patch to re-resolve the
   * card's label instructions or the board's switches onto. Its members'
   * approval is the exception: every one of them is put in `auto`, as a run
   * the card starts afresh has them.
   *
   * Failure is handled exactly as `resume` handles it: the card goes back,
   * the run is never deleted.
   */
  private async resumeTeam(
    task: Task,
    input: PlacedTaskRun,
    target: ResolvedRunTarget,
    run: Run,
    labelInstructions: string | null,
    em: EntityManager,
  ): Promise<TaskWire> {
    try {
      // Before the send, on `resume`'s reasoning: the worktree and branch this
      // press prepared are written onto the card, and the settle path reads
      // them.
      const message = await this.continuation(task, input, run, em);
      const wire = await this.recordRun(task.id, run.id, input);
      await this.moveToWorkplace(run, input);
      await this.tasks.withCurrentCard(task.id, async (card) => {
        if (
          input.inCheckout !== null ||
          tellsOfCheckout(run.taskInstructions) ||
          trackerOf(card) !== null ||
          tellsOfTracker(run.taskInstructions)
        ) {
          await this.runDao.setTaskInstructions(
            run.id,
            cardInstructions(labelInstructions, 'team', input, card),
            em,
          );
        }
      });
      if (target.kind !== 'agent' || input.startedBy === 'autopilot') {
        await this.executor.putMembersInAuto(run.id);
      }
      await this.tell(run, message, input);
      return wire;
    } catch (error) {
      await this.returnCard(task, input);
      throw error;
    }
  }

  /**
   * The thread `attach_task` linked to this card, while it is not archived.
   * A link whose thread is archived or gone is no longer an attach: the marker
   * is cleared and the press starts the card as any other.
   */
  private async attachedRunOrUnmark(
    task: Task,
    em: EntityManager,
  ): Promise<Run | null> {
    if (task.runId === null || task.runAttachedAt === null) {
      return null;
    }
    const run = await this.runDao.getById(task.runId, em);
    if (run && run.archivedAt === null) {
      return run;
    }
    task.runAttachedAt = null;
    task.attachedRunEnding = null;
    await em.flush();
    return null;
  }

  /** Into a thread the card already has; a start the user pressed counts as their own message there. */
  private async tell(
    run: Pick<Run, 'id'>,
    message: string,
    input: Pick<StartTaskRun, 'startedBy'>,
  ): Promise<void> {
    await this.messages.send(run.id, {
      text: message,
      byPerson: (input.startedBy ?? 'user') === 'user',
    });
  }

  /**
   * Continue an attached card's thread where it works, whatever the card's run
   * configuration names: no worktree, no folder move, only the card's block
   * refreshed. On failure the card goes back and the thread stays.
   */
  private async continueAttached(
    task: Task,
    project: Project,
    run: Run,
    input: StartTaskRun,
    em: EntityManager,
  ): Promise<TaskWire> {
    await this.assertNotAlreadyRunning(task, em, { pendingIsIdle: true });
    await this.assertAutopilotMayStart(project, task, input, em);
    const kind = run.teamId === null ? 'agent' : 'team';
    if (
      input.startedBy === 'autopilot' &&
      (await this.runTeams.mayAsk(run, em))
    ) {
      throw new ConflictException(
        'TASK_ATTACHED_RUN_ASKS',
        `task ${task.id}: its attached thread ${run.id} may ask for approval — the autopilot leaves it alone until Run is pressed`,
      );
    }
    const labels = composeLabelInstructions(
      await this.labelInstructions.forTask(task),
    );
    await this.tasks.moveStatus(task.id, {
      from: input.from,
      to: 'in_progress',
    });
    try {
      const message = await this.continuation(task, input, run, em);
      const write = async (card: Task): Promise<void> => {
        await this.machineActs.ask(run.id, {
          kind: 'taskInstructions',
          text: composeTaskInstructions(
            labels,
            kind,
            {
              identifier: taskIdentifier(project.taskKey, task.number),
              title: task.title,
            },
            null,
            task.parentId !== null,
            trackerOf(card),
          ),
        });
      };
      await (this.machineActs.isElsewhere(run.id)
        ? this.tasks.tellThere(run.id, task.id, write)
        : this.tasks.withCurrentCard(task.id, write));
      await this.tell(run, message, input);
      return await this.tasks.get(task.id);
    } catch (error) {
      await this.returnCard(task, input);
      throw error;
    }
  }

  private async teamIsReadable(run: Run, em: EntityManager): Promise<boolean> {
    try {
      await this.runTeams.teamOf(assertTeamRun(run, run.id), em);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Whether a board card started this team run. Not a thread a card was
   * attached to, though both name their card: that one keeps its own modes.
   */
  private async startedByCard(run: Run): Promise<boolean> {
    if (
      run.taskId === null ||
      isChatTeamRun(run) ||
      tellsOfAttachedCard(run.taskInstructions)
    ) {
      return false;
    }
    const card = await this.taskDao.getById(run.taskId, this.em.fork());
    return card?.runId !== run.id || card.runAttachedAt === null;
  }

  /** Whether what `named` asks for, else the project's own choice, works on another machine. */
  async worksElsewhere(
    named: RunTargetLevel & { location?: string | null },
    project: Project,
  ): Promise<boolean> {
    return (await this.placeFor(named, project)) !== null;
  }

  /** The machine a start of `named` in `project` goes to; null for this Mac. */
  async placeFor(
    named: RunTargetLevel & { location?: string | null },
    project: Project,
  ): Promise<string | null> {
    const target = resolveRunTarget([named, projectLevel(project)]);
    return isRunTargetProblem(target)
      ? null
      : this.workplaces.locationOf(target, project, [named.location]);
  }

  /**
   * What a NEW thread opens with: the card's brief, plus whatever the user
   * added to this press.
   *
   * The addition goes after the description and BEFORE the attachment list,
   * which stays last for the reason `composeTaskPrompt` records — a CLI names
   * the conversation from this text, and a list of paths at the top titles the
   * chat after somebody's folder.
   */
  private brief(task: Task, input: StartTaskRun): string {
    return composeTaskPrompt(
      task,
      parseTaskFiles(task.attachments),
      input.prompt,
    );
  }

  /**
   * What a CONTINUED thread is sent, which is deliberately not the same thing.
   *
   * The user's own words when they wrote any: the brief is already in this
   * conversation, and repeating it would bury the one new sentence under a
   * paragraph the agent has read before.
   *
   * A run the daemon's stop cut off is told so instead, with the calls the
   * stop closed: its brief is already in the conversation and nothing new is
   * asked, so the brief again only reads as a request to do nothing.
   *
   * Otherwise the brief again, and that is the useful default rather than a
   * filler: pressing Run a second time with nothing to add means "work this
   * card again", and the card may have CHANGED since the first press — an
   * edited description, a file attached — so the brief is both the honest
   * restatement and the only way those edits reach the agent.
   */
  private async continuation(
    task: Task,
    input: StartTaskRun,
    run: Run,
    em: EntityManager,
  ): Promise<string> {
    const added = input.prompt?.trim() ?? '';
    if (added !== '') {
      return added;
    }
    const interruption = await interruptionOf(this.itemDao, run.id, em);
    if (interruption === null) {
      return this.brief(task, input);
    }
    return restartContinuationPrompt(interruption.cause, {
      working: 'turn',
      calls: [],
      failedCalls: await callsClosedBy(this.itemDao, run.id, interruption, em),
      monitors: [],
    });
  }

  /**
   * Write the run onto the card — the other end of the edge, in one update.
   */
  private async recordRun(
    taskId: string,
    runId: string,
    input: PlacedTaskRun,
  ): Promise<TaskWire> {
    return this.tasks.update(taskId, {
      runId,
      branch:
        input.elsewhere === true
          ? await this.branchOnServer(runId)
          : input.inCheckout === null
            ? (input.branch ?? null)
            : input.inCheckout.branch,
      worktreePath: input.elsewhere === true ? null : input.cwd,
    });
  }

  private async branchOnServer(runId: string): Promise<string | null> {
    const run = await this.runDao.getById(runId, this.em.fork());
    return branchThere(run?.remoteState ?? null);
  }

  /**
   * Put the card back where the press found it.
   *
   * Its own failure is swallowed: the caller is owed the error that actually
   * stopped the run, and a card someone else moved in the meantime is not this
   * request's to drag back.
   *
   * The edge is put back to what the press FOUND (`found`), never nulled: a
   * card routinely arrives here holding the thread it was worked in before —
   * re-pointed at a team the library no longer has, say — and that thread
   * still names the card through `Run.taskId`. Nulling the card's end erased
   * its link to that conversation while the conversation went on claiming the
   * card, and the next Run opened a second thread beside it. A start that
   * failed before making a run (`runId` null) wrote nothing onto the edge, so
   * there is nothing to put back at all.
   */
  private async abandon(
    task: Task,
    input: StartTaskRun,
    runId: string | null,
    kind: ResolvedRunTarget['kind'],
    found: RunEdge,
  ): Promise<void> {
    // The CARD first. Everything here is best-effort, and of the two the card
    // is what a user can be stuck on: left in `in_progress` it is refused by
    // the very guard that protects a live run, so a failure while cleaning up
    // would cost them the ability to start it again. The edge and the column
    // are restored under separate catches for the same reason — a restored
    // `worktreePath` is re-checked to exist, and a directory that has gone
    // since must not also cost the card its way back to `from`.
    if (runId !== null) {
      try {
        await this.tasks.update(task.id, found);
      } catch (error) {
        this.logger.warn(
          `could not restore task ${task.id}'s run link after a failed start: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    try {
      await this.returnCard(task, input);
    } catch (error) {
      this.logger.warn(
        `could not return task ${task.id} to ${input.from} after a failed start: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    // Its OWN catch, so a failing teardown cannot swallow the card revert
    // above — which is the half a user can be stuck on. `Run.taskId` and
    // `Task.runId` are two ends of one edge, and a chat left naming a card
    // that no longer names it back is the disagreement `run.entity.ts` says
    // nothing writes.
    //
    // Routed by ENGINE, because both deletes are kind-guarded: `chats.delete`
    // asserts a chat run and `deleteRun` asserts a team one, so sending a
    // team run to the chat teardown throws `NOT_A_CHAT_RUN` — swallowed by
    // the catch below, leaving exactly the orphaned run row this block exists
    // to prevent, and leaving it silently.
    if (runId !== null) {
      await this.discardRun(runId, kind);
    }
  }

  /** An autopilot start goes to the column's end, so a card it cannot start never holds up the cards behind it. */
  private returnCard(
    task: Task,
    input: Pick<StartTaskRun, 'from' | 'startedBy'>,
  ): Promise<TaskWire> {
    const move = { from: 'in_progress' as const, to: input.from };
    return input.startedBy === 'autopilot'
      ? this.tasks.moveStatus(task.id, move)
      : this.tasks.moveBack(task.id, move, task.position);
  }

  /** Delete a run a failed start made, best-effort: a failure is logged, never thrown. */
  private async discardRun(
    runId: string,
    kind: ResolvedRunTarget['kind'],
  ): Promise<void> {
    try {
      await (kind === 'team'
        ? this.executor.deleteRun(runId)
        : this.chats.delete(runId));
    } catch (error) {
      this.logger.warn(
        `could not delete run ${runId} after a failed start: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /**
   * Refuse a card whose agent is still working.
   *
   * The status check above cannot answer this on its own: a card dragged out
   * of `in_progress` by hand still points at the run it started, and starting
   * a second one would leave the first working in a worktree nothing names.
   *
   * It asks the RUN rather than merely noticing the id, because a settled run
   * is a card's history and not a claim on it — a task that has been through
   * review must be runnable again, and a bare `runId !== null` would refuse
   * every card that had ever run once.
   */
  /**
   * The cap and the breaker, enforced where the run is actually made.
   *
   * `GET /v1/projects/:id/queue` already narrows its handout to the free
   * slots, and that is a convenience rather than the guard: it answers a
   * conductor that asked, and nothing obliges a conductor to ask. This is the
   * line — the daemon refusing, over the rows, inside the per-project gate, so
   * two windows that polled in the same instant cannot both get past it.
   *
   * Only an autopilot start is bounded. A person pressing Run has decided to
   * spend the disk, and the breaker exists to stop UNATTENDED work — refusing
   * them is how they would be prevented from checking that the thing which
   * broke is fixed before they re-arm.
   *
   * A card its user STOPPED, or an unannounced interruption cut off
   * (`Task.interruptedBy`), is
   * refused here too, for the same reason the cap is: the queue already keeps
   * it out of the handout, and that is the fast answer rather than the line.
   *
   * So is a card whose run COMPLETED, while the intake is not a waiting column:
   * the queue drops it there too — and one a card it is blocked by has not
   * reached `done`.
   */
  private async assertAutopilotMayStart(
    project: Project,
    task: Task,
    input: StartTaskRun,
    em: EntityManager,
  ): Promise<void> {
    if ((input.startedBy ?? 'user') !== 'autopilot') {
      return;
    }
    if (environment.standMode) {
      throw new ConflictException(
        'AUTOPILOT_OFF_ON_STAND',
        `task ${task.id}: the autopilot starts no card on a stand — press Run to start it`,
      );
    }
    if (task.stoppedAt !== null && task.interruptedBy !== null) {
      throw new ConflictException(
        'TASK_INTERRUPTED',
        `task ${task.id}: ${interruptedReason(task.interruptedBy, runTaskStep(task))}`,
      );
    }
    if (task.stoppedAt !== null) {
      throw new ConflictException(
        'TASK_STOPPED_BY_USER',
        `task ${task.id} was stopped by its user — the autopilot leaves it alone until Run is pressed`,
      );
    }
    if (
      leavesFinishedCardsAlone(project.autopilotIntakeStatus) &&
      task.runId !== null &&
      (await this.runDao.getById(task.runId, em))?.status === 'completed'
    ) {
      throw new ConflictException(
        'TASK_FINISHED',
        `task ${task.id}'s run has finished — the autopilot leaves it alone until Run is pressed`,
      );
    }
    const queue = await this.queue.readRaw(project.id);
    const waitingOn = unfinishedBlockers(
      parseBlockedBy(task.blockedBy),
      queue.cardsById,
    );
    if (waitingOn.length > 0) {
      throw new ConflictException(
        'TASK_BLOCKED_BY_CARDS',
        `task ${task.id}: ${waitingOnBlockersReason(
          waitingOn.map((card) => ({
            key: taskIdentifier(queue.taskKey, card.number),
            title: card.title,
            status: card.status,
          })),
          runTaskStep(task),
        )}`,
      );
    }
    if (queue.breakerOpen) {
      throw new ConflictException(
        'AUTOPILOT_BREAKER_OPEN',
        `project ${project.id} has ${queue.failureStreak} failed runs in a row — re-arm it before the autopilot starts another`,
      );
    }
    if (queue.limitHoldUntil !== null) {
      throw new ConflictException(
        'AUTOPILOT_LIMIT_HOLD',
        `project ${project.id} waits for its usage limit to reset at ${queue.limitHoldUntil.toISOString()}`,
      );
    }
    if (queue.running >= queue.cap) {
      throw new ConflictException(
        'AUTOPILOT_AT_CAP',
        `project ${project.id} is already running ${queue.running} of ${queue.cap} tasks`,
      );
    }
  }

  private async assertNotAlreadyRunning(
    task: Task,
    em: EntityManager,
    { pendingIsIdle = false }: { pendingIsIdle?: boolean } = {},
  ): Promise<void> {
    if (task.runId === null) {
      return;
    }
    const run = await this.runDao.getById(task.runId, em);
    const idle =
      !run ||
      isTerminalRunStatus(run.status) ||
      (pendingIsIdle && run.status === 'pending');
    if (!idle) {
      throw new ConflictException(
        'TASK_ALREADY_RUNNING',
        `task ${task.id} is already being worked by run ${task.runId}`,
      );
    }
  }

  private async require(taskId: string, em: EntityManager): Promise<Task> {
    const task = await this.taskDao.getById(taskId, em);
    if (!task) {
      throw new NotFoundException(
        'TASK_NOT_FOUND',
        `no task with id ${taskId}`,
      );
    }
    return task;
  }

  private async requireProject(
    projectId: string,
    em: EntityManager,
  ): Promise<Project> {
    const project = await this.projectDao.getById(projectId, em);
    if (!project) {
      throw new NotFoundException(
        'PROJECT_NOT_FOUND',
        `no project with id ${projectId}`,
      );
    }
    return project;
  }
}

/** Whether the folder a caller read, and may have cut a worktree from, is no longer the one named. */
function folderMoved(read: string | undefined, named: string): boolean {
  return read !== undefined && read !== named;
}

/** The card's option, or the worktree it kept, moved between the caller's read and this start. */
function workplaceChanged(task: Task): ConflictException {
  return new ConflictException(
    'TASK_WORKPLACE_CHANGED',
    `Whether task ${task.id} gets a worktree changed while it was starting — start it again`,
  );
}

function cardInstructions(
  labelInstructions: string | null,
  kind: 'agent' | 'team',
  { cwd, inCheckout, elsewhere }: PlacedTaskRun,
  task: Task,
): string {
  return composeTaskInstructions(
    labelInstructions,
    elsewhere === true ? 'machine' : kind,
    null,
    inCheckout === null ? null : checkoutInstructions(cwd, inCheckout),
    task.parentId !== null,
    trackerOf(task),
  );
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The card's end of the run↔task edge — the three fields a start writes. */
type RunEdge = Pick<Task, 'runId' | 'branch' | 'worktreePath'>;

/**
 * The card's identifier for the run row, or nothing at all.
 *
 * A SPREAD rather than a value, because both create inputs spell the field
 * `taskIdentifier?: string` — optional, not nullable, exactly as `taskId` is —
 * so a card with no identifier says nothing rather than sending a null the
 * input has no shape for. `taskIdentifier` itself already answers null for
 * a card with no number or a project with no key.
 */
function identifierOf(
  task: Task,
  project: Project,
): { taskIdentifier?: string } {
  const identifier = taskIdentifier(project.taskKey, task.number);
  return identifier === null ? {} : { taskIdentifier: identifier };
}
