import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
} from '@nestjs/common';

import {
  MONITOR_CONVERSATION_MAX,
  MONITOR_RUN_MAX,
  type MonitorBatch,
  type MonitorEnd,
  type MonitorEvent,
  type MonitorOwner,
  type MonitorSnapshot,
  type MonitorStartOutcome,
  type MonitorStartRequest,
  type MonitorStopCause,
  type MonitorStopOutcome,
} from '../chat.types';
import {
  type ManagedStream,
  type ManagedStreamEnd,
  startManagedStream,
} from '../utils/managed-stream';
import {
  MONITOR_BATCH_WINDOW_MS,
  MonitorBatcher,
} from '../utils/monitor-batcher';
import { describeMonitorEnd } from '../utils/monitor-text';
import { runTagEnv } from '../utils/run-process-scan';
import { ProcessRegistry } from './process-registry';
import { currentRunOwner } from './run-process-attribution.service';

/** How long after a run's monitors were ended a new one still starts refused. */
const ABORTED_RUN_MS = 10_000;

/** How many ended monitors a run remembers, so `stop_monitor` can say how one ended. */
const ENDED_KEPT = 32;

interface RunningMonitor {
  id: string;
  owner: MonitorOwner;
  command: string;
  description: string;
  timeoutMs: number;
  startedAt: number;
  events: number;
  stream: ManagedStream;
  batcher: MonitorBatcher;
  window: NodeJS.Timeout | null;
  cause: MonitorStopCause | 'flooded' | null;
  ended: Promise<void>;
  /** Set once its end was announced at the user's Stop, ahead of its process's exit. */
  announced: Promise<void> | null;
}

/**
 * A callee is woken by the user's Stop on its monitor: the monitor holds its
 * call open, and a call left with no word would settle on "I am waiting".
 */
function wakesOnUserStop(monitor: RunningMonitor): boolean {
  return monitor.owner.conversationId !== null;
}

/**
 * Why one more monitor is refused, or null. `own` are the caller's monitors it
 * may still stop; one being stopped holds a slot of the thread until it exits,
 * not one of its conversation.
 */
function limitReached(
  running: readonly RunningMonitor[],
  caller: string,
  own: readonly RunningMonitor[],
): string | null {
  const conversationFull = own.length >= MONITOR_CONVERSATION_MAX;
  if (!conversationFull && running.length < MONITOR_RUN_MAX) {
    return null;
  }
  const others = running.filter(
    (monitor) => monitor.owner.caller !== caller,
  ).length;
  const yours =
    own.length === 0
      ? 'none of them is yours to stop, so wait for one to end'
      : `you can stop, with stop_monitor: ${own
          .map(({ id, description }) => `${id} (${description})`)
          .join(', ')}`;
  const elsewhere =
    others === 0
      ? ''
      : `. ${others} ${conversationFull ? 'more ' : ''}${others === 1 ? 'belongs' : 'belong'} to other conversations`;
  return conversationFull
    ? `this conversation already runs ${MONITOR_CONVERSATION_MAX} monitors, the most one may — ${yours}${elsewhere}`
    : `this thread already runs ${MONITOR_RUN_MAX} monitors, the most it may — ${yours}${elsewhere}`;
}

/**
 * The monitors every run has running — the `monitor` tool's commands, owned by
 * the daemon rather than found by process attribution (a tagged system shell
 * root is invisible to `ps -E` on macOS, and the packaged daemon's own
 * runtime is fenced as a system executable).
 *
 * A leaf: ProcessRegistry is its only dependency. Delivery — rows, chat turns,
 * team wakes — subscribes to its events, so `RunTeardownService` and the
 * chat side can inject it without a cycle back to them.
 */
@Injectable()
export class MonitorRegistry implements BeforeApplicationShutdown {
  private readonly logger = new Logger(MonitorRegistry.name);
  private readonly running = new Map<string, Map<string, RunningMonitor>>();
  private readonly counters = new Map<string, number>();
  private readonly seeded = new Set<string>();
  private readonly abortedAt = new Map<string, number>();
  private readonly endedOf = new Map<
    string,
    Map<string, { caller: string; end: MonitorEnd }>
  >();
  private readonly listeners = new Set<
    (event: MonitorEvent) => void | Promise<void>
  >();
  private stopping = false;

  constructor(private readonly processes: ProcessRegistry) {}

