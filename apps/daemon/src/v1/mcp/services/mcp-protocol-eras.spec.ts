import {
  Client,
  StreamableHTTPClientTransport,
  type VersionNegotiationMode,
} from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import type { AgentTurnHandle } from '../../agents/adapters/adapter.types';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { HostCallWaits } from '../../agents/services/host-call-waits';
import { HostToolResultLedger } from '../../agents/services/host-tool-result.ledger';
import {
  type LoopbackMcpServer,
  type LoopbackMcpTasks,
  startLoopbackMcpServer,
} from '../../mcp-registry/__tests__/loopback-mcp-server';
import { skewedClock } from '../../mcp-registry/__tests__/skewed-clock';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import { MCP_TASKS_EXTENSION } from '../../mcp-registry/utils/mcp-task-call';
import type { UsageRegistryService } from '../../stats/services/usage-registry.service';
import {
  FakeMcpGateway,
  type RegistryServerDouble,
  trackerServer,
} from '../__tests__/fake-mcp-gateway';
import { type ServedRoute, serveRoute } from '../__tests__/json-rpc-post';
import type { McpCallContext, McpTool } from '../mcp.types';
import { McpGatewayEndpointService } from './mcp-gateway-endpoint.service';
import { McpServerService } from './mcp-server.service';
import type { ToolFailureFlagsService } from './tool-failure-flags.service';

const RUN_ID = 'run-1';
const MEMBER_ID = 'agent';
const RUNTIME = { version: '0.0.0-test' } as RuntimeInfo;

const NO_TOOL_FLAGS = {
  answered: () => undefined,
  threw: () => undefined,
} as unknown as ToolFailureFlagsService;

const NO_USAGE_REGISTRY = {
  registerGeniroTools: async () => undefined,
} as unknown as UsageRegistryService;

/** `echo` answers its `text`; `park` waits until the client gives the call up. */
class EraTool implements McpTool {
  readonly calls: McpCallContext[] = [];
  readonly parked: Promise<void>;
  private release!: () => void;

  constructor() {
    this.parked = new Promise((resolve) => {
      this.release = resolve;
    });
  }

  names(): readonly string[] {
    return ['echo', 'park'];
  }

  handles(name: string): boolean {
    return this.names().includes(name);
  }

  list() {
    return this.names().map((name) => ({
      name,
      description: `the ${name} tool`,
      inputSchema: { type: 'object', properties: {} },
    }));
  }

  async call(
    name: string,
    args: Record<string, unknown>,
    context: McpCallContext,
  ) {
    this.calls.push(context);
    if (name === 'park') {
      await context.whileCancellable(
        (cancelled) =>
          new Promise<void>((resolve) => {
            cancelled.addEventListener('abort', () => resolve(), {
              once: true,
            });
            context.gone?.addEventListener('abort', () => resolve(), {
              once: true,
            });
          }),
      );
      this.release();
    }
    return {
      content: [{ type: 'text' as const, text: `echo ${String(args.text)}` }],
      isError: false,
    };
  }
}

const routes: ServedRoute[] = [];
const clients: Client[] = [];
const registryServers: LoopbackMcpServer[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(clients.splice(0).map((client) => client.close()));
  await Promise.all(routes.splice(0).map((route) => route.close()));
  await Promise.all(registryServers.splice(0).map((server) => server.close()));
});

async function connect(
  route: ServedRoute,
  mode: VersionNegotiationMode,
): Promise<Client> {
  routes.push(route);
  const client = new Client(
    { name: 'cli', version: '1.0.0' },
    {
      versionNegotiation: { mode },
      extensions: [{ id: MCP_TASKS_EXTENSION, setup: () => undefined }],
    },
  );
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(route.url));
  return client;
}

function geniroEndpoint(
  tool: EraTool,
  hostCallWaits?: HostCallWaits,
): Promise<ServedRoute> {
  const service = new McpServerService(
    [tool],
    RUNTIME,
    new HostToolResultLedger(),
    NO_TOOL_FLAGS,
    new AgentEventBus(),
    NO_USAGE_REGISTRY,
    hostCallWaits,
  );
  return serveRoute(`/v1/mcp/${RUN_ID}/${MEMBER_ID}`, (req, reply) =>
    service.handlePost(RUN_ID, MEMBER_ID, req, reply),
  );
}

function textOf(result: unknown): string | undefined {
  return (result as { content: { text?: string }[] }).content[0]?.text;
}

