import { describe, expect, it } from 'vitest';

import {
  checkDraft,
  EMPTY_DRAFT,
  headerValueOf,
  type McpServerDraft,
} from './mcp-server-draft';

describe('headerValueOf', () => {
  it('gives a bare key in Authorization the Bearer scheme, and leaves every other value as typed', () => {
    expect(headerValueOf(' authorization ', ' sk-0123 ')).toBe(
      'Bearer sk-0123',
    );
    expect(headerValueOf('Authorization', 'Token sk-0123')).toBe(
      'Token sk-0123',
    );
    expect(headerValueOf('X-Api-Key', 'sk-0123')).toBe('sk-0123');
  });

  it('sends a bare key typed in Add server as a Bearer Authorization header', () => {
    const { body } = checkDraft(
      remote({ signIn: 'key', headerValue: 'sk-0123' }),
      NO_NAMES,
    );
    expect(body).toMatchObject({
      headers: { Authorization: { value: 'Bearer sk-0123', secret: true } },
    });
  });
});

const NO_NAMES: ReadonlySet<string> = new Set();

function remote(overrides: Partial<McpServerDraft>): McpServerDraft {
  return {
    ...EMPTY_DRAFT,
    name: 'linear',
    kind: 'remote',
    url: 'https://mcp.example.test/mcp',
    ...overrides,
  };
}

function command(overrides: Partial<McpServerDraft>): McpServerDraft {
  return {
    ...EMPTY_DRAFT,
    name: 'git-tools',
    kind: 'command',
    command: 'uvx',
    args: 'git-tools\n\n--read-only',
    ...overrides,
  };
}

describe('checkDraft — name', () => {
  it('asks for a name', () => {
    expect(checkDraft(remote({ name: '  ' }), NO_NAMES).errors.name).toBe(
      'Enter a name.',
    );
  });

  it('takes lowercase letters and digits joined by single - or _', () => {
    expect(
      checkDraft(remote({ name: 'mail-2_day' }), NO_NAMES).errors.name,
    ).toBeUndefined();
    expect(
      checkDraft(remote({ name: 'Mail' }), NO_NAMES).errors.name,
    ).toBeDefined();
    expect(
      checkDraft(remote({ name: 'a--b' }), NO_NAMES).errors.name,
    ).toBeDefined();
    expect(
      checkDraft(remote({ name: 'a'.repeat(33) }), NO_NAMES).errors.name,
    ).toBeDefined();
  });

  it('refuses a name the list already has', () => {
    const check = checkDraft(remote({ name: 'linear' }), new Set(['linear']));
    expect(check.errors.name).toBe('Already in your list.');
    expect(check.body).toBeNull();
  });
});

describe('checkDraft — remote', () => {
  it('needs an http or https address', () => {
    expect(
      checkDraft(remote({ url: 'ftp://example.test' }), NO_NAMES).errors.url,
    ).toBe('Enter an http(s) address.');
  });

  it('builds an OAuth server with no header', () => {
    const check = checkDraft(remote({ signIn: 'oauth' }), NO_NAMES);
    expect(check.body).toEqual({
      name: 'linear',
      projectId: null,
      kind: 'remote',
      url: 'https://mcp.example.test/mcp',
      auth: 'oauth',
    });
  });

  it('asks for the key when the sign-in is a key in a header', () => {
    expect(
      checkDraft(remote({ signIn: 'key' }), NO_NAMES).errors.headerValue,
    ).toBe('Enter the key.');
  });

  it('sends the key as a secret header value, and no other place', () => {
    const check = checkDraft(
      remote({
        signIn: 'key',
        headerName: 'Authorization',
        headerValue: 'Bearer demo',
      }),
      NO_NAMES,
    );
    expect(check.body).toEqual({
      name: 'linear',
      projectId: null,
      kind: 'remote',
      url: 'https://mcp.example.test/mcp',
      auth: 'key',
      headers: { Authorization: { value: 'Bearer demo', secret: true } },
    });
  });
});

describe('checkDraft — command', () => {
  it('asks for the command', () => {
    expect(checkDraft(command({ command: '' }), NO_NAMES).errors.command).toBe(
      'Enter the command that starts the server.',
    );
  });

  it('takes one argument per line and drops blank lines', () => {
    const check = checkDraft(command({}), NO_NAMES);
    expect(check.body).toEqual({
      name: 'git-tools',
      projectId: null,
      kind: 'command',
      command: 'uvx',
      args: ['git-tools', '--read-only'],
      env: {},
      auth: 'none',
    });
  });

  it('marks each environment value as secret or plain, by its row', () => {
    const check = checkDraft(
      command({
        env: [
          { id: 1, name: 'TOKEN', value: 'demo-token', secret: true },
          { id: 2, name: 'REGION', value: 'eu', secret: false },
        ],
      }),
      NO_NAMES,
    );
    expect(check.body?.env).toEqual({
      TOKEN: { value: 'demo-token', secret: true },
      REGION: { value: 'eu', secret: false },
    });
  });

  it('refuses a variable name that is malformed or repeated', () => {
    const malformed = checkDraft(
      command({ env: [{ id: 1, name: '1TOKEN', value: 'x', secret: true }] }),
      NO_NAMES,
    );
    const repeated = checkDraft(
      command({
        env: [
          { id: 1, name: 'TOKEN', value: 'x', secret: true },
          { id: 2, name: 'TOKEN', value: 'y', secret: true },
        ],
      }),
      NO_NAMES,
    );
    expect(malformed.errors.env).toBeDefined();
    expect(repeated.errors.env).toBeDefined();
    expect(malformed.body).toBeNull();
  });
});
