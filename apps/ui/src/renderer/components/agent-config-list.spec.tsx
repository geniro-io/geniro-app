// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import type {
  CliDetection,
  CliKind,
  CliUpdateState,
} from '../../shared/contracts';
import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { isBusyButton } from '../__tests__/busy-button';
import { pressMemoryRowAction } from '../__tests__/memory-row-menu';
import { mountRoots } from '../__tests__/mount-into-document';
import { AgentIdentityContext } from '../agent-identity';
import { settingsWaitingCounts } from '../settings/settings-attention';
import { countCliSignInsNeeded } from '../settings/use-cli-attention';
import {
  AgentConfigList,
  cliUpdateRow,
  leadingVersion,
  statusFor,
} from './agent-config-list';
import type * as fieldModule from './field';
import { createLiveValue } from './live-value';
import type { StatusTone } from './status-dot';
import {
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
} from './ui/touch-reach';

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
const noneFound: CliDetection[] = [
  det('claude', { found: false, path: null, version: null }),
  det('cursor-agent', { found: false, path: null, version: null }),
];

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

  // Either CLI's own answer can flip this — asserted through cursor-agent.
  it.each([
    { loggedIn: true, tone: 'ok' },
    { loggedIn: false, tone: 'warn' },
    // The safety property this whole shape exists for: a failed/absent probe
    // must NOT read as signed-out, or a signed-in user would be told to sign
    // in for nothing.
    { loggedIn: null, tone: 'ok' },
  ] as { loggedIn: boolean | null; tone: StatusTone }[])(
    'found cursor-agent with loggedIn=$loggedIn → $tone',
    ({ loggedIn, tone }) => {
      const clis = [det('claude'), det('cursor-agent', { loggedIn })];
      expect(statusFor(clis, 'cursor-agent').tone).toBe(tone);
    },
  );

  it.each(['claude', 'cursor-agent'] as CliKind[])(
    'not-found %s is bad regardless of loggedIn',
    (kind) => {
      expect(statusFor(noneFound, kind)).toEqual({
        label: 'Not installed',
        tone: 'bad',
        version: null,
      });
      // A kind with no detection entry at all reads the same as not-found.
      expect(statusFor([], kind).tone).toBe('bad');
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

  it('carries the probed version beside the label, when present', () => {
    expect(statusFor(bothFound, 'claude')).toEqual({
      label: 'Ready',
      tone: 'ok',
      version: '1.2.3',
    });
    expect(
      statusFor(
        [det('claude'), det('cursor-agent', { loggedIn: false })],
        'cursor-agent',
      ),
    ).toEqual({ label: 'Not signed in', tone: 'warn', version: '1.2.3' });

    const versionless = [
      det('claude', { version: null }),
      det('cursor-agent', { version: null }),
    ];
    expect(statusFor(versionless, 'claude')).toEqual({
      label: 'Ready',
      tone: 'ok',
      version: null,
    });
  });

  it.each([
    {
      profileLogins: { '/a': true, '/b': false },
      name: 'one configuration signed out',
    },
    {
      profileLogins: { '/a': false, '/b': false },
      name: 'two configurations signed out',
    },
  ])('reads the default setup alone, with $name', ({ profileLogins }) => {
    const clis = [
      det('claude', { loggedIn: true, profileLogins }),
      det('cursor-agent'),
    ];
    expect(statusFor(clis, 'claude')).toEqual({
      label: 'Ready',
      tone: 'ok',
      version: '1.2.3',
    });
  });

  it('keeps the default profile’s own sign-in warning ahead of a configuration’s', () => {
    const clis = [
      det('claude', { loggedIn: false, profileLogins: { '/b': false } }),
      det('cursor-agent'),
    ];
    expect(statusFor(clis, 'claude')).toEqual({
      label: 'Not signed in',
      tone: 'warn',
      version: '1.2.3',
    });
  });

  it('reads a configuration whose sign-in is unknown as ready', () => {
    const clis = [
      det('claude', { loggedIn: true, profileLogins: { '/b': null } }),
      det('cursor-agent'),
    ];
    expect(statusFor(clis, 'claude').tone).toBe('ok');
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
    onBrowse: vi.fn(),
  };

  it('gives an agent row and its fold chevron a 40px press on a phone', () => {
    const el = render(<AgentConfigList {...baseProps} />);
    const toggle = el.querySelector<HTMLButtonElement>(
      'button[aria-label="Hide Claude"]',
    )!;
    expect(toggle.className.split(/\s+/)).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_CLASS.split(' ')),
    );
    const row = el.querySelector('[data-slot="agent-row"] > button')!;
    expect(row.className.split(/\s+/)).toEqual(
      expect.arrayContaining(PHONE_TOUCH_REACH_TALL_CLASS.split(' ')),
    );
  });

  it('keeps the binary path typed and Browse… live when the path is not locked', () => {
    const onBrowse = vi.fn();
    const el = render(<AgentConfigList {...baseProps} onBrowse={onBrowse} />);
    const input = el.querySelector<HTMLInputElement>('#agent-path-claude')!;
    expect(input.disabled).toBe(false);
    expect(el.textContent).not.toContain('Change this on your Mac.');
    const browse = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Browse…',
    )!;
    act(() => {
      browse.click();
    });
    expect(onBrowse).toHaveBeenCalledWith('claude');
    act(() => {
      el.querySelector<HTMLButtonElement>(
        'button[aria-label="About Binary path"]',
      )!.click();
    });
    expect(document.body.textContent).toContain('Browse lets you pick');
  });

  it('locks the binary path and drops Browse… and its help line when the owner says it is the Mac’s to change', () => {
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
    act(() => {
      el.querySelector<HTMLButtonElement>(
        'button[aria-label="About Binary path"]',
      )!.click();
    });
    expect(document.body.textContent).toContain('looks for claude by itself');
    expect(document.body.textContent).not.toContain('Browse lets you pick');
  });

  it('offers no sign-in control when the owner passes none — onboarding’s shape', () => {
    const el = render(<AgentConfigList {...baseProps} />);
    expect(
      [...el.querySelectorAll('button')].some((b) =>
        b.textContent?.includes('Sign in'),
      ),
    ).toBe(false);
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
    expect(group.textContent).not.toContain('Not signed in');
  });

  it('explains it once under the row, collapsed or open', () => {
    for (const open of [false, true]) {
      const notes = groupOf(draw(unreadable, open)).querySelectorAll(
        '[data-slot="keychain-unreadable"]',
      );
      expect(notes).toHaveLength(1);
      expect(notes[0]!.textContent).toBe(
        "macOS didn't give claude its saved sign-in (Keychain). You are probably still signed in. Restarting your Mac usually fixes it; then press Re-check.",
      );
    }
  });

  it('offers no Sign in, which would be saved in the same Keychain', () => {
    const el = draw(unreadable);
    expect(el.textContent).not.toContain('Sign in');
    expect(el.textContent).toContain('Sign-in unavailable');
  });

  it('leaves a signed-out account saying Not signed in, with its Sign in', () => {
    const el = draw(det('claude', { loggedIn: false }));
    expect(el.textContent).toContain('Not signed in');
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

  it('holds Sign in again while another sign-in owns the screen', async () => {
    const onSignIn = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { loggedIn: true }),
          det('cursor-agent', { loggedIn: false }),
        ]}
        onSignIn={onSignIn}
        onSignOut={vi.fn()}
        signingIn="cursor-agent"
      />,
    );

    await pressMemoryRowAction(defaultSetupRow(el, 0), 'Sign in again');
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('keeps the default setup’s menu, held, while its own sign-in runs', async () => {
    const onSignIn = vi.fn();
    const onSignOut = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: true })]}
        onSignIn={onSignIn}
        onSignOut={onSignOut}
        login={{
          kind: 'claude',
          session: {
            id: 'login-1',
            agent: 'claude',
            status: 'waiting',
            url: null,
            message: null,
          },
          error: null,
          onSubmitCode: vi.fn(),
          onCancel: vi.fn(),
          onDismiss: vi.fn(),
        }}
      />,
    );

    await pressMemoryRowAction(defaultSetupRow(el, 0), 'Sign in again');
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it('names the account the default setup is signed in to, and none when signed out', () => {
    const account = {
      email: 'sergey@example.com',
      organization: null,
      plan: 'Max 5x',
    };
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { loggedIn: true, account }),
          det('cursor-agent', { loggedIn: false, account }),
        ]}
        onSignIn={vi.fn()}
        onSignOut={vi.fn()}
      />,
    );
    const captionOf = (index: number): string | null =>
      defaultSetupRow(el, index).querySelector('[data-slot="account-caption"]')
        ?.textContent ?? null;

    expect(captionOf(0)).toBe('sergey@example.com · Max 5x');
    expect(captionOf(1)).toBeNull();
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

  it('marks only the card whose sign-in is running', () => {
    // Two cards, one flag. A component that keyed the pending state off
    // anything but the kind would spin both.
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { loggedIn: false }),
          det('cursor-agent', { loggedIn: false }),
        ]}
        onSignIn={vi.fn()}
        onSignOut={vi.fn()}
        signingIn="cursor-agent"
      />,
    );

    expect(accountButtons(el).map((f) => f.label)).toEqual([
      'Sign in',
      'Signing in…',
    ]);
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

    expect(defaultSetupRow(el, 0).textContent).toContain('Default profile');
    expect(defaultSetupRow(el, 1).textContent).not.toContain('Default profile');
    expect(defaultSetupRow(el, 1).textContent).toContain('cursor-agent');
  });

  it('adds no profile qualifier when nothing says the account is per-profile', () => {
    // Onboarding's shape, and the pre-capability moment on Settings. At first run
    // there are no profiles to distinguish, and a prefix that might be wrong is
    // worse than none.
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: false })]}
        onSignIn={vi.fn()}
      />,
    );

    expect(el.textContent).toContain('Not signed in');
    expect(el.textContent).not.toContain('Default profile');
  });

  it('renders NO control rather than the wrong verb when its handler is absent', () => {
    // Onboarding's shape, now that the state can call for either action: a
    // signed-in card with no `onSignOut` must show nothing, not fall through to
    // Sign in. Falling through would put the one action the user cannot need on
    // the one screen with no way to reach the right one.
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: true })]}
        onSignIn={vi.fn()}
      />,
    );

    expect(accountButtons(el)).toHaveLength(0);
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

  it('says why a CLI cannot be asked, beside that check', () => {
    expect(
      cliUpdateRow(
        {
          ...nothingKnown,
          checkUnavailableReason: 'claude has no check of its own.',
        },
        undefined,
      ),
    ).toEqual({
      text: 'claude has no check of its own.',
      tone: 'muted',
      press: 'check',
    });
  });

  it('offers nothing when the CLI answered that it is up to date', () => {
    // The app's own rule about controls with nothing behind them. Re-asking is
    // what `Re-check` above the list does, and it re-runs this very probe.
    expect(
      cliUpdateRow({ ...nothingKnown, available: false }, undefined),
    ).toEqual({ text: 'Up to date', tone: 'muted', press: null });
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
      text: 'Update available · 2026.09.02-c22c1a3',
      tone: 'news',
      press: 'update',
    });

    // An update the CLI announced without naming a version still earns the
    // press — the row simply has one fewer fact to state.
    expect(
      cliUpdateRow({ ...nothingKnown, available: true }, undefined),
    ).toEqual({
      text: 'Update available',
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

  it('claims nothing about the version when either read failed', () => {
    // A clean exit with an unreadable `--version` is not evidence of being up
    // to date. Reporting "Already on the latest version" here would state a
    // comparison that never happened.
    for (const versions of [
      { previousVersion: null, version: '2.1.255' },
      { previousVersion: '2.1.251', version: null },
    ]) {
      expect(
        cliUpdateRow(nothingKnown, {
          kind: 'claude',
          ok: true,
          output: null,
          reason: null,
          ...versions,
        }),
      ).toEqual({ text: 'Update finished', tone: 'muted', press: null });
    }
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
    onBrowse: vi.fn(),
  };

  const updateButtons = (el: HTMLElement): HTMLButtonElement[] =>
    shownButtons(el).filter((b) => b.textContent?.startsWith('Updat'));

  it('draws no band at all when the owner passes no handler — onboarding’s shape', () => {
    // An out-of-date CLI is not a setup step, and onboarding has nowhere to
    // report what an update did.
    const el = render(<AgentConfigList {...baseProps} />);

    expect(updateButtons(el)).toHaveLength(0);
    expect(el.textContent).not.toContain('Up to date');
  });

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

  it('says on the Update button what pressing it does', () => {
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
        ]}
        onUpdate={vi.fn()}
      />,
    );

    const button = updateButtons(el)[0]!;
    expect(button.title).toContain('own updater on this Mac');
  });

  it('names an available update in its row, beside the one Update button', () => {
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
        onUpdate={vi.fn()}
      />,
    );

    const rows = el.querySelectorAll('[data-slot="agent-row"]');
    expect(rows[0]!.textContent).toContain('Update available · 2.1.255');
    expect(rows[1]!.textContent).not.toContain('Update available');
    expect(updateButtons(el)).toHaveLength(1);
    expect(rows[0]!.contains(updateButtons(el)[0]!)).toBe(true);
  });

  it.each([
    ['a first check', undefined],
    [
      'a check after a failed one',
      {
        claude: {
          kind: 'claude' as const,
          ok: false,
          previousVersion: null,
          version: null,
          output: 'offline',
          reason: 'offline',
        },
      },
    ],
  ])(
    'never draws Update while %s runs on a CLI no newer version is known of, and keeps the pressed button’s words',
    (_, updateResults) => {
      const el = render(
        <AgentConfigList
          {...baseProps}
          clis={[det('claude')]}
          onUpdate={vi.fn()}
          updating={new Set(['claude'] as const)}
          updateResults={updateResults}
        />,
      );

      expect(updateButtons(el)).toHaveLength(0);
      const check = shownButtons(el).find(
        (b) => b.textContent === 'Check for updates',
      );
      expect(isBusyButton(check)).toBe(true);
      expect(
        el.querySelector('[data-slot="agent-state"]')!.textContent,
      ).toContain('Checking…');
    },
  );

  it('says "Updating…" in the row’s state and holds Update while main runs that CLI’s update', () => {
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
        ]}
        onUpdate={vi.fn()}
        updating={new Set(['claude'] as const)}
      />,
    );

    expect(el.textContent).toContain('Updating…');
    expect(updateButtons(el)[0]!.textContent).toBe('Update');
    expect(isBusyButton(updateButtons(el)[0])).toBe(true);
  });

  it('offers no update for a binary that was not found', () => {
    // The same gate the sign-in control carries, for its reason: pressing this
    // would run a binary that is not there.
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', {
            found: false,
            path: null,
            version: null,
            update: {
              available: true,
              latestVersion: '2.1.255',
              checkUnavailableReason: null,
            },
          }),
        ]}
        onUpdate={vi.fn()}
      />,
    );

    expect(updateButtons(el)).toHaveLength(0);
  });

  it('spins the running card’s button and leaves the other card alone', () => {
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
              available: true,
              latestVersion: '2026.09.02',
              checkUnavailableReason: null,
            },
          }),
        ]}
        onUpdate={vi.fn()}
        updating={new Set(['claude'] as const)}
      />,
    );

    const buttons = updateButtons(el);
    expect(buttons).toHaveLength(2);
    // A second press would run a second installer over the files the first is
    // writing, so the running card's button takes no press — and only that one.
    expect(isBusyButton(buttons[0])).toBe(true);
    expect(buttons[1]!.disabled).toBe(false);
    expect(buttons[1]!.hasAttribute('aria-busy')).toBe(false);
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

  it("draws no dot while that CLI's update runs", () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { update: waiting })]}
        onUpdate={vi.fn()}
        updating={new Set(['claude'] as const)}
      />,
    );

    expect(updateDots(el)).toHaveLength(0);
  });

  it('draws no dot on a list with no update handler — onboarding’s shape', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { update: waiting })]}
      />,
    );

    expect(updateDots(el)).toHaveLength(0);
  });

  it('draws no dot for a CLI that could not be asked, that is current, or that is not installed', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude'),
          det('cursor-agent', {
            update: {
              available: false,
              latestVersion: null,
              checkUnavailableReason: null,
            },
          }),
          det('codex', {
            found: false,
            path: null,
            version: null,
            update: waiting,
          }),
        ]}
        onUpdate={vi.fn()}
      />,
    );

    expect(updateDots(el)).toHaveLength(0);
  });

  it('keeps the dot beside the Not signed in state, for a signed-out CLI whose update waits', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', { loggedIn: false, update: waiting }),
          det('cursor-agent'),
        ]}
        onUpdate={vi.fn()}
        onSignIn={vi.fn()}
      />,
    );

    const row = el.querySelector('[data-slot="agent-row"]')!;
    expect(row.textContent).toContain('Not signed in');
    expect(row.querySelector('[aria-label="Update available"]')).not.toBeNull();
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
      'cursor-agent is not installed on this Mac.',
    );
    const buttons = installButtons(el);
    expect(buttons).toHaveLength(1);
    act(() => {
      buttons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onInstall).toHaveBeenCalledWith('cursor-agent');
  });

  it('explains what Install and the path field mean, and draws no "?" on the default row', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude'),
          det('cursor-agent', { found: false, path: null, version: null }),
        ]}
        onInstall={vi.fn()}
      />,
    );

    expect(installButtons(el)[0]!.title).toContain('installer');
    expect(
      el.querySelector('button[aria-label="About Binary path (optional)"]'),
    ).not.toBeNull();
    expect(
      el.querySelector('button[aria-label="About Binary path"]'),
    ).not.toBeNull();
    // The default row of a found CLI leads with its colour and carries no "?".
    const defaultRow = el.querySelector<HTMLElement>(
      '[data-slot="agent-default-profile"]',
    );
    expect(defaultRow).not.toBeNull();
    expect(defaultRow!.querySelector('[data-color="blue"]')).not.toBeNull();
    expect(defaultRow!.querySelector('button[aria-label^="About"]')).toBeNull();
  });

  it('marks the binary path optional only where Install is offered', () => {
    const el = render(<AgentConfigList {...baseProps} onInstall={vi.fn()} />);

    const labels = [...el.querySelectorAll('label')].map((l) => l.textContent);
    expect(labels).toContain('Binary path (optional)');
    // The found card's field is not optional — it IS the binary in use.
    expect(labels).toContain('Binary path');
  });

  it('offers no Install while detection is still running', () => {
    const el = render(
      <AgentConfigList {...baseProps} clis={null} onInstall={vi.fn()} />,
    );

    expect(installButtons(el)).toHaveLength(0);
  });

  it('draws nothing without a handler', () => {
    const el = render(<AgentConfigList {...baseProps} />);

    expect(el.querySelector('[data-slot="cli-install"]')).toBeNull();
    expect(
      [...el.querySelectorAll('label')].map((l) => l.textContent),
    ).not.toContain('Binary path (optional)');
  });

  it('spins the button, keeping it focusable, while that CLI installs', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        onInstall={vi.fn()}
        installing={new Set(['cursor-agent'] as const)}
      />,
    );

    const [button] = installButtons(el);
    expect(button?.querySelector('[data-slot="button-busy-label"]')).toBeNull();
    expect(button?.textContent).toBe('Install');
    expect(isBusyButton(button)).toBe(true);
  });

  it('reads Installing… on the row, not Not installed, while that CLI installs', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        onInstall={vi.fn()}
        installing={new Set(['cursor-agent'] as const)}
      />,
    );

    const marks = [...el.querySelectorAll('[data-slot="status-dot"]')].map(
      (mark) => mark.textContent,
    );
    expect(marks).toEqual(['Ready', 'Installing…', 'Ready', 'Not installed']);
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

