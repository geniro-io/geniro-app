import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';

import {
  Client,
  ProtocolError,
  SSEClientTransport,
} from '@modelcontextprotocol/client';
import { GetPromptResultSchema } from '@modelcontextprotocol/core';
import { afterEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { frozenClock, releasedBy } from '../../../__tests__/frozen-clock';
import type { RuntimeInfo } from '../../../auth/runtime';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import {
  freePort,
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  startLoopbackMcpServer,
  startLoopbackSseMcpServer,
  startSilentServer,
} from '../__tests__/loopback-mcp-server';
import {
  STDIO_SERVER_ENV,
  writeStdioServerScript,
} from '../__tests__/stdio-mcp-server';
import { callRegistryTool } from '../utils/mcp-task-call';
import { McpClientPool, type McpServerLaunch } from './mcp-client-pool.service';
import { McpServerProcesses } from './mcp-server-processes.service';

const ID = 'global/linear';

function launchAt(url: string, revision = 'rev-1'): McpServerLaunch {
  return {
    id: ID,
    revision,
    definition: 'file-1',
    key: revision,
    secrets: [],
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

function clientsMadeBy(clients: McpClientPool): MockInstance<() => Client> {
  return vi.spyOn(
    clients as unknown as { newClient: () => Client },
    'newClient',
  );
}

/** `Client.prototype` is shared by every spec file in the worker, so only the closes of the pool's own clients are this test's. */
function closesOf(
  close: MockInstance<Client['close']>,
  made: MockInstance<() => Client>,
): number[] {
  return made.mock.results.map(
    ({ value }) =>
      close.mock.contexts.filter((context) => context === value).length,
  );
}

async function serve(offers: LoopbackMcpOffers): Promise<LoopbackMcpServer> {
  const server = await startLoopbackMcpServer(offers);
  servers.push(server);
  return server;
}

afterEach(async () => {
  vi.restoreAllMocks();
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

  it('records an unreachable server as failed with the plain reason, and connects afresh on the next use', async () => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/mcp`;
    const clients = pool();

    await expect(
      clients.use(launchAt(url), (client) => client.listTools()),
    ).rejects.toThrow();
    expect(clients.lastOutcome(ID)).toMatchObject({
      ok: false,
      error: `Connection refused — 127.0.0.1:${port}`,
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
    ).rejects.toBeInstanceOf(ProtocolError);
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });

    await expect(
      clients.use(launchAt(live.url), (client) =>
        client.request(
          { method: 'prompts/get', params: { name: 'missing' } },
          GetPromptResultSchema,
        ),
      ),
    ).rejects.toBeInstanceOf(ProtocolError);
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });

    await expect(
      clients.use(
        launchAt(live.url),
        async (client) => (await client.listTools()).tools.length,
      ),
    ).resolves.toBe(1);
  });

  it('masks a key in the error a use throws and in an answer that is an error, and leaves a good answer as the server sent it', async () => {
    const clients = pool();
    const server = await startLoopbackMcpServer({ tools: ['echo'] });
    servers.push(server);
    const launch = { ...launchAt(server.url), secrets: ['pk-123456'] };
    const answer = (isError: boolean) => ({
      isError,
      content: [{ type: 'text', text: 'used pk-123456' }],
    });

    const thrown = await clients
      .use(launch, () => Promise.reject(new Error('refused pk-123456')))
      .catch((error: unknown) => error);
    const refused = await clients.use(launch, () =>
      Promise.resolve(answer(true)),
    );
    const good = await clients.use(launch, () =>
      Promise.resolve(answer(false)),
    );

    expect(inspect(thrown)).toContain('refused ‹MCP server secret redacted›');
    expect(inspect(thrown)).not.toContain('pk-123456');
    expect(refused.content[0]?.text).toBe('used ‹MCP server secret redacted›');
    expect(good).toEqual(answer(false));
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

describe('McpClientPool — aborted calls, transports and lifetime', () => {
  it('keeps the connection when a call is aborted: nothing is recorded and the next use reuses the client', async () => {
    const live = await serve({ tools: ['echo'] });
    const clients = pool();
    const listener = vi.fn();
    clients.onOutcome(listener);
    const aborted = Object.assign(new Error('the call was stopped'), {
      name: 'AbortError',
    });

    await expect(
      clients.use(launchAt(live.url), async () => {
        throw aborted;
      }),
    ).rejects.toBe(aborted);

    expect(clients.lastOutcome(ID)).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();

    const names = await clients.use(launchAt(live.url), async (client) =>
      (await client.listTools()).tools.map((tool) => tool.name),
    );
    expect(names).toEqual(['echo']);
    expect(live.connects()).toBe(1);
  });

  it('falls back to SSE on the auto transport when the server answers no Streamable HTTP', async () => {
    const legacy = await startLoopbackSseMcpServer({ tools: ['echo'] });
    servers.push(legacy);
    const clients = pool();

    const names = await clients.use(
      {
        id: ID,
        revision: 'rev-1',
        definition: 'file-1',
        key: 'auto',
        secrets: [],
        remote: { url: legacy.url, transport: 'auto', headers: {} },
      },
      async (client) =>
        (await client.listTools()).tools.map((tool) => tool.name),
    );

    expect(names).toEqual(['echo']);
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });
    expect(legacy.connects()).toBe(1);
  });

  it('closes the SSE transport when its connect fails, so it stops reconnecting', async () => {
    const live = await serve({ tools: ['echo'] });
    const closed = vi.spyOn(SSEClientTransport.prototype, 'close');
    const clients = pool();

    await expect(
      clients.use(
        {
          id: ID,
          revision: 'rev-1',
          definition: 'file-1',
          key: 'sse-refused',
          secrets: [],
          remote: { url: live.url, transport: 'sse', headers: {} },
        },
        (client) => client.listTools(),
      ),
    ).rejects.toThrow();

    expect(closed).toHaveBeenCalled();
  });

  it('does not fall back to SSE when the server is set to Streamable HTTP, and records it failed', async () => {
    const legacy = await startLoopbackSseMcpServer({ tools: ['echo'] });
    servers.push(legacy);
    const clients = pool();

    await expect(
      clients.use(
        {
          id: ID,
          revision: 'rev-1',
          definition: 'file-1',
          key: 'strict',
          secrets: [],
          remote: {
            url: legacy.url,
            transport: 'streamable-http',
            headers: {},
          },
        },
        async (client) => client.listTools(),
      ),
    ).rejects.toThrow('Error POSTing to endpoint: ');
    expect(clients.lastOutcome(ID)).toMatchObject({
      ok: false,
      error: 'Error POSTing to endpoint: ',
    });
    expect(legacy.connects()).toBe(0);
  });

  it('gives the Streamable HTTP reason on the auto transport when the host refuses the connection, trying no SSE', async () => {
    const port = await freePort();
    const clients = pool();

    const failure = clients.use(
      {
        id: ID,
        revision: 'rev-1',
        definition: 'file-1',
        key: 'auto-refused',
        secrets: [],
        remote: {
          url: `http://127.0.0.1:${port}/mcp`,
          transport: 'auto',
          headers: {},
        },
      },
      async (client) => client.listTools(),
    );

    await expect(failure).rejects.toThrow(/fetch failed$/);
    expect(clients.lastOutcome(ID)).toMatchObject({
      ok: false,
      error: `Connection refused — 127.0.0.1:${port}`,
    });
  });

  it('gives a server that takes the request and never answers one deadline for the whole connect, in plain words, and tries no SSE after it', async () => {
    const silent = await startSilentServer();
    const clients = pool();
    clients.connectTimeoutMs = 4_300;
    const clock = frozenClock([4_300]);

    const failure = clients.use(
      {
        id: ID,
        revision: 'rev-1',
        definition: 'file-1',
        key: 'auto-silent',
        secrets: [],
        remote: { url: silent.url, transport: 'auto', headers: {} },
      },
      async (client) => client.listTools(),
    );

    // One deadline: nothing else has to come due before the connect fails.
    await expect(releasedBy(clock, failure, 1, 4_300)).rejects.toThrow(
      `No answer in 4.3 s — ${new URL(silent.url).host}`,
    );
    expect(clients.lastOutcome(ID)).toMatchObject({
      ok: false,
      error: `No answer in 4.3 s — ${new URL(silent.url).host}`,
    });
    expect(silent.requests()).not.toContain('GET');
    await silent.close();
  });

  it('drops a server after the idle window, and the stdio child it ran exits', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const folder = tempDir('mcp-pool-idle-');
      const processes = new McpServerProcesses();
      const start = vi.spyOn(processes, 'start');
      const clients = new McpClientPool(
        processes,
        { idleMinutes: 1 } as AgentSessionRegistry,
        { version: 'test' } as RuntimeInfo,
      );
      pools.push(clients);
      const launch: McpServerLaunch = {
        id: ID,
        revision: 'rev-1',
        definition: 'file-1',
        key: 'stdio',
        secrets: [],
        command: {
          id: ID,
          command: process.execPath,
          args: [writeStdioServerScript(folder)],
          env: STDIO_SERVER_ENV,
          folder,
        },
      };
      await clients.use(launch, async (client) => client.listTools());
      const child = start.mock.results[0]?.value as ChildProcess;
      const exited = once(child, 'exit');

      vi.advanceTimersByTime(60_000);
      await exited;

      await clients.use(launch, async (client) => client.listTools());
      expect(start).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes every client on shutdown, so the next use connects again', async () => {
    const first = await serve({ tools: ['echo'] });
    const second = await serve({ tools: ['add'] });
    const clients = pool();
    await clients.use(launchAt(first.url, 'first'), (client) =>
      client.listTools(),
    );
    await clients.use(launchAt(second.url, 'second'), (client) =>
      client.listTools(),
    );
    expect([first.connects(), second.connects()]).toEqual([1, 1]);

    clients.onApplicationShutdown();
    await clients.use(launchAt(first.url, 'first'), (client) =>
      client.listTools(),
    );
    await clients.use(launchAt(second.url, 'second'), (client) =>
      client.listTools(),
    );
    expect([first.connects(), second.connects()]).toEqual([2, 2]);
  });
});

