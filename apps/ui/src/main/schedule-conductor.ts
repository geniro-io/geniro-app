import type { DaemonHandle } from '../shared/contracts';
import {
  daemonPost,
  daemonPostRead,
  daemonRead,
  DaemonRefusal,
  isRefusedForGood,
  messageOf,
  refusalLineOf,
  reportFailure,
  runSnapshotOf,
  type RunStartDeps,
  workPlaceOf,
  type Worktree,
} from './task-run-start';

const TICK_INTERVAL_MS = 20_000;

/**
 * One fire the daemon claimed for this process to start.
 *
 * TWIN PARSER: `DueScheduleFire` in `apps/daemon/src/v1/schedules/`. Read
 * defensively, as the other conductors read the daemon's handouts.
 */
interface DueFire {
  fireId: string;
  scheduleId: string;
  scheduleName: string;
  projectId: string;
  folder: string;
  branch: string;
  /** Its agent works on another machine, so no worktree is cut. */
  elsewhere?: boolean;
}

export interface ScheduleConductorDeps extends Pick<
  RunStartDeps,
  | 'gitStamp'
  | 'agentOptions'
  | 'customInstructions'
  | 'replyLanguage'
  | 'fetchTimeoutMs'
> {
  /** The daemon to talk to, or null while none is running. */
  handle: () => DaemonHandle | null;
  /** Whether any schedule is enabled, after each read: the daemon stays open while one is. */
  holdDaemon: (held: boolean) => void;
  /** Whether a plugin's schedule has a run ahead, which the daemon starts itself while it is up. */
  holdForPlugins: (held: boolean) => void;
  log: (message: string) => void;
  /** Whether this Mac shows a 12-hour clock, read at each start: a run's chat names its time in it. */
  twelveHourClock: () => boolean;
  /** Injectable so a spec drives the tick without a real clock. */
  intervalMs?: number;
  prepareFireWorktree: (input: {
    fireId: string;
    scheduleId: string;
    folder: string;
    branch: string;
    projectId: string;
  }) => Promise<Worktree>;
  discardFireWorktree: (fireId: string) => Promise<unknown>;
  settleFireWorktree: (fireId: string) => Promise<unknown>;
  /** The fires whose worktrees this app still holds. */
  standingFireIds: () => string[];
  /** Which of these fires the daemon calls finished; null when it could not say. */
  finishedFires: (
    handle: DaemonHandle,
    fireIds: string[],
  ) => Promise<ReadonlySet<string> | null>;
}

/**
 * The tick that starts the runs of due schedules, and collects the worktrees of
 * the ones that are over.
 *
 * It lives in main for the autopilot's reasons: no window is needed for a fire
 * to start, and the worktree is git's to make. The daemon decides what is due,
 * missed or busy when it hands fires out; this only prepares a worktree and
 * posts the start.
 */
export class ScheduleConductor {
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private unreachable = false;

  constructor(private readonly deps: ScheduleConductorDeps) {}

