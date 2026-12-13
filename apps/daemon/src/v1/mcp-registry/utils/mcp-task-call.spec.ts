import {
  Client,
  ProtocolError,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../__tests__/loopback-mcp-server';
import { skewedClock } from '../__tests__/skewed-clock';
import {
  callRegistryTool,
  cancelOpenMcpTasks,
  MCP_TASK_FOLLOW_LIMIT_MS,
  mcpTaskPollInterval,
  mcpTasksExtension,
} from './mcp-task-call';

const servers: LoopbackMcpServer[] = [];
const clients: Client[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

async function reach(
  offers: LoopbackMcpOffers,
): Promise<{ client: Client; server: LoopbackMcpServer }> {
  const server = await startLoopbackMcpServer({ tools: ['report'], ...offers });
  servers.push(server);
  const client = new Client(
    { name: 'geniro', version: 'test' },
    { extensions: [mcpTasksExtension], versionNegotiation: { mode: 'auto' } },
  );
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(server.url)));
  return { client, server };
}

const call = { name: 'report', arguments: {} };

describe('mcpTaskPollInterval', () => {
  it.each([
    ['the interval the task asks for', 400, 400],
    ['a second when the task names none', undefined, 1_000],
    ['a quarter second at least', 0, 250],
    ['half a minute at most', 1e9, 30_000],
    ['a second for a value that is no number', Number.NaN, 1_000],
  ])('waits %s', (_label, requested, wait) => {
    expect(mcpTaskPollInterval(requested)).toBe(wait);
  });
});

