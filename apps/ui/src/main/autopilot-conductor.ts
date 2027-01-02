import type { DaemonHandle } from '../shared/contracts';
import { daemonRead, messageOf } from './daemon-call';
import { StartsThere } from './starts-there';
import {
  changedFilesLine,
  isCheckoutNotClean,
  isRefusedForGood,
  mayGiveBack,
  prepareRunWorktree,
  readDueEpicChecks,
  reportFailure,
  type RunStartDeps,
  type RunTask,
  sentenceOf,
  startEpicCheck,
  startRunIn,
  startRunOn,
  workPlaceOf,
} from './task-run-start';

/**
 * How often an armed project's queue is read.
 *
 * TWIN: `AUTOPILOT_PICKUP_SECONDS` in `apps/daemon/src/v1/tasks/tasks.types.ts`,
 * which the board tools quote to agents as the delay before a card in an armed
 * intake column starts. Change one and change the other.
 */
const TICK_INTERVAL_MS = 20_000;

/** How long an epic's check that could not be started is left alone. */
const CHECK_RETRY_MS = 5 * 60_000;

/**
 * How long a nudge waits before its sweep, so the burst of board changes one
 * move makes (the card, its run settling, the next card's start) is read once.
 */
const NUDGE_DELAY_MS = 1_000;

/**
 * The approval mode an autopilot run is forced to.
 *
 * A mode that can ASK is refused rather than discouraged: no approval request
 * expires (`approval-registry.ts` holds a plain Map with no timer), and a
 * turn's own silence deadline is SUSPENDED while it waits on a verdict — so an
 * unattended turn does not time out, it waits forever, holding its slot against
 * the cap and its worktree on disk.
 *
 * `acceptEdits` cannot serve: it auto-accepts EDITS and routes every Bash call
 * to the approval seam anyway, so an unattended run parks on the first command
 * it wants to run — the deadlock above, reached by the value chosen to prevent
 * it.
 *
 * TWIN PARSER: `apps/daemon/src/v1/tasks/utils/run-target.ts`
 * `AUTOPILOT_APPROVAL`, which states the whole measurement and is the one that
 * ENFORCES this — it overrides whatever the request carried. The copy here is
 * only what the request carries. This process imports no daemon source (that
 * would pull the Nest graph into the main bundle), so the value is spelled
 * once on each side; change one and change the other.
 */
const AUTOPILOT_APPROVAL = 'auto';

interface QueuedTask {
  id: string;
  title: string;
  status: string;
  /**
   * Where to cut this card's worktree from, ALREADY RESOLVED by the daemon
   * against the project's folder — see `QueuedTaskSchema`. Read as given: the
   * inheritance rule belongs to the process that holds both rows, and a second
   * reading of it here is how a timer and a board come to work in two
   * different repositories.
   */
  folder: string;
  /**
   * The card is attached to a thread already running: its start posts no
   * branch and makes no worktree.
   */
  runAttached?: boolean;
  /**
   * The card gets no worktree and works in `folder`'s current checkout, as the
   * daemon resolved its option against the project's.
   */
  checkout?: boolean;
  /** Its agent works on another machine, so no worktree is cut. */
  elsewhere?: boolean;
}

interface ProjectQueue {
  projectId: string;
  enabled: boolean;
  breakerOpen: boolean;
  eligible: QueuedTask[];
}

/**
 * Which projects are armed — the ID and nothing else.
 *
 * It carried the project's FOLDER until a card could name one of its own. Now
 * that where to cut a worktree from is a per-task answer, resolved by the
 * daemon and handed out with the queue, a folder here would be a second source
 * for the same question and the only one that cannot see the card.
 */
interface ArmedProject {
  id: string;
}

export interface ConductorDeps extends RunStartDeps {
  /** The daemon to talk to, or null while none is running. */
  handle: () => DaemonHandle | null;
  /** Which projects are armed, read fresh each tick. */
  armedProjects: () => Promise<ArmedProject[]>;
  log: (message: string) => void;
  /** Injectable so a spec drives the tick without a real clock. */
  intervalMs?: number;
  nudgeDelayMs?: number;
}

/**
 * The autopilot: a recurring tick in the Electron MAIN process that drains
 * each armed project's intake column.
 *
 * It lives in main, and not in the renderer or the daemon, for three separate
 * reasons. A renderer timer dies with the window and is throttled in the
 * background long before that. The daemon runs no git, and every task needs a
 * worktree. And main already runs a comparable surviving interval in
 * `UpdateService`, which this is modelled on — created in `start()` after a
 * `stop()`, `unref`'d so it is never the reason the process stays alive, and
 * with its period injected so a spec can drive it without a clock.
 *
 * It DECIDES nothing about capacity. Each tick asks the daemon what may start
 * and starts exactly that; the cap and the breaker are enforced daemon-side,
 * at the route that makes the run. A conductor that counted for itself is the
 * shape two open windows defeat, and this one is written so that being wrong
 * about capacity costs a refused start rather than an extra agent.
 */