describe('McpClientPool — a fresh use over a connect under way', () => {
  function silentLaunch(url: string): McpServerLaunch {
    return {
      id: ID,
      revision: 'rev-1',
      definition: 'file-1',
      key: 'silent',
      secrets: [],
      remote: { url, transport: 'streamable-http', headers: {} },
    };
  }

  it('connects on its own with its own deadline, instead of joining one that began earlier', async () => {
    const silent = await startSilentServer();
    const clients = pool();
    clients.connectTimeoutMs = 4_300;
    const clock = frozenClock([4_300]);
    const place = new URL(silent.url).host;
    const earlier = clients.use(silentLaunch(silent.url), (client) =>
      client.listTools(),
    );
    const earlierFailed = expect(earlier).rejects.toThrow(
      `No answer in 4.3 s — ${place}`,
    );
    await vi.waitFor(() => expect(silent.requests()).toHaveLength(1));
    clock.advance(2_500);

    const fresh = clients.use(
      silentLaunch(silent.url),
      (client) => client.listTools(),
      { listOnly: true, fresh: true },
    );
    await vi.waitFor(() => expect(silent.requests()).toHaveLength(2));
    let settled = false;
    const freshFailed = expect(fresh)
      .rejects.toThrow(`No answer in 4.3 s — ${place}`)
      .then(() => {
        settled = true;
      });

    // The earlier connect's deadline passes, 2 500 ms short of the fresh one's.
    clock.advance(1_800);
    await earlierFailed;
    expect(clients.lastOutcome(ID)).toBeUndefined();

    clock.advance(2_499);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(settled).toBe(false);
    clock.advance(1);
    await freshFailed;
    expect(clients.lastOutcome(ID)).toMatchObject({
      ok: false,
      error: `No answer in 4.3 s — ${place}`,
    });
    await silent.close();
  });

  it('closes the connect it took over once its own users are done', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const live = await serve({
      tools: ['echo'],
      holds: { connect: 1, until: held },
    });
    const clients = pool();
    const made = clientsMadeBy(clients);
    const close = vi.spyOn(Client.prototype, 'close');
    try {
      const earlier = clients.use(
        launchAt(live.url),
        async (client) => (await client.listTools()).tools.length,
        { listOnly: true },
      );
      await vi.waitFor(() => expect(live.connects()).toBe(1));

      const fresh = clients.use(
        launchAt(live.url),
        async (client) => (await client.listTools()).tools.length,
        { listOnly: true, fresh: true },
      );
      answer();

      await expect(Promise.all([earlier, fresh])).resolves.toEqual([1, 1]);
      expect(live.connects()).toBe(2);
      clients.listLingerMs = 0;
      clients.onApplicationShutdown();
      await vi.waitFor(() => expect(closesOf(close, made)).toEqual([1, 1]));
    } finally {
      close.mockRestore();
    }
  });

  it('shares a client already connected: only a connect still under way is started over', async () => {
    const live = await serve({ tools: ['echo'] });
    const clients = pool();
    await clients.use(launchAt(live.url), (client) => client.listTools(), {
      listOnly: true,
    });

    await clients.use(launchAt(live.url), (client) => client.listTools(), {
      listOnly: true,
      fresh: true,
    });

    expect(live.connects()).toBe(1);
  });
});

