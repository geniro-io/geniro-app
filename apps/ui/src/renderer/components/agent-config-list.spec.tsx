// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import {
  CLI_KINDS,
  type CliDetection,
  type CliKind,
  type CliUpdateState,
} from '../../shared/contracts';
import { identity } from '../__fixtures__/agent-identities';
import { isBusyButton } from '../__tests__/busy-button';
import { pressMemoryRowAction } from '../__tests__/memory-row-menu';
import { mountRoots } from '../__tests__/mount-into-document';
import { AgentIdentityContext } from '../agent-identity';
import {
  countCliSignInsNeeded,
  signInsNeededText,
} from '../settings/use-cli-attention';
import { AgentConfigList, cliUpdateRow, statusFor } from './agent-config-list';
import type * as fieldModule from './field';
import { createLiveValue } from './live-value';

const renders = vi.hoisted(() => ({ field: 0 }));

vi.mock('./field', async (importOriginal) => {
  const actual = await importOriginal<typeof fieldModule>();
  return {
    ...actual,
    Field: (props: Parameters<typeof actual.Field>[0]) => {
      renders.field += 1;
      return actual.Field(props);
    },
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function det(
  kind: CliKind,
  overrides: Partial<CliDetection> = {},
): CliDetection {
  return {
    kind,
    found: true,
    path: `/bin/${kind}`,
    version: '1.2.3',
    loggedIn: null,
    // Nothing known about updates unless a case says so — the state a CLI with
    // no check of its own reports, so the default exercises no new behaviour.
    update: {
      available: null,
      latestVersion: null,
      checkUnavailableReason: null,
    },
    ...overrides,
  };
}

const bothFound: CliDetection[] = [det('claude'), det('cursor-agent')];

describe('statusFor', () => {
  // The rule is generic over the FIELD, not the CLI name: any found agent whose
  // own answer is not explicitly `false` reads ready. (This used to note that
  // claude could never answer at all. It can — `claude auth status --json` —
  // and its descriptor's `loginProbe` asks it; the rule below is unchanged either way,
  // which is the point of keying on the field.)
  it.each([null, true] as (boolean | null)[])(
    'found claude with loggedIn=%s is ready',
    (loggedIn) => {
      const clis = [det('claude', { loggedIn }), det('cursor-agent')];
      expect(statusFor(clis, 'claude').tone).toBe('ok');
    },
  );

  it('reports unknown while detection is still running (clis null)', () => {
    for (const kind of ['claude', 'cursor-agent'] as CliKind[]) {
      expect(statusFor(null, kind)).toEqual({
        label: 'Checking…',
        tone: 'unknown',
        version: null,
      });
    }
  });
});

let root: Root | null = null;
let container: HTMLDivElement | null = null;

/** The buttons a user sees: a phone's copy of an action is hidden on desktop. */
/** The default setup's line of the nth CLI, in the order the list draws them. */
const defaultSetupRow = (el: HTMLElement, index: number): HTMLElement =>
  el.querySelectorAll<HTMLElement>('[data-slot="agent-default-profile"]')[
    index
  ]!;

const shownButtons = (el: HTMLElement): HTMLButtonElement[] =>
  [...el.querySelectorAll('button')].filter((b) => !b.closest('.hidden'));

function render(element: React.ReactElement): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(element);
  });
  return container;
}

const openRoot = mountRoots();

