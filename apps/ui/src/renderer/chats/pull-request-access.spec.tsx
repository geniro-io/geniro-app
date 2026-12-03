// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PullRequestAccess } from '../../shared/contracts';
import type * as remoteSessionModule from '../remote/remote-session';
import {
  PullRequestAccessNote,
  pullRequestAccessText,
} from './pull-request-access';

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

describe('pullRequestAccessText', () => {
  it.each<[PullRequestAccess, string]>([
    [GLAB_MISSING, 'GitLab state is not shown: glab is not installed.'],
    [
      { ...GLAB_MISSING, reason: 'signed-out', host: 'git.example.com' },
      'Not signed in to git.example.com in glab.',
    ],
    [
      { ...GLAB_MISSING, reason: 'no-access', path: 'team/web' },
      'No access to team/web on gitlab.com.',
    ],
    [
      { ...GLAB_MISSING, reason: 'outdated-cli' },
      'Update glab to read merge requests.',
    ],
    [
      { ...GLAB_MISSING, cli: 'gh', host: 'github.com' },
      'GitHub state is not shown: gh is not installed.',
    ],
    [
      {
        ...GLAB_MISSING,
        cli: 'gh',
        host: 'github.com',
        reason: 'signed-out',
      },
      'Not signed in to GitHub in gh.',
    ],
  ])('says what is missing for %j', (access, sentence) => {
    expect(pullRequestAccessText(access)).toBe(sentence);
  });
});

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

  it.each<[PullRequestAccess, string]>([
    [GLAB_MISSING, 'Install glab in Terminal'],
    [
      { ...GLAB_MISSING, reason: 'signed-out', host: 'x.io' },
      'Sign in in Terminal',
    ],
    [{ ...GLAB_MISSING, reason: 'outdated-cli' }, 'Update glab in Terminal'],
  ])('puts the terminal icon before the label of %j', async (access, label) => {
    await mount(access);
    const button = container.querySelector('button');
    expect(button?.textContent).toBe(label);
    expect(button?.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(button?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('has no button on a paired device', async () => {
    runtime.remote = true;
    await mount(GLAB_MISSING);
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toContain('glab is not installed');
  });

  it('has no button when no command helps', async () => {
    await mount({ ...GLAB_MISSING, command: null });
    expect(container.querySelector('button')).toBeNull();
  });

  it('has no button for no access, even with a command', async () => {
    await mount({ ...GLAB_MISSING, reason: 'no-access', path: 'a/b' });
    expect(container.querySelector('button')).toBeNull();
    expect(container.textContent).toBe('No access to a/b on gitlab.com.');
  });
});