  start(): void {
    this.stop();
    this.timer = setInterval(
      () => void this.tick(),
      this.deps.intervalMs ?? TICK_INTERVAL_MS,
    );
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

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
      await this.readPluginSchedules(handle);
      const due = await this.claimDue(handle);
      if (due === null) {
        return;
      }
      this.deps.holdDaemon(due.anyEnabled);
      for (const fire of due.fires) {
        await this.startFire(handle, fire);
      }
      await this.settleFinished(handle);
    } catch (error) {
      this.deps.log(`schedules could not be run: ${messageOf(error)}`);
    } finally {
      this.ticking = false;
    }
  }

  /** Unread, it holds what it held: letting the daemon go would lose the next run. */
  private async readPluginSchedules(handle: DaemonHandle): Promise<void> {
    try {
      const { waiting } = await daemonRead<{ waiting?: unknown }>(
        handle,
        '/v1/plugins/schedules/waiting',
        this.deps.fetchTimeoutMs,
      );
      this.deps.holdForPlugins(waiting === true);
    } catch (error) {
      if (!this.unreachable) {
        this.deps.log(
          `plugin schedules could not be read: ${messageOf(error)}`,
        );
      }
    }
  }

  private async claimDue(
    handle: DaemonHandle,
  ): Promise<{ fires: DueFire[]; anyEnabled: boolean } | null> {
    try {
      const body = await daemonPostRead<{
        fires?: unknown;
        anyEnabled?: unknown;
      }>(handle, '/v1/schedules/due', {}, this.deps.fetchTimeoutMs);
      this.unreachable = false;
      return {
        fires: Array.isArray(body.fires) ? body.fires.filter(isDueFire) : [],
        anyEnabled: body.anyEnabled === true,
      };
    } catch (error) {
      if (!this.unreachable) {
        this.unreachable = true;
        this.deps.log(`schedules could not be read: ${messageOf(error)}`);
      }
      return null;
    }
  }

  private async startFire(handle: DaemonHandle, fire: DueFire): Promise<void> {
    let worktree: Worktree | null;
    try {
      worktree =
        fire.elsewhere === true
          ? null
          : await this.deps.prepareFireWorktree({
              fireId: fire.fireId,
              scheduleId: fire.scheduleId,
              folder: fire.folder,
              branch: fire.branch,
              projectId: fire.projectId,
            });
    } catch (error) {
      const line = messageOf(error).trim() || 'git failed without saying why';
      this.deps.log(
        `schedule "${fire.scheduleName}" could not prepare a worktree: ${line}`,
      );
      await this.reportFailed(handle, fire, line);
      return;
    }

    try {
      await daemonPost(
        handle,
        `/v1/schedules/fires/${encodeURIComponent(fire.fireId)}/runs`,
        {
          branch: worktree?.branch ?? null,
          twelveHourClock: this.deps.twelveHourClock(),
          ...(await runSnapshotOf(this.deps, worktree?.path ?? fire.folder)),
        },
        this.deps.fetchTimeoutMs,
      );
      this.deps.log(
        `schedule "${fire.scheduleName}" began ${worktree === null ? 'on another machine' : workPlaceOf(worktree)}`,
      );
    } catch (error) {
      if (isTaken(error)) {
        return;
      }
      this.deps.log(
        `schedule "${fire.scheduleName}" did not begin: ${messageOf(error)}`,
      );
      if (!isRefusedForGood(error)) {
        return;
      }
      await this.reportFailed(handle, fire, refusalLineOf(error));
      if (worktree === null) {
        return;
      }
      await this.deps
        .discardFireWorktree(fire.fireId)
        .catch((cleanupError: unknown) => {
          this.deps.log(
            `schedule "${fire.scheduleName}" could not release its worktree: ${messageOf(cleanupError)}`,
          );
        });
    }
  }

  private async reportFailed(
    handle: DaemonHandle,
    fire: DueFire,
    line: string,
  ): Promise<void> {
    try {
      await reportFailure(
        this.deps,
        handle,
        `/v1/schedules/fires/${encodeURIComponent(fire.fireId)}/failed`,
        line,
      );
    } catch (error) {
      this.deps.log(
        `schedule "${fire.scheduleName}" could not report its failure: ${messageOf(error)}`,
      );
    }
  }

  private async settleFinished(handle: DaemonHandle): Promise<void> {
    const standing = this.deps.standingFireIds();
    if (standing.length === 0) {
      return;
    }
    const finished = await this.deps.finishedFires(handle, standing);
    if (finished === null) {
      return;
    }
    for (const fireId of standing) {
      if (!finished.has(fireId)) {
        continue;
      }
      try {
        await this.deps.settleFireWorktree(fireId);
      } catch (error) {
        this.deps.log(
          `the worktree of scheduled run ${fireId} could not be collected: ${messageOf(error)}`,
        );
      }
    }
  }
}

function isDueFire(value: unknown): value is DueFire {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const fire = value as Record<string, unknown>;
  return (
    typeof fire.fireId === 'string' &&
    typeof fire.scheduleId === 'string' &&
    typeof fire.scheduleName === 'string' &&
    typeof fire.projectId === 'string' &&
    typeof fire.folder === 'string' &&
    typeof fire.branch === 'string'
  );
}

function isTaken(error: unknown): boolean {
  return (
    error instanceof DaemonRefusal &&
    error.status === 409 &&
    error.code === 'SCHEDULE_FIRE_TAKEN'
  );
}