describe('AgentConfigList — CLI sign-in control', () => {
  const baseProps = {
    clis: bothFound,
    open: { claude: true, 'cursor-agent': true },
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBinaryPathCommit: vi.fn(),
    onBrowse: vi.fn(),
  };

  it('locks the program location and drops Browse… when the owner says it is the Mac’s to change', () => {
    const onBrowse = vi.fn();
    const el = render(
      <AgentConfigList {...baseProps} onBrowse={onBrowse} pathLocked />,
    );
    const input = el.querySelector<HTMLInputElement>('#agent-path-claude')!;
    expect(input.disabled).toBe(true);
    expect(el.textContent).toContain('Change this on your Mac.');
    expect(
      [...el.querySelectorAll('button')].some(
        (b) => b.textContent?.trim() === 'Browse…',
      ),
    ).toBe(false);
    expect(onBrowse).not.toHaveBeenCalled();
  });

  it('offers a sign-in control per agent when the owner supplies one — Settings’ shape', () => {
    const onSignIn = vi.fn();
    const el = render(<AgentConfigList {...baseProps} onSignIn={onSignIn} />);
    const buttons = [...el.querySelectorAll('button')].filter((b) =>
      b.textContent?.includes('Sign in'),
    );
    expect(buttons).toHaveLength(2);

    act(() => {
      buttons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onSignIn).toHaveBeenCalledWith('claude');
  });

  it('offers Reinstall, not Install, to a CLI switched to another program, and says why', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude'),
          det('cursor-agent', {
            found: false,
            path: null,
            version: null,
            notice: { label: 'Switched away', text: 'How to switch back.' },
          }),
        ]}
        onInstall={vi.fn()}
      />,
    );

    expect(el.textContent).toContain('Switched away');
    expect(el.textContent).toContain('How to switch back.');
    expect(el.textContent).not.toContain(
      'cursor-agent is not installed on this Mac.',
    );
    const row = el.querySelectorAll<HTMLElement>(
      '[data-slot="agent-row-group"]',
    )[CLI_KINDS.indexOf('cursor-agent')]!;
    const labels = [...row.querySelectorAll('button')].map(
      (b) => b.textContent,
    );
    expect(labels).toContain('Reinstall');
    expect(labels).not.toContain('Install');
  });

  it('draws the command in a switched CLI’s notice as code, with no backticks on screen', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude'),
          det('cursor-agent', {
            found: false,
            path: null,
            version: null,
            notice: {
              label: 'Switched away',
              text: 'Switch back with `cursor-agent update --channel cursor`.',
            },
          }),
        ]}
        onInstall={vi.fn()}
      />,
    );

    const band = el.querySelector('[data-slot="cli-install"]')!;
    expect(band.querySelector('code')?.textContent).toBe(
      'cursor-agent update --channel cursor',
    );
    expect(band.textContent).not.toContain('`');
  });

  it('offers no sign-in for a binary that was not found', () => {
    const onSignIn = vi.fn();
    // The daemon resolves a login target from the bare CLI name and never checks
    // it exists, so this control would open a terminal answering `command not
    // found` — outside the app, where no error banner can reach the user. Drop
    // the `found` half of the gate and this renders two buttons instead of one.
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { path: '/usr/local/bin/claude' }),
          {
            kind: 'cursor-agent',
            found: false,
            path: null,
            version: null,
            loggedIn: null,
            update: {
              available: null,
              latestVersion: null,
              checkUnavailableReason: null,
            },
          },
        ]}
        onSignIn={onSignIn}
      />,
    );

    const buttons = [...el.querySelectorAll('button')].filter((b) =>
      b.textContent?.includes('Sign in'),
    );
    expect(buttons).toHaveLength(1);

    // WHICH card carries it, not just how many: inverting the gate to
    // `onSignIn && !found` also yields exactly one button — on the not-found
    // card, the precise state this test forbids. Only the callback argument
    // localizes it.
    act(() => {
      buttons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onSignIn).toHaveBeenCalledWith('claude');
  });
});

describe('AgentConfigList — a saved sign-in macOS did not give', () => {
  const groupOf = (el: HTMLElement): HTMLElement =>
    el.querySelector<HTMLElement>('[data-slot="agent-row-group"]')!;

  const draw = (claude: CliDetection, open = true): HTMLDivElement =>
    render(
      <AgentConfigList
        clis={[claude]}
        open={open ? { claude: true } : {}}
        onToggle={vi.fn()}
        binaryPaths={createLiveValue({})}
        onBinaryPathChange={vi.fn()}
        onBinaryPathCommit={vi.fn()}
        onBrowse={vi.fn()}
        onSignIn={vi.fn()}
      />,
    );

  const unreadable = det('claude', { loginUnreadable: true });

  it('reads Sign-in unavailable, warned, in the row and the default profile', () => {
    expect(statusFor([unreadable], 'claude')).toEqual({
      label: 'Sign-in unavailable',
      tone: 'warn',
      version: '1.2.3',
    });
    const group = groupOf(draw(unreadable));
    const state = group.querySelector('[data-slot="agent-state"]')!;
    expect(state.textContent).toContain('Sign-in unavailable');
    expect(
      group.querySelector('[data-slot="agent-default-profile"]')!.textContent,
    ).toContain('Sign-in unavailable');
    expect(group.textContent).not.toContain('Signed out');
  });

  it('leaves a signed-out account saying Signed out, with its Sign in', () => {
    const el = draw(det('claude', { loggedIn: false }));
    expect(el.textContent).toContain('Signed out');
    expect(el.textContent).toContain('Sign in');
    expect(el.querySelector('[data-slot="keychain-unreadable"]')).toBeNull();
  });
});