describe('AgentConfigList — the card header', () => {
  const baseProps = {
    clis: [det('claude'), det('cursor-agent'), det('grok'), det('codex')],
    open: {},
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
    onBrowse: vi.fn(),
  };

  const names = (el: HTMLElement): Element[] => [
    ...el.querySelectorAll('[data-slot="agent-name"]'),
  ];

  it('names each card by the identity the daemon published, not by its binary', () => {
    const el = render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <AgentConfigList {...baseProps} />
      </AgentIdentityContext.Provider>,
    );

    expect(names(el).map((name) => name.textContent)).toEqual([
      'Claude',
      'Cursor',
      'Grok',
      'Codex',
    ]);
    // The readiness beside the name is untouched by the rename.
    const header = names(el)[1]!.closest('button')!.textContent;
    expect(header).toContain('Ready');
    expect(header).toContain('1.2.3');
  });

  it('draws the published glyph beside the name', () => {
    const el = render(
      <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
        <AgentConfigList {...baseProps} />
      </AgentIdentityContext.Provider>,
    );
    const [claude, cursor, grok, codex] = names(el);

    expect(claude!.querySelector('svg.lucide-bot')).not.toBeNull();
    expect(cursor!.querySelector('svg.lucide-square-terminal')).not.toBeNull();
    expect(grok!.querySelector('svg.lucide-square-terminal')).not.toBeNull();
    expect(codex!.querySelector('svg.lucide-code')).not.toBeNull();
  });

  it('falls back to the kind and the generic glyph before identities have loaded', () => {
    const el = render(<AgentConfigList {...baseProps} />);

    expect(names(el).map((name) => name.textContent)).toEqual([
      'claude',
      'cursor-agent',
      'grok',
      'codex',
    ]);
    for (const name of names(el)) {
      expect(name.querySelector('svg.lucide-bot')).not.toBeNull();
    }
  });
});

