// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CLI_KINDS,
  type CliDetection,
  type CliKind,
  DEFAULT_SETTINGS,
} from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { isBusyButton } from '../__tests__/busy-button';
import { keepTypedFieldInView } from '../components/use-visible-viewport';
import type * as remoteSessionModule from '../remote/remote-session';
import type * as useCapabilitiesModule from '../use-capabilities';
import type * as useCliLoginModule from '../use-cli-login';
import { Onboarding } from './Onboarding';

// The sign-in is the daemon's flow and has its own spec; what is pinned here is
// that an install STARTS it, so the controller is replaced by a spy.
const login = vi.hoisted(() => ({
  start: vi.fn(() => Promise.resolve()),
  state: {} as Partial<useCliLoginModule.CliLoginController>,
}));
vi.mock('../use-cli-login', async (importOriginal) => {
  const actual = await importOriginal<typeof useCliLoginModule>();
  return {
    ...actual,
    useCliLogin: () => ({
      login: null,
      starting: null,
      start: login.start,
      startMcp: vi.fn(),
      submitCode: vi.fn(),
      cancel: vi.fn(),
      dismiss: vi.fn(),
      error: null,
      errorTarget: null,
      ...login.state,
    }),
  };
});

// The profile skeleton shows while the capabilities read is still open; the
// real hook answers, and a test can hold it open.
const capabilities = vi.hoisted(() => ({
  loading: false,
  profilesFor: null as readonly string[] | null,
}));
vi.mock('../use-capabilities', async (importOriginal) => {
  const actual = await importOriginal<typeof useCapabilitiesModule>();
  return {
    ...actual,
    useSharedCapabilities: (
      api: Parameters<typeof actual.useSharedCapabilities>[0],
    ) => {
      const state = actual.useSharedCapabilities(api);
      if (capabilities.loading) {
        return { ...state, loading: true };
      }
      return capabilities.profilesFor === null
        ? state
        : {
            ...state,
            capabilities: {
              configDirs: capabilities.profilesFor.map((agent) => ({
                agent,
                unavailableReason: null,
              })),
            } as unknown as NonNullable<typeof state.capabilities>,
          };
    },
  };
});

const runtime = vi.hoisted(() => ({ remote: false }));
vi.mock('../remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteSessionModule>()),
  isRemoteRuntime: () => runtime.remote,
}));

// Tell React this is an act()-aware environment (testing-library sets this for
// you; with raw react-dom/client + react's act we set it ourselves).
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const geniro = {
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
  detectClis: vi.fn(),
  completeOnboarding: vi.fn(),
  pickAgentBinary: vi.fn(),
  installCli: vi.fn(),
};

let container: HTMLDivElement;
let root: Root | null;
let onDone: ReturnType<typeof vi.fn<() => void>>;
let onClose: ReturnType<typeof vi.fn<() => void>>;

async function mount({ rerun = false } = {}): Promise<void> {
  container = document.createElement('div');
  document.body.appendChild(container);
  const mountedRoot = createRoot(container);
  root = mountedRoot;
  await act(async () => {
    mountedRoot.render(
      rerun ? (
        <Onboarding onDone={onDone} identities={[]} rerun onClose={onClose} />
      ) : (
        <Onboarding onDone={onDone} identities={[]} />
      ),
    );
  });
}

function det(
  kind: CliKind,
  overrides: Partial<CliDetection> = {},
): CliDetection {
  return {
    kind,
    found: true,
    path: `/detected/${kind}`,
    version: '1.0.0',
    loggedIn: null,
    update: {
      available: null,
      latestVersion: null,
      checkUnavailableReason: null,
    },
    ...overrides,
  };
}

function buttonByText(text: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(text),
  );
  if (!button) {
    throw new Error(`button not found: ${text}`);
  }
  return button;
}

