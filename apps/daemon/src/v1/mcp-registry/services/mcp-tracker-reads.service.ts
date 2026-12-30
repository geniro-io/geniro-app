import { homedir } from 'node:os';

import type { CallToolResult, Tool } from '@modelcontextprotocol/client';
import { Injectable } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import { allTools } from '../../mcp/utils/gateway-tool-names';
import { ProjectsService } from '../../projects/services/projects.service';
import type { McpServerStatus } from '../mcp-registry.types';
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
import { McpServerRuntime } from './mcp-server-runtime.service';
import {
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

interface OpenedTracker {
  kind: IssueTrackerKind;
  launch: McpServerLaunch;
  tools: Tool[];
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
  ) {}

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
   * A reader for one press: the connection is opened and its tools are listed
   * once, on the first call. Past `signal` every call answers no answer,
   * whatever the connection still waits for.
   */
  reader(ref: TrackerConnectionRef, signal: AbortSignal): TrackerRead {
    let opening: Promise<OpenedTracker> | undefined;
    return async (call) => {
      opening ??= this.open(ref);
      try {
        return await orAborted(
          opening.then((opened) => this.call(opened, call, signal)),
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
      kind,
      status: switchedOff ? 'off' : (STATUS_OF[status] ?? 'not_ready'),
    };
  }

  private async open(ref: TrackerConnectionRef): Promise<OpenedTracker> {
    const stored = await this.store.files(ref.projectId).get(ref.name);
    const kind = trackerKindOf(stored?.value ?? null);
    if (kind === null) {
      throw new TrackerReadError('TRACKER_NOT_READY');
    }
    const launch = await this.runtime
      .launch(ref.projectId, ref.name, homedir())
      .catch((error: unknown) => {
        throw error instanceof BadRequestException
          ? new TrackerReadError('TRACKER_NOT_READY')
          : error;
      });
    const tools = await this.runtime.use(launch, (client) => allTools(client));
    return { kind, launch, tools };
  }

  private async call(
    { kind, launch, tools }: OpenedTracker,
    { tool: name, args, needs }: TrackerCall,
    signal: AbortSignal,
  ): Promise<unknown> {
    const tool = ISSUE_TRACKERS[kind].readTools.includes(name)
      ? tools.find((listed) => listed.name === name)
      : undefined;
    if (tool === undefined || writes(tool)) {
      throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
    }
    const fitted = fittedArguments(tool, args, needs);
    const result = await this.runtime.use(launch, (client) =>
      callRegistryTool(client, { name, arguments: fitted }, { signal }),
    );
    return dataOf(result);
  }
}

function writes({ annotations }: Tool): boolean {
  return (
    annotations?.readOnlyHint === false || annotations?.destructiveHint === true
  );
}

/** What of `args` the tool still takes; refused when it lost one we need or wants one we do not know. */
function fittedArguments(
  tool: Tool,
  args: Record<string, unknown>,
  needs: readonly string[],
): Record<string, unknown> {
  const taken = new Set(Object.keys(tool.inputSchema.properties ?? {}));
  const required = tool.inputSchema.required ?? [];
  if (
    needs.some((name) => !taken.has(name)) ||
    required.some((name) => args[name] === undefined)
  ) {
    throw new TrackerReadError('TRACKER_TOOLS_CHANGED');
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
