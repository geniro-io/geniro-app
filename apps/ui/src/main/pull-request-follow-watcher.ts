import type { DaemonHandle } from '../shared/contracts';
import {
  type PullRequestRef,
  pullRequestRefOf,
} from '../shared/pull-request-ref';
import { objectOf } from './pull-request-fields';
import {
  PullRequestFollowReader,
  type PullRequestReading,
} from './pull-request-follow-reader';
import { readRef } from './pull-request-refs';

/**
 * How often the daemon is asked which followed pull requests are due. Asking is
 * one loopback call; a short tick lets a press of Send to agent be read at once.
 */
const TICK_INTERVAL_MS = 10_000;

const FETCH_TIMEOUT_MS = 10_000;

export const READS_PER_MINUTE = 30;
const MINUTE_MS = 60_000;

export interface FollowWatcherDeps {
  /** The daemon to talk to, or null while none is running. */
  handle: () => DaemonHandle | null;
  /** Whether the daemon must outlive its idle window for a pull request still followed. */
  holdDaemon: (held: boolean) => void;
  log: (message: string) => void;
  reader?: Pick<PullRequestFollowReader, 'read' | 'isHeld'>;
  intervalMs?: number;
  now?: () => number;
}

interface Due {
  followId: string;
  ref: PullRequestRef;
}

interface Reading {
  followId: string;
  reading: PullRequestReading | null;
  why?: string;
}

function dueOf(value: unknown): { follows: Due[]; anyOpen: boolean } | null {
  const body = objectOf(value);
  if (body === null || !Array.isArray(body.follows)) {
    return null;
  }
  return {
    anyOpen: body.anyOpen === true,
    follows: body.follows.flatMap((entry: unknown): Due[] => {
      const row = objectOf(entry);
      const ref = readRef(row?.pullRequest)[0];
      return typeof row?.followId === 'string' && ref !== undefined
        ? [{ followId: row.followId, ref: pullRequestRefOf(ref) }]
        : [];
    }),
  };
}

/**
 * Reads the pull requests the daemon follows and reports what each host said,
 * one host at a time beside the others, so a silent one delays only its own.
 */
export class PullRequestFollowWatcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private readonly reader: Pick<PullRequestFollowReader, 'read' | 'isHeld'>;
  private readonly busy = new Set<string>();
  private started: number[] = [];

  constructor(private readonly deps: FollowWatcherDeps) {
    this.reader = deps.reader ?? new PullRequestFollowReader();
  }

  start(): void {
    this.stop();
    this.timer = setInterval(
      () => void this.tick(),
      this.deps.intervalMs ?? TICK_INTERVAL_MS,
    );
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Resolves once the reads this tick started are reported; the next tick waits only for the ask. */
  async tick(): Promise<void> {
    await Promise.all(await this.startReads());
  }

  private async startReads(): Promise<Promise<void>[]> {
    const handle = this.deps.handle();
    if (this.ticking || handle === null) {
      return [];
    }
    this.ticking = true;
    try {
      const due = dueOf(
        await this.call(handle, 'GET', '/v1/pull-requests/follows/due'),
      );
      if (due === null) {
        return [];
      }
      this.deps.holdDaemon(due.anyOpen);
      return [...this.admit(due.follows)].map(([host, rows]) =>
        this.readHost(handle, host, rows),
      );
    } catch (error) {
      this.report('the followed pull requests were not asked for', error);
      return [];
    } finally {
      this.ticking = false;
    }
  }

  /**
   * What may be read now, by host, in the daemon's own order. A follow left out
   * here is not reported, so it stays due.
   */
  private admit(follows: readonly Due[]): Map<string, Due[]> {
    const now = (this.deps.now ?? Date.now)();
    this.started = this.started.filter((at) => now - at < MINUTE_MS);
    const byHost = new Map<string, Due[]>();
    for (const follow of follows) {
      if (this.started.length >= READS_PER_MINUTE) {
        break;
      }
      const { host } = follow.ref;
      if (this.busy.has(host) || this.reader.isHeld(host)) {
        continue;
      }
      this.started.push(now);
      byHost.set(host, [...(byHost.get(host) ?? []), follow]);
    }
    return byHost;
  }

  private async readHost(
    handle: DaemonHandle,
    host: string,
    rows: readonly Due[],
  ): Promise<void> {
    this.busy.add(host);
    try {
      const readings: Reading[] = [];
      for (const { followId, ref } of rows) {
        const answer = await this.reader.read(ref);
        if (answer === null) {
          break;
        }
        readings.push(
          answer.reading === null
            ? { followId, reading: null, why: answer.why }
            : { followId, reading: answer.reading },
        );
      }
      if (readings.length > 0) {
        await this.call(handle, 'POST', '/v1/pull-requests/follows/readings', {
          readings,
        });
      }
    } catch (error) {
      this.report(`the pull requests on ${host} were not reported`, error);
    } finally {
      this.busy.delete(host);
    }
  }

  private report(what: string, error: unknown): void {
    this.deps.log(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  private async call(
    handle: DaemonHandle,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<unknown> {
    const res = await fetch(`http://${handle.host}:${handle.port}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${handle.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`${method} ${path} answered ${res.status}`);
    }
    return method === 'GET' ? ((await res.json()) as unknown) : null;
  }
}
