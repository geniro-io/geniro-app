import { describe, expect, it } from 'vitest';

import {
  gatewayNotesRow,
  gatewayServerName,
  gatewayTurnServers,
  mcpGrantOptions,
  noteReason,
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
    ["Geniro's own host tool", 'mcp__geniro__memory_search'],
    [
      "Geniro's own host tool, by an older run's name",
      'mcp__geniro-0a1b2c3d__memory_search',
    ],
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

  it('names the CLI copies the registry confirms beside the server they repeat, and none beside another', () => {
    const servers = gatewayTurnServers({
      ...turn,
      names: ['linear', 'my-app'],
      toolsHidden: false,
      sameServers: [{ server: 'linear', copies: ['claude.ai Linear'] }],
    });

    expect(servers.map(({ copies }) => copies)).toEqual([
      ['claude.ai Linear'],
      undefined,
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

describe('gatewayNotesRow', () => {
  it('names a server that did not work this turn, with its reason', () => {
    const notes = [{ server: 'linear', copy: null, reason: 'not signed in' }];

    expect(gatewayNotesRow(notes)).toEqual({
      message: 'Not working this turn: linear (not signed in).',
      severity: 'warning',
      mcpNotes: notes,
    });
  });

  it('adds one sentence naming the servers whose CLI copy stays on', () => {
    expect(
      gatewayNotesRow([
        { server: 'linear', copy: 'linear', reason: 'needs sign in' },
        { server: 'notion', copy: null, reason: 'key missing' },
      ])?.message,
    ).toBe(
      'Not working this turn: linear (needs sign in), notion (key missing). The agent app’s own copy stays on for linear.',
    );
  });

  it('keeps one line however many servers failed, naming each once', () => {
    const notes = [
      { server: 'a2-dead', copy: 'a2-dead', reason: 'connection refused' },
      { server: 'a2-hang', copy: null, reason: 'no answer in 30 s' },
      { server: 'a2-dead', copy: 'a2-dead', reason: 'connection refused' },
      { server: 'a2-slow', copy: null, reason: 'slow to answer' },
    ];

    const message = gatewayNotesRow(notes)?.message;
    expect(message).toBe(
      'Not working this turn: a2-dead (connection refused), a2-hang (no answer in 30 s), a2-slow (slow to answer). The agent app’s own copy stays on for a2-dead.',
    );
    expect(gatewayNotesRow(notes)?.mcpNotes).toBe(notes);
  });

  it('names a server without a reason by its name alone', () => {
    expect(
      gatewayNotesRow([{ server: 'linear', copy: null, reason: '' }])?.message,
    ).toBe('Not working this turn: linear.');
  });

  it('is null when no server is in a note', () => {
    expect(gatewayNotesRow([])).toBeNull();
  });

  it('names a project server with its project, in both sentences', () => {
    const project = { id: 'p-1', name: 'ManifestOS' };

    expect(
      gatewayNotesRow([
        {
          server: 'codegraph',
          copy: null,
          reason: 'command not found',
          project,
        },
        {
          server: 'datadog-mcp',
          copy: 'datadog-mcp',
          reason: 'not signed in yet',
          project,
        },
      ])?.message,
    ).toBe(
      'Not working this turn: codegraph in ManifestOS (command not found), datadog-mcp in ManifestOS (not signed in yet). The agent app’s own copy stays on for datadog-mcp in ManifestOS.',
    );
  });

  it('names a global server beside a project one as it did before projects', () => {
    expect(
      gatewayNotesRow([
        { server: 'linear', copy: null, reason: 'not signed in' },
        {
          server: 'codegraph',
          copy: null,
          reason: 'command not found',
          project: { id: 'p-1', name: 'ManifestOS' },
        },
      ])?.message,
    ).toBe(
      'Not working this turn: linear (not signed in), codegraph in ManifestOS (command not found).',
    );
  });
});

describe('noteReason', () => {
  it('keeps the first clause of a status detail, lower-cased, without its full stop', () => {
    expect(
      noteReason(
        'Changed since you approved it — Geniro runs nothing until you review it',
      ),
    ).toBe('changed since you approved it');
    expect(noteReason('Not signed in.')).toBe('not signed in');
  });

  it('leaves a status word, and a name whose capitals are not a word, as they are', () => {
    expect(noteReason('needs sign in')).toBe('needs sign in');
    expect(noteReason('OAuth token expired')).toBe('OAuth token expired');
  });
});
