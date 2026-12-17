// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GeniroApi } from '../../../shared/contracts';
import { createPreloadStub } from '../../__fixtures__/preload-stub';
import { Popover } from '../../components/ui/popover';
import { localPathOfHref } from '../file-link';
import { ThreadUiMemoryContext, writeThreadFlag } from '../thread-ui-memory';
import { OPEN_PATH_GAP_MS } from '../use-show-in-finder';
import { BrowserGrid } from './browser-grid';
import {
  BrowserPaneContext,
  type BrowserPaneControls,
  useBrowserPane,
} from './browser-pane-context';
import { BROWSER_PANE_OPEN_KEY } from './browser-pane-store';
import { ChatLink, PATH_LINK_NOTICE_MS } from './chat-link';

const clipboard = vi.hoisted(() => ({
  writeClipboard: vi.fn((_text: string) => Promise.resolve()),
}));
vi.mock('../../clipboard', () => ({
  writeClipboard: clipboard.writeClipboard,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const RUN = 'run-1';
const HREF = 'https://github.com/geniro-io/geniro-app/pull/42';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  window.geniro = createPreloadStub();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  vi.restoreAllMocks();
  clipboard.writeClipboard.mockClear();
});

async function render(element: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
  });
}

function controls(overrides: Partial<BrowserPaneControls> = {}) {
  return {
    openPane: vi.fn(),
    openUrl: vi.fn(),
    isOpen: vi.fn(() => true),
    ...overrides,
  } satisfies BrowserPaneControls;
}

function anchor(): HTMLAnchorElement {
  const found = container.querySelector('a');
  if (found === null) {
    throw new Error('no link rendered');
  }
  return found;
}

/** Dispatches a mouse event and reports whether its default was NOT prevented. */
function dispatch(
  target: HTMLElement,
  type: string,
  init: MouseEventInit,
): boolean {
  let notPrevented = true;
  act(() => {
    notPrevented = target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, ...init }),
    );
  });
  return notPrevented;
}

function click(init: MouseEventInit = { button: 0 }): boolean {
  return dispatch(anchor(), 'click', init);
}

function rightClick(): boolean {
  return dispatch(anchor(), 'contextmenu', {
    button: 2,
    clientX: 40,
    clientY: 50,
  });
}

function optionLabels(): string[] {
  return [...document.querySelectorAll('[role="option"]')].map(
    (option) => option.textContent ?? '',
  );
}

function chooseOption(label: string): void {
  const option = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((entry) => entry.textContent === label);
  if (option === undefined) {
    throw new Error(`no menu option "${label}"`);
  }
  act(() => {
    option.click();
  });
}

describe('ChatLink — a plain click', () => {
  it('opens a web link in the chat browser while its pane is open', async () => {
    const pane = controls();
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(click()).toBe(false);
    expect(pane.openUrl).toHaveBeenCalledExactlyOnceWith(HREF);
  });

  it('leaves a web link to the system browser while its pane is closed', async () => {
    const pane = controls({ isOpen: () => false });
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(click()).toBe(true);
    expect(pane.openUrl).not.toHaveBeenCalled();
    expect(anchor().target).toBe('_blank');
  });

  it('keeps the system browser for a modified click and a middle click, pane open or not', async () => {
    const pane = controls();
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(click({ button: 0, metaKey: true })).toBe(true);
    expect(click({ button: 0, ctrlKey: true })).toBe(true);
    expect(click({ button: 0, shiftKey: true })).toBe(true);
    expect(click({ button: 0, altKey: true })).toBe(true);
    expect(click({ button: 1 })).toBe(true);
    expect(pane.openUrl).not.toHaveBeenCalled();
  });
});

