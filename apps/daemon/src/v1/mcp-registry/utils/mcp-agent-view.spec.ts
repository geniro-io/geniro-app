import { describe, expect, it } from 'vitest';

import type { McpRegistryServer, McpServerFile } from '../mcp-registry.types';
import {
  maskedTarget,
  MCP_HIDDEN_VALUE,
  saveInputOf,
  serverViewOf,
} from './mcp-agent-view';

function server(over: Partial<McpRegistryServer> = {}): McpRegistryServer {
  return {
    id: 'global/docs',
    scope: 'global',
    projectId: null,
    name: 'docs',
    kind: 'remote',
    target: 'https://mcp.example.com/mcp',
    signIn: 'none',
    approval: 'approved',
    status: 'ready',
    detail: null,
    hash: 'h1',
    text: '',
    definition: null,
    approvedText: null,
    secretNames: { env: [], headers: [] },
    secretsMissing: [],
    movedFrom: [],
    cliCopyOff: false,
    toolCount: 2,
    promptCount: null,
    resourceCount: null,
    lastCheckedAt: null,
    signedIn: false,
    ...over,
  };
}

describe('maskedTarget', () => {
  it('masks the password of a URL and keeps the address', () => {
    expect(maskedTarget('https://user:hunter2@mcp.example.com/mcp')).toBe(
      `https://user:${MCP_HIDDEN_VALUE}@mcp.example.com/mcp`,
    );
  });

  it('masks a key-named query value and keeps the other parameters', () => {
    expect(
      maskedTarget('https://mcp.example.com/mcp?api_key=abc123&lang=en'),
    ).toBe('https://mcp.example.com/mcp?api_key=***&lang=en');
  });

  it('masks the value after a key-named flag', () => {
    expect(maskedTarget('npx server --api-key s3cr3t-value-123')).toBe(
      'npx server --api-key ***',
    );
  });

  it('masks the value of a NAME=secret pair', () => {
    expect(maskedTarget('node run.js API_TOKEN=abc')).toBe(
      'node run.js API_TOKEN=***',
    );
  });

  it('leaves ordinary paths and flags as they are', () => {
    const target = '/usr/local/bin/node ./server.js --port 8080 --verbose';

    expect(maskedTarget(target)).toBe(target);
  });
});

describe('saveInputOf', () => {
  it('refuses a command and a url together', () => {
    expect(
      saveInputOf(
        {
          name: 'docs',
          command: 'npx',
          url: 'https://mcp.example.com/mcp',
        },
        null,
      ),
    ).toEqual({
      ok: false,
      code: 'INVALID_ARGS',
      message: 'give a command or a url, not both',
    });
  });

  it('refuses a new server with neither a command nor a url', () => {
    expect(saveInputOf({ name: 'docs' }, null)).toEqual({
      ok: false,
      code: 'INVALID_ARGS',
      message: 'a new server needs a command or a url',
    });
  });

  it('refuses a key written into the arguments', () => {
    expect(
      saveInputOf(
        {
          name: 'docs',
          command: 'node',
          args: ['--api-key', `sk-${'a'.repeat(24)}`],
        },
        null,
      ),
    ).toMatchObject({ ok: false, code: 'KEY_IN_ARGUMENTS' });
  });

  it('refuses a key written into the url', () => {
    expect(
      saveInputOf(
        { name: 'docs', url: 'https://mcp.example.com/mcp?token=abc123' },
        null,
      ),
    ).toMatchObject({ ok: false, code: 'KEY_IN_ARGUMENTS' });
  });

  it.each([
    ['a key-named env name', { API_KEY: 'x' }],
    ['a key-shaped env value', { LOG_LEVEL: `sk-${'b'.repeat(24)}` }],
  ])('refuses %s', (_case, env) => {
    expect(
      saveInputOf({ name: 'docs', command: 'node', env }, null),
    ).toMatchObject({ ok: false, code: 'KEY_IN_ARGUMENTS' });
  });

  it('refuses a name given in both env and secret_env', () => {
    expect(
      saveInputOf(
        {
          name: 'docs',
          command: 'node',
          env: { FOO: 'bar' },
          secretEnv: ['FOO'],
        },
        null,
      ),
    ).toEqual({
      ok: false,
      code: 'INVALID_ARGS',
      message: 'FOO is both in env and in secret_env',
    });
  });

  it('turns secret_env names into kept secrets, never values', () => {
    expect(
      saveInputOf(
        { name: 'docs', command: 'npx', secretEnv: ['API_TOKEN'] },
        null,
      ),
    ).toMatchObject({
      ok: true,
      input: { env: { API_TOKEN: { value: null, secret: true } } },
    });
  });

  it('keeps the stored key and the settings when only the arguments change', () => {
    const current: McpServerFile = {
      name: 'docs',
      kind: 'command',
      command: 'node',
      args: ['a.js'],
      env: { MODE: 'prod', API_KEY: { secret: true } },
      auth: 'key',
      enabled: true,
    };

    expect(saveInputOf({ name: 'docs', args: ['b.js'] }, current)).toEqual({
      ok: true,
      input: {
        kind: 'command',
        command: 'node',
        args: ['b.js'],
        env: {
          MODE: { value: 'prod', secret: false },
          API_KEY: { value: null, secret: true },
        },
        auth: 'key',
        enabled: true,
      },
    });
  });
});

describe('serverViewOf', () => {
  it('shows the target masked and names only the keys still missing', () => {
    const view = serverViewOf(
      server({
        target: 'https://mcp.example.com/mcp?token=abc123',
        secretsMissing: ['API_KEY'],
      }),
      null,
      null,
      () => 'Work',
    );

    expect(view.target).toBe('https://mcp.example.com/mcp?token=***');
    expect(view.keysMissing).toEqual(['API_KEY']);
  });

  it('names a CLI profile by its name and an unnamed one as default', () => {
    const view = serverViewOf(
      server({
        movedFrom: [
          {
            cli: 'claude',
            profile: '/profiles/work',
            scope: 'user',
            name: 'docs',
            on: true,
          },
          { cli: 'codex', profile: null, scope: 'user', name: 'docs' },
        ],
      }),
      null,
      null,
      () => 'Work',
    );

    expect(view.cliCopies).toEqual([
      { cli: 'claude', profile: 'Work', on: true },
      { cli: 'codex', profile: 'default', on: false },
    ]);
  });
});