function footerButton(text: string): HTMLButtonElement {
  const button = [
    ...container.querySelectorAll<HTMLButtonElement>('footer button'),
  ].find((b) => b.textContent?.trim() === text);
  if (!button) {
    throw new Error(`footer button not found: ${text}`);
  }
  return button;
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** Leaves a field, which ends the edit of its path. */
async function leave(input: HTMLInputElement): Promise<void> {
  await act(async () => {
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}

function rowGroup(kind: CliKind): HTMLElement {
  return buttonByText(kind).closest<HTMLElement>(
    '[data-slot="agent-row-group"]',
  )!;
}

/** Opens an agent's row and its More options, where the program's path is. */
async function openPath(kind: CliKind): Promise<void> {
  await click(buttonByText(kind));
  await click(
    [...rowGroup(kind).querySelectorAll('button')].find(
      (b) => b.textContent === 'More options',
    )!,
  );
}

/** The program-path input of one agent; null while its More options are shut. */
function pathInput(kind: CliKind): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>(`#agent-path-${kind}`);
}

beforeEach(() => {
  onDone = vi.fn<() => void>();
  onClose = vi.fn<() => void>();
  runtime.remote = false;
  geniro.getSettings.mockReset().mockResolvedValue(DEFAULT_SETTINGS);
  geniro.updateSettings.mockReset().mockResolvedValue(DEFAULT_SETTINGS);
  geniro.detectClis
    .mockReset()
    .mockResolvedValue([det('claude'), det('cursor-agent')]);
  geniro.completeOnboarding
    .mockReset()
    .mockResolvedValue({ ...DEFAULT_SETTINGS, onboardingComplete: true });
  geniro.pickAgentBinary.mockReset().mockResolvedValue(null);
  geniro.installCli.mockReset();
  login.start.mockClear();
  login.state = {};
  capabilities.loading = false;
  capabilities.profilesFor = null;
  window.geniro = createPreloadStub(geniro);
});

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount());
    root = null;
  }
  container.remove();
  vi.useRealTimers();
});

