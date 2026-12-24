import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Client } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { RuntimeInfo } from '../../../auth/runtime';
import type { AgentSessionRegistry } from '../../agents/services/agent-session.registry';
import { ChatGrants } from '../../agents/services/chat-grants';
import { GeniroToolsModeService } from '../../agents/services/geniro-tools-mode.service';
import {
  type LoopbackMcpOffers,
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../../mcp-registry/__tests__/loopback-mcp-server';
import {
  McpClientPool,
  type McpServerLaunch,
} from '../../mcp-registry/services/mcp-client-pool.service';
import type { McpGatewayService } from '../../mcp-registry/services/mcp-gateway.service';
import { McpServerProcesses } from '../../mcp-registry/services/mcp-server-processes.service';
import { RateLimitedError } from '../../mcp-registry/utils/connection-problem';
import { FakeMcpGateway } from '../__tests__/fake-mcp-gateway';
import {
  buildExecuteServer,
  executeAnswerOf,
  executeCall,
  lendSink,
  waitFor,
} from './__tests__/execute-harness';
import { McpCapability } from './mcp/mcp.capability';
import { ScriptSandbox } from './script-sandbox';

const sandbox = new ScriptSandbox();
const folder = mkdtempSync(join(tmpdir(), 'execute-mcp-limits-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
  return sandbox.onModuleDestroy();
});

/** A tracker whose calls are counted, answered or refused as each test says. */
interface Tracker {
  /** Tool calls the server received, by tool. */
  readonly received: string[];
  running: number;
  atOnce: number;
  /** While set, an answer waits for it. */
  held: Promise<void> | null;
  /** This many calls are refused first, with this text. */
  refusals: number;
  refusal: string;
}

function tracker(): Tracker {
  return {
    received: [],
    running: 0,
    atOnce: 0,
    held: null,
    refusals: 0,
    refusal: 'Burst rate limit exceeded. Please slow down.',
  };
}

function trackerServer(state: Tracker): McpServer {
  const server = new McpServer({ name: 'linear', version: '1.0.0' });
  const answer = async (name: string) => {
    state.received.push(name);
    if (state.refusals > 0) {
      state.refusals -= 1;
      return {
        content: [{ type: 'text' as const, text: state.refusal }],
        isError: true,
      };
    }
    state.running += 1;
    state.atOnce = Math.max(state.atOnce, state.running);
    await state.held;
    state.running -= 1;
    return { content: [{ type: 'text' as const, text: name }] };
  };
  server.registerTool(
    'search_spans',
    {
      description: 'Reads.',
      inputSchema: { n: z.number().optional() },
      annotations: { readOnlyHint: true },
    },
    () => answer('search_spans'),
  );
  server.registerTool(
    'create_issue',
    { description: 'Writes.', inputSchema: {} },
    () => answer('create_issue'),
  );
  return server;
}

function build(service: McpGatewayService) {
  const modes = new GeniroToolsModeService();
  modes.set('code');
  const capability = new McpCapability(service);
  const waits: number[] = [];
  capability.wait = (ms) => {
    waits.push(ms);
    return Promise.resolve();
  };
  const built = buildExecuteServer(sandbox, modes, [], {
    service,
    grants: new ChatGrants(),
    capability,
  });
  lendSink(built.codeMode, { folder, decide: () => true });
  const execute = (code: string) =>
    executeCall(built.server, code).then(executeAnswerOf);
  return { capability, waits, execute };
}

function inProcess(state: Tracker) {
  return build(
    new FakeMcpGateway(
      new Map([['linear', () => trackerServer(state)]]),
    ) as unknown as McpGatewayService,
  );
}

describe('execute — calls of one server', () => {
  it('are sent six at once, and the script log says how many waited', async () => {
    const state = tracker();
    let release = (): void => undefined;
    state.held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { execute } = inProcess(state);

    const answered = execute(
      'await Promise.all(Array.from({ length: 10 }, (_, n) => mcp.linear.search_spans({ n }))); return 1;',
    );
    await waitFor(
      () => (state.received.length === 6 ? true : undefined),
      'six calls at the server',
    );
    release();
    const answer = await answered;

    expect(state.received).toHaveLength(10);
    expect(state.atOnce).toBe(6);
    expect(answer.logs).toEqual([
      'mcp: 4 calls to linear waited for a free place, 6 at a time',
    ]);
  });

  it('are not sent once the script they waited in is over', async () => {
    const state = tracker();
    state.refusals = 1;
    state.refusal = 'no such team';
    // Never settles: the calls at the server stay out until the script ends.
    state.held = new Promise<void>(() => {});
    const { execute } = inProcess(state);

    const answer = await execute(
      'await Promise.all(Array.from({ length: 10 }, () => mcp.linear.create_issue({})));',
    );

    expect(answer.error?.message).toBe('no such team');
    await waitFor(
      () => (state.received.length === 7 ? true : undefined),
      'the call that took the freed place',
    );
    expect(state.received).toHaveLength(7);
    // The one refused, six at the server with no word yet, three never sent.
    expect(answer.started?.calls).toMatchObject([
      { state: 'failed', answer: 'no such team' },
      { state: 'unknown', times: 6 },
      { state: 'failed', times: 3 },
    ]);
  });

  it('say nothing in the log when none waited', async () => {
    const { execute } = inProcess(tracker());

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.logs).toEqual([]);
  });
});