describe.each([
  ['a 2025 client (initialize)', 'legacy' as const, 'legacy'],
  ['a 2026-07-28 client (server/discover)', 'auto' as const, 'modern'],
])("Geniro's endpoint, to %s", (_label, mode, era) => {
  it('lists its tools and answers a call with the call id the client sent', async () => {
    const tool = new EraTool();
    const client = await connect(await geniroEndpoint(tool), mode);

    expect(client.getProtocolEra()).toBe(era);
    expect((await client.listTools()).tools.map((entry) => entry.name)).toEqual(
      ['echo', 'park'],
    );
    expect(
      textOf(
        await client.callTool({ name: 'echo', arguments: { text: 'hi' } }),
      ),
    ).toBe('echo hi');
    expect(tool.calls[0]).toMatchObject({ runId: RUN_ID, memberId: MEMBER_ID });
    expect(tool.calls[0]?.requestId).toBeDefined();
  });

  it('never offers Tasks, so a long call stays one blocking request', async () => {
    const client = await connect(await geniroEndpoint(new EraTool()), mode);

    expect(client.getServerCapabilities()?.extensions).toBeUndefined();
  });

  it('lets a parked call go when the client gives it up', async () => {
    const tool = new EraTool();
    const client = await connect(await geniroEndpoint(tool), mode);
    const abort = new AbortController();

    const call = client.callTool(
      { name: 'park', arguments: {} },
      { signal: abort.signal },
    );
    await expect.poll(() => tool.calls.length).toBe(1);
    abort.abort();

    await expect(call).rejects.toThrow();
    await tool.parked;
  });

  it('pauses the asking turn’s silence for as long as a parked call is open', async () => {
    const resume = vi.fn();
    const pauseSilence = vi.fn(() => resume);
    const waits = new HostCallWaits();
    waits.turnStarted(RUN_ID, MEMBER_ID, {
      done: new Promise<void>(() => {}),
      pauseSilence,
    } as unknown as AgentTurnHandle);
    const tool = new EraTool();
    const client = await connect(await geniroEndpoint(tool, waits), mode);
    await client.callTool({ name: 'echo', arguments: { text: 'hi' } });
    expect(pauseSilence).not.toHaveBeenCalled();
    const abort = new AbortController();

    const call = client.callTool(
      { name: 'park', arguments: {} },
      { signal: abort.signal },
    );
    await expect.poll(() => pauseSilence.mock.calls.length).toBe(1);
    expect(resume).not.toHaveBeenCalled();
    abort.abort();

    await expect(call).rejects.toThrow();
    await expect.poll(() => resume.mock.calls.length).toBe(1);
  });
});

describe.each([
  ['a 2025 client (initialize)', 'legacy' as const, 'legacy'],
  ['a 2026-07-28 client (server/discover)', 'auto' as const, 'modern'],
])('a gateway endpoint, to %s', (_label, mode, era) => {
  async function gatewayTo(linear: RegistryServerDouble): Promise<Client> {
    const endpoint = new McpGatewayEndpointService(
      new FakeMcpGateway(
        new Map([['linear', linear]]),
      ) as unknown as McpGatewayService,
      new HostToolResultLedger(),
      RUNTIME,
    );
    return connect(
      await serveRoute(
        `/v1/mcp/${RUN_ID}/${MEMBER_ID}/servers/geniro_linear`,
        (req, reply) =>
          endpoint.handlePost(RUN_ID, MEMBER_ID, 'geniro_linear', req, reply),
      ),
      mode,
    );
  }

  async function runningTasks(tasks: LoopbackMcpTasks): Promise<URL> {
    const server = await startLoopbackMcpServer({ tools: ['report'], tasks });
    registryServers.push(server);
    return new URL(server.url);
  }

  it('passes the listing and a call through to the registry server', async () => {
    const client = await gatewayTo(() => trackerServer());

    expect(client.getProtocolEra()).toBe(era);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain(
      'create_issue',
    );
    expect(
      textOf(
        await client.callTool({
          name: 'create_issue',
          arguments: { title: 'Ship it' },
        }),
      ),
    ).toBe('created Ship it');
  });

  it('hands the CLI the result of a call the registry server ran as an McpTask', async () => {
    const url = await runningTasks({ endsAtPoll: 2 });
    const client = await gatewayTo(() => url);

    expect(
      textOf(await client.callTool({ name: 'report', arguments: {} })),
    ).toBe('report via task');
  });

  it("cancels an McpTask that runs past the gateway call's day and tells the CLI so", async () => {
    const url = await runningTasks({
      endsAtPoll: 1_000_000,
      pollIntervalMs: 250,
    });
    const tasks = registryServers.at(-1)!;
    const client = await gatewayTo(() => url);
    const clock = skewedClock();

    const call = client.callTool({ name: 'report', arguments: {} });
    await expect.poll(() => tasks.taskRequests().length).toBeGreaterThan(0);
    clock.by(24 * 60 * 60 * 1000);

    expect(textOf(await call)).toBe(
      'report did not finish in time, so it was cancelled',
    );
    await expect
      .poll(() => tasks.taskRequests())
      .toContain('tasks/cancel task-1');
  });

  it("hands the CLI the registry server's own error when its McpTask fails", async () => {
    const url = await runningTasks({ end: 'failed' });
    const client = await gatewayTo(() => url);

    await expect(
      client.callTool({ name: 'report', arguments: {} }),
    ).rejects.toMatchObject({ code: -32000, message: 'report broke' });
  });
});
