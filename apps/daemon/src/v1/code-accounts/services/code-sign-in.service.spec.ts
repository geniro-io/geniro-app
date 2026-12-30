import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ManagedCommandResult } from '../../agents/utils/managed-command';
import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
import { fakeTools, type ToolCall } from '../__tests__/fake-tools';
import { CodeAccountsService } from './code-accounts.service';
import { CodeSignInService } from './code-sign-in.service';

/** A `gh` whose sign-in waits until the test ends it. */
function world(
  active: string | null,
  {
    status = '',
    api = {},
  }: { status?: string; api?: Partial<ManagedCommandResult> } = {},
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
    ({ line }) => (line.startsWith('auth switch') ? {} : undefined),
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
  const service = new CodeSignInService(tools, new CodeAccountsService(tools));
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

  it('says that an older GitLab server signs in with a token instead', async () => {
    const { tools } = fakeTools((call) => {
      call.onOutput?.(
        'no device authorization endpoint on gitlab.acme.com (it needs GitLab 17.9 or later); check the hostname and subfolder, or use --web',
        'stderr',
      );
      return { code: 1 };
    });
    const service = new CodeSignInService(
      tools,
      new CodeAccountsService(tools),
    );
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
  const signIn = async (row: Record<string, string>, token = TOKEN) => {
    const { tools, calls } = fakeTools(
      ({ line }) =>
        line.startsWith('auth status')
          ? {
              stdout: JSON.stringify({
                hosts: [{ host: 'gitlab.acme.com', ...row }],
              }),
            }
          : undefined,
      () => ({}),
    );
    const service = new CodeSignInService(
      tools,
      new CodeAccountsService(tools),
    );
    const result = await service.signInWithToken({
      server: 'gitlab.acme.com',
      token,
    });
    return { result, calls };
  };

  it('hands the token to glab on stdin alone, and masks it from then on', async () => {
    const { result, calls } = await signIn({ state: 'success' });
    expect(result).toEqual({ ok: true, message: null });
    expect(calls[0]).toMatchObject({
      line: 'auth login --hostname gitlab.acme.com --stdin',
      stdin: `${TOKEN}\n`,
    });
    expect(calls.map(({ line }) => line).join('\n')).not.toContain(TOKEN);
    expect(redactSecrets(`token=${TOKEN}`)).not.toContain(TOKEN);
  });

  it('takes a token the server refuses out of glab again, and never repeats it', async () => {
    const { result, calls } = await signIn({
      state: 'error',
      error: '401 Unauthorized',
    });
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain(TOKEN);
    expect(calls.at(-1)?.line).toBe('auth logout --hostname gitlab.acme.com');
  });

  it('runs nothing for text that is no token', async () => {
    const { result, calls } = await signIn({}, 'not a token\n--flag');
    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
  });
});