describe('ChatLink — the right-click menu', () => {
  it('opens its three choices in place of the native menu', async () => {
    await render(
      <BrowserPaneContext.Provider value={controls()}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(rightClick()).toBe(false);
    expect(optionLabels()).toEqual([
      'Open in Geniro browser',
      'Open in system browser',
      'Copy link',
    ]);
  });

  it('opens the link in the Geniro browser even while its pane is closed', async () => {
    const pane = controls({ isOpen: () => false });
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    rightClick();
    chooseOption('Open in Geniro browser');
    expect(pane.openUrl).toHaveBeenCalledExactlyOnceWith(HREF);
  });

  it('opens the link in the system browser even while its pane is open', async () => {
    const pane = controls();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    rightClick();
    chooseOption('Open in system browser');
    expect(open).toHaveBeenCalledExactlyOnceWith(HREF, '_blank', 'noopener');
    expect(pane.openUrl).not.toHaveBeenCalled();
  });

  it('copies the link', async () => {
    await render(
      <BrowserPaneContext.Provider value={controls()}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    rightClick();
    chooseOption('Copy link');
    expect(clipboard.writeClipboard).toHaveBeenCalledExactlyOnceWith(HREF);
  });

  it('opens from inside a paragraph without a DOM-nesting error', async () => {
    const errors = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    await render(
      <BrowserPaneContext.Provider value={controls()}>
        <p>
          <ChatLink href={HREF}>pull request</ChatLink>
        </p>
      </BrowserPaneContext.Provider>,
    );

    rightClick();
    expect(optionLabels()).toHaveLength(3);
    expect(
      errors.mock.calls.filter(([message]) =>
        String(message).includes('descendant'),
      ),
    ).toEqual([]);
  });

  it('keeps a choice in the menu from reaching the row the link sits in', async () => {
    const rowClick = vi.fn();
    await render(
      <BrowserPaneContext.Provider value={controls()}>
        <div onClick={rowClick}>
          <ChatLink href={HREF}>pull request</ChatLink>
        </div>
      </BrowserPaneContext.Provider>,
    );

    rightClick();
    chooseOption('Copy link');
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('closes once a choice is made', async () => {
    await render(
      <BrowserPaneContext.Provider value={controls()}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    rightClick();
    chooseOption('Copy link');
    expect(optionLabels()).toEqual([]);
  });
});

describe('ChatLink — a link to a Geniro screen', () => {
  const SCREEN = '#/teams/dev-team';

  beforeEach(async () => {
    window.history.replaceState(null, '', '/');
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    });
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('moves the app to that screen on a plain click, in the same window', async () => {
    const open = vi.spyOn(window, 'open');
    const pane = controls();
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={SCREEN}>team</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(anchor().hasAttribute('target')).toBe(false);
    expect(click()).toBe(false);
    expect(window.location.hash).toBe(SCREEN);
    expect(open).not.toHaveBeenCalled();
    expect(pane.openUrl).not.toHaveBeenCalled();
  });

  it('moves the app there with no chat browser open', async () => {
    await render(<ChatLink href="#/settings/search">search</ChatLink>);

    expect(click()).toBe(false);
    expect(window.location.hash).toBe('#/settings/search');
  });

  it('fires the change itself for the address already shown, so a press still moves the app', async () => {
    window.history.replaceState(null, '', SCREEN);
    const hashChanges = vi.fn();
    window.addEventListener('hashchange', hashChanges);
    try {
      await render(<ChatLink href={SCREEN}>team</ChatLink>);

      expect(click()).toBe(false);
      expect(hashChanges).toHaveBeenCalledTimes(1);
      expect(window.location.hash).toBe(SCREEN);
    } finally {
      window.removeEventListener('hashchange', hashChanges);
    }
  });

  it('fires the change for an address the browser encodes, when it is already shown', async () => {
    const TEAM = '#/teams/команда';
    window.history.replaceState(null, '', TEAM);
    const hashChanges = vi.fn();
    window.addEventListener('hashchange', hashChanges);
    try {
      await render(<ChatLink href={TEAM}>team</ChatLink>);

      expect(click()).toBe(false);
      expect(hashChanges).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('hashchange', hashChanges);
    }
  });

  it('assigns a different address once, so the browser fires one change', async () => {
    const hashChanges = vi.fn();
    window.addEventListener('hashchange', hashChanges);
    try {
      await render(<ChatLink href={SCREEN}>team</ChatLink>);

      expect(click()).toBe(false);
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      expect(hashChanges).toHaveBeenCalledTimes(1);
      expect(window.location.hash).toBe(SCREEN);
    } finally {
      window.removeEventListener('hashchange', hashChanges);
    }
  });

  it('stays where it is for an address no screen answers to', async () => {
    window.history.replaceState(null, '', '#/chats/run-1');
    await render(<ChatLink href="#/nowhere/123">missing</ChatLink>);

    expect(click()).toBe(false);
    expect(window.location.hash).toBe('#/chats/run-1');
  });

  it('does nothing on a modified or a middle click, and opens no window for it', async () => {
    window.history.replaceState(null, '', '#/chats/run-1');
    const open = vi.spyOn(window, 'open');
    await render(<ChatLink href={SCREEN}>team</ChatLink>);

    expect(click({ button: 0, metaKey: true })).toBe(false);
    expect(click({ button: 0, ctrlKey: true })).toBe(false);
    expect(click({ button: 0, shiftKey: true })).toBe(false);
    expect(click({ button: 0, altKey: true })).toBe(false);
    expect(dispatch(anchor(), 'auxclick', { button: 1 })).toBe(false);
    expect(window.location.hash).toBe('#/chats/run-1');
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the link as it was for a fragment that is not an app address', async () => {
    await render(<ChatLink href="#user-content-fn-1">note</ChatLink>);

    expect(anchor().target).toBe('_blank');
    expect(click()).toBe(true);
  });
});

describe('ChatLink — where the chat has no browser, or the link is not web', () => {
  it('leaves the link and its right-click to the system with no chat browser', async () => {
    await render(<ChatLink href={HREF}>pull request</ChatLink>);

    expect(click()).toBe(true);
    expect(rightClick()).toBe(true);
    expect(optionLabels()).toEqual([]);
  });

  it('leaves a mail link to the system even with a chat browser open', async () => {
    const pane = controls();
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href="mailto:someone@example.com">write</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(click()).toBe(true);
    expect(rightClick()).toBe(true);
    expect(optionLabels()).toEqual([]);
    expect(pane.openUrl).not.toHaveBeenCalled();
  });
});

describe('ChatLink — a link to a local path', () => {
  const PATH = '/Users/me/demo videos/instructions.md';
  const PATH_HREF = '/Users/me/demo%20videos/instructions.md';
  let activation: { isActive: boolean };
  let showInFinder: ReturnType<typeof vi.fn<GeniroApi['showInFinder']>>;

  beforeEach(() => {
    activation = { isActive: true };
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      get: () => activation,
    });
    showInFinder = vi.fn<GeniroApi['showInFinder']>(() =>
      Promise.resolve({ shown: 'revealed' }),
    );
    window.geniro = createPreloadStub({ showInFinder });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'userActivation');
    vi.useRealTimers();
  });

  async function settle(): Promise<void> {
    await act(async () => {
      await Promise.resolve();
    });
  }

  function notice(): string | null {
    return container.querySelector('[role="status"]')?.textContent ?? null;
  }

  it('shows the decoded path in Finder once on a plain click, instead of opening a window', async () => {
    const pane = controls();
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={PATH_HREF}>instructions</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(click()).toBe(false);
    await settle();

    expect(showInFinder.mock.calls).toEqual([[PATH]]);
    expect(pane.openUrl).not.toHaveBeenCalled();
    expect(notice()).toBeNull();
  });

  it('works where the chat has no browser, and says where it leads on hover', async () => {
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    expect(anchor().title).toBe('Show in Finder');
    click();
    await settle();

    expect(showInFinder).toHaveBeenCalledTimes(1);
  });

  it('keeps a title the link was given', async () => {
    await render(
      <ChatLink href={PATH_HREF} title="Next demo">
        instructions
      </ChatLink>,
    );

    expect(anchor().title).toBe('Next demo');
  });

  it('shows nothing without a fresh click', async () => {
    activation.isActive = false;
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    expect(click()).toBe(false);
    await settle();

    expect(showInFinder).not.toHaveBeenCalled();
  });

  it('shows nothing on a modified click', async () => {
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    expect(click({ button: 0, metaKey: true })).toBe(false);
    await settle();

    expect(showInFinder).not.toHaveBeenCalled();
  });

  it('shows one Finder window per click, however often it is pressed', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    click();
    now.mockReturnValue(1_000_000 + OPEN_PATH_GAP_MS - 1);
    click();
    now.mockReturnValue(1_000_000 + OPEN_PATH_GAP_MS);
    click();
    await settle();

    expect(showInFinder).toHaveBeenCalledTimes(2);
  });

  it('says beside the link why nothing is at the path, and lets the notice go', async () => {
    vi.useFakeTimers();
    showInFinder.mockResolvedValueOnce({
      shown: null,
      reason: 'nothing is at that path',
    });
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    click();
    await settle();
    expect(notice()).toBe('Not shown in Finder: nothing is at that path');

    act(() => {
      vi.advanceTimersByTime(PATH_LINK_NOTICE_MS);
    });
    expect(notice()).toBeNull();
  });

  it('drops the notice once a later click shows the path', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    showInFinder.mockRejectedValueOnce(new Error('Finder is busy'));
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    click();
    await settle();
    expect(notice()).toBe('Not shown in Finder: Finder is busy');

    now.mockReturnValue(1_000_000 + OPEN_PATH_GAP_MS);
    click();
    await settle();
    expect(notice()).toBeNull();
  });

  it('keeps a repeated failure beside the link for the whole notice time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(1_000_000);
    showInFinder.mockResolvedValue({
      shown: null,
      reason: 'nothing is at that path',
    });
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    click();
    await settle();
    act(() => {
      vi.advanceTimersByTime(OPEN_PATH_GAP_MS);
    });
    click();
    await settle();
    act(() => {
      vi.advanceTimersByTime(PATH_LINK_NOTICE_MS - OPEN_PATH_GAP_MS);
    });

    expect(notice()).toBe('Not shown in Finder: nothing is at that path');
  });

  it('says beside the link that a paired device may not show it', async () => {
    showInFinder.mockRejectedValueOnce(
      new Error('opens a Finder window on the computer running geniro'),
    );
    await render(<ChatLink href={PATH_HREF}>instructions</ChatLink>);

    click();
    await settle();

    expect(notice()).toBe(
      'Not shown in Finder: opens a Finder window on the computer running geniro',
    );
  });

  it('leaves a web link to its browser rules, and never asks Finder', async () => {
    const pane = controls();
    await render(
      <BrowserPaneContext.Provider value={pane}>
        <ChatLink href={HREF}>pull request</ChatLink>
      </BrowserPaneContext.Provider>,
    );

    expect(anchor().title).toBe('');
    expect(click()).toBe(false);

    expect(pane.openUrl).toHaveBeenCalledWith(HREF);
    expect(showInFinder).not.toHaveBeenCalled();
  });
});