  /**
   * Receive every monitor event; the returned function unsubscribes. A
   * listener's promise for an `end` is waited on by {@link settled}, so a
   * delete never removes a run's rows ahead of a monitor's last one.
   */
  subscribe(
    listener: (event: MonitorEvent) => void | Promise<void>,
  ): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  start(request: MonitorStartRequest): MonitorStartOutcome {
    const { runId } = request.owner;
    if (this.stopping) {
      return { status: 'refused', reason: 'geniro is shutting down' };
    }
    if (this.isEnding(runId)) {
      return { status: 'refused', reason: 'this thread is being closed' };
    }
    const monitors =
      this.running.get(runId) ?? new Map<string, RunningMonitor>();
    const alsoRunning = [...monitors.values()].filter(
      ({ owner, cause }) =>
        owner.caller === request.owner.caller && cause === null,
    );
    const same = alsoRunning.find(({ command }) => command === request.command);
    if (same !== undefined) {
      return {
        status: 'refused',
        reason: `monitor ${same.id} (${same.description}) already runs this exact command and wakes you with its output — stop it with stop_monitor first if you mean to start it over`,
      };
    }
    const full = limitReached(
      [...monitors.values()],
      request.owner.caller,
      alsoRunning,
    );
    if (full !== null) {
      return { status: 'refused', reason: full };
    }
    const count = (this.counters.get(runId) ?? 0) + 1;
    this.counters.set(runId, count);
    const id = `m${count}`;
    let resolveEnded: () => void = () => undefined;
    const monitor: RunningMonitor = {
      id,
      owner: request.owner,
      command: request.command,
      description: request.description,
      timeoutMs: request.timeoutMs,
      startedAt: Date.now(),
      events: 0,
      stream: {
        pid: null,
        stop: () => undefined,
        ended: new Promise(() => {}),
      },
      batcher: new MonitorBatcher(),
      window: null,
      cause: null,
      ended: new Promise((resolve) => {
        resolveEnded = resolve;
      }),
      announced: null,
    };
    monitors.set(id, monitor);
    this.running.set(runId, monitors);
    monitor.stream = startManagedStream({
      registryKey: `monitor:${runId}:${id}`,
      commandLine: request.command,
      ...(request.cwd === undefined ? {} : { cwd: request.cwd }),
      env: runTagEnv(runId, currentRunOwner()),
      timeoutMs: request.timeoutMs,
      processes: this.processes,
      onData: (chunk) => this.receive(monitor, chunk),
    });
    void this.emit({ type: 'start', monitor: this.snapshot(monitor) });
    void monitor.stream.ended
      .then((end) => this.finish(monitor, end))
      .finally(resolveEnded);
    return {
      status: 'started',
      id,
      alsoRunning: alsoRunning.map(({ id: other, description }) => ({
        id: other,
        description,
      })),
    };
  }

  /**
   * Stop one monitor. With `caller`, only that conversation's own: an agent
   * may stop no monitor but those it started.
   */
  stop(
    runId: string,
    id: string,
    cause: MonitorStopCause,
    caller?: string,
  ): MonitorStopOutcome {
    const monitor = this.running.get(runId)?.get(id);
    const ended = this.endedOf.get(runId)?.get(id);
    if (
      monitor === undefined &&
      ended !== undefined &&
      (caller === undefined || ended.caller === caller)
    ) {
      return { status: 'ended', end: describeMonitorEnd(ended.end) };
    }
    if (
      monitor === undefined ||
      (caller !== undefined && monitor.owner.caller !== caller)
    ) {
      return {
        status: 'refused',
        reason: `no running monitor ${id} of yours`,
      };
    }
    if (monitor.cause !== null) {
      return { status: 'ended', end: 'stopping' };
    }
    monitor.cause = cause;
    monitor.stream.stop();
    if (cause === 'user' && !wakesOnUserStop(monitor)) {
      // Not at the process's exit: a daemon that stops in between would leave
      // the monitor without an end, and the next boot would wake its agent.
      monitor.announced = this.announceEnd(
        monitor,
        { kind: 'stopped', by: 'user' },
        this.lastBatch(monitor),
      );
    }
    return { status: 'stopped' };
  }

  /** The user's Stop on one monitor, resolved once what it owes its agent is written. */
  async stopForUser(runId: string, id: string): Promise<boolean> {
    const monitor = this.running.get(runId)?.get(id);
    if (this.stop(runId, id, 'user').status !== 'stopped') {
      return false;
    }
    await monitor?.announced;
    return true;
  }

  /** Stop every monitor the run has running. */
  stopRun(runId: string, cause: MonitorStopCause): void {
    for (const monitor of this.running.get(runId)?.values() ?? []) {
      if (monitor.cause === null) {
        monitor.cause = cause;
        monitor.stream.stop();
      }
    }
  }

