import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import { environment } from '../../../environments';
import type { ManagedCommandResult } from '../../agents/utils/managed-command';
import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
import {
  fakeAccounts,
  fakeTools,
  type ToolCall,
} from '../__tests__/fake-tools';
import type { CodeSignInService } from './code-sign-in.service';

/** A `gh` whose sign-in waits until the test ends it. */
function world(
  active: string | null,
  {
    status = '',
    api = {},
    switchTo = (login) => login,
  }: {
    status?: string;
    api?: Partial<ManagedCommandResult>;
    /** Whom `gh` works as after it was told to switch; null for a switch it fails. */
    switchTo?: (login: string) => string | null;
  } = {},
) {
  const state = { active };
  const logins: {
    call: ToolCall;
    end: (result: Partial<ManagedCommandResult>) => void;
  }[] = [];
  const { tools, calls } = fakeTools(
    ({ line }) =>
      line.startsWith('config get user')
        ? { stdout: `${state.active ?? ''}\n` }
        : undefined,
    ({ line }) => {
      if (!line.startsWith('auth switch')) {
        return undefined;
      }
      const next = switchTo(line.split(' ').at(-1) ?? '');
      state.active = next ?? state.active;
      return next === null ? { code: 1, stderr: 'keyring is locked' } : {};
    },
    ({ line }) =>
      line.startsWith('auth status') ? { stderr: status } : undefined,
    ({ line }) => (line.startsWith('api user') ? api : undefined),
    (call) =>
      call.line.startsWith('auth login')
        ? new Promise((resolve) => {
            logins.push({ call, end: resolve });
            call.signal?.addEventListener('abort', () =>
              resolve({ code: null }),
            );
            call.onOutput?.(
              '! First copy your one-time code: WDJB-MJHT',
              'stderr',
            );
            call.onOutput?.(
              'Open this URL to continue in your web browser: https://github.com/login/device',
              'stderr',
            );
          })
        : undefined,
  );
  const service = fakeAccounts(tools).signIns;
  const succeed = (login: string): void => {
    logins[0]?.call.onOutput?.(`✓ Logged in as ${login}`, 'stderr');
    state.active = login;
    logins[0]?.end({ code: 0 });
  };
  const switches = (): string[] =>
    calls
      .map(({ line }) => line)
      .filter((line) => line.startsWith('auth switch'));
  return { service, state, logins, calls, succeed, switches };
}

const settled = async (service: CodeSignInService, id: string) => {
  await vi.waitFor(() => expect(service.status(id).status).not.toBe('waiting'));
  return service.status(id);
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  clearSecrets();
});