describe('AgentConfigList — the update press, More settings and the row layout', () => {
  const baseProps = {
    open: { claude: true, 'cursor-agent': true },
    onToggle: vi.fn(),
    binaryPaths: createLiveValue({}),
    onBinaryPathChange: vi.fn(),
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
    expect(row.textContent).toContain('Update available · 2.0.0');
  });

  it('keeps Update off the row of a CLI that cannot be asked, and offers its check in the body with why', () => {
    const onUpdate = vi.fn();
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', {
            update: {
              available: null,
              latestVersion: null,
              checkUnavailableReason: 'claude has no check of its own.',
            },
          }),
        ]}
        onUpdate={onUpdate}
      />,
    );

    const row = groupOf(el, 0).querySelector<HTMLElement>(
      '[data-slot="agent-row"]',
    )!;
    expect(buttonsNamed(row, 'Update')).toHaveLength(0);
    expect(row.textContent).not.toContain('Update');
    const band = groupOf(el, 0).querySelector<HTMLElement>(
      '[data-slot="cli-update"]',
    )!;
    expect(band.textContent).toContain('claude has no check of its own.');
    expect(buttonsNamed(band, 'Update')).toHaveLength(0);
    const check = buttonsNamed(band, 'Check for updates')[0]!;
    expect(check.title).toContain('installs it if there is one');
    expect(check.closest('.hidden')).toBeNull();
    act(() => {
      check.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onUpdate).toHaveBeenCalledWith('claude');
  });

  it('offers no press at all for a CLI that answered up to date', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', {
            update: {
              available: false,
              latestVersion: null,
              checkUnavailableReason: null,
            },
          }),
        ]}
        onUpdate={vi.fn()}
      />,
    );

    expect(buttonsNamed(el, 'Update')).toHaveLength(0);
    expect(buttonsNamed(el, 'Check for updates')).toHaveLength(0);
  });

  it('keeps More settings closed, and its options and binary path behind it, when the agent has its own settings', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: true })]}
        agentSettings={{ claude: <span>Let claude drive your browser</span> }}
      />,
    );

    expect(el.textContent).not.toContain('Let claude drive your browser');
    expect(el.querySelector('#agent-path-claude')).toBeNull();
    const more = buttonsNamed(el, 'More settings')[0]!;
    expect(more.getAttribute('aria-expanded')).toBe('false');

    act(() => {
      more.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(el.textContent).toContain('Let claude drive your browser');
    expect(el.querySelector('#agent-path-claude')).not.toBeNull();
  });

  it('draws the binary path in the body, with no fold, for a caller that passes no settings of the agent', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: true })]}
      />,
    );

    expect(el.querySelector('#agent-path-claude')).not.toBeNull();
    expect(buttonsNamed(el, 'More settings')).toHaveLength(0);
  });

  it('on a narrow row the name stays whole, and the status shares one flex row with the version without shrinking of its own', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[det('claude', { loggedIn: false })]}
      />,
    );

    const row = groupOf(el, 0).querySelector<HTMLElement>(
      '[data-slot="agent-row"]',
    )!;
    expect(row.querySelector('[data-slot="agent-name"]')!.className).toContain(
      'shrink-0',
    );
    const version = row.querySelector<HTMLElement>('.type-mono')!;
    expect(version.className).toContain('truncate');
    expect(version.className).not.toMatch(/shrink-\[/);
    const state = row.querySelector<HTMLElement>('[data-slot="agent-state"]')!;
    expect(state.className).toContain('shrink-0');
    expect(state.className).toContain('max-w-full');
    expect(state.parentElement).toBe(version.parentElement);
    expect(state.parentElement!.className).toContain('min-w-0');
    expect(state.querySelector('.truncate')).not.toBeNull();
    expect(state.title).toBe(state.textContent.trim());
  });

  it('keeps the whole state text on hover when the update version runs long', () => {
    const el = render(
      <AgentConfigList
        {...baseProps}
        clis={[
          det('claude', {
            update: {
              available: true,
              latestVersion: '2026.12.11-cafe123',
              checkUnavailableReason: null,
            },
          }),
        ]}
        onUpdate={vi.fn()}
      />,
    );

    const state = groupOf(el, 0).querySelector<HTMLElement>(
      '[data-slot="agent-state"]',
    )!;
    expect(state.title).toBe('Update available · 2026.12.11-cafe123');
  });
});

