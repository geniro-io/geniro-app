import { describe, expect, it } from 'vitest';

import { MCP_SERVER_NAME_MAX } from '../mcp-registry.types';
import {
  blockedReasonOf,
  type CliMcpDefinition,
  cliSignInOf,
  discoveredKeyOf,
  literalSecretsOf,
  readCliMcpDefinition,
  registryFileOf,
  registryNameOf,
} from './mcp-cli-definition';

function definitionOf(raw: Record<string, unknown>): CliMcpDefinition {
  const definition = readCliMcpDefinition(raw);
  if (definition === null) {
    throw new Error(`not a server definition: ${JSON.stringify(raw)}`);
  }
  return definition;
}

describe('readCliMcpDefinition', () => {
  it("reads claude's http and sse servers, headers included", () => {
    expect(
      readCliMcpDefinition({
        type: 'http',
        url: 'https://mcp.example.com/mcp',
        headers: { 'X-Team': 'eng' },
      }),
    ).toMatchObject({
      kind: 'remote',
      url: 'https://mcp.example.com/mcp',
      transport: 'streamable-http',
      headers: { 'X-Team': 'eng' },
      keyFromEnvironment: false,
    });
    expect(
      readCliMcpDefinition({ type: 'sse', url: 'https://mcp.example.com/sse' }),
    ).toMatchObject({ transport: 'sse' });
  });

  it("reads cursor's server, which names no transport", () => {
    expect(
      readCliMcpDefinition({ url: 'https://mcp.example.com/mcp' }),
    ).toMatchObject({ kind: 'remote', transport: 'auto', headers: {} });
  });

  it("reads codex's http_headers and bearer_token_env_var", () => {
    expect(
      readCliMcpDefinition({
        url: 'https://mcp.example.com/mcp',
        http_headers: { 'X-Api-Version': '2' },
        bearer_token_env_var: 'LINEAR_TOKEN',
      }),
    ).toMatchObject({
      headers: { 'X-Api-Version': '2' },
      keyFromEnvironment: true,
    });
  });

  it("reads codex's env_http_headers as a key the CLI takes from its environment", () => {
    expect(
      readCliMcpDefinition({
        url: 'https://mcp.example.com/mcp',
        env_http_headers: { 'X-Key': 'MY_KEY' },
      }),
    ).toMatchObject({ keyFromEnvironment: true });
  });

  it('reads a command server with its string args and its env', () => {
    expect(
      readCliMcpDefinition({
        command: 'npx',
        args: ['-y', 'pkg', 3],
        env: { API_KEY: 'k' },
      }),
    ).toEqual({
      kind: 'command',
      command: 'npx',
      args: ['-y', 'pkg'],
      transport: 'auto',
      env: { API_KEY: 'k' },
      headers: {},
      keyFromEnvironment: false,
    });
  });

  it('refuses a definition that names neither an http(s) URL nor a command', () => {
    expect(readCliMcpDefinition({ type: 'http' })).toBeNull();
    expect(readCliMcpDefinition({ url: 'file:///etc/hosts' })).toBeNull();
  });
});

describe('cliSignInOf', () => {
  it('reads a remote server that sends an Authorization header as keyed', () => {
    expect(
      cliSignInOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          headers: { Authorization: 'Bearer abc' },
        }),
      ),
    ).toBe('header_key');
  });

  it('reads a remote server with no key as oauth', () => {
    expect(
      cliSignInOf(definitionOf({ url: 'https://mcp.example.com/mcp' })),
    ).toBe('oauth');
  });

  it('reads codex bearer_token_env_var as keyed', () => {
    expect(
      cliSignInOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          bearer_token_env_var: 'LINEAR_TOKEN',
        }),
      ),
    ).toBe('header_key');
  });

  it('reads a command with an API_KEY env value as env_secrets', () => {
    expect(
      cliSignInOf(definitionOf({ command: 'npx', env: { API_KEY: 'k' } })),
    ).toBe('env_secrets');
  });

  it('reads a plain command as no sign-in', () => {
    expect(
      cliSignInOf(
        definitionOf({
          command: 'node',
          args: ['server.js'],
          env: { LOG_LEVEL: 'debug' },
        }),
      ),
    ).toBe('none');
  });
});

