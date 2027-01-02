// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  BrowserRunState,
  BrowserStateEvent,
  BrowserTabState,
  GeniroApi,
} from '../../../shared/contracts';
import { createPreloadStub } from '../../__fixtures__/preload-stub';
import { afterPopstate } from '../../__tests__/after-popstate';
import { stubResizeObserver } from '../../__tests__/stub-resize-observer';
import {
  COVER_WAIT_MS,
  COVERING_ATTRIBUTE,
} from '../../components/browser-occlusion';
import { Dialog } from '../../components/ui/dialog';
import { TooltipLayer } from '../../components/ui/tooltip';
import { readThreadFlag, ThreadUiMemoryContext } from '../thread-ui-memory';
import { BrowserColumn } from './browser-column';
import { BrowserGrid } from './browser-grid';
import { BrowserPane } from './browser-pane';
import { useBrowserPane } from './browser-pane-context';
import { BROWSER_PANE_OPEN_KEY } from './browser-pane-store';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

stubResizeObserver();

const RUN = 'run-1';
const PLACEHOLDER = { left: 10, top: 20, width: 300, height: 200 };

/** Wait, flushing React at every poll, until the assertion holds. */
async function until(assertion: () => void, timeout?: number): Promise<void> {
  await vi.waitFor(
    async () => {
      await act(async () => undefined);
      assertion();
    },
    { timeout },
  );
}

function tab(overrides: Partial<BrowserTabState> = {}): BrowserTabState {
  return {
    id: 't1',
    url: 'https://example.com/',
    title: 'Example',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    error: null,
    openedBy: null,
    ownCookiesLabel: null,
    drivenBy: null,
    authRequest: null,
    name: null,
    color: null,
    pageWidth: null,
    picked: null,
    find: null,
    ...overrides,
  };
}

function run(tabs: BrowserTabState[], extra: Partial<BrowserRunState> = {}) {
  return {
    runId: RUN,
    tabs,
    activeTabId: tabs[0]?.id ?? null,
    poppedOut: false,
    recent: [],
    ...extra,
  } satisfies BrowserRunState;
}

let container: HTMLDivElement;
let root: Root;
let overrides: Partial<GeniroApi>;
let setBounds: ReturnType<typeof vi.fn<GeniroApi['browserSetBounds']>>;
let capture: ReturnType<typeof vi.fn<GeniroApi['browserCapture']>>;
let listeners: ((event: BrowserStateEvent) => void)[];

function showState(state: BrowserRunState): void {
  overrides.browserState = () => Promise.resolve(state);
  window.geniro = createPreloadStub(overrides);
}

function emit(event: BrowserStateEvent): void {
  act(() => {
    for (const listener of listeners) {
      listener(event);
    }
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  listeners = [];
  setBounds = vi.fn(() => Promise.resolve());
  capture = vi.fn(() => Promise.resolve('data:image/png;base64,AAAA'));
  overrides = {
    browserSetBounds: setBounds,
    browserCapture: capture,
    onBrowserState: (listener) => {
      listeners.push(listener);
      return () => {
        listeners = listeners.filter((entry) => entry !== listener);
      };
    },
  };
  showState(run([tab()]));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const placeholder = this.getAttribute('data-slot') === 'browser-page';
      const box = placeholder
        ? PLACEHOLDER
        : { left: 0, top: 0, width: 0, height: 0 };
      return {
        ...box,
        x: box.left,
        y: box.top,
        right: box.left + box.width,
        bottom: box.top + box.height,
        toJSON: () => box,
      };
    },
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
  container.remove();
  localStorage.clear();
  vi.restoreAllMocks();
});

function setValue(input: HTMLInputElement | null, value: string): void {
  if (input === null) {
    throw new Error('no field to type into');
  }
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function press(input: HTMLInputElement | null, key: string): void {
  input?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

function renameField(): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>(
    'input[aria-label^="Rename tab"]',
  );
}

async function doubleClickTab(): Promise<void> {
  const tabButton = container.querySelector<HTMLElement>('[role="tab"]');
  await act(async () =>
    tabButton?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
  );
}

async function openBrowserMenu(): Promise<void> {
  await act(async () => button('More in the browser').click());
}

/** A second tab, which is what brings the row of tabs up. */
const SECOND = tab({ id: 't2', title: 'Second', url: 'https://b.test/' });

async function render(element: React.ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
  });
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].find(
    (candidate) =>
      candidate.getAttribute('aria-label') === label ||
      candidate.textContent?.trim() === label,
  );
  if (!found) {
    throw new Error(`no button "${label}"`);
  }
  return found;
}

const PASSKEY_URL =
  'https://accounts.google.com/v3/signin/challenge/pk?TL=first';
const PASSKEY_RETRY_URL =
  'https://accounts.google.com/v3/signin/challenge/pk?TL=second';
const PASSWORD_URL =
  'https://accounts.google.com/v3/signin/challenge/pwd?TL=first';

function passkeyHint(): HTMLElement | null {
  return container.querySelector<HTMLElement>(
    '[data-slot="browser-passkey-hint"]',
  );
}

async function dismissPasskeyHint(): Promise<void> {
  const control = passkeyHint()?.querySelector('button') ?? null;
  if (control === null) {
    throw new Error('no passkey hint to dismiss');
  }
  await act(async () => control.click());
}

