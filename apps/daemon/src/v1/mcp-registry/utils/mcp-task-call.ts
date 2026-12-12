import {
  type CallToolResult,
  type Client,
  type ClientExtension,
  ProtocolError,
  ProtocolErrorCode,
  SdkError,
  SdkErrorCode,
} from '@modelcontextprotocol/client';
import { CallToolResultSchema } from '@modelcontextprotocol/core';
import * as z from 'zod';

import { answeredError } from './connection-problem';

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

const ToolCallAnswerSchema = z.looseObject({
  resultType: z.string().optional(),
});

export interface RegistryToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface RegistryToolCallOptions {
  signal?: AbortSignal;
  /** How long the whole call may take, a followed task included; a task is followed for at most `MCP_TASK_FOLLOW_LIMIT_MS` without one. */
  timeout?: number;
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
  try {
    return await callFollowingTasks(client, call, options);
  } catch (err) {
    if (!refusedByServer(err)) {
      options.onUnsettled?.();
    }
    // The SDK words a caller's abort as a timeout; a given-up call says
    // nothing about whether the server can be reached.
    if (options.signal?.aborted === true) {
      throw new DOMException(`${call.name} was cancelled`, 'AbortError');
    }
    throw err;
  }
}

/** What the SDK throws once the server has run the tool: its own check of the answer. */
const REJECTED_ANSWER =
  /has an output schema but did not return structured content|^Structured content does not match|^Failed to validate structured content/;

function refusedByServer(error: unknown): boolean {
  const answer = answeredError(error) ?? error;
  return (
    answer instanceof ProtocolError && !REJECTED_ANSWER.test(answer.message)
  );
}

async function callFollowingTasks(
  client: Client,
  call: RegistryToolCall,
  { signal, timeout, onUnsettled }: RegistryToolCallOptions,
): Promise<CallToolResult> {
  if (!offersMcpTasks(client)) {
    return client.callTool(call, {
      ...(signal === undefined ? {} : { signal }),
      ...(timeout === undefined ? {} : { timeout }),
      resetTimeoutOnProgress: true,
    });
  }
  const deadline = Date.now() + (timeout ?? MCP_TASK_FOLLOW_LIMIT_MS);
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
    },
  );
  if (answer.resultType !== 'task') {
    return toolResult(answer, 'tools/call');
  }
  return followMcpTask(
    client,
    call.name,
    readAnswer(McpTaskSchema, answer, 'tools/call'),
    signal,
    deadline,
    onUnsettled,
  );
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

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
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
