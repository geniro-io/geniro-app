import { describe, expect, it } from 'vitest';

import { type McpServerFile, McpServerFileSchema } from '../mcp-registry.types';
import {
  mcpServerFileText,
  type McpServerRead,
  readMcpServerText,
  secretNamesOf,
  signInOf,
} from './mcp-server-file';

function serverOf(raw: Record<string, unknown>): McpServerFile {
  return McpServerFileSchema.parse(raw);
}

function errorOf(read: McpServerRead): string {
  return read.ok ? '' : read.error;
}

const REMOTE =
  'name: linear\nkind: remote\nurl: https://mcp.linear.app/mcp\nauth: oauth\n';

describe('readMcpServerText', () => {
  it('reads a valid remote server and a valid command server', () => {
    expect(readMcpServerText(REMOTE, 'linear')).toMatchObject({
      ok: true,
      value: { name: 'linear', kind: 'remote', auth: 'oauth', enabled: true },
    });
    const command =
      'name: notes\nkind: command\ncommand: node\nargs:\n  - server.js\nenv:\n  LOG_LEVEL: debug\n';
    expect(readMcpServerText(command, 'notes')).toMatchObject({
      ok: true,
      value: { kind: 'command', command: 'node', args: ['server.js'] },
    });
  });

  it("refuses a file whose name is not the file's own name", () => {
    expect(errorOf(readMcpServerText(REMOTE, 'notion'))).toContain(
      'must be "notion"',
    );
  });

  it('refuses a remote server with no url', () => {
    expect(
      errorOf(readMcpServerText('name: linear\nkind: remote\n', 'linear')),
    ).toContain('a remote server needs a url');
  });

  it('refuses a command server that carries headers', () => {
    expect(
      errorOf(
        readMcpServerText(
          'name: notes\nkind: command\ncommand: npx\nheaders:\n  Authorization: abc\n',
          'notes',
        ),
      ),
    ).toContain('a command server has no url or headers');
  });

  it('refuses text that is not YAML', () => {
    expect(readMcpServerText('name: [unclosed', 'linear')).toMatchObject({
      ok: false,
    });
  });
});

describe('a file holding an unquoted *.example.com', () => {
  const ALIAS = `${REMOTE}headers:\n  X-Site: *.example.com\n`;

  it('is refused like any other broken file instead of failing the whole list', () => {
    expect(errorOf(readMcpServerText(ALIAS, 'linear'))).toContain(
      'needs quotes',
    );
  });

  it('is written whole when the server is saved over it', () => {
    const server = serverOf({
      name: 'linear',
      kind: 'remote',
      url: 'https://mcp.linear.app/mcp',
    });
    expect(
      readMcpServerText(mcpServerFileText(server, ALIAS), 'linear'),
    ).toMatchObject({ ok: true, value: { url: 'https://mcp.linear.app/mcp' } });
  });
});

describe('mcpServerFileText', () => {
  it("keeps a user's comment on a key the server leaves unchanged", () => {
    const existing =
      '# my own note\nname: linear\nkind: remote\nurl: https://mcp.linear.app/mcp\nauth: oauth # sign in in the browser\n';

    const text = mcpServerFileText(
      serverOf({
        name: 'linear',
        kind: 'remote',
        url: 'https://mcp.linear.app/v2/mcp',
        auth: 'oauth',
      }),
      existing,
    );

    expect(text).toContain('# sign in in the browser');
    expect(text).toContain('# my own note');
    expect(text).toContain('https://mcp.linear.app/v2/mcp');
  });

  it('removes a key the server leaves out', () => {
    const existing =
      'name: linear\nkind: remote\nurl: https://mcp.linear.app/mcp\nheaders:\n  X-Team: eng\n';

    const text = mcpServerFileText(
      serverOf({
        name: 'linear',
        kind: 'remote',
        url: 'https://mcp.linear.app/mcp',
      }),
      existing,
    );

    expect(text).not.toContain('headers');
  });
});

describe('secretNamesOf', () => {
  it('lists the header names kept in the Keychain and not the plain ones', () => {
    expect(
      secretNamesOf(
        serverOf({
          name: 'linear',
          kind: 'remote',
          url: 'https://mcp.linear.app/mcp',
          headers: { Authorization: { secret: true }, 'X-Team': 'eng' },
        }),
      ),
    ).toEqual({ env: [], headers: ['Authorization'] });
  });

  it('lists the env names kept in the Keychain', () => {
    expect(
      secretNamesOf(
        serverOf({
          name: 'notes',
          kind: 'command',
          command: 'node',
          env: { API_KEY: { secret: true }, LOG_LEVEL: 'debug' },
        }),
      ),
    ).toEqual({ env: ['API_KEY'], headers: [] });
  });
});

describe('signInOf', () => {
  it('reads each sign-in method from the file', () => {
    expect(
      signInOf(
        serverOf({
          name: 'linear',
          kind: 'remote',
          url: 'https://mcp.linear.app/mcp',
          auth: 'oauth',
        }),
      ),
    ).toBe('oauth');
    expect(
      signInOf(
        serverOf({
          name: 'linear',
          kind: 'remote',
          url: 'https://mcp.linear.app/mcp',
          headers: { Authorization: { secret: true } },
        }),
      ),
    ).toBe('header_key');
    expect(
      signInOf(
        serverOf({
          name: 'linear',
          kind: 'remote',
          url: 'https://mcp.linear.app/mcp',
          auth: 'key',
        }),
      ),
    ).toBe('header_key');
    expect(
      signInOf(
        serverOf({
          name: 'notes',
          kind: 'command',
          command: 'node',
          env: { API_KEY: { secret: true } },
        }),
      ),
    ).toBe('env_secrets');
    expect(
      signInOf(serverOf({ name: 'notes', kind: 'command', command: 'node' })),
    ).toBe('none');
  });
});