describe('leadingVersion', () => {
  it("keeps the leading version number of each CLI's own string", () => {
    expect(leadingVersion('2.1.332 (Claude Code)')).toBe('2.1.332');
    expect(leadingVersion('2026.11.22-e9042b2')).toBe('2026.11.22');
    expect(leadingVersion('codex-cli 0.172.0')).toBe('0.172.0');
  });
});

describe('AgentConfigList — the version on a phone', () => {
  it('draws the full version for a desktop and its leading number for a phone, with the full string as the tooltip', () => {
    const el = render(
      <AgentConfigList
        clis={[det('claude', { version: '2.1.332 (Claude Code)' })]}
        open={{ claude: true }}
        onToggle={vi.fn()}
        binaryPaths={createLiveValue({})}
        onBinaryPathChange={vi.fn()}
        onBrowse={vi.fn()}
      />,
    );

    const full = el.querySelector<HTMLElement>(
      '[title="2.1.332 (Claude Code)"]',
    );
    expect(full).not.toBeNull();
    const desktop = full!.querySelector<HTMLElement>('.max-sm\\:hidden');
    const phone = full!.querySelector<HTMLElement>('.max-sm\\:inline');
    expect(desktop?.textContent).toBe('2.1.332 (Claude Code)');
    expect(phone?.textContent).toBe('2.1.332');
  });
});

