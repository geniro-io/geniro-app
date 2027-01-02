import type { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type BrowserPicture,
  type BrowserPictureAnswer,
  type BrowserStateEvent,
  IPC,
} from '../../shared/contracts';
import { runBrowserAgentRequest } from './browser-agent';
import { AgentOp, TAB_CLOSED_SENTENCE } from './browser-agent-op';
import type * as browserSessionsModule from './browser-sessions';
import { PROXY_CONNECT_FAILED } from './egress-proxy';

interface FakeContents extends EventEmitter {
  url: string;
  focused: boolean;
  loadURL: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  paste: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  setBackgroundThrottling: ReturnType<typeof vi.fn>;
  windowOpenHandler: ((details: PopupDetails) => PopupOutcome) | null;
}

interface PopupOutcome {
  action: string;
  outlivesOpener?: boolean;
  createWindow?: (options: { webContents?: FakeContents }) => FakeContents;
}

interface PopupDetails {
  url: string;
  postBody?: { data: unknown[]; contentType: string };
}

interface FakeView {
  options: {
    webPreferences: { partition: string; backgroundThrottling?: boolean };
  };
  webContents: FakeContents;
  /** The view's contents, kept after the view drops them on destroy. */
  ownContents: FakeContents;
  setBounds: ReturnType<typeof vi.fn>;
  setVisible: ReturnType<typeof vi.fn>;
}

interface FakeWindow extends EventEmitter {
  destroyed: boolean;
  focused: boolean;
  visible: boolean;
  minimized: boolean;
  contentView: {
    addChildView: ReturnType<typeof vi.fn>;
    removeChildView: ReturnType<typeof vi.fn>;
  };
  webContents: {
    send: ReturnType<typeof vi.fn>;
    focused: boolean;
    zoom: number;
  };
  close: ReturnType<typeof vi.fn>;
}

interface FakeSession {
  partition: string;
  clearStorageData: ReturnType<typeof vi.fn>;
}

const h = vi.hoisted(() => ({
  seq: 0,
  views: [] as FakeView[],
  windows: [] as FakeWindow[],
  parking: [] as {
    options: { show?: boolean };
    contentView: {
      addChildView: ReturnType<typeof vi.fn>;
      removeChildView: ReturnType<typeof vi.fn>;
    };
  }[],
  sessions: new Map<string, FakeSession>(),
  appListeners: new Map<string, (...args: unknown[]) => void>(),
  menus: [] as {
    template: { label?: string; role?: string; click?: () => void }[];
    popup: ReturnType<typeof vi.fn>;
  }[],
  configure: vi.fn((): Promise<void> => Promise.resolve()),
  showMessageBoxSync: vi.fn(),
}));

vi.mock('electron', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Contents extends Emitter {
    id = ++h.seq;
    url = '';
    destroyed = false;
    focused = false;
    focus = vi.fn(() => {
      this.focused = true;
    });
    isFocused = (): boolean => this.focused;
    cut = vi.fn();
    copy = vi.fn();
    paste = vi.fn();
    selectAll = vi.fn();
    copyImageAt = vi.fn();
    setBackgroundThrottling = vi.fn();
    windowOpenHandler: ((details: PopupDetails) => PopupOutcome) | null = null;
    loadURL = vi.fn((url: string) => {
      this.url = url;
      return Promise.resolve();
    });
    close = vi.fn(() => {
      this.destroyed = true;
      this.emit('destroyed');
    });
    isDestroyed = (): boolean => this.destroyed;
    getURL = (): string => this.url;
    getTitle = (): string => '';
    isLoading = (): boolean => false;
    stop = vi.fn();
    reload = vi.fn();
    reloadIgnoringCache = vi.fn();
    navigationHistory = {
      canGoBack: () => false,
      canGoForward: () => false,
      goBack: vi.fn(),
      goForward: vi.fn(),
    };
    setWindowOpenHandler = (
      handler: (details: PopupDetails) => PopupOutcome,
    ): void => {
      this.windowOpenHandler = handler;
    };
  }
  class View {
    webContents: Contents;
    ownContents: Contents;
    bounds = { x: 0, y: 0, width: 0, height: 0 };
    setBounds = vi.fn((bounds: View['bounds']) => {
      this.bounds = bounds;
    });
    getBounds = (): View['bounds'] => this.bounds;
    setVisible = vi.fn();
    setBackgroundColor = vi.fn();
    setBorderRadius = vi.fn();
    constructor(
      public options: {
        webPreferences: { partition: string };
        webContents?: Contents;
      },
    ) {
      this.webContents = options.webContents ?? new Contents();
      this.ownContents = this.webContents;
      this.webContents.once('destroyed', () => {
        (this as { webContents?: Contents }).webContents = undefined;
      });
      h.views.push(this);
    }
    static makeContents = (): Contents => new Contents();
  }
  class Window extends Emitter {
    static getAllWindows = (): Window[] => h.windows as unknown as Window[];
    destroyed = false;
    focused = true;
    visible = true;
    minimized = false;
    contentView = { addChildView: vi.fn(), removeChildView: vi.fn() };
    webContents = {
      send: vi.fn(),
      focused: false,
      zoom: 1,
      getZoomFactor(): number {
        return this.zoom;
      },
      isFocused(): boolean {
        return this.focused;
      },
    };
    isDestroyed = (): boolean => this.destroyed;
    isFocused = (): boolean => this.focused;
    isVisible = (): boolean => this.visible;
    isMinimized = (): boolean => this.minimized;
    getContentBounds = () => ({ x: 0, y: 0, width: 900, height: 600 });
    show = vi.fn();
    restore = vi.fn();
    focus = vi.fn();
    destroy = vi.fn(() => {
      this.destroyed = true;
    });
    close = vi.fn(() => {
      this.emit('close');
      this.destroyed = true;
    });
    constructor() {
      super();
      h.windows.push(this);
    }
  }
  /** Where a page off every window is kept drawing; never shown, so it is none of the app's windows. */
  class ParkingWindow {
    contentView = { addChildView: vi.fn(), removeChildView: vi.fn() };
    isDestroyed = (): boolean => false;
    destroy = vi.fn();
    constructor(readonly options: { show?: boolean }) {
      h.parking.push(this);
    }
  }
  return {
    app: {
      on: vi.fn((name: string, listener: (...args: unknown[]) => void) => {
        h.appListeners.set(name, listener);
      }),
      removeListener: vi.fn(),
    },
    BrowserWindow: Window,
    BaseWindow: ParkingWindow,
    WebContentsView: View,
    clipboard: { writeText: vi.fn() },
    dialog: { showMessageBoxSync: h.showMessageBoxSync },
    nativeImage: {
      createFromBuffer: () => ({
        getSize: () => ({ width: 300, height: 200 }),
        crop: () => ({ toPNG: () => Buffer.from('png') }),
      }),
    },
    Menu: {
      buildFromTemplate: (template: (typeof h.menus)[number]['template']) => {
        const menu = { template, popup: vi.fn() };
        h.menus.push(menu);
        return menu;
      },
    },
    shell: { openExternal: vi.fn() },
    webContents: { fromFrame: (frame: unknown) => frame },
    session: {
      fromPartition: (partition: string) => {
        let fake = h.sessions.get(partition);
        if (fake === undefined) {
          fake = {
            partition,
            clearStorageData: vi.fn(() => Promise.resolve()),
          };
          h.sessions.set(partition, fake);
        }
        return fake;
      },
    },
  };
});

vi.mock('./browser-sessions', async (importOriginal) => ({
  ...(await importOriginal<typeof browserSessionsModule>()),
  configureBrowserSession: h.configure,
}));

import { BrowserWindow, type WebContents, WebContentsView } from 'electron';

import {
  BrowserService,
  type BrowserTab,
  resolveAddress,
} from './browser-service';
import { BrowserTabStore } from './browser-tab-store';

const newWindow = (): FakeWindow =>
  new (BrowserWindow as unknown as new () => FakeWindow)();

const newContents = (): FakeContents =>
  (
    WebContentsView as unknown as { makeContents: () => FakeContents }
  ).makeContents();

const asWindow = (win: FakeWindow): BrowserWindow =>
  win as unknown as BrowserWindow;

function makeService(
  options: Partial<ConstructorParameters<typeof BrowserService>[0]> = {},
): {
  service: BrowserService;
  main: FakeWindow;
  createPopout: ReturnType<typeof vi.fn>;
} {
  const main = newWindow();
  const createPopout = vi.fn(() => asWindow(newWindow()));
  const service = new BrowserService({
    proxyPort: 4000,
    ready: Promise.resolve(),
    mainWindow: () => asWindow(main),
    createPopout,
    tabPrefix: 't',
    ...options,
  });
  return { service, main, createPopout };
}

/** A window the page in `opener` opens, with the contents Electron made for it. */
const openPopupFrom = (
  opener: FakeContents | undefined,
  url: string,
): FakeContents => {
  const guest = newContents();
  opener?.windowOpenHandler?.({ url }).createWindow?.({ webContents: guest });
  return guest;
};

const cancels = (
  contents: FakeContents | undefined,
  navigation: 'will-navigate' | 'will-redirect',
  url: string,
  initiator?: FakeContents,
): boolean => {
  const preventDefault = vi.fn();
  contents?.emit(navigation, {
    url,
    isMainFrame: true,
    preventDefault,
    initiator,
  });
  return preventDefault.mock.calls.length > 0;
};

const DOCKED = { x: 10, y: 20, width: 300, height: 200 };
const WINDOWED = { x: 0, y: 92, width: 1100, height: 640 };

