import {
  type CallToolResult,
  type Client,
  type ClientExtension,
  fromJsonSchema,
  ProtocolError,
  ProtocolErrorCode,
  SdkError,
  SdkErrorCode,
  type Tool,
} from '@modelcontextprotocol/client';
import { CallToolResultSchema } from '@modelcontextprotocol/core';
import * as z from 'zod';

import {
  answeredError,
  authRefusal,
  neverSent,
  RateLimitedError,
  RequestRefusedError,
} from './connection-problem';
import { mcpParamHeaders } from './mcp-param-headers';

/** The MCP Tasks extension (2026-07-28): a server may answer `tools/call` with a task to poll. */
export const MCP_TASKS_EXTENSION = 'io.modelcontextprotocol/tasks';

/** Declares Tasks support and lets `tools/call` receive a `resultType: "task"` answer. */
export const mcpTasksExtension: ClientExtension = {
  id: MCP_TASKS_EXTENSION,
  setup(ctx) {
    ctx.acceptResultType('tools/call', 'task');
  },
};

/** How long a task is followed when the call names no deadline of its own. */
export const MCP_TASK_FOLLOW_LIMIT_MS = 24 * 60 * 60 * 1000;

const POLL_FLOOR_MS = 250;
const POLL_CEILING_MS = 30_000;
const POLL_DEFAULT_MS = 1_000;
const CANCEL_WAIT_MS = 5_000;

const McpTaskSchema = z.looseObject({
  taskId: z.string(),
  status: z.string(),
  statusMessage: z.string().optional(),
  pollIntervalMs: z.number().optional(),
  result: z.unknown().optional(),
  error: z
    .looseObject({
      code: z.number(),
      message: z.string(),
      data: z.unknown().optional(),
    })
    .optional(),
});
type McpTask = z.infer<typeof McpTaskSchema>;

/** Either answer `tools/call` may get once the extension is declared; each is read in full below. */
const ToolCallAnswerSchema = z.looseObject({
  resultType: z.string().optional(),
});

/** The McpTasks each client is following, so a client closed under them cancels them first. */
const openTasks = new WeakMap<Client, Set<string>>();

export interface RegistryToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface RegistryToolCallOptions {
  signal?: AbortSignal;
  /** How long the whole call may take, a followed task included; a task is followed for at most `MCP_TASK_FOLLOW_LIMIT_MS` without one. */
  timeout?: number;
  /** The request is about to be written to the server: until then the call has not gone out. */
  onSend?: () => void;
  /** The server took the call as a task: it is under way there, whatever a later request about it comes to. */
  onAccepted?: () => void;
  /** The call is ending without the server's word on it: what it asked for may still happen or have happened. */
  onUnsettled?: () => void;
}

/**
 * One `tools/call` to a registry server, answered as an ordinary
 * CallToolResult even when the server runs it as an McpTask: the task is
 * polled with `tasks/get` until it ends, and cancelled with `tasks/cancel`
 * when the caller gives up. A server that does not declare the extension is
 * called exactly as a plain `callTool`.
 */
export async function callRegistryTool(
  client: Client,
  call: RegistryToolCall,
  options: RegistryToolCallOptions = {},
): Promise<CallToolResult> {
  let sent = false;
  const onSend = (): void => {
    options.signal?.throwIfAborted();
    sent = true;
    options.onSend?.();
  };
  try {
    return await callFollowingTasks(client, call, options, onSend);
  } catch (err) {
    if (sent && !refusedByServer(err) && !neverSent(err)) {
      options.onUnsettled?.();
    }
    // The SDK words a caller's abort as a timeout; a given-up call says
    // nothing about whether the server can be reached.
    if (options.signal?.aborted === true) {
      throw new DOMException(`${call.name} was cancelled`, 'AbortError');
    }
    throw sent && authRefusal(err) === 403 ? new RequestRefusedError() : err;
  }
}

/** What the SDK throws once the server has run the tool: its own check of the answer. */
const REJECTED_ANSWER =
  /has an output schema but did not return structured content|^Structured content does not match|^Failed to validate structured content/;

/** A 429 is no such refusal: a service behind the server may have sent it after part of the work was done. */
function refusedByServer(error: unknown): boolean {
  if (authRefusal(error) !== null) {
    return true;
  }
  const answer = answeredError(error) ?? error;
  return (
    answer instanceof ProtocolError &&
    !(answer instanceof RateLimitedError) &&
    !REJECTED_ANSWER.test(answer.message)
  );
}

async function callFollowingTasks(
  client: Client,
  call: RegistryToolCall,
  { signal, timeout, onAccepted, onUnsettled }: RegistryToolCallOptions,
  onSend: () => void,
): Promise<CallToolResult> {
  if (!offersMcpTasks(client)) {
    onSend();
    return client.callTool(call, {
      ...(signal === undefined ? {} : { signal }),
      ...(timeout === undefined ? {} : { timeout }),
      resetTimeoutOnProgress: true,
    });
  }
  const deadline = Date.now() + (timeout ?? MCP_TASK_FOLLOW_LIMIT_MS);
  const tool = await listedTool(client, call.name);
  const headers = mcpParamHeaders(tool, call.arguments);
  onSend();
  const answer = await client.request(
    {
      method: 'tools/call',
      params: { name: call.name, arguments: call.arguments },
    },
    ToolCallAnswerSchema,
    {
      ...(signal === undefined ? {} : { signal }),
      ...(timeout === undefined ? {} : { timeout }),
      resetTimeoutOnProgress: true,
      ...(Object.keys(headers).length === 0 ? {} : { headers }),
    },
  );
  const isTask = resultTypeOf(answer) === 'task';
  if (isTask) {
    onAccepted?.();
  }
  const result = isTask
    ? await followMcpTask(
        client,
        call.name,
        readAnswer(McpTaskSchema, answer, 'tools/call'),
        signal,
        deadline,
        onUnsettled,
      )
    : toolResult(answer, 'tools/call');
  return checkedOutput(call.name, tool, result);
}