  /** Stop every monitor of one conversation — a cancelled call's callee. */
  stopConversation(
    runId: string,
    caller: string,
    cause: MonitorStopCause,
  ): void {
    for (const monitor of this.running.get(runId)?.values() ?? []) {
      if (monitor.owner.caller === caller && monitor.cause === null) {
        monitor.cause = cause;
        monitor.stream.stop();
      }
    }
  }

  /**
   * Ids the run's transcript already holds (a previous launch's), so a new
   * monitor is never minted under one of them: the counter is per launch.
   */
  noteUsedIds(runId: string, ids: Iterable<string>): void {
    this.seeded.add(runId);
    let highest = this.counters.get(runId) ?? 0;
    for (const id of ids) {
      const n = Number(/^m(\d+)$/.exec(id)?.[1] ?? 0);
      highest = Math.max(highest, n);
    }
    this.counters.set(runId, highest);
  }

  /** Whether {@link noteUsedIds} has run for this run this launch. */
  knowsUsedIds(runId: string): boolean {
    return this.seeded.has(runId);
  }

  /** Archive or delete: stop the run's monitors and refuse new ones for a moment. */
  abortRun(runId: string): void {
    const now = Date.now();
    for (const [id, at] of this.abortedAt) {
      if (now - at >= ABORTED_RUN_MS) {
        this.abortedAt.delete(id);
      }
    }
    this.abortedAt.set(runId, now);
    this.stopRun(runId, 'teardown');
  }

  /** The run is back (unarchived): monitors start normally again. */
  allowRun(runId: string): void {
    this.abortedAt.delete(runId);
  }

  /** Whether a monitor started in the run now would be refused as closing. */
  isEnding(runId: string): boolean {
    const aborted = this.abortedAt.get(runId);
    return aborted !== undefined && Date.now() - aborted < ABORTED_RUN_MS;
  }

  /** Whether the run has a monitor running that nothing has stopped. */
  isRunning(runId: string): boolean {
    return [...(this.running.get(runId)?.values() ?? [])].some(
      (monitor) => monitor.cause === null,
    );
  }

  /** Whether one conversation has a monitor running that nothing has stopped. */
  isRunningFor(runId: string, caller: string): boolean {
    return [...(this.running.get(runId)?.values() ?? [])].some(
      (monitor) => monitor.owner.caller === caller && monitor.cause === null,
    );
  }

  /** Every run's monitors still running. */
  listAll(): MonitorSnapshot[] {
    return [...this.running.values()].flatMap((monitors) =>
      [...monitors.values()].map((monitor) => this.snapshot(monitor)),
    );
  }

  /** The run's monitors still running — every conversation's, or one caller's. */
  list(runId: string, caller?: string): MonitorSnapshot[] {
    return [...(this.running.get(runId)?.values() ?? [])]
      .filter(
        (monitor) => caller === undefined || monitor.owner.caller === caller,
      )
      .map((monitor) => this.snapshot(monitor));
  }

  /** The run's monitors nothing has stopped — every conversation's, or one caller's. */
  stillRunning(runId: string, caller?: string): MonitorSnapshot[] {
    return [...(this.running.get(runId)?.values() ?? [])]
      .filter(
        (monitor) =>
          monitor.cause === null &&
          (caller === undefined || monitor.owner.caller === caller),
      )
      .map((monitor) => this.snapshot(monitor));
  }

  /**
   * Resolves once every monitor the run has running has emitted its end, or
   * `timeoutMs` has passed — a delete waits here so no row lands after the
   * run's rows are gone.
   */
  async settled(runId: string, timeoutMs: number): Promise<void> {
    const pending = [...(this.running.get(runId)?.values() ?? [])].map(
      (monitor) => monitor.ended,
    );
    if (pending.length === 0) {
      return;
    }
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      Promise.all(pending),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
    clearTimeout(timer);
  }

  /**
   * Ahead of ProcessRegistry's drain. No end is emitted: the monitors are left
   * without an end row, which is what the next boot's sweep reads as
   * interrupted by the restart.
   */
  beforeApplicationShutdown(): void {
    this.stopping = true;
    for (const monitors of this.running.values()) {
      for (const monitor of monitors.values()) {
        monitor.stream.stop();
      }
    }
  }

