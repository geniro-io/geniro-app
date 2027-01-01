import type { ChildProcess } from 'node:child_process';

import {
  Client,
  ProtocolError,
  SdkHttpError,
  SSEClientTransport,
  StreamableHTTPClientTransport,
  type VersionNegotiationMode,
} from '@modelcontextprotocol/client';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
} from '@nestjs/common';

import { RUNTIME_TOKEN, type RuntimeInfo } from '../../../auth/runtime';
import { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import type { McpTransport } from '../mcp-registry.types';
import { ChildStdioTransport } from '../utils/child-stdio-transport';
import {
  answeredError,
  authRefusal,
  connectionProblem,
  mayBeNetwork,
  mayPass,
  wordlessProblem,
} from '../utils/connection-problem';
import { maskIn, maskOf } from '../utils/mask-server-secrets';
import { cancelOpenMcpTasks, mcpTasksExtension } from '../utils/mcp-task-call';
import { npxFromCache } from '../utils/npx-from-cache';
import { fetchKeepingRetryAfter } from '../utils/rate-limit';
import {
  type McpServerCommand,
  McpServerProcesses,
} from './mcp-server-processes.service';

/** How a registry server is reached, resolved from its file and its Keychain item. */
export interface McpServerLaunch {
  id: string;
  /** Changes with the server's file and secret values: an outcome holds only for its revision. */
  revision: string;
  /** Changes with the server's file alone. */
  definition: string;
  /** Changes whenever anything below changes, so a stale client is never reused. */
  key: string;
  /** Every secret value the connection sends, which nothing a server writes back may carry out. */
  secrets: readonly string[];
  remote?: {
    url: string;
    transport: McpTransport;
    headers: Readonly<Record<string, string>>;
  };
  command?: McpServerCommand;
}

/** The last time a server was reached, for its status and the CLI switch-off (D19). */
export interface McpConnectionOutcome {
  revision: string;
  /** The server file's hash the connection was made under. */
  definition: string;
  ok: boolean;
  at: string;
  error: string | null;
  /** The server answered 401: it wants a sign-in, or refused the one sent. */
  unauthorized: boolean;
  /** The launch's `key`, which names the token it sent; null for one kept from an earlier launch. */
  key: string | null;
}

const CONNECT_TIMEOUT_MS = 30_000;

/** How long an npx server may stay silent before the copy npm already has is started beside it: a healthy start takes about 4 s on a loaded Mac. */
const NPX_CACHE_AFTER_MS = 6_000;

/** Failures this close together are taken for one moment of the network. */
const SAME_MOMENT_MS = 60_000;

/** How long a client opened only to read lists stays open: a CLI asks its start lists within one window. */
export const LIST_LINGER_MS = 10_000;

/** What a Streamable HTTP endpoint answers when the server speaks only the older SSE transport. */
const SSE_ONLY_STATUSES: ReadonlySet<number> = new Set([400, 404, 405]);

/** A connection that got no answer within the connect deadline; the message says so in plain words. */
export class McpConnectTimeoutError extends Error {
  constructor(place: string, ms: number) {
    super(`No answer in ${ms / 1000} s — ${place}`);
    this.name = 'McpConnectTimeoutError';
  }
}

interface Entry {
  id: string;
  client: Promise<Client>;
  /** A command server's process; two only while an npx one is started from npm's cache beside itself. */
  children: ChildProcess[];
  users: number;
  /** Set by the first use that is not a list read; until then the entry is closed after `listLingerMs`. */
  held: boolean;
  idle: NodeJS.Timeout | null;
  /** Which connection of its key this is, counted from 1 since the daemon started. */
  generation: number;
  /** The connect is still under way. */
  connecting: boolean;
}

/** What a use asks of the pool besides the work itself. */
export interface McpUseOptions<T> {
  listOnly?: boolean;
  /** The user's own press: a connect still under way is not joined, but taken over. */
  fresh?: boolean;
  /** What the server wrote may quote somebody's private text: a failure is told and logged in Geniro's words alone. */
  wordless?: boolean;
  /**
   * What the use leaves behind (the lists it read, what the server offers),
   * handed the work's value. It runs just before the outcome is recorded and
   * only while this connection is still the one its key uses: a connect a fresh
   * use took over, or one a close ended, leaves nothing and records nothing,
   * whichever of the two finishes first.
   */
  keep?: (value: T) => void;
}

/**
 * One SDK client per registry server — per server AND folder for a command
 * server, whose process runs in the thread's folder — opened on first use and
 * closed after the kept-session idle window. Every use records whether the
 * server could be reached.
 */
@Injectable()
export class McpClientPool implements OnApplicationShutdown {
  private readonly logger = new Logger(McpClientPool.name);
  private readonly entries = new Map<string, Entry>();
  /** Connects a fresh use took over while they were under way: out of `entries`, still open for the uses waiting on them. */
  private readonly retired = new Set<Entry>();
  private readonly outcomes = new Map<string, McpConnectionOutcome>();
  /** The host each remote server was last reached at, or tried. */
  private readonly hosts = new Map<string, string>();
  private readonly listeners = new Set<(id: string) => void>();
  private readonly generations = new Map<string, number>();
  /** The whole connect's deadline, the older transport's fallback included. */
  connectTimeoutMs = CONNECT_TIMEOUT_MS;
  npxCacheAfterMs = NPX_CACHE_AFTER_MS;
  listLingerMs = LIST_LINGER_MS;

  constructor(
    private readonly processes: McpServerProcesses,
    private readonly sessions: AgentSessionRegistry,
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
  ) {}

  /**
   * Run `work` on a connected client, told which connection of the launch it
   * is. A failure to connect, a dropped connection or a timeout counts against
   * the server; an error the server answers with does not — it was reached.
   * `fresh` is the user's own press: a connect still under way, started for
   * someone else, is not joined, since its deadline runs from its own start;
   * this use connects on its own, and only its outcome is kept.
   */
  async use<T>(
    launch: McpServerLaunch,
    work: (client: Client, generation: number) => Promise<T>,
    options: McpUseOptions<T> = {},
  ): Promise<T> {
    const entry = this.entryFor(launch, options.fresh === true);
    if (options.listOnly !== true) {
      entry.held = true;
    }
    entry.users += 1;
    this.clearIdle(entry);
    let connected = false;
    try {
      const client = await entry.client;
      connected = true;
      const value = await work(client, entry.generation);
      if (isErrorAnswer(value)) {
        maskIn(value, maskOf(launch.secrets));
      }
      if (this.entries.get(launch.key) === entry) {
        options.keep?.(value);
        this.record(launch, null);
      }
      return value;
    } catch (thrown) {
      const mask = maskOf(launch.secrets);
      maskIn(thrown, mask);
      const error = (connected ? answeredError(thrown) : null) ?? thrown;
      maskIn(error, mask);
      const closedUnderIt = this.entries.get(launch.key) !== entry;
      if (cancelled(error) || closedUnderIt) {
        throw error;
      }
      if (reachedServer(error)) {
        this.record(launch, null);
      } else {
        this.record(
          launch,
          options.wordless === true &&
            !(error instanceof McpConnectTimeoutError)
            ? wordlessProblem(error, placeOfLaunch(launch))
            : connectionProblem(error),
          unauthorized(error),
        );
        this.drop(launch.key, entry);
      }
      throw error;
    } finally {
      entry.users -= 1;
      if (!this.retired.has(entry)) {
        this.armIdle(launch.key, entry);
      } else if (entry.users === 0) {
        this.retired.delete(entry);
        this.closeEntry(entry);
      }
    }
  }

  lastOutcome(id: string): McpConnectionOutcome | undefined {
    return this.outcomes.get(id);
  }

  /**
   * Whether a remote server's last failure looks like this Mac's network
   * rather than the server: another host failed the same way in the same
   * moment, and none answered in it.
   */
  networkLooksDown(id: string): boolean {
    const own = this.outcomes.get(id);
    const host = this.hosts.get(id);
    if (own === undefined || host === undefined || !mayBeNetwork(own.error)) {
      return false;
    }
    const others = [...this.outcomes].flatMap(([other, outcome]) => {
      const at = this.hosts.get(other);
      const apart = Math.abs(Date.parse(outcome.at) - Date.parse(own.at));
      return at !== undefined && at !== host && apart < SAME_MOMENT_MS
        ? [outcome]
        : [];
    });
    return (
      others.some((outcome) => mayBeNetwork(outcome.error)) &&
      !others.some((outcome) => outcome.ok)
    );
  }

  /** Whether a server's last connection failed in a way that may pass by itself. */
  failureMayPass(id: string): boolean {
    return mayPass(this.outcomes.get(id)?.error ?? null, this.hosts.has(id));
  }

  /** Whether a client of this launch is open now. */
  isOpen(launch: McpServerLaunch): boolean {
    return this.entries.has(launch.key);
  }

  /** The kept-session idle window, which a kept list and a held client both last. */
  get idleWindowMs(): number {
    return this.sessions.idleMinutes * 60_000;
  }

  /** Be told when a server's outcome changes; returns the unsubscribe. */
  onOutcome(listener: (id: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Close every client of a server, those a fresh use took over included, cancelling the tasks they follow; its outcome is kept. */
  close(id: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.id === id) {
        this.drop(key, entry);
      }
    }
    for (const entry of this.retired) {
      if (entry.id === id) {
        this.retired.delete(entry);
        this.closeEntry(entry);
      }
    }
  }

  /** Close every client of a server whose file or keys changed, and forget its outcome. */
  forget(id: string): void {
    this.close(id);
    this.hosts.delete(id);
    if (this.outcomes.delete(id)) {
      this.emit(id);
    }
  }

  onApplicationShutdown(): void {
    for (const [key, entry] of this.entries) {
      this.drop(key, entry);
    }
    for (const entry of this.retired) {
      this.closeEntry(entry);
    }
    this.retired.clear();
  }

  private entryFor(launch: McpServerLaunch, fresh: boolean): Entry {
    const existing = this.entries.get(launch.key);
    if (existing !== undefined) {
      if (!(fresh && existing.connecting)) {
        return existing;
      }
      this.retire(launch.key, existing);
    }
    const generation = (this.generations.get(launch.key) ?? 0) + 1;
    this.generations.set(launch.key, generation);
    const pending: Omit<Entry, 'client'> = {
      id: launch.id,
      children: [],
      users: 0,
      held: false,
      idle: null,
      generation,
      connecting: true,
    };
    const entry: Entry = Object.assign(pending, {
      client: this.connect(launch, pending),
    });
    const settled = (): void => {
      entry.connecting = false;
    };
    entry.client.then(settled, settled);
    this.entries.set(launch.key, entry);
    return entry;
  }

  /**
   * Connect within one deadline. Past it every client this connect opened is
   * closed, so neither transport keeps waiting on a server that accepted the
   * connection and says nothing.
   */
  private async connect(
    launch: McpServerLaunch,
    entry: Pick<Entry, 'children'>,
  ): Promise<Client> {
    const opened: Client[] = [];
    const expired = new AbortController();
    const ms = this.connectTimeoutMs;
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired.abort();
        for (const client of opened) {
          void client.close().catch(() => undefined);
        }
        reject(new McpConnectTimeoutError(placeOfLaunch(launch), ms));
      }, ms);
      timer.unref();
    });
    try {
      return await Promise.race([
        this.connectEach(launch, entry, opened, ms, expired.signal),
        deadline,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async connectEach(
    launch: McpServerLaunch,
    entry: Pick<Entry, 'children'>,
    opened: Client[],
    ms: number,
    expired: AbortSignal,
  ): Promise<Client> {
    const options = { timeout: ms };
    const newClient = (era: VersionNegotiationMode): Client => {
      const client = this.newClient(era);
      opened.push(client);
      return client;
    };
    if (launch.command !== undefined) {
      return this.connectCommand(
        launch.command,
        entry,
        async (command) => {
          // The SDK probes a stdio server on a sibling process it spawns
          // itself; a command server's process is ours to start and stop.
          const client = newClient('legacy');
          const child = this.processes.start(command, maskOf(launch.secrets));
          entry.children.push(child);
          await client.connect(new ChildStdioTransport(child), options);
          return { client, child };
        },
        expired,
      );
    }
    const remote = launch.remote;
    if (remote === undefined) {
      throw new Error('the server has neither a URL nor a command');
    }
    const url = new URL(remote.url);
    const transportOptions = {
      requestInit: { headers: { ...remote.headers } },
      redirectPolicy: 'same-origin',
      fetch: fetchKeepingRetryAfter,
    } as const;
    if (remote.transport !== 'sse') {
      const client = newClient('auto');
      try {
        await client.connect(
          new StreamableHTTPClientTransport(url, transportOptions),
          options,
        );
        return client;
      } catch (error) {
        await client.close().catch(() => undefined);
        // Only an endpoint that refuses the request as one it does not speak
        // is worth asking over SSE; a timeout, a refused connection or a 401
        // is the server's answer, whatever the transport.
        if (remote.transport === 'streamable-http' || !speaksOnlySse(error)) {
          throw error;
        }
      }
    }
    const client = newClient('legacy');
    try {
      await client.connect(
        new SSEClientTransport(url, transportOptions),
        options,
      );
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
    return client;
  }

  /**
   * Start a command server. One npm resolves that stays silent is started a
   * second time from npm's cache, and the first of the two to answer is kept:
   * a registry out of reach never costs the turn a server already downloaded.
   */
  private async connectCommand(
    command: McpServerCommand,
    entry: Pick<Entry, 'children'>,
    start: (
      command: McpServerCommand,
    ) => Promise<{ client: Client; child: ChildProcess }>,
    expired: AbortSignal,
  ): Promise<Client> {
    const first = start(command);
    const cached = npxFromCache(command);
    if (cached === null || (await settledWithin(first, this.npxCacheAfterMs))) {
      return (await first).client;
    }
    expired.throwIfAborted();
    this.logger.warn(
      `MCP server ${command.id}: no answer in ${this.npxCacheAfterMs / 1000} s, so it is also started from npm's cache`,
    );
    const { client, child } = await Promise.any([first, start(cached)]).catch(
      () => first,
    );
    for (const other of entry.children) {
      if (other !== child) {
        this.processes.stop(other);
      }
    }
    entry.children = [child];
    return client;
  }

  private newClient(era: VersionNegotiationMode): Client {
    return new Client(
      { name: 'geniro', version: this.runtime.version },
      {
        capabilities: {},
        extensions: [mcpTasksExtension],
        versionNegotiation: { mode: era },
      },
    );
  }

  private drop(key: string, entry: Entry): void {
    if (this.entries.get(key) !== entry) {
      return;
    }
    this.entries.delete(key);
    this.clearIdle(entry);
    this.closeEntry(entry);
  }

  /** Leave a connect under way to the uses already waiting on it; it closes with the last of them, or with a close of its server. */
  private retire(key: string, entry: Entry): void {
    this.entries.delete(key);
    this.clearIdle(entry);
    this.retired.add(entry);
  }

  private closeEntry(entry: Entry): void {
    void entry.client
      .then(async (client) => {
        await cancelOpenMcpTasks(client);
        await client.close();
      })
      .catch(() => undefined)
      .finally(() => {
        for (const child of entry.children) {
          this.processes.stop(child);
        }
      });
  }

  private armIdle(key: string, entry: Entry): void {
    if (entry.users > 0 || this.entries.get(key) !== entry) {
      return;
    }
    this.clearIdle(entry);
    entry.idle = setTimeout(
      () => this.drop(key, entry),
      entry.held ? this.idleWindowMs : this.listLingerMs,
    );
    entry.idle.unref();
  }

  private clearIdle(entry: Entry): void {
    if (entry.idle !== null) {
      clearTimeout(entry.idle);
      entry.idle = null;
    }
  }

  private record(
    launch: McpServerLaunch,
    error: string | null,
    refused = false,
  ): void {
    const id = launch.id;
    const previous = this.outcomes.get(id);
    if (launch.remote !== undefined) {
      this.hosts.set(id, placeOfLaunch(launch));
    }
    this.outcomes.set(id, {
      revision: launch.revision,
      definition: launch.definition,
      ok: error === null,
      at: new Date().toISOString(),
      error,
      unauthorized: refused,
      key: launch.key,
    });
    if (
      previous === undefined ||
      previous.ok !== (error === null) ||
      previous.unauthorized !== refused ||
      mayPass(previous.error, launch.remote !== undefined) !==
        mayPass(error, launch.remote !== undefined) ||
      previous.revision !== launch.revision
    ) {
      if (error !== null) {
        this.logger.warn(`MCP server ${id} could not be reached: ${error}`);
      }
      this.emit(id);
    }
  }

  private emit(id: string): void {
    for (const listener of this.listeners) {
      listener(id);
    }
  }
}

/** Whether a promise settles, either way, within `ms`. */
async function settledWithin(
  promise: Promise<unknown>,
  ms: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([
      promise.then(
        () => true,
        () => true,
      ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Where a server is reached, for a message: its host and port, or its command. */
function placeOfLaunch(launch: McpServerLaunch): string {
  if (launch.remote !== undefined) {
    return new URL(launch.remote.url).host;
  }
  return launch.command?.shownAs ?? launch.command?.command ?? 'the server';
}

/** The Streamable HTTP request was refused as one the endpoint does not take. */
function speaksOnlySse(error: unknown): boolean {
  return error instanceof SdkHttpError && SSE_ONLY_STATUSES.has(error.status);
}

/** The caller gave the request up (a Stop, a cancelled call): nothing is known of the server. */
function cancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** A tool's answer that is itself an error, in the server's own words. */
function isErrorAnswer(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'isError' in value &&
    value.isError === true
  );
}

/** A failure that says the server could not be reached, not one it answered with. */
export function serverUnreachable(error: unknown): boolean {
  return !cancelled(error) && !reachedServer(error);
}

/** An error the server answered with: it was reached, whatever it said. */
function reachedServer(error: unknown): boolean {
  return error instanceof ProtocolError;
}

/** A 401 from the server: a sign-in is wanted, or the one sent was refused. */
function unauthorized(error: unknown): boolean {
  return authRefusal(error) === 401;
}