describe('AgentConfigList — the account control matches the reported state', () => {
  const baseProps = {
    open: { claude: true, 'cursor-agent': true },
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBinaryPathCommit: vi.fn(),
    onBrowse: vi.fn(),
  };

  /** Every account button on screen, as `label → the kind it acts on`. */
  function accountButtons(
    el: HTMLElement,
  ): { label: string; button: HTMLButtonElement }[] {
    return shownButtons(el)
      .filter(
        (b) =>
          b.textContent?.includes('Sign in') === true ||
          b.textContent?.includes('Sign out') === true,
      )
      .map((button) => ({
        label: button.textContent?.includes('Sign out')
          ? 'Sign out'
          : isBusyButton(button)
            ? 'Signing in…'
            : 'Sign in',
        button: button,
      }));
  }

  it('offers SIGN OUT, not sign in, to a CLI that reports itself signed in — behind its ⋯ menu', async () => {
    // THE REPORTED DEFECT. The card offered Sign in to every detected CLI,
    // including one the probe had just confirmed signed in — an action the user
    // cannot need, on the screen they check to see whether setup is done.
    const onSignIn = vi.fn();
    const onSignOut = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { loggedIn: true }),
          det('cursor-agent', { loggedIn: false }),
        ]}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />,
    );

    // The signed-in default setup keeps no button on its line; only the
    // signed-out CLI offers Sign in, once, on its row.
    expect(accountButtons(el).map((f) => f.label)).toEqual(['Sign in']);

    await pressMemoryRowAction(defaultSetupRow(el, 0), 'Sign out');
    expect(onSignOut).toHaveBeenCalledWith('claude');
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('offers SIGN IN AGAIN to the signed-in default setup, behind its ⋯ menu', async () => {
    const onSignIn = vi.fn();
    const onSignOut = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: true })]}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />,
    );

    await pressMemoryRowAction(defaultSetupRow(el, 0), 'Sign in again');
    expect(onSignIn).toHaveBeenCalledWith('claude');
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it('offers SIGN IN to a CLI that reports itself signed out, on its row', () => {
    const onSignIn = vi.fn();
    const onSignOut = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { loggedIn: false }),
          det('cursor-agent', { loggedIn: true }),
        ]}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
      />,
    );

    // One visible Sign in, on the signed-out CLI's row: the copy in its body is
    // hidden on a desktop, and the signed-in CLI offers no button on its line.
    expect(accountButtons(el).map((f) => f.label)).toEqual(['Sign in']);
    act(() => {
      accountButtons(el)[0]!.button.dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });
    expect(onSignIn).toHaveBeenCalledWith('claude');
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it('answers the PRESS, before the daemon has said anything', () => {
    // THE REPORTED DEFECT: "I press Sign In and there is no loader, nothing."
    // The panel below this button only exists once the daemon replies, and
    // that reply is held until the CLI prints its URL — measured at 4001ms in
    // the running app — so for four seconds a browser tab opens behind the
    // window while this button sits unchanged.
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: false })]}
        onSignIn={vi.fn()}
        onSignOut={vi.fn()}
        signingIn="claude"
      />,
    );

    const button = accountButtons(el)[0]!;
    expect(button.label).toContain('Signing in…');
    // A second press starts a second browser challenge that invalidates the
    // first, so the spinning button takes none and keeps its focus.
    expect(isBusyButton(button.button)).toBe(true);
  });

  it('offers SIGN IN when the state is unknown — never sign out on a guess', () => {
    // The asymmetry is the safety property. A probe that failed reports `null`;
    // offering Sign out there could destroy a working session on nothing more
    // than a timeout, while an unnecessary Sign in costs a re-auth the user can
    // cancel. Flip the component's default arm and this fails.
    const onSignOut = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: null })]}
        onSignIn={vi.fn()}
        onSignOut={onSignOut}
      />,
    );

    expect(accountButtons(el).map((f) => f.label)).toEqual(['Sign in']);
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it('names the default setup after the profile it reports on, for a CLI whose account is per-profile', () => {
    // The ambiguity this closes: the row's probe and its button both run with no
    // config directory, so they are about the DEFAULT profile — while a chat can
    // run under another one, on another subscription. Unqualified, a user whose
    // chats run under `~/profiles/work` reads "not signed in" beside runs that
    // are working fine.
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { loggedIn: true }),
          det('cursor-agent', { loggedIn: true }),
        ]}
        onSignIn={vi.fn()}
        onSignOut={vi.fn()}
        // Only the kinds the daemon calls per-profile get the name; for any
        // other it would invent a distinction the CLI does not have.
        profileScopedKinds={new Set(['claude'])}
      />,
    );

    expect(defaultSetupRow(el, 0).textContent).toContain('Default account');
    expect(defaultSetupRow(el, 1).textContent).not.toContain('Default account');
    expect(defaultSetupRow(el, 1).textContent).toContain('cursor-agent');
  });
});

