import { Injectable } from '@nestjs/common';

import { interruptedReason } from '../../../utils/stop-cause';
import type {
  BlockedTask,
  ProjectQueue,
  QueuedTask,
} from '../../projects/projects.types';
import { ProjectQueueService } from '../../projects/services/project-queue.service';
import { taskIdentifier } from '../../projects/utils/project-key';
import { TeamOverlayService } from '../../teams/services/team-overlay.service';
import { TeamStoreService } from '../../teams/services/team-store.service';
import { membersThatAsk } from '../../teams/utils/unattended';
import { leavesFinishedCardsAlone } from '../utils/armed-intake';
import {
  isRunTargetProblem,
  resolveRunTarget,
  RUN_TARGET_PROBLEM_REASON,
} from '../utils/run-target';
import {
  parseBlockedBy,
  unfinishedBlockers,
  waitingOnBlockersReason,
} from '../utils/task-blockers';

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
 * missing slug — a user reading "cannot run unattended" about a card whose
 * team no longer exists would go looking for the wrong fix (repointing it
 * at an agent, when picking a different, real team is just as available).
 */
export function missingTeamReason(slug: string): string {
  return `its team "${slug}" no longer exists in the library — point this task at a different team, or an agent`;
}

/** Why the armed autopilot leaves a card alone after its run was stopped. */
export const STOPPED_BY_USER_REASON =
  'you stopped its last run — the autopilot leaves a stopped task alone; press Run to start it again';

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
export function worktreeUnpreparedReason(gitLine: string | null): string {
  const cause = gitLine === null ? '' : `: ${gitLine}`;
  return `its worktree could not be prepared${cause} — the autopilot tries again in a few minutes, or press Run once that is fixed`;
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
  ) {}

  async read(projectId: string): Promise<ProjectQueue> {
    const raw = await this.projectQueue.readRaw(projectId);
    // One listing for the whole batch rather than a `get()` per card:
    // `TeamStoreService.get()` THROWS `NotFoundException` for a slug that
    // is not in the library, so per-card would mean a try/catch around every
    // team-targeted waiting task instead of one Set membership check.
    const teamNames = new Map(
      (await this.teams.list()).map((summary) => [summary.slug, summary.name]),
    );
    const library = new Set(teamNames.keys());

    // Split BEFORE the cap is applied, so a blocked card cannot occupy one of
    // the slots the handout is narrowed to — otherwise a project with a cap of
    // one and a misconfigured card at the head of the column would starve
    // every runnable card behind it, which is the loop from the other side.
    // Read once per slug per sweep: one board is usually pointed at one
    // team, and every card on it asks the same question of the library.
    const unattended = new Map<string, boolean>();
    const runsUnattended = async (slug: string): Promise<void> => {
      if (!unattended.has(slug)) {
        const { team } = await this.overlays.effectiveBySlug(slug, projectId);
        unattended.set(slug, membersThatAsk(team).length === 0);
      }
    };
    const overlayRefusals = new Map<string, string | null>();
    const overlayRefusalOf = async (slug: string): Promise<string | null> => {
      if (!overlayRefusals.has(slug)) {
        overlayRefusals.set(
          slug,
          await this.overlays.refusalOf(slug, projectId),
        );
      }
      return overlayRefusals.get(slug) ?? null;
    };

    const startable: typeof raw.waitingTasks = [];
    const blocked: BlockedTask[] = [];
    const stopped = new Set(raw.stoppedTaskIds);
    const working = new Set(raw.active.map((active) => active.id));
    const finished = new Set(raw.finishedTaskIds);
    const attached = new Set(raw.attachedTaskIds);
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
              ? STOPPED_BY_USER_REASON
              : interruptedReason(cause),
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
      // The same resolution the start route performs, asked here so the
      // conductor never cuts a worktree for a run that will be refused. It
      // reads the two rows the route reads and nothing else, which is what
      // keeps the two answers the same — a second, looser predicate here would
      // hand out work the route then declines, restoring the churn.
      // Asked as whoever will ACTUALLY press Run on this board. While the
      // autopilot is armed that is the timer, and the refusals that apply only
      // to an unattended run belong in `blocked` — otherwise the conductor goes
      // on cutting a worktree per tick for a card the route then declines. On a
      // DISARMED board nothing unattended will start, so asking as the autopilot
      // would report the whole intake column of a team-targeted project as
      // unstartable when a hand press starts every card in it.
      // The USER arm is resolved whatever the board's state, because it is the
      // only one that keeps a team target INTACT: under 'autopilot' every
      // team-named card collapses to 'team-unattended' and the slug is
      // discarded with it, so this is the only place the library can be asked
      // about that slug at all.
      const asUser = resolveRunTarget([task, raw], 'user');
      // A slug the library no longer holds is broken in BOTH states, which is
      // why this is asked AHEAD of the armed/disarmed split rather than inside
      // it. On an armed board it is the churn loop; on a disarmed one a hand
      // press cuts a worktree and then 404s TEAM_NOT_FOUND — the same dead
      // end, reached by the only door left open there.
      //
      // It also OUTRANKS 'team-unattended': a user told "cannot run
      // unattended" about a card whose team is gone goes looking for the
      // wrong fix — repointing it at an agent, when picking a different, real
      // team is just as available.
      if (
        !isRunTargetProblem(asUser) &&
        asUser.kind === 'team' &&
        !library.has(asUser.teamSlug)
      ) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: missingTeamReason(asUser.teamSlug),
          kind: 'missing-team',
          retryInMs: null,
        });
        continue;
      }
      // A project overlay a run start would refuse breaks both states too.
      const overlayRefusal =
        !isRunTargetProblem(asUser) && asUser.kind === 'team'
          ? await overlayRefusalOf(asUser.teamSlug)
          : null;
      if (overlayRefusal !== null) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: `This project’s overrides of its team cannot be applied — fix them on the team page: ${overlayRefusal}`,
          kind: 'overlay',
          retryInMs: null,
        });
        continue;
      }
      if (raw.enabled && asUser.kind === 'team') {
        await runsUnattended(asUser.teamSlug);
      }
      const resolution = raw.enabled
        ? resolveRunTarget(
            [task, raw],
            'autopilot',
            (slug) => unattended.get(slug) ?? false,
          )
        : asUser;
      if (isRunTargetProblem(resolution)) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: RUN_TARGET_PROBLEM_REASON[resolution.reason],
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
            ),
            kind: 'dependency',
            retryInMs: null,
          });
          continue;
        }
      }
      // Main could not make this card's worktree on an earlier tick — see
      // `Task.prepareFailedAt`. Asked LAST, so a card that also has a problem
      // the run settings answer is reported as that, not as a timed hold. A
      // stamp in the future (the clock was set back) counts as expired, or it
      // would hold the card until the clock caught up.
      const failedAt = task.prepareFailedAt?.getTime() ?? null;
      if (
        raw.enabled &&
        failedAt !== null &&
        now >= failedAt &&
        now - failedAt < PREPARE_FAILURE_RETRY_MS
      ) {
        blocked.push({
          id: task.id,
          title: task.title,
          identifier: taskIdentifier(raw.taskKey, task.number),
          reason: worktreeUnpreparedReason(task.prepareFailedReason),
          kind: 'worktree',
          retryInMs: PREPARE_FAILURE_RETRY_MS - (now - failedAt),
        });
        continue;
      }
      startable.push(task);
    }

    const queued = startable
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((task) =>
        toQueued(task, raw.folder, raw.taskKey, attached.has(task.id)),
      );
    return {
      projectId: raw.projectId,
      enabled: raw.enabled,
      intakeStatus: raw.intakeStatus,
      cap: raw.cap,
      running: raw.running,
      waiting: queued.length,
      breakerOpen: raw.breakerOpen,
      failureStreak: raw.failureStreak,
      eligible: raw.handOutWork ? queued.slice(0, raw.freeSlots) : [],
      queued,
      // Reported whatever the autopilot's own state: a card that names no agent
      // is broken while the project is disarmed too, and a user who switches
      // autopilot on to find out why nothing happens has been told nothing.
      blocked,
      active: raw.active.map(({ teamSlug, ...active }) => ({
        ...active,
        teamName: teamSlug === null ? null : (teamNames.get(teamSlug) ?? null),
      })),
      statusCounts: raw.statusCounts,
    };
  }
}

function toQueued(
  task: {
    id: string;
    title: string;
    number: number | null;
    status: QueuedTask['status'];
    position: number;
    folder: string | null;
  },
  projectFolder: string,
  taskKey: string | null,
  runAttached: boolean,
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
    folder: task.folder ?? projectFolder,
    runAttached,
  };
}
