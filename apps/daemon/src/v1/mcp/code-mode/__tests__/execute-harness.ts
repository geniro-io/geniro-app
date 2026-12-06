import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { vi } from 'vitest';

import type { RuntimeInfo } from '../../../../auth/runtime';
import { AgentEventBus } from '../../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../../agents/services/approval-registry';
import {
  CodeModeBroker,
  type CodeModeSink,
} from '../../../agents/services/code-mode.broker';
import type { GeniroToolsModeService } from '../../../agents/services/geniro-tools-mode.service';
import { HostToolResultLedger } from '../../../agents/services/host-tool-result.ledger';
import { ProcessRegistry } from '../../../agents/services/process-registry';
import type { RunNamedPathsService } from '../../../agents/services/run-named-paths.service';
import type { McpGatewayService } from '../../../mcp-registry/services/mcp-gateway.service';
import type { ItemKind } from '../../../runs/runs.types';
import type { UsageRegistryService } from '../../../stats/services/usage-registry.service';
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
export async function post(
  server: McpServerService,
  payload: unknown,
): Promise<Reply> {
  const http = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body: unknown = chunks.length
        ? JSON.parse(Buffer.concat(chunks).toString('utf8'))
        : undefined;
      void server.handlePost(
        RUN_ID,
        MEMBER_ID,
        { raw: req, body, headers: req.headers } as unknown as FastifyRequest,
        { raw: res, hijack: () => {} } as unknown as FastifyReply,
      );
    });
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  try {
    const res = await fetch(
      `http://127.0.0.1:${port}/v1/mcp/${RUN_ID}/${MEMBER_ID}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(payload),
      },
    );
    return JSON.parse(await res.text()) as Reply;
  } finally {
    http.close();
  }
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
  } as unknown as McpGatewayService);
}

/** An MCP endpoint serving `execute` beside the fake tools, as the daemon wires it. */
export function buildExecuteServer(
  sandbox: ScriptSandbox,
  modes: GeniroToolsModeService,
  extra: readonly BaseMcpTool[] = [],
) {
  const approvals = new ApprovalRegistry();
  const bus = new AgentEventBus();
  const codeMode = new CodeModeBroker();
  const scripts = new CodeModeService(
    sandbox,
    codeMode,
    approvals,
    NO_TOOL_FLAGS,
    bus,
    NAMES_EVERY_PATH,
    new FilesCapability(modes, new ProcessRegistry()),
    noMcpServers(),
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
    NO_TOOL_FLAGS,
    bus,
    NO_USAGE_REGISTRY,
  );
  return { server, codeMode, approvals };
}

export interface SinkOptions {
  decide?: (toolName: string) => boolean | null;
  toolOutputLimitChars?: number;
  toolCallDeadlineMs?: number;
  folder?: string | null;
}

/** The turn's side of a script: the run's rule, a row recorder and the turn's folder. */
export function lendSink(codeMode: CodeModeBroker, options: SinkOptions = {}) {
  const rows: Row[] = [];
  const deliverLater = vi.fn((_caller: string, _text: string) =>
    Promise.resolve(),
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
    openExecuteCall: () => EXECUTE_CALL,
    deliverLater,
    folder: () => options.folder ?? null,
  };
  codeMode.register(RUN_ID, MEMBER_ID, sink);
  return { rows, deliverLater };
}
