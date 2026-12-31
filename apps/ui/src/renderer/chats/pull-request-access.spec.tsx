// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PullRequestAccess } from '../../shared/contracts';
import type * as remoteSessionModule from '../remote/remote-session';
import { PullRequestAccessNote } from './pull-request-access';

const runtime = vi.hoisted(() => ({ remote: false }));
vi.mock('../remote/remote-session', async (importOriginal) => {
  const actual = await importOriginal<typeof remoteSessionModule>();
  return { ...actual, isRemoteRuntime: () => runtime.remote };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const GLAB_MISSING: PullRequestAccess = {
  reason: 'cli-missing',
  cli: 'glab',
  host: 'gitlab.com',
  command: ['brew', 'install', 'glab'],
};

let container: HTMLDivElement;
let root: Root;
const openInTerminal = vi.fn(() => Promise.resolve());

beforeEach(() => {
  runtime.remote = false;
  openInTerminal.mockClear();
  (window as unknown as { geniro: unknown }).geniro = { openInTerminal };
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(access: PullRequestAccess): Promise<void> {
  await act(async () => {
    root.render(<PullRequestAccessNote access={access} />);
  });
}

describe('PullRequestAccessNote', () => {
  it('offers the install in the terminal with the command as data', async () => {
    await mount(GLAB_MISSING);
    const button = container.querySelector('button');
    expect(button?.textContent).toBe('Install glab in Terminal');
    await act(async () => button?.click());
    expect(openInTerminal).toHaveBeenCalledWith({
      command: 'brew',
      args: ['install', 'glab'],
      cwd: '/',
    });
  });

  it('has no button on a paired device', async () => {
    runtime.remote = true;
    await mount(GLAB_MISSING);
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toContain('glab is not installed');
  });

  it('signs in to GitHub inside Geniro, since gh in the terminal would make that account active everywhere', async () => {
    const access: PullRequestAccess = {
      reason: 'signed-out',
      cli: 'gh',
      host: 'github.com',
      account: 'work',
      command: null,
    };
    await mount(access);
    const link = container.querySelector('a');
    expect(link?.textContent).toBe('Sign in');
    expect(link?.getAttribute('href')).toBe('#/settings/integrations/github');

    runtime.remote = true;
    await mount(access);
    expect(container.querySelector('a')).toBeNull();
  });

  it('has no button when no command helps', async () => {
    await mount({ ...GLAB_MISSING, command: null });
    expect(container.querySelector('button')).toBeNull();
  });
});
