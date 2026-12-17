import type {
  DaemonHandle,
  PullRequestInfo,
  PullRequestRef,
} from '../shared/contracts';
import { readRef } from './pull-request-refs';
import { readPullRequestsByRef } from './pull-requests';

/**
 * How often the daemon is asked which pull requests it needs read. Asking is
 * one loopback call; the hosts are asked only about the ones the daemon says
 * are due, at most once every five minutes each (`PULL_REQUEST_STANDING_FRESH_MS`),
 * the floor `PullRequestMergeWatcher` keeps for the cards in review.
 */
const TICK_INTERVAL_MS = 60_000;

const FETCH_TIMEOUT_MS = 10_000;

export interface StateWatcherDeps {
  /** The daemon to talk to, or null while none is running. */
  handle: () => DaemonHandle | null;
  /** The user's own `gh` or `glab`, injected so a spec needs no account. */
  readPullRequests?: typeof readPullRequestsByRef;
  log: (message: string) => void;
  intervalMs?: number;
}

/** TWIN PARSER: `PullRequestStandingSchema` in the daemon's `v1/agents/chat.types.ts`. */
interface Standing {
  state: PullRequestInfo['state'];
  draft: boolean;
  checks: 'passing' | 'running' | 'failing' | null;
  endedAt: string | null;
}

function standingOf(info: PullRequestInfo): Standing {
  return {
    state: info.state,
    draft: info.isDraft,
    checks: info.checks ?? null,
    endedAt:
      info.state === 'merged'
        ? (info.mergedAt ?? null)
        : info.state === 'closed'
          ? (info.closedAt ?? null)
          : null,
  };
}

/**
 * Tells the daemon where the pull requests of the team threads at work stand,
 * which is what fills the notes' sheet and retires a pointer whose pull
 * request is over. The daemon names them and runs no `gh` for it; this process
 * reads them through the user's own login, as it does a thread's own pull
 * requests, and reports one it could not read as such.
 */
export class PullRequestStateWatcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(private readonly deps: StateWatcherDeps) {}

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

  async tick(): Promise<void> {
    const handle = this.deps.handle();
    if (this.ticking || handle === null) {
      return;
    }
    this.ticking = true;
    try {
      const listed = await this.call(handle, 'GET', '/v1/pull-requests/due');
      const due: PullRequestRef[] = Array.isArray(listed)
        ? listed.flatMap(readRef)
        : [];
      if (due.length === 0) {
        return;
      }
      const read = this.deps.readPullRequests ?? readPullRequestsByRef;
      await this.call(handle, 'POST', '/v1/pull-requests/standings', {
        readings: (await read(due)).map(({ ref, pullRequest }) => ({
          pullRequest: ref,
          standing: pullRequest === null ? null : standingOf(pullRequest),
        })),
      });
    } catch (error) {
      this.deps.log(
        `the pull request states of the team notes were not read: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.ticking = false;
    }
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