export class AutopilotConductor {
  private timer: ReturnType<typeof setInterval> | null = null;
  private nudgeTimer: ReturnType<typeof setTimeout> | null = null;
  /** One tick at a time: a slow tick must not overlap the next. */
  private ticking = false;
  /** A nudge came while a sweep ran, which may have read the board before it. */
  private sweepAgain = false;
  private readonly checksHeldUntil = new Map<string, number>();
  private readonly there = new StartsThere();

  constructor(private readonly deps: ConductorDeps) {}

  start(): void {
    this.stop();
    this.timer = setInterval(
      () => void this.tick(),
      this.deps.intervalMs ?? TICK_INTERVAL_MS,
    );
    // Never the reason this process stays alive.
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.nudgeTimer) {
      clearTimeout(this.nudgeTimer);
      this.nudgeTimer = null;
    }
    this.sweepAgain = false;
  }

  /**
   * Sweep soon rather than at the next tick: the board changed (a card moved, a
   * run settled), which is when a slot frees. Only while started.
   */
  nudge(): void {
    if (this.timer === null || this.nudgeTimer !== null) {
      return;
    }
    this.nudgeTimer = setTimeout(() => {
      this.nudgeTimer = null;
      if (this.ticking) {
        this.sweepAgain = true;
        return;
      }
      void this.tick();
    }, this.deps.nudgeDelayMs ?? NUDGE_DELAY_MS);
    this.nudgeTimer.unref?.();
  }

  /**
   * One sweep. Exposed so a spec drives it directly, like `UpdateService.check`.
   *
   * Every failure is logged and stepped over rather than thrown: this runs on
   * a timer with nobody watching, so a throw would end the sweep at its first
   * bad project and leave every other one unattended until the next tick.
   */
  async tick(): Promise<void> {
    if (this.ticking) {
      return;
    }
    const handle = this.deps.handle();
    if (handle === null) {
      return;
    }
    this.ticking = true;
    try {
      const projects = await this.deps.armedProjects();
      for (const project of projects) {
        await this.drain(handle, project).catch((error: unknown) => {
          this.deps.log(
            `autopilot could not sweep project ${project.id}: ${messageOf(error)}`,
          );
        });
      }
    } catch (error) {
      this.deps.log(
        `autopilot could not read its projects: ${messageOf(error)}`,
      );
    } finally {
      this.ticking = false;
      if (this.sweepAgain) {
        this.sweepAgain = false;
        void this.tick();
      }
    }
  }

  private async drain(
    handle: DaemonHandle,
    project: ArmedProject,
  ): Promise<void> {
    const queue = await daemonRead<ProjectQueue>(
      handle,
      `/v1/projects/${encodeURIComponent(project.id)}/queue`,
      this.deps.fetchTimeoutMs,
    );
    if (!queue.enabled || queue.breakerOpen) {
      return;
    }
    // The daemon has already narrowed this to the free slots. Starting those
    // of this Mac one at a time and in order, rather than at once: each start takes a
    // worktree, and a refusal partway through should leave the ones already
    // running alone rather than being answered by a batch that half-failed.
    for (const task of queue.eligible) {
      await this.startOne(handle, task);
    }
    for (const epicId of await readDueEpicChecks(
      this.deps,
      handle,
      project.id,
    )) {
      await this.startCheck(handle, epicId);
    }
  }

  /** One that did not start is left alone for a while, or every tick would cut it another worktree. */
  private async startCheck(
    handle: DaemonHandle,
    epicId: string,
  ): Promise<void> {
    if ((this.checksHeldUntil.get(epicId) ?? 0) > Date.now()) {
      return;
    }
    try {
      await startEpicCheck(this.deps, handle, epicId);
      this.checksHeldUntil.delete(epicId);
      this.deps.log(`autopilot started the check of epic ${epicId}`);
    } catch (error) {
      this.checksHeldUntil.set(epicId, Date.now() + CHECK_RETRY_MS);
      this.deps.log(
        `autopilot could not start the check of epic ${epicId}: ${messageOf(error)}`,
      );
    }
  }

  private async startOne(
    handle: DaemonHandle,
    task: QueuedTask,
  ): Promise<void> {
    const run: RunTask = {
      taskId: task.id,
      title: task.title,
      status: task.status,
      // The CARD's folder, which the daemon has already resolved against the
      // project's — a card may name a checkout of its own, and the project's
      // is only its default. Reading `project.folder` here would run every
      // autopilot start in the project's repository while a hand-pressed Run
      // on the same card used the one it names.
      folder: task.folder,
      attached: task.runAttached === true,
      checkout: task.checkout === true,
      elsewhere: task.elsewhere === true,
      worktreePath: null,
    };
    if (run.elsewhere === true) {
      this.there.begin(run.taskId, () => this.startInFolder(handle, run));
      return;
    }
    if (run.attached || run.checkout) {
      await this.startInFolder(handle, run);
      return;
    }
    const prepared = await prepareRunWorktree(this.deps, run);
    if (!prepared.ok) {
      this.deps.log(
        `autopilot could not prepare a worktree for "${task.title}": ${prepared.gitLine}`,
      );
      await this.reportPrepareFailure(handle, run, prepared.gitLine);
      return;
    }
    const worktree = prepared.worktree;

    try {
      await startRunOn(this.deps, handle, run, worktree, {
        startedBy: 'autopilot',
        approval: AUTOPILOT_APPROVAL,
      });
      this.deps.log(
        `autopilot started "${task.title}" ${workPlaceOf(worktree)}`,
      );
    } catch (error) {
      // The daemon refusing is the ordinary case, not an incident: another
      // window's conductor got there first, or the card moved. Give the
      // worktree back so it is not left behind for a run that never began —
      // unless it was this task's OWN, already standing: then the run that
      // made it may be the reason for the refusal, and be working in it.
      this.deps.log(
        `autopilot did not start "${task.title}": ${messageOf(error)}`,
      );
      await this.reportRefusedStart(handle, run, error);
      if (worktree.reused) {
        return;
      }
      if (!(await mayGiveBack(this.deps, handle, task.id, error))) {
        this.deps.log(
          `autopilot left the worktree for "${task.title}" in place: a start of the card may be using it`,
        );
        return;
      }
      await this.deps
        .discardWorktree(task.id)
        .catch((cleanupError: unknown) => {
          this.deps.log(
            `autopilot could not release the worktree for "${task.title}": ${messageOf(cleanupError)}`,
          );
        });
    }
  }

  /**
   * An attached card continues its thread in that thread's own folder, a card
   * with no worktree works in its folder's checkout, and one of an agent of
   * another machine there: none names a branch, so a refusal has nothing to give back. One over uncommitted changes
   * is reported, since only git can tell the board about them.
   */
  private async startInFolder(
    handle: DaemonHandle,
    run: RunTask,
  ): Promise<void> {
    try {
      await startRunIn(
        this.deps,
        handle,
        run,
        {
          stampDir: run.folder,
          branch: null,
          ...(run.checkout || run.elsewhere === true
            ? { folder: run.folder }
            : {}),
          ...(run.checkout ? { checkout: { confirmed: false } } : {}),
        },
        { startedBy: 'autopilot', approval: AUTOPILOT_APPROVAL },
      );
      this.deps.log(
        run.checkout
          ? `autopilot started "${run.title}" in the current checkout of ${run.folder}`
          : run.elsewhere === true
            ? `autopilot started "${run.title}" on another machine`
            : `autopilot continued "${run.title}" in its attached thread`,
      );
    } catch (error) {
      this.deps.log(
        `autopilot did not start "${run.title}": ${messageOf(error)}`,
      );
      if (isCheckoutNotClean(error)) {
        const changed = await this.deps
          .changedFiles(run.folder)
          .catch(() => null);
        await this.reportPrepareFailure(
          handle,
          run,
          changedFilesLine(changed),
          'checkout',
        );
      }
      await this.reportRefusedStart(handle, run, error);
    }
  }

  /** Hold a card whose start was refused for good, or every sweep would cut a worktree for the same answer. */
  private async reportRefusedStart(
    handle: DaemonHandle,
    run: RunTask,
    error: unknown,
  ): Promise<void> {
    if (isRefusedForGood(error)) {
      await this.reportPrepareFailure(handle, run, sentenceOf(error), 'start');
    }
  }

  /**
   * Tell the daemon this card's worktree could not be made, that its checkout
   * holds uncommitted changes, or that its start was refused — it keeps no
   * record of that otherwise, since no run was made — so it holds the card in
   * `blocked` instead of handing it out on every tick, and decides the retry
   * itself (`Task.prepareFailedAt`). A report that fails is logged, never
   * thrown: the sweep goes on.
   */
  private async reportPrepareFailure(
    handle: DaemonHandle,
    task: Pick<RunTask, 'taskId' | 'title'>,
    line: string,
    cause?: 'checkout' | 'start',
  ): Promise<void> {
    try {
      await reportFailure(
        this.deps,
        handle,
        `/v1/tasks/${encodeURIComponent(task.taskId)}/prepare-failed`,
        line,
        cause,
      );
    } catch (error) {
      this.deps.log(
        `autopilot could not report why it did not start "${task.title}": ${messageOf(error)}`,
      );
    }
  }
}
