import type { ChildProcess } from 'node:child_process';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  SSEClientTransport,
  SseError,
} from '@modelcontextprotocol/sdk/client/sse.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { fetchWithinOrigin } from '@modelcontextprotocol/sdk/shared/transport.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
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
import { connectionProblem, systemErrorOf } from '../utils/connection-problem';
import {
  type McpServerCommand,
  McpServerProcesses,
} from './mcp-server-processes.service';

/** How a registry server is reached, resolved from its file and its Keychain item. */
export interface McpServerLaunch {
  id: string;
  /** Changes with the server's file and secret values: an outcome holds only for its revision. */
  revision: string;
  /** Changes whenever anything below changes, so a stale client is never reused. */
  key: string;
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
  ok: boolean;
  at: string;
  error: string | null;
  /** The server answered 401: it wants a sign-in, or refused the one sent. */
  unauthorized: boolean;
}

const CONNECT_TIMEOUT_MS = 30_000;

interface Entry {
  id: string;
  client: Promise<Client>;
  child: ChildProcess | null;
  users: number;
  idle: NodeJS.Timeout | null;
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
  private readonly outcomes = new Map<string, McpConnectionOutcome>();
  private readonly listeners = new Set<(id: string) => void>();

  constructor(
    private readonly processes: McpServerProcesses,
    private readonly sessions: AgentSessionRegistry,
    @Inject(RUNTIME_TOKEN) private readonly runtime: RuntimeInfo,
  ) {}

  /**
   * Run `work` on a connected client. A failure to connect, a dropped
   * connection or a timeout counts against the server; an error the server
   * answers with does not — it was reached.
   */
  async use<T>(
    launch: McpServerLaunch,
    work: (client: Client) => Promise<T>,
  ): Promise<T> {
    const entry = this.entryFor(launch);
    entry.users += 1;
    this.clearIdle(entry);
    try {
      const value = await work(await entry.client);
      this.record(launch, null);
      return value;
    } catch (error) {
      if (cancelled(error)) {
        throw error;
      }
      if (reachedServer(error)) {
        this.record(launch, null);
      } else {
        this.record(
          launch,
          connectionProblem(error),
          unauthorized(error),
        );
        this.drop(launch.key, entry);
      }
      throw error;
    } finally {
      entry.users -= 1;
      this.armIdle(launch.key, entry);
    }
  }

  lastOutcome(id: string): McpConnectionOutcome | undefined {
    return this.outcomes.get(id);
  }

  /** Be told when a server's outcome changes; returns the unsubscribe. */
  onOutcome(listener: (id: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Close every client of a server whose file or keys changed, and forget its outcome. */
  forget(id: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.id === id) {
        this.drop(key, entry);
      }
    }
    if (this.outcomes.delete(id)) {
      this.emit(id);
    }
  }

  onApplicationShutdown(): void {
    for (const [key, entry] of this.entries) {
      this.drop(key, entry);
    }
  }

  private entryFor(launch: McpServerLaunch): Entry {
    const existing = this.entries.get(launch.key);
    if (existing !== undefined) {
      return existing;
    }
    const pending: Omit<Entry, 'client'> = {
      id: launch.id,
      child: null,
      users: 0,
      idle: null,
    };
    const entry: Entry = Object.assign(pending, {
      client: this.connect(launch, pending),
    });
    entry.client.catch(() => undefined);
    this.entries.set(launch.key, entry);
    return entry;
  }

  private async connect(
    launch: McpServerLaunch,
    entry: Pick<Entry, 'child'>,
  ): Promise<Client> {
    const options = { timeout: CONNECT_TIMEOUT_MS };
    if (launch.command !== undefined) {
      const client = this.newClient();
      const child = this.processes.start(launch.command);
      entry.child = child;
      await client.connect(new ChildStdioTransport(child), options);
      return client;
    }
    const remote = launch.remote;
    if (remote === undefined) {
      throw new Error('the server has neither a URL nor a command');
    }
    const url = new URL(remote.url);
    const requestInit = { headers: { ...remote.headers } };
    if (remote.transport !== 'sse') {
      const client = this.newClient();
      try {
        await client.connect(
          new StreamableHTTPClientTransport(url, {
            requestInit,
            redirectPolicy: 'same-origin',
          }),
          options,
        );
        return client;
      } catch (error) {
        await client.close().catch(() => undefined);
        // A host that cannot be reached at all cannot be reached over SSE
        // either: its own reason is the one to give.
        if (
          remote.transport === 'streamable-http' ||
          systemErrorOf(error) !== null ||
          unauthorized(error)
        ) {
          throw error;
        }
      }
    }
    const client = this.newClient();
    await client.connect(
      new SSEClientTransport(url, { requestInit, fetch: fetchWithinOrigin() }),
      options,
    );
    return client;
  }

  private newClient(): Client {
    return new Client(
      { name: 'geniro', version: this.runtime.version },
      { capabilities: {} },
    );
  }

  private drop(key: string, entry: Entry): void {
    if (this.entries.get(key) !== entry) {
      return;
    }
    this.entries.delete(key);
    this.clearIdle(entry);
    void entry.client
      .then((client) => client.close())
      .catch(() => undefined)
      .finally(() => {
        if (entry.child !== null) {
          this.processes.stop(entry.child);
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
      this.sessions.idleMinutes * 60_000,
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
    this.outcomes.set(id, {
      revision: launch.revision,
      ok: error === null,
      at: new Date().toISOString(),
      error,
      unauthorized: refused,
    });
    if (
      previous === undefined ||
      previous.ok !== (error === null) ||
      previous.unauthorized !== refused ||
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

/** The caller gave the request up (a Stop, a cancelled call): nothing is known of the server. */
function cancelled(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/** A failure that says the server could not be reached, not one it answered with. */
export function serverUnreachable(error: unknown): boolean {
  return !cancelled(error) && !reachedServer(error);
}

/** An error the server answered with: it was reached, whatever it said. */
function reachedServer(error: unknown): boolean {
  return (
    error instanceof McpError &&
    error.code !== Number(ErrorCode.ConnectionClosed) &&
    error.code !== Number(ErrorCode.RequestTimeout)
  );
}

/** A 401 from the server: a sign-in is wanted, or the one sent was refused. */
function unauthorized(error: unknown): boolean {
  return (
    error instanceof UnauthorizedError ||
    ((error instanceof StreamableHTTPError || error instanceof SseError) &&
      error.code === 401)
  );
}
