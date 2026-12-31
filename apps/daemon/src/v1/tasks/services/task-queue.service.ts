import { Injectable } from '@nestjs/common';

import { interruptedReason } from '../../../utils/stop-cause';
import {
  type CheckoutState,
  checkoutStateOf,
} from '../../agents/utils/repository-root';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { machineIdOf } from '../../machines/utils/machine-location';
import type {
  ActiveTask,
  BlockedTask,
  ProjectQueue,
  ProjectQueueRaw,
  QueuedTask,
  RawActiveTask,
} from '../../projects/projects.types';
import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { taskIdentifier } from '../../projects/utils/project-key';
import { RunTeamService } from '../../teams/services/run-team.service';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import type { Task } from '../entity/task.entity';
import type { WorkingThread } from '../tasks.types';
import { leavesFinishedCardsAlone } from '../utils/armed-intake';
import {
  isRunTargetProblem,
  resolveRunTarget,
  RUN_TARGET_PROBLEM_REASON,
} from '../utils/run-target';
import { runTaskStep } from '../utils/run-task-step';
import {
  parseBlockedBy,
  unfinishedBlockers,
  waitingOnBlockersReason,
} from '../utils/task-blockers';
import { epicLevel } from '../utils/worker';
import { RefusedStartsService } from './refused-starts.service';
import { TaskEventBus } from './task-events.bus';
import {
  TaskWorkplaceService,
  workingThreadsText,
} from './task-workplace.service';

/**
 * Why a card naming a team the library no longer holds cannot be started.
 *
 * `RunTargetProblem` / `RUN_TARGET_PROBLEM_REASON` / `RUN_TARGET_PROBLEM_CODE`
 * live in `tasks.types.ts` and `utils/run-target.ts`, and neither is this
 * service's to widen: `resolveRunTarget` answers purely from the levels it is
 * handed (a task, a project) and has no way to ask the team LIBRARY
 * whether a slug still exists — only a caller that also holds
 * `TeamStoreService` can ask that, which is exactly why this check lives
 * here rather than in `resolveRunTarget` itself. So it is its own named
 * export rather than a third member of that record.
 *
 * A function rather than a bare string, because the sentence has to NAME the
 * missing slug.
 */
export function missingTeamReason(slug: string): string {
  return `its team "${slug}" no longer exists in the library — point this task at a different team, or an agent`;
}

/** Why the armed autopilot leaves a card alone after its run was stopped. */
export function stoppedByUserReason(step: string): string {
  return `you stopped its last run — the autopilot leaves a stopped task alone; ${step} to start it again`;
}

/** Why the armed autopilot leaves alone a card attached to a thread that may ask. */
export function attachedThreadAsksReason(
  title: string | null,
  step: string,
): string {
  const thread = title === null ? '' : ` "${title}"`;
  return `its attached thread${thread} may ask for approval — the autopilot leaves it alone; ${step} to continue it there`;
}

/**
 * How long a card whose worktree could not be prepared is held in `blocked`
 * before the autopilot tries it again (`Task.prepareFailedAt`). Long enough
 * that a lasting failure costs the cards behind it one tick in this many
 * minutes rather than every tick; short enough that one which heals on its own
 * (a folder that comes back, another checkout letting go of the branch) does
 * not wait on a press.
 */
export const PREPARE_FAILURE_RETRY_MS = 5 * 60_000;

/** Why a card is held after its worktree could not be prepared. */
export function worktreeUnpreparedReason(
  gitLine: string | null,
  step: string,
): string {
  const cause = gitLine === null ? '' : `: ${gitLine}`;
  return `its separate copy could not be prepared${cause} — the autopilot tries again in a few minutes, or ${step} once that is fixed`;
}

/** Why a card is held after its start was refused for a reason waiting does not change: no retry is promised, since none comes. */
export function startRefusedReason(refusal: string, step: string): string {
  return `its agent could not be started: ${refusal.replace(/\.$/, '')} — once that is fixed, ${step}, or switch the autopilot off and on; until then it leaves this task alone`;
}

/** How soon a card whose checkout was not free is looked at again; nothing announces a commit or a chat ending to the board. */
export const CHECKOUT_RETRY_MS = 60_000;
/** A silent server is read again this often; the screen also reads at each change of it. */
const SILENT_MACHINE_RETRY_MS = 60_000;