describe('execute — a call refused for coming too often', () => {
  it('of a read-only tool is sent again after 1 and 2 seconds', async () => {
    const state = tracker();
    state.refusals = 2;
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([1000, 2000]);
    expect(state.received).toHaveLength(3);
    expect(answer.logs).toEqual([
      'mcp: 1 call to linear sent again after a rate limit',
    ]);
  });

  it('is given up after three more attempts, with what the server said', async () => {
    const state = tracker();
    state.refusals = 10;
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toBe(state.refusal);
    expect(waits).toEqual([1000, 2000, 4000]);
    expect(state.received).toHaveLength(4);
  });

  it('waits what the server asks for instead', async () => {
    const state = tracker();
    state.refusals = 1;
    state.refusal = 'rate limit reached, retry after 12 s';
    const { execute, waits } = inProcess(state);

    await execute('return await mcp.linear.search_spans({});');

    expect(waits).toEqual([12_000]);
  });

  it('is not waited for when the server asks for more than a minute', async () => {
    const state = tracker();
    state.refusals = 1;
    state.refusal = 'rate limit reached, retry after 3600 s';
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.error?.message).toContain('retry after 3600 s');
    expect(waits).toEqual([]);
    expect(state.received).toHaveLength(1);
  });

  it('is sent again when listing the tools to check it was refused the same way', async () => {
    const state = tracker();
    state.refusals = 1;
    class ListingRefusedOnce extends FakeMcpGateway {
      private refused = false;

      override use<T>(
        runId: string,
        memberId: string,
        name: string,
        work: (client: Client) => Promise<T>,
      ): Promise<{ value: T } | null> {
        return super.use(runId, memberId, name, (client) => {
          const listTools = client.listTools.bind(client);
          client.listTools = (...args) => {
            if (this.refused) {
              return listTools(...args);
            }
            this.refused = true;
            return Promise.reject(
              new RateLimitedError('Too many requests (HTTP 429)'),
            );
          };
          return work(client);
        });
      }
    }
    const { execute, waits } = build(
      new ListingRefusedOnce(
        new Map([['linear', () => trackerServer(state)]]),
      ) as unknown as McpGatewayService,
    );

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([1000, 1000]);
  });

  it('of a tool that is not read-only is never sent again', async () => {
    const state = tracker();
    state.refusals = 1;
    const { execute, waits } = inProcess(state);

    const answer = await execute('return await mcp.linear.create_issue({});');

    expect(answer.error?.message).toBe(state.refusal);
    expect(state.received).toEqual(['create_issue']);
    expect(waits).toEqual([]);
  });
});

describe('execute — a server answering 429', () => {
  const servers: LoopbackMcpServer[] = [];
  const pools: McpClientPool[] = [];

  afterEach(async () => {
    pools.splice(0).forEach((pool) => pool.onApplicationShutdown());
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  async function overHttp(offers: LoopbackMcpOffers) {
    const server = await startLoopbackMcpServer({
      tools: ['search_spans', 'create_issue'],
      readOnlyTools: ['search_spans'],
      ...offers,
    });
    servers.push(server);
    const pool = new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    pools.push(pool);
    const launch: McpServerLaunch = {
      id: 'global/linear',
      revision: 'rev-1',
      definition: 'file-1',
      key: 'rev-1',
      remote: { url: server.url, transport: 'streamable-http', headers: {} },
    };
    const built = build({
      offeredNames: () => ['linear'],
      copiesOff: () => new Map(),
      use: async (
        _runId: string,
        _memberId: string,
        _name: string,
        work: Parameters<McpClientPool['use']>[1],
      ) => ({ value: await pool.use(launch, work) }),
    } as unknown as McpGatewayService);
    return { ...built, server, pool };
  }

  it('sends a read again after the Retry-After of its header, and keeps the server it reached', async () => {
    const { execute, waits, server, pool } = await overHttp({
      refusesCalls: { status: 429, retryAfter: '5', times: 1 },
    });

    const answer = await execute('return await mcp.linear.search_spans({});');

    expect(answer.result).toBe('search_spans');
    expect(waits).toEqual([5000]);
    expect(server.connects()).toBe(1);
    expect(pool.lastOutcome('global/linear')).toMatchObject({ ok: true });
  });

  it('tells a refused write as failed, not as one that may have run', async () => {
    const { execute, server } = await overHttp({
      refusesCalls: { status: 429 },
    });

    const answer = await execute('return await mcp.linear.create_issue({});');

    expect(answer.error?.message).toContain('Too many requests (HTTP 429)');
    expect(answer.started?.calls).toMatchObject([{ state: 'failed' }]);
    expect(server.toolCalls()).toBe(1);
  });

  it('lets sixty reads through a server that takes six at a time', async () => {
    const { capability, execute, server } = await overHttp({
      callLimit: { calls: 6, windowMs: 100 },
    });
    capability.wait = (ms, signal) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('stopped'));
        });
      });
    capability.rateLimitWaitsMs = [150, 300, 600];

    const answer = await execute(
      'const all = await Promise.all(Array.from({ length: 60 }, () => mcp.linear.search_spans({}))); return all.length;',
    );

    expect(answer.error).toBeUndefined();
    expect(answer.result).toBe(60);
    expect(server.toolCalls()).toBeGreaterThan(60);
  });
});
