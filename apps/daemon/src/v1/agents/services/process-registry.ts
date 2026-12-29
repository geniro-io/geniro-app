import { Injectable, type OnApplicationShutdown } from '@nestjs/common';

import type { AgentTurnHandle } from '../adapters/adapter.types';

/**
 * Max time graceful shutdown waits for cancelled turns, and for the kept agent
 * processes `AgentSessionRegistry.closeAll` ends, to exit. Coupled across the
 * process boundary: must stay below the UI's kill grace (SHUTDOWN_GRACE_MS =
 * 7s, apps/ui/src/main/daemon-supervisor.ts) and the crash guards' failsafe, or
 * the daemon is killed mid-drain.
 */
// Exported so the crash-guards spec can pin the failsafe > drain invariant
// against the LIVE constant rather than a literal mirror.
export const SHUTDOWN_DRAIN_MS = 5000;
const SHUTDOWN_POLL_MS = 25;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Tracks the in-flight turn (one per run for single-agent M2) so spawned CLI
 * processes can be terminated on cancel and — crucially — on daemon shutdown.
 *
 * The M1 shutdown path only removes the pidfile; nothing kills grandchildren,
 * and the UI's `SIGKILL` escalation bypasses Nest hooks. `OnApplicationShutdown`
 * runs on the graceful `SIGTERM` path (the normal case), so cancelling every
 * active handle here stops `claude -p` / `cursor-agent acp` orphaning mid-turn.
 *
 * A run slot is reserved with {@link tryClaim} BEFORE the chat service does any
 * async work, then upgraded to the real handle by {@link register}. The claim
 * closes the check-then-act window between "is a turn running?" and "start the
 * turn": without it two concurrent messages on one run would both pass a plain
 * `has()` check, allocate overlapping `seq` values, and spawn two CLIs. A
 * `null` value means "claimed, process not started yet".
 */
@Injectable()
export class ProcessRegistry implements OnApplicationShutdown {
  private readonly active = new Map<string, AgentTurnHandle | null>();
  private readonly shutdownCancelled = new WeakSet<AgentTurnHandle>();
  private shuttingDown = false;
  /** The one shutdown drain, once something has started it. */
  private draining: Promise<void> | null = null;
  /**
   * Runs whose cancel arrived during the claim→register window (no live handle
   * yet). {@link register} consults this so a Stop pressed in that window isn't a
   * silent no-op — it cancels the turn the moment its process is registered.
   */
  private readonly cancelRequested = new Set<string>();

  /**
   * Atomically reserve the run if no turn is in flight or already claimed.
   * Returns false when the run is busy. Synchronous, so concurrent callers
   * cannot both win.
   */
  tryClaim(runId: string): boolean {
    if (this.shuttingDown || this.active.has(runId)) {
      return false;
    }
    this.active.set(runId, null);
    return true;
  }

  /** Release a claim taken by {@link tryClaim} when the turn fails to start. */
  release(runId: string): void {
    if (this.active.get(runId) === null) {
      this.active.delete(runId);
      this.cancelRequested.delete(runId);
    }
  }

  /** Upgrade a claim to the live handle; it auto-unregisters once it settles. */
  register(runId: string, handle: AgentTurnHandle): void {
    this.active.set(runId, handle);
    // A cancel that landed during the claim→register window applies now, so the
    // just-spawned CLI is killed instead of running on after the user hit Stop.
    const cancelWasRequested = this.cancelRequested.delete(runId);
    if (this.shuttingDown) {
      this.cancelForShutdown(handle);
    } else if (cancelWasRequested) {
      handle.cancel();
    }
    void handle.done.finally(() => {
      // Only clear if this exact handle is still the registered one — a fast
      // restart could have replaced it before the old `done` settled.
      if (this.active.get(runId) === handle) {
        this.active.delete(runId);
      }
    });
  }

  /** True when a turn is claimed or in flight for the run. */
  has(runId: string): boolean {
    return this.active.has(runId);
  }

  /**
   * Runs with a turn claimed or in flight, across every run kind.
   *
   * The idle shutdown reads it, and CLAIMED-but-not-yet-spawned deliberately
   * counts: a turn crossing that window is work in progress, and exiting on it
   * would kill a CLI a millisecond after spawning it.
   */
  get activeCount(): number {
    return this.active.size;
  }

