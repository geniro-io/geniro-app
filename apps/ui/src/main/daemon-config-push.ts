import type { DaemonHandle } from '../shared/contracts';

export const PUSH_TIMEOUT_MS = 5_000;

/** How long to wait before each further try of a push that did not land; the last one repeats. */
export const PUSH_RETRY_DELAYS_MS = [1_000, 3_000, 10_000, 30_000] as const;

/** What one pushed value is called in a report, and what a refusal leaves. */
export interface DaemonConfigPushLabels {
  /** The route, e.g. `/v1/shares/config`. */
  path: string;
  /** The value as a report names it, e.g. "the sharing settings". */
  what: string;
  /** What holds until the next push lands, after a refusal. */
  untilSaved: string;
  /** What the route asks for beside the launch token; throws while it is not known yet. */
  proof?: () => Record<string, string>;
}

/**
 * Hands the daemon one value main keeps in settings.json, with a `PUT`.
 *
 * The daemon reads no settings.json of its own and keeps these in memory only,
 * so every daemon must be told: on each start (`onStarted`), after a restart
 * from Settings (which `onStarted` does not cover), and after each settings
 * write that changed them. The body is written by hand because main holds no
 * generated client (that is the renderer's); each route's schema names its
 * pusher as a TWIN PARSER.
 *
 * A push that got no answer, or a 5xx, is tried again until one lands or a newer
 * push takes its place: until then the daemon runs on its defaults, which save
 * an agent's note without the review the user asked for. A 4xx is this value's
 * own refusal, which another try would only repeat.
 */
export class DaemonConfigPush<T> {
  /** The last value a daemon accepted, so an unrelated settings write sends nothing. */
  private lastPushed: string | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pushes = 0;

  constructor(
    private readonly labels: DaemonConfigPushLabels,
    private readonly report: (message: string) => void,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /** Push unconditionally — a daemon that just came up holds nothing. Resolves true once the daemon accepted it. */
  push(handle: DaemonHandle, value: T): Promise<boolean> {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.pushes += 1;
    return this.attempt(handle, JSON.stringify(value), this.pushes, 0);
  }

  private tryAgain(
    handle: DaemonHandle,
    body: string,
    push: number,
    tried: number,
  ): void {
    if (push !== this.pushes) {
      return;
    }
    const delay =
      PUSH_RETRY_DELAYS_MS[Math.min(tried, PUSH_RETRY_DELAYS_MS.length - 1)];
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.attempt(handle, body, push, tried + 1);
    }, delay);
    this.retryTimer.unref();
  }

  private async attempt(
    handle: DaemonHandle,
    body: string,
    push: number,
    tried: number,
  ): Promise<boolean> {
    // Only the first failure is reported: the tries after it say nothing new.
    const report = (message: string): void => {
      if (tried === 0) {
        this.report(message);
      }
    };
    try {
      const response = await this.fetchImpl(
        `http://${handle.host}:${handle.port}${this.labels.path}`,
        {
          method: 'PUT',
          headers: {
            ...this.labels.proof?.(),
            authorization: `Bearer ${handle.token}`,
            'content-type': 'application/json',
          },
          body,
          signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
        },
      );
      if (!response.ok) {
        this.lastPushed = null;
        report(
          `the daemon refused ${this.labels.what} (${response.status}); ${this.labels.untilSaved}`,
        );
        if (response.status >= 500) {
          this.tryAgain(handle, body, push, tried);
        }
        return false;
      }
      this.lastPushed = body;
      return true;
    } catch (error) {
      this.lastPushed = null;
      report(
        `${this.labels.what} could not reach the daemon: ${error instanceof Error ? error.message : String(error)}`,
      );
      this.tryAgain(handle, body, push, tried);
      return false;
    }
  }

  /** Push only when the value differs from what the daemon last accepted. Resolves true when the daemon holds the value. */
  async pushIfChanged(handle: DaemonHandle | null, value: T): Promise<boolean> {
    if (handle === null) {
      return false;
    }
    if (JSON.stringify(value) === this.lastPushed) {
      return true;
    }
    return this.push(handle, value);
  }
}