  private receive(monitor: RunningMonitor, chunk: string): void {
    if (monitor.cause !== null) {
      return;
    }
    if (monitor.batcher.push(chunk) === 'flooded') {
      monitor.cause = 'flooded';
      monitor.stream.stop();
      return;
    }
    if (monitor.window === null) {
      monitor.window = setTimeout(() => {
        monitor.window = null;
        // A stopping monitor's lines are its end's to carry (`finish`).
        if (monitor.cause !== null) {
          return;
        }
        const batch = monitor.batcher.take();
        if (batch !== null) {
          monitor.events += 1;
          void this.emit({
            type: 'batch',
            monitor: this.snapshot(monitor),
            batch,
          });
        }
      }, MONITOR_BATCH_WINDOW_MS);
      monitor.window.unref();
    }
  }

  private async finish(
    monitor: RunningMonitor,
    outcome: ManagedStreamEnd,
  ): Promise<void> {
    const monitors = this.running.get(monitor.owner.runId);
    monitors?.delete(monitor.id);
    if (monitors?.size === 0) {
      this.running.delete(monitor.owner.runId);
    }
    if (monitor.announced !== null) {
      await monitor.announced;
      return;
    }
    let batch = this.lastBatch(monitor);
    if (this.stopping) {
      return;
    }
    const cause = monitor.cause;
    const startFailure =
      outcome.spawnError ??
      (cause === null && !outcome.commandStarted
        ? 'the shell ended without reaching the command (what its start-up files printed is not shown)'
        : null);
    if (startFailure !== null) {
      batch = {
        lines: [...(batch?.lines ?? []), `could not start: ${startFailure}`],
        omitted: batch?.omitted ?? 0,
      };
    }
    const end: MonitorEnd =
      cause === 'flooded'
        ? { kind: 'flooded' }
        : cause !== null
          ? { kind: 'stopped', ...(cause === 'user' ? { by: 'user' } : {}) }
          : outcome.timedOut
            ? { kind: 'timeout' }
            : outcome.code !== null
              ? { kind: 'exit', code: outcome.code }
              : outcome.signal !== null
                ? { kind: 'signal', signal: outcome.signal }
                : { kind: 'exit', code: 127 };
    await this.announceEnd(monitor, end, batch);
  }

  /** What the monitor printed and no batch carried yet. */
  private lastBatch(monitor: RunningMonitor): MonitorBatch | null {
    if (monitor.window !== null) {
      clearTimeout(monitor.window);
      monitor.window = null;
    }
    return monitor.batcher.take(true);
  }

  private async announceEnd(
    monitor: RunningMonitor,
    end: MonitorEnd,
    batch: MonitorBatch | null,
  ): Promise<void> {
    const cause = monitor.cause;
    const ended =
      this.endedOf.get(monitor.owner.runId) ??
      new Map<string, { caller: string; end: MonitorEnd }>();
    ended.set(monitor.id, { caller: monitor.owner.caller, end });
    for (const old of ended.keys()) {
      if (ended.size <= ENDED_KEPT) {
        break;
      }
      ended.delete(old);
    }
    this.endedOf.set(monitor.owner.runId, ended);
    if (batch !== null) {
      monitor.events += 1;
    }
    await this.emit({
      type: 'end',
      monitor: this.snapshot(monitor),
      end,
      batch,
      wake:
        cause === null ||
        cause === 'flooded' ||
        (cause === 'user' && wakesOnUserStop(monitor)),
      stoppedBy: cause === 'flooded' ? null : cause,
    });
  }

  private snapshot(monitor: RunningMonitor): MonitorSnapshot {
    return {
      id: monitor.id,
      owner: monitor.owner,
      description: monitor.description,
      command: monitor.command,
      startedAt: new Date(monitor.startedAt).toISOString(),
      endsAt: new Date(monitor.startedAt + monitor.timeoutMs).toISOString(),
      timeoutMs: monitor.timeoutMs,
      events: monitor.events,
      pid: monitor.stream.pid,
    };
  }

  private async emit(event: MonitorEvent): Promise<void> {
    const pending: Promise<void>[] = [];
    for (const listener of this.listeners) {
      try {
        const result = listener(event);
        if (result instanceof Promise) {
          pending.push(
            result.catch((err: unknown) => this.listenerFailed(event, err)),
          );
        }
      } catch (err) {
        this.listenerFailed(event, err);
      }
    }
    await Promise.all(pending);
  }

  private listenerFailed(event: MonitorEvent, err: unknown): void {
    this.logger.error(
      `monitor ${event.monitor.id} of run ${event.monitor.owner.runId}: a listener failed on ${event.type}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
