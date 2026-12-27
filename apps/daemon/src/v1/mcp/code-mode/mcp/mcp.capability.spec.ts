import { afterEach, describe, expect, it } from 'vitest';

import type { RuntimeInfo } from '../../../../auth/runtime';
import type { AgentSessionRegistry } from '../../../agents/services/agent-session.registry';
import {
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../../../mcp-registry/__tests__/loopback-mcp-server';
import {
  McpClientPool,
  type McpServerLaunch,
} from '../../../mcp-registry/services/mcp-client-pool.service';
import type { McpGatewayService } from '../../../mcp-registry/services/mcp-gateway.service';
import { McpServerProcesses } from '../../../mcp-registry/services/mcp-server-processes.service';
import { FakeMcpGateway } from '../../__tests__/fake-mcp-gateway';
import {
  type ScriptCallScope,
  ScriptCapabilityError,
} from '../script-capability';
import { McpCapability } from './mcp.capability';

function capability(copiesOff: ReadonlyMap<string, string[]>): McpCapability {
  return new McpCapability({
    offeredNames: () => ['linear', 'notion'],
    copiesOff: () => copiesOff,
  } as unknown as McpGatewayService);
}

const CALLER = { runId: 'run-1', memberId: 'member-1' };

describe("execute's paragraph on mcp", () => {
  it('says a server stands in for the CLI copy switched off on purpose, naming only that server', () => {
    const text = capability(new Map([['linear', ['linear-cli']]])).instructions(
      CALLER,
    );

    expect(text).toContain(
      "The CLI's own copy of `linear` is switched off on purpose in this chat: use these servers through `mcp`, as the user set up, not as a way around the switch-off.",
    );
    expect(text).not.toContain('of `notion`');
  });

  it('says nothing of a switch-off when no CLI copy is off', () => {
    expect(capability(new Map()).instructions(CALLER)).not.toContain(
      'switched off',
    );
  });
});

describe('mcp.call', () => {
  const servers: LoopbackMcpServer[] = [];

  afterEach(async () => {
    await Promise.all(servers.splice(0).map((server) => server.close()));
  });

  it("answers the result of a call the server ran as an McpTask, as a script's value", async () => {
    const server = await startLoopbackMcpServer({
      tools: ['report'],
      tasks: { endsAtPoll: 2 },
    });
    servers.push(server);
    const view = new McpCapability(
      new FakeMcpGateway(
        new Map([['linear', () => new URL(server.url)]]),
      ) as unknown as McpGatewayService,
    ).forScript(CALLER);
    const scope = {
      runId: CALLER.runId,
      signal: new AbortController().signal,
      charge: () => undefined,
    } as unknown as ScriptCallScope;

    const value = await view?.functions
      .get('call')
      ?.prepare(['linear', 'report', {}], '/tmp')
      .run(scope);

    expect(value).toBe('report via task');
    expect(server.taskRequests()).toEqual([
      'tasks/get task-1',
      'tasks/get task-1',
    ]);
  });

  it('fails a call the tool answered with an error, and keeps the server it reached working', async () => {
    const server = await startLoopbackMcpServer({ errorTools: ['chart'] });
    servers.push(server);
    const pool = new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    const launch: McpServerLaunch = {
      id: 'global/amplitude',
      revision: 'rev-1',
      definition: 'file-1',
      key: 'rev-1',
      secrets: [],
      remote: { url: server.url, transport: 'streamable-http', headers: {} },
    };
    const view = new McpCapability({
      offeredNames: () => ['amplitude'],
      copiesOff: () => new Map(),
      use: async (
        _runId: string,
        _memberId: string,
        _name: string,
        work: Parameters<McpClientPool['use']>[1],
      ) => ({ value: await pool.use(launch, work) }),
    } as unknown as McpGatewayService).forScript(CALLER);
    const scope = {
      runId: CALLER.runId,
      signal: new AbortController().signal,
      charge: () => undefined,
    } as unknown as ScriptCallScope;

    try {
      const called = view?.functions
        .get('call')
        ?.prepare(['amplitude', 'chart', {}], '/tmp')
        .run(scope);

      await expect(called).rejects.toEqual(
        new ScriptCapabilityError('chart', 'failed'),
      );
      await expect(called).rejects.toMatchObject({ outcome: 'failed' });
      expect(pool.lastOutcome('global/amplitude')).toMatchObject({
        ok: true,
        error: null,
      });
    } finally {
      pool.onApplicationShutdown();
    }
  });
});

describe('mcp.describe', () => {
  it('fails for a tool the server does not have, and keeps the server it reached working', async () => {
    const server = await startLoopbackMcpServer({ tools: ['get_issue'] });
    const pool = new McpClientPool(
      new McpServerProcesses(),
      { idleMinutes: 60 } as AgentSessionRegistry,
      { version: 'test' } as RuntimeInfo,
    );
    const view = new McpCapability({
      offeredNames: () => ['linear'],
      copiesOff: () => new Map(),
      use: async (
        _runId: string,
        _memberId: string,
        _name: string,
        work: Parameters<McpClientPool['use']>[1],
      ) => ({
        value: await pool.use(
          {
            id: 'global/linear',
            revision: 'rev-1',
            definition: 'file-1',
            key: 'rev-1',
            secrets: [],
            remote: {
              url: server.url,
              transport: 'streamable-http',
              headers: {},
            },
          },
          work,
        ),
      }),
    } as unknown as McpGatewayService).forScript(CALLER);

    try {
      await expect(
        view?.functions
          .get('describe')
          ?.prepare(['linear', 'save_issue'], '/tmp')
          .run({
            runId: CALLER.runId,
            signal: new AbortController().signal,
            charge: () => undefined,
          } as unknown as ScriptCallScope),
      ).rejects.toEqual(
        new ScriptCapabilityError(
          'linear has no tool save_issue. Closest:\n- get_issue — get_issue tool',
        ),
      );
      expect(pool.lastOutcome('global/linear')).toMatchObject({
        ok: true,
        error: null,
      });
    } finally {
      pool.onApplicationShutdown();
      await server.close();
    }
  });
});
