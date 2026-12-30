// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import {
  codeAccounts,
  fakeCodeApi,
  githubAccount,
  READY,
  session,
} from '../code-accounts/__tests__/fake-code-api';
import type * as RemoteSession from '../remote/remote-session';
import { CodeAccountsSettings } from './code-accounts';

const runtime = vi.hoisted(() => ({ remote: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof RemoteSession>()),
  isRemoteRuntime: () => runtime.remote,
}));

const copied = vi.hoisted(() => vi.fn(async (_text: string) => undefined));
vi.mock('../clipboard', () => ({ writeClipboard: copied }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();
const openPage = vi.fn();
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  runtime.remote = false;
  copied.mockClear();
  openPage.mockClear();
  vi.stubGlobal('open', openPage);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const text = (): string => document.body.textContent ?? '';

function button(words: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll('button')].filter(
    (one) =>
      (one.getAttribute('aria-label') ?? one.textContent?.trim()) === words,
  );
  if (found.length !== 1 || found[0] === undefined) {
    throw new Error(`${found.length} buttons called ${words}`);
  }
  return found[0];
}

const has = (words: string): boolean => {
  try {
    button(words);
    return true;
  } catch {
    return false;
  }
};

const press = (words: string): Promise<void> =>
  act(async () => button(words).click());

async function type(label: string, value: string): Promise<void> {
  const input = document.body.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`,
  );
  const set = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )?.set;
  await act(async () => {
    set?.call(input, value);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function open(api: ReturnType<typeof fakeCodeApi>['api']): Promise<void> {
  root = openRoot().root;
  await act(async () => root.render(<CodeAccountsSettings api={api} />));
}

const poll = (): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(2_500);
  });

const TWO = codeAccounts({
  github: {
    accounts: [
      githubAccount('alex-rivera', { active: true }),
      githubAccount('arivera-acme', { state: 'signed-out' }),
    ],
  },
  gitlab: {
    servers: [
      { host: 'gitlab.com', login: 'alex.rivera', state: 'signed-in' },
      { host: 'gitlab.acme.com', login: 'a.rivera', state: 'unread' },
    ],
  },
});

describe('Settings: GitHub and GitLab', () => {
  it('lists every login, offering Sign in only where the host refused it', async () => {
    const { api } = fakeCodeApi(TWO);
    await open(api);
    expect(text()).toContain('alex-riveraDefault');
    expect(text()).toContain('gitlab.comalex.rivera');
    expect(has('Sign in to arivera-acme')).toBe(true);
    expect(text()).toContain('Couldn’t check · a.rivera');
    expect(has('Sign in to gitlab.acme.com')).toBe(false);
  });

  it('finds a login made in Terminal once the window is back', async () => {
    const { api, world } = fakeCodeApi(codeAccounts({}));
    await open(api);
    expect(has('Sign in to GitHub')).toBe(true);
    world.accounts = TWO;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(text()).toContain('alex-rivera');
  });

  it('keeps the known logins, never as signed out, when a later read gives none', async () => {
    const { api, world } = fakeCodeApi(TWO);
    await open(api);
    world.accounts = codeAccounts({ github: { accounts: null } });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(text()).toContain('alex-rivera');
    expect(text()).toContain('Couldn’t check');
    expect(has('Sign in to arivera-acme')).toBe(false);
  });

  it('signs in by the code: the press copies it and opens the page, and the new account is listed', async () => {
    const { api, world } = fakeCodeApi(
      codeAccounts({
        github: { accounts: [githubAccount('alex-rivera', { active: true })] },
      }),
    );
    await open(api);
    await press('Add account');
    expect(api.startCodeSignIn).toHaveBeenCalledWith({
      startCodeSignInDto: { target: { host: 'github' } },
    });
    expect(text()).toContain('WDJB-MJHT');
    expect(openPage).not.toHaveBeenCalled();

    await press('Copy code and open GitHub');
    expect(copied).toHaveBeenCalledWith('WDJB-MJHT');
    expect(openPage).toHaveBeenCalledWith(
      'https://github.com/login/device',
      '_blank',
    );

    world.session = session({ status: 'done' });
    world.accounts = TWO;
    await poll();
    expect(text()).not.toContain('WDJB-MJHT');
    expect(text()).toContain('arivera-acme');
  });

  it('ends the sign-in the daemon runs on Cancel and on leaving the page', async () => {
    const { api } = fakeCodeApi(TWO);
    await open(api);
    await press('Add account');
    await press('Cancel');
    expect(api.cancelCodeSignIn).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('WDJB-MJHT');

    await press('Add account');
    await act(async () => root.render(null));
    expect(api.cancelCodeSignIn).toHaveBeenCalledTimes(2);
  });

  it('ends a sign-in that was cancelled before the daemon answered', async () => {
    const { api } = fakeCodeApi(TWO);
    let answer: (value: ReturnType<typeof session>) => void = () => undefined;
    api.startCodeSignIn.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await open(api);
    await press('Add account');
    await press('Cancel');
    await act(async () => answer(session()));
    expect(api.cancelCodeSignIn).toHaveBeenCalledWith({
      signInId: 'sign-in-1',
    });
    expect(text()).not.toContain('WDJB-MJHT');
  });

  it('offers another try once the code has expired', async () => {
    const { api, world } = fakeCodeApi(TWO);
    await open(api);
    await press('Add account');
    world.session = session({ status: 'timed-out' });
    await poll();
    expect(text()).toContain('The code expired');
    world.session = session({ code: 'NEXT-CODE' });
    await press('Try again');
    expect(text()).toContain('NEXT-CODE');
  });

  it('takes a server out of a pasted address, and a token where the server gives no code', async () => {
    const { api, world } = fakeCodeApi(TWO);
    world.session = session({
      host: 'gitlab',
      server: 'gitlab.old.example',
      status: 'failed',
      needsToken: true,
    });
    await open(api);
    await press('Add server');
    await type('GitLab server', 'not a server');
    await press('Continue');
    expect(api.startCodeSignIn).not.toHaveBeenCalled();

    await type('GitLab server', 'https://GitLab.old.example/groups/team');
    await press('Continue');
    expect(api.startCodeSignIn).toHaveBeenCalledWith({
      startCodeSignInDto: {
        target: { host: 'gitlab', server: 'gitlab.old.example' },
      },
    });

    api.signInWithCodeToken.mockResolvedValueOnce({
      ok: false,
      message: 'The server refused this token.',
    });
    await type('Access token for gitlab.old.example', ' glpat-1 ');
    await press('Sign in');
    expect(api.signInWithCodeToken).toHaveBeenCalledWith({
      codeTokenSignInDto: { server: 'gitlab.old.example', token: 'glpat-1' },
    });
    expect(text()).toContain('The server refused this token.');
  });

  it('signs out only once asked, naming the account', async () => {
    const { api } = fakeCodeApi(TWO);
    await open(api);
    await press('Actions for alex-rivera');
    await press('Sign out…');
    expect(api.signOutCodeAccount).not.toHaveBeenCalled();
    expect(text()).toContain('Sign out of alex-rivera?');
    await press('Sign out');
    expect(api.signOutCodeAccount).toHaveBeenCalledWith({
      codeSignOutDto: { target: { host: 'github', login: 'alex-rivera' } },
    });
  });

  it('goes on to the sign-in by itself once Homebrew has installed the CLI', async () => {
    const missing = codeAccounts({
      github: { tool: { ...READY, state: 'missing' }, accounts: [] },
    });
    const { api, world } = fakeCodeApi(missing);
    await open(api);
    expect(text()).toContain('Needs GitHub’s own app, gh');
    world.accounts = codeAccounts({
      github: { tool: { ...READY, state: 'missing', installing: true } },
    });
    await press('Install and sign in');
    expect(api.startCodeSignIn).not.toHaveBeenCalled();
    world.accounts = codeAccounts({});
    await poll();
    expect(api.startCodeSignIn).toHaveBeenCalledTimes(1);
    expect(text()).toContain('WDJB-MJHT');
  });

  it('says why an install failed, and starts no sign-in', async () => {
    const { api, world } = fakeCodeApi(
      codeAccounts({ github: { tool: { ...READY, state: 'missing' } } }),
    );
    await open(api);
    world.accounts = codeAccounts({
      github: {
        tool: { ...READY, state: 'missing', installError: 'No disk space' },
      },
    });
    await press('Install and sign in');
    await poll();
    expect(text()).toContain('No disk space');
    expect(api.startCodeSignIn).not.toHaveBeenCalled();
  });

  it('opens the CLI’s own page on a Mac without Homebrew', async () => {
    const { api } = fakeCodeApi(
      codeAccounts({
        github: { tool: { ...READY, state: 'missing', canInstall: false } },
      }),
    );
    await open(api);
    await press('Get gh');
    expect(openPage).toHaveBeenCalledWith('https://cli.github.com', '_blank');
    expect(api.installCodeTool).not.toHaveBeenCalled();
  });

  it('offers the update of an old gh only to someone with several accounts', async () => {
    const old = { ...READY, state: 'outdated' } as const;
    const one = fakeCodeApi(
      codeAccounts({
        github: { tool: old, accounts: [githubAccount('alex-rivera')] },
      }),
    );
    await open(one.api);
    expect(has('Update')).toBe(false);
    await act(async () => root.unmount());

    const two = fakeCodeApi(
      codeAccounts({ github: { tool: old, accounts: TWO.github.accounts } }),
    );
    await open(two.api);
    await press('Update');
    expect(two.api.installCodeTool).toHaveBeenCalledWith({ tool: 'gh' });
  });

  describe('on a paired phone', () => {
    beforeEach(() => {
      runtime.remote = true;
    });

    it('signs in by the code, and leaves signing out to the Mac', async () => {
      const { api } = fakeCodeApi(TWO);
      await open(api);
      await press('Add account');
      await press('Copy code and open GitHub');
      expect(openPage).toHaveBeenCalledTimes(1);
      await press('Cancel');

      await press('Actions for alex-rivera');
      const row = [...document.body.querySelectorAll('button')].find((item) =>
        item.textContent?.includes('Sign out…'),
      );
      expect(row?.textContent).toContain('On your Mac');
      await act(async () => row?.click());
      expect(text()).not.toContain('Sign out of alex-rivera?');
    });

    it('offers no field for an access token', async () => {
      const { api, world } = fakeCodeApi(TWO);
      world.session = session({ status: 'failed', needsToken: true });
      await open(api);
      await press('Add server');
      await press('Continue');
      expect(text()).toContain('on your mac');
      expect(document.body.querySelector('input')).toBeNull();
    });
  });
});
