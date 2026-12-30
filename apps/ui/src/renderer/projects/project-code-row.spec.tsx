// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectCode } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import type * as RemoteSession from '../remote/remote-session';
import { ProjectCodeRow } from './project-code-row';

const runtime = vi.hoisted(() => ({ remote: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof RemoteSession>()),
  isRemoteRuntime: () => runtime.remote,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type HostedCode = Extract<ProjectCode, { place: 'host' }>;

const SIGNED_OUT: HostedCode = {
  place: 'host',
  host: 'github.com',
  forge: 'github',
  signIn: {
    reason: 'signed-out',
    cli: 'gh',
    host: 'github.com',
    command: ['gh', 'auth', 'login'],
  },
};

const SIGNED_IN: ProjectCode = {
  place: 'host',
  host: 'github.com',
  forge: 'github',
  signIn: 'signed-in',
};

const openRoot = mountRoots();
const openInTerminal = vi.fn(async () => {});

async function draw(
  readProjectCode: (folder: string) => Promise<ProjectCode>,
): Promise<HTMLElement> {
  window.geniro = createPreloadStub({ readProjectCode, openInTerminal });
  const { root, container } = openRoot();
  await act(async () => root.render(<ProjectCodeRow folder="/code/web" />));
  return container;
}

const signInButton = (page: HTMLElement): HTMLButtonElement | undefined =>
  [...page.querySelectorAll('button')].find((button) =>
    button.textContent?.includes('Sign in'),
  );

const comeBack = (): Promise<void> =>
  act(async () => {
    window.dispatchEvent(new Event('focus'));
  });

beforeEach(() => {
  runtime.remote = false;
  openInTerminal.mockClear();
});

describe('ProjectCodeRow', () => {
  it('offers the sign-in in the user’s terminal, and drops it once they come back signed in', async () => {
    const read = vi.fn(async (): Promise<ProjectCode> => SIGNED_OUT);
    const page = await draw(read);
    await act(async () => signInButton(page)!.click());
    expect(openInTerminal).toHaveBeenCalledWith({
      command: 'gh',
      args: ['auth', 'login'],
      cwd: '/',
    });

    read.mockResolvedValue(SIGNED_IN);
    await comeBack();
    expect(signInButton(page)).toBeUndefined();
    expect(page.textContent).toContain('· signed in');

    await comeBack();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it.each<[string, HostedCode['signIn'], string]>([
    ['the sign-in', SIGNED_OUT.signIn, 'Sign in on your Mac'],
    [
      'the tool',
      {
        reason: 'cli-missing',
        cli: 'gh',
        host: 'github.com',
        command: ['brew', 'install', 'gh'],
      },
      'Install gh on your Mac',
    ],
  ])(
    'tells a paired phone what to do on the Mac when %s is missing, with no button for it',
    async (_case, signIn, words) => {
      runtime.remote = true;
      const page = await draw(async () => ({ ...SIGNED_OUT, signIn }));
      expect(page.textContent).toContain(words);
      expect(signInButton(page)).toBeUndefined();
      expect(page.textContent).not.toContain('Terminal');
    },
  );

  it('never reads as signed in when the check failed or the host is unknown', async () => {
    const failed = await draw(async () => {
      throw new Error('no answer');
    });
    expect(failed.textContent).not.toContain('signed in');

    const unknown = await draw(async () => ({
      place: 'host',
      host: 'git.acme.example',
      forge: null,
      signIn: 'unread',
    }));
    expect(unknown.textContent).toContain('git.acme.example');
    expect(unknown.textContent).not.toContain('signed in');
    expect(signInButton(unknown)).toBeUndefined();
  });
});
