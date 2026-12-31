import type { DaemonHandle } from '../shared/contracts';
import { AutopilotConductor } from './autopilot-conductor';
import { useCodeAccountDaemon } from './code-account-env';
import { DaemonKeepAlive, type TaskChange } from './daemon-keepalive';
import { readFinishedFires } from './finished-fires';
import { finishedOracles } from './finished-oracles';
import { countChangedFiles, readGitStamp } from './git-info';
import { PullRequestFollowWatcher } from './pull-request-follow-watcher';
import { PullRequestMerger } from './pull-request-merge';
import { PullRequestMergeWatcher } from './pull-request-merge-watcher';
import { PullRequestStateWatcher } from './pull-request-state-watcher';
import { ScheduleConductor } from './schedule-conductor';
import { readSettings, rememberMergeMethod } from './settings';
import { currentTwelveHourClock } from './system-clock';
import type { RunStartDeps } from './task-run-start';
import { ThreadStartConductor } from './thread-start-conductor';
import { TriggerConductor } from './trigger-conductor';
import {
  prepareFireWorktree,
  prepareWorktree,
  pruneDeletedCardWorktree,
  pruneFireWorktree,
  pruneWorktreeForTask,
  readFireRegistry,
  reapFinishedWorktrees,
  settleFinishedWorktree,
  settleFireWorktree,
} from './worktree-service';

/** How often a Geniro without a window looks again for worktrees whose work is over. */
const COLLECT_EVERY_MS = 60 * 60_000;

export interface BackgroundWorkDeps {
  /** The daemon to talk to, or null while none is running. */
  handle: () => DaemonHandle | null;
  report: (level: 'info' | 'warn', message: string, source: string) => void;
  /** Nobody quits this Geniro and it may never show a window, so it listens for finished cards at all times. */
  windowless: boolean;
}

/**
 * The work that goes on with no window open: the autopilot, the starts the
 * command center filed, schedules, chats a message starts, what becomes of pull
 * requests, and the worktrees all of them leave behind. The app on a Mac and Geniro without a
 * window run this one set.
 */
