import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import {
  CLIENT_CAPABILITIES_META_KEY,
  createMcpHandler,
  legacyStatelessFallback,
  McpServer,
  type ServerExtension,
} from '@modelcontextprotocol/server';
import { SSEServerTransport } from '@modelcontextprotocol/server-legacy/sse';
import { z } from 'zod';

export interface LoopbackMcpOffers {
  /** Each tool answers with its own name as text. */
  tools?: readonly string[];
  /** Each tool answers with a tool error (`isError`) carrying its own name as text. */
  errorTools?: readonly string[];
  prompts?: readonly string[];
  /** The port to listen on; 0 picks a free one. */
  port?: number;
  /** Each answer waits this long; read at every request, so a test can slow a live server down. */
  delayMs?: number;
  /** Each answer waits for this first; read at every request, so a test says when a server answers. */
  hold?: Promise<void>;
  /** The answer to connection number `connect` waits for `until`; read at every request. */
  holds?: { connect: number; until: Promise<void> };
  /** Requests of this method wait for `until`; read at every request. */
  holdsMethod?: { method: 'tools/list'; until: Promise<void> };
  /** A request without `Authorization: Bearer <key>` answers 401. */
  key?: string;
  /** This many requests are answered 503 first; everything after is answered. */
  unavailable?: number;
  /** `legacy` speaks only the 2025 protocol; the default serves both eras. */
  era?: 'legacy' | 'both';
  /** Every tool call from a client that declares the Tasks extension is answered with an McpTask. */
  tasks?: LoopbackMcpTasks;
  /** Each tool takes a `project` argument mirrored into the `Mcp-Param-Project` header (SEP-2243). */
  projectHeader?: boolean;
  /** Each tool declares an output schema of one number, `count`. */
  countOutput?: boolean;
  /** A request of this method has its connection closed unanswered. */
  drops?: 'tools/list' | 'tools/call';
  /** Every answer closes its connection, so the next request opens one of its own. */
  noKeepAlive?: boolean;
  /** Requests of `method` (`tools/call` by default), to `tool` alone when named, are refused with this HTTP status; everything else is answered. `times`: only that many of them. */
  refusesCalls?: {
    status: 200 | 401 | 403 | 429 | 500;
    contentType?: string;
    /** What it says beside the status. */
    body?: string;
    wwwAuthenticate?: string;
    retryAfter?: string;
    method?: 'tools/call' | 'tools/list' | 'tasks/get';
    tool?: string;
    times?: number;
  };
  /** At most this many tool calls in any window this long; one past it is answered 429. */
  callLimit?: { calls: number; windowMs: number };
  /** Tools listed as `readOnlyHint`. */
  readOnlyTools?: readonly string[];
  /** How long the server says its tool list may be kept. */
  toolsTtlMs?: number;
  /** Tools that answer with data of their own, read at every call; one that throws answers a tool error with its message. */
  answers?: Record<string, LoopbackMcpAnswer>;
  /** The data of `answers` comes only as JSON text, with no `structuredContent`. */
  textAnswers?: boolean;
}

export interface LoopbackMcpAnswer {
  input: z.ZodObject;
  answer: (args: Record<string, unknown>) => unknown;
  /** Listed as `readOnlyHint: false`, or as `destructiveHint: true`. */
  writes?: boolean | 'destructive';
}

export interface LoopbackMcpTasks {
  /** The `tasks/get` that finds the task ended: 1 is the first poll. */
  endsAtPoll?: number;
  end?: 'completed' | 'failed' | 'cancelled' | 'input_required';
  pollIntervalMs?: number;
  /** The `tasks/get` that fails with a server error instead of answering, the task left running. */
  failsAtPoll?: number;
  /** The task a call is answered with carries no id. */
  malformed?: boolean;
  /** The structured content a completed task's result carries. */
  structured?: Record<string, unknown>;
}

export interface LoopbackMcpServer {
  url: string;
  /** Connections opened so far: a `server/discover` or an `initialize`, or an SSE stream for the older transport. */
  connects(): number;
  /** The `server/discover` requests answered so far. */
  discovers(): number;
  /** The `tools/list` requests taken so far, counted as each arrives. */
  toolLists(): number;
  /** Every `tasks/get` and `tasks/cancel`, in order, as `<method> <taskId>`. */
  taskRequests(): string[];
  /** The `Mcp-Param-Project` header of every `tools/call`, in order; null where none came. */
  projectHeaders(): (string | null)[];
  /** The `tools/call` requests received so far, refused ones included. */
  toolCalls(): number;
  /** The tool of each of them, in order. */
  toolsCalled(): string[];
  close(): Promise<void>;
}