describe('callRegistryTool', () => {
  it('calls a server that runs no McpTasks exactly as a plain call', async () => {
    const { client, server } = await reach({});

    expect(await callRegistryTool(client, call)).toMatchObject({
      content: [{ type: 'text', text: 'report' }],
    });
    expect(server.taskRequests()).toEqual([]);
  });

  it('calls a 2025 server as a plain call', async () => {
    const { client } = await reach({ era: 'legacy', tasks: {} });

    expect(client.getProtocolEra()).toBe('legacy');
    expect(await callRegistryTool(client, call)).toMatchObject({
      content: [{ type: 'text', text: 'report' }],
    });
  });

  it('polls an McpTask until it completes and answers with its result', async () => {
    const { client, server } = await reach({ tasks: { endsAtPoll: 2 } });

    expect(await callRegistryTool(client, call)).toEqual({
      content: [{ type: 'text', text: 'report via task' }],
    });
    expect(server.taskRequests()).toEqual([
      'tasks/get task-1',
      'tasks/get task-1',
    ]);
  });

  it('waits the interval the task asks for between polls', async () => {
    const { client } = await reach({
      tasks: { endsAtPoll: 2, pollIntervalMs: 400 },
    });
    const started = Date.now();

    await callRegistryTool(client, call);

    expect(Date.now() - started).toBeGreaterThanOrEqual(800);
  });

  it("answers a failed task with the server's own error", async () => {
    const { client } = await reach({ tasks: { end: 'failed' } });

    const failure = callRegistryTool(client, call);

    await expect(failure).rejects.toBeInstanceOf(ProtocolError);
    await expect(failure).rejects.toMatchObject({
      code: -32000,
      message: 'report broke',
    });
  });

  it('cancels the task when a poll fails, so it does not run on unread', async () => {
    const { client, server } = await reach({ tasks: { failsAtPoll: 1 } });

    await expect(callRegistryTool(client, call)).rejects.toThrow(
      'task store unavailable',
    );
    await expect
      .poll(() => server.taskRequests())
      .toEqual(['tasks/get task-1', 'tasks/cancel task-1']);
  });

  it('answers a task the server cancelled as a failed call that says so', async () => {
    const { client } = await reach({ tasks: { end: 'cancelled' } });

    expect(await callRegistryTool(client, call)).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'report was cancelled by the server' }],
    });
  });

  it('cancels a task that asks for input, which Geniro cannot give yet', async () => {
    const { client, server } = await reach({
      tasks: { end: 'input_required' },
    });

    expect(await callRegistryTool(client, call)).toEqual({
      isError: true,
      content: [
        {
          type: 'text',
          text: 'report asked for input Geniro cannot give yet, so it was cancelled: which project?',
        },
      ],
    });
    await expect
      .poll(() => server.taskRequests())
      .toContain('tasks/cancel task-1');
  });

  it('cancels the task when the caller gives the call up, and says it was cancelled', async () => {
    const { client, server } = await reach({
      tasks: { endsAtPoll: 1_000, pollIntervalMs: 250 },
    });
    const abort = new AbortController();

    const call$ = callRegistryTool(client, call, { signal: abort.signal });
    await expect.poll(() => server.taskRequests().length).toBeGreaterThan(0);
    abort.abort();

    await expect(call$).rejects.toMatchObject({ name: 'AbortError' });
    await expect
      .poll(() => server.taskRequests())
      .toContain('tasks/cancel task-1');
  });

  it('cancels the task and answers a failed call once the call has run out of time', async () => {
    const { client, server } = await reach({
      tasks: { endsAtPoll: 1_000, pollIntervalMs: 250 },
    });

    let unsettled = false;

    expect(
      await callRegistryTool(client, call, {
        timeout: 1_500,
        onUnsettled: () => {
          unsettled = true;
        },
      }),
    ).toEqual({
      isError: true,
      content: [
        {
          type: 'text',
          text: 'report did not finish in time, so it was cancelled',
        },
      ],
    });
    expect(unsettled).toBe(true);
    await expect
      .poll(() => server.taskRequests())
      .toContain('tasks/cancel task-1');
  });

  it('follows a task for at most a day when the call names no deadline', async () => {
    const { client, server } = await reach({
      tasks: { endsAtPoll: 1_000, pollIntervalMs: 250 },
    });
    const clock = skewedClock();

    const call$ = callRegistryTool(client, call);
    await expect.poll(() => server.taskRequests().length).toBeGreaterThan(0);
    clock.by(MCP_TASK_FOLLOW_LIMIT_MS);

    expect(await call$).toMatchObject({ isError: true });
    expect(server.taskRequests()).toContain('tasks/cancel task-1');
  });

  it('mirrors a header-marked argument into its header on a call the server may run as a task', async () => {
    const { client, server } = await reach({
      projectHeader: true,
      tasks: {},
    });

    await callRegistryTool(client, {
      name: 'report',
      arguments: { project: 'Café' },
    });
    await callRegistryTool(client, call);

    expect(server.projectHeaders()).toEqual([
      `=?base64?${Buffer.from('Café').toString('base64')}?=`,
      null,
    ]);
  });

  it("holds a task's result to the tool's output schema", async () => {
    const valid = await reach({
      countOutput: true,
      tasks: { structured: { count: 3 } },
    });
    const invalid = await reach({
      countOutput: true,
      tasks: { structured: { count: 'three' } },
    });
    const missing = await reach({ countOutput: true, tasks: {} });

    expect(await callRegistryTool(valid.client, call)).toMatchObject({
      structuredContent: { count: 3 },
    });
    await expect(callRegistryTool(invalid.client, call)).rejects.toThrow(
      "Structured content does not match the tool's output schema",
    );
    await expect(callRegistryTool(missing.client, call)).rejects.toThrow(
      'Tool report has an output schema but did not return structured content',
    );
  });

  it('cancels the tasks a client still follows when it is about to close', async () => {
    const { client, server } = await reach({
      tasks: { endsAtPoll: 1_000, pollIntervalMs: 250 },
    });
    const call$ = callRegistryTool(client, call).catch(() => undefined);
    await expect.poll(() => server.taskRequests().length).toBeGreaterThan(0);

    await cancelOpenMcpTasks(client);
    await client.close();
    await call$;

    expect(server.taskRequests()).toContain('tasks/cancel task-1');
  });

  it.each([
    ['settled when the tool list cannot be read', 'tools/list', [], 0],
    ['unsettled when the call gets no answer', 'tools/call', [null], 1],
  ] as const)('leaves a call %s', async (_label, drops, sent, unsettled) => {
    const { client, server } = await reach({ tasks: {}, drops });
    const onUnsettled = vi.fn();

    await expect(
      callRegistryTool(client, call, { onUnsettled }),
    ).rejects.toThrow();

    expect(server.projectHeaders()).toEqual(sent);
    expect(onUnsettled).toHaveBeenCalledTimes(unsettled);
  });

  it.each([
    ['a plain', {}],
    ['a task-running', { tasks: {} }],
  ])(
    'leaves a call given up before it is sent to %s server settled',
    async (_label, offers) => {
      const { client, server } = await reach(offers);
      const onUnsettled = vi.fn();

      await expect(
        callRegistryTool(client, call, {
          signal: AbortSignal.abort(),
          onUnsettled,
        }),
      ).rejects.toMatchObject({ name: 'AbortError' });

      expect(server.projectHeaders()).toEqual([]);
      expect(onUnsettled).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['a plain', {}],
    ['a task-running', { tasks: {} }],
  ])(
    'leaves a call %s server refused to authorize settled',
    async (_label, offers) => {
      const { client } = await reach({
        ...offers,
        refusesCalls: { status: 401 },
      });
      const onSend = vi.fn();
      const onUnsettled = vi.fn();

      await expect(
        callRegistryTool(client, call, { onSend, onUnsettled }),
      ).rejects.toThrow();

      expect(onSend).toHaveBeenCalledTimes(1);
      expect(onUnsettled).not.toHaveBeenCalled();
    },
  );

  it('leaves a call refused a connection as it is sent settled', async () => {
    const { client, server } = await reach({ noKeepAlive: true });
    await server.close();
    const onSend = vi.fn();
    const onUnsettled = vi.fn();

    await expect(
      callRegistryTool(client, call, { onSend, onUnsettled }),
    ).rejects.toThrow();

    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onUnsettled).not.toHaveBeenCalled();
  });

  it('reports a task answer it cannot read as an invalid result', async () => {
    const { client } = await reach({ tasks: { malformed: true } });

    await expect(callRegistryTool(client, call)).rejects.toMatchObject({
      code: 'INVALID_RESULT',
    });
  });
});
