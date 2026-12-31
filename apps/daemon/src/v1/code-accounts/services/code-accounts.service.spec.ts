import { describe, expect, it, vi } from 'vitest';

import { fakeAccounts, fakeTools } from '../__tests__/fake-tools';

const signedIn = (login: string, active: boolean, scopes: string): string =>
  `  ✓ Logged in to github.com account ${login} (keyring)
  - Active account: ${active}
  - Git operations protocol: ssh
  - Token: gho_************************************
  - Token scopes: ${scopes}
`;

const refused = (login: string, active: boolean): string =>
  `  X Failed to log in to github.com account ${login} (keyring)
  - Active account: ${active}
  - The token in keyring is invalid.
  - To re-authenticate, run: gh auth login -h github.com
  - To forget about this account, run: gh auth logout -h github.com -u ${login}
`;

const NO_GITLAB = {
  code: 1,
  stderr:
    'No GitLab instances have been authenticated with glab. Run `glab auth login`.',
};

async function githubAccounts(
  status: { stdout?: string; stderr?: string; code?: number },
  api: { stderr?: string; code?: number } = {},
) {
  const { tools, calls } = fakeTools(
    ({ line }) =>
      line.startsWith('auth status --hostname') ? status : undefined,
    ({ line }) => (line.startsWith('api user') ? api : undefined),
    ({ tool }) => (tool === 'glab' ? NO_GITLAB : undefined),
  );
  const { github } = await fakeAccounts(tools).accounts.list();
  return { accounts: github.accounts, calls };
}

describe('CodeAccountsService: GitHub', () => {
  it('lists every account with the active one and its right to change Actions files', async () => {
    const { accounts } = await githubAccounts({
      stdout: `github.com\n${signedIn('alex-rivera', true, "'gist', 'read:org', 'repo'")}\n${signedIn('arivera-acme', false, "'gist', 'read:org', 'repo', 'workflow'")}`,
    });
    expect(accounts).toEqual([
      {
        login: 'alex-rivera',
        active: true,
        inFile: false,
        state: 'signed-in',
        workflowScope: false,
      },
      {
        login: 'arivera-acme',
        active: false,
        inFile: false,
        state: 'signed-in',
        workflowScope: true,
      },
    ]);
  });

  it('says that a login GitHub refuses stands in a file, so it is not offered as a choice', async () => {
    const { tools } = fakeTools(
      ({ line }) =>
        line.startsWith('auth status --hostname')
          ? { code: 1, stderr: `github.com\n${refused('alex-rivera', true)}` }
          : undefined,
      ({ line }) =>
        line.startsWith('api user')
          ? { code: 1, stderr: 'gh: Bad credentials (HTTP 401)' }
          : undefined,
      ({ tool }) => (tool === 'glab' ? NO_GITLAB : undefined),
    );
    const { accounts, github } = fakeAccounts(tools);
    vi.spyOn(github, 'keepsInFile').mockResolvedValue(true);
    expect((await accounts.list()).github.accounts).toMatchObject([
      { state: 'signed-out', inFile: true },
    ]);
  });

  it('has none where gh knows no account', async () => {
    const { accounts } = await githubAccounts({
      code: 1,
      stderr: 'You are not logged into any accounts on github.com\n',
    });
    expect(accounts).toEqual([]);
  });

  it('does not know them when gh answers something else than its list', async () => {
    const { accounts } = await githubAccounts({
      stdout: 'A new release of gh is available',
    });
    expect(accounts).toBeNull();
  });

  it('says signed out only when GitHub itself refused, never for a dead network', async () => {
    const status = {
      code: 1,
      stderr: `github.com\n${refused('alex-rivera', true)}`,
    };
    const online = await githubAccounts(status, {
      code: 1,
      stderr: 'gh: Bad credentials (HTTP 401)',
    });
    expect(online.accounts?.[0]?.state).toBe('signed-out');

    const offline = await githubAccounts(status, {
      code: 1,
      stderr: 'error connecting to api.github.com',
    });
    expect(offline.accounts?.[0]?.state).toBe('unread');
  });

  it('does not call an account signed out when gh gave up waiting for the Keychain', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { tools } = fakeTools(
        ({ line }) =>
          line.startsWith('auth status --hostname')
            ? { code: 1, stderr: `github.com\n${refused('alex-rivera', true)}` }
            : undefined,
        ({ line }) => {
          if (!line.startsWith('api user')) {
            return undefined;
          }
          vi.setSystemTime(Date.now() + 60_000);
          return {
            code: 4,
            stderr:
              'To get started with GitHub CLI, please run:  gh auth login',
          };
        },
        ({ line }) =>
          line === '--version' ? { stdout: 'gh version 2.108.0' } : undefined,
        ({ tool }) => (tool === 'glab' ? NO_GITLAB : undefined),
      );
      const { github } = await fakeAccounts(tools).accounts.list();
      expect(github.accounts?.[0]?.state).toBe('unread');
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks gh not to renew tokens, and an older gh without that flag', async () => {
    const { tools, calls } = fakeTools(
      ({ line }) =>
        line.endsWith('--no-refresh')
          ? { code: 1, stderr: 'unknown flag: --no-refresh' }
          : undefined,
      ({ line }) =>
        line.startsWith('auth status --hostname')
          ? { stdout: signedIn('alex-rivera', true, "'repo'") }
          : undefined,
      ({ tool }) => (tool === 'glab' ? NO_GITLAB : undefined),
    );
    const { github } = await fakeAccounts(tools).accounts.list();
    expect(github.accounts).toHaveLength(1);
    expect(
      calls.filter(({ tool }) => tool === 'gh').map(({ line }) => line),
    ).toEqual([
      'auth status --hostname github.com --no-refresh',
      'auth status --hostname github.com',
    ]);
  });

  it('keeps an account whose short-lived token only waits to be renewed', async () => {
    const { accounts } = await githubAccounts({
      code: 1,
      stdout: `github.com
  X Token for github.com account alex-rivera (keyring) has expired
  - Active account: true
  - Expiring token that gh refreshes automatically
  - To refresh it, run gh auth status (without --no-refresh)
`,
    });
    expect(accounts?.[0]).toMatchObject({
      login: 'alex-rivera',
      state: 'signed-in',
    });
  });
});