describe('McpClientPool — protocol eras and McpTasks', () => {
  it('speaks 2026-07-28 to a server that does, and 2025 to one that does not', async () => {
    const modern = await serve({ tools: ['echo'] });
    const legacy = await serve({ tools: ['echo'], era: 'legacy' });
    const clients = pool();

    const eras = [
      await clients.use(launchAt(modern.url, 'modern'), async (client) =>
        client.getProtocolEra(),
      ),
      await clients.use(launchAt(legacy.url, 'legacy'), async (client) =>
        client.getProtocolEra(),
      ),
    ];

    expect(eras).toEqual(['modern', 'legacy']);
    expect(modern.discovers()).toBe(1);
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });
  });

  it('records an answer a 2026-07-28 server sends with an HTTP error status as its own answer, not as unreachable', async () => {
    const live = await serve({ tools: ['echo'] });
    const clients = pool();

    const failure = clients.use(launchAt(live.url), (client) =>
      client.getPrompt({ name: 'missing' }),
    );

    await expect(failure).rejects.toBeInstanceOf(ProtocolError);
    await expect(failure).rejects.toThrow('Method not found');
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });
  });

  it('follows a tool call a server runs as an McpTask to its result', async () => {
    const live = await serve({ tools: ['report'], tasks: { endsAtPoll: 3 } });
    const clients = pool();

    const result = await clients.use(launchAt(live.url), (client) =>
      callRegistryTool(client, { name: 'report', arguments: {} }),
    );

    expect(result).toEqual({
      content: [{ type: 'text', text: 'report via task' }],
    });
    expect(live.taskRequests()).toEqual([
      'tasks/get task-1',
      'tasks/get task-1',
      'tasks/get task-1',
    ]);
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });
  });

  it('cancels a task still running when its server is forgotten, before the client closes', async () => {
    const live = await serve({
      tools: ['report'],
      tasks: { endsAtPoll: 1_000, pollIntervalMs: 250 },
    });
    const clients = pool();
    const result = clients
      .use(launchAt(live.url), (client) =>
        callRegistryTool(client, { name: 'report', arguments: {} }),
      )
      .catch(() => undefined);
    await expect.poll(() => live.taskRequests().length).toBeGreaterThan(0);

    clients.forget(ID);

    await expect
      .poll(() => live.taskRequests())
      .toContain('tasks/cancel task-1');
    await result;
  });
});