/** The tool as the server lists it; the SDK serves a list it already holds. */
async function listedTool(
  client: Client,
  name: string,
): Promise<Tool | undefined> {
  const { tools } = await client.listTools();
  return tools.find((tool) => tool.name === name);
}

function resultTypeOf(answer: unknown): unknown {
  return typeof answer === 'object' && answer !== null && 'resultType' in answer
    ? answer.resultType
    : undefined;
}

/** The output check `callTool` makes, which a call through `request()` skips. */
async function checkedOutput(
  name: string,
  tool: Tool | undefined,
  result: CallToolResult,
): Promise<CallToolResult> {
  if (tool?.outputSchema === undefined || result.isError === true) {
    return result;
  }
  if (result.structuredContent === undefined) {
    throw new ProtocolError(
      ProtocolErrorCode.InvalidRequest,
      `Tool ${name} has an output schema but did not return structured content`,
    );
  }
  const checked = await fromJsonSchema(tool.outputSchema)['~standard'].validate(
    result.structuredContent,
  );
  if (checked.issues !== undefined) {
    throw new ProtocolError(
      ProtocolErrorCode.InvalidParams,
      `Structured content does not match the tool's output schema: ${checked.issues.map((issue) => issue.message).join('; ')}`,
    );
  }
  return result;
}

/** Cancels every McpTask this client still follows; for a client about to be closed. */
export async function cancelOpenMcpTasks(client: Client): Promise<void> {
  const taskIds = [...(openTasks.get(client) ?? [])];
  openTasks.delete(client);
  await Promise.all(taskIds.map((taskId) => cancelMcpTask(client, taskId)));
}

export function offersMcpTasks(client: Client): boolean {
  return (
    client.getProtocolEra() === 'modern' &&
    client.getServerCapabilities()?.extensions?.[MCP_TASKS_EXTENSION] !==
      undefined
  );
}

async function followMcpTask(
  client: Client,
  tool: string,
  created: McpTask,
  signal: AbortSignal | undefined,
  deadline: number,
  onUnsettled: (() => void) | undefined,
): Promise<CallToolResult> {
  const open = openTasks.get(client) ?? new Set<string>();
  openTasks.set(client, open);
  open.add(created.taskId);
  try {
    return await pollMcpTask(
      client,
      tool,
      created,
      signal,
      deadline,
      onUnsettled,
    );
  } finally {
    open.delete(created.taskId);
  }
}

async function pollMcpTask(
  client: Client,
  tool: string,
  created: McpTask,
  signal: AbortSignal | undefined,
  deadline: number,
  onUnsettled: (() => void) | undefined,
): Promise<CallToolResult> {
  let task = created;
  for (;;) {
    switch (task.status) {
      case 'completed':
        return toolResult(task.result, 'tasks/get');
      case 'failed':
        throw new ProtocolError(
          task.error?.code ?? ProtocolErrorCode.InternalError,
          task.error?.message ?? task.statusMessage ?? `${tool} failed`,
          task.error?.data,
        );
      case 'cancelled':
        onUnsettled?.();
        return failure(`${tool} was cancelled by the server${reason(task)}`);
      case 'input_required':
        onUnsettled?.();
        await cancelMcpTask(client, task.taskId);
        return failure(
          `${tool} asked for input Geniro cannot give yet, so it was cancelled${reason(task)}`,
        );
    }
    const wait = mcpTaskPollInterval(task.pollIntervalMs);
    if (Date.now() + wait > deadline) {
      onUnsettled?.();
      await cancelMcpTask(client, task.taskId);
      return failure(`${tool} did not finish in time, so it was cancelled`);
    }
    try {
      await pause(wait, signal);
      task = await client.request(
        { method: 'tasks/get', params: { taskId: task.taskId } },
        McpTaskSchema,
        signal === undefined ? {} : { signal },
      );
    } catch (err) {
      onUnsettled?.();
      void cancelMcpTask(client, task.taskId);
      throw err;
    }
  }
}

/** Asks the server to stop a task; never fails, since the call ends either way. */
async function cancelMcpTask(client: Client, taskId: string): Promise<void> {
  await client
    .request(
      { method: 'tasks/cancel', params: { taskId } },
      z.looseObject({}),
      {
        timeout: CANCEL_WAIT_MS,
      },
    )
    .catch(() => {});
}

/** The wait before the next `tasks/get`: the task's own interval, held to a sane range. */
export function mcpTaskPollInterval(requested: number | undefined): number {
  if (requested === undefined || !Number.isFinite(requested)) {
    return POLL_DEFAULT_MS;
  }
  return Math.min(POLL_CEILING_MS, Math.max(POLL_FLOOR_MS, requested));
}

/** A wait the signal cuts short, rejecting with its reason. */
export function pause(
  ms: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(signal.reason);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function toolResult(raw: unknown, method: string): CallToolResult {
  const { resultType: _resultType, ...rest } = readAnswer(
    CallToolResultSchema,
    raw,
    method,
  ) as CallToolResult & {
    resultType?: string;
  };
  return rest;
}

/** A server answer in the shape it must have; any other is the SDK's own invalid-result error. */
function readAnswer<T>(schema: z.ZodType<T>, raw: unknown, method: string): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new SdkError(
      SdkErrorCode.InvalidResult,
      `Invalid result for ${method}: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

function reason(task: McpTask): string {
  return task.statusMessage === undefined ? '' : `: ${task.statusMessage}`;
}