const stateEvents = (main: FakeWindow): BrowserStateEvent[] =>
  main.webContents.send.mock.calls
    .filter(([channel]) => channel === IPC.onBrowserState)
    .map(([, event]) => event as BrowserStateEvent);

beforeEach(() => {
  h.views.length = 0;
  h.windows.length = 0;
  h.parking.length = 0;
  h.sessions.clear();
  h.appListeners.clear();
  h.menus.length = 0;
  h.configure.mockReset();
  h.configure.mockImplementation(() => Promise.resolve());
  h.showMessageBoxSync.mockReset();
});

describe('the tabs of a chat after Geniro quits', () => {
  let dir: string;
  let store: BrowserTabStore;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-browser-tabs-'));
    store = new BrowserTabStore(join(dir, 'browser-tabs'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const earlierLaunch = async (): Promise<void> => {
    const { service } = makeService({ tabStore: store });
    await service.openTab('run-1', 'https://a.test/?key=1', {
      openedBy: 'Dev',
    });
    const work = await service.openTab('run-1', 'https://b.test/', {
      openedBy: null,
    });
    await service.openTab('run-1', 'https://c.test/', { openedBy: null });
    service.labelTab('run-1', work, { name: 'Work', color: 'teal' }, 'user');
    service.selectTab('run-1', work);
    await service.setPageWidth('run-1', work, 390).catch(() => undefined);
    service.shutdown();
    h.views.length = 0;
  };

  it('come back in their order, named, coloured and held, with the same one in front', async () => {
    await earlierLaunch();
    const { service } = makeService({ tabStore: store, tabPrefix: 'u' });

    await service.restoreTabs('run-1');

    const { tabs, activeTabId } = service.state('run-1');
    expect(
      tabs.map(({ url, name, color, pageWidth, openedBy }) => ({
        url,
        name,
        color,
        pageWidth,
        openedBy,
      })),
    ).toEqual([
      {
        url: 'https://a.test/?key=1',
        name: null,
        color: null,
        pageWidth: null,
        openedBy: 'Dev',
      },
      {
        url: 'https://b.test/',
        name: 'Work',
        color: 'teal',
        pageWidth: 390,
        openedBy: null,
      },
      {
        url: 'https://c.test/',
        name: null,
        color: null,
        pageWidth: null,
        openedBy: null,
      },
    ]);
    expect(activeTabId).toBe(tabs[1]?.id);
  });

  it('go to the network only once shown', async () => {
    await earlierLaunch();
    const { service, main } = makeService({ tabStore: store });
    await service.restoreTabs('run-1');
    const loads = () =>
      h.views.flatMap(({ webContents }) => webContents.loadURL.mock.calls);
    expect(loads()).toEqual([]);

    service.setBounds('run-1', DOCKED, asWindow(main));

    expect(loads()).toEqual([['https://b.test/']]);
  });

  /** Every page opened from here on waits for a server that has not answered. */
  const slowPages = (): void => {
    for (const { webContents } of h.views) {
      webContents.loadURL.mockReturnValue(new Promise(() => {}));
    }
  };
  /** Lets everything run that waits for no answer. */
  const settled = (): Promise<void> =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });
  const addresses = async (): Promise<string[] | undefined> =>
    (await store.read('run-1'))?.tabs.map(({ url }) => url);

  it('are kept while a page that was brought back still loads, and after its Stop', async () => {
    await earlierLaunch();
    const { service, main } = makeService({ tabStore: store });
    await service.restoreTabs('run-1');
    slowPages();
    service.setBounds('run-1', DOCKED, asWindow(main));
    const { activeTabId } = service.state('run-1');
    const shown = () =>
      service.state('run-1').tabs.find(({ id }) => id === activeTabId)?.url;
    expect(h.views[1]?.webContents.loadURL).toHaveBeenCalledOnce();

    service.history('run-1', activeTabId!, 'stop');
    expect.soft(shown()).toBe('https://b.test/');
    service.shutdown();

    expect(await addresses()).toEqual([
      'https://a.test/?key=1',
      'https://b.test/',
      'https://c.test/',
    ]);
  });

  it('are not kept for an address that turned out to be a file', async () => {
    const { service } = makeService({ tabStore: store });
    const tab = await service.openTab('run-1', null, { openedBy: null });
    await service.openTab('run-1', 'https://a.test/', { openedBy: null });
    slowPages();
    service.navigate('run-1', tab, 'https://files.test/report.zip');
    const [, , onDownload] = h.configure.mock.calls[0] as unknown as [
      unknown,
      unknown,
      (download: { from: unknown }) => void,
    ];

    onDownload({ from: h.views[0]?.webContents });
    service.shutdown();

    expect(await addresses()).toEqual(['https://a.test/']);
  });

  it('load again on Reload after a Stop that came before the page did', async () => {
    await earlierLaunch();
    const { service, main } = makeService({ tabStore: store });
    await service.restoreTabs('run-1');
    slowPages();
    service.setBounds('run-1', DOCKED, asWindow(main));
    const { activeTabId } = service.state('run-1');
    service.history('run-1', activeTabId!, 'stop');

    service.history('run-1', activeTabId!, 'reload');

    expect(h.views[1]?.webContents.loadURL.mock.calls).toEqual([
      ['https://b.test/'],
      ['https://b.test/'],
    ]);
  });

  it('stay in a file that cannot be read, whatever is opened meanwhile', async () => {
    await earlierLaunch();
    const path = join(dir, 'browser-tabs', 'run-1.json');
    await writeFile(path, '{"of":"a later version"}');
    const { service } = makeService({ tabStore: store });

    await service.openTab('run-1', 'https://new.test/', { openedBy: null });
    service.shutdown();

    expect(await readFile(path, 'utf8')).toBe('{"of":"a later version"}');
  });

  it('take a width while they have not loaded, without waiting for a page', async () => {
    await earlierLaunch();
    const { service } = makeService({ tabStore: store });
    await service.restoreTabs('run-1');
    const asleep = service.state('run-1').tabs[0]!.id;
    Object.assign(h.views[0]!.webContents, {
      // Chromium answers no command on contents that hold no page yet.
      debugger: {
        isAttached: () => true,
        on: vi.fn(),
        sendCommand: () => new Promise(() => {}),
      },
    });
    let held = false;

    void service.setPageWidth('run-1', asleep, 390).then(() => {
      held = true;
    });
    await settled();

    expect(held).toBe(true);
    expect(service.state('run-1').tabs[0]?.pageWidth).toBe(390);
  });

  it('keep the size asked for last, whatever a picture begun before it puts back', async () => {
    await earlierLaunch();
    const { service, main } = makeService({ tabStore: store });
    await service.restoreTabs('run-1');
    service.setBounds('run-1', DOCKED, asWindow(main));
    const contents = h.views[1]!.webContents;
    let size: unknown = null;
    let finish = (): void => undefined;
    Object.assign(contents, {
      debugger: {
        isAttached: () => true,
        on: vi.fn(),
        sendCommand: (method: string, params?: { height: number }) => {
          if (method === 'Emulation.setDeviceMetricsOverride') {
            size = params?.height;
          }
          if (method !== 'Page.captureScreenshot') {
            return Promise.resolve({});
          }
          const before = size;
          return new Promise((resolve) => {
            finish = () => {
              size = before;
              resolve({});
            };
          });
        },
      },
    });
    const { activeTabId } = service.state('run-1');

    const held = service.setPageWidth('run-1', activeTabId!, 1280);
    await settled();
    service.setBounds('run-1', { ...DOCKED, height: 100 }, asWindow(main));
    await settled();
    finish();
    await held;

    await vi.waitFor(() => expect(size).toBe(Math.round(100 * (1280 / 300))));
  });

  it('give no site the approval the user gave it before', async () => {
    await earlierLaunch();
    const { service } = makeService({ tabStore: store });

    await service.restoreTabs('run-1');

    expect(service.userHosts('run-1')).toEqual([]);
  });

  it('go with a deleted chat', async () => {
    await earlierLaunch();
    const { service } = makeService({ tabStore: store });

    await service.forgetRun('run-1');

    expect(await store.read('run-1')).toBeNull();
    await service.restoreTabs('run-1');
    expect(service.state('run-1').tabs).toEqual([]);
  });
});

describe('a picture for the message', () => {
  /** The main window answers each picture so; what it was sent comes back. */
  const answering = (
    { service, main }: { service: BrowserService; main: FakeWindow },
    answer: BrowserPictureAnswer,
  ): BrowserPicture[] => {
    const sent: BrowserPicture[] = [];
    main.webContents.send.mockImplementation(
      (channel: string, picture: BrowserPicture) => {
        if (channel === IPC.onBrowserPicture) {
          sent.push(picture);
          service.answerPicture(picture.id, answer);
        }
      },
    );
    return sent;
  };
  const withPage = (): void => {
    Object.assign(h.views[0]!.webContents, {
      capturePage: async () => ({
        isEmpty: () => false,
        toPNG: () => Buffer.from('png'),
      }),
    });
  };

  it('names the chat the tab belongs to, not the one on screen', async () => {
    const { service, main } = makeService();
    const tab = await service.openTab('run-1', 'https://a.test/', {
      openedBy: null,
    });
    await service.openTab('run-2', 'https://b.test/', { openedBy: null });
    service.setBounds('run-2', DOCKED, asWindow(main));
    withPage();
    const sent = answering({ service, main }, { refusal: null, number: null });

    await service.shotToMessage('run-1', tab);

    expect(sent).toEqual([
      {
        id: expect.any(String),
        runId: 'run-1',
        name: 'a.test',
        data: Buffer.from('png').toString('base64'),
        element: null,
      },
    ]);
  });

  it('is not called added when the message had no room for it', async () => {
    const { service, main } = makeService();
    const tab = await service.openTab('run-1', 'https://a.test/', {
      openedBy: null,
    });
    withPage();
    answering(
      { service, main },
      { refusal: 'The message is full', number: null },
    );

    await expect(service.shotToMessage('run-1', tab)).rejects.toThrow(
      'The message is full',
    );
  });

  it('says in plain words that a page Chromium drew nothing of gives none', async () => {
    const { service } = makeService();
    const tab = await service.openTab('run-1', 'https://a.test/', {
      openedBy: null,
    });
    Object.assign(h.views[0]!.webContents, {
      capturePage: () => Promise.reject(new Error('UnknownVizError')),
    });

    await expect(service.shotToMessage('run-1', tab)).rejects.toThrow(
      'The page gave no picture. Try again once it has loaded.',
    );
  });

  it('picks nothing from a page that is not there yet', async () => {
    const { service } = makeService();
    const tab = await service.openTab('run-1', null, { openedBy: null });

    await expect(service.setPicking('run-1', tab, true)).rejects.toThrow(
      'The page has not loaded yet.',
    );
    expect(service.state('run-1').tabs[0]?.picked).toBeNull();
  });
});