/** Why a card that works in the folder's checkout is held while others work there. */
export function checkoutBusyReason(
  threads: readonly WorkingThread[],
  step: string,
): string {
  return `${workingThreadsText(threads)} — the autopilot starts it once that is done, or ${step} to start it anyway`;
}

/** Why a card is held over what is uncommitted in the checkout it works in. */
export function checkoutNotCleanReason(
  found: string | null,
  step: string,
): string {
  return `${found ?? 'its folder has uncommitted changes'} — the autopilot starts this task once they are committed or cleared, or ${step} to start it anyway`;
}

/**
 * Splits a project's waiting cards into what the autopilot may start now and
 * what it cannot, joining `ProjectQueueService`'s raw read against the
 * team library.
 *
 * That join is the whole reason this service exists rather than the split
 * staying inside `ProjectQueueService`: a card's run target can name a
 * TEAM, and whether that team still exists is a question only
 * `TeamStoreService` (owned by `TeamsModule`) can answer.
 * `ProjectsModule` cannot import `TeamsModule` without reintroducing the
 * cycle its own module doc already refuses (`TasksModule` imports
 * `ProjectsModule`, never the reverse) — but `TasksModule` already imports
 * BOTH `ProjectsModule` and `TeamsModule`, so the join belongs here.
 */
@Injectable()
export class TaskQueueService {
  constructor(
    private readonly projectQueue: ProjectQueueService,
    private readonly teams: TeamStoreService,
    private readonly overlays: TeamOverlayService,
    private readonly runTeams: RunTeamService,
    private readonly workplaces: TaskWorkplaceService,
    private readonly refusedStarts: RefusedStartsService,
    private readonly events: TaskEventBus,
    private readonly links: MachineLinks,
  ) {}

  /**
   * Hold a card whose start the daemon refused for good, until something its
   * start is made from changes ({@link RefusedStartsService}). Only a card still
   * waiting in the intake column: another start may have won meanwhile.
   */
  async holdRefusedStart(
    card: { id: string; projectId: string },
    reason: string,
  ): Promise<void> {
    const raw = await this.projectQueue.readRaw(card.projectId);
    const task = raw.waitingTasks.find((waiting) => waiting.id === card.id);
    if (task === undefined) {
      return;
    }
    this.refusedStarts.hold(task, {
      reason,
      startedFrom: await this.startedFrom(raw, task, targetOf(raw, task)),
    });
    this.events.publishTaskChanged({
      taskId: task.id,
      projectId: task.projectId,
      status: task.status,
    });
  }

  /** Everything a person can change that this card's start is made from, as one comparable text. */
  private async startedFrom(
    raw: ProjectQueueRaw,
    task: Task,
    target: ReturnType<typeof resolveRunTarget>,
  ): Promise<string> {
    return JSON.stringify([
      cardContent(task),
      epicLevel(epicOf(raw, task)),
      epicOf(raw, task)?.location ?? null,
      raw.runSettings,
      await this.versionOf(target, raw.projectId),
    ]);
  }

  /** The files the target is made of as they stand, its base and its agents included; null for a bare CLI. */
  private async versionOf(
    target: ReturnType<typeof resolveRunTarget>,
    projectId: string,
  ): Promise<string | null> {
    try {
      if (target.kind === 'team') {
        const here = await this.overlays.teamHere(target.teamSlug, projectId);
        return (await this.teams.get(here.slug)).hash;
      }
      if (target.kind === 'saved-agent') {
        const id = await this.overlays.agentHere(target.agentId, projectId);
        return (await this.teams.agents.get(id)).hash;
      }
      return null;
    } catch {
      return 'unreadable';
    }
  }