describe('Onboarding', () => {
  it('backfills detected paths into empty fields only — a later scan never overwrites a seeded field', async () => {
    geniro.detectClis
      .mockResolvedValueOnce([
        det('claude'),
        det('cursor-agent', { found: false, path: null, version: null }),
      ])
      .mockResolvedValueOnce([
        // The second scan resolves claude SOMEWHERE ELSE — the already-seeded
        // (non-empty) field must keep its first value.
        det('claude', { path: '/detected/claude-second-scan' }),
        det('cursor-agent'),
      ]);
    await mount();
    await openPath('claude');
    await openPath('cursor-agent');

    expect(pathInput('claude')?.value).toBe('/detected/claude');
    expect(pathInput('cursor-agent')?.value).toBe('');

    await click(buttonByText('Check again'));

    expect(pathInput('claude')?.value).toBe('/detected/claude');
    // The still-blank field is backfilled by the re-check.
    expect(pathInput('cursor-agent')?.value).toBe('/detected/cursor-agent');
  });

  it('never clobbers a user-typed path on re-check', async () => {
    await mount();
    await openPath('claude');
    const input = pathInput('claude')!;
    expect(input.value).toBe('/detected/claude'); // seeded from detection

    await typeInto(input, '/typed/claude');
    await click(buttonByText('Check again')); // same detections resolve again

    expect(pathInput('claude')?.value).toBe('/typed/claude');
  });

  it('saves the path the user typed and never one it only detected', async () => {
    await mount();
    await openPath('claude');
    const input = pathInput('claude')!;
    await typeInto(input, '/typed/claude');
    await leave(input);

    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(buttonByText('Start a chat'));
    await click(footerButton('Start'));

    expect(geniro.completeOnboarding).toHaveBeenCalledTimes(1);
    expect(geniro.completeOnboarding).toHaveBeenCalledWith({
      lastChatTarget: 'claude',
    });
    expect(
      geniro.updateSettings.mock.calls
        .map(([patch]) => (patch as { cliPaths?: unknown }).cliPaths)
        .filter((paths) => paths !== undefined),
    ).toEqual([{ claude: '/typed/claude' }]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  /** From the first step to the last one. */
  async function reachWhereToStart(): Promise<void> {
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
  }

  it('finishes Learn by doing through completeOnboarding and hands the practice route to onDone', async () => {
    await mount();
    await reachWhereToStart();
    await click(footerButton('Start'));

    expect(geniro.completeOnboarding).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ route: 'practice', agent: 'claude' }),
    );
  });

  it('allows exploring without an installed agent, but blocks starting a chat', async () => {
    geniro.detectClis.mockResolvedValue(
      CLI_KINDS.map((kind) => det(kind, { found: false, path: null })),
    );
    await mount();
    expect(footerButton('Continue').disabled).toBe(true);
    await click(footerButton('Later'));
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(buttonByText('Start a chat'));
    expect(footerButton('Start').disabled).toBe(true);
    await click(buttonByText('Look around'));
    await click(footerButton('Start'));
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({ route: 'explore', agent: null }),
    );
  });

  it('keeps the field typed in on screen when the phone’s keyboard takes the lower half', async () => {
    await mount();
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    const field = container.querySelector<HTMLInputElement>(
      '#onboarding-reply-language',
    )!;
    const scroller = container.querySelector<HTMLElement>('main')!;
    scroller.style.overflowY = 'auto';
    Object.defineProperty(scroller, 'scrollHeight', { value: 700 });
    Object.defineProperty(scroller, 'clientHeight', { value: 300 });
    scroller.getBoundingClientRect = () => new DOMRect(0, 60, 360, 300);
    field.getBoundingClientRect = () => new DOMRect(180, 555, 150, 44);
    field.focus();

    keepTypedFieldInView();

    expect(scroller.scrollTop).toBe(555 + 44 - (60 + 300));
  });

  it('says why Continue is off with no agent app, and Later goes on from every step into the app', async () => {
    geniro.detectClis.mockResolvedValue(
      CLI_KINDS.map((kind) => det(kind, { found: false, path: null })),
    );
    await mount();
    expect(container.querySelector('footer [role="status"]')?.textContent).toBe(
      'Install one CLI to go on, or press Later.',
    );

    await click(footerButton('Later'));
    await click(footerButton('Later'));
    await click(footerButton('Later'));
    expect(onDone).not.toHaveBeenCalled();
    await click(footerButton('Later'));

    expect(geniro.completeOnboarding).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(undefined);
  });

  it('leaves every setting as it was when nobody touches one', async () => {
    const patchSettings = vi.fn();
    window.geniro = createPreloadStub({ ...geniro, patchSettings });
    vi.useFakeTimers();
    await mount();
    for (const name of ['Continue', 'Continue', 'Continue', 'Start']) {
      await click(footerButton(name));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
    }

    expect(patchSettings).not.toHaveBeenCalled();
    for (const [patch] of geniro.updateSettings.mock.calls) {
      expect(Object.keys(patch as object)).toEqual(['onboardingProgress']);
    }
    expect(geniro.completeOnboarding).toHaveBeenCalledWith({
      lastChatTarget: 'claude',
    });
  });

  it('resumes the saved step and keeps configured binary overrides', async () => {
    geniro.getSettings.mockResolvedValue({
      ...DEFAULT_SETTINGS,
      cliPaths: { claude: '/custom/claude' },
      onboardingProgress: {
        step: 'agents',
        agent: 'claude',
        route: 'team',
        teamMethod: 'graph',
        brief: '',
      },
    });
    await mount();
    await openPath('claude');
    expect(pathInput('claude')?.value).toBe('/custom/claude');
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    expect(buttonByText('Make a team').getAttribute('aria-pressed')).toBe(
      'true',
    );
    await click(footerButton('Start'));
    expect(onDone).toHaveBeenCalledWith(
      expect.objectContaining({
        route: 'team',
        teamMethod: 'graph',
        agent: 'claude',
      }),
    );
  });

  it('keeps the guide open when saving completion fails', async () => {
    geniro.completeOnboarding.mockRejectedValue(
      new Error('Could not save setup'),
    );
    await mount();
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(buttonByText('Start a chat'));
    await click(footerButton('Start'));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'Your choices are still here',
    );
    expect(container.querySelector('details')?.textContent).toContain(
      'Could not save setup',
    );
    expect(onDone).not.toHaveBeenCalled();
    expect(footerButton('Start').disabled).toBe(false);
  });

  it('saves step changes without a CLI path, which would restart the daemon and the sign-in in it', async () => {
    vi.useFakeTimers();
    await mount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    for (const [patch] of geniro.updateSettings.mock.calls) {
      expect(patch).not.toHaveProperty('cliPaths');
    }
    geniro.updateSettings.mockClear();
    await click(footerButton('Continue'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(geniro.updateSettings).toHaveBeenCalledTimes(1);
    expect(geniro.updateSettings).toHaveBeenCalledWith({
      onboardingProgress: expect.objectContaining({ step: 'code' }),
    });
  });

  it('lets the setup finish after a path was refused', async () => {
    await mount();
    await openPath('claude');
    geniro.updateSettings.mockRejectedValueOnce(
      new Error('/typed/cla is not a program Geniro can run.'),
    );
    await typeInto(pathInput('claude')!, '/typed/cla');
    await leave(pathInput('claude')!);
    expect(container.textContent).toContain(
      '/typed/cla is not a program Geniro can run.',
    );

    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(footerButton('Continue'));
    await click(buttonByText('Start a chat'));
    await click(footerButton('Start'));

    expect(onDone).toHaveBeenCalledTimes(1);
  });

  describe('run again from Settings', () => {
    const SAVED_AT_START = {
      ...DEFAULT_SETTINGS,
      onboardingComplete: true,
      onboardingProgress: {
        step: 'start' as const,
        agent: 'claude' as const,
        route: 'team' as const,
        teamMethod: 'graph' as const,
        brief: '',
      },
    };

    function closeSetup(): HTMLButtonElement | undefined {
      return [...container.querySelectorAll('button')].find((button) =>
        button.textContent?.includes('Close setup'),
      );
    }

    it('closes from any step with no question, clearing only the saved step', async () => {
      await mount({ rerun: true });
      await click(footerButton('Continue'));
      geniro.updateSettings.mockClear();

      await click(closeSetup()!);

      expect(geniro.updateSettings).toHaveBeenCalledTimes(1);
      expect(geniro.updateSettings).toHaveBeenCalledWith({
        onboardingProgress: null,
      });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onDone).not.toHaveBeenCalled();
      expect(geniro.completeOnboarding).not.toHaveBeenCalled();
    });

    it('writes nothing while the Mac re-runs it untouched, not even the agents it detects', async () => {
      geniro.getSettings.mockResolvedValue(SAVED_AT_START);
      vi.useFakeTimers();
      await mount({ rerun: true });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      await click(footerButton('Continue'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });

      expect(geniro.updateSettings).not.toHaveBeenCalled();
      expect(geniro.completeOnboarding).not.toHaveBeenCalled();
    });

    it('shows a detected path, as Settings does, and saves none on Check again or finish', async () => {
      await mount({ rerun: true });
      await openPath('claude');
      expect(pathInput('claude')?.value).toBe('/detected/claude');
      expect(container.textContent).toContain(
        'Set it only to use one specific copy of the program.',
      );

      await click(buttonByText('Check again'));
      expect(geniro.updateSettings).not.toHaveBeenCalled();

      await click(footerButton('Continue'));
      await click(footerButton('Continue'));
      await click(footerButton('Continue'));
      await click(buttonByText('Start a chat'));
      await click(footerButton('Start'));
      expect(geniro.completeOnboarding).toHaveBeenCalledWith({
        lastChatTarget: 'claude',
      });
      expect(geniro.updateSettings).not.toHaveBeenCalled();
    });

    it('saves only the agent path the user pins during a re-run', async () => {
      await mount({ rerun: true });
      await openPath('claude');
      expect(pathInput('claude')?.value).toBe('/detected/claude');

      await typeInto(pathInput('claude')!, '/custom/claude');
      await leave(pathInput('claude')!);

      expect(geniro.updateSettings).toHaveBeenCalledTimes(1);
      expect(geniro.updateSettings).toHaveBeenCalledWith({
        cliPaths: { claude: '/custom/claude' },
      });
    });

    it('is not offered on first launch', async () => {
      await mount();

      expect(closeSetup()).toBeUndefined();
    });

    it('finishes on the Mac through completeOnboarding, as the first run does', async () => {
      await mount({ rerun: true });
      await click(footerButton('Continue'));
      await click(footerButton('Continue'));
      await click(footerButton('Continue'));
      await click(buttonByText('Start a chat'));
      await click(footerButton('Start'));

      expect(geniro.completeOnboarding).toHaveBeenCalledWith(
        expect.objectContaining({ lastChatTarget: 'claude' }),
      );
      expect(onDone).toHaveBeenCalledWith(
        expect.objectContaining({ route: 'chat', agent: 'claude' }),
      );
    });

    describe('on a paired phone', () => {
      beforeEach(() => {
        runtime.remote = true;
      });

      it('offers no Learn by doing, and starts on Start a chat', async () => {
        await mount({ rerun: true });
        await reachWhereToStart();

        expect(
          [...container.querySelectorAll('button')].some((button) =>
            button.textContent?.includes('Learn by doing'),
          ),
        ).toBe(false);
        expect(buttonByText('Start a chat').getAttribute('aria-pressed')).toBe(
          'true',
        );
      });

      it('finishes by clearing the saved step, never through completeOnboarding', async () => {
        await mount({ rerun: true });
        await click(footerButton('Continue'));
        await click(footerButton('Continue'));
        await click(footerButton('Continue'));
        await click(footerButton('Start'));

        expect(geniro.completeOnboarding).not.toHaveBeenCalled();
        expect(geniro.updateSettings).toHaveBeenLastCalledWith({
          onboardingProgress: null,
          lastChatTarget: 'claude',
        });
        for (const [patch] of geniro.updateSettings.mock.calls) {
          expect(patch).not.toHaveProperty('cliPaths');
        }
        expect(onDone).toHaveBeenCalledWith(
          expect.objectContaining({ route: 'chat', agent: 'claude' }),
        );
      });

      it('writes nothing while stepping through, CLI paths included', async () => {
        vi.useFakeTimers();
        await mount({ rerun: true });
        await click(footerButton('Continue'));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(400);
        });

        expect(geniro.updateSettings).not.toHaveBeenCalled();
      });

      it('shows an agent path at its value but offers no way to change it', async () => {
        geniro.getSettings.mockResolvedValue({
          ...DEFAULT_SETTINGS,
          cliPaths: { claude: '/custom/claude' },
        });
        await mount({ rerun: true });
        await openPath('claude');

        expect(pathInput('claude')?.value).toBe('/custom/claude');
        expect(pathInput('claude')?.disabled).toBe(true);
        expect(
          [...container.querySelectorAll('button')].some((button) =>
            button.textContent?.includes('Browse'),
          ),
        ).toBe(false);
        expect(container.textContent).toContain('Change this on your Mac.');
      });
    });
  });

  it('recovers a failed settings read through the local engine retry', async () => {
    geniro.getSettings.mockRejectedValueOnce(
      new Error('Error invoking remote method: setup failed'),
    );
    const ensureDaemon = vi.fn().mockResolvedValue(null);
    window.geniro = createPreloadStub({ ...geniro, ensureDaemon });
    await mount();
    expect(footerButton('Continue').disabled).toBe(true);
    expect(
      container.querySelector('[role="alert"]')?.textContent,
    ).not.toContain('remote method');
    expect(container.querySelector('details')?.textContent).toContain(
      'setup failed',
    );
    await click(buttonByText('Retry setup'));
    expect(ensureDaemon).toHaveBeenCalledTimes(1);
    expect(geniro.getSettings.mock.calls.length).toBeGreaterThan(1);
    expect(footerButton('Continue').disabled).toBe(false);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('offers Sign in on the row of an account only while this Mac has its CLI, whatever version it reports', async () => {
    capabilities.profilesFor = ['claude', 'cursor-agent', 'codex'];
    geniro.getSettings.mockResolvedValue({
      ...DEFAULT_SETTINGS,
      configProfiles: capabilities.profilesFor.map((agent, index) => ({
        id: `p${index}`,
        agent: agent as CliKind,
        name: `Work ${index}`,
        dir: `/Users/me/.${agent}-work`,
        color: 'blue',
      })),
    });
    geniro.detectClis.mockResolvedValue([
      det('claude'),
      det('cursor-agent', { found: false, path: null, version: null }),
      det('codex', { found: false, version: null }),
    ]);
    window.geniro = createPreloadStub({
      ...geniro,
      getDaemonHandle: () =>
        Promise.resolve({
          host: '127.0.0.1',
          port: 1,
          token: 'test-token',
          version: '1.0.0',
          startedAt: new Date(0).toISOString(),
        }),
    });
    await mount();
    for (const kind of ['claude', 'cursor-agent', 'codex'] as const) {
      await click(buttonByText(kind));
    }

    const signIns = [
      ...container.querySelectorAll<HTMLButtonElement>(
        'button[aria-label^="Sign in to"]',
      ),
    ].map((button) => button.getAttribute('aria-label'));
    expect(signIns).toEqual(['Sign in to Work 0', 'Sign in to Work 2']);
  });

  describe('installing a missing CLI', () => {
    const missingClaude = [
      det('claude', { found: false, path: null, version: null }),
      det('cursor-agent'),
    ];

    it('installs it, finds it, and goes straight on to its sign-in', async () => {
      geniro.detectClis
        .mockResolvedValueOnce(missingClaude)
        .mockResolvedValueOnce([
          det('claude', {
            path: '/home/u/.local/bin/claude',
            loggedIn: false,
          }),
          det('cursor-agent'),
        ]);
      geniro.installCli.mockResolvedValue({
        kind: 'claude',
        ok: true,
        version: '2.1.290 (Claude Code)',
        path: '/home/u/.local/bin/claude',
        output: null,
        reason: null,
      });
      await mount();

      await click(buttonByText('Install'));

      expect(geniro.installCli).toHaveBeenCalledWith('claude');
      expect(login.start).toHaveBeenCalledWith('claude', null);
      // Found now — the band is gone and the path is the installed binary.
      // (codex, absent from this detection, still offers its own.)
      expect(
        [...container.querySelectorAll('[data-slot="cli-install"]')].map(
          (band) => band.textContent,
        ),
      ).not.toContainEqual(expect.stringContaining('claude'));
      await openPath('claude');
      expect(pathInput('claude')?.value).toBe('/home/u/.local/bin/claude');
    });

    it('starts no sign-in when the fresh CLI could not say it is signed out', async () => {
      geniro.detectClis
        .mockResolvedValueOnce(missingClaude)
        .mockResolvedValueOnce([
          det('claude', { loggedIn: null }),
          det('cursor-agent'),
        ]);
      geniro.installCli.mockResolvedValue({
        kind: 'claude',
        ok: true,
        version: '2.1.290',
        path: '/detected/claude',
        output: null,
        reason: null,
      });
      await mount();

      await click(buttonByText('Install'));

      expect(login.start).not.toHaveBeenCalled();
    });

    it('opens the agent’s row on a running sign-in, so its Cancel is there while the way forward is held', async () => {
      await mount();
      login.state = {
        login: {
          kind: 'cursor-agent',
          server: null,
          configDir: null,
          session: {
            id: 's1',
            agent: 'cursor-agent',
            status: 'waiting',
            url: null,
            message: null,
          },
        },
      };
      await click(buttonByText('claude'));

      expect(footerButton('Continue').disabled).toBe(true);
      expect(buttonByText('Cancel').disabled).toBe(false);
      const row = rowGroup('cursor-agent');
      expect(row.textContent).toContain('Signing in…');
      expect(row.textContent).not.toContain('Ready');
    });

    it('says on the agent’s row why a sign-in was refused before it began', async () => {
      login.state = {
        error:
          'Error: daemon POST /v1/auth/login failed (409): {"code":"LOGIN_BUSY","message":"Another sign-in is running."}',
        errorTarget: { kind: 'claude', server: null, configDir: null },
      };
      await mount();

      expect(rowGroup('claude').textContent).toContain(
        'Another sign-in is running.',
      );
      expect(footerButton('Continue').disabled).toBe(false);
    });

    it('says a refusal once, on the row it was pressed on, while another sign-in shows its own progress', async () => {
      await mount();
      login.state = {
        login: {
          kind: 'claude',
          server: null,
          configDir: null,
          session: {
            id: 's1',
            agent: 'claude',
            status: 'waiting',
            url: null,
            message: null,
          },
        },
        error:
          'Error: daemon POST /v1/auth/login failed (503): {"message":"The service is busy."}',
        errorTarget: { kind: 'claude', server: null, configDir: null },
      };
      await click(buttonByText('cursor-agent'));

      expect(container.textContent?.split('The service is busy.')).toHaveLength(
        2,
      );
      expect(container.textContent).not.toContain('daemon POST');
    });

    it('holds navigation while an installer runs', async () => {
      geniro.detectClis.mockResolvedValue(missingClaude);
      geniro.installCli.mockReturnValue(new Promise(() => {}));
      await mount();

      await click(buttonByText('Install'));

      expect(footerButton('Continue').disabled).toBe(true);
      const install = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Install' && b.hasAttribute('aria-busy'),
      );
      expect(isBusyButton(install)).toBe(true);
    });
  });
});