describe('cliUpdateRow', () => {
  const nothingKnown: CliUpdateState = {
    available: null,
    latestVersion: null,
    checkUnavailableReason: null,
  };

  it('offers a check, not an update, when nothing is known', () => {
    // claude's shape, and the case the whole three-state design exists for:
    // running its updater IS its only check, so an unaskable CLI must still
    // offer a press. Collapse `null` into "no update" and the one CLI that
    // can never advertise one loses its only way to be updated.
    expect(cliUpdateRow(nothingKnown, undefined)).toEqual({
      text: '',
      tone: 'muted',
      press: 'check',
    });
  });

  it('names the waiting version when the CLI reported one', () => {
    expect(
      cliUpdateRow(
        {
          available: true,
          latestVersion: '2026.09.02-c22c1a3',
          checkUnavailableReason: null,
        },
        undefined,
      ),
    ).toEqual({
      text: '2026.09.02-c22c1a3 is out',
      tone: 'news',
      press: 'update',
    });

    // An update the CLI announced without naming a version still earns the
    // press — the row simply has one fewer fact to state.
    expect(
      cliUpdateRow({ ...nothingKnown, available: true }, undefined),
    ).toEqual({
      text: 'A new version is out',
      tone: 'news',
      press: 'update',
    });
  });

  it('reports a new version only when the binary actually answered differently', () => {
    const result = {
      kind: 'cursor-agent' as const,
      ok: true,
      previousVersion: '2026.08.11',
      version: '2026.09.02-c22c1a3',
      output: null,
      reason: null,
    };

    // The check still says an update is waiting — it was taken BEFORE the
    // install — and the outcome outranks it, or the card would go on offering
    // the update it has just applied.
    expect(
      cliUpdateRow(
        {
          available: true,
          latestVersion: '2026.09.02-c22c1a3',
          checkUnavailableReason: null,
        },
        result,
      ),
    ).toEqual({
      text: 'Updated to 2026.09.02-c22c1a3',
      tone: 'ok',
      press: null,
    });

    // Same version back: the updater ran and nothing moved.
    expect(
      cliUpdateRow(nothingKnown, { ...result, version: '2026.08.11' }),
    ).toEqual({
      text: 'Already on the latest version',
      tone: 'muted',
      press: null,
    });
  });

  it('keeps the press after a failure, so a retry is one click away', () => {
    expect(
      cliUpdateRow(nothingKnown, {
        kind: 'claude',
        ok: false,
        previousVersion: '2.1.251',
        version: '2.1.251',
        output: 'permission denied',
        reason: 'permission denied',
      }),
    ).toEqual({ text: 'Update failed', tone: 'bad', press: 'check' });
    expect(
      cliUpdateRow(
        {
          available: true,
          latestVersion: '2.1.255',
          checkUnavailableReason: null,
        },
        {
          kind: 'claude',
          ok: false,
          previousVersion: '2.1.251',
          version: '2.1.251',
          output: 'permission denied',
          reason: 'permission denied',
        },
      ).press,
    ).toBe('update');
  });
});

