import { type ChildProcess, spawn } from 'node:child_process';
import { join } from 'node:path';

import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { type Observable, Subject } from 'rxjs';

import { buildChildEnv } from '../v1/agents/utils/child-env';
import { trackDetachedChild } from '../v1/agents/utils/child-journal';
import {
  createGroupTerminator,
  type GroupTerminator,
} from '../v1/agents/utils/kill-tree';

const STOP_GRACE_MS = 2_000;

/** How the child is started; a spec swaps in a fake worker script. */
export interface ResidentWorkerLaunch {
  command: string;
  args: string[];
  env?: Record<string, string>;
  idleUnloadMs?: number;
}

/** The child's envelope on the IPC channel: an answer to one request id, or how far its work is. */
export type ResidentWorkerMessage =
  | { id: number; progress: unknown }
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: string };

export interface ResidentWorkerOptions<Request extends { op: string }> {
  /** Names the child in log lines and failures: `embedding`. */
  label: string;
  idleUnloadMs: number;
  /** The waits after consecutive crashes; past the last one, `giveUpMs`. */
  restartDelaysMs: readonly number[];
  giveUpMs: number;
  /** Requests whose success shows the child does real work, not only that it started. */
  workOps: ReadonlySet<Request['op']>;
  /** False when the child's output could hold what the user said. */
  logOutput: boolean;
  unavailable: (message: string) => Error;
}

export type ResidentWorkerEvent =
  | { kind: 'started' }
  | { kind: 'stopped' }
  | { kind: 'crashed'; reason: string; restartInMs: number };

interface PendingRequest {
  running: Running;
  op: string;
  resolve: (result: unknown) => void;
  reject: (err: Error) => void;
  onProgress: ((progress: unknown) => void) | undefined;
  timer: NodeJS.Timeout;
}

interface Running {
  child: ChildProcess;
  terminator: GroupTerminator;
  ready: Promise<void>;
  stopping: boolean;
}

/** Runs a worker script of this build under the daemon's own Node; `extension` is `.js` compiled, `.ts` in development. */
export function workerScriptLaunch(
  moduleDir: string,
  scriptName: string,
  extension: string,
): Pick<ResidentWorkerLaunch, 'command' | 'args'> {
  const inherited = process.execArgv.filter(
    (arg) => !arg.startsWith('--inspect'),
  );
  return {
    command: process.execPath,
    args: [...inherited, join(moduleDir, `${scriptName}${extension}`)],
  };
}

/**
 * Owns one resident child that holds a native runtime, like
 * `AgentSessionRegistry` owns kept CLI processes: journaled, closed on
 * shutdown, and deliberately NOT in `ProcessRegistry`, whose `activeCount`
 * would keep the daemon from its idle exit and from compacting the database
 * while the child sits idle.
 */
export abstract class ResidentWorker<
  Request extends { op: string },
  Results extends Record<Request['op'], unknown>,