/**
 * A real Streamable HTTP MCP server on 127.0.0.1 offering what it is given.
 * Stateless: every request gets its own server and transport, so a client
 * can connect again to the same address.
 */
export async function startLoopbackMcpServer(
  offers: LoopbackMcpOffers = {},
): Promise<LoopbackMcpServer> {
  let connects = 0;
  let discovers = 0;
  let toolLists = 0;
  let unavailable = offers.unavailable ?? 0;
  const projectHeaders: (string | null)[] = [];
  const accepted: number[] = [];
  const toolsCalled: string[] = [];
  let refusals = offers.refusesCalls?.times ?? Infinity;
  const tasks = new LoopbackTasks(offers.tasks);
  const factory = () => offeredServer(offers, tasks);
  const serve =
    offers.era === 'legacy'
      ? legacyStatelessFallback(factory)
      : createMcpHandler(factory).fetch;
  const http = createServer((request, response) => {
    if (
      offers.key !== undefined &&
      request.headers.authorization !== `Bearer ${offers.key}`
    ) {
      response.writeHead(401).end();
      return;
    }
    if (unavailable > 0) {
      unavailable -= 1;
      request.resume();
      response.writeHead(503).end();
      return;
    }
    if (offers.noKeepAlive === true) {
      response.setHeader('connection', 'close');
    }
    void bodyOf(request)
      .then((body) => {
        if (methodOf(body) === 'server/discover') {
          discovers += 1;
        }
        if (methodOf(body) === 'tools/list') {
          toolLists += 1;
        }
        if (methodOf(body) === 'tools/call') {
          toolsCalled.push(String(toolOf(body)));
          const header = request.headers['mcp-param-project'];
          projectHeaders.push(typeof header === 'string' ? header : null);
        }
        if (
          methodOf(body) === 'initialize' ||
          methodOf(body) === 'server/discover'
        ) {
          connects += 1;
          if (connects === offers.holds?.connect) {
            return offers.holds.until.then(() => body);
          }
        }
        const held = offers.holdsMethod;
        return Promise.resolve(
          held !== undefined && methodOf(body) === held.method
            ? held.until
            : offers.hold,
        )
          .then(() => later(offers.delayMs ?? 0))
          .then(() => body);
      })
      .then(async (body) => {
        if (offers.drops !== undefined && methodOf(body) === offers.drops) {
          request.socket.destroy();
          return;
        }
        const refusal = offers.refusesCalls;
        if (
          refusal !== undefined &&
          refusals > 0 &&
          methodOf(body) === (refusal.method ?? 'tools/call') &&
          (refusal.tool === undefined || refusal.tool === toolOf(body))
        ) {
          refusals -= 1;
          const {
            status,
            contentType,
            wwwAuthenticate,
            retryAfter,
            body: said,
          } = refusal;
          response.writeHead(status, {
            ...(contentType === undefined
              ? {}
              : { 'content-type': contentType }),
            ...(wwwAuthenticate === undefined
              ? {}
              : { 'www-authenticate': wwwAuthenticate }),
            ...(retryAfter === undefined ? {} : { 'retry-after': retryAfter }),
          });
          response.end(said ?? '{"error":"refused"}');
          return;
        }
        const limit = offers.callLimit;
        if (limit !== undefined && methodOf(body) === 'tools/call') {
          const now = Date.now();
          while (accepted.length > 0 && now - accepted[0]! >= limit.windowMs) {
            accepted.shift();
          }
          if (accepted.length >= limit.calls) {
            response.writeHead(429).end('Burst rate limit exceeded.');
            return;
          }
          accepted.push(now);
        }
        const answer = await serve(webRequest(request, body), {
          parsedBody: body,
        });
        response.writeHead(answer.status, Object.fromEntries(answer.headers));
        response.end(Buffer.from(await answer.arrayBuffer()));
      })
      .catch(() => {
        if (!response.headersSent) {
          response.writeHead(400);
        }
        response.end();
      });
  });
  await new Promise<void>((resolve) => {
    http.listen(offers.port ?? 0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    connects: () => connects,
    discovers: () => discovers,
    toolLists: () => toolLists,
    taskRequests: () => tasks.requests(),
    projectHeaders: () => [...projectHeaders],
    toolCalls: () => toolsCalled.length,
    toolsCalled: () => [...toolsCalled],
    close: () =>
      new Promise<void>((resolve) => {
        tasks.stop();
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}

/**
 * An SSE-only MCP server on 127.0.0.1, the older transport: GET /sse opens the
 * stream and names where to POST, and every other request, a Streamable HTTP
 * one included, answers 404.
 */
export async function startLoopbackSseMcpServer(
  offers: LoopbackMcpOffers = {},
): Promise<LoopbackMcpServer> {
  const streams = new Map<string, SSEServerTransport>();
  let opened = 0;
  const http = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method === 'GET' && url.pathname === '/sse') {
      opened += 1;
      const mcp = offeredServer(offers, new LoopbackTasks(undefined));
      const transport = new SSEServerTransport('/messages', response);
      streams.set(transport.sessionId, transport);
      response.on('close', () => {
        streams.delete(transport.sessionId);
        void mcp.close();
      });
      void mcp.connect(transport);
      return;
    }
    const stream =
      request.method === 'POST' && url.pathname === '/messages'
        ? streams.get(url.searchParams.get('sessionId') ?? '')
        : undefined;
    if (stream === undefined) {
      response.writeHead(404).end();
      return;
    }
    void stream.handlePostMessage(request, response);
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/sse`,
    connects: () => opened,
    discovers: () => 0,
    toolLists: () => 0,
    taskRequests: () => [],
    projectHeaders: () => [],
    toolCalls: () => 0,
    toolsCalled: () => [],
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  if (request.method !== 'POST') {
    return undefined;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function methodOf(body: unknown): unknown {
  return typeof body === 'object' && body !== null
    ? (body as { method?: unknown }).method
    : undefined;
}

function toolOf(body: unknown): unknown {
  return (body as { params?: { name?: unknown } }).params?.name;
}

function webRequest(request: IncomingMessage, body: unknown): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (typeof value === 'string' && name !== 'content-length') {
      headers.set(name, value);
    }
  }
  return new Request(`http://127.0.0.1${request.url ?? '/'}`, {
    method: request.method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export interface SilentServer {
  url: string;
  /** The requests it took, by method: `POST`, `GET`. */
  requests(): string[];
  close(): Promise<void>;
}

/** An HTTP server on 127.0.0.1 that takes every request and never answers one. */
export async function startSilentServer(): Promise<SilentServer> {
  const seen: string[] = [];
  const http = createServer((request) => {
    seen.push(request.method ?? '');
    request.resume();
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    requests: () => [...seen],
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}

function later(ms: number): Promise<void> {
  return ms <= 0
    ? Promise.resolve()
    : new Promise((resolve) => {
        setTimeout(resolve, ms);
      });
}

/** A loopback port nothing listens on: bound, read and released. */
export async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => {
    probe.listen(0, '127.0.0.1', resolve);
  });
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => {
    probe.close(() => resolve());
  });
  return port;
}

const TASKS_EXTENSION = 'io.modelcontextprotocol/tasks';

interface LoopbackTask {
  taskId: string;
  tool: string;
  polls: number;
  status: string;
  createdAt: string;
}

/** The McpTasks a loopback server hands out, ended on the poll its offers name. */
class LoopbackTasks {
  private readonly byId = new Map<string, LoopbackTask>();
  private readonly seen: string[] = [];

  constructor(private readonly offers: LoopbackMcpTasks | undefined) {}

  get on(): boolean {
    return this.offers !== undefined;
  }

  create(tool: string): Record<string, unknown> {
    const task: LoopbackTask = {
      taskId: `task-${this.byId.size + 1}`,
      tool,
      polls: 0,
      status: 'working',
      createdAt: new Date().toISOString(),
    };
    this.byId.set(task.taskId, task);
    if (this.offers?.malformed === true) {
      const { taskId: _taskId, ...rest } = this.view(task);
      return { resultType: 'task', ...rest };
    }
    return { resultType: 'task', ...this.view(task) };
  }

  get(taskId: string): Record<string, unknown> {
    this.seen.push(`tasks/get ${taskId}`);
    const task = this.byId.get(taskId);
    if (task === undefined) {
      throw Object.assign(new Error('Task not found'), { code: -32602 });
    }
    task.polls += 1;
    if (task.polls === this.offers?.failsAtPoll) {
      throw Object.assign(new Error('task store unavailable'), {
        code: -32603,
      });
    }
    if (
      task.status === 'working' &&
      task.polls >= (this.offers?.endsAtPoll ?? 1)
    ) {
      task.status = this.offers?.end ?? 'completed';
    }
    return { resultType: 'complete', ...this.view(task) };
  }

  cancel(taskId: string): Record<string, unknown> {
    this.seen.push(`tasks/cancel ${taskId}`);
    const task = this.byId.get(taskId);
    if (task !== undefined && task.status !== 'completed') {
      task.status = 'cancelled';
    }
    return { resultType: 'complete' };
  }

  requests(): string[] {
    return [...this.seen];
  }

  stop(): void {
    this.byId.clear();
  }

  private view(task: LoopbackTask): Record<string, unknown> {
    const base: Record<string, unknown> = {
      taskId: task.taskId,
      status: task.status,
      createdAt: task.createdAt,
      lastUpdatedAt: new Date().toISOString(),
      ttlMs: null,
      pollIntervalMs: this.offers?.pollIntervalMs ?? 10,
    };
    if (task.status === 'completed') {
      base.result = {
        content: [{ type: 'text', text: `${task.tool} via task` }],
        ...(this.offers?.structured === undefined
          ? {}
          : { structuredContent: this.offers.structured }),
      };
    }
    if (task.status === 'failed') {
      base.error = { code: -32000, message: `${task.tool} broke` };
    }
    if (task.status === 'input_required') {
      base.statusMessage = 'which project?';
    }
    return base;
  }
}

function tasksExtension(tasks: LoopbackTasks): ServerExtension {
  const params = z.looseObject({ taskId: z.string() });
  return {
    id: TASKS_EXTENSION,
    setup(ctx) {
      ctx.setRequestHandler('tasks/get', { params }, async ({ taskId }) =>
        tasks.get(taskId),
      );
      ctx.setRequestHandler('tasks/cancel', { params }, async ({ taskId }) =>
        tasks.cancel(taskId),
      );
    },
  };
}

function offeredServer(
  offers: LoopbackMcpOffers,
  tasks: LoopbackTasks,
): McpServer {
  const mcp = new McpServer(
    { name: 'loopback', version: '1.0.0' },
    {
      ...(tasks.on ? { extensions: [tasksExtension(tasks)] } : {}),
      ...(offers.toolsTtlMs === undefined
        ? {}
        : { cacheHints: { 'tools/list': { ttlMs: offers.toolsTtlMs } } }),
    },
  );
  const answer = (name: string, envelope: unknown) => {
    const capabilities = envelope as
      | Record<string, { extensions?: Record<string, unknown> } | undefined>
      | undefined;
    const declared =
      capabilities?.[CLIENT_CAPABILITIES_META_KEY]?.extensions?.[
        TASKS_EXTENSION
      ] !== undefined;
    if (tasks.on && declared) {
      // The SDK's server holds every answer to the output schema, a task included.
      const placeholder =
        offers.countOutput === true ? { structuredContent: { count: 0 } } : {};
      return { ...tasks.create(name), ...placeholder } as never;
    }
    return { content: [{ type: 'text' as const, text: name }] };
  };
  for (const name of offers.tools ?? []) {
    const config = {
      description: `${name} tool`,
      ...(offers.readOnlyTools?.includes(name) === true
        ? { annotations: { readOnlyHint: true } }
        : {}),
      ...(offers.countOutput === true
        ? { outputSchema: z.object({ count: z.number() }) }
        : {}),
    };
    if (offers.projectHeader === true) {
      mcp.registerTool(
        name,
        {
          ...config,
          inputSchema: z.object({
            project: z.string().optional().meta({ 'x-mcp-header': 'Project' }),
          }),
        },
        (_args, ctx) => answer(name, ctx.mcpReq.envelope),
      );
    } else {
      mcp.registerTool(name, config, (ctx) =>
        answer(name, ctx.mcpReq.envelope),
      );
    }
  }
  for (const [name, { input, answer: dataOf, writes }] of Object.entries(
    offers.answers ?? {},
  )) {
    mcp.registerTool(
      name,
      {
        description: `${name} tool`,
        inputSchema: input,
        annotations:
          writes === 'destructive'
            ? { destructiveHint: true }
            : { readOnlyHint: writes !== true },
      },
      async (args) => {
        const data = await dataOf(args);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(data) }],
          ...(offers.textAnswers === true || Array.isArray(data)
            ? {}
            : { structuredContent: data as Record<string, unknown> }),
        };
      },
    );
  }
  for (const name of offers.errorTools ?? []) {
    mcp.registerTool(name, { description: `${name} tool` }, () => ({
      content: [{ type: 'text' as const, text: name }],
      isError: true,
    }));
  }
  for (const name of offers.prompts ?? []) {
    mcp.registerPrompt(name, {}, () => ({ messages: [] }));
  }
  return mcp;
}