describe('AgentConfigList — the update band', () => {
  const baseProps = {
    clis: bothFound,
    open: { claude: true, 'cursor-agent': true },
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBinaryPathCommit: vi.fn(),
    onBrowse: vi.fn(),
  };

  const updateButtons = (el: HTMLElement): HTMLButtonElement[] =>
    shownButtons(el).filter((b) => b.textContent?.startsWith('Updat'));

  it('presses through to the card’s own kind', () => {
    const onUpdate = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', {
            update: {
              available: true,
              latestVersion: '2.1.255',
              checkUnavailableReason: null,
            },
          }),
          det('cursor-agent', {
            update: {
              available: false,
              latestVersion: null,
              checkUnavailableReason: null,
            },
          }),
        ]}
        onUpdate={onUpdate}
      />,
    );

    // Exactly one button: cursor answered "up to date" and offers no press,
    // which is also what localizes the click below to the right card.
    const buttons = updateButtons(el);
    expect(buttons).toHaveLength(1);
    act(() => {
      buttons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onUpdate).toHaveBeenCalledWith('claude');
  });

  it('offers the next version once a later check finds one newer than the last update installed', () => {
    const rowsAfterUpdate = (latestVersion: string): number =>
      updateButtons(
        render(
          <AgentConfigList
            {...baseProps}
            clis={[
              det('claude', {
                update: {
                  available: true,
                  latestVersion,
                  checkUnavailableReason: null,
                },
              }),
            ]}
            onUpdate={vi.fn()}
            updateResults={{
              claude: {
                kind: 'claude',
                ok: true,
                previousVersion: 'codex-cli 1.0.0',
                version: 'codex-cli 1.1.0',
                output: null,
                reason: null,
              },
            }}
          />,
        ),
      ).length;

    expect(rowsAfterUpdate('1.1.0')).toBe(0);
    expect(rowsAfterUpdate('1.2.0')).toBe(1);
  });

  it('says WHY a failed update failed on the card, with the full output on hover', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude')]}
        onUpdate={vi.fn()}
        updateResults={{
          claude: {
            kind: 'claude',
            ok: false,
            previousVersion: '2.1.251',
            version: '2.1.251',
            output: 'npm error code EACCES\n…forty lines of npm…',
            reason:
              "claude's updater has no permission to write /usr/local/lib.",
          },
        }}
      />,
    );

    // "Update failed" with the reason only on hover was REPORTED as no reason
    // at all, so the sentence is drawn — and the raw output stays reachable.
    const reason = el.querySelector('[data-slot="update-failure-reason"]');
    expect(reason?.textContent).toBe(
      "claude's updater has no permission to write /usr/local/lib.",
    );
    expect(reason?.getAttribute('title')).toBe(
      'npm error code EACCES\n…forty lines of npm…',
    );
  });
});

describe('AgentConfigList — the update dot', () => {
  const baseProps = {
    clis: bothFound,
    open: { claude: true, 'cursor-agent': true },
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBinaryPathCommit: vi.fn(),
    onBrowse: vi.fn(),
  };
  const waiting = {
    available: true,
    latestVersion: null,
    checkUnavailableReason: null,
  };
  const updateDots = (el: HTMLElement): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>('[aria-label="Update available"]'),
  ];

  it('draws a dot on the icon of a CLI whose update waits, and on no other row', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { update: waiting }), det('cursor-agent')]}
        onUpdate={vi.fn()}
      />,
    );

    const rows = el.querySelectorAll('[data-slot="agent-row"]');
    expect(updateDots(el)).toHaveLength(1);
    expect(updateDots(el)[0]!.getAttribute('title')).toBe('Update available');
    expect(rows[0]!.contains(updateDots(el)[0]!)).toBe(true);
    expect(
      rows[1]!.querySelector('[aria-label="Update available"]'),
    ).toBeNull();
  });
});

