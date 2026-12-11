import { describe, expect, it } from 'vitest';

import { MCP_SERVER_NAME_MAX } from '../mcp-registry.types';
import {
  blockedReasonOf,
  type CliMcpDefinition,
  cliSignInOf,
  discoveredKeyOf,
  displayTargetOf,
  keyInDefinitionOf,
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
  it('keeps the cwd a command definition names, and none when it names none', () => {
    expect(definitionOf({ command: './bin/tool', cwd: 'bin' }).cwd).toBe('bin');
    expect(definitionOf({ command: 'node' }).cwd).toBeUndefined();
  });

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
        false,
      ),
    ).toBe('header_key');
  });

  it('reads a remote server with no key as unknown, and as oauth only on the CLI’s sign-in record', () => {
    const definition = definitionOf({ url: 'https://mcp.example.com/mcp' });
    expect(cliSignInOf(definition, false)).toBe('unknown');
    expect(cliSignInOf(definition, true)).toBe('oauth');
  });

  it('reads a remote server whose headers are plain client settings as one with no key', () => {
    const datadog = definitionOf({
      url: 'https://mcp.datadoghq.com/v1/mcp',
      headers: {
        'X-Datadog-MCP-Referrer-Name': 'cursor-plugin',
        'X-Datadog-MCP-Referrer-Version': '0.7.19',
        'X-Datadog-MCP-Toolsets': 'core,visualizations',
      },
    });

    expect(cliSignInOf(datadog, false)).toBe('unknown');
    expect(cliSignInOf(datadog, true)).toBe('oauth');
  });

  it('reads a header named like a key, or holding a value that looks like one, as keyed', () => {
    expect(
      cliSignInOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          headers: { 'X-Api-Key': 'k1' },
        }),
        false,
      ),
    ).toBe('header_key');
    expect(
      cliSignInOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          headers: { 'X-Workspace': 'sk-live-0123456789abcdefABCDEF' },
        }),
        false,
      ),
    ).toBe('header_key');
  });

  it('keeps a remote server keyed when its key comes from the environment, a header is left empty for one, or a header names a ${VAR}', () => {
    const keyed = (raw: Record<string, unknown>) =>
      cliSignInOf(
        definitionOf({ url: 'https://mcp.example.com/mcp', ...raw }),
        false,
      );

    expect(
      keyed({
        headers: { 'X-Team': 'eng' },
        bearer_token_env_var: 'LINEAR_TOKEN',
      }),
    ).toBe('header_key');
    expect(keyed({ headers: { 'X-Team': 'eng', 'X-Api': '' } })).toBe(
      'header_key',
    );
    expect(
      keyed({ headers: { Authorization: 'Bearer ${LINEAR_TOKEN}' } }),
    ).toBe('header_key');
  });

  it('keeps a Cookie header in the Keychain', () => {
    expect(
      literalSecretsOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          headers: { Cookie: 'session=abc; theme=dark' },
        }),
      ).headers,
    ).toEqual({ Cookie: 'session=abc; theme=dark' });
  });

  it('keeps a keyed remote server keyed whatever the sign-in record says', () => {
    expect(
      cliSignInOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          headers: { Authorization: 'Bearer abc' },
        }),
        true,
      ),
    ).toBe('header_key');
  });

  it('reads codex bearer_token_env_var as keyed', () => {
    expect(
      cliSignInOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          bearer_token_env_var: 'LINEAR_TOKEN',
        }),
        false,
      ),
    ).toBe('header_key');
  });

  it('reads a command with an API_KEY env value as env_secrets', () => {
    expect(
      cliSignInOf(
        definitionOf({ command: 'npx', env: { API_KEY: 'k' } }),
        false,
      ),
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
        false,
      ),
    ).toBe('none');
  });
});

function fileOf(
  name: string,
  definition: CliMcpDefinition,
  movedFrom: Parameters<typeof registryFileOf>[3],
  needsSignIn = false,
): ReturnType<typeof registryFileOf> {
  return registryFileOf(
    name,
    definition,
    cliSignInOf(definition, needsSignIn),
    movedFrom,
  );
}

