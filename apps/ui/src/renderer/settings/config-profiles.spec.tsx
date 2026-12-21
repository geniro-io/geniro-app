// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  CliAccount,
  CliKind,
  ConfigProfile,
} from '../../shared/contracts';
import { PUBLISHED_IDENTITIES } from '../__fixtures__/agent-identities';
import { isBusyButton } from '../__tests__/busy-button';
import {
  memoryRowActions,
  pressMemoryRowAction,
} from '../__tests__/memory-row-menu';
import { mountRoots } from '../__tests__/mount-into-document';
import { runtime } from '../__tests__/remote-runtime';
import { AgentIdentityContext } from '../agent-identity';
import {
  addConfigProfile,
  ConfigProfileList,
  defaultName,
} from './config-profiles';

vi.mock('../remote/remote-session', async (importOriginal) =>
  (await import('../__tests__/remote-runtime')).remoteSessionAsRuntime(
    importOriginal,
  ),
);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

const profile = (over: Partial<ConfigProfile> = {}): ConfigProfile => ({
  id: 'p1',
  name: 'Work',
  dir: '/Users/x/.claude-work',
  color: 'blue',
  agent: 'claude',
  ...over,
});

function render(
  profiles: ConfigProfile[],
  pick: () => Promise<string | null> = async () => null,
  agent: CliKind = 'claude',
  compact = false,
): { el: HTMLElement; changes: ConfigProfile[][] } {
  ({ root, container } = openRoot());
  const changes: ConfigProfile[][] = [];
  act(() => {
    root.render(
      <ConfigProfileList
        compact={compact}
        agent={agent}
        profiles={profiles}
        onChange={(next) => changes.push(next)}
        onPickDirectory={pick}
      />,
    );
  });
  return { el: container, changes };
}

afterEach(() => {
  vi.restoreAllMocks();
  runtime.remote = false;
});

const openRoot = mountRoots();

