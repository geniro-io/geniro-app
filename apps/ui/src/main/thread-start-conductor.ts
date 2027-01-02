import type { DaemonHandle } from '../shared/contracts';
import {
  daemonPost,
  daemonRead,
  DaemonRefusal,
  messageOf,
} from './daemon-call';
import { StartsThere } from './starts-there';
import {
  isCheckoutNotFree,
  isRefusedForGood,
  mayGiveBack,
  prepareRunWorktree,
  refusalTextOf,
  reportFailure,
  runSnapshotOf,
  type RunStartDeps,
  type RunStarter,
  startRunIn,
  startRunOn,
  workPlaceOf,
} from './task-run-start';

/**
 * How often the approved starts are read.
 *
 * Shorter than the autopilot's: a start the user approved is one a person is
 * waiting on, and nothing else is going to wake this drain.
 */
const TICK_INTERVAL_MS = 5_000;

const APPROVED_STARTS_PATH = '/v1/command-center/starts?state=approved';

/** One start the command center's manager filed and the user approved. */
type ApprovedStart = ApprovedCardStart | ApprovedThreadStart;

/** A start that files a board card: its worktree is cut from the card's folder. */
interface ApprovedCardStart {
  kind: 'card';
  taskId: string;
  projectId: string;
  title: string;
  status: string;
  /**
   * Where to cut the worktree from, resolved by the daemon against the
   * project's folder, as the autopilot's queue handout is. Read as given.
   */
  folder: string;
  /** The card gets no worktree and works in `folder`'s current checkout. */
  checkout?: boolean;
  /** Its agent works on another machine, so no worktree is cut. */
  elsewhere?: boolean;
  /** Who the run is started for, as the daemon recorded the request. */
  startedBy: 'manager' | 'user';
}

/** A thread with no board card: it runs in its project's folder, as a chat does. */
interface ApprovedThreadStart {
  kind: 'thread';
  startId: string;
  projectId: string;
  title: string;
  folder: string;
  startedBy: 'manager';
}

function starterOf(start: ApprovedCardStart): RunStarter {
  return { startedBy: start.startedBy === 'user' ? 'user' : 'manager' };
}

function startIdOf(start: ApprovedStart): string {
  return start.kind === 'thread' ? start.startId : start.taskId;
}

export interface ThreadStartDeps extends RunStartDeps {
  /** The daemon to talk to, or null while none is running. */
  handle: () => DaemonHandle | null;
  /**
   * Whether any approved start is waiting, after each read. The daemon stays
   * open only while one is, the way an armed autopilot project holds it.
   */
  holdDaemon: (waiting: boolean) => void;
  log: (message: string) => void;
  /** Injectable so a spec drives the tick without a real clock. */
  intervalMs?: number;
}

/**
 * The drain that starts the threads the command center's manager filed.
 *
 * It is the autopilot's twin for a start the user approved by hand, and it
 * lives in main for the same reasons the autopilot does: a window is not
 * needed for the start to happen, and the worktree is git's to make. It starts
 * with the user's default approval and names itself `manager` as the starter:
 * the start is the user's, so it is never the autopilot's forced `auto`.
 *
 * Like the autopilot it decides nothing about capacity or whether a start is
 * allowed — the daemon answers both at the route that makes the run.
 */
export class ThreadStartConductor {
  private timer: ReturnType<typeof setInterval> | null = null;
  /** One tick at a time: a slow tick must not overlap the next. */
  private ticking = false;
  /** Whether the last read failed, so an outage is logged once, not per tick. */
  private unreachable = false;
  /** Starts already logged as naming no folder, so the log does not repeat. */
  private readonly foldless = new Set<string>();
  private readonly there = new StartsThere();

