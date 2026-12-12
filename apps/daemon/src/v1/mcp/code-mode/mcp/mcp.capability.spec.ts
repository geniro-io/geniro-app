import { afterEach, describe, expect, it } from 'vitest';

import {
  type LoopbackMcpServer,
  startLoopbackMcpServer,
} from '../../../mcp-registry/__tests__/loopback-mcp-server';
import type { McpGatewayService } from '../../../mcp-registry/services/mcp-gateway.service';
import { FakeMcpGateway } from '../../__tests__/fake-mcp-gateway';
import type { ScriptCallScope } from '../script-capability';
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
});