describe('ConfigProfileList — a new configuration', () => {
  it('offers signing in to a new configuration beside adding a folder, only when it can', () => {
    const onCreateNew = vi.fn();
    ({ root, container } = openRoot());
    act(() => {
      root.render(
        <AgentIdentityContext.Provider value={PUBLISHED_IDENTITIES}>
          <ConfigProfileList
            agent="codex"
            profiles={[]}
            onChange={() => undefined}
            onPickDirectory={async () => null}
            onCreateNew={onCreateNew}
          />
        </AgentIdentityContext.Provider>,
      );
    });
    const labels = [...container.querySelectorAll('button')]
      .map((b) => b.textContent)
      .filter((text) => text !== '');
    expect(labels).toEqual([
      'Sign in to a new configuration',
      'Add existing folder',
    ]);

    const create = container.querySelector<HTMLElement>(
      'button[title^="Makes a new folder"]',
    )!;
    expect(create.getAttribute('title')).toBe(
      "Makes a new folder for Codex in Geniro's data folder and opens the Codex sign-in there, in your browser.",
    );
    expect(
      container
        .querySelector('button[title^="Choose a folder"]')
        ?.getAttribute('title'),
    ).toBe(
      'Choose a folder Codex already uses as a configuration and add it to this list.',
    );
    act(() => {
      create.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onCreateNew).toHaveBeenCalledTimes(1);
  });

  it('keeps the single Add configuration button where no sign-in is possible', () => {
    const { el } = render([]);
    expect(
      [...el.querySelectorAll('button')]
        .map((b) => b.textContent)
        .filter((text) => text !== ''),
    ).toEqual(['Add configuration']);
  });
});

/**
 * Type into a controlled field the way React's own onChange sees it.
 *
 * React tracks an input's value on the node, so assigning `.value` directly and
 * firing `input` is swallowed — the handler never runs and the assertion passes
 * against a component that did nothing. The native setter is what defeats the
 * tracker; the same helper is in `fast-actions.spec.tsx` for the same reason.
 */
function type(el: HTMLInputElement, value: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set?.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/** The one control whose label starts with `text` — rows are keyed by name. */
/** The nth configuration row, in the order the list draws them. */
function rowAt(el: HTMLElement, index: number): HTMLElement {
  return el.querySelectorAll<HTMLElement>('[data-slot="config-profile-row"]')[
    index
  ]!;
}

function byLabel(el: HTMLElement, text: string): HTMLElement {
  const found = [...el.querySelectorAll<HTMLElement>('[aria-label]')].find(
    (node) => node.getAttribute('aria-label')?.startsWith(text),
  );
  expect(found, `no control labelled ${text}`).toBeDefined();
  return found!;
}

describe('ConfigProfileList', () => {
  it('draws the onboarding form as its rows alone, leaving Add profile to the agent row', () => {
    const { el } = render([], async () => '/tmp/work-profile', 'claude', true);
    expect(el.textContent).not.toContain('None yet');
    expect(el.textContent).not.toContain('Configurations');
    expect(el.querySelector('button')).toBeNull();
  });

  it('adds a picked folder as a new profile once, named after the folder', async () => {
    const changes: ConfigProfile[][] = [];
    await addConfigProfile(
      'claude',
      [],
      async () => '/tmp/.work-profile',
      (next) => changes.push(next),
    );
    expect(changes).toEqual([
      [
        expect.objectContaining({
          agent: 'claude',
          dir: '/tmp/.work-profile',
          name: 'work-profile',
        }),
      ],
    ]);
    const listed = changes[0]!;
    await addConfigProfile(
      'claude',
      listed,
      async () => '/tmp/.work-profile',
      (next) => changes.push(next),
    );
    expect(changes).toHaveLength(1);
  });

  it('draws no heading over the list, and the add button says what it does', () => {
    const { el } = render([profile()]);
    expect(
      el.querySelector('button[aria-label="About Configurations"]'),
    ).toBeNull();
    const add = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Add configuration'),
    );
    expect(add?.title).toContain('already uses');
  });

  it('greys Add configuration on a paired phone, saying where it works, and never asks for the Mac’s dialog', () => {
    runtime.remote = true;
    const pick = vi.fn(async () => '/Users/x/.claude-new');
    const { el, changes } = render([profile()], pick);
    const add = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Add configuration'),
    )!;
    expect(add.disabled).toBe(true);
    expect(add.textContent).toContain('On your Mac');
    act(() => {
      add.click();
    });
    expect(pick).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
  });

  it('shows a row’s directory as text, not a button, on a paired phone, and keeps it a button on the Mac', () => {
    runtime.remote = true;
    const { el } = render([profile()]);
    expect(
      el.querySelector('button[aria-label^="Change the directory"]'),
    ).toBeNull();
    const dir = el.querySelector<HTMLElement>(
      '[data-slot="config-profile-row"] span[title="/Users/x/.claude-work"]',
    );
    expect(dir?.textContent).toContain('.claude-work');
    act(() => root.unmount());

    runtime.remote = false;
    const mac = render([profile()]);
    expect(
      mac.el.querySelector('button[aria-label^="Change the directory"]'),
    ).not.toBeNull();
    const addOnMac = [...mac.el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Add configuration'),
    )!;
    expect(addOnMac.disabled).toBe(false);
    expect(addOnMac.textContent).not.toContain('On your Mac');
  });

  it('draws no explanatory line when there is nothing in it', () => {
    const { el } = render([]);
    expect(el.textContent).not.toContain('None yet');
    expect(el.querySelector('[data-slot="config-profile-row"]')).toBeNull();
  });

  it('draws a row per configuration — swatch, name and directory', () => {
    const { el } = render([
      profile(),
      profile({ id: 'p2', name: 'Personal', dir: '/Users/x/.claude-home' }),
    ]);
    const rows = el.querySelectorAll('[data-slot="config-profile-row"]');
    expect(rows).toHaveLength(2);
    expect(el.textContent).toContain('.claude-work');
    // The NAME is an input, so it is not in `textContent` — read the value.
    expect(
      (byLabel(el, 'Name for /Users/x/.claude-work') as HTMLInputElement).value,
    ).toBe('Work');
  });

  it('gives the colour cell a FIXED width, so the columns after it line up', () => {
    // REPORTED as the list not being straight. The colour trigger was the one
    // content-sized cell in the row and also the FIRST, so `Blue` and `Orange`
    // started their neighbours at different x and every column after them was
    // ragged — the delete buttons agreed only because they are pushed against
    // the right edge. jsdom computes no layout, so the emitted class is the
    // observable; it is also the whole mechanism, since the row's other three
    // cells were already fixed (`w-[112px]`), flexible (`flex-1`) or `shrink-0`.
    const { el } = render([
      profile({ color: 'blue' }),
      profile({ id: 'p2', name: 'Personal', color: 'orange' }),
    ]);
    const triggers = [
      ...el.querySelectorAll<HTMLElement>('[data-menu-trigger]'),
    ];
    expect(triggers).toHaveLength(2);
    for (const trigger of triggers) {
      expect(trigger.className).toContain('w-[24px]');
      expect(trigger.className).toContain('shrink-0');
    }
  });

  it('elides a directory from the HEAD, keeping the end that identifies it', () => {
    // Two segments rather than the default three: this cell is last in a row
    // that has already spent its width on a colour, a name field and a delete
    // button, and at three the path overran and was CSS-truncated — which eats
    // the TAIL, the one end that says which directory it is. Measured in the
    // running app after the change: both rows fit with nothing cut.
    const { el } = render([
      profile({ dir: '/Users/x/Desktop/Projects/workspace/.claude-work' }),
    ]);
    expect(el.textContent).toContain('…/workspace/.claude-work');
    expect(el.textContent).not.toContain('Desktop');
  });

  it('lets the head give way before the folder’s own name', () => {
    const { el } = render([
      profile({
        dir: '/tmp/stands/redesign-settings-04c71e44-slot3/claude-work',
      }),
    ]);
    const path = el.querySelector('[data-slot="config-dir"]');
    const [head, tail] = Array.from(path?.children ?? []);
    expect(head?.textContent).toBe('…/redesign-settings-04c71e44-slot3');
    expect(head?.className).toContain('truncate');
    expect(head?.className).toContain('shrink-[1000]');
    expect(tail?.textContent).toBe('/claude-work');
    // Cut only once the head is gone, so it never runs over the row's state.
    expect(tail?.className).toContain('truncate');
  });

  it('cuts a long name with an ellipsis in its fixed cell', () => {
    const { el } = render([
      profile({ name: 'Manifest personal research configuration' }),
    ]);
    const input = byLabel(el, 'Name for /Users/x/.claude-work');
    expect(input.className).toContain('truncate');
    expect(input.className).toContain('w-[112px]');
  });

  it('takes the colour from the PALETTE, never an inline value', () => {
    // `renderer-design-system.md` makes a raw colour an eslint error, and the
    // eight `--color-group-*` tokens are the app's one palette — the same ones
    // the sidebar's groups use, so a blue profile and a blue group are the same
    // blue. Asserted on the class because jsdom loads no stylesheet.
    const { el } = render([profile({ color: 'teal' })]);
    const dot = el.querySelector<HTMLElement>('[data-color="teal"]');
    expect(dot).not.toBeNull();
    expect(dot!.className).toContain('bg-group-teal');
  });

  it('commits a rename on BLUR, not on every keystroke', async () => {
    const { el, changes } = render([profile()]);
    const input = byLabel(
      el,
      'Name for /Users/x/.claude-work',
    ) as HTMLInputElement;

    type(input, 'Client');
    // Nothing written yet: a per-keystroke commit rewrites settings.json once
    // per letter.
    expect(changes).toHaveLength(0);

    await act(async () => {
      // `focusout`, not `blur`: React maps `onBlur` onto the bubbling
      // `focusout` event, and a `blur` dispatched here reaches no handler at
      // all — the test would then pass for a component that never committed.
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(changes).toHaveLength(1);
    expect(changes[0]![0]!.name).toBe('Client');
  });

  it('treats an emptied name as a REVERT rather than a save', async () => {
    // The schema refuses `min(1)`, so writing it would fail the whole patch and
    // take the rest of the list down with it.
    const { el, changes } = render([profile()]);
    const input = byLabel(
      el,
      'Name for /Users/x/.claude-work',
    ) as HTMLInputElement;

    type(input, '   ');
    await act(async () => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });

    expect(changes).toHaveLength(0);
    expect(input.value).toBe('Work');
  });

  it('adds the directory the picker returns, named after its own leaf', async () => {
    const { el, changes } = render([], async () => '/Users/x/.claude-lab');

    await act(async () => {
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Add configuration'))!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(changes).toHaveLength(1);
    expect(changes[0]).toHaveLength(1);
    expect(changes[0]![0]!.dir).toBe('/Users/x/.claude-lab');
    expect(changes[0]![0]!.name).toBe('claude-lab');
    // Stamped with the CARD's own kind — a profile is offered to its one CLI.
    expect(changes[0]![0]!.agent).toBe('claude');
  });

  it('stamps a new configuration with the CARD it was added from, never a fixed CLI', async () => {
    // The list is rendered on every agent card whose CLI can take a config
    // directory, so a codex card's own "Add configuration" must not silently
    // hand back a claude profile — which is what a hardcoded stamp would do.
    const { el, changes } = render(
      [],
      async () => '/Users/x/.codex-lab',
      'codex',
    );

    await act(async () => {
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Add configuration'))!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(changes[0]![0]!.agent).toBe('codex');
  });

  it('refuses a SECOND entry for a directory already in the list', async () => {
    // The directory is the identity: two names for one account leaves nothing
    // able to say which of them a run is using.
    const { el, changes } = render(
      [profile()],
      async () => '/Users/x/.claude-work',
    );

    await act(async () => {
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Add configuration'))!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(changes).toHaveLength(0);
  });

  it('refuses to RE-POINT a row at a directory another row already stands for', async () => {
    // The same invariant as the test above, on the other path that can set a
    // directory. Enforced on the add alone, the row's own directory button was
    // free to aim at a folder already in the list — two names for one account,
    // reached by the control that exists to change one.
    const { el, changes } = render(
      [profile(), profile({ id: 'p2', name: 'Lab', dir: '/Users/x/.lab' })],
      async () => '/Users/x/.claude-work',
    );

    await act(async () => {
      byLabel(el, 'Change the directory for Lab').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });

    expect(changes).toHaveLength(0);
  });

  it('lets a row be re-picked onto the directory it is already on', async () => {
    // The guard is about OTHER rows: a row that refused itself would make
    // re-confirming the same folder look like a broken button.
    const { el, changes } = render(
      [profile()],
      async () => '/Users/x/.claude-work',
    );

    await act(async () => {
      byLabel(el, 'Change the directory for Work').dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });

    expect(changes).toHaveLength(1);
    expect(changes[0]![0]!.dir).toBe('/Users/x/.claude-work');
  });

  it('writes nothing when the picker is cancelled', async () => {
    const { el, changes } = render([]);
    await act(async () => {
      [...el.querySelectorAll('button')]
        .find((b) => b.textContent?.includes('Add configuration'))!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(changes).toHaveLength(0);
  });

  it('removes one entry, from its row’s menu, and leaves the rest in the user’s order', async () => {
    const { el, changes } = render([
      profile(),
      profile({ id: 'p2', name: 'Personal', dir: '/Users/x/.claude-home' }),
      profile({ id: 'p3', name: 'Lab', dir: '/Users/x/.claude-lab' }),
    ]);

    await pressMemoryRowAction(rowAt(el, 1), 'Remove');

    expect(changes[0]!.map((row) => row.id)).toEqual(['p1', 'p3']);
  });
});

describe('ConfigProfileList — signing a configuration in and out', () => {
  function renderAuth(
    profiles: ConfigProfile[],
    auth: {
      withHandlers?: boolean;
      signingIn?: string | null;
      busy?: boolean;
      logins?: Record<string, boolean | null>;
      accounts?: Record<string, CliAccount | null>;
      unreadable?: string[];
    } = {},
  ): {
    el: HTMLElement;
    signIns: string[];
    signOuts: string[];
    changes: ConfigProfile[][];
  } {
    ({ root, container } = openRoot());
    const signIns: string[] = [];
    const signOuts: string[] = [];
    const changes: ConfigProfile[][] = [];
    const withHandlers = auth.withHandlers ?? true;
    act(() => {
      root.render(
        <ConfigProfileList
          agent="claude"
          profiles={profiles}
          onChange={(next) => changes.push(next)}
          onPickDirectory={async () => null}
          {...(withHandlers
            ? {
                onSignIn: (dir: string) => signIns.push(dir),
                onSignOut: (dir: string) => signOuts.push(dir),
              }
            : {})}
          signingIn={auth.signingIn ?? null}
          busy={auth.busy ?? false}
          logins={auth.logins ?? {}}
          accounts={auth.accounts ?? {}}
          unreadable={auth.unreadable}
        />,
      );
    });
    return { el: container, signIns, signOuts, changes };
  }

  const two = (): ConfigProfile[] => [
    profile(),
    profile({ id: 'p2', name: 'Personal', dir: '/Users/x/.claude-home' }),
  ];

  const press = (el: HTMLElement, label: string): void => {
    act(() => {
      byLabel(el, label).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      );
    });
  };

  it('signs in the account of the row that was pressed — its own directory, not the first', () => {
    // The whole feature: a config directory IS an account, so the directory
    // handed over is what decides which account gets signed in. Pressing the
    // SECOND row is what tells "its own" apart from "whichever came first".
    const { el, signIns } = renderAuth(two());
    press(el, 'Sign in to Personal');
    expect(signIns).toEqual(['/Users/x/.claude-home']);
  });

  it('signs out the account of the row that was pressed, from its menu', async () => {
    const { el, signOuts } = renderAuth(two(), {
      logins: { '/Users/x/.claude-home': true },
    });
    await pressMemoryRowAction(rowAt(el, 1), 'Sign out');
    expect(signOuts).toEqual(['/Users/x/.claude-home']);
  });

  it('signs in AGAIN to the account of the row that was pressed, from its menu', async () => {
    const { el, signIns, signOuts } = renderAuth(two(), {
      logins: {
        '/Users/x/.claude-work': true,
        '/Users/x/.claude-home': true,
      },
    });
    await pressMemoryRowAction(rowAt(el, 1), 'Sign in again');
    expect(signIns).toEqual(['/Users/x/.claude-home']);
    expect(signOuts).toEqual([]);
  });

  it('moves a signed-out row’s state under its name on a phone', () => {
    const { el } = renderAuth(two(), {
      logins: { '/Users/x/.claude-home': false },
    });
    const row = rowAt(el, 1);
    const inline = row.querySelector('[data-slot="config-login-state"]');
    const below = row.querySelector('[data-slot="config-login-state-caption"]');
    expect(inline?.className).toContain('max-sm:hidden');
    expect(below?.className).toContain('sm:hidden');
    expect(below?.textContent).toContain('Not signed in');
    expect(
      rowAt(el, 0).querySelector('[data-slot="config-login-state-caption"]'),
    ).toBeNull();
  });

  it('says why a refused account cannot sign in and offers no Sign in for it', () => {
    const { el } = renderAuth(two(), {
      logins: { '/Users/x/.claude-work': false, '/Users/x/.claude-home': null },
      unreadable: ['/Users/x/.claude-home'],
    });
    const refused = rowAt(el, 1);

    expect(refused.textContent).toContain('Sign-in unavailable');
    expect(refused.textContent).not.toContain('Not signed in');
    expect(
      refused.querySelector('[data-slot="keychain-unreadable"]')?.textContent,
    ).toContain("macOS didn't give claude its saved sign-in (Keychain).");
    expect(
      refused.querySelector('[aria-label="Sign in to Personal"]'),
    ).toBeNull();
    expect(rowAt(el, 0).textContent).toContain('Not signed in');
    expect(
      rowAt(el, 0).querySelector('[aria-label="Sign in to Work"]'),
    ).not.toBeNull();
    expect(
      rowAt(el, 0).querySelector('[data-slot="keychain-unreadable"]'),
    ).toBeNull();
  });

  it('lists Sign in again before Sign out, and Remove last', async () => {
    const { el } = renderAuth(two(), {
      logins: { '/Users/x/.claude-work': true },
    });
    expect(await memoryRowActions(rowAt(el, 0))).toEqual([
      'Sign in again',
      'Sign out',
      'Remove',
    ]);
  });

  it('offers no Sign in again where the screen gives no sign-in', async () => {
    const { el } = renderAuth(two(), {
      withHandlers: false,
      logins: { '/Users/x/.claude-work': true },
    });
    expect(await memoryRowActions(rowAt(el, 0))).toEqual(['Remove']);
  });

  it('shows the account under a signed-in row only', () => {
    const { el } = renderAuth(two(), {
      logins: {
        '/Users/x/.claude-work': true,
        '/Users/x/.claude-home': false,
      },
      accounts: {
        '/Users/x/.claude-work': {
          email: 'sergey@example.com',
          organization: 'Corp Labs',
          plan: 'Max 5x',
        },
        '/Users/x/.claude-home': {
          email: 'old.account@example.com',
          organization: null,
          plan: null,
        },
      },
    });
    const captionOf = (index: number): string | null =>
      rowAt(el, index).querySelector('[data-slot="account-caption"]')
        ?.textContent ?? null;
    expect(captionOf(0)).toBe('sergey@example.com · Corp Labs · Max 5x');
    expect(captionOf(1)).toBeNull();
  });

  it('offers ONE verb per row, chosen by what the CLI said about that account', () => {
    // Both drawn side by side — two mirror-image arrow icons — would leave
    // the user to guess which one applies. A signed-in account's sign-out sits
    // in its row's menu, so the line carries only the verb that can be needed.
    const { el } = renderAuth(two(), {
      logins: { '/Users/x/.claude-work': true, '/Users/x/.claude-home': false },
    });
    const labels = [...el.querySelectorAll('button')].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).not.toContain('Sign out of Work');
    expect(labels).not.toContain('Sign in to Work');
    expect(labels).toContain('Sign in to Personal');
    expect(labels).not.toContain('Sign out of Personal');
    expect(labels).toContain('Actions for Work');
  });

  it('blocks every row while ANY sign-in owns the card — the default profile’s included', async () => {
    // The case `busy` exists for. A sign-in to the DEFAULT profile carries a
    // null directory, so `signingIn` is null throughout it — and a row that
    // only disabled on `signingIn` would stay live and start a second browser
    // challenge, which invalidates the first.
    const { el, signIns, signOuts } = renderAuth(two(), {
      signingIn: null,
      busy: true,
      logins: { '/Users/x/.claude-work': true },
    });
    expect(
      (byLabel(el, 'Sign in to Personal') as HTMLButtonElement).disabled,
    ).toBe(true);
    press(el, 'Sign in to Personal');
    expect(signIns).toEqual([]);
    await pressMemoryRowAction(rowAt(el, 0), 'Sign out');
    expect(signOuts).toEqual([]);
  });

  it('holds Sign in again too while any sign-in owns the card', async () => {
    const { el, signIns } = renderAuth(two(), {
      signingIn: null,
      busy: true,
      logins: { '/Users/x/.claude-work': true },
    });
    await pressMemoryRowAction(rowAt(el, 0), 'Sign in again');
    expect(signIns).toEqual([]);
  });

  it('holds Remove too while any sign-in owns the card', async () => {
    const { el, changes } = renderAuth(two(), {
      signingIn: null,
      busy: true,
      logins: { '/Users/x/.claude-work': true },
    });
    await pressMemoryRowAction(rowAt(el, 0), 'Remove');
    await pressMemoryRowAction(rowAt(el, 1), 'Remove');
    expect(changes).toEqual([]);
  });

  it('spins only the row whose sign-in is starting', () => {
    const { el } = renderAuth(two(), {
      signingIn: '/Users/x/.claude-home',
      busy: true,
    });
    const spins = (label: string): boolean =>
      byLabel(el, label).querySelector('[data-slot="spinner"]') !== null;
    expect(spins('Sign in to Personal')).toBe(true);
    expect(spins('Sign in to Work')).toBe(false);
    expect(isBusyButton(byLabel(el, 'Sign in to Personal'))).toBe(true);
    expect((byLabel(el, 'Sign in to Work') as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});

describe('defaultName', () => {
  it('drops a leading dot — a hidden folder is not called `.claude-work`', () => {
    expect(defaultName('/Users/x/.claude-work')).toBe('claude-work');
  });

  it('ignores a trailing separator', () => {
    expect(defaultName('/Users/x/profiles/team/')).toBe('team');
  });

  it('never returns the empty string the schema would refuse', () => {
    // `min(1)` on the name, so a path with no usable segment has to fall back
    // to a word rather than to a value the very next write would reject.
    expect(defaultName('/')).toBe('Configuration');
    expect(defaultName('')).toBe('Configuration');
  });
});
