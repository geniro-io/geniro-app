import { homedir } from 'node:os';

import type { CallToolResult, Tool } from '@modelcontextprotocol/client';
import { Injectable } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import { allTools } from '../../mcp/utils/gateway-tool-names';
import { ProjectsService } from '../../projects/services/projects.service';
import type {
  McpServerStatus,
  McpSignInRefusal,
} from '../mcp-registry.types';
import {
  ISSUE_TRACKER_KINDS,
  ISSUE_TRACKERS,
  type IssueTrackerKind,
  trackerKindOf,
} from '../utils/issue-trackers';
import { callRegistryTool } from '../utils/mcp-task-call';
import {
  TrackerReadError,
  trackerReadErrorOf,
  TrackerToolError,
} from '../utils/tracker-read-error';
import type { McpServerLaunch } from './mcp-client-pool.service';
import { McpOAuthService } from './mcp-oauth.service';
import { McpServerRuntime } from './mcp-server-runtime.service';
import {
  mcpServerId,
  McpServerStoreService,
  type StoredMcpServer,
} from './mcp-server-store.service';

/** One connection of the registry; a null project is the global list. */
export interface TrackerConnectionRef {
  projectId: string | null;
  name: string;
}

export const TRACKER_CONNECTION_STATUSES = [
  'ready',
  'needs_sign_in',
  'off',
  'failed',
  'not_ready',
] as const;
export type TrackerConnectionStatus =
  (typeof TRACKER_CONNECTION_STATUSES)[number];

export interface TrackerConnection {
  ref: TrackerConnectionRef;
  /** The server file's text this was read from: a read goes only where this text leads. */
  definition: string;
  kind: IssueTrackerKind;
  status: TrackerConnectionStatus;
}

export interface TrackerCall {
  tool: string;
  args: Record<string, unknown>;
  /** The arguments whose loss would change what is asked; any other the tool no longer takes is left out. */
  needs: readonly string[];
}

/** Calls one reading tool of a connected tracker and answers its data; it throws only a {@link TrackerReadError}. */
export type TrackerRead = (call: TrackerCall) => Promise<unknown>;

/** One press's way to a connection: what it was allowed to reach, for which projects, and until when. */
interface TrackerReach {
  connection: TrackerConnection;
  projectIds: readonly string[];
  signal: AbortSignal;
  /** The tools as the connection now open named them; another connection names its own. */
  listed: { generation: number; tools: Promise<Tool[]> } | null;
}

const STATUS_OF: Partial<Record<McpServerStatus, TrackerConnectionStatus>> = {
  ready: 'ready',
  not_checked: 'ready',
  disabled: 'off',
  needs_sign_in: 'needs_sign_in',
  failed: 'failed',
};

/**
 * The one way the daemon itself reads an issue tracker, only behind a user's
 * press (`network-constraints.md`, item 10): the tools `ISSUE_TRACKERS` names,
 * none the server marks as writing.
 */
@Injectable()
export class McpTrackerReadsService {
  constructor(
    private readonly store: McpServerStoreService,
    private readonly runtime: McpServerRuntime,
    private readonly projects: ProjectsService,
    private readonly oauth: McpOAuthService,
  ) {}

  /** What a press's reads through a connection say of its sign-in; null once one worked. */
  noteSignInRefusal(
    { projectId, name }: TrackerConnectionRef,
    refusal: McpSignInRefusal | null,
  ): void {
    this.oauth.noteSignInRefusal(mcpServerId(projectId, name), refusal);
  }

  /** The trackers a project's cards may be read through, its own before the global ones. Reaches no server. */
  async connectionsOf(projectId: string): Promise<TrackerConnection[]> {
    const own = await this.store.files(projectId).list();
    const names = new Set(own.map((stored) => stored.key));
    const off = new Set(await this.projects.mcpRegistryDisabled(projectId));
    const everywhere = (await this.store.files(null).list()).filter(
      (stored) => !names.has(stored.key),
    );
    const found = await Promise.all([
      ...own.map((stored) => this.connectionOf(projectId, stored, false)),
      ...everywhere.map((stored) =>
        this.connectionOf(null, stored, off.has(stored.key)),
      ),
    ]);
    return ISSUE_TRACKER_KINDS.flatMap((kind) =>
      found.filter((connection) => connection?.kind === kind),
    ).filter((connection) => connection !== null);
  }

  /**
   * A reader for one press, for the cards of these projects: the connection is
   * opened once, on the first call. Past `signal` every call answers no answer
   * and nothing more is opened or sent.
   */
  reader(
    connection: TrackerConnection,
    projectIds: readonly string[],
    signal: AbortSignal,
  ): TrackerRead {
    const reach: TrackerReach = {
      connection,
      projectIds,
      signal,
      listed: null,
    };
    let opening: Promise<McpServerLaunch> | undefined;
    return async (call) => {
      opening ??= this.open(reach);
      try {
        return await orAborted(
          opening.then((launch) => this.call(reach, launch, call)),
          signal,
        );
      } catch (error) {
        throw trackerReadErrorOf(error);
      }
    };
  }