describe('localPathOfHref', () => {
  it('reads an absolute path, decoded', () => {
    expect(localPathOfHref('/Users/me/a%20b.md')).toBe('/Users/me/a b.md');
  });

  it('reads no path from a web, protocol-relative, relative or missing address', () => {
    expect(localPathOfHref('https://example.com/a')).toBeNull();
    expect(localPathOfHref('//example.com/a')).toBeNull();
    expect(localPathOfHref('docs/a.md')).toBeNull();
    expect(localPathOfHref('file:///Users/me/a.md')).toBeNull();
    expect(localPathOfHref(undefined)).toBeNull();
  });

  it('reads no path past the length main accepts', () => {
    expect(localPathOfHref(`/${'a'.repeat(1024)}`)).toBeNull();
  });
});

describe('BrowserGrid — the pane the links read', () => {
  function Probe({
    seen,
  }: {
    seen: (pane: BrowserPaneControls | null) => void;
  }) {
    seen(useBrowserPane());
    return null;
  }

  it('reports the thread flag as it changes, through the same controls object', async () => {
    const seen = vi.fn<(pane: BrowserPaneControls | null) => void>();
    await render(
      <ThreadUiMemoryContext.Provider value={RUN}>
        <BrowserGrid runId={RUN}>
          <Probe seen={seen} />
        </BrowserGrid>
      </ThreadUiMemoryContext.Provider>,
    );
    const first = seen.mock.lastCall?.[0];
    expect(first?.isOpen()).toBe(false);
    const rendered = seen.mock.calls.length;

    act(() => {
      writeThreadFlag(RUN, BROWSER_PANE_OPEN_KEY, true);
    });
    expect(first?.isOpen()).toBe(true);
    expect(seen.mock.calls.length).toBe(rendered);

    act(() => {
      writeThreadFlag(RUN, BROWSER_PANE_OPEN_KEY, false);
    });
    expect(first?.isOpen()).toBe(false);
    expect(seen.mock.calls.length).toBe(rendered);
  });

  it('opens a plain click in the chat browser only while its pane is open', async () => {
    const openTab = vi.fn(() => Promise.resolve('t1'));
    window.geniro = createPreloadStub({ browserOpenTab: openTab });
    await render(
      <ThreadUiMemoryContext.Provider value={RUN}>
        <BrowserGrid runId={RUN}>
          <ChatLink href={HREF}>pull request</ChatLink>
        </BrowserGrid>
      </ThreadUiMemoryContext.Provider>,
    );

    expect(click()).toBe(true);
    expect(openTab).not.toHaveBeenCalled();

    act(() => {
      writeThreadFlag(RUN, BROWSER_PANE_OPEN_KEY, true);
    });
    expect(click()).toBe(false);
    expect(openTab).toHaveBeenCalledExactlyOnceWith(RUN, HREF);
  });
});

describe('ChatLink — inside a popover', () => {
  function LinkInPopover({
    pane,
  }: {
    pane: BrowserPaneControls;
  }): React.JSX.Element | null {
    const [open, setOpen] = useState(true);
    return (
      <BrowserPaneContext.Provider value={pane}>
        <Popover
          open={open}
          onClose={() => setOpen(false)}
          label="Pull requests">
          <ChatLink href={HREF}>pull request</ChatLink>
        </Popover>
      </BrowserPaneContext.Provider>
    );
  }

  it('keeps the popover open through a menu pick, so the pick runs', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await render(<LinkInPopover pane={controls()} />);

    rightClick();
    const option = [
      ...document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((entry) => entry.textContent === 'Open in system browser');
    if (option === undefined) {
      throw new Error('no menu option "Open in system browser"');
    }
    dispatch(option, 'mousedown', { button: 0 });
    act(() => {
      option.click();
    });

    expect(open).toHaveBeenCalledExactlyOnceWith(HREF, '_blank', 'noopener');
    expect(
      container.querySelector('[data-slot="popover-panel"]'),
    ).not.toBeNull();
  });
});