describe('CodeSignInService: a one-time code', () => {
  it('shows the code and its page, and asks for the right to change Actions files', async () => {
    const { service, logins } = world('alex-rivera');
    expect(await service.start({ host: 'github' })).toMatchObject({
      status: 'waiting',
      code: 'WDJB-MJHT',
      url: 'https://github.com/login/device',
    });
    expect(logins[0]?.call.line).toBe(
      'auth login --hostname github.com --web --skip-ssh-key --scopes workflow',
    );
  });

  it('joins the sign-in that already waits for that host', async () => {
    const { service, logins } = world(null);
    const first = await service.start({ host: 'github' });
    const second = await service.start({ host: 'github' });
    expect(second.id).toBe(first.id);
    expect(logins).toHaveLength(1);
  });

  it('gives gh back the account that was active, once the new one is in', async () => {
    const { service, succeed, switches } = world('alex-rivera');
    const { id } = await service.start({ host: 'github' });
    succeed('arivera-acme');
    expect(await settled(service, id)).toMatchObject({ status: 'done' });
    expect(switches()).toEqual([
      'auth switch --hostname github.com --user alex-rivera',
    ]);
  });

  it('keeps the account the user switched to in Terminal while the code waited', async () => {
    const { service, state, succeed, switches } = world('alex-rivera');
    const { id } = await service.start({ host: 'github' });
    state.active = 'third-account';
    await vi.advanceTimersByTimeAsync(5_000);
    succeed('arivera-acme');
    await settled(service, id);
    expect(switches()).toEqual([
      'auth switch --hostname github.com --user third-account',
    ]);
  });

  it('leaves an account chosen in Terminal just as the sign-in ended', async () => {
    const { service, state, succeed, switches } = world('alex-rivera');
    const { id } = await service.start({ host: 'github' });
    succeed('arivera-acme');
    state.active = 'third-account';
    await settled(service, id);
    expect(switches()).toEqual([]);
    expect(state.active).toBe('third-account');
  });

  it('says that gh now works as the new account when it would not go back, and how to', async () => {
    const { service, succeed, switches } = world('alex-rivera', {
      switchTo: () => null,
    });
    const { id } = await service.start({ host: 'github' });
    succeed('arivera-acme');
    const session = await settled(service, id);
    expect(session.status).toBe('done');
    expect(session.message).toContain('gh auth switch --user alex-rivera');
    expect(switches()).toHaveLength(2);
  });

  describe('when gh says the account that was active is signed out', () => {
    const status = `github.com
  X Failed to log in to github.com account alex-rivera (keyring)
  - Active account: true
  - The token in keyring is invalid.
`;
    const restored = 'auth switch --hostname github.com --user alex-rivera';

    it('leaves the new account active once GitHub itself refuses the old one', async () => {
      const { service, succeed, switches } = world('alex-rivera', {
        status,
        api: { code: 1, stderr: 'gh: Bad credentials (HTTP 401)' },
      });
      const { id } = await service.start({ host: 'github' });
      succeed('arivera-acme');
      await settled(service, id);
      expect(switches()).toEqual([
        restored,
        'auth switch --hostname github.com --user arivera-acme',
      ]);
    });

    it('says so when gh would not take the new account then', async () => {
      const { service, succeed, switches } = world('alex-rivera', {
        status,
        api: { code: 1, stderr: 'gh: Bad credentials (HTTP 401)' },
        switchTo: (login) => (login === 'alex-rivera' ? login : null),
      });
      const { id } = await service.start({ host: 'github' });
      succeed('arivera-acme');
      const session = await settled(service, id);
      expect(session.status).toBe('done');
      expect(session.message).toContain('gh auth switch --user arivera-acme');
      expect(switches()).toHaveLength(3);
    });

    it('still gives gh back the old one while GitHub does not answer', async () => {
      const { service, succeed, switches } = world('alex-rivera', {
        status,
        api: { code: 1, stderr: 'error connecting to api.github.com' },
      });
      const { id } = await service.start({ host: 'github' });
      succeed('arivera-acme');
      await settled(service, id);
      expect(switches()).toEqual([restored]);
    });
  });

  it.each([
    ['the same account again', 'alex-rivera', 'alex-rivera'],
    ['the first account of all', null, 'alex-rivera'],
  ])('switches nothing for %s', async (_case, active, login) => {
    const { service, succeed, switches } = world(active);
    const { id } = await service.start({ host: 'github' });
    succeed(login);
    expect(await settled(service, id)).toMatchObject({ status: 'done' });
    expect(switches()).toEqual([]);
  });

  it('ends the sign-in on Cancel, and switches nothing', async () => {
    const { service, logins, switches } = world('alex-rivera');
    const { id } = await service.start({ host: 'github' });
    expect(service.cancel(id).status).toBe('cancelled');
    expect(logins[0]?.call.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(service.status(id)).toMatchObject({
      status: 'cancelled',
      code: null,
    });
    expect(switches()).toEqual([]);
  });

  it.each<[string, Partial<ManagedCommandResult>, string]>([
    ['the code lapsing', { code: null, timedOut: true }, 'timed-out'],
    ['a refusal', { code: 1 }, 'failed'],
  ])('switches nothing after %s', async (_case, result, status) => {
    const { service, logins, switches } = world('alex-rivera');
    const { id } = await service.start({ host: 'github' });
    logins[0]?.end(result);
    expect(await settled(service, id)).toMatchObject({ status });
    expect(switches()).toEqual([]);
  });

  it.each([
    ['on a server', true],
    ['on a Mac, which asks its owner first,', false],
  ])('has git go by the GitLab sign-in too %s', async (_, windowless) => {
    const was = environment.windowless;
    onTestFinished(() => void Object.assign(environment, { windowless: was }));
    Object.assign(environment, { windowless });
    const { tools, calls } = fakeTools(() => ({ code: 1 }));
    await fakeAccounts(tools).signIns.start({
      host: 'gitlab',
      server: 'gitlab.com',
    });
    const line = calls.find(({ line }) => line.startsWith('auth login'))!.line;
    expect(line.includes('--setup-git-credential-helper')).toBe(windowless);
    expect(line.includes('--git-protocol https')).toBe(windowless);
  });

  it('tells of a GitLab server once it is signed in to, and of none that refused', async () => {
    const told: [number, string][] = [];
    for (const code of [1, 0]) {
      const service = fakeAccounts(fakeTools(() => ({ code })).tools).signIns;
      service.onGitlabSignedIn((server) => void told.push([code, server]));
      const { id } = await service.start({
        host: 'gitlab',
        server: 'gitlab.com',
      });
      await settled(service, id);
    }
    expect(told).toEqual([[0, 'gitlab.com']]);
  });

  it('says that an older GitLab server signs in with a token instead', async () => {
    const { tools } = fakeTools((call) => {
      call.onOutput?.(
        'no device authorization endpoint on gitlab.acme.com (it needs GitLab 17.9 or later); check the hostname and subfolder, or use --web',
        'stderr',
      );
      return { code: 1 };
    });
    const service = fakeAccounts(tools).signIns;
    const { id } = await service.start({
      host: 'gitlab',
      server: 'gitlab.acme.com',
    });
    expect(await settled(service, id)).toMatchObject({
      status: 'failed',
      needsToken: true,
    });
  });
});

describe('CodeSignInService: a GitLab access token', () => {
  const TOKEN = 'glpat-abcdefghij0123456789';
  type Row = { state: string; error?: string };
  const WORKS: Row = { state: 'success' };
  const REFUSED: Row = { state: 'error', error: '401 Unauthorized' };
  const SILENT: Row = { state: 'error', error: 'dial tcp: i/o timeout' };

  /** `before` and `after`: what `glab` says of the server until it is handed a token, and from then on. */
  const signIn = async (
    before: Row | null,
    after: Row = WORKS,
    token = TOKEN,
  ) => {
    let row = before;
    let shownMeanwhile = '';
    const { tools, calls } = fakeTools(
      ({ line }) =>
        line.startsWith('auth status')
          ? row === null
            ? {
                code: 1,
                stderr:
                  'No GitLab instances have been authenticated with glab. Run `glab auth login`.',
              }
            : {
                stdout: JSON.stringify({
                  hosts: [{ host: 'gitlab.acme.com', ...row }],
                }),
              }
          : undefined,
      ({ line }) => {
        if (line.startsWith('auth login')) {
          row = after;
          shownMeanwhile = redactSecrets(`token=${TOKEN}`);
        }
        return {};
      },
    );
    const service = fakeAccounts(tools).signIns;
    const result = await service.signInWithToken({
      server: 'gitlab.acme.com',
      token,
    });
    const lines = calls.map(({ line }) => line);
    return { result, calls, lines, shownMeanwhile: () => shownMeanwhile };
  };
  const LOGIN = 'auth login --hostname gitlab.acme.com --stdin';

  it.each([
    ['a server new to glab', null],
    ['one that refused the login it had', REFUSED],
  ])(
    'hands the token to glab on stdin alone for %s, masks it meanwhile and then forgets it',
    async (_case, before) => {
      const { result, calls, lines, shownMeanwhile } = await signIn(before);
      expect(result).toEqual({ ok: true, message: null });
      expect(calls.find(({ line }) => line === LOGIN)?.stdin).toBe(
        `${TOKEN}\n`,
      );
      expect(lines.join('\n')).not.toContain(TOKEN);
      expect(shownMeanwhile()).not.toContain(TOKEN);
      expect(redactSecrets(TOKEN)).toBe(TOKEN);
    },
  );

  it.each([
    ['works', WORKS],
    ['may work, on a server that does not answer', SILENT],
  ])('never replaces a login that %s', async (_case, before) => {
    const { result, lines } = await signIn(before);
    expect(result.ok).toBe(false);
    expect(lines.filter((line) => !line.startsWith('auth status'))).toEqual([]);
  });

  it('takes one token at a time for a server, so a second never undoes the first', async () => {
    let row: Row | null = null;
    const { tools, calls } = fakeTools(({ line }) => {
      if (line.startsWith('auth login')) {
        row = WORKS;
      }
      return line.startsWith('auth status')
        ? row === null
          ? {
              code: 1,
              stderr:
                'No GitLab instances have been authenticated with glab. Run `glab auth login`.',
            }
          : {
              stdout: JSON.stringify({
                hosts: [{ host: 'gitlab.acme.com', ...row }],
              }),
            }
        : {};
    });
    const service = fakeAccounts(tools).signIns;
    const ask = () =>
      service.signInWithToken({ server: 'gitlab.acme.com', token: TOKEN });
    const answers = await Promise.all([ask(), ask()]);
    expect(answers.map(({ ok }) => ok)).toEqual([true, false]);
    expect(calls.filter(({ line }) => line === LOGIN)).toHaveLength(1);
  });

  it('takes a token the server refuses out of glab again, and never repeats it', async () => {
    const { result, lines } = await signIn(null, REFUSED);
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain(TOKEN);
    expect(lines.at(-1)).toBe('auth logout --hostname gitlab.acme.com');
  });

  it('runs nothing for text that is no token', async () => {
    const { result, calls } = await signIn(null, WORKS, 'not a token\n--flag');
    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
  });
});
