// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type CliDetection,
  DEFAULT_SETTINGS,
  type OnboardingStepId,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import {
  codeAccounts,
  fakeCodeApi,
  githubAccount,
} from '../code-accounts/__tests__/fake-code-api';
import type * as DaemonApi from '../daemon-api';
import { Onboarding } from './Onboarding';

const daemon = vi.hoisted(() => ({ codeAccounts: null as unknown }));
vi.mock('../daemon-api', async (importOriginal) => ({
  ...(await importOriginal<typeof DaemonApi>()),
  createDaemonApis: () => ({ codeAccounts: daemon.codeAccounts }),
}));
vi.mock('./work-settings', () => ({ WorkSettings: () => null }));
vi.mock('../use-capabilities', () => ({
  useSharedCapabilities: () => ({ capabilities: null, loading: false }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();
const CLAUDE: CliDetection = {
  kind: 'claude',
  found: true,
  path: '/bin/claude',
  version: '1.0.0',
  loggedIn: true,
  update: {
    available: null,
    latestVersion: null,
    checkUnavailableReason: null,
  },
};

let fake: ReturnType<typeof fakeCodeApi>;

beforeEach(() => {
  fake = fakeCodeApi(codeAccounts({}));
  daemon.codeAccounts = fake.api;
});

async function openAt(step: OnboardingStepId): Promise<void> {
  window.geniro = createPreloadStub({
    getSettings: async () => ({
      ...DEFAULT_SETTINGS,
      onboardingProgress: {
        step,
        agent: 'claude',
        route: 'chat',
        teamMethod: 'ai',
        brief: '',
      },
    }),
    updateSettings: async () => DEFAULT_SETTINGS,
    detectClis: async () => [CLAUDE],
    getDaemonHandle: async () => ({
      host: '127.0.0.1',
      port: 1,
      token: 'test',
      version: 'test',
      startedAt: '2026-12-30T10:00:00.000Z',
    }),
  });
  const { root } = openRoot();
  await act(async () =>
    root.render(<Onboarding onDone={() => {}} identities={[]} />),
  );
}

const heading = (): string | null | undefined =>
  document.body.querySelector('h1')?.textContent;

function button(words: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll('button')].find(
    (one) =>
      one.textContent?.trim() === words ||
      one.getAttribute('aria-label') === words,
  );
  if (found === undefined) {
    throw new Error(`no button called ${words}`);
  }
  return found;
}

const press = (words: string): Promise<void> =>
  act(async () => button(words).click());

describe('Setup’s Connect your code', () => {
  it('stands after the agent apps, shows the logins gh and glab already have, and asks for none', async () => {
    fake.world.accounts = codeAccounts({
      github: { accounts: [githubAccount('alex-rivera', { active: true })] },
    });
    await openAt('agents');
    expect(fake.api.listCodeAccounts).not.toHaveBeenCalled();
    await press('Continue');
    expect(heading()).toBe('Connect your code');
    expect(document.body.textContent).toContain('alex-rivera');
    await press('Continue');
    expect(heading()).toBe('Bring your work in');
  });

  it('holds Continue while a sign-in waits, and Later ends it and goes on', async () => {
    await openAt('code');
    await press('Sign in to GitHub');
    expect(document.body.textContent).toContain('WDJB-MJHT');
    expect(button('Continue').disabled).toBe(true);
    await press('Later');
    expect(fake.api.cancelCodeSignIn).toHaveBeenCalledTimes(1);
    expect(heading()).toBe('Bring your work in');
  });

  it('takes a setup interrupted on an older step up where it stood', async () => {
    await openAt('settings');
    expect(heading()).toBe('Bring your work in');
  });
});
