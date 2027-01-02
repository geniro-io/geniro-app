export const AGENT_STOP_SENTENCE =
  'The user pressed Stop in this tab — do not drive it again without asking.';

export const TAB_CLOSED_SENTENCE =
  'The tab was closed while you were working in it — call browser_tabs, and ask before you open it again.';

export const navigationNeedsApproval = (host: string): string =>
  `Navigation to ${host} needs the user's approval — call browser_navigate with that address`;

export interface AgentOpInit {
  memberName: string;
  /** Lower-case hosts the chat has approved, or null when every host is. */
  allowedHosts: readonly string[] | null;
  /** Hosts the daemon already vetted for this very operation. */
  vettedHosts?: readonly string[];
  /**
   * An operation that only watches the page: it causes no navigation, so it
   * holds none and leaves the page's dialogs to the user.
   */
  observes?: boolean;
  /** An operation that waits on a page, whose load is its own only when the page began one meanwhile. */
  waits?: boolean;
}

/**
 * One agent operation running on a tab: who drives it, which hosts a
 * navigation it causes may reach, and the Stop signal.
 */
export class AgentOp {
  readonly memberName: string;
  readonly observes: boolean;
  step = 'starting';
  tabClosed = false;
  /** Set once input has left for the page. */
  sent = false;
  /** The key it is pressing: main hears it as it hears the user's own. */
  key: string | null = null;
  blockedHost: string | null = null;
  authBlocked = false;
  /** Set when the page's beforeunload guard kept it. */
  unloadBlocked = false;
  leavesGuardedPage = false;
  /** Whether the load under way is one the page itself began while the operation ran. */
  startedLoad = false;
  /** The dialogs the page opened under the operation, each closed at once; `message` is null where the agent may not read the page. */
  readonly dialogs: { type: string; message: string | null }[] = [];
  private readonly waits: boolean;
  private readonly allowed: ReadonlySet<string> | null;
  private readonly controller = new AbortController();
  private onEnd: (() => void) | null = null;
  private ended = false;

  constructor(init: AgentOpInit) {
    this.memberName = init.memberName;
    this.observes = init.observes === true;
    this.waits = init.waits === true;
    this.allowed =
      init.allowedHosts === null
        ? null
        : new Set(
            [...init.allowedHosts, ...(init.vettedHosts ?? [])].map((host) =>
              host.toLowerCase(),
            ),
          );
  }

  /** Whether giving the operation up ends the tab's load, which may be the user's own. */
  get stopsLoad(): boolean {
    return !this.waits || this.startedLoad;
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get stopSentence(): string {
    return this.tabClosed ? TAB_CLOSED_SENTENCE : AGENT_STOP_SENTENCE;
  }

  abort(): void {
    this.controller.abort();
  }

  bind(onEnd: () => void): void {
    this.onEnd = onEnd;
  }

  end(): void {
    if (this.ended) {
      return;
    }
    this.ended = true;
    this.onEnd?.();
  }

  /** False, and remembers the host, when the navigation reaches one nobody approved. */
  permitsNavigation(url: string): boolean {
    let host: string;
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return true;
    }
    if (this.approves(host)) {
      return true;
    }
    this.blockedHost = host;
    return false;
  }

  /** Whether a page of this host may be read; one that belongs to no host only where every host may. */
  approves(host: string | null): boolean {
    return this.allowed === null || (host !== null && this.allowed.has(host));
  }
}