describe('BrowserPane', () => {
  it('sends the placeholder bounds and hides the view while a dialog is open', async () => {
    const pane = (dialogOpen: boolean): React.ReactElement => (
      <>
        <BrowserPane runId={RUN} visible onClose={() => undefined} />
        <Dialog open={dialogOpen} onClose={() => undefined} title="Sure?">
          Confirm
        </Dialog>
      </>
    );
    await render(pane(false));

    expect(setBounds).toHaveBeenLastCalledWith(RUN, {
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });

    setBounds.mockClear();
    await render(pane(true));

    expect(capture).toHaveBeenCalledWith(RUN);
    expect(setBounds).toHaveBeenLastCalledWith(RUN, null);
    expect(
      container
        .querySelector('[data-slot="browser-still"]')
        ?.getAttribute('src'),
    ).toBe('data:image/png;base64,AAAA');

    await render(pane(false));
    await until(() =>
      expect(setBounds).toHaveBeenLastCalledWith(RUN, {
        x: 10,
        y: 20,
        width: 300,
        height: 200,
      }),
    );
    await until(() =>
      expect(container.querySelector('[data-slot="browser-still"]')).toBeNull(),
    );
  });

  it('stands the still in the whole-pixel box main gives the view', async () => {
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(
      () => new DOMRect(10.625, 20.25, 300.5, 200.5),
    );
    await render(
      <>
        <BrowserPane runId={RUN} visible onClose={() => undefined} />
        <Dialog open onClose={() => undefined} title="Sure?">
          Confirm
        </Dialog>
      </>,
    );

    const box = container.querySelector<HTMLElement>(
      '[data-slot="browser-still"]',
    )!.parentElement!.style;
    expect([box.left, box.top, box.right, box.bottom]).toEqual([
      '0.375px',
      '-0.25px',
      '-0.875px',
      '-0.25px',
    ]);
  });

  describe('a tooltip beside the page', () => {
    beforeEach(() => {
      Object.defineProperties(HTMLElement.prototype, {
        offsetWidth: { configurable: true, get: () => 80 },
        offsetHeight: { configurable: true, get: () => 40 },
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
      Reflect.deleteProperty(HTMLElement.prototype, 'offsetHeight');
    });

    async function hoverPageMenu(top: number): Promise<HTMLElement> {
      await render(
        <>
          <BrowserPane runId={RUN} visible onClose={() => undefined} />
          <TooltipLayer />
        </>,
      );
      const button = container.querySelector<HTMLElement>(
        '[aria-label="More in the browser"]',
      )!;
      button.getBoundingClientRect = () => new DOMRect(100, top, 20, 10);
      act(() => {
        button.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
      });
      await until(
        () => expect(document.querySelector('[role="tooltip"]')).not.toBeNull(),
        2000,
      );
      return button;
    }

    const BOUNDS = { x: 10, y: 20, width: 300, height: 200 };

    it('stands the still in and holds the page aside, never off the window, while the tooltip reaches over it', async () => {
      const button = await hoverPageMenu(0);

      await until(() =>
        expect(setBounds).toHaveBeenLastCalledWith(RUN, {
          ...BOUNDS,
          aside: true,
        }),
      );
      expect(
        document
          .querySelector('[role="tooltip"]')
          ?.hasAttribute('data-covers-browser'),
      ).toBe(true);
      expect(
        container.querySelector('[data-slot="browser-still"]'),
      ).not.toBeNull();

      act(() => {
        button.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
      });
      await until(() =>
        expect(setBounds).toHaveBeenLastCalledWith(RUN, BOUNDS),
      );
      expect(setBounds.mock.calls.filter(([, to]) => to === null)).toEqual([]);
    });

    it('closes the tooltip once a key reaches the page it holds aside, so the typing shows', async () => {
      await hoverPageMenu(0);
      await until(() =>
        expect(setBounds).toHaveBeenLastCalledWith(RUN, {
          ...BOUNDS,
          aside: true,
        }),
      );

      emit({
        state: run([tab()]),
        agentOpenedTabId: null,
        dockedBack: false,
        keyWhileAside: true,
      });

      await until(() =>
        expect(setBounds).toHaveBeenLastCalledWith(RUN, BOUNDS),
      );
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
    });

    it('takes the page off its window once something else opens over it beside the tooltip', async () => {
      await hoverPageMenu(0);
      await until(() =>
        expect(setBounds).toHaveBeenLastCalledWith(RUN, {
          ...BOUNDS,
          aside: true,
        }),
      );

      await render(
        <>
          <BrowserPane runId={RUN} visible onClose={() => undefined} />
          <TooltipLayer />
          <Dialog open onClose={() => undefined} title="Sure?">
            Confirm
          </Dialog>
        </>,
      );

      await until(() => expect(setBounds).toHaveBeenLastCalledWith(RUN, null));
    });

    it('leaves the page alone for a tooltip that stays clear of it', async () => {
      await hoverPageMenu(500);

      expect(capture).not.toHaveBeenCalled();
      expect(
        document
          .querySelector('[role="tooltip"]')
          ?.hasAttribute('data-covers-browser'),
      ).toBe(false);
    });
  });

  it('asks for the page to take the keyboard when the user presses on its still', async () => {
    const focus = vi.fn(() => Promise.resolve());
    overrides.browserFocus = focus;
    window.geniro = createPreloadStub(overrides);
    await render(
      <>
        <BrowserPane runId={RUN} visible onClose={() => undefined} />
        <Dialog open onClose={() => undefined} title="Sure?">
          Confirm
        </Dialog>
      </>,
    );
    const still = container.querySelector('[data-slot="browser-still"]');
    expect(focus).not.toHaveBeenCalled();

    act(() => {
      still?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });

    expect(focus).toHaveBeenCalledWith(RUN);
  });

  it('sends no bounds while the pane is hidden or unmounted', async () => {
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);
    setBounds.mockClear();
    await render(
      <BrowserPane runId={RUN} visible={false} onClose={() => undefined} />,
    );
    expect(setBounds).toHaveBeenLastCalledWith(RUN, null);
  });

  it('shows the driving banner and stops the agent', async () => {
    const stop = vi.fn(() => Promise.resolve());
    overrides.browserStopAgent = stop;
    showState(run([tab({ drivenBy: 'Engineer' })]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(
      container.querySelector('[data-slot="browser-driving-banner"]')
        ?.textContent,
    ).toContain('Engineer is reading');

    await act(async () => button('Stop').click());

    expect(stop).toHaveBeenCalledExactlyOnceWith(RUN, 't1');
  });

  it('keeps the page area where it is while an agent drives the tab', async () => {
    const rowsOfPane = (): string[] =>
      [...container.querySelector('[data-slot="browser-pane"]')!.children].map(
        (row) =>
          row.getAttribute('data-slot') ??
          row.getAttribute('role') ??
          row.tagName,
      );
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);
    const idleRows = rowsOfPane();

    emit({
      state: run([tab({ drivenBy: 'Engineer' })]),
      agentOpenedTabId: null,
      dockedBack: false,
    });

    expect(rowsOfPane()).toEqual(idleRows);
    const banner = container.querySelector(
      '[data-slot="browser-driving-banner"]',
    );
    expect(banner).not.toBeNull();
    expect(button('Back').parentElement?.contains(banner)).toBe(true);
  });

  it('offers Continue anyway on a certificate error, and hides the view for it', async () => {
    const proceed = vi.fn(() => Promise.resolve());
    overrides.browserContinueInsecure = proceed;
    showState(
      run([
        tab({
          error: {
            code: -202,
            description: 'net::ERR_CERT_AUTHORITY_INVALID',
            url: 'https://self-signed.test/',
            certificate: true,
          },
        }),
      ]),
    );
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(container.textContent).toContain('net::ERR_CERT_AUTHORITY_INVALID');
    expect(setBounds).not.toHaveBeenCalledWith(RUN, expect.anything());

    await act(async () => button('Continue anyway').click());

    expect(proceed).toHaveBeenCalledExactlyOnceWith(RUN, 't1');
  });

  it('offers no Continue anyway for an ordinary load failure', async () => {
    showState(
      run([
        tab({
          error: {
            code: -105,
            description: 'net::ERR_NAME_NOT_RESOLVED',
            url: 'https://nope.test/',
            certificate: false,
          },
        }),
      ]),
    );
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(container.textContent).not.toContain('Continue anyway');
    expect(container.textContent).toContain('Try again');
  });

  it('answers a basic-auth challenge with what the user typed', async () => {
    const answer = vi.fn(() => Promise.resolve());
    overrides.browserAnswerAuth = answer;
    showState(
      run([
        tab({ authRequest: { host: 'staging.acme.dev', realm: 'Staging' } }),
      ]),
    );
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    const field = (label: string): HTMLInputElement => {
      const input = container.querySelector<HTMLInputElement>(
        `input[aria-label="${label}"]`,
      );
      if (input === null) {
        throw new Error(`no field ${label}`);
      }
      return input;
    };
    await act(async () => {
      setValue(field('Username'), 'anna');
      setValue(field('Password'), 's3cret');
    });
    await act(async () => button('Sign in').click());

    expect(answer).toHaveBeenCalledExactlyOnceWith(RUN, 't1', {
      username: 'anna',
      password: 's3cret',
    });
  });

  it('shows the passkey hint on a passkey challenge page, and not on another sign-in page', async () => {
    showState(run([tab({ url: PASSKEY_URL })]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    const text = passkeyHint()?.querySelector(
      '[data-slot="browser-passkey-hint-text"]',
    );
    expect(text?.textContent).toBe(
      "Passkeys don't work here yet — use “Try another way”.",
    );
    expect(text?.getAttribute('title')).toBe(text?.textContent);
    expect(text?.className).toContain('line-clamp-2');
    expect(text?.className).toContain('flex-1');
    expect(text?.className).not.toContain('truncate');
    expect(text?.querySelector('.whitespace-nowrap')?.textContent).toBe(
      '“Try another way”.',
    );

    emit({
      state: run([tab({ url: PASSWORD_URL })]),
      agentOpenedTabId: null,
      dockedBack: false,
    });

    expect(passkeyHint()).toBeNull();
  });

  it('puts the passkey hint above the page and keeps the page visible under it', async () => {
    showState(run([tab({ url: PASSKEY_URL })]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(passkeyHint()?.nextElementSibling?.getAttribute('data-slot')).toBe(
      'browser-page',
    );
    expect(setBounds).toHaveBeenLastCalledWith(RUN, {
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });
  });

  it('hides the passkey hint on Dismiss until the tab moves to another passkey challenge', async () => {
    showState(run([tab({ url: PASSKEY_URL })]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(
      passkeyHint()?.querySelector('button')?.getAttribute('aria-label'),
    ).toBe('Hide');
    await dismissPasskeyHint();
    expect(passkeyHint()).toBeNull();

    emit({
      state: run([
        tab({ url: PASSKEY_URL, title: 'Sign in - Google Accounts' }),
      ]),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    expect(passkeyHint()).toBeNull();

    emit({
      state: run([tab({ url: PASSKEY_RETRY_URL })]),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    expect(passkeyHint()).not.toBeNull();
  });

  it('follows the active tab, and a dismissed tab stays dismissed when another tab is shown', async () => {
    const first = tab({ id: 't1', url: PASSKEY_URL });
    const second = tab({ id: 't2', url: PASSKEY_RETRY_URL });
    showState(run([first, second]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);
    await dismissPasskeyHint();

    emit({
      state: run([first, second], { activeTabId: 't2' }),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    expect(passkeyHint()).not.toBeNull();
    await dismissPasskeyHint();

    emit({
      state: run([first, second], { activeTabId: 't1' }),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    expect(passkeyHint()).toBeNull();
  });

  it('hides the passkey hint when the active tab is an ordinary page', async () => {
    const passkey = tab({ id: 't1', url: PASSKEY_URL });
    const plain = tab({ id: 't2', url: 'https://example.com/' });
    showState(run([passkey, plain]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);
    expect(passkeyHint()).not.toBeNull();

    emit({
      state: run([passkey, plain], { activeTabId: 't2' }),
      agentOpenedTabId: null,
      dockedBack: false,
    });

    expect(passkeyHint()).toBeNull();
  });

  it('shows Dock back instead of the view while popped out', async () => {
    const dock = vi.fn(() => Promise.resolve());
    overrides.browserDock = dock;
    showState(run([tab()], { poppedOut: true }));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(container.textContent).toContain('Open in its own window');
    expect(setBounds).not.toHaveBeenCalledWith(RUN, expect.anything());

    await act(async () => button('Dock back').click());

    expect(dock).toHaveBeenCalledExactlyOnceWith(RUN);
  });

  it('places the page in the chat window while popped out, with no close button', async () => {
    showState(run([tab()], { poppedOut: true }));
    await render(<BrowserPane runId={RUN} visible windowed />);

    expect(setBounds).toHaveBeenCalledWith(RUN, {
      x: PLACEHOLDER.left,
      y: PLACEHOLDER.top,
      width: PLACEHOLDER.width,
      height: PLACEHOLDER.height,
    });
    expect(container.textContent).not.toContain('Open in its own window');
    expect(
      container.querySelector('button[aria-label="Close browser"]'),
    ).toBeNull();
  });

  it('asks for a sign-in in the pane while the tabs are popped out', async () => {
    showState(
      run(
        [tab({ authRequest: { host: 'staging.acme.dev', realm: 'Staging' } })],
        { poppedOut: true },
      ),
    );
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(container.querySelector('input[type="password"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Open in its own window');
  });

  it('keeps the tabs and history buttons working while popped out', async () => {
    const history = vi.fn(() => Promise.resolve());
    overrides.browserHistory = history;
    showState(run([tab({ canGoBack: true }), SECOND], { poppedOut: true }));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(container.querySelector('[role="tablist"]')).not.toBeNull();
    await act(async () => button('Back').click());

    expect(history).toHaveBeenCalledExactlyOnceWith(RUN, 't1', 'back');
  });

  it('shows no row of tabs for one tab, and renames it from the menu', async () => {
    const label = vi.fn(() => Promise.resolve());
    overrides.browserLabelTab = label;
    showState(run([tab({ openedBy: 'Ada' })]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);
    expect(container.querySelector('[role="tablist"]')).toBeNull();

    await openBrowserMenu();
    expect(document.body.textContent).toContain('Opened by Ada');
    await act(async () => option('Rename tab…')!.click());
    await act(async () => setValue(renameField(), 'API docs'));
    await act(async () => press(renameField(), 'Enter'));

    expect(label).toHaveBeenCalledExactlyOnceWith(RUN, 't1', {
      name: 'API docs',
    });
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(document.activeElement).toBe(button('More in the browser'));
  });

  it('opens a new tab from the menu', async () => {
    const openTab = vi.fn(() => Promise.resolve('t2'));
    overrides.browserOpenTab = openTab;
    showState(run([tab()]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    await openBrowserMenu();
    await act(async () => option('New tab')!.click());

    expect(openTab).toHaveBeenCalledExactlyOnceWith(RUN, null);
  });

  it('renames a tab from Rename tab… with Enter', async () => {
    const label = vi.fn(() => Promise.resolve());
    overrides.browserLabelTab = label;
    showState(run([tab(), SECOND]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    await act(async () => button('Options for tab Example').click());
    await act(async () => option('Rename tab…')!.click());
    expect(renameField()?.value).toBe('Example');
    await act(async () => setValue(renameField(), 'API docs'));
    await act(async () => press(renameField(), 'Enter'));

    expect(label).toHaveBeenCalledExactlyOnceWith(RUN, 't1', {
      name: 'API docs',
    });
    expect(renameField()).toBeNull();
  });

  it('drops an edited name on Escape and closes the field', async () => {
    const label = vi.fn(() => Promise.resolve());
    overrides.browserLabelTab = label;
    showState(run([tab(), SECOND]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    await doubleClickTab();
    await act(async () => setValue(renameField(), 'Something else'));
    await act(async () => press(renameField(), 'Escape'));

    expect(renameField()).toBeNull();
    expect(label).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      container.querySelector('[role="tab"]'),
    );
  });

  describe('an address typed in the bar', () => {
    const addressField = (): HTMLInputElement => {
      const field = container.querySelector<HTMLInputElement>(
        'input[aria-label="Address"]',
      );
      if (field === null) {
        throw new Error('no address field');
      }
      return field;
    };
    const submit = (): Promise<void> =>
      act(async () => {
        addressField().form?.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
      });

    it("opens in the tab it was typed over, though an agent's tab came to the front meanwhile", async () => {
      const calls: unknown[][] = [];
      overrides.browserNavigate = async (...args) => {
        calls.push(['navigate', ...args]);
      };
      overrides.browserSelectTab = async (...args) => {
        calls.push(['select', ...args]);
      };
      const mine = tab({ id: 't1', url: 'https://mine.test/' });
      showState(run([mine]));
      await render(<BrowserPane runId={RUN} visible />);
      act(() => {
        addressField().focus();
        setValue(addressField(), 'docs.test');
      });

      emit({
        state: run([mine, tab({ id: 't2', openedBy: 'Dev' })], {
          activeTabId: 't2',
        }),
        agentOpenedTabId: 't2',
        dockedBack: false,
      });
      await submit();

      expect(calls).toEqual([
        ['select', RUN, 't1'],
        ['navigate', RUN, 't1', 'docs.test'],
      ]);
    });

    it('hands the keyboard to the page, so Reload is for the page', async () => {
      const focus = vi.fn(() => Promise.resolve());
      overrides.browserFocus = focus;
      showState(run([tab()]));
      await render(<BrowserPane runId={RUN} visible />);

      act(() => setValue(addressField(), 'docs.test'));
      await submit();

      expect(focus).toHaveBeenCalledWith(RUN);
    });
  });

  it('tells main while the browser is what the user touched last', async () => {
    const inUse = vi.fn(() => Promise.resolve());
    overrides.browserPaneInUse = inUse;
    window.geniro = createPreloadStub(overrides);
    await render(
      <>
        <BrowserPane runId={RUN} visible />
        <textarea aria-label="Message" />
      </>,
    );
    const touch = (element: Element | null): void =>
      act(() => {
        element?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      });
    const message = container.querySelector('textarea');

    touch(button('Reload'));
    touch(button('Reload'));
    touch(message);
    expect(inUse.mock.calls).toEqual([[RUN], [null]]);

    const type = (key: string, held: KeyboardEventInit = {}): void =>
      act(() => {
        message?.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, ...held }),
        );
      });
    touch(button('Reload'));
    act(() => message?.focus());
    type('Shift');
    type('r', { metaKey: true });
    expect(inUse).toHaveBeenLastCalledWith(RUN);
    type('r');
    expect(inUse).toHaveBeenLastCalledWith(null);
    inUse.mockClear();

    // The page took the keyboard: main heard of it, this document did not.
    window.dispatchEvent(new Event('blur'));
    touch(message);
    expect(inUse).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('lists the recent addresses on a tab with no address', async () => {
    const navigate = vi.fn(() => Promise.resolve());
    overrides.browserNavigate = navigate;
    showState(
      run([tab({ url: '', title: '' })], { recent: ['https://a.test/x'] }),
    );
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    await act(async () => button('https://a.test/x').click());

    expect(navigate).toHaveBeenCalledExactlyOnceWith(
      RUN,
      't1',
      'https://a.test/x',
    );
  });
});

describe('the chat grid and the pane it hosts', () => {
  const grid = (): React.ReactElement => (
    <ThreadUiMemoryContext.Provider value={RUN}>
      <BrowserGrid runId={RUN}>
        <BrowserColumn narrow={false} chatTitle="Chat" />
      </BrowserGrid>
    </ThreadUiMemoryContext.Provider>
  );
  const paneShown = (): boolean =>
    container.querySelector('[data-slot="browser-pane"]') !== null;

  it("opens the pane only for an agent's new tab", async () => {
    await render(grid());
    expect(paneShown()).toBe(false);

    emit({ state: run([tab()]), agentOpenedTabId: null, dockedBack: false });
    expect(paneShown()).toBe(false);

    emit({
      state: run([tab({ openedBy: 'Engineer' })]),
      agentOpenedTabId: 't1',
      dockedBack: false,
    });
    expect(paneShown()).toBe(true);

    await act(async () => button('Close browser').click());
    expect(paneShown()).toBe(false);

    emit({
      state: run([tab({ drivenBy: 'Engineer' })]),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    expect(paneShown()).toBe(false);
  });

  it("leaves the pane shut for an agent's tab in another chat", async () => {
    await render(grid());
    emit({
      state: { ...run([tab()]), runId: 'run-2' },
      agentOpenedTabId: 't1',
      dockedBack: false,
    });
    expect(paneShown()).toBe(false);
  });

  it('opens a link in the system browser when the pane cannot take it', async () => {
    overrides.browserOpenTab = () => Promise.reject(new Error('no browser'));
    window.geniro = createPreloadStub(overrides);
    const system = vi.spyOn(window, 'open').mockImplementation(() => null);
    let open: ((url: string) => void) | null = null;
    const Link = (): null => {
      open = useBrowserPane()?.openUrl ?? null;
      return null;
    };
    await render(
      <ThreadUiMemoryContext.Provider value={RUN}>
        <BrowserGrid runId={RUN}>
          <Link />
        </BrowserGrid>
      </ThreadUiMemoryContext.Provider>,
    );

    await act(async () => open!('https://a.test/'));

    expect(system).toHaveBeenCalledWith(
      'https://a.test/',
      '_blank',
      'noopener',
    );
  });

  it('reopens the column closed during the pop-out once the browser docks back', async () => {
    await render(grid());
    emit({
      state: run([tab()], { poppedOut: true }),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    expect(paneShown()).toBe(false);

    emit({ state: run([tab()]), agentOpenedTabId: null, dockedBack: true });

    expect(paneShown()).toBe(true);
  });

  it('opens the column of a chat not on screen when its browser docks back', async () => {
    await render(grid());

    emit({
      state: { ...run([tab()]), runId: 'run-2' },
      agentOpenedTabId: null,
      dockedBack: true,
    });

    expect(paneShown()).toBe(false);
    expect(readThreadFlag('run-2', BROWSER_PANE_OPEN_KEY)).toBe(true);
  });

  it('keeps the browser column between its neighbours, zero wide while closed', async () => {
    await render(
      <ThreadUiMemoryContext.Provider value={RUN}>
        <div>
          <section data-slot="transcript-stand-in" />
          <BrowserColumn narrow={false} chatTitle="Chat" />
          <aside data-slot="agents-stand-in" />
        </div>
      </ThreadUiMemoryContext.Provider>,
    );
    const column = container.querySelector<HTMLElement>(
      '[data-slot="browser-column"]',
    );
    expect(column?.previousElementSibling?.getAttribute('data-slot')).toBe(
      'transcript-stand-in',
    );
    expect(column?.nextElementSibling?.getAttribute('data-slot')).toBe(
      'agents-stand-in',
    );
    expect(column?.style.width).toBe('0px');
  });
});

function option(label: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (candidate) => candidate.textContent?.trim() === label,
  );
}

describe('BrowserPane — closing a tab', () => {
  const twoTabs = (): BrowserRunState =>
    run([tab(), tab({ id: 't2', title: 'Second', url: 'https://b.test/' })]);

  it('draws a close button on every tab and closes that tab', async () => {
    const close = vi.fn(() => Promise.resolve());
    overrides.browserCloseTab = close;
    showState(twoTabs());
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    expect(
      container.querySelectorAll('[role="tablist"] [data-slot="tab-close"]'),
    ).toHaveLength(2);

    await act(async () => button('Close Second').click());

    expect(close).toHaveBeenCalledExactlyOnceWith(RUN, 't2');
  });
});

describe('BrowserPane — the page on show', () => {
  const pane = (props: Partial<Parameters<typeof BrowserPane>[0]> = {}) => (
    <BrowserPane runId={RUN} visible onClose={() => undefined} {...props} />
  );
  const choose = async (label: string): Promise<void> => {
    await openBrowserMenu();
    await act(async () => button(label).click());
  };

  it('asks before it clears cookies', async () => {
    const act_ = vi.fn<GeniroApi['browserTabAction']>(() => Promise.resolve());
    overrides.browserTabAction = act_;
    showState(run([tab()]));
    await render(pane());

    await choose('Clear cookies…');
    expect(act_).not.toHaveBeenCalled();
    await act(async () => button('Cancel').click());
    expect(act_).not.toHaveBeenCalled();

    await choose('Clear cookies…');
    await act(async () => button('Clear cookies').click());
    expect(act_).toHaveBeenCalledExactlyOnceWith(RUN, 't1', 'clearCookies');
  });

  it("gives a phone's page its width in the middle of the pane, and the whole pane back", async () => {
    showState(run([tab({ pageWidth: 390 })]));
    const setWidth = vi.fn<GeniroApi['browserSetPageWidth']>(() =>
      Promise.resolve(),
    );
    overrides.browserSetPageWidth = setWidth;
    window.geniro = createPreloadStub(overrides);
    PLACEHOLDER.width = 500;
    try {
      await render(pane());
      await until(() =>
        expect(setBounds).toHaveBeenLastCalledWith(RUN, {
          x: 65,
          y: 34,
          width: 390,
          height: 172,
          room: { width: 500, height: 200 },
        }),
      );

      await act(async () =>
        container
          .querySelector<HTMLElement>('[data-slot="browser-width-chip"]')
          ?.click(),
      );
      expect(setWidth).toHaveBeenLastCalledWith(RUN, 't1', null);
    } finally {
      PLACEHOLDER.width = 300;
    }
  });

  it('picks elements until Escape, which then reaches nothing else', async () => {
    const pick = vi.fn<GeniroApi['browserPick']>(() => Promise.resolve());
    overrides.browserPick = pick;
    showState(run([tab()]));
    await render(pane());

    await act(async () => button('Select an element on the page').click());
    expect(pick).toHaveBeenLastCalledWith(RUN, 't1', true);
    emit({
      state: run([tab({ picked: 0 })]),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard);
    await act(async () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
    );
    document.body.removeEventListener('keydown', heard);

    expect(pick).toHaveBeenLastCalledWith(RUN, 't1', false);
    expect(heard).not.toHaveBeenCalled();
  });

  it('lets the user stop an agent that works in the page they pick from', async () => {
    const stop = vi.fn(() => Promise.resolve());
    overrides.browserStopAgent = stop;
    showState(run([tab({ picked: 0, drivenBy: 'Engineer' })]));
    await render(pane());

    await act(async () =>
      container
        .querySelector<HTMLElement>(
          '[data-slot="browser-bar-note"] [data-slot="browser-driving-banner"] button',
        )
        ?.click(),
    );

    expect(stop).toHaveBeenCalledExactlyOnceWith(RUN, 't1');
  });

  it('goes on picking through a page that did not load, and can be ended there', async () => {
    const pick = vi.fn<GeniroApi['browserPick']>(() => Promise.resolve());
    overrides.browserPick = pick;
    showState(run([tab({ picked: 0 })]));
    await render(pane());

    emit({
      state: run([
        tab({
          picked: 0,
          error: {
            code: -102,
            description: 'refused',
            url: 'https://example.com/',
            certificate: false,
          },
        }),
      ]),
      agentOpenedTabId: null,
      dockedBack: false,
    });
    expect(pick).not.toHaveBeenCalled();

    await act(async () => button('Select an element on the page').click());
    expect(pick).toHaveBeenCalledExactlyOnceWith(RUN, 't1', false);
  });

  it('stops picking once its page is out of sight', async () => {
    const pick = vi.fn<GeniroApi['browserPick']>(() => Promise.resolve());
    overrides.browserPick = pick;
    showState(run([tab({ picked: 1 })]));
    await render(pane());
    pick.mockClear();

    await render(pane({ visible: false }));

    expect(pick).toHaveBeenCalledExactlyOnceWith(RUN, 't1', false);
  });

  it('searches the page for ⌘F pressed in the browser, and leaves the chat search alone', async () => {
    const find = vi.fn<GeniroApi['browserFind']>(() => Promise.resolve());
    overrides.browserFind = find;
    showState(run([tab()]));
    await render(pane());
    const chatSearch = vi.fn();
    window.addEventListener('keydown', chatSearch);

    await act(async () =>
      container.querySelector('input[aria-label="Address"]')?.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'f',
          code: 'KeyF',
          metaKey: true,
          bubbles: true,
        }),
      ),
    );
    window.removeEventListener('keydown', chatSearch);
    expect(chatSearch).not.toHaveBeenCalled();

    const field = container.querySelector<HTMLInputElement>(
      'input[aria-label="Find on page"]',
    );
    await act(async () => setValue(field, 'needle'));
    expect(find).toHaveBeenLastCalledWith(RUN, 't1', {
      text: 'needle',
      forward: true,
      next: false,
    });
    await act(async () => press(field, 'Enter'));
    expect(find).toHaveBeenLastCalledWith(RUN, 't1', {
      text: 'needle',
      forward: true,
      next: true,
    });
    await act(async () => press(field, 'Escape'));
    expect(find).toHaveBeenLastCalledWith(RUN, 't1', null);
  });

  it('offers no picture and no search of a page that did not load', async () => {
    showState(
      run([
        tab({
          error: {
            code: -102,
            description: 'ERR_CONNECTION_REFUSED',
            url: 'https://a.test/',
            certificate: false,
          },
        }),
      ]),
    );
    await render(pane());

    await openBrowserMenu();

    expect(option('Add screenshot to message')).toHaveProperty(
      'disabled',
      true,
    );
    expect(option('Find on page⌘F')).toHaveProperty('disabled', true);
  });

  it('says why a picture did not reach the message, without Electron’s own words', async () => {
    overrides.browserShotToMessage = () =>
      Promise.reject(
        new Error(
          "Error invoking remote method 'geniro:browserShotToMessage': Error: The chat’s message already holds 8 images",
        ),
      );
    showState(run([tab()]));
    await render(pane());

    await openBrowserMenu();
    await act(async () => option('Add screenshot to message')!.click());

    expect(container.textContent).toContain('already holds 8 images');
    expect(container.textContent).not.toContain('invoking remote method');
  });

  it('says what went wrong with a click that picked', async () => {
    await render(pane());

    emit({
      state: run([tab()]),
      agentOpenedTabId: null,
      dockedBack: false,
      problem: 'That element could not be read.',
    });

    expect(container.textContent).toContain('That element could not be read.');
  });
});

describe('BrowserPane — the menu beside the address', () => {
  it('offers a new window and full screen', async () => {
    const popOut = vi.fn(() => Promise.resolve());
    overrides.browserPopOut = popOut;
    showState(run([tab()]));
    const onFullScreen = vi.fn();
    await render(
      <BrowserPane
        runId={RUN}
        visible
        onClose={() => undefined}
        chatTitle="My chat"
        onFullScreen={onFullScreen}
      />,
    );

    await openBrowserMenu();
    expect(option('Open full screen')).toBeDefined();

    await act(async () => option('Open in new window')!.click());
    expect(popOut).toHaveBeenCalledExactlyOnceWith(RUN, 'My chat');

    await openBrowserMenu();
    await act(async () => option('Open full screen')!.click());
    expect(onFullScreen).toHaveBeenLastCalledWith(true);
  });

  it('keeps the page tools', async () => {
    const tabAction = vi.fn(() => Promise.resolve());
    overrides.browserTabAction = tabAction;
    showState(run([tab()]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    await openBrowserMenu();
    await act(async () => option('Open DevTools')!.click());

    expect(tabAction).toHaveBeenCalledExactlyOnceWith(RUN, 't1', 'devtools');
  });

  it('offers no full screen where the host gives none', async () => {
    showState(run([tab()]));
    await render(<BrowserPane runId={RUN} visible onClose={() => undefined} />);

    await openBrowserMenu();

    expect(option('Open in new window')).toBeDefined();
    expect(option('Open full screen')).toBeUndefined();
  });
});

describe('BrowserColumn — full screen', () => {
  const column = (): React.ReactElement => (
    <ThreadUiMemoryContext.Provider value={RUN}>
      <BrowserGrid runId={RUN}>
        <BrowserColumn narrow={false} chatTitle="Chat" />
      </BrowserGrid>
    </ThreadUiMemoryContext.Provider>
  );

  beforeEach(() => {
    history.replaceState(null, '');
  });

  async function openPane(): Promise<void> {
    await render(column());
    act(() => {
      for (const listener of listeners) {
        listener({
          state: run([tab()]),
          agentOpenedTabId: 't1',
          dockedBack: false,
        });
      }
    });
  }

  it('moves the live page into a full-screen dialog and back', async () => {
    await openPane();

    await openBrowserMenu();
    setBounds.mockClear();
    capture.mockClear();
    await act(async () => option('Open full screen')!.click());

    const dialog = document.querySelector('[role="dialog"]');
    expect(
      dialog?.querySelector('[data-slot="browser-full-screen"]'),
    ).not.toBeNull();
    expect(
      document.querySelectorAll('[data-slot="browser-pane"]'),
    ).toHaveLength(1);
    expect(capture).not.toHaveBeenCalled();
    expect(setBounds).toHaveBeenLastCalledWith(RUN, {
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });
    expect(
      dialog?.querySelector('button[aria-label="Close browser"]'),
    ).toBeNull();

    await afterPopstate(() => button('Close').click(), 'the ✕');

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[data-slot="browser-pane"]')).not.toBeNull();
  });
});

describe('BrowserPane — swapping the page for its still', () => {
  function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve: (value: T) => void = () => undefined;
    const promise = new Promise<T>((settle) => {
      resolve = settle;
    });
    return { promise, resolve };
  }

  const pane = (dialogOpen: boolean, withPane = true): React.ReactElement => (
    <>
      {withPane ? (
        <BrowserPane runId={RUN} visible onClose={() => undefined} />
      ) : null}
      <Dialog open={dialogOpen} onClose={() => undefined} title="Sure?">
        Confirm
      </Dialog>
    </>
  );

  const covering = (): boolean =>
    document.documentElement.hasAttribute(COVERING_ATTRIBUTE);

  it('keeps the still until the page is back over it after the dialog closes', async () => {
    await render(pane(false));
    await render(pane(true));
    const placed = deferred<void>();
    setBounds.mockImplementation((_runId, bounds) =>
      bounds === null ? Promise.resolve() : placed.promise,
    );

    await render(pane(false));
    await until(() =>
      expect(setBounds).toHaveBeenLastCalledWith(RUN, {
        x: 10,
        y: 20,
        width: 300,
        height: 200,
      }),
    );

    expect(
      container.querySelector('[data-slot="browser-still"]'),
    ).not.toBeNull();

    await act(async () => placed.resolve());
    await until(() =>
      expect(container.querySelector('[data-slot="browser-still"]')).toBeNull(),
    );
  });

  it('keeps a dialog opening over the page unseen until the page steps aside', async () => {
    vi.useFakeTimers();
    try {
      await render(pane(false));
      await until(() => expect(setBounds).toHaveBeenCalled());
      const still = deferred<string | null>();
      capture.mockImplementation(() => still.promise);

      await render(pane(true));

      expect(covering()).toBe(true);
      expect(
        document
          .querySelector('[role="dialog"]')
          ?.hasAttribute('data-covers-browser'),
      ).toBe(true);

      await act(async () => still.resolve('data:image/png;base64,AAAA'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(COVER_WAIT_MS / 5);
      });

      expect(covering()).toBe(false);
      expect(setBounds).toHaveBeenLastCalledWith(RUN, null);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the dialog anyway once the page has taken too long to step aside', async () => {
    vi.useFakeTimers();
    try {
      await render(pane(false));
      await until(() => expect(setBounds).toHaveBeenCalled());
      capture.mockImplementation(
        () =>
          new Promise(() => {
            /* never settles */
          }),
      );

      await render(pane(true));
      expect(covering()).toBe(true);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(COVER_WAIT_MS - 1);
      });
      expect(covering()).toBe(true);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(covering()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never holds a dialog back with no page on screen', async () => {
    await render(pane(true, false));

    expect(covering()).toBe(false);
  });
});
