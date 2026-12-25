import { describe, expect, it } from 'vitest';

import { aRegistryServer } from '../__fixtures__/mcp-registry';
import {
  checkDraft,
  definitionJsonOf,
  draftOfServer,
  editBodyOf,
  editEnvRow,
  EMPTY_DRAFT,
  type EnvDraft,
  formFits,
  headerValueOf,
  inputOfJson,
  type McpServerDraft,
  serverJsonOf,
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

  it('keeps a variable typed as the key in the file, so it is filled when the server starts', () => {
    const { body } = checkDraft(
      remote({ signIn: 'key', headerValue: '${LINEAR_KEY}' }),
      NO_NAMES,
    );
    expect(body).toMatchObject({
      headers: {
        Authorization: { value: 'Bearer ${LINEAR_KEY}', secret: false },
      },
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

describe('editEnvRow — Secret follows a key-like name', () => {
  const blank: EnvDraft = {
    id: 1,
    name: '',
    value: '',
    secret: false,
    secretTouched: false,
  };

  it('ticks Secret for a name that looks like a key as it is typed, and unticks it when the name stops looking like one', () => {
    let row = blank;
    for (const name of ['G', 'GI', 'GITHUB_TOKEN']) {
      row = editEnvRow(row, { name });
    }
    expect(row.secret).toBe(true);
    expect(editEnvRow(row, { name: 'GITHUB_TOK' }).secret).toBe(false);
  });

  it('keeps Secret as the user set it by hand, whatever the name does next', () => {
    let row = editEnvRow(blank, { name: 'GITHUB_TOKEN' });
    row = editEnvRow(row, { secret: false });
    row = editEnvRow(row, { name: 'GITHUB_TOKEN_OLD' });
    expect(row.secret).toBe(false);
    expect(row.secretTouched).toBe(true);
  });

  it('ticks Secret for a value that looks like a key under a plain name, and leaves it off for a path, a flag or a plain address', () => {
    const named = editEnvRow(blank, { name: 'GITHUB' });
    expect(
      editEnvRow(named, { value: 'ghp_0123456789abcdefABCDEF0123456789abcd' })
        .secret,
    ).toBe(true);
    for (const value of [
      '/Users/me/Projects/app',
      '--read-only',
      'https://api.example.com/v2',
    ]) {
      expect(editEnvRow(named, { value }).secret).toBe(false);
    }
  });
});

describe('checkDraft — name', () => {
  it('asks for a name', () => {
    expect(checkDraft(remote({ name: '  ' }), NO_NAMES).errors.name).toBe(
      'Enter a name.',
    );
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
          {
            id: 1,
            name: 'TOKEN',
            value: 'demo-token',
            secret: true,
            secretTouched: false,
          },
          {
            id: 2,
            name: 'REGION',
            value: 'eu',
            secret: false,
            secretTouched: false,
          },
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
      command({
        env: [
          {
            id: 1,
            name: '1TOKEN',
            value: 'x',
            secret: true,
            secretTouched: false,
          },
        ],
      }),
      NO_NAMES,
    );
    const repeated = checkDraft(
      command({
        env: [
          {
            id: 1,
            name: 'TOKEN',
            value: 'x',
            secret: true,
            secretTouched: false,
          },
          {
            id: 2,
            name: 'TOKEN',
            value: 'y',
            secret: true,
            secretTouched: false,
          },
        ],
      }),
      NO_NAMES,
    );
    expect(malformed.errors.env).toBeDefined();
    expect(repeated.errors.env).toBeDefined();
    expect(malformed.body).toBeNull();
  });
});

describe('the editor of a server in Geniro', () => {
  const keyed = aRegistryServer({
    name: 'notion',
    kind: 'remote',
    target: 'https://mcp.notion.com/mcp',
    definition: {
      kind: 'remote',
      url: 'https://mcp.notion.com/mcp',
      headers: { Authorization: { secret: true } },
      auth: 'key',
    },
    secretNames: { env: [], headers: ['Authorization'] },
  });
  const command = aRegistryServer({
    name: 'gh',
    kind: 'command',
    definition: {
      kind: 'command',
      command: 'npx',
      args: ['-y', 'gh-mcp'],
      env: { GITHUB_TOKEN: { secret: true }, MODE: 'dev' as never },
      auth: 'none',
    },
    secretNames: { env: ['GITHUB_TOKEN'], headers: [] },
  });

  it('fills the form from the definition, with a kept key left empty and saved as kept', () => {
    const draft = draftOfServer(keyed);
    expect(draft).toMatchObject({
      url: 'https://mcp.notion.com/mcp',
      signIn: 'key',
      headerName: 'Authorization',
      headerValue: '',
    });
    const { body } = checkDraft(draft, new Set(), keyed.secretNames);
    expect(body?.headers).toEqual({
      Authorization: { value: null, secret: true },
    });
    expect(editBodyOf(body!, 'h-1')).toMatchObject({
      baseHash: 'h-1',
      kind: 'remote',
    });
    expect(editBodyOf(body!, 'h-1')).not.toHaveProperty('name');
  });

  it('sends the name a renamed key is stored under, so the Keychain value goes with it', () => {
    const draft = draftOfServer(command);
    const [token, ...rest] = draft.env;
    const { body } = checkDraft(
      { ...draft, env: [editEnvRow(token!, { name: 'GH_TOKEN' }), ...rest] },
      new Set(),
      command.secretNames,
    );
    expect(body?.env).toEqual({
      GH_TOKEN: { value: null, secret: true, storedAs: 'GITHUB_TOKEN' },
      MODE: { value: 'dev', secret: false },
    });
  });

  it('makes a key typed over a variable reference a Secret', () => {
    const [row] = draftOfServer(
      aRegistryServer({
        name: 'gh',
        kind: 'command',
        definition: {
          kind: 'command',
          command: 'npx',
          env: { GITHUB_TOKEN: '${GITHUB_TOKEN}' as never },
          auth: 'none',
        },
      }),
    ).env;
    expect(row).toMatchObject({ value: '${GITHUB_TOKEN}', secret: false });
    expect(editEnvRow(row!, { value: 'ghp_0123456789abcdef' }).secret).toBe(
      true,
    );
  });

  it('still asks for a key a new server has none of', () => {
    const { errors } = checkDraft(
      { ...draftOfServer(keyed), headerName: 'X-Other' },
      new Set(),
      keyed.secretNames,
    );
    expect(errors.headerValue).toBe('Enter the key.');
  });

  it('shows a kept secret as {"secret": true} in JSON and never a value', () => {
    const json = serverJsonOf(command);
    expect(JSON.parse(json)).toEqual({
      command: 'npx',
      args: ['-y', 'gh-mcp'],
      env: { GITHUB_TOKEN: { secret: true }, MODE: 'dev' },
    });
    expect(JSON.parse(definitionJsonOf(draftOfServer(keyed)))).toEqual({
      url: 'https://mcp.notion.com/mcp',
      auth: 'key',
      headers: { Authorization: { secret: true } },
    });
  });

  it('reads {"secret": true} as kept, and a header or env value that looks like a key as a secret, a plain one as written', () => {
    const { body, error } = inputOfJson(
      JSON.stringify({
        command: 'npx',
        env: {
          GITHUB_TOKEN: { secret: true },
          MODE: 'dev',
          API_KEY: 'sk-live-0123456789abcdef0123',
        },
      }),
      'gh',
      command.secretNames,
    );
    expect(error).toBeNull();
    expect(body?.env).toEqual({
      GITHUB_TOKEN: { value: null, secret: true },
      MODE: { value: 'dev', secret: false },
      API_KEY: { value: 'sk-live-0123456789abcdef0123', secret: true },
    });
    const remote = inputOfJson(
      JSON.stringify({
        url: 'https://mcp.notion.com/mcp',
        headers: {
          Authorization: 'sk-new',
          'X-Datadog-MCP-Toolsets': 'all',
          'X-Workspace': 'sk-live-0123456789abcdef0123',
        },
        auth: 'key',
      }),
      'notion',
    );
    expect(remote.body?.headers).toEqual({
      Authorization: { value: 'Bearer sk-new', secret: true },
      'X-Datadog-MCP-Toolsets': { value: 'all', secret: false },
      'X-Workspace': { value: 'sk-live-0123456789abcdef0123', secret: true },
    });
  });

  it('refuses a kept secret the Keychain has no value for, an unknown field and a server that is both kinds', () => {
    expect(
      inputOfJson(
        JSON.stringify({ command: 'x', env: { A_TOKEN: { secret: true } } }),
        'gh',
      ).error,
    ).toBe('A_TOKEN has no value in the Keychain yet: write it as a string.');
    expect(inputOfJson('{"command":"x","oops":1}', 'gh').error).toBe(
      'Unknown field "oops".',
    );
    expect(
      inputOfJson('{"command":"x","url":"https://a.test"}', 'gh').error,
    ).toBe('Give either "url" or "command", not both.');
    expect(inputOfJson('{not json', 'gh').error).toMatch(/^Not valid JSON/);
  });

  it('keeps a definition the form cannot show for the JSON view', () => {
    expect(formFits(keyed)).toBe(true);
    expect(
      formFits(
        aRegistryServer({
          definition: {
            kind: 'remote',
            url: 'https://a.test/mcp',
            transport: 'sse',
            auth: 'none',
          },
        }),
      ),
    ).toBe(false);
  });
});