describe('AgentConfigList — the install band', () => {
  const baseProps = {
    clis: [
      det('claude'),
      det('cursor-agent', { found: false, path: null, version: null }),
      det('grok'),
    ],
    open: { claude: true, 'cursor-agent': true },
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBinaryPathCommit: vi.fn(),
    onBrowse: vi.fn(),
  };

  const installButtons = (el: HTMLElement): HTMLButtonElement[] =>
    shownButtons(el).filter((b) =>
      /^(Install|Installing…|Retry)$/.test(
        (b.querySelector('[data-slot="button-busy-label"]') ?? b).textContent ??
          '',
      ),
    );

  it('offers Install on the missing CLI’s card alone, and presses through to its kind', () => {
    const onInstall = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude'),
          det('cursor-agent', { found: false, path: null, version: null }),
          det('grok'),
          det('codex'),
        ]}
        onInstall={onInstall}
      />,
    );

    const bands = el.querySelectorAll('[data-slot="cli-install"]');
    expect(bands).toHaveLength(1);
    expect(bands[0]?.textContent).toContain(
      'Runs its maker’s own installer on this Mac.',
    );
    expect(
      bands[0]!
        .closest('[data-slot="agent-row-group"]')!
        .querySelector('[data-slot="agent-state"]')!.textContent,
    ).toBe('Not installed');
    const buttons = installButtons(el);
    expect(buttons).toHaveLength(1);
    act(() => {
      buttons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onInstall).toHaveBeenCalledWith('cursor-agent');
  });

  it('says why an install failed, offers a retry, and keeps the output on hover', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        onInstall={vi.fn()}
        installResults={{
          'cursor-agent': {
            kind: 'cursor-agent',
            ok: false,
            version: null,
            path: null,
            output: 'Downloading…\ncurl: (6) Could not resolve host',
            reason: 'curl: (6) Could not resolve host',
          },
        }}
      />,
    );

    const reason = el.querySelector('[data-slot="install-failure-reason"]');
    expect(reason?.textContent).toBe('curl: (6) Could not resolve host');
    expect(reason?.getAttribute('title')).toBe(
      'Downloading…\ncurl: (6) Could not resolve host',
    );
    expect(installButtons(el)[0]?.textContent).toBe('Retry');
  });
});

describe('AgentConfigList — the update press, More settings and the row layout', () => {
  const baseProps = {
    open: { claude: true, 'cursor-agent': true },
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBinaryPathCommit: vi.fn(),
    onBrowse: vi.fn(),
  };

  const groupOf = (el: HTMLElement, index: number): HTMLElement =>
    el.querySelectorAll<HTMLElement>('[data-slot="agent-row-group"]')[index]!;

  const buttonsNamed = (scope: ParentNode, text: string): HTMLButtonElement[] =>
    [...scope.querySelectorAll<HTMLButtonElement>('button')].filter(
      (b) => b.textContent?.trim() === text,
    );

  it('puts the Update press on the row only for an update the CLI says is waiting', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', {
            update: {
              available: true,
              latestVersion: '2.0.0',
              checkUnavailableReason: null,
            },
          }),
          det('cursor-agent'),
        ]}
        onUpdate={vi.fn()}
      />,
    );

    const row = groupOf(el, 0).querySelector<HTMLElement>(
      '[data-slot="agent-row"]',
    )!;
    expect(buttonsNamed(row, 'Update')).toHaveLength(1);
    expect(row.textContent).toContain('2.0.0 is out');
  });

  it('keeps More options closed, and its options and program location behind it, when the agent has its own settings', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: true })]}
        agentSettings={{ claude: <span>Let claude drive your browser</span> }}
      />,
    );

    expect(el.textContent).not.toContain('Let claude drive your browser');
    expect(el.querySelector('#agent-path-claude')).toBeNull();
    const more = buttonsNamed(el, 'More options')[0]!;
    expect(more.getAttribute('aria-expanded')).toBe('false');

    act(() => {
      more.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('Let claude drive your browser');
    expect(el.querySelector('#agent-path-claude')).not.toBeNull();
  });

  it('on a narrow row the name and the state each give way inside their own column, the state named whole on hover', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: false })]}
      />,
    );

    const row = groupOf(el, 0).querySelector<HTMLElement>(
      '[data-slot="agent-row"]',
    )!;
    const name = row.querySelector<HTMLElement>('[data-slot="agent-name"]')!;
    const state = row.querySelector<HTMLElement>('[data-slot="agent-state"]')!;
    expect(name.className).toContain('truncate');
    expect(state.className).toContain('min-w-0');
    expect(state.parentElement!.className).toContain('min-w-0');
    expect(state.querySelector('.truncate')).not.toBeNull();
    expect(state.title).toBe(state.textContent.trim());
  });
});