  async read(projectId: string): Promise<ProjectQueue> {
    const raw = await this.projectQueue.readRaw(projectId);
    // One listing for the whole batch rather than a `get()` per card:
    // `TeamStoreService.get()` THROWS `NotFoundException` for a slug that
    // is not in the library, so per-card would mean a try/catch around every
    // team-targeted waiting task instead of one Set membership check.
    const summaries = await this.overlays.list();
    const teamNames = new Map(
      summaries.map(({ slug, shownName }) => [slug, shownName]),
    );
    const library = new Set(teamNames.keys());

    // Split BEFORE the cap is applied, so a blocked card cannot occupy one of
    // the slots the handout is narrowed to — otherwise a project with a cap of
    // one and a misconfigured card at the head of the column would starve
    // every runnable card behind it, which is the loop from the other side.
    // Read once per slug per sweep: one board is usually pointed at one team.
    const overlayRefusals = new Map<
      string,
      Awaited<ReturnType<TeamOverlayService['refusalOf']>>
    >();
    const overlayRefusalOf = async (
      slug: string,
    ): ReturnType<TeamOverlayService['refusalOf']> => {
      if (!overlayRefusals.has(slug)) {
        overlayRefusals.set(
          slug,
          await this.overlays.refusalOf(slug, projectId),
        );
      }
      return overlayRefusals.get(slug) ?? null;
    };

    const cardsElsewhere = new Set<string>();
    const checkouts = new Map<string, CheckoutState>();
    const threadsAtWork = new Map<string, WorkingThread[]>();
    const checkoutOf = async (folder: string): Promise<CheckoutState> => {
      const known = checkouts.get(folder) ?? (await checkoutStateOf(folder));
      checkouts.set(folder, known);
      return known;
    };
    const threadsIn = async (root: string): Promise<WorkingThread[]> => {
      const known =
        threadsAtWork.get(root) ??
        (await this.workplaces.threadsAtWorkIn(root, null));
      threadsAtWork.set(root, known);
      return known;
    };
    /** The checkout each startable card that gets no worktree works in. */
    const checkoutRoots = new Map<string, string>();

    const startable: { task: Task; folder: string }[] = [];
    const blocked: BlockedTask[] = [];
    const stopped = new Set(raw.stoppedTaskIds);
    const working = new Set([
      ...raw.active.map((active) => active.id),
      ...raw.startingTaskIds,
    ]);
    const finished = new Set(raw.finishedTaskIds);
    const now = Date.now();
    for (const task of raw.waitingTasks) {
      // A card sitting in the intake column whose run is still LIVE is not
      // waiting work: it is being worked — in the thread, by the user, or
      // after a hand drag out of `in_progress`. The start route refuses it
      // (`TASK_ALREADY_RUNNING`), so handing it out only bought a worktree
      // prepared and given back on every tick for as long as the run went on.
      // Dropped rather than listed as blocked: the board already draws it as
      // working (`active`), and it is not refused for anything the user could
      // fix.
      if (working.has(task.id)) {
        continue;
      }
      // A card whose last run the USER stopped is theirs to restart. The
      // settle moves a cancelled card back to the intake column so a press can
      // start it again — which is also exactly what the armed autopilot reads
      // as waiting work, so it restarted the card within seconds and re-sent
      // its brief into the same thread: REPORTED as "i stopped thread - and i
      // seee my messae was sent second time". The mark is the CARD's and
      // outlives the user carrying the thread on themselves, which is how the
      // same restart came back once the run had moved past `cancelled`. Only
      // while armed, since nothing else would restart it; a Run press clears
      // it.
      if (raw.enabled && stopped.has(task.id)) {
        const cause = raw.interruptedTasks.get(task.id);
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason:
            cause === undefined
              ? stoppedByUserReason(runTaskStep(task))
              : interruptedReason(cause, runTaskStep(task)),
          kind: 'stopped',
          retryInMs: null,
        });
        continue;
      }
      // Its run completed and the agent has the card. An intake the autopilot
      // starts from would send its brief into that finished thread every tick.
      if (leavesFinishedCardsAlone(raw.intakeStatus) && finished.has(task.id)) {
        continue;
      }
      const attachedRun = raw.attachedRuns.get(task.id);
      if (
        raw.enabled &&
        attachedRun !== undefined &&
        (await this.runTeams.mayAsk(attachedRun))
      ) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: attachedThreadAsksReason(
            attachedRun.title,
            runTaskStep(task),
          ),
          kind: 'attached',
          retryInMs: null,
        });
        continue;
      }
      // The same resolution the start route performs, asked here so the
      // conductor never cuts a worktree for a run that will be refused. It
      // reads the two rows the route reads and nothing else, which is what
      // keeps the two answers the same — a second, looser predicate here would
      // hand out work the route then declines, restoring the churn.
      const target = targetOf(raw, task);
      // A slug the library no longer holds is broken in BOTH states, which is
      // why this is asked AHEAD of the armed/disarmed split rather than inside
      // it. On an armed board it is the churn loop; on a disarmed one a hand
      // press cuts a worktree and then 404s TEAM_NOT_FOUND — the same dead
      // end, reached by the only door left open there.
      if (
        !isRunTargetProblem(target) &&
        target.kind === 'team' &&
        !library.has(target.teamSlug)
      ) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: missingTeamReason(target.teamSlug),
          kind: 'missing-team',
          retryInMs: null,
        });
        continue;
      }
      // A team or an agent that cannot be put together breaks both states too.
      const overlayRefusal =
        !isRunTargetProblem(target) && target.kind === 'team'
          ? await overlayRefusalOf(target.teamSlug)
          : target.kind === 'saved-agent'
            ? await this.overlays.agentRefusalOf(target.agentId, projectId)
            : null;
      if (overlayRefusal !== null) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          ...overlayRefusal,
          kind: 'overlay',
          retryInMs: null,
        });
        continue;
      }
      if (isRunTargetProblem(target)) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: RUN_TARGET_PROBLEM_REASON[target.reason],
          kind: 'run-target',
          retryInMs: null,
        });
        continue;
      }
      // Asked after the run settings, so a card that also has a problem only a
      // person can fix is reported as that; only while armed, since a Run press
      // still starts a blocked card.
      if (raw.enabled) {
        const waitingOn = unfinishedBlockers(
          parseBlockedBy(task.blockedBy),
          raw.cardsById,
        );
        if (waitingOn.length > 0) {
          blocked.push({
            id: task.id,
            title: task.title,
            identifier: taskIdentifier(raw.taskKey, task.number),
            reason: waitingOnBlockersReason(
              waitingOn.map((card) => ({
                key: taskIdentifier(raw.taskKey, card.number),
                title: card.title,
                status: card.status,
              })),
              runTaskStep(task),
            ),
            kind: 'dependency',
            retryInMs: null,
          });
          continue;
        }
      }
      const location =
        attachedRun === undefined
          ? await this.workplaces.locationOf(
              target,
              { id: projectId, location: raw.location },
              [task.location, epicOf(raw, task)?.location],
            )
          : attachedRun.location;
      const machineId = machineIdOf(location);
      const problem =
        machineId === null ? null : this.links.problemOf(machineId);
      if (problem !== null) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: `${problem.words}.`,
          kind: 'machine',
          retryInMs: problem.passing ? SILENT_MACHINE_RETRY_MS : null,
        });
        continue;
      }
      const elsewhere = attachedRun === undefined && location !== null;
      if (elsewhere) {
        cardsElsewhere.add(task.id);
      }
      const folder =
        attachedRun === undefined
          ? await this.workplaces.folderOf(task, raw)
          : (task.folder ?? raw.folder);
      const checkout =
        attachedRun === undefined && !elsewhere
          ? await checkoutOf(folder)
          : null;
      const inCheckout =
        checkout !== null && this.workplaces.usesCheckout(task, raw, checkout);
      if (inCheckout) {
        const { root } = checkout;
        checkoutRoots.set(task.id, root);
        const others = raw.enabled
          ? (await threadsIn(root)).filter(
              (thread) => thread.runId !== task.runId,
            )
          : [];
        if (others.length > 0) {
          blocked.push({
            id: task.id,
            title: task.title,
            identifier: taskIdentifier(raw.taskKey, task.number),
            reason: checkoutBusyReason(others, runTaskStep(task)),
            kind: 'checkout',
            retryInMs: CHECKOUT_RETRY_MS,
          });
          continue;
        }
      }
      const refused = raw.enabled
        ? this.refusedStarts.reasonOf(
            task.id,
            await this.startedFrom(raw, task, target),
          )
        : null;
      if (refused !== null) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: startRefusedReason(refused, runTaskStep(task)),
          kind: 'start',
          retryInMs: null,
        });
        continue;
      }
      // Main could not make this card's worktree on an earlier tick — see
      // `Task.prepareFailedAt`. Asked LAST, so a card that also has a problem
      // the run settings answer is reported as that, not as a timed hold. A
      // stamp in the future (the clock was set back) counts as expired, or it
      // would hold the card until the clock caught up.
      const failedAt = task.prepareFailedAt?.getTime() ?? null;
      const overCheckout = task.prepareFailedCause === 'checkout';
      const retryMs = overCheckout
        ? CHECKOUT_RETRY_MS
        : PREPARE_FAILURE_RETRY_MS;
      if (
        raw.enabled &&
        failedAt !== null &&
        overCheckout === inCheckout &&
        now >= failedAt &&
        now - failedAt < retryMs
      ) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: overCheckout
            ? checkoutNotCleanReason(
                task.prepareFailedReason,
                runTaskStep(task),
              )
            : worktreeUnpreparedReason(
                task.prepareFailedReason,
                runTaskStep(task),
              ),
          kind: overCheckout ? 'checkout' : 'worktree',
          retryInMs: retryMs - (now - failedAt),
        });
        continue;
      }
      startable.push({ task, folder });
    }

    const queued = startable
      .slice()
      .sort((a, b) => a.task.position - b.task.position)
      .map(({ task, folder }) =>
        toQueued(
          task,
          folder,
          raw.taskKey,
          raw.attachedRuns.has(task.id),
          checkoutRoots.has(task.id),
          cardsElsewhere.has(task.id),
        ),
      );
    // One card per checkout at a time: the next one is held until it is free.
    const taken = new Set<string>();
    const startableNow = queued.filter((task) => {
      const root = checkoutRoots.get(task.id);
      if (root === undefined) {
        return true;
      }
      const free = !taken.has(root);
      taken.add(root);
      return free;
    });
    const named = ({ teamSlug, ...task }: RawActiveTask): ActiveTask => ({
      ...task,
      teamName: teamSlug === null ? null : (teamNames.get(teamSlug) ?? null),
    });
    return {
      projectId: raw.projectId,
      enabled: raw.enabled,
      intakeStatus: raw.intakeStatus,
      cap: raw.cap,
      running: raw.running,
      waiting: queued.length,
      breakerOpen: raw.breakerOpen,
      failureStreak: raw.failureStreak,
      eligible: raw.handOutWork ? startableNow.slice(0, raw.freeSlots) : [],
      queued,
      // Reported whatever the autopilot's own state: a card that names no agent
      // is broken while the project is disarmed too, and a user who switches
      // autopilot on to find out why nothing happens has been told nothing.
      blocked,
      active: raw.active.map(named),
      working: raw.working.map(named),
      statusCounts: raw.statusCounts,
    };
  }
}

