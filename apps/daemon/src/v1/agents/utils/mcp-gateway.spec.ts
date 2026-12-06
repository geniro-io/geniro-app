import { describe, expect, it } from 'vitest';

import {
  gatewayServerName,
  gatewayTurnServers,
  mcpGrantOptions,
  parseGatewayToolName,
} from './mcp-gateway';

describe('gatewayServerName', () => {
  it('names a registry server geniro_<name>, the name its CLI lists it under', () => {
    expect(gatewayServerName('linear')).toBe('geniro_linear');
    expect(gatewayServerName('my-app_2')).toBe('geniro_my-app_2');
  });
});

describe('parseGatewayToolName', () => {
  it('reads the registry server and the tool of a gateway call', () => {
    expect(parseGatewayToolName('mcp__geniro_linear__list_issues')).toEqual({
      server: 'linear',
      tool: 'list_issues',
    });
  });

  it('keeps - and _ inside a server name', () => {
    expect(parseGatewayToolName('mcp__geniro_my-app_2__run')).toEqual({
      server: 'my-app_2',
      tool: 'run',
    });
  });

  it('ends the server at the first __, so a tool name may hold __', () => {
    expect(parseGatewayToolName('mcp__geniro_linear__issues__search')).toEqual({
      server: 'linear',
      tool: 'issues__search',
    });
  });

  it.each([
    ["Geniro's own host tool", 'mcp__geniro-0a1b2c3d__memory_search'],
    ["a CLI's own copy of a server", 'mcp__linear__list_issues'],
    ['a built-in tool', 'Bash'],
    ['a gateway call with no tool', 'mcp__geniro_linear__'],
    ['an upper-case server name', 'mcp__geniro_Linear__list'],
    ['a doubled separator in the server name', 'mcp__geniro_linear--x__list'],
  ])('is null for %s', (_label, toolName) => {
    expect(parseGatewayToolName(toolName)).toBeNull();
  });
});

describe('gatewayTurnServers', () => {
  const turn = {
    port: 47123,
    hostEndpoint: '/v1/mcp/run-1/member-1',
    token: 'turn-token',
  };

  it("serves each name on its own route of the member's endpoint, opened by the turn token", () => {
    expect(
      gatewayTurnServers({
        ...turn,
        names: ['linear', 'my-app'],
        toolsHidden: false,
      }),
    ).toEqual([
      {
        serverName: 'geniro_linear',
        url: 'http://127.0.0.1:47123/v1/mcp/run-1/member-1/servers/geniro_linear',
        token: 'turn-token',
      },
      {
        serverName: 'geniro_my-app',
        url: 'http://127.0.0.1:47123/v1/mcp/run-1/member-1/servers/geniro_my-app',
        token: 'turn-token',
      },
    ]);
  });

  it('adds ?tools=hidden only when the tools are reached through execute', () => {
    const [hidden] = gatewayTurnServers({
      ...turn,
      names: ['linear'],
      toolsHidden: true,
    });
    const [open] = gatewayTurnServers({
      ...turn,
      names: ['linear'],
      toolsHidden: false,
    });

    expect(hidden?.url).toBe(
      'http://127.0.0.1:47123/v1/mcp/run-1/member-1/servers/geniro_linear?tools=hidden',
    );
    expect(open?.url).not.toContain('?');
  });

  it('offers no server to a turn that names none', () => {
    expect(
      gatewayTurnServers({ ...turn, names: [], toolsHidden: false }),
    ).toEqual([]);
  });
});

describe('mcpGrantOptions', () => {
  it('offers a gateway call two answers: this tool, or its whole server', () => {
    expect(mcpGrantOptions('mcp__geniro_linear__list_issues')).toEqual([
      {
        id: 'geniro:mcp-tool',
        label: 'Allow this tool in this chat',
        allow: true,
        scope: 'session',
      },
      {
        id: 'geniro:mcp-server',
        label: 'Allow linear in this chat',
        allow: true,
        scope: 'session',
      },
    ]);
  });

  it.each([
    'mcp__linear__list_issues',
    'mcp__geniro-0a1b2c3d__memory_search',
    'Bash',
  ])('offers nothing for %s', (toolName) => {
    expect(mcpGrantOptions(toolName)).toEqual([]);
  });
});