describe('CodeAccountsService: GitLab', () => {
  const servers = async (answer: { stdout?: string; stderr?: string }) => {
    const { tools } = fakeTools(
      ({ tool }) => (tool === 'gh' ? { stderr: 'not logged in' } : undefined),
      () => answer,
    );
    return (await fakeAccounts(tools).accounts.list()).gitlab;
  };

  it('lists every server with its account and whether the server still takes it', async () => {
    const { servers: listed } = await servers({
      stdout: JSON.stringify({
        hosts: [
          { host: 'gitlab.com', state: 'success', user: 'alex.rivera' },
          {
            host: 'gitlab.acme.com',
            state: 'error',
            user: 'a.rivera',
            error:
              'GET https://gitlab.acme.com/api/v4/user: 401 {message: 401 Unauthorized}',
          },
          {
            host: 'git.example.com',
            state: 'error',
            error: 'dial tcp: i/o timeout',
          },
        ],
      }),
    });
    expect(listed).toEqual([
      { host: 'gitlab.com', login: 'alex.rivera', state: 'signed-in' },
      { host: 'gitlab.acme.com', login: 'a.rivera', state: 'signed-out' },
      { host: 'git.example.com', login: null, state: 'unread' },
    ]);
  });

  it.each([
    ['no login at all', NO_GITLAB, { servers: [], state: 'ready' }],
    [
      'no answer',
      { stdout: '', stderr: '' },
      { servers: null, state: 'ready' },
    ],
    [
      'a glab without that output',
      { stderr: 'unknown flag: --output' },
      { servers: null, state: 'outdated' },
    ],
  ])('reads %s as itself', async (_case, answer, expected) => {
    const { servers: listed, tool } = await servers(answer);
    expect({ servers: listed, state: tool.state }).toEqual(expected);
  });
});