function epicOf(raw: ProjectQueueRaw, task: Task): Task | null {
  return task.parentId === null
    ? null
    : (raw.epicsById.get(task.parentId) ?? null);
}

function targetOf(
  raw: ProjectQueueRaw,
  task: Task,
): ReturnType<typeof resolveRunTarget> {
  return resolveRunTarget([task, ...epicLevel(epicOf(raw, task)), raw]);
}

/** What a person can edit on a card; its place in the column is not an edit. */
function cardContent(task: Task): unknown[] {
  return [
    task.title,
    task.description,
    task.attachments,
    task.labels,
    task.blockedBy,
    task.priority,
    task.dueDate,
    task.folder,
    task.agentKind,
    task.model,
    task.effort,
    task.contextWindow,
    task.modelParameters,
    task.approval,
    task.configDir,
    task.teamSlug,
    task.agentId,
    task.createWorktree,
    task.location,
    task.runId,
    task.runAttachedAt,
  ];
}

function toQueued(
  task: {
    id: string;
    title: string;
    number: number | null;
    status: QueuedTask['status'];
    position: number;
  },
  folder: string,
  taskKey: string | null,
  runAttached: boolean,
  checkout: boolean,
  elsewhere: boolean,
): QueuedTask {
  return {
    id: task.id,
    title: task.title,
    identifier: taskIdentifier(taskKey, task.number),
    status: task.status,
    position: task.position,
    // The inheritance is resolved HERE and nowhere downstream: the conductor
    // runs in the Electron process off this handout alone, and a second copy
    // of "null means the project's" is how the timer and the board come to cut
    // worktrees from two different repositories.
    folder,
    runAttached,
    checkout,
    elsewhere,
  };
}
