import { vi } from 'vitest';

import type { RuntimeInfo } from '../../../../auth/runtime';
import type {
  LoadedHooks,
  ScriptHook,
  ScriptHookedAction,
  ScriptPermissionRules,
  ScriptPolicyPlace,
} from '../../../agents/adapters/adapter.types';
import type { AgentAdapter } from '../../../agents/adapters/agent-adapter';
import type { ChatApprovalMode } from '../../../agents/chat.types';
import { AgentEventBus } from '../../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../../agents/services/approval-registry';
import type { ChatGrants } from '../../../agents/services/chat-grants';
import {
  CodeModeBroker,
  type CodeModeSink,
} from '../../../agents/services/code-mode.broker';
import type { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { HostToolResultLedger } from '../../../agents/services/host-tool-result.ledger';
import { ProcessRegistry } from '../../../agents/services/process-registry';
import type { RunNamedPathsService } from '../../../agents/services/run-named-paths.service';
import type { RunScripts } from '../../../agents/services/run-scripts.registry';
import type { McpGatewayService } from '../../../mcp-registry/services/mcp-gateway.service';
import type { ItemKind } from '../../../runs/runs.types';
import type { UsageRegistryService } from '../../../stats/services/usage-registry.service';
import { postJsonRpc } from '../../__tests__/json-rpc-post';
import type { McpTool, McpToolResult } from '../../mcp.types';
import { McpServerService } from '../../services/mcp-server.service';
import type { ToolFailureFlagsService } from '../../services/tool-failure-flags.service';
import { BaseMcpTool } from '../../tools/base-mcp-tool';
import { ExecuteTool } from '../../tools/execute/execute.tool';
import { gatedForToolsMode } from '../../tools/tools-mode-gate';
import { CodeModeService, type ExecuteAnswer } from '../code-mode.service';
import { FilesCapability } from '../files/files.capability';
import { McpCapability } from '../mcp/mcp.capability';
import type { ScriptSandbox } from '../script-sandbox';
import { ShellCapability } from '../shell/shell.capability';

export const RUN_ID = '7f3a9c2e-4b1d-4e8a-9c3f-1a2b3c4d5e6f';
export const MEMBER_ID = 'agent';
export const EXECUTE_CALL = 'toolu_execute_1';

export const TASKS = [
  { id: 't1', title: 'Write the spec' },
  { id: 't2', title: 'Review the pull request' },
  { id: 't3', title: 'Ship it' },
];

export class FakeTool extends BaseMcpTool {
  constructor(
    readonly name: string,
    private readonly description: string,
    private readonly handler: (args: Record<string, unknown>) => McpToolResult,
  ) {
    super();
  }

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return this.description;
  }

  protected inputSchema(): Record<string, unknown> {
    return { type: 'object', properties: {} };
  }

  protected run(args: Record<string, unknown>): Promise<McpToolResult> {
    return Promise.resolve(this.handler(args));
  }
}

export const FAKE_TOOLS: BaseMcpTool[] = [
  new FakeTool('list_tasks', "Lists the board's tasks.", () => ({
    content: [
      {
        type: 'text',
        text: `${TASKS.length} cards match.\n\n${JSON.stringify(TASKS, null, 2)}`,
      },
    ],
    isError: false,
    noteThenJson: true,
  })),
  new FakeTool('update_task', 'Changes one task on the board.', (args) => ({
    content: [{ type: 'text', text: JSON.stringify({ updated: args.id }) }],
    isError: false,
  })),
  new FakeTool('show_chart', 'Draws a chart in the chat.', () => ({
    content: [{ type: 'text', text: 'chart drawn' }],
    isError: false,
    images: [{ data: 'aGk=', mimeType: 'image/png' }],
  })),
];

export const NO_TOOL_FLAGS = {
  answered: () => undefined,
  threw: () => undefined,
} as unknown as ToolFailureFlagsService;

const NO_USAGE_REGISTRY = {
  registerGeniroTools: async () => undefined,
} as unknown as UsageRegistryService;

const RUNTIME = { version: '0.0.0-acceptance' } as RuntimeInfo;

export type Reply = Record<string, unknown>;

