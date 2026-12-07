import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  McpGatewayDirectory,
  type McpGatewayProvider,
  type McpGatewayTurnQuery,
  type McpGatewayTurnServers,
} from '../../agents/services/mcp-gateway-directory';
import { ProjectsService } from '../../projects/services/projects.service';
import type { McpMovedFrom } from '../mcp-registry.types';
import { connectionProblem } from '../utils/connection-problem';
import {
  type McpServerLaunch,
  serverUnreachable,
} from './mcp-client-pool.service';
import {
  isOfferedStatus,
  McpServerRuntime,
  switchesCliOff,
} from './mcp-server-runtime.service';
import {
  mcpServerId,
  McpServerStoreService,
  type StoredMcpServer,
} from './mcp-server-store.service';

/** A registry server a turn was given could not be reached; `message` says why. */
export class McpServerUnreachableError extends Error {
  constructor(
    readonly server: string,
    reason: string,
    options?: { cause?: unknown },
  ) {
    super(reason, options);
    this.name = 'McpServerUnreachableError';
  }
}

/** What one member of one run was offered, by registry name. */
interface Offered {
  cwd: string;
  /** The project a name resolves in, or null for the global list. */
  servers: Map<string, string | null>;
}

/** How long a CLI's tools/list waits on the server before it gets the list known last. */
export const MCP_LIST_WAIT_MS = 1_500;

const LATE = Symbol('late');

/** Runs whose offers are remembered at once; the oldest goes first. */
const OFFERED_LIMIT = 500;

/**
 * The gateway's side of the registry: which servers a turn gets and which CLI
 * copies it runs without, and a connected client for a server a turn was
 * given. A member is served only the servers its last turn was offered.
 */
@Injectable()
export class McpGatewayService implements McpGatewayProvider, OnModuleInit {
  private readonly offered = new Map<string, Offered>();

  constructor(
    private readonly directory: McpGatewayDirectory,
    private readonly store: McpServerStoreService,
    private readonly runtime: McpServerRuntime,
    private readonly projects: ProjectsService,
  ) {}

  onModuleInit(): void {
    this.directory.use(this);
  }

  async forTurn(query: McpGatewayTurnQuery): Promise<McpGatewayTurnServers> {
    if (query.readOnly) {
      this.remember(query.runId, query.memberId, {
        cwd: query.cwd,
        servers: new Map(),
      });
      return { servers: [], cliOff: [] };
    }
    const candidates = new Map<
      string,
      { projectId: string | null; stored: StoredMcpServer }
    >();
    for (const stored of await this.store.files(null).list()) {
      candidates.set(stored.key, { projectId: null, stored });
    }
    const projectDisabled =
      query.projectId === null
        ? []
        : await this.projects.mcpRegistryDisabled(query.projectId);
    if (query.projectId !== null) {
      for (const name of projectDisabled) {
        candidates.delete(name);
      }
      for (const stored of await this.store.files(query.projectId).list()) {
        candidates.set(stored.key, { projectId: query.projectId, stored });
      }
    }
    const servers = new Map<string, string | null>();
    const cliOff = new Set<string>();
    for (const [name, { projectId, stored }] of candidates) {
      const id = mcpServerId(projectId, name);
      if (query.memberDisabled.includes(id)) {
        continue;
      }
      if ((stored.value?.movedFrom?.length ?? 0) > 0) {
        // A Move starts a check: its answer decides whether this turn already
        // runs without the CLI's own copy.
        await this.runtime.checkEnded(id);
      }
      const state = await this.runtime.stateOf(projectId, stored);
      if (!isOfferedStatus(state.status)) {
        continue;
      }
      servers.set(name, projectId);
      if (switchesCliOff(state.status)) {
        for (const source of stored.value?.movedFrom ?? []) {
          if (sourceRunsHere(source, query)) {
            cliOff.add(source.name);
          }
        }
      }
    }
    this.remember(query.runId, query.memberId, { cwd: query.cwd, servers });
    return { servers: [...servers.keys()].sort(), cliOff: [...cliOff].sort() };
  }

  /** The registry names this member's last turn was offered. */
  offeredNames(runId: string, memberId: string): string[] {
    return [
      ...(this.offered.get(keyOf(runId, memberId))?.servers.keys() ?? []),
    ];
  }

  /**
   * Run `work` on the named server for this member, or null when its turn was
   * not offered it.
   */
  async use<T>(
    runId: string,
    memberId: string,
    name: string,
    work: (client: Client, launch: McpServerLaunch) => Promise<T>,
  ): Promise<{ value: T } | null> {
    const launch = await this.launchFor(runId, memberId, name);
    if (launch === null) {
      return null;
    }
    return { value: await this.reach(name, launch, work) };
  }