describe('an agent at work in a tab the user picks an element in', () => {
  /** A page that takes input as Chromium's does: past main, and past the inspector while that is on. */
  const pickedIn = async () => {
    const { service, main } = makeService();
    const id = await service.openTab('run-1', 'https://a.test/', {
      openedBy: null,
    });
    service.setBounds('run-1', DOCKED, asWindow(main));
    const contents = h.views[0]!.webContents;
    const reached: string[] = [];
    let inspecting = false;
    let tapsWithMouse = false;
    const press = (who: string, type: string, x: number, y: number): void => {
      const preventDefault = vi.fn();
      if (!tapsWithMouse) {
        contents.emit(
          'before-mouse-event',
          { preventDefault },
          { type, button: 'left', x, y, globalX: x, globalY: y },
        );
      }
      if (preventDefault.mock.calls.length === 0 && !inspecting) {
        reached.push(`${who} ${type}`);
      }
    };
    const pressKey = (key: string): void => {
      contents.emit(
        'before-input-event',
        { preventDefault: () => undefined },
        { type: 'keyDown', key },
      );
    };
    const userClicks = (): void => {
      press('user', 'mouseDown', 100, 80);
      press('user', 'mouseUp', 100, 80);
    };
    const meanwhile: { on: string; run: () => void } = {
      on: '',
      run: () => undefined,
    };
    const answers: Record<string, unknown> = {
      'DOM.getNodeForLocation': { backendNodeId: 7 },
      'DOM.describeNode': { node: {} },
      'DOM.resolveNode': { object: { objectId: 'o1' } },
      'DOM.getBoxModel': {
        model: {
          border: [90, 70, 110, 70, 110, 90, 90, 90],
          content: [90, 70, 110, 70, 110, 90, 90, 90],
        },
      },
      'Accessibility.getPartialAXTree': { nodes: [] },
      'Accessibility.getFullAXTree': { nodes: [] },
      'Page.getLayoutMetrics': {
        cssVisualViewport: { pageX: 0, pageY: 0, scale: 1, zoom: 1 },
      },
      'Page.captureScreenshot': { data: 'cG5n' },
      'Runtime.evaluate': { result: { value: [300, 200] } },
      'Runtime.callFunctionOn': {
        result: {
          value: {
            tag: 'button',
            selector: '#pay',
            text: 'Pay',
            label: '',
            hint: '',
            url: 'https://a.test/',
          },
        },
      },
    };
    Object.assign(contents, {
      isDevToolsOpened: () => false,
      mainFrame: { url: contents.url, origin: 'https://a.test' },
      debugger: {
        isAttached: () => true,
        on: () => undefined,
        removeListener: () => undefined,
        sendCommand: async (method: string, params?: unknown) => {
          const { mode, enabled, type, x, y } = (params ?? {}) as {
            mode?: string;
            enabled?: boolean;
            type?: string;
            x?: number;
            y?: number;
          };
          if (method === 'Overlay.setInspectMode') {
            inspecting = mode !== 'none';
          } else if (method === 'Emulation.setEmitTouchEventsForMouse') {
            tapsWithMouse = enabled === true;
          } else if (method === 'Input.dispatchMouseEvent') {
            if (type !== 'mouseMoved') {
              press(
                'agent',
                type === 'mousePressed' ? 'mouseDown' : 'mouseUp',
                x!,
                y!,
              );
            }
          }
          if (method === 'Input.dispatchKeyEvent') {
            pressKey('Escape');
          }
          if (method === meanwhile.on) {
            meanwhile.run();
          }
          return answers[method] ?? {};
        },
      },
    });
    const cards: BrowserPicture[] = [];
    main.webContents.send.mockImplementation(
      (channel: string, picture: BrowserPicture) => {
        if (channel === IPC.onBrowserPicture) {
          cards.push(picture);
          service.answerPicture(picture.id, {
            refusal: null,
            number: cards.length,
          });
        }
      },
    );
    service.getTab('run-1', id)!.refs.set('e1', 41);
    await service.setPicking('run-1', id, true);
    const agent = (op: object) =>
      runBrowserAgentRequest(service, {
        id: 'r1',
        runId: 'run-1',
        memberName: 'Dev',
        op: { tab: id, ...op },
        allowedHosts: null,
      });
    const picking = (): boolean =>
      service.state('run-1').tabs.find((tab) => tab.id === id)?.picked !== null;
    return {
      service,
      id,
      agent,
      picking,
      reached,
      cards,
      userClicks,
      pressKey,
      meanwhile,
    };
  };

  it('has its clicks reach the page and the user theirs picked, in the middle of its own too', async () => {
    const { agent, picking, reached, cards, userClicks, meanwhile } =
      await pickedIn();
    Object.assign(meanwhile, {
      on: 'Input.dispatchMouseEvent',
      run: userClicks,
    });

    expect(await agent({ kind: 'click', ref: 'e1' })).toMatchObject({
      ok: true,
    });

    expect(reached).toEqual(['agent mouseDown', 'agent mouseUp']);
    expect(picking()).toBe(true);
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    userClicks();
    await vi.waitFor(() => expect(cards).toHaveLength(2));
    expect(reached).toHaveLength(2);
  });

  it.each([
    { kind: 'snapshot', interactive: true, text: false },
    { kind: 'screenshot', fullPage: false, view: false },
    { kind: 'console' },
    { kind: 'width', width: 'phone' },
  ])('leaves it on through a $kind', async (op) => {
    const { agent, picking, reached, cards, userClicks } = await pickedIn();

    expect(await agent(op)).toMatchObject({ ok: true });

    expect(picking()).toBe(true);
    userClicks();
    await vi.waitFor(() => expect(cards).toHaveLength(1));
    expect(reached).toEqual([]);
  });

  it('leaves it on through an Escape of its own, and the user ends it with theirs', async () => {
    const { agent, picking, pressKey } = await pickedIn();

    expect(await agent({ kind: 'press', key: 'Escape' })).toMatchObject({
      ok: true,
    });
    expect(picking()).toBe(true);

    pressKey('Escape');
    expect(picking()).toBe(false);
  });

  it('is refused the closing of that tab alone, until the user is done', async () => {
    const { service, id, agent, picking } = await pickedIn();
    const other = await service.openTab('run-1', 'https://b.test/', {
      openedBy: 'Dev',
    });

    expect(await agent({ kind: 'close', tab: other })).toMatchObject({
      ok: true,
    });
    expect(await agent({ kind: 'close' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('The user is selecting an element'),
    });
    expect(picking()).toBe(true);

    await service.setPicking('run-1', id, false);
    expect(await agent({ kind: 'close' })).toMatchObject({ ok: true });
  });

  it('keeps the page in front when it opens another, with the keyboard in the message field', async () => {
    const { service, id } = await pickedIn();

    await service.openTab('run-1', 'https://b.test/', { openedBy: 'Dev' });

    expect(service.activeTabId('run-1')).toBe(id);
  });
});

describe('BrowserService', () => {
  it('resizes a background tab with the pane from its first measure on, so its page matches the area the user would see it in', async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://a.test/', { openedBy: 'Dev' });
    await service.openTab('run-1', 'https://b.test/', { openedBy: 'Dev' });
    const background = h.views[0] as FakeView;

    service.setBounds('run-1', DOCKED, asWindow(main));
    expect(background.setBounds).toHaveBeenLastCalledWith(DOCKED);

    const narrower = { ...DOCKED, x: DOCKED.x + 16, width: DOCKED.width - 16 };
    service.setBounds('run-1', narrower, asWindow(main));

    expect(main.contentView.addChildView).not.toHaveBeenCalledWith(background);
    expect(background.setBounds).toHaveBeenLastCalledWith(narrower);
  });

  it("sizes a background tab by the pop-out's pane while the chat is popped out", async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://a.test/', { openedBy: null });
    await service.openTab('run-1', 'https://b.test/', { openedBy: null });
    service.setBounds('run-1', DOCKED, asWindow(main));
    service.popOut('run-1', 'Fix the build');
    const popout = h.windows[1] as FakeWindow;

    service.setBounds('run-1', WINDOWED, asWindow(popout));
    const narrower = { ...WINDOWED, width: WINDOWED.width - 16 };
    service.setBounds('run-1', narrower, asWindow(popout));
    service.setBounds('run-1', { ...DOCKED, width: 250 }, asWindow(main));

    expect((h.views[0] as FakeView).setBounds).toHaveBeenLastCalledWith(
      narrower,
    );
  });

  it.each([
    [
      'hidden',
      'hide',
      'show',
      (win: FakeWindow, painting: boolean) => (win.visible = painting),
    ],
    [
      'minimized',
      'minimize',
      'restore',
      (win: FakeWindow, painting: boolean) => (win.minimized = !painting),
    ],
  ])(
    'takes an agent-driven tab off its window when the window is %s mid-operation, and back when it returns',
    async (_state, leaveEvent, returnEvent, paint) => {
      const { service, main } = makeService();
      await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
      service.setBounds('run-1', DOCKED, asWindow(main));
      const view = h.views[0] as FakeView;
      const tab = service.getTab('run-1', 't1');
      service.attachAgentOp(
        tab as NonNullable<typeof tab>,
        new AgentOp({ memberName: 'Dev', allowedHosts: null }),
      );

      paint(main, false);
      main.emit(leaveEvent);
      expect(main.contentView.removeChildView).toHaveBeenLastCalledWith(view);

      main.contentView.addChildView.mockClear();
      paint(main, true);
      main.emit(returnEvent);
      expect(main.contentView.addChildView).toHaveBeenCalledWith(view);
    },
  );

  it('hosts a page popup as a tab holding the contents Electron made for it, so the page keeps its window', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const opener = h.views[0] as FakeView;
    const guest = newContents();

    const outcome = opener.webContents.windowOpenHandler?.({
      url: 'https://accounts.test/signin',
    });
    const hosted = outcome?.createWindow?.({ webContents: guest });

    expect(outcome?.action).toBe('allow');
    expect(outcome?.outlivesOpener).toBe(true);
    expect(hosted).toBe(guest);
    expect(h.views).toHaveLength(2);
    expect(h.views[1]?.webContents).toBe(guest);
    expect(guest.loadURL).not.toHaveBeenCalled();
    expect(service.state('run-1').tabs.map((tab) => tab.id)).toEqual([
      't1',
      't2',
    ]);
    expect(service.state('run-1').activeTabId).toBe('t2');
    expect(h.sessions.size).toBe(1);
  });

  it('loads a noopener popup in a new tab of the opener session, keeping a form post body', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const opener = h.views[0] as FakeView;
    const postBody = {
      data: [{ type: 'rawData', bytes: Buffer.from('who=probe') }],
      contentType: 'application/x-www-form-urlencoded',
    };

    const outcome = opener.webContents.windowOpenHandler?.({
      url: 'https://stand.test/echo',
      postBody,
    });
    const hosted = outcome?.createWindow?.({});

    expect(h.views).toHaveLength(2);
    const popup = h.views[1] as FakeView;
    expect(hosted).toBe(popup.webContents);
    expect(popup.options.webPreferences.partition).toBe(
      opener.options.webPreferences.partition,
    );
    expect(popup.webContents.loadURL).toHaveBeenCalledWith(
      'https://stand.test/echo',
      {
        postData: postBody.data,
        extraHeaders: 'Content-Type: application/x-www-form-urlencoded',
      },
    );
  });

  it('keeps the timers of every tab and popup running while it is off screen', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const opener = h.views[0] as FakeView;
    opener.webContents
      .windowOpenHandler?.({
        url: 'https://stand.test/noopener',
      })
      .createWindow?.({});
    const guest = openPopupFrom(opener.webContents, 'https://stand.test/next');

    expect(
      h.views.slice(0, 2).map((view) => view.options.webPreferences),
    ).toEqual([
      expect.objectContaining({ backgroundThrottling: false }),
      expect.objectContaining({ backgroundThrottling: false }),
    ]);
    expect(guest.setBackgroundThrottling).toHaveBeenCalledWith(false);
  });

  it('removes a popup tab once its page closes it, and tells the window', async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const guest = newContents();
    h.views[0]?.webContents
      .windowOpenHandler?.({ url: 'https://accounts.test/' })
      .createWindow?.({ webContents: guest });

    guest.emit('destroyed');

    await vi.waitFor(() =>
      expect(
        stateEvents(main)
          .at(-1)
          ?.state.tabs.map((tab) => tab.id),
      ).toEqual(['t1']),
    );
    expect(service.state('run-1').activeTabId).toBe('t1');
  });

  it('closes a tab once when closing it destroys its page, and makes the neighbour active', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://one.test/', { openedBy: null });
    await service.openTab('run-1', 'https://two.test/', { openedBy: null });
    service.selectTab('run-1', 't1');

    await service.closeTab('run-1', 't1');

    expect(service.state('run-1').tabs.map((tab) => tab.id)).toEqual(['t2']);
    expect(service.state('run-1').activeTabId).toBe('t2');
    expect(h.views[0]?.ownContents.close).toHaveBeenCalledTimes(1);
  });

  it('refuses a popup from a tab whose chat was already forgotten', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const handler = h.views[0]?.webContents.windowOpenHandler;
    await service.forgetRun('run-1');

    const outcome = handler?.({ url: 'https://accounts.test/' });

    expect(outcome).toEqual({ action: 'deny' });
    expect(service.listTabs('run-1')).toEqual([]);
  });

  it('refuses a popup to a scheme other than http(s)', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });

    const outcome = h.views[0]?.webContents.windowOpenHandler?.({
      url: 'file:///etc/passwd',
    });

    expect(outcome).toEqual({ action: 'deny' });
    expect(h.views).toHaveLength(1);
  });

  it('refuses a popup the running agent operation does not permit, and names the member on one it does', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const tab = service.getTab('run-1', 't1');
    service.attachAgentOp(
      tab as NonNullable<typeof tab>,
      new AgentOp({ memberName: 'Dev', allowedHosts: ['stand.test'] }),
    );
    const handler = h.views[0]?.webContents.windowOpenHandler;

    expect(handler?.({ url: 'https://evil.test/' })).toEqual({
      action: 'deny',
    });
    handler?.({ url: 'https://stand.test/next' }).createWindow?.({});

    expect(service.getTab('run-1', 't2')?.openedBy).toBe('Dev');
  });

  it.each(['', 'about:blank', 'about:blank#waiting'])(
    'hosts the blank window a page opens (%j) as a tab keeping the contents Electron made, so the page can send it on',
    async (url) => {
      const { service } = makeService();
      await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
      const guest = newContents();

      const outcome = h.views[0]?.webContents.windowOpenHandler?.({ url });
      const hosted = outcome?.createWindow?.({ webContents: guest });

      expect(outcome?.action).toBe('allow');
      expect(hosted).toBe(guest);
      expect(h.views[1]?.webContents).toBe(guest);
      expect(guest.loadURL).not.toHaveBeenCalled();
      expect(service.state('run-1').activeTabId).toBe('t2');
    },
  );

  it('loads nothing into a blank noopener popup and records no address for it', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });

    h.views[0]?.webContents
      .windowOpenHandler?.({ url: 'about:blank' })
      .createWindow?.({});

    expect(h.views[1]?.webContents.loadURL).not.toHaveBeenCalled();
    expect(service.state('run-1').recent).toEqual(['https://stand.test/']);
  });

  it('holds a blank popup the user opened to the hosts an agent operation on its opener approves, until its first page', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const guest = openPopupFrom(h.views[0]?.webContents, 'about:blank');
    const tab = service.getTab('run-1', 't1');
    const op = new AgentOp({ memberName: 'Dev', allowedHosts: ['stand.test'] });
    service.attachAgentOp(tab as NonNullable<typeof tab>, op);
    const navigate = (url: string): boolean =>
      cancels(guest, 'will-navigate', url);

    expect(navigate('https://evil.test/')).toBe(true);
    expect(op.blockedHost).toBe('evil.test');
    expect(navigate('https://stand.test/signin')).toBe(false);

    guest.emit('did-navigate', {}, 'https://stand.test/signin', 200, 'OK');

    expect(navigate('https://evil.test/')).toBe(false);
  });

  it('holds what a blank popup opens to the hosts the running agent operation approves', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const tab = service.getTab('run-1', 't1');
    const op = new AgentOp({ memberName: 'Dev', allowedHosts: ['stand.test'] });
    service.attachAgentOp(tab as NonNullable<typeof tab>, op);
    const popup = openPopupFrom(h.views[0]?.webContents, '');

    expect(popup.windowOpenHandler?.({ url: 'https://evil.test/' })).toEqual({
      action: 'deny',
    });
    expect(op.blockedHost).toBe('evil.test');

    const nested = openPopupFrom(popup, 'about:blank');

    expect(service.getTab('run-1', 't3')?.openedBy).toBe('Dev');
    expect(cancels(nested, 'will-navigate', 'https://evil.test/')).toBe(true);
    expect(cancels(nested, 'will-navigate', 'https://stand.test/')).toBe(false);
  });

  describe('a popup opened with an address', () => {
    const openStand = async (): Promise<{
      service: BrowserService;
      page: FakeContents;
      drive: () => AgentOp;
    }> => {
      const { service } = makeService();
      await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
      const tab = service.getTab('run-1', 't1') as BrowserTab;
      return {
        service,
        page: h.views[0]?.webContents as FakeContents,
        drive: () => {
          const op = new AgentOp({
            memberName: 'Dev',
            allowedHosts: ['stand.test'],
          });
          service.attachAgentOp(tab, op);
          return op;
        },
      };
    };
    const load = (contents: FakeContents, url: string): void => {
      contents.emit('did-navigate', {}, url, 200, 'OK');
    };

    it.each(['will-redirect', 'will-navigate'] as const)(
      'cancels its %s to a host the operation that opened it does not approve',
      async (navigation) => {
        const { page, drive } = await openStand();
        const op = drive();
        const popup = openPopupFrom(page, 'https://stand.test/signin');

        expect(cancels(popup, navigation, 'https://stand.test/in')).toBe(false);
        expect(cancels(popup, navigation, 'https://evil.test/')).toBe(true);
        expect(op.blockedHost).toBe('evil.test');
      },
    );

    it('stays held to a later operation on its opener once it has loaded, and is free between them', async () => {
      const { page, drive } = await openStand();
      const first = drive();
      const popup = openPopupFrom(page, 'https://stand.test/signin');
      load(popup, 'https://stand.test/signin');
      first.end();

      expect(cancels(popup, 'will-navigate', 'https://evil.test/')).toBe(false);

      drive();

      expect(cancels(popup, 'will-navigate', 'https://evil.test/')).toBe(true);
    });

    it('leaves the user’s own popup alone while an agent drives its opener, unless the opener is what sends it on', async () => {
      const { page, drive } = await openStand();
      const popup = openPopupFrom(page, 'https://stand.test/signin');

      expect(cancels(popup, 'will-redirect', 'https://idp.test/')).toBe(false);
      load(popup, 'https://idp.test/');
      const op = drive();

      expect(cancels(popup, 'will-navigate', 'https://next.test/', popup)).toBe(
        false,
      );
      expect(cancels(popup, 'will-navigate', 'https://evil.test/', page)).toBe(
        true,
      );
      expect(op.blockedHost).toBe('evil.test');
    });

    it('is the user’s once they type an address into it', async () => {
      const { service, page, drive } = await openStand();
      drive();
      const popup = openPopupFrom(page, 'https://stand.test/signin');

      service.navigate('run-1', 't2', 'https://idp.test/');

      expect(cancels(popup, 'will-redirect', 'https://next.test/')).toBe(false);
    });
  });

  it('moves the view into the pop-out over its own pane, without loadURL', async () => {
    const { service, main, createPopout } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    service.setBounds('run-1', DOCKED, asWindow(main));
    const view = h.views[0] as FakeView;
    expect(main.contentView.addChildView).toHaveBeenCalledWith(view);

    service.popOut('run-1', 'Fix the build');
    const popout = h.windows[1] as FakeWindow;

    expect(createPopout).toHaveBeenCalledWith('run-1', 'Fix the build');
    expect(main.contentView.removeChildView).toHaveBeenCalledWith(view);
    expect(popout.contentView.addChildView).not.toHaveBeenCalled();
    expect(service.state('run-1').poppedOut).toBe(true);

    service.setBounds('run-1', WINDOWED, asWindow(popout));

    expect(popout.contentView.addChildView).toHaveBeenCalledWith(view);
    expect(view.setBounds).toHaveBeenLastCalledWith(WINDOWED);
    expect(view.webContents.loadURL).toHaveBeenCalledTimes(1);
  });

  it('docks back once the docked pane measures again after the pop-out closes', async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    await service.openTab('run-1', 'https://other.test/', { openedBy: null });
    service.setBounds('run-1', DOCKED, asWindow(main));
    service.popOut('run-1', 'Fix the build');
    service.setBounds('run-1', null, asWindow(main));
    const popout = h.windows[1] as FakeWindow;
    service.setBounds('run-1', WINDOWED, asWindow(popout));
    service.selectTab('run-1', 't1');
    const first = h.views[0] as FakeView;

    popout.emit('close');

    expect(service.state('run-1')).toMatchObject({
      poppedOut: false,
      activeTabId: 't1',
    });
    expect(popout.contentView.removeChildView).toHaveBeenLastCalledWith(first);
    main.contentView.addChildView.mockClear();

    service.setBounds('run-1', DOCKED, asWindow(main));

    expect(main.contentView.addChildView).toHaveBeenCalledExactlyOnceWith(
      first,
    );
    expect(first.setBounds).toHaveBeenLastCalledWith(DOCKED);
    expect(service.state('run-1').tabs.map((tab) => tab.id)).toEqual([
      't1',
      't2',
    ]);
  });

  it('docks back when the pop-out window goes away without a close event', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    service.popOut('run-1', 'Fix the build');
    const popout = h.windows[1] as FakeWindow;

    popout.emit('closed');

    expect(service.state('run-1').poppedOut).toBe(false);
  });

  it.each([
    ['the Dock back press', (service: BrowserService) => service.dock('run-1')],
    [
      'closing the window',
      (_service: BrowserService, popout: FakeWindow) => popout.emit('close'),
    ],
  ])(
    'marks exactly one state event as docked back on %s',
    async (_, dockBy) => {
      const { service, main } = makeService();
      await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
      service.popOut('run-1', 'Fix the build');
      const popout = h.windows[1] as FakeWindow;
      expect(stateEvents(main).some((event) => event.dockedBack)).toBe(false);
      main.webContents.send.mockClear();

      dockBy(service, popout);

      const docked = stateEvents(main).filter((event) => event.dockedBack);
      expect(docked).toHaveLength(1);
      expect(docked[0]?.state).toMatchObject({
        runId: 'run-1',
        poppedOut: false,
      });
    },
  );

  it('sends state to the pop-out window as well as the main window', async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    service.popOut('run-1', 'Fix the build');
    const popout = h.windows[1] as FakeWindow;
    main.webContents.send.mockClear();
    popout.webContents.send.mockClear();

    await service.openTab('run-1', 'https://other.test/', { openedBy: null });

    expect(stateEvents(popout).length).toBeGreaterThan(0);
    expect(stateEvents(main).length).toBe(stateEvents(popout).length);
  });

  it('opens a tab under the name and colour it was given', async () => {
    const { service } = makeService();
    await service.openTab('run-1', null, {
      openedBy: 'Agent',
      name: 'Staging login',
      color: 'teal',
    });

    expect(service.state('run-1').tabs[0]).toMatchObject({
      name: 'Staging login',
      color: 'teal',
    });
  });

  it("keeps the user's name and colour from an agent, field by field", async () => {
    const { service } = makeService();
    await service.openTab('run-1', null, { openedBy: 'Agent', name: 'Login' });

    service.labelTab('run-1', 't1', { name: '  Admin view ' }, 'user');
    const kept = service.labelTab(
      'run-1',
      't1',
      { name: 'Login again', color: 'green' },
      'agent',
    );

    expect(kept).toEqual(['name']);
    expect(service.state('run-1').tabs[0]).toMatchObject({
      name: 'Admin view',
      color: 'green',
    });

    service.labelTab('run-1', 't1', { color: null }, 'user');
    expect(service.labelTab('run-1', 't1', { color: 'red' }, 'agent')).toEqual([
      'color',
    ]);
    expect(service.state('run-1').tabs[0]?.color).toBeNull();
  });

  it("clears the user's empty rename back to the page title and still keeps it from agents", async () => {
    const { service } = makeService();
    await service.openTab('run-1', null, { openedBy: 'Agent', name: 'Login' });

    service.labelTab('run-1', 't1', { name: '   ' }, 'user');
    service.labelTab('run-1', 't1', { name: 'Login' }, 'agent');

    expect(service.state('run-1').tabs[0]?.name).toBeNull();
  });

  it('opens each own-cookie tab on an in-memory session of its own', async () => {
    const { service } = makeService();
    await service.openTab('run-1', null, { openedBy: 'Agent' });
    await service.openTab('run-1', null, {
      openedBy: 'Agent',
      ownCookiesLabel: 'anna',
    });
    await service.openTab('run-1', null, {
      openedBy: 'Agent',
      ownCookiesLabel: 'boris',
    });

    const partitions = h.views.map(
      (view) => view.options.webPreferences.partition,
    );
    expect(partitions[0]).toBe('persist:geniro-browser-run-1');
    expect(partitions[1]).toMatch(/^geniro-browser-own-/);
    expect(partitions[2]).toMatch(/^geniro-browser-own-/);
    expect(partitions[1]).not.toBe(partitions[2]);
    expect(
      service.state('run-1').tabs.map((tab) => tab.ownCookiesLabel),
    ).toEqual([null, 'anna', 'boris']);
  });

  it("puts an own-cookie tab's cookies in before its first load", async () => {
    const { service } = makeService();
    const order: string[] = [];
    await service.openTab('run-1', 'https://stand.test/', {
      openedBy: 'Agent',
      ownCookiesLabel: 'anna',
      beforeLoad: () => {
        order.push(
          `cookies, loads so far: ${h.views[0]?.webContents.loadURL.mock.calls.length}`,
        );
        return Promise.resolve();
      },
    });

    expect(order).toEqual(['cookies, loads so far: 0']);
    expect(h.views[0]?.webContents.loadURL).toHaveBeenCalledWith(
      'https://stand.test/',
    );
  });

  it('closes the tab and loads nothing when its cookies cannot be put in', async () => {
    const { service } = makeService();

    await expect(
      service.openTab('run-1', 'https://stand.test/', {
        openedBy: 'Agent',
        ownCookiesLabel: 'anna',
        beforeLoad: () => Promise.reject(new Error('bad cookie')),
      }),
    ).rejects.toThrow('bad cookie');

    expect(h.views[0]?.ownContents.loadURL).not.toHaveBeenCalled();
    expect(service.state('run-1').tabs).toEqual([]);
  });

  it('opens no view for a chat forgotten while its tab was being made', async () => {
    const waiting: (() => void)[] = [];
    const release = (): void => waiting.splice(0).forEach((done) => done());
    h.configure.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          waiting.push(resolve);
        }),
    );
    const { service } = makeService();
    const opened = service.openTab('run-1', 'https://stand.test/', {
      openedBy: 'Agent',
    });
    await vi.waitFor(() => expect(h.configure).toHaveBeenCalledTimes(1));

    const forgotten = service.forgetRun('run-1');
    await vi.waitFor(() => expect(h.configure).toHaveBeenCalledTimes(2));
    release();
    await forgotten;

    await expect(opened).rejects.toThrow('closed');
    expect(h.views).toHaveLength(0);
  });

  it('never reuses a tab id of another launch, whatever the clock says', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
    try {
      const launch = async (): Promise<string[]> => {
        const { service } = makeService({ tabPrefix: undefined });
        return Promise.all(
          Array.from({ length: 3 }, () =>
            service.openTab('run-1', 'https://a.test/', { openedBy: null }),
          ),
        );
      };

      const ids = [...(await launch()), ...(await launch())];

      expect(new Set(ids).size).toBe(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a window for a chat that has no tab yet', () => {
    const { service, createPopout } = makeService();

    service.popOut('run-1', 'Fix the build');

    expect(createPopout).toHaveBeenCalledWith('run-1', 'Fix the build');
    expect(service.state('run-1').poppedOut).toBe(true);
  });

  it('drops a sign-in prompt once the tab is sent to another page', async () => {
    const { service } = makeService();
    const id = await service.openTab('run-1', 'https://staging.test/', {
      openedBy: null,
    });
    const contents = (h.views[0] as FakeView).webContents;
    const answer = vi.fn();
    contents.emit(
      'login',
      { preventDefault: vi.fn() },
      {},
      { host: 'staging.test', realm: 'Staging' },
      answer,
    );
    contents.emit('did-start-navigation', {
      isMainFrame: true,
      isSameDocument: true,
    });
    expect(service.getTab('run-1', id)?.authRequest).not.toBeNull();

    contents.emit('did-start-navigation', {
      isMainFrame: true,
      isSameDocument: false,
    });

    expect(answer).toHaveBeenCalledWith();
    expect(service.getTab('run-1', id)?.authRequest).toBeNull();
  });

  it('says the tab was closed when it goes away under an agent operation', async () => {
    const { service } = makeService();
    const id = await service.openTab('run-1', 'https://a.test/', {
      openedBy: null,
    });
    const contents = (h.views[0] as FakeView).webContents;
    const unanswered = new Promise<never>(vi.fn());
    Object.assign(contents, {
      isDevToolsOpened: () => false,
      mainFrame: { url: contents.url, origin: 'https://a.test' },
      debugger: {
        isAttached: () => true,
        attach: () => undefined,
        on: () => undefined,
        sendCommand: () => unanswered,
      },
    });
    const answer = runBrowserAgentRequest(service, {
      id: 'r1',
      runId: 'run-1',
      memberName: 'Dev',
      op: { kind: 'snapshot', tab: id, interactive: true, text: false },
      allowedHosts: null,
    });
    await vi.waitFor(() =>
      expect(service.getTab('run-1', id)?.op).not.toBeNull(),
    );

    await service.closeTab('run-1', id);

    await expect(answer).resolves.toEqual({
      id: 'r1',
      ok: false,
      error: TAB_CLOSED_SENTENCE,
    });
  });

  it('hands only a web address to the system browser', async () => {
    const { shell } = await import('electron');
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents;

    await service.tabAction('run-1', 't1', 'openExternal');
    contents.url = 'file:///etc/passwd';
    await service.tabAction('run-1', 't1', 'openExternal');

    expect(shell.openExternal).toHaveBeenCalledTimes(1);
    expect(shell.openExternal).toHaveBeenCalledWith('https://stand.test/');
  });

  it('refuses a sign-in prompt during an agent operation and parks it for the user otherwise', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents;
    const tab = service.getTab('run-1', 't1')!;
    const auth = { host: 'stand.test', realm: 'stand' };

    const op = new AgentOp({ memberName: 'Agent', allowedHosts: null });
    service.attachAgentOp(tab, op);
    const agentCallback = vi.fn();
    contents.emit(
      'login',
      { preventDefault: vi.fn() },
      {},
      auth,
      agentCallback,
    );
    op.end();

    expect(agentCallback).toHaveBeenCalledWith();
    expect(op.authBlocked).toBe(true);
    expect(service.state('run-1').tabs[0]?.authRequest).toBeNull();

    const userCallback = vi.fn();
    contents.emit('login', { preventDefault: vi.fn() }, {}, auth, userCallback);

    expect(userCallback).not.toHaveBeenCalled();
    expect(service.state('run-1').tabs[0]?.authRequest).toEqual(auth);
  });

  it('leaves a sign-in prompt and a popup to the user while an operation only watches the tab', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents;
    const op = new AgentOp({
      memberName: 'Agent',
      allowedHosts: ['stand.test'],
      observes: true,
    });
    service.attachAgentOp(service.getTab('run-1', 't1')!, op);
    const callback = vi.fn();
    const auth = { host: 'stand.test', realm: 'stand' };

    contents.emit('login', { preventDefault: vi.fn() }, {}, auth, callback);
    openPopupFrom(contents, 'https://idp.test/authorize');

    expect(callback).not.toHaveBeenCalled();
    expect(service.state('run-1').tabs[0]?.authRequest).toEqual(auth);
    expect(cancels(contents, 'will-navigate', 'https://idp.test/')).toBe(false);
    expect(service.getTab('run-1', 't2')?.openedBy).toBeNull();
    op.end();
  });

  it('keeps a popup held to the operation that opened it while another only watches it', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const page = h.views[0]?.webContents as FakeContents;
    const approved = { memberName: 'Dev', allowedHosts: ['stand.test'] };
    const driving = new AgentOp(approved);
    service.attachAgentOp(service.getTab('run-1', 't1')!, driving);
    const popup = openPopupFrom(page, 'https://stand.test/next');
    const watching = new AgentOp({ ...approved, observes: true });
    service.attachAgentOp(service.getTab('run-1', 't2')!, watching);

    expect(cancels(popup, 'will-redirect', 'https://evil.test/')).toBe(true);
    expect(popup.windowOpenHandler?.({ url: 'https://evil.test/' })).toEqual({
      action: 'deny',
    });
    expect(driving.blockedHost).toBe('evil.test');
    expect(watching.blockedHost).toBeNull();
  });

  it('holds a watched tab to the operation on the tab whose page sends it on', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const page = h.views[0]?.webContents as FakeContents;
    const popup = openPopupFrom(page, 'https://stand.test/next');
    const approved = { memberName: 'Dev', allowedHosts: ['stand.test'] };
    service.attachAgentOp(
      service.getTab('run-1', 't2')!,
      new AgentOp({ ...approved, observes: true }),
    );
    service.attachAgentOp(
      service.getTab('run-1', 't1')!,
      new AgentOp(approved),
    );

    expect(cancels(popup, 'will-navigate', 'https://evil.test/', page)).toBe(
      true,
    );
    expect(cancels(popup, 'will-navigate', 'https://evil.test/', popup)).toBe(
      false,
    );
  });

  it.each<[string, { observes?: boolean; waits?: boolean }, object, number]>([
    ['ends the load of an operation', {}, {}, 1],
    [
      'leaves the user’s load to a wait on text',
      { observes: true, waits: true },
      { initiator: {} },
      0,
    ],
    [
      'leaves a load from the address bar to a wait on an expression',
      { waits: true },
      { initiator: null },
      0,
    ],
    [
      'ends a load the page began under a wait on an expression',
      { waits: true },
      { initiator: {} },
      1,
    ],
    [
      'takes a page moving within itself for no load',
      { waits: true },
      { initiator: {}, isSameDocument: true },
      0,
    ],
  ])('Stop %s', async (_case, init, navigation, stops) => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents;
    const op = new AgentOp({ memberName: 'Dev', allowedHosts: null, ...init });
    service.attachAgentOp(service.getTab('run-1', 't1')!, op);
    contents.emit('did-start-navigation', {
      isMainFrame: true,
      isSameDocument: false,
      ...navigation,
    });

    service.stopAgent('run-1', 't1');

    expect(op.signal.aborted).toBe(true);
    expect(contents.stop).toHaveBeenCalledTimes(stops);
  });

  it.each<[string, ('page' | 'user' | 'done')[], number]>([
    [
      'leaves the user’s load alone once the page’s own is over',
      ['page', 'done', 'user'],
      0,
    ],
    [
      'leaves alone the user’s load that took the place of the page’s',
      ['page', 'user'],
      0,
    ],
    [
      'ends the page’s load that took the place of the user’s',
      ['user', 'page'],
      1,
    ],
    ['has nothing to end once the page’s load is over', ['page', 'done'], 0],
  ])('Stop of a wait %s', async (_case, steps, stops) => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents;
    const op = new AgentOp({
      memberName: 'Dev',
      allowedHosts: null,
      waits: true,
    });
    service.attachAgentOp(service.getTab('run-1', 't1')!, op);
    for (const step of steps) {
      if (step === 'done') {
        contents.emit('did-stop-loading');
      } else {
        contents.emit('did-start-navigation', {
          isMainFrame: true,
          isSameDocument: false,
          initiator: step === 'page' ? {} : null,
        });
      }
    }

    service.stopAgent('run-1', 't1');

    expect(contents.stop).toHaveBeenCalledTimes(stops);
  });

  it('forgets a run: closes tabs and clears its jar', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents;

    await service.forgetRun('run-1');

    expect(contents.close).toHaveBeenCalledTimes(1);
    expect(service.state('run-1').tabs).toEqual([]);
    expect(
      h.sessions.get('persist:geniro-browser-run-1')?.clearStorageData,
    ).toHaveBeenCalledTimes(1);
  });

  it('awaits configureBrowserSession before the first load', async () => {
    let release: () => void = () => undefined;
    h.configure.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { service } = makeService();

    const opened = service.openTab('run-1', 'https://stand.test/', {
      openedBy: null,
    });
    await vi.waitFor(() => expect(h.configure).toHaveBeenCalledTimes(1));
    expect(h.views).toHaveLength(0);

    release();
    await opened;

    expect(h.configure).toHaveBeenCalledWith(
      expect.objectContaining({ partition: 'persist:geniro-browser-run-1' }),
      4000,
      expect.any(Function),
    );
    expect(h.views[0]?.webContents.loadURL).toHaveBeenCalledWith(
      'https://stand.test/',
    );
  });

  it('cancels a redirect to an unapproved host only while an agent operation runs', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const tab = service.getTab('run-1', 't1');
    const contents = h.views[0]?.webContents as FakeContents;
    const redirect = (): { preventDefault: ReturnType<typeof vi.fn> } => {
      const event = {
        url: 'https://evil.test/',
        isMainFrame: true,
        preventDefault: vi.fn(),
      };
      contents.emit('will-redirect', event);
      return event;
    };

    expect(redirect().preventDefault).not.toHaveBeenCalled();

    const op = new AgentOp({ memberName: 'Dev', allowedHosts: ['stand.test'] });
    service.attachAgentOp(tab as NonNullable<typeof tab>, op);

    expect(redirect().preventDefault).toHaveBeenCalledTimes(1);
    expect(op.blockedHost).toBe('evil.test');
  });

  it('cancels a top-frame navigation to a scheme other than http(s)', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    const event = {
      url: 'file:///etc/passwd',
      isMainFrame: true,
      preventDefault: vi.fn(),
    };

    h.views[0]?.webContents.emit('will-navigate', event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('trusts a certificate error only for a host the user continued past', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://self-signed.test/', {
      openedBy: null,
    });
    const view = h.views[0] as FakeView;
    const onError = h.appListeners.get('certificate-error') as (
      ...args: unknown[]
    ) => void;
    const ask = (): ReturnType<typeof vi.fn> => {
      const callback = vi.fn();
      onError(
        { preventDefault: vi.fn() },
        view.webContents,
        'https://self-signed.test/',
        'net::ERR_CERT_AUTHORITY_INVALID',
        {},
        callback,
        true,
      );
      return callback;
    };

    expect(ask()).toHaveBeenCalledWith(false);
    expect(service.state('run-1').tabs[0]?.error?.certificate).toBe(true);

    service.continueInsecure('run-1', 't1');

    expect(ask()).toHaveBeenCalledWith(true);
  });

  it('keeps a page on show when only an image or a request of it meets a bad certificate, which stays refused', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'http://localhost:3000/', {
      openedBy: null,
    });
    const answer = vi.fn();

    h.appListeners.get('certificate-error')?.(
      { preventDefault: vi.fn() },
      h.views[0]?.webContents,
      'https://localhost:8443/api/me',
      'net::ERR_CERT_AUTHORITY_INVALID',
      {},
      answer,
      false,
    );

    expect(answer).toHaveBeenCalledWith(false);
    expect(service.state('run-1').tabs[0]?.error).toBeNull();
  });

  it.each([
    [
      'getaddrinfo ENOTFOUND no-such.test',
      'getaddrinfo ENOTFOUND no-such.test',
    ],
    [null, 'ERR_TUNNEL_CONNECTION_FAILED'],
  ])(
    'names the cause of an https page that did not load when the proxy knows %s',
    async (known, shown) => {
      const tunnelFailure = vi.fn(() => known);
      const { service } = makeService({ tunnelFailure });
      await service.openTab('run-1', 'https://no-such.test/', {
        openedBy: null,
      });

      h.views[0]?.webContents.emit(
        'did-fail-load',
        {},
        -111,
        'ERR_TUNNEL_CONNECTION_FAILED',
        'https://no-such.test/',
        true,
      );

      expect(tunnelFailure).toHaveBeenCalledWith('https://no-such.test/');
      expect(service.state('run-1').tabs[0]?.error).toMatchObject({
        description: shown,
        certificate: false,
      });
    },
  );

  it('places the page over the pane when the app is zoomed', async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://a.test/', { openedBy: null });
    main.webContents.zoom = 1.5;

    service.setBounds('run-1', DOCKED, asWindow(main));

    expect(h.views[0]?.setBounds).toHaveBeenLastCalledWith({
      x: 15,
      y: 30,
      width: 450,
      height: 300,
    });
  });

  it('keeps a page an agent works in drawing while nobody sees it, and hands it over once the user does', async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://a.test/', { openedBy: 'Dev' });
    const tab = service.getTab('run-1', 't1') as BrowserTab;
    const view = h.views[0];
    const op = new AgentOp({ memberName: 'Dev', allowedHosts: null });

    service.attachAgentOp(tab, op);

    const parking = h.parking[0];
    expect(parking?.options.show).toBe(false);
    expect(parking?.contentView.addChildView).toHaveBeenCalledWith(view);

    service.setBounds('run-1', DOCKED, asWindow(main));

    expect(parking?.contentView.removeChildView).toHaveBeenCalledWith(view);
    expect(main.contentView.addChildView).toHaveBeenLastCalledWith(view);
  });

  describe('while the user is in the browser', () => {
    const contentsOf = (win: FakeWindow): WebContents =>
      asWindow(win).webContents;

    it('keeps their tab on show when an agent opens another, until they turn elsewhere', async () => {
      const { service, main } = makeService();
      await service.openTab('run-1', 'https://mine.test/', { openedBy: null });
      service.setPaneInUse('run-1', contentsOf(main));

      await service.openTab('run-1', 'https://a.test/', { openedBy: 'Dev' });
      expect(service.activeTabId('run-1')).toBe('t1');

      service.setPaneInUse(null, contentsOf(main));
      await service.openTab('run-1', 'https://b.test/', { openedBy: 'Dev' });
      expect(service.activeTabId('run-1')).toBe('t3');
    });

    it('counts a page they took the keyboard to, never one an agent drives', async () => {
      const { service, main } = makeService();
      await service.openTab('run-1', 'https://mine.test/', { openedBy: null });
      service.setBounds('run-1', DOCKED, asWindow(main));
      const tab = service.getTab('run-1', 't1') as BrowserTab;
      const page = h.views[0]?.webContents;

      const op = new AgentOp({ memberName: 'Dev', allowedHosts: null });
      service.attachAgentOp(tab, op);
      page?.emit('focus');
      expect(service.tabInUse(contentsOf(main))).toBeNull();

      op.end();
      page?.emit('focus');
      expect(service.tabInUse(contentsOf(main))).toBe(tab);
    });

    it('finds the tab a Reload is for, from the page and from the pane around it', async () => {
      const { service, main } = makeService();
      await service.openTab('run-1', 'https://mine.test/', { openedBy: null });
      const tab = service.getTab('run-1', 't1') as BrowserTab;

      expect(service.tabInUse(contentsOf(main))).toBeNull();
      expect(service.tabInUse(tab.view.webContents)).toBe(tab);

      service.setPaneInUse('run-1', contentsOf(main));
      expect(service.tabInUse(contentsOf(main))).toBe(tab);
    });

    it('gives a page no keyboard once they left before it was on show', async () => {
      const { service, main } = makeService();
      await service.openTab('run-1', 'https://mine.test/', { openedBy: null });
      service.setPaneInUse('run-1', contentsOf(main));
      service.focusActiveTab('run-1');

      service.setPaneInUse(null, contentsOf(main));
      service.setBounds('run-1', DOCKED, asWindow(main));

      expect(h.views[0]?.webContents.focus).not.toHaveBeenCalled();
    });
  });

  it('reloads a tab and clears its error, from the toolbar and for an agent alike', async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://one.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents & {
      reload: ReturnType<typeof vi.fn>;
    };
    const tab = service.getTab('run-1', 't1') as NonNullable<
      ReturnType<BrowserService['getTab']>
    >;
    const fail = (): void => {
      contents.emit(
        'did-fail-load',
        {},
        -105,
        'NAME_NOT_RESOLVED',
        'https://one.test/',
        true,
      );
    };

    fail();
    main.webContents.send.mockClear();
    service.history('run-1', 't1', 'reload');
    const fromToolbar = stateEvents(main).at(-1)?.state.tabs[0]?.error;
    fail();
    main.webContents.send.mockClear();
    service.reload(tab);
    const forAgent = stateEvents(main).at(-1)?.state.tabs[0]?.error;

    expect(contents.reload).toHaveBeenCalledTimes(2);
    expect(fromToolbar).toBeNull();
    expect(forAgent).toBeNull();
  });

  it('shows why a plain-http page the egress proxy could not reach did not load', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'http://127.0.0.1:59999/', {
      openedBy: null,
    });
    const contents = h.views[0]?.webContents as FakeContents;

    contents.emit(
      'did-navigate',
      {},
      'http://127.0.0.1:59999/',
      502,
      `${PROXY_CONNECT_FAILED}connect ECONNREFUSED 127.0.0.1:59999`,
    );
    contents.emit('did-finish-load', {});
    contents.emit('did-stop-loading', {});

    expect(service.state('run-1').tabs[0]?.error).toEqual({
      code: 502,
      description: 'connect ECONNREFUSED 127.0.0.1:59999',
      url: 'http://127.0.0.1:59999/',
      certificate: false,
    });
  });

  it.each([
    [502, 'Bad Gateway'],
    [500, 'Internal Server Error'],
    [404, 'Not Found'],
  ])("shows a site's own %i page as a page", async (status, reason) => {
    const { service } = makeService();
    await service.openTab('run-1', 'http://dev.test/', { openedBy: null });
    const contents = h.views[0]?.webContents as FakeContents;

    contents.emit('did-navigate', {}, 'http://dev.test/', status, reason);
    contents.emit('did-finish-load', {});

    expect(service.state('run-1').tabs[0]?.error).toBeNull();
  });

  it("keeps a failed load's error after Chromium's error page finishes loading", async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://127.0.0.1:59999/', {
      openedBy: null,
    });
    const contents = h.views[0]?.webContents as FakeContents;

    contents.emit(
      'did-fail-load',
      {},
      -111,
      'ERR_TUNNEL_CONNECTION_FAILED',
      'https://127.0.0.1:59999/',
      true,
    );
    contents.emit('did-finish-load', {});
    contents.emit('did-stop-loading', {});
    const afterErrorPage = service.state('run-1').tabs[0]?.error;
    contents.emit('did-navigate', {}, 'https://one.test/', 200, 'OK');

    expect(afterErrorPage).toEqual({
      code: -111,
      description: 'ERR_TUNNEL_CONNECTION_FAILED',
      url: 'https://127.0.0.1:59999/',
      certificate: false,
    });
    expect(service.state('run-1').tabs[0]?.error).toBeNull();
  });
});