describe('registryFileOf', () => {
  it('marks a header value that looks like a key as a secret, and keeps a plain one and a ${VAR} reference as written', () => {
    const file = fileOf(
      'linear',
      definitionOf({
        type: 'http',
        url: 'https://mcp.linear.app/mcp',
        headers: {
          Authorization: 'Bearer sk-live-0123456789',
          'X-Team': 'eng',
          'X-Api-Key': '${LINEAR_KEY}',
        },
      }),
      undefined,
    );

    expect(file).toMatchObject({
      name: 'linear',
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
      transport: 'streamable-http',
      headers: {
        Authorization: { secret: true },
        'X-Team': 'eng',
        'X-Api-Key': '${LINEAR_KEY}',
      },
      auth: 'key',
      enabled: true,
    });
    expect(JSON.stringify(file)).not.toContain('sk-live');
  });

  it('moves a server whose headers are plain client settings with those settings in its file and no key to copy', () => {
    const definition = definitionOf({
      url: 'https://mcp.datadoghq.com/v1/mcp',
      headers: {
        'X-Datadog-MCP-Referrer-Name': 'cursor-plugin',
        'X-Datadog-MCP-Toolsets': 'core,visualizations',
      },
    });

    expect(fileOf('datadog', definition, undefined)).toMatchObject({
      headers: {
        'X-Datadog-MCP-Referrer-Name': 'cursor-plugin',
        'X-Datadog-MCP-Toolsets': 'core,visualizations',
      },
      auth: 'unknown',
    });
    expect(literalSecretsOf(definition)).toEqual({ env: {}, headers: {} });
  });

  it('marks a command server’s secret env value and keeps a plain one', () => {
    expect(
      fileOf(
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

  it('writes paths, flags and plain addresses into the file, and marks a value that looks like a key whatever its name', () => {
    const file = fileOf(
      'tools',
      definitionOf({
        command: 'npx',
        env: {
          WORKSPACE: '/Users/me/Projects/app',
          MODE: '--read-only',
          BASE_URL: 'https://api.example.com/v2',
          PROJECT_NAME: 'my_service_account_name_2024',
          GITHUB: 'ghp_0123456789abcdefABCDEF0123456789abcd',
          DATABASE_URL: 'postgres://app:hunter2@db.local:5432/app',
          CLIENT: 'Xk9pQ2mZr7Lw4Tn8Vb3Hc6Jd1Fg5Ys0E',
        },
      }),
      undefined,
    );

    expect(file.env).toEqual({
      WORKSPACE: '/Users/me/Projects/app',
      MODE: '--read-only',
      BASE_URL: 'https://api.example.com/v2',
      PROJECT_NAME: 'my_service_account_name_2024',
      GITHUB: { secret: true },
      DATABASE_URL: { secret: true },
      CLIENT: { secret: true },
    });
  });

  it('moves a command whose env holds only settings with no sign-in, so it needs no keys', () => {
    const definition = definitionOf({
      command: 'node',
      args: ['server.js'],
      env: { WORKSPACE: '/tmp/work', REGION: 'eu-west-1', VERBOSE: '1' },
    });

    expect(cliSignInOf(definition, false)).toBe('none');
    expect(literalSecretsOf(definition)).toEqual({ env: {}, headers: {} });
  });

  it('moves a remote server with no key as auth unknown, and as oauth on the CLI’s sign-in record', () => {
    const definition = definitionOf({ url: 'https://mcp.linear.app/mcp' });
    expect(fileOf('linear', definition, undefined)).toMatchObject({
      auth: 'unknown',
    });
    expect(fileOf('linear', definition, undefined, true)).toMatchObject({
      auth: 'oauth',
    });
  });

  it('marks the Authorization header of a codex server whose key comes from its environment', () => {
    expect(
      fileOf(
        'linear',
        definitionOf({
          url: 'https://mcp.linear.app/mcp',
          bearer_token_env_var: 'LINEAR_TOKEN',
        }),
        undefined,
      ),
    ).toMatchObject({
      headers: { Authorization: { secret: true } },
      auth: 'key',
    });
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
      fileOf(
        'linear',
        definitionOf({ url: 'https://mcp.linear.app/mcp' }),
        movedFrom,
      ),
    ).toMatchObject({ movedFrom });
  });
});

describe('literalSecretsOf', () => {
  it('keeps each literal header value that looks like a key, and skips a plain setting and a value holding a ${VAR} reference', () => {
    expect(
      literalSecretsOf(
        definitionOf({
          url: 'https://mcp.example.com/mcp',
          headers: {
            Authorization: 'Bearer sk-live-0123456789',
            'X-Api-Key': '${LINEAR_KEY}',
            'X-Auth': 'Bearer ${LINEAR_TOKEN}',
            'X-Team': 'eng',
          },
        }),
      ),
    ).toEqual({
      env: {},
      headers: {
        Authorization: 'Bearer sk-live-0123456789',
      },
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

  it("drops the plugin prefix from a plugin's server, keeping the server's own name", () => {
    expect(registryNameOf('plugin:github:github')).toBe('github');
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
    ).toBe(
      "Can't be moved: Figma allows only its approved apps. It keeps working in your CLIs.",
    );
    expect(
      blockedReasonOf(definitionOf({ url: 'https://mcp.slack.com/mcp' })),
    ).toBe(
      "Can't be moved: Slack allows only its approved apps. It keeps working in your CLIs.",
    );
  });

  it('names a command path the Mac does not hold, with the command as written', () => {
    const missing = {
      ...definitionOf({
        command: './Codex Computer Use.app/tool',
        args: ['mcp'],
      }),
      commandMissing: true,
    };

    expect(blockedReasonOf(missing)).toBe(
      'Its command ./Codex Computer Use.app/tool is not found on this Mac.',
    );
  });

  it('lets any other host and any command through', () => {
    expect(
      blockedReasonOf(definitionOf({ url: 'https://mcp.linear.app/mcp' })),
    ).toBeNull();
    expect(blockedReasonOf(definitionOf({ command: 'node' }))).toBeNull();
  });

  it('gives a reason for a command line or an address that holds a key, and marks it as one to add by hand', () => {
    expect(
      blockedReasonOf(definitionOf({ command: 'npx', args: ['--token=abc'] })),
    ).not.toBeNull();
    expect(
      blockedReasonOf(
        definitionOf({ command: 'npx', args: ['--token', 'abc'] }),
      ),
    ).not.toBeNull();
    expect(
      blockedReasonOf(definitionOf({ url: 'https://u:p@mcp.example.com/mcp' })),
    ).not.toBeNull();
    expect(
      blockedReasonOf(
        definitionOf({ url: 'https://mcp.example.com/mcp?api_key=x' }),
      ),
    ).not.toBeNull();
    expect(
      keyInDefinitionOf(definitionOf({ command: 'npx', args: ['--token=a'] })),
    ).toBe(true);
    expect(
      keyInDefinitionOf(definitionOf({ url: 'https://x.test/mcp?api_key=a' })),
    ).toBe(true);
    expect(
      keyInDefinitionOf(definitionOf({ url: 'https://mcp.figma.com/mcp' })),
    ).toBe(false);
  });
});

describe('keyInDefinitionOf — every part of an address', () => {
  const pathKey = `sk-live-${'Ab3'.repeat(11)}`;
  const userToken = `ghp_${'x7Y'.repeat(12)}`;

  it('finds a key written as a segment of the URL path', () => {
    const definition = definitionOf({
      url: `https://mcp.example.com/${pathKey}/sse`,
    });

    expect(keyInDefinitionOf(definition)).toBe(true);
    expect(blockedReasonOf(definition)).toBe(
      'Its address holds a key, so Geniro does not copy it.',
    );
  });

  it('finds a key written as the user part of the address', () => {
    expect(
      keyInDefinitionOf(
        definitionOf({ url: `https://${userToken}@mcp.example.com/mcp` }),
      ),
    ).toBe(true);
  });

  it('finds a key-looking value under a parameter of any name', () => {
    expect(
      keyInDefinitionOf(
        definitionOf({ url: `https://mcp.example.com/mcp?k=${userToken}` }),
      ),
    ).toBe(true);
  });

  it('lets a key-named parameter with no value through, since it holds no key', () => {
    expect(
      keyInDefinitionOf(
        definitionOf({ url: 'https://mcp.example.com/mcp?api_key=' }),
      ),
    ).toBe(false);
    expect(
      keyInDefinitionOf(
        definitionOf({ url: 'https://mcp.example.com/mcp?api_key=abc' }),
      ),
    ).toBe(true);
  });

  it('lets an address with ordinary path segments through', () => {
    for (const url of [
      'https://mcp.example.com/v1/sse',
      'https://mcp.example.com/mcp/sse',
      'https://mcp.example.com/v1/workspaces/acme-docs/sse',
      'https://mcp.example.com/mcp?lang=en',
    ]) {
      expect(keyInDefinitionOf(definitionOf({ url }))).toBe(false);
    }
  });

  it('masks the key in the path when it shows the address', () => {
    expect(
      displayTargetOf(
        definitionOf({ url: `https://mcp.example.com/${pathKey}/sse?q=1` }),
      ),
    ).toBe('https://mcp.example.com/•••/sse?q=1');
  });
});

describe('displayTargetOf', () => {
  it('masks the userinfo and the key parameter of an address, and keeps the rest', () => {
    const target = displayTargetOf(
      definitionOf({ url: 'https://u:p@mcp.example.com/mcp?api_key=x&q=1' }),
    );

    expect(target).toBe('https://•••@mcp.example.com/mcp?api_key=•••&q=1');
  });

  it('masks a key flag in a command line, in both its forms', () => {
    expect(
      displayTargetOf(
        definitionOf({
          command: 'npx',
          args: ['server', '--token=abc', '--token', 'def'],
        }),
      ),
    ).toBe('npx server --token=••• --token •••');
  });
});

describe('registryFileOf — a command found on this Mac', () => {
  it('writes the absolute path discovery found, not the command as the CLI wrote it', () => {
    const file = registryFileOf(
      'tool',
      {
        kind: 'command',
        command: './bin/tool',
        resolvedCommand: '/Users/me/.codex/bin/tool',
        args: ['mcp'],
        transport: 'auto',
        env: {},
        headers: {},
        keyFromEnvironment: false,
      },
      'none',
      [],
    );
    expect(file.command).toBe('/Users/me/.codex/bin/tool');
  });
});