describe('registryFileOf', () => {
  it('replaces each secret value with a mark and keeps the others', () => {
    const file = registryFileOf(
      'linear',
      definitionOf({
        type: 'http',
        url: 'https://mcp.linear.app/mcp',
        headers: {
          Authorization: 'Bearer sk-live-0123456789',
          'X-Team': 'eng',
        },
      }),
      undefined,
    );

    expect(file).toMatchObject({
      name: 'linear',
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'streamable-http',
      headers: { Authorization: { secret: true }, 'X-Team': 'eng' },
      auth: 'key',
      enabled: true,
    });
    expect(JSON.stringify(file)).not.toContain('sk-live');
  });

  it('marks a command server’s secret env value and keeps a plain one', () => {
    expect(
      registryFileOf(
        'notes',
        definitionOf({
          command: 'npx',
          env: { API_KEY: 'k-123', LOG_LEVEL: 'debug' },
        }),
        undefined,
      ),
    ).toMatchObject({
      kind: 'command',
      command: 'npx',
      env: { API_KEY: { secret: true }, LOG_LEVEL: 'debug' },
      auth: 'none',
    });
  });

  it('reads a remote server with no key as oauth', () => {
    expect(
      registryFileOf(
        'linear',
        definitionOf({ url: 'https://mcp.linear.app/mcp' }),
        undefined,
      ),
    ).toMatchObject({ auth: 'oauth' });
  });

  it('records where the server was moved from', () => {
    const movedFrom = [
      {
        cli: 'claude' as const,
        profile: null,
        scope: 'user' as const,
        name: 'linear',
      },
    ];
    expect(
      registryFileOf(
        'linear',
        definitionOf({ url: 'https://mcp.linear.app/mcp' }),
        movedFrom,
      ),
    ).toMatchObject({ movedFrom });
  });
});

describe('literalSecretsOf', () => {
  it('keeps the secret values written in a remote definition and skips ${VAR} references', () => {
    expect(
      literalSecretsOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          headers: {
            Authorization: 'Bearer sk-live-0123456789',
            'X-Api-Key': '${LINEAR_KEY}',
            'X-Team': 'eng',
          },
        }),
      ),
    ).toEqual({
      env: {},
      headers: { Authorization: 'Bearer sk-live-0123456789' },
    });
  });

  it('keeps a literal secret env value and skips a $VAR reference', () => {
    expect(
      literalSecretsOf(
        definitionOf({
          command: 'node',
          env: {
            DATABASE_URL: 'postgres://user:pw@db/app',
            TOKEN: '$GITHUB_TOKEN',
            PORT: '8080',
          },
        }),
      ),
    ).toEqual({
      env: { DATABASE_URL: 'postgres://user:pw@db/app' },
      headers: {},
    });
  });
});

describe('discoveredKeyOf', () => {
  it('is the same for one URL with or without a trailing slash', () => {
    expect(
      discoveredKeyOf(definitionOf({ url: 'https://mcp.example.com/mcp/' })),
    ).toBe(
      discoveredKeyOf(definitionOf({ url: 'https://mcp.example.com/mcp' })),
    );
  });

  it('differs for a different command line', () => {
    expect(
      discoveredKeyOf(definitionOf({ command: 'npx', args: ['-y', 'a'] })),
    ).not.toBe(
      discoveredKeyOf(definitionOf({ command: 'npx', args: ['-y', 'b'] })),
    );
  });
});

describe('registryNameOf', () => {
  it('lowercases, and turns spaces and underscores into single dashes', () => {
    expect(registryNameOf('Linear Server')).toBe('linear-server');
    expect(registryNameOf('my__tool')).toBe('my-tool');
    expect(registryNameOf('  Notion  ')).toBe('notion');
  });

  it('keeps at most 32 characters and never ends on a dash', () => {
    const name = registryNameOf(`${'a'.repeat(31)} b`);
    expect(name.length).toBeLessThanOrEqual(MCP_SERVER_NAME_MAX);
    expect(name).toBe('a'.repeat(31));
  });

  it('falls back to "server" when no usable character is left', () => {
    expect(registryNameOf('!!!')).toBe('server');
  });
});

describe('blockedReasonOf', () => {
  it('refuses the hosts that admit only clients from their own catalog', () => {
    expect(
      blockedReasonOf(definitionOf({ url: 'https://mcp.figma.com/mcp' })),
    ).toMatch(/Figma/);
    expect(
      blockedReasonOf(definitionOf({ url: 'https://mcp.slack.com/mcp' })),
    ).toMatch(/Slack/);
  });

  it('lets any other host and any command through', () => {
    expect(
      blockedReasonOf(definitionOf({ url: 'https://mcp.linear.app/mcp' })),
    ).toBeNull();
    expect(blockedReasonOf(definitionOf({ command: 'node' }))).toBeNull();
  });
});