describe('BrowserService page that asks to stay', () => {
  const LEAVE = 'Leave page';
  const STAY = 'Stay';

  const leaveAttempt = (
    contents: FakeContents,
  ): { preventDefault: ReturnType<typeof vi.fn> } => {
    const event = { preventDefault: vi.fn() };
    contents.emit('will-prevent-unload', event);
    return event;
  };

  const answer = (button: string): void => {
    h.showMessageBoxSync.mockImplementation((...args: unknown[]) => {
      const options = args.at(-1) as { buttons: string[] };
      const index = options.buttons.indexOf(button);
      if (index === -1) {
        throw new Error(`no ${button} button in ${options.buttons.join(', ')}`);
      }
      return index;
    });
  };

  const openDockedTab = async (): Promise<{
    service: BrowserService;
    main: FakeWindow;
    contents: FakeContents;
  }> => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'http://localhost:3020/', {
      openedBy: 'Peter Parker',
    });
    service.setBounds('run-1', DOCKED, asWindow(main));
    return { service, main, contents: h.views[0]?.webContents as FakeContents };
  };

  it('lets the page unload once the user chooses to leave, asking over its window', async () => {
    const { main, contents } = await openDockedTab();
    answer(LEAVE);

    const attempt = leaveAttempt(contents);

    expect(h.showMessageBoxSync).toHaveBeenCalledOnce();
    expect(h.showMessageBoxSync.mock.calls[0]?.[0]).toBe(main);
    expect(attempt.preventDefault).toHaveBeenCalledOnce();
  });

  it('keeps the page when the user chooses to stay', async () => {
    const { contents } = await openDockedTab();
    answer(STAY);

    const attempt = leaveAttempt(contents);

    expect(h.showMessageBoxSync).toHaveBeenCalledOnce();
    expect(attempt.preventDefault).not.toHaveBeenCalled();
  });

  it('stops asking while an agent operation drives the tab', async () => {
    const { service, contents } = await openDockedTab();
    answer(STAY);
    leaveAttempt(contents);
    expect(h.showMessageBoxSync).toHaveBeenCalledOnce();

    service.attachAgentOp(
      service.getTab('run-1', 't1') as NonNullable<
        ReturnType<BrowserService['getTab']>
      >,
      new AgentOp({ memberName: 'Dev', allowedHosts: null }),
    );
    answer(LEAVE);

    const attempt = leaveAttempt(contents);

    expect(h.showMessageBoxSync).toHaveBeenCalledOnce();
    expect(attempt.preventDefault).not.toHaveBeenCalled();
  });

  const driveWithAgent = (
    service: BrowserService,
    leavesGuardedPage: boolean,
  ): AgentOp => {
    const op = new AgentOp({ memberName: 'Dev', allowedHosts: null });
    op.leavesGuardedPage = leavesGuardedPage;
    service.attachAgentOp(
      service.getTab('run-1', 't1') as NonNullable<
        ReturnType<BrowserService['getTab']>
      >,
      op,
    );
    return op;
  };

  it('lets the guard keep the page for an agent and tells its operation', async () => {
    const { service, contents } = await openDockedTab();
    const op = driveWithAgent(service, false);

    const attempt = leaveAttempt(contents);

    expect(attempt.preventDefault).not.toHaveBeenCalled();
    expect(op.unloadBlocked).toBe(true);
    expect(h.showMessageBoxSync).not.toHaveBeenCalled();
  });

  it('leaves the page for an agent operation that forces it, without asking', async () => {
    const { service, contents } = await openDockedTab();
    const op = driveWithAgent(service, true);

    const attempt = leaveAttempt(contents);

    expect(attempt.preventDefault).toHaveBeenCalledOnce();
    expect(op.unloadBlocked).toBe(false);
    expect(h.showMessageBoxSync).not.toHaveBeenCalled();
  });
});