describe('AgentConfigList — typing a binary path redraws the field, not the card', () => {
  it('leaves the card’s fields alone while a path is typed, and reports each change', () => {
    const onBinaryPathChange = vi.fn();
    const paths = createLiveValue<Partial<Record<CliKind, string>>>({});
    ({ root, container } = openRoot());
    act(() => {
      root!.render(
        <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
          <AgentConfigList
            clis={[det('claude')]}
            open={{ claude: true }}
            onToggle={() => undefined}
            binaryPaths={paths}
            onBinaryPathChange={onBinaryPathChange}
            onBrowse={() => undefined}
          />
        </AgentIdentityContext.Provider>,
      );
    });
    const field = container.querySelector<HTMLInputElement>(
      'input[placeholder="Auto-detect on PATH"]',
    )!;
    const setValue = (text: string): void => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!;
      act(() => {
        setter.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    setValue('/');
    const before = renders.field;

    setValue('/u');
    setValue('/us');

    expect(renders.field).toBe(before);
    expect(paths.get().claude).toBe('/us');
    expect(onBinaryPathChange).toHaveBeenLastCalledWith('claude', '/us');
  });
});

describe('AgentConfigList — a signed-out configuration shows on its agent row', () => {
  const configDir = '/Users/x/.claude-work';
  const draw = (
    claude: CliDetection,
    agentConfigurations: React.ComponentProps<
      typeof AgentConfigList
    >['agentConfigurations'] = { claude: null },
  ): HTMLElement =>
    render(
      <AgentConfigList
        clis={[claude]}
        open={{}}
        onToggle={vi.fn()}
        binaryPaths={createLiveValue({})}
        onBinaryPathChange={vi.fn()}
        onBrowse={vi.fn()}
        agentConfigurations={agentConfigurations}
      />,
    ).querySelector<HTMLElement>('[data-slot="agent-row-group"]')!;
  const state = (group: HTMLElement): HTMLElement =>
    group.querySelector<HTMLElement>('[data-slot="agent-state"]')!;

  it('counts it on the collapsed row, warned and barred', () => {
    const group = draw(
      det('claude', { loggedIn: true, profileLogins: { [configDir]: false } }),
    );

    expect(state(group).textContent).toBe('1 account needs sign-in');
    expect(
      state(group).querySelector<HTMLElement>('[data-slot="status-dot"]')!
        .dataset.tone,
    ).toBe('warn');
    expect(group.querySelector('[data-slot="attention-bar"]')).not.toBeNull();
    expect(group.querySelector('[title="1.2.3"]')!.className).toContain(
      'max-sm:hidden',
    );
  });

  it('adds the default account to the count when it is signed out too', () => {
    const group = draw(
      det('claude', { loggedIn: false, profileLogins: { [configDir]: false } }),
    );

    expect(state(group).textContent).toBe('2 accounts need sign-in');
  });

  it('counts what the Settings badge counts', () => {
    const detections = [
      det('claude', {
        loggedIn: true,
        profileLogins: { [configDir]: false, '/Users/x/.claude-b': true },
      }),
    ];
    const badge = settingsWaitingCounts({
      cliUpdatesAvailable: 0,
      cliSignInsNeeded: countCliSignInsNeeded(detections),
      memoryWaiting: 0,
    });

    expect(badge.agents).toBe(1);
    expect(state(draw(detections[0]!)).textContent).toContain(
      String(badge.agents),
    );
  });

  it('keeps Ready and no bar while every configuration is signed in', () => {
    const group = draw(
      det('claude', { loggedIn: true, profileLogins: { [configDir]: true } }),
    );

    expect(state(group).textContent).toBe('Ready');
    expect(group.querySelector('[data-slot="attention-bar"]')).toBeNull();
  });

  const known = {
    available: true,
    latestVersion: '2.1.255',
    checkUnavailableReason: null,
  };
  const failed = {
    claude: {
      kind: 'claude' as const,
      ok: false,
      previousVersion: '1.2.3',
      version: '1.2.3',
      output: null,
      reason: null,
    },
  };

  it.each([
    ['a failed update', 'Update failed', {}, { updateResults: failed }],
    [
      'an update on its way',
      'Updating…',
      { update: known },
      { updating: new Set(['claude'] as const) },
    ],
    [
      'a check on its way',
      'Checking…',
      {},
      { updating: new Set(['claude'] as const) },
    ],
  ])(
    'says %s instead of the count, barred and with the version kept',
    (_case, word, detected, updates) => {
      const group = render(
        <AgentConfigList
          clis={[
            det('claude', {
              loggedIn: true,
              profileLogins: { [configDir]: false },
              ...detected,
            }),
          ]}
          open={{}}
          onToggle={vi.fn()}
          binaryPaths={createLiveValue({})}
          onBinaryPathChange={vi.fn()}
          onBrowse={vi.fn()}
          agentConfigurations={{ claude: null }}
          onUpdate={vi.fn()}
          {...updates}
        />,
      ).querySelector<HTMLElement>('[data-slot="agent-row-group"]')!;

      expect(state(group).textContent).toBe(word);
      expect(group.querySelector('[data-slot="attention-bar"]')).not.toBeNull();
      expect(group.querySelector('[title="1.2.3"]')!.className).not.toContain(
        'max-sm:hidden',
      );
    },
  );

  it('says nothing of configurations where none are drawn (onboarding)', () => {
    const el = render(
      <AgentConfigList
        clis={[det('claude', { profileLogins: { [configDir]: false } })]}
        open={{}}
        onToggle={vi.fn()}
        binaryPaths={createLiveValue({})}
        onBinaryPathChange={vi.fn()}
        onBrowse={vi.fn()}
      />,
    );

    expect(el.querySelector('[data-slot="agent-state"]')!.textContent).toBe(
      'Ready',
    );
  });
});