export class BackgroundWork {
  /** What a board card's Run press starts with too. */
  readonly runStart: RunStartDeps;
  readonly merger: PullRequestMerger;
  private readonly keepAlive: DaemonKeepAlive;
  private readonly autopilot: AutopilotConductor;
  private readonly threadStarts: ThreadStartConductor;
  private readonly schedules: ScheduleConductor;
  private readonly triggers: TriggerConductor;
  private readonly mergeWatcher: PullRequestMergeWatcher;
  private readonly stateWatcher: PullRequestStateWatcher;
  private readonly followWatcher: PullRequestFollowWatcher;
  private collecting = false;
  private collectTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly deps: BackgroundWorkDeps) {
    const { handle, report } = deps;
    const info = (source: string) => (message: string) =>
      report('info', message, source);
    const warn = (source: string) => (message: string) =>
      report('warn', message, source);
    const worktreeLog = {
      log: (level: 'info' | 'warn', message: string) =>
        report(level, message, 'worktree'),
    };

    useCodeAccountDaemon(handle);
    this.keepAlive = new DaemonKeepAlive(info('autopilot-keepalive'));
    const hold =
      (reason: Parameters<DaemonKeepAlive['hold']>[0]) =>
      (held: boolean): void => {
        this.keepAlive.useDaemon(handle());
        this.keepAlive.hold(reason, held);
      };

    this.runStart = {
      prepareWorktree: (input) => prepareWorktree(input, worktreeLog),
      discardWorktree: pruneWorktreeForTask,
      gitStamp: readGitStamp,
      changedFiles: countChangedFiles,
      agentOptions: () => readSettings().agentOptions,
      customInstructions: () => readSettings().customInstructions,
      replyLanguage: () => readSettings().replyLanguage,
    };
    this.autopilot = new AutopilotConductor({
      ...this.runStart,
      handle,
      armedProjects: () => this.readArmedProjects(),
      log: info('autopilot'),
    });
    this.keepAlive.onTaskChanged((change) => {
      this.autopilot.nudge();
      if (deps.windowless) {
        this.collectAfter(change);
      }
    });
    this.threadStarts = new ThreadStartConductor({
      ...this.runStart,
      handle,
      holdDaemon: hold('thread-start'),
      log: info('thread-starts'),
    });
    const fireWorktrees = {
      prepareFireWorktree: (input: Parameters<typeof prepareFireWorktree>[0]) =>
        prepareFireWorktree(input, worktreeLog),
      discardFireWorktree: pruneFireWorktree,
    };
    this.schedules = new ScheduleConductor({
      ...this.runStart,
      handle,
      holdDaemon: hold('schedules'),
      holdForPlugins: hold('plugin-schedules'),
      ...fireWorktrees,
      settleFireWorktree,
      twelveHourClock: currentTwelveHourClock,
      standingFireIds: () => readFireRegistry().map((row) => row.fireId),
      finishedFires: readFinishedFires,
      log: info('schedules'),
    });
    this.triggers = new TriggerConductor({
      ...this.runStart,
      handle,
      holdDaemon: hold('triggers'),
      ...fireWorktrees,
      log: info('triggers'),
    });
    this.mergeWatcher = new PullRequestMergeWatcher({
      handle,
      log: info('merge-watcher'),
    });
    this.merger = new PullRequestMerger({
      handle,
      onMerged: () => void this.mergeWatcher.sweepAgain(),
      lastMethod: (repository) =>
        readSettings().pullRequests.mergeMethods[repository] ?? null,
      rememberMethod: rememberMergeMethod,
      log: warn('pull-request-merge'),
    });
    this.stateWatcher = new PullRequestStateWatcher({
      handle,
      log: warn('pull-request-states'),
    });
    this.followWatcher = new PullRequestFollowWatcher({
      handle,
      holdDaemon: hold('pull-requests'),
      log: warn('pull-request-follow'),
    });
  }

  start(): void {
    this.autopilot.start();
    this.threadStarts.start();
    this.schedules.start();
    this.triggers.start();
    this.mergeWatcher.start();
    this.stateWatcher.start();
    this.followWatcher.start();
    if (this.deps.windowless) {
      this.collectTimer = setInterval(
        () => this.collectWorktrees(),
        COLLECT_EVERY_MS,
      );
      this.collectTimer.unref();
    }
  }

  /** A daemon came up: what waited for one is asked of it now, not at the next tick. */
  daemonCameUp(handle: DaemonHandle): void {
    if (this.deps.windowless) {
      this.keepAlive.useDaemon(handle);
      this.keepAlive.hold('windowless', true);
    }
    this.collectWorktrees();
    void this.schedules.tick();
    void this.triggers.tick();
    void this.stateWatcher.tick();
    void this.followWatcher.tick();
  }

  nudgeAutopilot(): void {
    this.autopilot.nudge();
  }

  nudgeSchedules(): void {
    void this.schedules.tick();
  }

  /** The user is back at the window, perhaps from merging in their browser. */
  nudgeMerges(): void {
    void this.mergeWatcher.sweepIfStale();
  }

  /** In the order they are stopped on the way out, each apart: one that fails must not keep the next one going. */
  stops(): (() => void)[] {
    return [
      () => this.autopilot.stop(),
      () => this.threadStarts.stop(),
      () => this.schedules.stop(),
      () => this.triggers.stop(),
      () => this.mergeWatcher.stop(),
      () => this.stateWatcher.stop(),
      () => this.followWatcher.stop(),
      () => {
        if (this.collectTimer !== null) {
          clearInterval(this.collectTimer);
          this.collectTimer = null;
        }
      },
      () => this.keepAlive.dispose(),
    ];
  }

  /**
   * Which projects are armed. The same read holds the daemon open or lets it
   * go, so the two can never disagree.
   */
  private async readArmedProjects(): Promise<{ id: string }[]> {
    const handle = this.deps.handle();
    if (handle === null) {
      return [];
    }
    this.keepAlive.useDaemon(handle);
    const res = await fetch(
      `http://${handle.host}:${handle.port}/v1/projects`,
      {
        headers: { authorization: `Bearer ${handle.token}` },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) {
      throw new Error(`GET /v1/projects answered ${res.status}`);
    }
    const projects = (await res.json()) as {
      id: string;
      autopilotEnabled?: boolean;
    }[];
    const armed = projects.filter(
      (project) => project.autopilotEnabled === true,
    );
    this.keepAlive.setArmed(armed.length > 0);
    return armed.map((project) => ({ id: project.id }));
  }

  /**
   * The worktree of a card just finished or deleted, by the rules the open
   * board asks by (`use-board.ts`). Only where no window may ever ask.
   */
  private collectAfter({ taskId, reason }: TaskChange): void {
    const { task: finished } = finishedOracles(this.deps.handle);
    const collected =
      reason === 'work-finished'
        ? settleFinishedWorktree(taskId, finished)
        : reason === 'deleted'
          ? pruneDeletedCardWorktree(taskId, finished)
          : null;
    collected?.catch((error: unknown) => {
      this.deps.report(
        'warn',
        `could not collect the worktree of ${taskId}: ${error instanceof Error ? error.message : String(error)}`,
        'worktrees',
      );
    });
  }

  /**
   * Every worktree whose work the daemon calls finished: a run that settled
   * under a Done card with nobody watching, a deleted card whose copy held
   * unsaved work, a copy kept for a reason that is gone. One pass at a time.
   */
  private collectWorktrees(): void {
    if (this.collecting) {
      return;
    }
    this.collecting = true;
    void reapFinishedWorktrees(finishedOracles(this.deps.handle))
      .then(({ removed }) => {
        if (removed.length > 0) {
          this.deps.report(
            'info',
            `worktree reaper cleared ${removed.length} finished or vanished worktree(s)`,
            'worktrees',
          );
        }
      })
      .catch(() => {
        // A pass that cannot run costs disk and nothing else.
      })
      .finally(() => {
        this.collecting = false;
      });
  }
}
