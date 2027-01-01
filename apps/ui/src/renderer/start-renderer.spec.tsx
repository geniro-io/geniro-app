// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  type MockInstance,
  onTestFinished,
  vi,
} from 'vitest';

import { DEFAULT_THEME_PREFERENCE } from '../shared/themes';
import { PairingScreen } from './components/pairing-screen';
import { StartupPage } from './components/startup-screen';
import type * as remoteSessionModule from './remote/remote-session';
import { startRenderer } from './start-renderer';
import { setThemePreference } from './theme/apply-theme';

const mocks = vi.hoisted(() => {
  const bridge = {
    getSettings: vi.fn(),
    onSettingsChanged: vi.fn((_listener: () => void) => () => undefined),
    onWindowFullScreen: vi.fn(() => () => undefined),
  };
  (window as unknown as { geniro: unknown }).geniro = bridge;
  return {
    ...bridge,
    browserWindowApp: vi.fn(() => () => null),
    App: function MockApp() {
      return null;
    },
    createRoot: vi.fn(() => ({ render: vi.fn(), unmount: vi.fn() })),
    remote: false,
    pairing: 'paired',
    pairingAnswer: null as Promise<string> | null,
    pairingLost: null as (() => void) | null,
  };
});

// The real tree pulls in the whole app; this spec is about what runs BEFORE it.
vi.mock('react-dom/client', () => ({ createRoot: mocks.createRoot }));
vi.mock('./App', () => ({ App: mocks.App }));
vi.mock('./chats/browser/browser-window-root', () => ({
  browserWindowApp: mocks.browserWindowApp,
}));
vi.mock('./command-center/retire-thread-cards', () => ({
  retireThreadCards: () => undefined,
}));
vi.mock('./components/error-boundary', () => ({
  ErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('./styles/global.css', () => ({}));
vi.mock('./remote/remote-session', async (importOriginal) => ({
  ...(await importOriginal<typeof remoteSessionModule>()),
  isRemoteRuntime: () => mocks.remote,
  readPairing: () => mocks.pairingAnswer ?? Promise.resolve(mocks.pairing),
}));
vi.mock('./remote/install-remote-bridge', () => ({
  installRemoteBridge: () => undefined,
  onRemotePairingLost: (listener: () => void) => {
    mocks.pairingLost = listener;
    return () => undefined;
  },
}));

interface RenderedElement {
  type: unknown;
  props: {
    children?: unknown;
    scannedKey?: unknown;
    onPaired?: () => void;
  };
}

function elementOf(node: unknown, type: unknown): RenderedElement | null {
  if (Array.isArray(node)) {
    return node.reduce<RenderedElement | null>(
      (found, child) => found ?? elementOf(child, type),
      null,
    );
  }
  if (node === null || typeof node !== 'object' || !('props' in node)) {
    return null;
  }
  const element = node as RenderedElement;
  return element.type === type
    ? element
    : elementOf(element.props.children, type);
}

function containsType(node: unknown, type: unknown): boolean {
  return elementOf(node, type) !== null;
}

/** Waits past the startup screen a phone draws before its Mac answered. */
async function pastStartup(render: Mock): Promise<void> {
  await vi.waitFor(() => {
    expect(render).toHaveBeenCalled();
    expect(containsType(render.mock.calls.at(-1)?.[0], StartupPage)).toBe(
      false,
    );
  });
}

function stubMatchMedia(dark: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: dark,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

// Loaded once up front: every start below imports them, and Vitest leaves all but
// the first of several imports of one mocked module that overlap unanswered.
beforeAll(async () => {
  await import('./command-center/retire-thread-cards');
  await import('./chats/browser/browser-window-root');
  await import('./App');
});

let listen: MockInstance<typeof window.addEventListener>;

beforeEach(() => {
  listen = vi.spyOn(window, 'addEventListener');
  stubMatchMedia(false);
  setThemePreference(DEFAULT_THEME_PREFERENCE);
  delete document.documentElement.dataset.theme;
  document.body.innerHTML = '<div id="root"></div>';
  mocks.createRoot.mockReset();
  mocks.createRoot.mockImplementation(() => ({
    render: vi.fn(),
    unmount: vi.fn(),
  }));
  mocks.onWindowFullScreen.mockClear();
  document.documentElement.style.removeProperty('--window-controls-inset');
  mocks.onSettingsChanged.mockClear();
});

afterEach(() => {
  for (const [type, listener] of listen.mock.calls) {
    window.removeEventListener(type, listener);
  }
  listen.mockRestore();
  vi.unstubAllGlobals();
  window.location.hash = '';
  mocks.browserWindowApp.mockClear();
});

describe('startRenderer', () => {
  it('themes the document BEFORE mounting React, so the first paint is not the wrong palette', async () => {
    stubMatchMedia(true);
    mocks.getSettings.mockReturnValue(new Promise(() => {}));
    // Sampled INSIDE the mount, which is the only place the ordering is
    // observable: asserting after the module body has run reads the same value
    // whichever order the two statements are in.
    let atMount: string | undefined;
    mocks.createRoot.mockImplementation(() => {
      atMount = document.documentElement.dataset.theme;
      return { render: vi.fn(), unmount: vi.fn() };
    });

    startRenderer();

    expect(atMount).toBe('dark');
    expect(mocks.createRoot).toHaveBeenCalledOnce();
  });

  it('adopts the stored preference once it arrives', async () => {
    // The OS says dark; the user pinned light. Only the settings read knows.
    stubMatchMedia(true);
    mocks.getSettings.mockResolvedValue({ theme: 'light' });

    startRenderer();
    await vi.waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('light'),
    );
  });

  it('adopts a theme picked elsewhere when the settings change, without a reload', async () => {
    stubMatchMedia(false);
    mocks.getSettings.mockResolvedValue({ theme: 'light' });

    startRenderer();
    await vi.waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('light'),
    );
    mocks.getSettings.mockResolvedValue({ theme: 'dark' });
    const changed = mocks.onSettingsChanged.mock.calls[0]?.[0];
    changed?.();

    await vi.waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe('dark'),
    );
  });

  it('keeps the seeded theme when the settings read fails', async () => {
    stubMatchMedia(true);
    mocks.getSettings.mockRejectedValue(new Error('no main process'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    startRenderer();
    await vi.waitFor(() => expect(error).toHaveBeenCalled());

    // A failed read must not clear the attribute — an unthemed document is a
    // worse answer than a media-query-resolved one.
    expect(document.documentElement.dataset.theme).toBe('dark');
    error.mockRestore();
  });

  it("renders only the chat's browser in a pop-out window, never the app", async () => {
    stubMatchMedia(false);
    mocks.getSettings.mockReturnValue(new Promise(() => {}));
    window.location.hash = '#browser-window?run=run-1&title=Fix+the+build';
    const render = vi.fn();
    mocks.createRoot.mockImplementation(() => ({ render, unmount: vi.fn() }));

    startRenderer();

    await vi.waitFor(() => expect(render).toHaveBeenCalled());
    expect(mocks.browserWindowApp).toHaveBeenCalledExactlyOnceWith({
      runId: 'run-1',
      title: 'Fix the build',
    });
    expect(render).toHaveBeenCalledOnce();
    expect(containsType(render.mock.calls[0]?.[0], mocks.App)).toBe(false);
  });

  it('keeps overlays clear of the window buttons in the app window only, not in the pop-out browser', async () => {
    stubMatchMedia(false);
    mocks.getSettings.mockReturnValue(new Promise(() => {}));
    window.location.hash = '#browser-window?run=run-1&title=Fix+the+build';
    startRenderer();
    expect(mocks.onWindowFullScreen).not.toHaveBeenCalled();
    expect(
      document.documentElement.style.getPropertyValue(
        '--window-controls-inset',
      ),
    ).toBe('');

    window.location.hash = '#chats/run-1';
    startRenderer();
    expect(mocks.onWindowFullScreen).toHaveBeenCalledOnce();
    expect(
      document.documentElement.style.getPropertyValue(
        '--window-controls-inset',
      ),
    ).not.toBe('');
  });

  it('renders the app, not the pop-out browser, on an app route', async () => {
    stubMatchMedia(false);
    mocks.getSettings.mockReturnValue(new Promise(() => {}));
    window.location.hash = '#chats/run-1';
    let rendered: unknown;
    mocks.createRoot.mockImplementation(() => ({
      render: vi.fn((tree: unknown) => {
        rendered = tree;
      }),
      unmount: vi.fn(),
    }));

    startRenderer();

    await vi.waitFor(() => expect(rendered).toBeDefined());
    expect(mocks.browserWindowApp).not.toHaveBeenCalled();
    expect(containsType(rendered, mocks.App)).toBe(true);
  });

  it('on a paired device, puts the pairing screen back when the Mac revokes the pairing', async () => {
    mocks.remote = true;
    mocks.getSettings.mockReturnValue(new Promise(() => {}));
    const render = vi.fn();
    mocks.createRoot.mockImplementation(() => ({ render, unmount: vi.fn() }));
    onTestFinished(() => {
      mocks.remote = false;
    });

    startRenderer();
    await pastStartup(render);
    expect(containsType(render.mock.calls.at(-1)?.[0], PairingScreen)).toBe(
      false,
    );

    mocks.pairingLost?.();

    expect(containsType(render.mock.calls.at(-1)?.[0], PairingScreen)).toBe(
      true,
    );
  });

  it('leaves the pairing screen the moment the phone is let in, before the app has loaded', async () => {
    mocks.remote = true;
    mocks.pairing = 'unpaired';
    mocks.getSettings.mockReturnValue(new Promise(() => {}));
    const render = vi.fn();
    mocks.createRoot.mockImplementation(() => ({ render, unmount: vi.fn() }));
    onTestFinished(() => {
      mocks.remote = false;
      mocks.pairing = 'paired';
    });
    const shows = (type: unknown): boolean =>
      containsType(render.mock.calls.at(-1)?.[0], type);

    startRenderer();
    await vi.waitFor(() => expect(shows(PairingScreen)).toBe(true));
    elementOf(render.mock.calls.at(-1)?.[0], PairingScreen)?.props.onPaired?.();

    expect(shows(PairingScreen)).toBe(false);
    expect(shows(StartupPage)).toBe(true);
    await vi.waitFor(() => expect(shows(mocks.App)).toBe(true));
  });

  describe('a scanned key', () => {
    const start = async (pairing: string): Promise<() => unknown> => {
      mocks.remote = true;
      mocks.pairing = pairing;
      mocks.getSettings.mockReturnValue(new Promise(() => {}));
      const render = vi.fn();
      mocks.createRoot.mockImplementation(() => ({ render, unmount: vi.fn() }));
      onTestFinished(() => {
        mocks.remote = false;
        mocks.pairing = 'paired';
      });
      startRenderer();
      expect(window.location.href).not.toContain('pair');
      await pastStartup(render);
      return () =>
        elementOf(render.mock.calls.at(-1)?.[0], PairingScreen)?.props
          .scannedKey;
    };

    it('leaves the address before anything reads it, and signs in an unpaired phone', async () => {
      window.location.hash = '#pair=first-scan';
      const shown = await start('unpaired');
      expect(shown()).toBe('first-scan');
    });

    it('waits, on a screen that says so, for a Mac that has not said yet whether the phone is signed in', async () => {
      const { promise, resolve } = Promise.withResolvers<string>();
      mocks.remote = true;
      mocks.pairingAnswer = promise;
      const render = vi.fn();
      mocks.createRoot.mockImplementation(() => ({ render, unmount: vi.fn() }));
      onTestFinished(() => {
        mocks.remote = false;
        mocks.pairingAnswer = null;
      });
      startRenderer();

      window.location.hash = '#pair=second-scan';
      await vi.waitFor(() =>
        expect(window.location.href).not.toContain('pair'),
      );
      expect(render).toHaveBeenCalledOnce();
      expect(containsType(render.mock.calls[0]?.[0], StartupPage)).toBe(true);
      resolve('unpaired');

      await pastStartup(render);
      expect(
        elementOf(render.mock.calls.at(-1)?.[0], PairingScreen)?.props
          .scannedKey,
      ).toBe('second-scan');
    });

    it('works on the pairing screen that is open already', async () => {
      const shown = await start('unpaired');
      expect(shown()).toBeNull();

      window.location.hash = '#pair=second-scan';

      await vi.waitFor(() => expect(shown()).toBe('second-scan'));
      expect(window.location.href).not.toContain('pair');
    });

    it('is dropped by a phone that is paired', async () => {
      window.location.hash = '#pair=first-scan';
      const shown = await start('paired');
      mocks.pairingLost?.();
      expect(shown()).toBeNull();
    });

    it('leaves the page a paired phone has open where it is', async () => {
      const open = await start('paired');
      window.history.replaceState(null, '', '#/chats/run-1');
      window.location.hash = '#pair=second-scan';
      await vi.waitFor(() =>
        expect(window.location.hash).toBe('#/chats/run-1'),
      );
      expect(open()).toBeUndefined();
    });
  });

  for (const { pairing, screen, asksForCode } of [
    { pairing: 'unpaired', screen: 'the pairing screen', asksForCode: true },
    { pairing: 'unknown', screen: 'the app', asksForCode: false },
  ] as const) {
    it(`on a phone whose pairing reads ${pairing}, opens ${screen}`, async () => {
      mocks.remote = true;
      mocks.pairing = pairing;
      mocks.getSettings.mockReturnValue(new Promise(() => {}));
      const render = vi.fn();
      mocks.createRoot.mockImplementation(() => ({
        render,
        unmount: vi.fn(),
      }));
      onTestFinished(() => {
        mocks.remote = false;
        mocks.pairing = 'paired';
      });

      startRenderer();
      await pastStartup(render);

      const shown = render.mock.calls.at(-1)?.[0];
      expect(containsType(shown, PairingScreen)).toBe(asksForCode);
      expect(containsType(shown, mocks.App)).toBe(!asksForCode);
    });
  }
});