  constructor(private readonly deps: ThreadStartDeps) {}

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
  }

  /**
   * One sweep. Exposed so a spec drives it directly.
   *
   * A daemon that is not ready or not reachable skips the tick silently; every
   * other failure is logged and stepped over, as the autopilot does.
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
      const starts = await this.readApproved(handle);
      if (starts === null) {
        return;
      }
      this.deps.holdDaemon(starts.length > 0);
      for (const start of starts) {
        await this.startOne(handle, start);
      }
    } catch (error) {
      this.deps.log(`thread starts could not be drained: ${messageOf(error)}`);
    } finally {
      this.ticking = false;
    }
  }

  private async readApproved(
    handle: DaemonHandle,
  ): Promise<ApprovedStart[] | null> {
    try {
      const body = await daemonRead<{ starts: ApprovedStart[] }>(
        handle,
        APPROVED_STARTS_PATH,
        this.deps.fetchTimeoutMs,
      );
      this.unreachable = false;
      return body.starts;
    } catch (error) {
      if (!this.unreachable) {
        this.unreachable = true;
        this.deps.log(`thread starts could not be read: ${messageOf(error)}`);
      }
      return null;
    }
  }

  private async startOne(
    handle: DaemonHandle,
    start: ApprovedStart,
  ): Promise<void> {
    if (typeof start.folder !== 'string' || start.folder.trim() === '') {
      if (!this.foldless.has(startIdOf(start))) {
        this.foldless.add(startIdOf(start));
        this.deps.log(
          `thread start for "${start.title}" names no folder to cut its worktree from`,
        );
      }
      return;
    }
    // It takes no worktree, and may work on another machine: the daemon alone knows.
    if (start.kind === 'thread') {
      this.there.begin(start.startId, () => this.startThread(handle, start));
      return;
    }
    if (start.elsewhere === true) {
      this.there.begin(start.taskId, () => this.startInPlace(handle, start));
      return;
    }
    if (start.checkout === true) {
      await this.startInPlace(handle, start);
      return;
    }

    const prepared = await prepareRunWorktree(this.deps, start);
    if (!prepared.ok) {
      this.deps.log(
        `thread start could not prepare a worktree for "${start.title}": ${prepared.gitLine}`,
      );
      await this.reportFailed(handle, start, prepared.gitLine);
      return;
    }
    const worktree = prepared.worktree;

    try {
      await startRunOn(this.deps, handle, start, worktree, starterOf(start));
      this.deps.log(
        `thread start began "${start.title}" ${workPlaceOf(worktree)}`,
      );
    } catch (error) {
      this.deps.log(
        `thread start did not begin "${start.title}": ${messageOf(error)}`,
      );
      if (isRefusedForGood(error)) {
        await this.reportFailed(handle, start, refusalTextOf(error));
      }
      if (worktree.reused) {
        return;
      }
      if (!(await mayGiveBack(this.deps, handle, start.taskId, error))) {
        this.deps.log(
          `thread start left the worktree for "${start.title}" in place: a start of the card may be using it`,
        );
        return;
      }
      await this.deps
        .discardWorktree(start.taskId)
        .catch((cleanupError: unknown) => {
          this.deps.log(
            `thread start could not release the worktree for "${start.title}": ${messageOf(cleanupError)}`,
          );
        });
    }
  }

  /**
   * Start a card in its folder's current checkout, or on another machine. A checkout
   * that is not free is reported rather than tried again: only a person's Run press may start there
   * anyway, and nobody is asked here.
   */
  private async startInPlace(
    handle: DaemonHandle,
    start: ApprovedCardStart,
  ): Promise<void> {
    try {
      await startRunIn(
        this.deps,
        handle,
        start,
        {
          stampDir: start.folder,
          branch: null,
          folder: start.folder,
          ...(start.checkout === true
            ? { checkout: { confirmed: false } }
            : {}),
        },
        starterOf(start),
      );
      this.deps.log(
        start.checkout === true
          ? `thread start began "${start.title}" in the current checkout of ${start.folder}`
          : `thread start began "${start.title}" on another machine`,
      );
    } catch (error) {
      this.deps.log(
        `thread start did not begin "${start.title}": ${messageOf(error)}`,
      );
      if (isRefusedForGood(error) || isCheckoutNotFree(error)) {
        await this.reportFailed(handle, start, refusalTextOf(error));
      }
    }
  }

  /**
   * Start a thread with no card in its folder. No worktree is made: the run
   * is posted against the folder itself. A refusal that waiting will not
   * change is reported, so the user is not left waiting; anything else is
   * tried again on the next tick.
   */
  private async startThread(
    handle: DaemonHandle,
    start: ApprovedThreadStart,
  ): Promise<void> {
    try {
      await daemonPost(
        handle,
        `/v1/command-center/starts/${encodeURIComponent(start.startId)}/runs`,
        await runSnapshotOf(this.deps, start.folder),
        this.deps.fetchTimeoutMs,
      );
      this.deps.log(`thread start began "${start.title}" in ${start.folder}`);
    } catch (error) {
      if (isTakenByAnotherDrain(error)) {
        return;
      }
      this.deps.log(
        `thread start did not begin "${start.title}": ${messageOf(error)}`,
      );
      if (isRefusedForGood(error)) {
        await this.reportFailed(handle, start, refusalTextOf(error));
      }
    }
  }

  /**
   * Report a start that cannot happen, so the daemon clears the request and
   * wakes the manager. A report that fails is logged, never thrown.
   */
  private async reportFailed(
    handle: DaemonHandle,
    start: ApprovedStart,
    line: string,
  ): Promise<void> {
    try {
      await reportFailure(
        this.deps,
        handle,
        `/v1/command-center/starts/${encodeURIComponent(startIdOf(start))}/failed`,
        line,
      );
    } catch (error) {
      this.deps.log(
        `thread start could not report the failure for "${start.title}": ${messageOf(error)}`,
      );
    }
  }
}

/** The 409 a start gets when another drain of the command center holds it. */
function isTakenByAnotherDrain(error: unknown): boolean {
  return (
    error instanceof DaemonRefusal &&
    error.status === 409 &&
    error.code === 'START_TAKEN'
  );
}