  /**
   * The tools of an offered server, listed by `list` when it answers within
   * `waitMs`. A server that answers later, cannot be reached, or failed its
   * last connection gets the list it gave last — empty when it never gave
   * one — at once, and the listing goes on behind the answer, so a slow server
   * never holds a CLI's start. A call to a tool of a server that stopped
   * answering is answered with the reason. Null when the turn was not
   * offered it.
   */
  tools(
    runId: string,
    memberId: string,
    name: string,
    list: (client: Client) => Promise<Tool[]>,
    waitMs = MCP_LIST_WAIT_MS,
  ): Promise<{ value: Tool[] } | null> {
    return this.listed(runId, memberId, name, list, waitMs, {
      known: (launch) => this.runtime.knownTools(launch) ?? [],
      remember: (launch, tools) => this.runtime.rememberTools(launch, tools),
    });
  }

  /**
   * Any other list a CLI asks for while it starts (prompts, resources), on the
   * same terms as {@link tools}, with `empty` in place of a list known last.
   */
  list<T>(
    runId: string,
    memberId: string,
    name: string,
    list: (client: Client) => Promise<T>,
    empty: T,
    waitMs = MCP_LIST_WAIT_MS,
  ): Promise<{ value: T } | null> {
    return this.listed(runId, memberId, name, list, waitMs, {
      known: () => empty,
    });
  }

  private async listed<T>(
    runId: string,
    memberId: string,
    name: string,
    list: (client: Client) => Promise<T>,
    waitMs: number,
    last: {
      known: (launch: McpServerLaunch) => T;
      remember?: (launch: McpServerLaunch, value: T) => void;
    },
  ): Promise<{ value: T } | null> {
    const launch = await this.launchFor(runId, memberId, name);
    if (launch === null) {
      return null;
    }
    const known = (): { value: T } => ({ value: last.known(launch) });
    const listing = this.reach(name, launch, list).then((value) => {
      last.remember?.(launch, value);
      return value;
    });
    // The pool records how the listing went; nobody waits on it past here.
    const behind = (): void => {
      listing.catch(() => undefined);
    };
    if (waitMs <= 0 || this.runtime.lastFailed(launch)) {
      behind();
      return known();
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<typeof LATE>((resolve) => {
      timer = setTimeout(() => resolve(LATE), waitMs);
    });
    try {
      const value = await Promise.race([listing, late]);
      if (value === LATE) {
        behind();
        return known();
      }
      return { value };
    } catch (error) {
      if (error instanceof McpServerUnreachableError) {
        return known();
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  private async launchFor(
    runId: string,
    memberId: string,
    name: string,
  ): Promise<McpServerLaunch | null> {
    const offered = this.offered.get(keyOf(runId, memberId));
    if (offered === undefined || !offered.servers.has(name)) {
      return null;
    }
    return this.runtime.launch(
      offered.servers.get(name) ?? null,
      name,
      offered.cwd,
    );
  }

  private async reach<T>(
    name: string,
    launch: McpServerLaunch,
    work: (client: Client, launch: McpServerLaunch) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.runtime.use(launch, (client) => work(client, launch));
    } catch (error) {
      if (serverUnreachable(error)) {
        throw new McpServerUnreachableError(name, connectionProblem(error), {
          cause: error,
        });
      }
      throw error;
    }
  }

  private remember(runId: string, memberId: string, offered: Offered): void {
    const key = keyOf(runId, memberId);
    this.offered.delete(key);
    this.offered.set(key, offered);
    while (this.offered.size > OFFERED_LIMIT) {
      const oldest = this.offered.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.offered.delete(oldest);
    }
  }
}

function keyOf(runId: string, memberId: string): string {
  return `${runId}\u0000${memberId}`;
}

/**
 * Whether a moved source is the copy this turn's CLI would load: same CLI, same
 * profile, and — for a folder's own server — a turn inside that folder.
 */
function sourceRunsHere(
  source: McpMovedFrom,
  query: McpGatewayTurnQuery,
): boolean {
  if (source.cli !== query.agent) {
    return false;
  }
  if (samePath(source.profile, query.configDir) === false) {
    return false;
  }
  const folder = source.folder ?? null;
  if (folder === null) {
    return true;
  }
  const cwd = canonical(query.cwd);
  const root = canonical(folder);
  return cwd === root || cwd.startsWith(root + sep);
}

function samePath(a: string | null, b: string | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return canonical(a) === canonical(b);
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}