> implements OnApplicationShutdown {
  protected readonly logger = new Logger(this.constructor.name);
  private readonly events = new Subject<ResidentWorkerEvent>();
  private readonly pending = new Map<number, PendingRequest>();
  private running: Running | null = null;
  private nextId = 1;
  private failures = 0;
  private downUntil = 0;
  private lastFailure: string | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private shuttingDown = false;

  protected constructor(
    private readonly workerLaunch: ResidentWorkerLaunch,
    private readonly options: ResidentWorkerOptions<Request>,
  ) {}

  /** What every fresh child is told before its first request. */
  protected abstract handshake(
    send: (request: Request, timeoutMs: number) => Promise<unknown>,
  ): Promise<void>;

  get pid(): number | null {
    return this.running?.child.pid ?? null;
  }

  get alive(): boolean {
    return this.running !== null && !this.running.stopping;
  }

  get failure(): string | null {
    return Date.now() < this.downUntil ? this.lastFailure : null;
  }

  changes(): Observable<ResidentWorkerEvent> {
    return this.events.asObservable();
  }

  /** A config push forgives earlier crashes: the next request may start the child again. */
  forgiveFailures(): void {
    this.failures = 0;
    this.downUntil = 0;
    this.lastFailure = null;
  }

  async request<Op extends Request['op']>(
    request: Extract<Request, { op: Op }>,
    timeoutMs: number,
    onProgress?: (progress: unknown) => void,
  ): Promise<Results[Op]> {
    const running = await this.ensure();
    await running.ready;
    return this.send(running, request, timeoutMs, onProgress) as Promise<
      Results[Op]
    >;
  }

  /** Stop the child; the next request starts it again. */
  stop(): void {
    const running = this.running;
    if (!running || running.stopping) {
      return;
    }
    running.stopping = true;
    this.clearIdle();
    try {
      running.child.disconnect();
    } catch {
      running.terminator.terminate();
      return;
    }
    setTimeout(() => running.terminator.terminate(), STOP_GRACE_MS).unref();
  }

  onApplicationShutdown(): void {
    this.closeAll();
  }

  /** End the child on the way out. Idempotent; the pidfile and lock hooks call it too. */
  closeAll(): void {
    this.shuttingDown = true;
    this.clearIdle();
    const running = this.running;
    if (!running) {
      return;
    }
    running.stopping = true;
    running.terminator.terminate();
  }

  private async ensure(): Promise<Running> {
    if (this.shuttingDown) {
      throw this.options.unavailable('the daemon is shutting down');
    }
    if (this.running && !this.running.stopping) {
      return this.running;
    }
    if (Date.now() < this.downUntil) {
      throw this.options.unavailable(
        `the ${this.options.label} process is down: ${this.lastFailure ?? 'it crashed'}`,
      );
    }
    return this.start();
  }

  private start(): Running {
    const child = spawn(this.workerLaunch.command, this.workerLaunch.args, {
      detached: true,
      env: buildChildEnv({
        ELECTRON_RUN_AS_NODE: '1',
        ...this.workerLaunch.env,
      }),
      serialization: 'advanced',
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const terminator = createGroupTerminator(child, {
      isGone: () => child.exitCode !== null || child.signalCode !== null,
    });
    trackDetachedChild(child, this.workerLaunch.command);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => this.output('debug', chunk));
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => this.output('warn', chunk));
    child.on('message', (message: unknown) => this.answer(message));
    child.on('error', (err) =>
      this.exited(running, `could not start: ${err.message}`),
    );
    child.on('exit', (code, signal) =>
      this.exited(running, `exited with ${signal ?? `code ${String(code)}`}`),
    );
    const running: Running = {
      child,
      terminator,
      stopping: false,
      ready: Promise.resolve(),
    };
    running.ready = this.handshake((request, timeoutMs) =>
      this.send(running, request, timeoutMs),
    );
    running.ready.catch(() => running.terminator.terminate());
    this.running = running;
    this.events.next({ kind: 'started' });
    return running;
  }

  private output(level: 'debug' | 'warn', chunk: string): void {
    if (this.options.logOutput) {
      this.logger[level](`${this.options.label} child: ${chunk.trimEnd()}`);
    }
  }

  private send(
    running: Running,
    request: Request,
    timeoutMs: number,
    onProgress?: (progress: unknown) => void,
  ): Promise<unknown> {
    this.clearIdle();
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.armIdle();
        reject(
          this.options.unavailable(
            `${request.op} took longer than ${timeoutMs} ms`,
          ),
        );
      }, timeoutMs);
      this.pending.set(id, {
        running,
        op: request.op,
        resolve,
        reject,
        onProgress,
        timer,
      });
      try {
        running.child.send({ id, ...request }, (err) => {
          if (err) {
            this.logger.warn(
              `could not send ${request.op} to the ${this.options.label} child: ${err.message}`,
            );
          }
        });
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(
          this.options.unavailable(
            err instanceof Error ? err.message : String(err),
          ),
        );
      }
    });
  }

  private answer(message: unknown): void {
    const reply = message as ResidentWorkerMessage;
    if (
      typeof reply !== 'object' ||
      reply === null ||
      typeof reply.id !== 'number'
    ) {
      return;
    }
    const waiting = this.pending.get(reply.id);
    if (!waiting) {
      return;
    }
    if ('progress' in reply) {
      waiting.onProgress?.(reply.progress);
      return;
    }
    this.pending.delete(reply.id);
    clearTimeout(waiting.timer);
    this.armIdle();
    if (reply.ok) {
      if (this.options.workOps.has(waiting.op)) {
        this.failures = 0;
      }
      waiting.resolve(reply.result);
    } else {
      waiting.reject(new Error(reply.error));
    }
  }

  private exited(running: Running, how: string): void {
    running.terminator.disarm();
    const failure = `the ${this.options.label} process ${how}`;
    for (const [id, waiting] of this.pending) {
      if (waiting.running === running) {
        clearTimeout(waiting.timer);
        waiting.reject(this.options.unavailable(failure));
        this.pending.delete(id);
      }
    }
    if (this.running !== running) {
      return;
    }
    this.running = null;
    this.clearIdle();
    if (running.stopping || this.shuttingDown) {
      this.events.next({ kind: 'stopped' });
      return;
    }
    this.failures += 1;
    this.lastFailure = failure;
    const delay = this.options.restartDelaysMs[this.failures - 1];
    const restartInMs = delay ?? this.options.giveUpMs;
    this.downUntil = Date.now() + restartInMs;
    this.logger.warn(
      `${this.lastFailure}; ${delay === undefined ? 'giving up for now' : `may restart in ${delay} ms`}`,
    );
    this.events.next({
      kind: 'crashed',
      reason: this.lastFailure,
      restartInMs,
    });
  }

  private armIdle(): void {
    if (this.pending.size > 0 || !this.running || this.running.stopping) {
      return;
    }
    this.clearIdle();
    this.idleTimer = setTimeout(
      () => this.stop(),
      this.workerLaunch.idleUnloadMs ?? this.options.idleUnloadMs,
    );
    this.idleTimer.unref();
  }

  private clearIdle(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}