export interface RpcContent {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

export interface Row {
  kind: ItemKind;
  payload: Record<string, unknown>;
}

/** A run whose calls name every folder asked about. */
export const NAMES_EVERY_PATH = {
  named: (_runId: string, paths: readonly string[]) =>
    Promise.resolve({ named: [...paths] }),
} as unknown as RunNamedPathsService;

/** One JSON-RPC request to the MCP endpoint, through a real HTTP server, as a CLI sends it. */
export function post(
  server: McpServerService,
  payload: unknown,
): Promise<Reply> {
  return postOnRun(server, RUN_ID, payload);
}

export function postOnRun(
  server: McpServerService,
  runId: string,
  payload: unknown,
): Promise<Reply> {
  return postJsonRpc(`/v1/mcp/${runId}/${MEMBER_ID}`, payload, (req, reply) =>
    server.handlePost(runId, MEMBER_ID, req, reply),
  );
}

export function rpc(method: string, params: unknown): Reply {
  return { jsonrpc: '2.0', id: 1, method, params };
}

export function executeCall(
  server: McpServerService,
  code: string,
): Promise<Reply> {
  return post(
    server,
    rpc('tools/call', { name: 'execute', arguments: { code } }),
  );
}

export function contentOf(reply: Reply): RpcContent[] {
  return (reply.result as { content: RpcContent[] }).content;
}

export function executeAnswerOf(reply: Reply): ExecuteAnswer {
  const text = contentOf(reply).find((part) => part.type === 'text')?.text;
  return JSON.parse(text ?? 'null') as ExecuteAnswer;
}

export function isErrorOf(reply: Reply): boolean {
  return (reply.result as { isError: boolean }).isError;
}

export function listingOf(
  reply: Reply,
): { name: string; description: string }[] {
  return (reply.result as { tools: { name: string; description: string }[] })
    .tools;
}

/** The `mcp` namespace of a member offered no registry server. */
export function noMcpServers(): McpCapability {
  return new McpCapability({
    offeredNames: () => [],
    copiesOff: () => new Map(),
  } as unknown as McpGatewayService);
}

/**
 * An MCP endpoint serving `execute` beside the fake tools, as the daemon wires
 * it. `gateway` offers the member registry servers; without it it is offered none.
 */
export function buildExecuteServer(
  sandbox: ScriptSandbox,
  modes: GeniroToolsModeService,
  extra: readonly BaseMcpTool[] = [],
  gateway?: {
    service: McpGatewayService;
    grants: ChatGrants;
    /** The `mcp` namespace to serve; a new one over `service` when not given. */
    capability?: McpCapability;
  },
  flags: ToolFailureFlagsService = NO_TOOL_FLAGS,
  runScripts?: RunScripts,
) {
  const approvals = new ApprovalRegistry();
  const bus = new AgentEventBus();
  const codeMode = new CodeModeBroker();
  const processes = new ProcessRegistry();
  const scripts = new CodeModeService(
    sandbox,
    codeMode,
    approvals,
    flags,
    bus,
    NAMES_EVERY_PATH,
    new FilesCapability(modes, processes),
    gateway === undefined
      ? noMcpServers()
      : (gateway.capability ?? new McpCapability(gateway.service)),
    new ShellCapability(modes, processes),
    processes,
    gateway?.grants,
    undefined,
    runScripts,
  );
  const listed: BaseMcpTool[] = [...FAKE_TOOLS, ...extra];
  const tools: McpTool[] = [
    new ExecuteTool(scripts, modes, () => listed),
    ...listed.map((tool) => gatedForToolsMode(tool, modes)),
  ];
  const server = new McpServerService(
    tools,
    RUNTIME,
    new HostToolResultLedger(),
    flags,
    bus,
    NO_USAGE_REGISTRY,
  );
  return { server, codeMode, approvals };
}

export interface SinkOptions {
  decide?: (toolName: string) => boolean | null;
  /** Whether a late result reaches the caller's running turn; false when not given. */
  lateResultJoinsTurn?: boolean;
  /** Whether the caller's CLI works by itself with no turn running; false when not given. */
  betweenTurns?: boolean;
  /** The turn the caller's CLI runs now; one lasting turn when not given. */
  turn?: () => object | null;
  /** The id of the execute call a script belongs to; {@link EXECUTE_CALL} when not given, null for a sub-agent's. */
  executeCall?: string | null;
  toolOutputLimitChars?: number;
  toolCallDeadlineMs?: number;
  folder?: string | null;
  /** The scratchpad the caller's CLI named for its session; none when not given. */
  scratchpad?: () => string | null;
  /** The run's approval mode for calls beside `geniro`; `ask` when not given. */
  mode?: ChatApprovalMode;
  readOnly?: boolean;
  /** The CLI's own permission rules; none when not given. A function that throws stands for an unreadable file. */
  rules?: ScriptPermissionRules | (() => ScriptPermissionRules);
  /** The hooks the CLI runs before a command; none when not given. */
  hooks?: ScriptHook[];
  /** What a process of this CLI started now would load, where it runs hooks. */
  startingHooks?: LoadedHooks;
  /** Why the CLI refuses a script's command in this mode (codex outside auto). */
  shellRefusal?: string;
}

/** The tool a hook is read for, by the action a script's call takes, as Claude Code names it. */
const HOOKED_TOOL_NAMES: Record<ScriptHookedAction, string> = {
  command: 'Bash',
  edit: 'Edit',
  write: 'Write',
  read: 'Read',
};

/** A CLI as the policy reads it: its rules, its hooks (each for the tool it names), its word on commands. */
export function policyAdapter(options: SinkOptions): AgentAdapter {
  return {
    readScriptPermissionRules: () => {
      const rules =
        typeof options.rules === 'function' ? options.rules() : options.rules;
      return Promise.resolve(
        rules === undefined ? { unavailableReason: 'none kept' } : { rules },
      );
    },
    readScriptHooks: async (
      place: ScriptPolicyPlace,
      action: ScriptHookedAction,
    ) => {
      if (options.startingHooks !== undefined && !place.loadedHooks) {
        throw new Error('nobody knows what this process loaded');
      }
      return (options.hooks ?? []).filter(
        (hook) => hook.toolName === HOOKED_TOOL_NAMES[action],
      );
    },
    startingHooks: () => options.startingHooks ?? null,
    scriptShellRefusal: () => options.shellRefusal ?? null,
  } as unknown as AgentAdapter;
}

/** The turn's side of a script: the run's rule, a row recorder and the turn's folder. */
export function lendSink(codeMode: CodeModeBroker, options: SinkOptions = {}) {
  const rows: Row[] = [];
  const deliverLater = vi.fn((_caller: string, _text: string) =>
    Promise.resolve(),
  );
  const openExecuteCall = vi.fn(
    (_caller: string, _code: string): string | null =>
      options.executeCall === undefined ? EXECUTE_CALL : options.executeCall,
  );
  const awaitExecuteCall = vi.fn(
    (_caller: string, _code: string): Promise<string | null> =>
      Promise.resolve(null),
  );
  let seq = 0;
  const sink: CodeModeSink = {
    toolCallDeadlineMs: () => options.toolCallDeadlineMs ?? null,
    toolOutputLimitChars: () => options.toolOutputLimitChars ?? null,
    decide: (_caller, name) => (options.decide ?? (() => true))(name),
    persist: (_caller, kind, _role, payload) => {
      rows.push({ kind, payload });
      seq += 1;
      return Promise.resolve(seq);
    },
    announceAwaiting: () => {},
    openExecuteCall,
    awaitExecuteCall,
    deliverLater,
    lateResultJoinsTurn: () => options.lateResultJoinsTurn ?? false,
    betweenTurns: () => options.betweenTurns ?? false,
    turnOf: () => (options.turn === undefined ? sink : options.turn()),
    folder: () => options.folder ?? null,
    scratchpad: () => options.scratchpad?.() ?? null,
    policy: () => ({
      mode: options.mode ?? 'ask',
      readOnly: options.readOnly ?? false,
      adapter: policyAdapter(options),
      place:
        options.folder === undefined || options.folder === null
          ? null
          : { cwd: options.folder, configDir: null },
    }),
  };
  codeMode.register(RUN_ID, MEMBER_ID, sink);
  return { rows, deliverLater, openExecuteCall, awaitExecuteCall };
}

/** Read until `read` finds something, for a row a script writes after its call returned. */
export async function waitFor<T>(
  read: () => T | undefined,
  what: string,
): Promise<T> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const found = read();
    if (found !== undefined) {
      return found;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** The approval card a run raised, once it is written. */
export function cardOf(rows: Row[]): Promise<Row> {
  return waitFor(
    () => rows.find((row) => row.kind === 'approval_request'),
    'an approval card',
  );
}