  private async connectionOf(
    projectId: string | null,
    stored: StoredMcpServer,
    switchedOff: boolean,
  ): Promise<TrackerConnection | null> {
    const kind = trackerKindOf(stored.value);
    if (kind === null) {
      return null;
    }
    const { status } = await this.runtime.stateOf(projectId, stored);
    return {
      ref: { projectId, name: stored.key },
      definition: stored.hash,
      kind,
      status: switchedOff ? 'off' : (STATUS_OF[status] ?? 'not_ready'),
    };
  }

  private async open(reach: TrackerReach): Promise<McpServerLaunch> {
    await this.requireAllowed(reach);
    const { ref, definition } = reach.connection;
    return this.runtime
      .launch(ref.projectId, ref.name, homedir(), false, {
        definition,
        signal: reach.signal,
      })
      .catch((error: unknown) => {
        throw error instanceof BadRequestException
          ? new TrackerReadError('TRACKER_NOT_READY')
          : error;
      });
  }

  /** Whether the connection is still the one the press began with and on for every project it reads for: it may have been edited, removed or switched off since. */
  private async allows({
    connection: { ref, definition },
    projectIds,
  }: TrackerReach): Promise<boolean> {
    const [stored, off] = await Promise.all([
      this.store.files(ref.projectId).get(ref.name),
      ref.projectId === null
        ? Promise.all(
            projectIds.map((id) => this.projects.mcpRegistryDisabled(id)),
          )
        : [],
    ]);
    return (
      stored?.hash === definition &&
      !off.some((names) => names.includes(ref.name))
    );
  }

  private async requireAllowed(reach: TrackerReach): Promise<void> {
    if (!(await this.allows(reach))) {
      throw new TrackerReadError('TRACKER_NOT_READY');
    }
    requireTime(reach.signal);
  }

  private async call(
    reach: TrackerReach,
    launch: McpServerLaunch,
    { tool: name, args, needs }: TrackerCall,
  ): Promise<unknown> {
    const { signal, connection } = reach;
    if (!ISSUE_TRACKERS[connection.kind].readTools.includes(name)) {
      throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
    }
    await this.requireAllowed(reach);
    const result = await this.runtime.use(
      launch,
      async (client, generation) => {
        requireTime(signal);
        if (reach.listed?.generation !== generation) {
          reach.listed = { generation, tools: allTools(client) };
        }
        const tool = (await reach.listed.tools).find(
          (listed) => listed.name === name,
        );
        const fitted =
          tool === undefined || writes(tool)
            ? null
            : fittedArguments(tool, args, needs);
        // Refusals are returned, not thrown: the server answered, so its connection stands.
        if (fitted === null) {
          return new TrackerReadError('TRACKER_TOOLS_CHANGED');
        }
        if (!(await this.allows(reach))) {
          return new TrackerReadError('TRACKER_NOT_READY');
        }
        requireTime(signal);
        return callRegistryTool(
          client,
          { name, arguments: fitted },
          { signal },
        );
      },
      { wordless: true },
    );
    if (result instanceof TrackerReadError) {
      throw result;
    }
    return dataOf(result);
  }
}

/** An `AbortError`, which the pool holds against no server. */
function requireTime(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('the press ran out of time', 'AbortError');
  }
}

function writes({ annotations }: Tool): boolean {
  return (
    annotations?.readOnlyHint === false || annotations?.destructiveHint === true
  );
}

/** What of `args` the tool still takes; null when it lost one we need or wants one we do not know. */
function fittedArguments(
  tool: Tool,
  args: Record<string, unknown>,
  needs: readonly string[],
): Record<string, unknown> | null {
  const taken = new Set(Object.keys(tool.inputSchema.properties ?? {}));
  const required = tool.inputSchema.required ?? [];
  if (
    needs.some((name) => !taken.has(name)) ||
    required.some((name) => args[name] === undefined)
  ) {
    return null;
  }
  return Object.fromEntries(
    Object.entries(args).filter(([name]) => taken.has(name)),
  );
}

function dataOf(result: CallToolResult): unknown {
  const text = result.content.find((block) => block.type === 'text')?.text;
  if (result.isError === true) {
    throw new TrackerToolError(text ?? '');
  }
  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }
  try {
    return JSON.parse(text ?? '');
  } catch {
    throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
  }
}

function orAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(new TrackerReadError('TRACKER_NO_ANSWER'));
    if (signal.aborted) {
      stop();
    }
    signal.addEventListener('abort', stop, { once: true });
    void work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', stop));
  });
}
