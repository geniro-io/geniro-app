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

/** The MCP Tasks extension (2026-07-28): a server may answer `tools/call` with a task to poll. */
export const MCP_TASKS_EXTENSION = 'io.modelcontextprotocol/tasks';

/** Declares Tasks support and lets `tools/call` receive a `resultType: "task"` answer. */
export const mcpTasksExtension: ClientExtension = {
  id: MCP_TASKS_EXTENSION,
  setup(ctx) {
    ctx.acceptResultType('tools/call', 'task');
  },
};

const POLL_FLOOR_MS = 250;
const POLL_CEILING_MS = 30_000;
const POLL_DEFAULT_MS = 1_000;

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
  /** How long the whole call may take, a followed task included; none means until `signal`. */
  timeout?: number;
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
    // The SDK words a caller's abort as a timeout; a given-up call says
    // nothing about whether the server can be reached.
    if (options.signal?.aborted === true) {
      throw new DOMException(`${call.name} was cancelled`, 'AbortError');
    }
    throw err;
  }
}

async function callFollowingTasks(
  client: Client,
  call: RegistryToolCall,
  { signal, timeout }: RegistryToolCallOptions,
): Promise<CallToolResult> {
  if (!offersMcpTasks(client)) {
    return client.callTool(call, {
      ...(signal === undefined ? {} : { signal }),
      ...(timeout === undefined ? {} : { timeout }),
      resetTimeoutOnProgress: true,
    });
  }
  const deadline = timeout === undefined ? undefined : Date.now() + timeout;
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
    return toolResult(answer);
  }
  return followMcpTask(
    client,
    call.name,
    McpTaskSchema.parse(answer),
    signal,
    deadline,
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
  deadline: number | undefined,
): Promise<CallToolResult> {
  let task = created;
  for (;;) {
    switch (task.status) {
      case 'completed':
        return toolResult(task.result);
      case 'failed':
        throw new ProtocolError(
          task.error?.code ?? ProtocolErrorCode.InternalError,
          task.error?.message ?? task.statusMessage ?? `${tool} failed`,
          task.error?.data,
        );
      case 'cancelled':
        return failure(`${tool} was cancelled by the server${reason(task)}`);
      case 'input_required':
        cancelMcpTask(client, task.taskId);
        return failure(
          `${tool} asked for input Geniro cannot give yet, so it was cancelled${reason(task)}`,
        );
    }
    const wait = mcpTaskPollInterval(task.pollIntervalMs);
    if (deadline !== undefined && Date.now() + wait > deadline) {
      cancelMcpTask(client, task.taskId);
      throw new SdkError(
        SdkErrorCode.RequestTimeout,
        `${tool} did not finish in time`,
      );
    }
    try {
      await pause(wait, signal);
      task = await client.request(
        { method: 'tasks/get', params: { taskId: task.taskId } },
        McpTaskSchema,
        signal === undefined ? {} : { signal },
      );
    } catch (err) {
      cancelMcpTask(client, task.taskId);
      throw err;
    }
  }
}

function cancelMcpTask(client: Client, taskId: string): void {
  client
    .request({ method: 'tasks/cancel', params: { taskId } }, z.looseObject({}))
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

function toolResult(raw: unknown): CallToolResult {
  const { resultType: _resultType, ...rest } = CallToolResultSchema.parse(
    raw,
  ) as CallToolResult & {
    resultType?: string;
  };
  return rest;
}

function failure(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

function reason(task: McpTask): string {
  return task.statusMessage === undefined ? '' : `: ${task.statusMessage}`;
}