describe('AgentConfigList — the installed version', () => {
  it('is told whole in the opened row, and is not on the closed one', () => {
    const draw = (open: boolean): HTMLElement =>
      render(
        <AgentConfigList
          clis={[det('claude', { version: '2.1.332 (Claude Code)' })]}
          open={{ claude: open }}
          onToggle={vi.fn()}
          binaryPaths={createLiveValue({})}
          onBinaryPathChange={vi.fn()}
          onBinaryPathCommit={vi.fn()}
          onBrowse={vi.fn()}
        />,
      );

    expect(draw(false).textContent).not.toContain('2.1.332');
    expect(
      draw(true).querySelector('[data-slot="cli-update"]')!.textContent,
    ).toBe('Version 2.1.332 (Claude Code)');
  });
});

describe('AgentConfigList — an account needing sign-in shows on its agent row', () => {
  const claude = det('claude', {
    loggedIn: true,
    profileLogins: { '/Users/x/.claude-work': false },
  });
  const rowState = (
    updates: Partial<React.ComponentProps<typeof AgentConfigList>> = {},
  ): string | null =>
    render(
      <AgentConfigList
        clis={[claude]}
        open={{}}
        onToggle={vi.fn()}
        binaryPaths={createLiveValue({})}
        onBinaryPathChange={vi.fn()}
        onBinaryPathCommit={vi.fn()}
        onBrowse={vi.fn()}
        agentConfigurations={{ claude: null }}
        {...updates}
      />,
    ).querySelector('[data-slot="agent-state"]')!.textContent;

  it('says what the Settings badge counts, for a signed-out configuration, instead of Ready', () => {
    expect(rowState()).toBe(signInsNeededText(countCliSignInsNeeded([claude])));
  });

  it('says a failed update rather than the sign-in count', () => {
    expect(
      rowState({
        onUpdate: vi.fn(),
        updateResults: {
          claude: {
            kind: 'claude',
            ok: false,
            previousVersion: '1.2.3',
            version: '1.2.3',
            output: null,
            reason: null,
          },
        },
      }),
    ).toBe('Update failed');
  });
});

describe('AgentConfigList — a vendor’s own logo', () => {
  const baseProps = {
    clis: bothFound,
    open: {},
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBinaryPathCommit: vi.fn(),
    onBrowse: vi.fn(),
  };
  const identities = [
    identity('claude', 'Claude', 'bot'),
    {
      ...identity('cursor-agent', 'Cursor', 'terminal'),
      mark: { light: '<svg id="light"/>', dark: '<svg id="dark"/>' },
    },
  ];
  const tiles = (el: HTMLElement): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>('[data-slot="agent-row"]'),
  ];
  const logos = (row: HTMLElement): string[] =>
    [...row.querySelectorAll('img')].map((image) =>
      decodeURIComponent(image.getAttribute('src')!.split(',')[1]!),
    );

  it('draws the logo the daemon sent, one per theme, and the glyph on a row without one', () => {
    const el = render(
      <AgentIdentityContext.Provider value={identities}>
        <AgentConfigList {...baseProps} brandMarks />
      </AgentIdentityContext.Provider>,
    );

    const [claude, cursor] = tiles(el);
    expect(logos(cursor!)).toEqual(['<svg id="light"/>', '<svg id="dark"/>']);
    expect(logos(claude!)).toEqual([]);
    expect(claude!.querySelector('svg.lucide-bot')).not.toBeNull();
    expect(cursor!.querySelector('svg.lucide-square-terminal')).toBeNull();
  });

  it('keeps the glyph where the list did not ask for logos', () => {
    const el = render(
      <AgentIdentityContext.Provider value={identities}>
        <AgentConfigList {...baseProps} />
      </AgentIdentityContext.Provider>,
    );

    expect(el.querySelector('img')).toBeNull();
    expect(
      tiles(el)[1]!.querySelector('svg.lucide-square-terminal'),
    ).not.toBeNull();
  });
});