  /** The key of every claimed or in-flight entry. */
  activeKeys(): string[] {
    return [...this.active.keys()];
  }

  /**
   * The run's in-flight turn handle, or null.
   *
   * Null covers two states that callers must NOT tell apart by asking twice:
   * no turn at all, and a turn that is only CLAIMED — reserved by
   * {@link tryClaim} but not yet spawned, so it has no stdin to write to. Both
   * mean "there is nothing running you can talk to right now".
   *
   * Deliberately narrow. This is not a general accessor for the process table:
   * it exists so a follow-up message can reach the turn it is meant for, and
   * the handle's own guards decide whether the write lands (a turn that
   * settled between this read and the write reports false rather than
   * accepting it). Cancel and shutdown keep going through this class.
   */
  runningHandle(runId: string): AgentTurnHandle | null {
    return this.active.get(runId) ?? null;
  }

  /**
   * Resolves once the run's registered handle has settled — the wait a delete
   * needs when finalization rides the handle itself (the team executor's
   * aggregate handle resolves only after the run's LAST write; a chat turn's
   * does NOT, which is why the chat service waits on its own finalizer map).
   *
   * Resolves immediately when nothing is registered — including a run that is
   * only CLAIMED, whose writes have not started and cannot be waited on here.
   * Callers guard that window themselves (see the `deleting` sets).
   */
  async settled(runId: string): Promise<void> {
    const handle = this.active.get(runId);
    if (!handle) {
      return;
    }
    // A handle that settles by rejecting has still stopped writing.
    await handle.done.catch(() => undefined);
  }

  /** Whether a claimed operation may cross its final pre-spawn boundary. */
  canStart(runId: string): boolean {
    return !this.shuttingDown && this.active.has(runId);
  }

  /**
   * Cancel the in-flight turn for a run. Returns false only when nothing is
   * tracked for the run; a claimed-but-not-yet-registered run records the intent
   * (see {@link cancelRequested}) and returns true, so the caller can tell the
   * user the cancel was accepted rather than silently dropped.
   */
  cancel(runId: string): boolean {
    const handle = this.active.get(runId);
    if (handle) {
      handle.cancel();
      return true;
    }
    if (this.active.has(runId)) {
      this.cancelRequested.add(runId);
      return true;
    }
    return false;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.drain();
  }

  /**
   * Cancel every in-flight turn on graceful shutdown and await child exit, so the
   * daemon does not exit before its CLI children (and their grandchildren) die.
   * Bounded by {@link SHUTDOWN_DRAIN_MS} so a wedged child can't hang shutdown —
   * `cancel()` already escalates SIGTERM→SIGKILL inside that window.
   *
   * Idempotent, and callable from another module's shutdown hook: Nest runs the
   * root module's hooks BEFORE this one, so what must outlive the drain (the
   * pidfile, the instance lock) starts it and awaits it rather than waiting for
   * this hook — which would not run until after them.
   */
  drain(): Promise<void> {
    this.draining ??= this.drainOnce();
    return this.draining;
  }

  private async drainOnce(): Promise<void> {
    this.shuttingDown = true;
    for (const [runId, handle] of this.active) {
      if (handle === null) {
        this.cancelRequested.add(runId);
      } else {
        this.cancelForShutdown(handle);
      }
    }

    const deadline = Date.now() + SHUTDOWN_DRAIN_MS;
    while (this.active.size > 0 && Date.now() < deadline) {
      const live = [...this.active.values()].filter(
        (handle): handle is AgentTurnHandle => handle !== null,
      );
      for (const handle of live) {
        this.cancelForShutdown(handle);
      }
      const remaining = deadline - Date.now();
      const poll = delay(Math.min(SHUTDOWN_POLL_MS, remaining));
      if (live.length === 0) {
        await poll;
      } else {
        await Promise.race([
          Promise.allSettled(live.map((handle) => handle.done)),
          poll,
        ]);
      }
    }
    this.active.clear();
    this.cancelRequested.clear();
  }

  private cancelForShutdown(handle: AgentTurnHandle): void {
    if (this.shutdownCancelled.has(handle)) {
      return;
    }
    this.shutdownCancelled.add(handle);
    try {
      if (handle.detach === undefined) {
        handle.cancel();
      } else {
        handle.detach();
      }
    } catch {
      // One bad handle must not prevent later registrations from being reaped.
    }
  }
}