describe('McpClientPool — a connect a press took over', () => {
  it('records nothing and keeps nothing when it answers after the press has already failed', async () => {
    const offers: LoopbackMcpOffers = { tools: ['echo'], delayMs: 400 };
    const live = await serve(offers);
    const clients = pool();
    const keep = vi.fn();
    const earlier = clients.use(launchAt(live.url), async () => 'listed', {
      listOnly: true,
      keep,
    });
    await vi.waitFor(() => expect(live.connects()).toBe(1));
    offers.key = 'secret';
    offers.delayMs = 0;

    await expect(
      clients.use(launchAt(live.url), async () => 'listed', {
        listOnly: true,
        fresh: true,
      }),
    ).rejects.toThrow();
    const failed = clients.lastOutcome(ID);
    expect(failed).toMatchObject({ ok: false, unauthorized: true });

    await expect(earlier).resolves.toBe('listed');
    expect(keep).not.toHaveBeenCalled();
    expect(clients.lastOutcome(ID)).toEqual(failed);
  });

  it('records nothing and keeps nothing when it answers before the press does either', async () => {
    let answerPress: () => void = () => undefined;
    const pressHeld = new Promise<void>((resolve) => {
      answerPress = resolve;
    });
    const offers: LoopbackMcpOffers = {
      tools: ['echo'],
      delayMs: 300,
      holds: { connect: 2, until: pressHeld },
    };
    const live = await serve(offers);
    const clients = pool();
    const listener = vi.fn();
    clients.onOutcome(listener);
    const keep = vi.fn();
    const earlier = clients.use(launchAt(live.url), async () => 'old', {
      listOnly: true,
      keep,
    });
    await vi.waitFor(() => expect(live.connects()).toBe(1));
    offers.delayMs = 0;

    const press = clients.use(
      launchAt(live.url),
      () => Promise.reject(new Error('the press failed')),
      { listOnly: true, fresh: true },
    );
    const pressFailed = expect(press).rejects.toThrow('the press failed');
    await expect(earlier).resolves.toBe('old');

    expect(clients.lastOutcome(ID)).toBeUndefined();
    expect(keep).not.toHaveBeenCalled();
    answerPress();
    await pressFailed;
    expect(clients.lastOutcome(ID)).toMatchObject({
      ok: false,
      error: 'the press failed',
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps what a use on the live connection left, just before its outcome is recorded', async () => {
    const live = await serve({ tools: ['echo'] });
    const clients = pool();
    const order: string[] = [];
    clients.onOutcome(() => order.push('outcome'));
    const keep = vi.fn((value: string) => order.push(`keep ${value}`));

    await clients.use(launchAt(live.url), async () => 'listed', { keep });
    await expect(
      clients.use(
        launchAt(live.url),
        () => Promise.reject(new Error('listing failed')),
        { keep },
      ),
    ).rejects.toThrow('listing failed');

    expect(order).toEqual(['keep listed', 'outcome', 'outcome']);
    expect(keep).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['close', (clients: McpClientPool) => clients.close(ID)],
    ['forget', (clients: McpClientPool) => clients.forget(ID)],
    ['shutdown', (clients: McpClientPool) => clients.onApplicationShutdown()],
  ])(
    'is closed with its server (%s), without waiting for the uses still waiting on it',
    async (_how, end) => {
      // Both connects are still under way when the server is ended.
      let answer: () => void = () => undefined;
      const live = await serve({
        tools: ['echo'],
        hold: new Promise<void>((resolve) => {
          answer = resolve;
        }),
      });
      const clients = pool();
      const made = clientsMadeBy(clients);
      const close = vi.spyOn(Client.prototype, 'close');
      try {
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const waits = async (): Promise<void> => held;
        const earlier = clients.use(launchAt(live.url), waits, {
          listOnly: true,
        });
        await vi.waitFor(() => expect(live.connects()).toBe(1));
        const press = clients.use(launchAt(live.url), waits, {
          listOnly: true,
          fresh: true,
        });
        await vi.waitFor(() => expect(live.connects()).toBe(2));

        end(clients);
        answer();

        await vi.waitFor(() => expect(closesOf(close, made)).toEqual([1, 1]));
        release();
        await Promise.allSettled([earlier, press]);
        expect(closesOf(close, made)).toEqual([1, 1]);
      } finally {
        close.mockRestore();
      }
    },
  );
});

describe('McpClientPool — an npx server while the npm registry does not answer', () => {
  /** A command that serves only when npm is told to use its cache, and is silent otherwise. */
  function silentUnlessCached(name: string): {
    clients: McpClientPool;
    started: () => ChildProcess[];
    launch: McpServerLaunch;
  } {
    const folder = tempDir('mcp-pool-npx-');
    const command = join(folder, name);
    writeFileSync(
      command,
      '#!/bin/sh\n[ "$npm_config_prefer_offline" = true ] && exec "$RUNNER" "$1"\nexec sleep 600\n',
      { mode: 0o755 },
    );
    const processes = new McpServerProcesses();
    const start = vi.spyOn(processes, 'start');
    const clients = new McpClientPool(
      processes,
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    clients.npxCacheAfterMs = 100;
    pools.push(clients);
    return {
      clients,
      started: () =>
        start.mock.results.map((result) => result.value as ChildProcess),
      launch: {
        id: ID,
        revision: 'rev-1',
        definition: 'file-1',
        key: name,
        secrets: [],
        command: {
          id: ID,
          command,
          args: [writeStdioServerScript(folder)],
          env: { ...STDIO_SERVER_ENV, RUNNER: process.execPath },
          folder,
        },
      },
    };
  }

  it('is reached from npm’s cache, and the silent start is stopped', async () => {
    const { clients, started, launch } = silentUnlessCached('npx');

    const tools = await clients.use(launch, async (client) =>
      (await client.listTools()).tools.map((tool) => tool.name),
    );

    expect(tools).toContain('ping');
    expect(clients.lastOutcome(ID)).toMatchObject({ ok: true, error: null });
    const [silent, cached] = started();
    await vi.waitFor(() => expect(silent?.signalCode).not.toBeNull());
    expect(cached?.exitCode).toBeNull();
    expect(cached?.signalCode).toBeNull();
  });

  it('never starts a second copy of a silent command npm does not resolve', async () => {
    const { clients, started, launch } = silentUnlessCached('docker');
    clients.connectTimeoutMs = 500;

    await expect(
      clients.use(launch, (client) => client.listTools()),
    ).rejects.toThrow('No answer in 0.5 s');

    expect(started()).toHaveLength(1);
  });

  it('stops both copies when neither answers', async () => {
    const { clients, started, launch } = silentUnlessCached('npx');
    clients.connectTimeoutMs = 500;
    launch.command = {
      ...launch.command!,
      env: { npm_config_prefer_offline: 'false' },
    };

    await expect(
      clients.use(launch, (client) => client.listTools()),
    ).rejects.toThrow('No answer in 0.5 s');

    expect(started()).toHaveLength(2);
    await vi.waitFor(() => {
      for (const child of started()) {
        expect(child.signalCode).not.toBeNull();
      }
    });
  });
});

describe('McpClientPool.networkLooksDown', () => {
  const fail = async (
    clients: McpClientPool,
    id: string,
    url: string,
  ): Promise<void> => {
    await clients
      .use({ ...launchAt(url), id, key: id }, (client) => client.listTools())
      .catch(() => undefined);
  };

  it('is true once a second host gives no answer too, and false again once one answers', async () => {
    const [one, two] = [await startSilentServer(), await startSilentServer()];
    const live = await serve({ tools: ['echo'] });
    const clients = pool();
    clients.connectTimeoutMs = 200;

    await fail(clients, 'global/one', one.url);
    expect(clients.networkLooksDown('global/one')).toBe(false);

    await fail(clients, 'global/two', two.url);
    expect(clients.networkLooksDown('global/one')).toBe(true);

    clients.connectTimeoutMs = 5_000;
    await clients.use(launchAt(live.url), (client) => client.listTools());
    expect(clients.networkLooksDown('global/one')).toBe(false);
    await Promise.all([one.close(), two.close()]);
  });
});
