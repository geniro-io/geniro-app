import {
  GetPromptResultSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RuntimeInfo } from '../../../auth/runtime';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import {
  freePort,
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../__tests__/loopback-mcp-server';
import { McpClientPool, type McpServerLaunch } from './mcp-client-pool.service';
import { McpServerProcesses } from './mcp-server-processes.service';

const ID = 'global/linear';

function launchAt(url: string, revision = 'rev-1'): McpServerLaunch {
  return {
    id: ID,
    revision,
    key: revision,
    remote: { url, transport: 'streamable-http', headers: {} },
  };
}

const pools: McpClientPool[] = [];
const servers: LoopbackMcpServer[] = [];

function pool(): McpClientPool {
  const created = new McpClientPool(
    new McpServerProcesses(),
    { idleMinutes: 60 } as AgentSessionRegistry,
    { version: 'test' } as RuntimeInfo,
  );
  pools.push(created);
  return created;
}

async function serve(offers: LoopbackMcpOffers): Promise<LoopbackMcpServer> {
  const server = await startLoopbackMcpServer(offers);
  servers.push(server);
  return server;
}

afterEach(async () => {
  for (const created of pools.splice(0)) {
    created.onApplicationShutdown();
  }
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe('McpClientPool', () => {
  it('lists the tools of a reached server, and records the connection as ok', async () => {
    const live = await serve({ tools: ['echo', 'add'] });
    const clients = pool();
    const listener = vi.fn();
    clients.onOutcome(listener);

    const names = await clients.use(launchAt(live.url), async (client) =>
      (await client.listTools()).tools.map((tool) => tool.name),
    );

    expect(names).toEqual(['echo', 'add']);
    expect(clients.lastOutcome(ID)).toMatchObject({
      revision: 'rev-1',
      ok: true,
      error: null,
    });
    expect(listener).toHaveBeenCalledWith(ID);
  });

  it('records an unreachable server as failed, and connects afresh on the next use', async () => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/mcp`;
    const clients = pool();

    await expect(
      clients.use(launchAt(url), (client) => client.listTools()),
    ).rejects.toThrow();
    expect(clients.lastOutcome(ID)).toMatchObject({
      ok: false,
      error: expect.any(String),
    });

    await serve({ tools: ['echo'], port });
    const names = await clients.use(launchAt(url), async (client) =>
      (await client.listTools()).tools.map((tool) => tool.name),
    );

    expect(names).toEqual(['echo']);
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });
  });

  it('counts an error the server answers with as a reached server: the outcome stays ok', async () => {
    const live = await serve({ tools: ['echo'] });
    const clients = pool();

    await expect(
      clients.use(launchAt(live.url), (client) =>
        client.callTool({ name: 'missing', arguments: {} }),
      ),
    ).resolves.toMatchObject({ isError: true });
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });

    await expect(
      clients.use(launchAt(live.url), (client) =>
        client.request(
          { method: 'prompts/get', params: { name: 'missing' } },
          GetPromptResultSchema,
        ),
      ),
    ).rejects.toBeInstanceOf(McpError);
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });

    await expect(
      clients.use(
        launchAt(live.url),
        async (client) => (await client.listTools()).tools.length,
      ),
    ).resolves.toBe(1);
  });

  it('forgets a server outcome, and tells its listeners', async () => {
    const live = await serve({ tools: ['echo'] });
    const clients = pool();
    const listener = vi.fn();
    clients.onOutcome(listener);
    await clients.use(launchAt(live.url), (client) => client.listTools());

    clients.forget(ID);

    expect(clients.lastOutcome(ID)).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