describe('BrowserService tab context menu', () => {
  const rightClickOnField = {
    x: 40,
    y: 25,
    linkURL: '',
    pageURL: 'https://stand.test/',
    frame: { url: 'https://stand.test/' },
    mediaType: 'none',
    hasImageContents: false,
    isEditable: true,
    selectionText: '',
    editFlags: {
      canCut: true,
      canCopy: true,
      canPaste: true,
      canSelectAll: true,
    },
  };

  it("pastes into the tab's own page, never through a role", async () => {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    service.setBounds('run-1', DOCKED, asWindow(main));
    const contents = h.views[0]?.webContents as FakeContents;

    contents.emit('context-menu', {}, rightClickOnField);
    const template = h.menus[0]?.template ?? [];
    template.find((item) => item.label === 'Paste')?.click?.();

    expect(template.some((item) => item.role !== undefined)).toBe(false);
    expect(contents.paste).toHaveBeenCalledTimes(1);
  });

  it('shows no menu for a tab that is off screen', async () => {
    const { service } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });

    h.views[0]?.webContents.emit('context-menu', {}, rightClickOnField);

    expect(h.menus).toHaveLength(0);
  });
});

describe('BrowserService tab keyboard focus', () => {
  async function shownTab(): Promise<{
    service: BrowserService;
    main: FakeWindow;
    contents: FakeContents;
  }> {
    const { service, main } = makeService();
    await service.openTab('run-1', 'https://stand.test/', { openedBy: null });
    service.setBounds('run-1', DOCKED, asWindow(main));
    return { service, main, contents: h.views[0]?.webContents as FakeContents };
  }

  it('gives the page the keyboard back when its view returns after an overlay', async () => {
    const { service, main, contents } = await shownTab();
    contents.focused = true;

    service.setBounds('run-1', null, asWindow(main));
    contents.focused = false;
    service.setBounds('run-1', DOCKED, asWindow(main));

    expect(contents.focus).toHaveBeenCalledTimes(1);
  });

  it('never activates a window the user has left', async () => {
    const { service, main, contents } = await shownTab();
    contents.focused = true;

    service.setBounds('run-1', null, asWindow(main));
    contents.focused = false;
    main.focused = false;
    service.setBounds('run-1', DOCKED, asWindow(main));

    expect(contents.focus).not.toHaveBeenCalled();
  });

  it('focuses the page when the user clicks its still, even though the click landed in the renderer', async () => {
    const { service, main, contents } = await shownTab();
    service.setBounds('run-1', null, asWindow(main));
    main.webContents.focused = true;

    service.focusActiveTab('run-1');
    expect(contents.focus).not.toHaveBeenCalled();
    service.setBounds('run-1', DOCKED, asWindow(main));

    expect(contents.focus).toHaveBeenCalledTimes(1);
  });

  it('tells the window a key reached a page held aside, and no other key', async () => {
    const { service, main, contents } = await shownTab();
    const keyed = (): boolean[] =>
      stateEvents(main)
        .filter((event) => event.keyWhileAside === true)
        .map(() => true);

    contents.emit('before-input-event', {}, { type: 'keyDown' });
    expect(keyed()).toHaveLength(0);

    service.setBounds('run-1', { ...DOCKED, aside: true }, asWindow(main));
    contents.emit('before-input-event', {}, { type: 'keyUp' });
    expect(keyed()).toHaveLength(0);
    contents.emit('before-input-event', {}, { type: 'keyDown' });
    expect(keyed()).toHaveLength(1);

    service.setBounds('run-1', DOCKED, asWindow(main));
    contents.emit('before-input-event', {}, { type: 'keyDown' });
    expect(keyed()).toHaveLength(1);
  });
});

describe('resolveAddress', () => {
  it.each([
    ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['http://stand.test:3000', 'http://stand.test:3000'],
    ['localhost:3000', 'http://localhost:3000'],
    ['127.0.0.1:8080/health', 'http://127.0.0.1:8080/health'],
    ['pr-4.localhost', 'http://pr-4.localhost'],
    ['stand.local:5173', 'http://stand.local:5173'],
    ['example.com/docs', 'https://example.com/docs'],
    ['http://[::1]:5173/app', 'http://[::1]:5173/app'],
    ['[::1]:5173', 'http://[::1]:5173'],
    ['[fe80::1]:3000/a', 'http://[fe80::1]:3000/a'],
    ['[beef]', 'https://duckduckgo.com/?q=%5Bbeef%5D'],
    ['std::vector', 'https://duckduckgo.com/?q=std%3A%3Avector'],
    [
      'how to center a div',
      'https://duckduckgo.com/?q=how%20to%20center%20a%20div',
    ],
    [
      'file:///etc/passwd',
      'https://duckduckgo.com/?q=file%3A%2F%2F%2Fetc%2Fpasswd',
    ],
  ])('reads %s as %s', (typed, expected) => {
    expect(resolveAddress(typed)).toBe(expected);
  });
});
