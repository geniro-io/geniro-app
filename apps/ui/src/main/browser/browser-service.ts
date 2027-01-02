import { randomUUID } from 'node:crypto';

import {
  app,
  BaseWindow,
  BrowserWindow,
  clipboard,
  dialog,
  type HandlerDetails,
  type Session,
  session as electronSession,
  shell,
  type WebContents,
  webContents,
  WebContentsView,
  type WebFrameMain,
} from 'electron';

import { wholeBounds } from '../../shared/browser-bounds';
import {
  type BrowserAuthRequest,
  type BrowserBounds,
  type BrowserFindQuery,
  type BrowserFindState,
  type BrowserHistoryAction,
  type BrowserPageWidth,
  type BrowserPicture,
  type BrowserPictureAnswer,
  type BrowserRunState,
  type BrowserStateEvent,
  type BrowserTabAction,
  type BrowserTabError,
  type BrowserTabLabel,
  type BrowserTabState,
  IPC,
  type ProfileColor,
} from '../../shared/contracts';
import { installContextMenu } from '../context-menu';
import { raiseWindow } from '../headless';
import { type AgentOp } from './browser-agent-op';
import type {
  ArtifactPreviewPages,
  PluginPicture,
  PluginPictureInput,
  PreviewShot,
} from './browser-agent-wire';
import {
  type BrowserDownload,
  chatPartition,
  configureBrowserSession,
  ownCookiePartition,
} from './browser-sessions';
import {
  type BrowserTabStore,
  savedAddress,
  type SavedTab,
  type SavedTabs,
  savedTitle,
} from './browser-tab-store';
import { proxyConnectFailure } from './egress-proxy';
import { ElementPicker } from './element-picker';
import {
  drawFrame,
  holdPageViewport,
  type PageViewport,
  pageViewportOf,
} from './page-width';
import { isBlankUrl, isWebUrl, webHostOf } from './web-address';

const RECENT_LIMIT = 20;
const SEARCH_URL = 'https://duckduckgo.com/?q=';

/**
 * All but one pixel past the window's corner. A view taken off its window,
 * hidden, or moved wholly outside it loses its page's keyboard.
 */
const asideOf = (view: BrowserBounds, host: BrowserWindow): BrowserBounds => {
  const { width, height } = host.getContentBounds();
  return { ...view, x: width - 1, y: height - 1 };
};

/** The pane measures itself in CSS pixels, which the window's zoom scales. */
function inWindowPoints(
  bounds: BrowserBounds | null,
  host: BrowserWindow,
): BrowserBounds | null {
  if (bounds === null) {
    return null;
  }
  const zoom = host.webContents.getZoomFactor();
  return {
    ...bounds,
    x: bounds.x * zoom,
    y: bounds.y * zoom,
    width: bounds.width * zoom,
    height: bounds.height * zoom,
    ...(bounds.room === undefined
      ? {}
      : {
          room: {
            width: bounds.room.width * zoom,
            height: bounds.room.height * zoom,
          },
        }),
  };
}

/** How long a chat's tabs may change before they are written again. */
const SAVE_AFTER_MS = 500;
/** How long the main window gets to take a picture into a message. */
const PICTURE_ANSWER_MS = 15_000;
const NO_PICTURE = 'The page gave no picture. Try again once it has loaded.';

/** A phone page's rounded corners, as the pane's own frame for it has. */
const PHONE_PAGE_RADIUS = 8;

/** A hidden or minimized window paints none of its views, so an agent cannot capture a page in it. */
const paints = (win: BrowserWindow): boolean =>
  win.isVisible() && !win.isMinimized();

export interface BrowserTab {
  readonly id: string;
  readonly runId: string;
  readonly view: WebContentsView;
  readonly session: Session;
  readonly partition: string;
  readonly ownCookiesLabel: string | null;
  readonly openedBy: string | null;
  /** Element refs of the last snapshot, bound to backend DOM node ids. */
  readonly refs: Map<string, number>;
  op: AgentOp | null;
  /**
   * The tab whose page opened this one, whose agent operation guards it too:
   * for good when an agent caused the popup, until the first web page when a
   * blank one was the user's. Null once the user sends the tab somewhere.
   */
  openedFrom: BrowserTab | null;
  error: BrowserTabError | null;
  authRequest: BrowserAuthRequest | null;
  authCallback: ((username?: string, password?: string) => void) | null;
  loading: boolean;
  attachedTo: BrowserWindow | null;
  /** In the window nobody sees, where an operation on a tab that is not on show gets its frames. */
  parked: boolean;
  /** The width the page is held at; null follows the pane. */
  pageWidth: BrowserPageWidth | null;
  /** The window the page is told it is in while its width is held. */
  viewport: PageViewport | null;
  /** Brought back from an earlier launch and not loaded since: its address waits here. */
  asleep: { url: string; title: string } | null;
  /** The page the tab was last sent to, which it goes by until its contents hold one. */
  asked: { url: string; title: string } | null;
  picker: ElementPicker | null;
  /** The number the message gave the element picked last; 0 before the first. */
  picked: number;
  find: (BrowserFindState & { text: string; answered: boolean }) | null;
  /**
   * What to do with the keyboard the next time the view goes back on screen:
   * `kept` when the page had it as the view came off (it gets it back unless
   * the window's renderer took it meanwhile), `requested` when the user clicked
   * the still that stood in for the page.
   */
  focusOnAttach: 'kept' | 'requested' | null;
  name: string | null;
  color: ProfileColor | null;
  /** The user named or coloured the tab: an agent's label leaves that field alone. */
  userNamed: boolean;
  userColored: boolean;
}

/** Whether nothing was ever loaded there, not even a blank page: Chromium then answers no debugger command. */
const holdsNoPage = (contents: WebContents): boolean =>
  contents.getURL() === '';

/** The address and title of the page a tab is for, loaded or not. */
function pageOf(tab: BrowserTab): { url: string; title: string } {
  if (tab.asleep !== null) {
    return tab.asleep;
  }
  const contents = liveContentsOf(tab.view);
  if (contents === null) {
    return { url: '', title: '' };
  }
  return holdsNoPage(contents) && tab.asked !== null
    ? tab.asked
    : { url: contents.getURL(), title: contents.getTitle() };
}

/** The operation that acts on the tab itself, never one that only watches it. */
const drivingOp = (tab: BrowserTab): AgentOp | null =>
  tab.op?.observes === true ? null : tab.op;

export type BrowserTabLabelField = 'name' | 'color';

interface ChatBrowser {
  readonly runId: string;
  readonly tabs: Map<string, BrowserTab>;
  activeTabId: string | null;
  poppedOut: boolean;
  popout: BrowserWindow | null;
  bounds: BrowserBounds | null;
  popoutBounds: BrowserBounds | null;
  recent: string[];
  tabPrefix: string;
  counter: number;
  /** Hosts the user opened in this chat themselves; an agent may read them unasked. */
  userHosts: Set<string>;
}

/** The pane's box in whichever window the chat's browser is shown in. */
const paneBounds = (chat: ChatBrowser): BrowserBounds | null =>
  chat.poppedOut ? chat.popoutBounds : chat.bounds;

/** Chromium's ERR_TUNNEL_CONNECTION_FAILED: all it says of any https site the egress proxy could not reach. */
const TUNNEL_CONNECTION_FAILED = -111;

/** Chromium's ERR_ABORTED: a navigation cancelled before it committed, by a new one or a beforeunload guard. */
export const NAVIGATION_ABORTED = -3;

export interface BrowserServiceOptions {
  proxyPort: number;
  /** Why the egress proxy could not open a tunnel to an https address, when it knows. */
  tunnelFailure?: (url: string) => string | null;
  /** Resolves once the launch sweep of orphaned jars is done; no session is made before. */
  ready: Promise<void>;
  mainWindow: () => BrowserWindow | null;
  /** Makes the window a chat's browser moves into, loaded with that chat's browser pane. */
  createPopout: (runId: string, title: string) => BrowserWindow;
  log?: (message: string) => void;
  /** Whether a chat's jar folder is on disk from an earlier launch. */
  hasJarOnDisk?: (runId: string) => boolean;
  /** Where each chat's tabs are kept between launches; without it they end with this one. */
  tabStore?: BrowserTabStore;
  onDownload?: (download: BrowserDownload) => void;
  /** What every tab id starts with; its own in every chat of every launch when left out. */
  tabPrefix?: string;
  /** Draws a page `show_artifact` previews; absent where no window can be made. */
  previewArtifact?: (
    pages: ArtifactPreviewPages,
    signal: AbortSignal,
  ) => Promise<PreviewShot[]>;
  /** Pictures a plugin's page on its sample; absent where no window can be made. */
  picturePlugin?: (
    page: PluginPictureInput,
    signal: AbortSignal,
  ) => Promise<PluginPicture>;
}

export interface OpenTabOptions {
  /** The agent or member opening the tab; null for the user. */
  openedBy?: string | null;
  ownCookiesLabel?: string;
  agentOp?: AgentOp;
  /** Runs once the session is configured and before the first load. */
  beforeLoad?: (session: Session) => Promise<void>;
  name?: string;
  color?: ProfileColor;
}

interface TabSession {
  session: Session;
  partition: string;
}

interface NavigationEvent {
  url: string;
  isMainFrame?: boolean;
  initiator?: WebFrameMain | null;
  preventDefault(): void;
}

/** Electron passes a popup's own contents to `createWindow` in options its typings omit. */
function guestContentsOf(options: object): WebContents | undefined {
  return 'webContents' in options
    ? (options.webContents as WebContents | undefined)
    : undefined;
}

/** Electron drops a view's contents once they are destroyed, though its typings say otherwise. */
export function liveContentsOf(view: WebContentsView): WebContents | null {
  const contents = view.webContents as WebContents | undefined;
  return contents === undefined || contents.isDestroyed() ? null : contents;
}

const tabWebPreferences = (partition: string) => ({
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  partition,
  // Else a tab off screen for five minutes wakes its chained timers once a minute.
  backgroundThrottling: false,
});

function isLocalHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    /^127(\.\d{1,3}){3}$/.test(hostname)
  );
}

const IPV6_HOST = /^\[[\da-f.]*:[\da-f:.]*\]$/;

/** What the address bar's text means: an address as is, or words to search. */
export function resolveAddress(input: string): string | null {
  const typed = input.trim();
  if (typed === '') {
    return null;
  }
  const search = `${SEARCH_URL}${encodeURIComponent(typed)}`;
  if (/^https?:\/\//i.test(typed)) {
    return isWebUrl(typed) ? typed : search;
  }
  if (/\s/.test(typed)) {
    return search;
  }
  const authority = typed.split(/[/?#]/, 1)[0] ?? typed;
  const hostname = authority.replace(/:\d{0,5}$/, '').toLowerCase();
  let candidate: string | null = null;
  if (
    isLocalHost(hostname) ||
    IPV6_HOST.test(hostname) ||
    /^[^\s/:]+:\d{1,5}$/.test(authority)
  ) {
    candidate = `http://${typed}`;
  } else if (hostname.includes('.')) {
    candidate = `https://${typed}`;
  }
  return candidate !== null && isWebUrl(candidate) ? candidate : search;
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export class BrowserService {
  private readonly chats = new Map<string, ChatBrowser>();
  private readonly byContents = new WeakMap<object, BrowserTab>();
  private readonly insecureHosts = new WeakMap<Session, Set<string>>();
  private readonly watchedWindows = new WeakSet<BrowserWindow>();
  /** The chat whose browser the user touched last in a window, by the window's own contents. */
  private readonly panesInUse = new WeakMap<WebContents, string>();
  /** The chats whose tabs of an earlier launch were asked for, each once. */
  private readonly restored = new Map<string, Promise<void>>();
  private readonly saves = new Map<string, NodeJS.Timeout>();
  /** What each chat's file holds, so a page that only loads does not rewrite it. */
  private readonly saved = new Map<string, string>();
  /** The chats whose file could not be read: it may hold tabs, so this launch leaves it alone. */
  private readonly unreadable = new Set<string>();
  /** What waits for the main window's word on a picture, by the picture's id. */
  private readonly pictures = new Map<
    string,
    (answer: BrowserPictureAnswer) => void
  >();
  private writes: Promise<void> = Promise.resolve();
  private parking: BaseWindow | null = null;
  private closing = false;
  private readonly onCertificateError: (
    event: { preventDefault(): void },
    contents: object,
    url: string,
    error: string,
    certificate: unknown,
    callback: (allow: boolean) => void,
    isMainFrame: boolean,
  ) => void;

  constructor(private readonly options: BrowserServiceOptions) {
    this.onCertificateError = (
      event,
      contents,
      url,
      error,
      _cert,
      callback,
      isMainFrame,
    ) => {
      const tab = this.byContents.get(contents);
      if (tab === undefined) {
        return;
      }
      event.preventDefault();
      const host = hostOf(url);
      if (host !== null && this.insecureHosts.get(tab.session)?.has(host)) {
        callback(true);
        return;
      }
      callback(false);
      if (isMainFrame) {
        tab.error = { code: -200, description: error, url, certificate: true };
        this.emitRun(tab.runId);
      }
    };
    app.on('certificate-error', this.onCertificateError);
  }

  state(runId: string): BrowserRunState {
    const chat = this.chats.get(runId);
    if (chat === undefined) {
      return {
        runId,
        tabs: [],
        activeTabId: null,
        poppedOut: false,
        recent: [],
      };
    }
    return {
      runId,
      tabs: [...chat.tabs.values()].map((tab) => this.tabState(tab)),
      activeTabId: chat.activeTabId,
      poppedOut: chat.poppedOut,
      recent: [...chat.recent],
    };
  }

  getTab(runId: string, tabId: string): BrowserTab | undefined {
    return this.chats.get(runId)?.tabs.get(tabId);
  }

  listTabs(runId: string): BrowserTab[] {
    return [...(this.chats.get(runId)?.tabs.values() ?? [])];
  }

  activeTabId(runId: string): string | null {
    return this.chats.get(runId)?.activeTabId ?? null;
  }

  async chatSession(runId: string): Promise<Session> {
    await this.options.ready;
    return (await this.tabSession(runId, false)).session;
  }

  async openTab(
    runId: string,
    url: string | null,
    options: OpenTabOptions = {},
  ): Promise<string> {
    await this.restoreTabs(runId);
    const chat = this.chatOf(runId);
    const id = this.nextTabId(chat);
    await this.options.ready;
    const ownCookiesLabel = options.ownCookiesLabel ?? null;
    const { session: tabSession, partition } = await this.tabSession(
      runId,
      ownCookiesLabel !== null,
    );
    if (this.chats.get(runId) !== chat) {
      throw new Error('The chat was closed before its tab opened');
    }
    const tab = this.addTab(
      chat,
      id,
      new WebContentsView({ webPreferences: tabWebPreferences(partition) }),
      {
        session: tabSession,
        partition,
        ownCookiesLabel,
        openedBy: options.openedBy ?? null,
        name: options.name ?? null,
        color: options.color ?? null,
        agentOp: options.agentOp,
      },
    );
    try {
      await options.beforeLoad?.(tabSession);
    } catch (error) {
      await this.closeTab(runId, id);
      throw error;
    }
    if (url !== null && chat.tabs.has(id)) {
      this.loadUrl(tab, url);
    }
    return id;
  }

  private addTab(
    chat: ChatBrowser,
    id: string,
    view: WebContentsView,
    init: Pick<
      BrowserTab,
      | 'session'
      | 'partition'
      | 'ownCookiesLabel'
      | 'openedBy'
      | 'name'
      | 'color'
    > & { agentOp?: AgentOp; openedFrom?: BrowserTab },
  ): BrowserTab {
    const tab = this.makeTab(chat, id, view, init);
    if (
      chat.activeTabId === null ||
      init.openedBy === null ||
      !(this.isPaneInUse(chat) || this.isPicking(chat))
    ) {
      this.showTab(chat, id);
    }
    if (init.agentOp !== undefined) {
      this.attachAgentOp(tab, init.agentOp);
    }
    this.layout(chat);
    this.emitRun(chat.runId, init.openedBy !== null ? id : null);
    return tab;
  }

  private makeTab(
    chat: ChatBrowser,
    id: string,
    view: WebContentsView,
    init: Pick<
      BrowserTab,
      | 'session'
      | 'partition'
      | 'ownCookiesLabel'
      | 'openedBy'
      | 'name'
      | 'color'
    > & { openedFrom?: BrowserTab },
  ): BrowserTab {
    view.setBackgroundColor('#ffffff');
    const tab: BrowserTab = {
      id,
      runId: chat.runId,
      view,
      session: init.session,
      partition: init.partition,
      ownCookiesLabel: init.ownCookiesLabel,
      openedBy: init.openedBy,
      refs: new Map(),
      op: null,
      openedFrom: init.openedFrom ?? null,
      error: null,
      authRequest: null,
      authCallback: null,
      loading: false,
      attachedTo: null,
      parked: false,
      pageWidth: null,
      viewport: null,
      asleep: null,
      asked: null,
      picker: null,
      picked: 0,
      find: null,
      focusOnAttach: null,
      name: init.name,
      color: init.color,
      userNamed: false,
      userColored: false,
    };
    chat.tabs.set(id, tab);
    this.byContents.set(view.webContents, tab);
    this.watch(tab);
    return tab;
  }

  /** Puts another tab in front; picking an element ends with the tab it was in. */
  private showTab(chat: ChatBrowser, id: string | null): void {
    if (chat.activeTabId !== id) {
      const left = chat.tabs.get(chat.activeTabId ?? '');
      if (left !== undefined) {
        void this.stopPicking(left);
      }
      chat.activeTabId = id;
    }
  }

  /**
   * Brings back the tabs a chat had when Geniro last quit, once a launch and
   * before anything else of its browser. None loads here: a page goes to the
   * network when its tab is shown or an agent works in it.
   */
  restoreTabs(runId: string): Promise<void> {
    const store = this.options.tabStore;
    const before = this.restored.get(runId);
    if (before !== undefined || store === undefined) {
      return before ?? Promise.resolve();
    }
    const restoring = this.readSavedTabs(runId, store)
      .then((saved) => {
        if (saved !== null && this.restored.get(runId) === restoring) {
          this.bringBack(this.chatOf(runId), saved);
        }
      })
      .catch((error: unknown) => {
        this.unreadable.add(runId);
        this.options.log?.(
          `the browser tabs of a chat could not be read back: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
      });
    this.restored.set(runId, restoring);
    return restoring;
  }

  private async readSavedTabs(
    runId: string,
    store: BrowserTabStore,
  ): Promise<{ saved: SavedTabs; sessions: TabSession[] } | null> {
    await this.options.ready;
    const saved = await store.read(runId);
    if (saved === null) {
      return null;
    }
    const sessions = await Promise.all(
      saved.tabs.map(({ ownCookiesLabel }) =>
        this.tabSession(runId, ownCookiesLabel !== null),
      ),
    );
    return { saved, sessions };
  }

  private bringBack(
    chat: ChatBrowser,
    { saved, sessions }: { saved: SavedTabs; sessions: TabSession[] },
  ): void {
    saved.tabs.forEach((kept, index) => {
      const { session, partition } = sessions[index]!;
      const tab = this.makeTab(
        chat,
        kept.id,
        new WebContentsView({ webPreferences: tabWebPreferences(partition) }),
        {
          session,
          partition,
          ownCookiesLabel: kept.ownCookiesLabel,
          openedBy: kept.openedBy,
          name: kept.name,
          color: kept.color,
        },
      );
      tab.userNamed = kept.userNamed;
      tab.userColored = kept.userColored;
      tab.pageWidth = kept.pageWidth;
      tab.asleep = { url: kept.url, title: kept.title };
    });
    chat.activeTabId = chat.tabs.has(saved.activeTabId ?? '')
      ? saved.activeTabId
      : (saved.tabs.at(-1)?.id ?? null);
    this.saved.set(chat.runId, JSON.stringify(saved));
    this.layout(chat);
    this.emitRun(chat.runId);
  }

  /** Loads a tab brought back from an earlier launch. */
  wake(tab: BrowserTab): void {
    if (tab.asleep !== null) {
      this.loadUrl(tab, tab.asleep.url);
    }
  }

  private async tabSession(
    runId: string,
    ownCookies: boolean,
  ): Promise<TabSession> {
    const partition = ownCookies
      ? ownCookiePartition(randomUUID())
      : chatPartition(runId);
    const session = electronSession.fromPartition(partition);
    await configureBrowserSession(
      session,
      this.options.proxyPort,
      (download) => {
        this.forgetDownloadAddress(download.from);
        this.options.onDownload?.(download);
      },
    );
    return { session, partition };
  }

  /** A tab sent to a file has no page to come back to. */
  private forgetDownloadAddress(from: WebContents | undefined): void {
    const tab = from && this.byContents.get(from);
    if (tab !== undefined && tab.asked !== null) {
      tab.asked = null;
      this.emitRun(tab.runId);
    }
  }

  private savedTabsOf(chat: ChatBrowser): SavedTabs {
    const tabs = [...chat.tabs.values()].flatMap((tab): SavedTab[] => {
      const { url, title } = pageOf(tab);
      const address = savedAddress(tab.error?.url ?? url);
      return address === null
        ? []
        : [
            {
              id: tab.id,
              url: address,
              title: savedTitle(title),
              name: tab.name,
              color: tab.color,
              userNamed: tab.userNamed,
              userColored: tab.userColored,
              openedBy: tab.openedBy,
              ownCookiesLabel: tab.ownCookiesLabel,
              pageWidth: tab.pageWidth,
            },
          ];
    });
    return {
      activeTabId:
        tabs.find(({ id }) => id === chat.activeTabId)?.id ??
        tabs.at(-1)?.id ??
        null,
      tabs,
    };
  }

  private saveSoon(runId: string): void {
    if (
      this.options.tabStore === undefined ||
      this.closing ||
      this.saves.has(runId)
    ) {
      return;
    }
    const timer = setTimeout(() => {
      this.saves.delete(runId);
      const changed = this.unsavedTabs(runId);
      if (changed !== null) {
        void this.write((store) => store.write(runId, changed));
      }
    }, SAVE_AFTER_MS);
    timer.unref();
    this.saves.set(runId, timer);
  }

  /** The chat's tabs when its file holds others, and the file is from then on taken to hold them. */
  private unsavedTabs(runId: string): SavedTabs | null {
    const chat = this.chats.get(runId);
    if (chat === undefined || this.unreadable.has(runId)) {
      return null;
    }
    const tabs = this.savedTabsOf(chat);
    const text = JSON.stringify(tabs);
    const held = this.saved.get(runId);
    if (held === text || (held === undefined && tabs.tabs.length === 0)) {
      return null;
    }
    this.saved.set(runId, text);
    return tabs;
  }

  private write(
    work: (store: BrowserTabStore) => Promise<void>,
  ): Promise<void> {
    const store = this.options.tabStore;
    if (store === undefined) {
      return Promise.resolve();
    }
    this.writes = this.writes
      .then(() => work(store))
      .catch((error: unknown) => {
        this.options.log?.(
          `the browser tabs of a chat could not be kept: ${error instanceof Error ? error.name : 'unknown error'}`,
        );
      });
    return this.writes;
  }

  /**
   * Hosts a page's popup as a tab of the opener's chat and session. Electron
   * creates the popup's contents itself so the page keeps its window handle and
   * `window.opener`; a noopener popup comes without contents and is loaded here,
   * unless it is blank, which new contents already are.
   */
  private openPopup(
    opener: BrowserTab,
    details: HandlerDetails,
    guest: WebContents | undefined,
  ): WebContents {
    // Electron made a popup's contents before these preferences could reach them.
    guest?.setBackgroundThrottling(false);
    const chat = this.chatOf(opener.runId);
    const op = this.operationOf(opener);
    const tab = this.addTab(
      chat,
      this.nextTabId(chat),
      new WebContentsView(
        guest === undefined
          ? { webPreferences: tabWebPreferences(opener.partition) }
          : { webContents: guest },
      ),
      {
        session: opener.session,
        partition: opener.partition,
        ownCookiesLabel: opener.ownCookiesLabel,
        openedBy: op?.memberName ?? null,
        name: null,
        color: null,
        ...(op !== null || isBlankUrl(details.url)
          ? { openedFrom: opener }
          : {}),
      },
    );
    if (guest === undefined && !isBlankUrl(details.url)) {
      this.loadUrl(tab, details.url, details.postBody);
    }
    return tab.view.webContents;
  }

  /** Starts loading `url` in the tab; the outcome arrives as state events. */
  loadUrl(
    tab: BrowserTab,
    url: string,
    postBody?: HandlerDetails['postBody'],
  ): void {
    const chat = this.chats.get(tab.runId);
    tab.asked = { url, title: tab.asleep?.title ?? '' };
    tab.asleep = null;
    tab.error = null;
    tab.loading = true;
    if (chat !== undefined) {
      this.addRecent(chat, url);
    }
    const contents = tab.view.webContents;
    const loading =
      postBody === undefined
        ? contents.loadURL(url)
        : contents.loadURL(url, {
            postData: postBody.data,
            extraHeaders: `Content-Type: ${postBody.contentType}`,
          });
    loading.catch(() => undefined);
    this.emitRun(tab.runId);
  }

  reload(tab: BrowserTab, ignoreCache = false): void {
    if (tab.asleep !== null) {
      this.wake(tab);
      return;
    }
    if (tab.asked !== null && holdsNoPage(tab.view.webContents)) {
      this.loadUrl(tab, tab.asked.url);
      return;
    }
    tab.error = null;
    if (ignoreCache) {
      tab.view.webContents.reloadIgnoringCache();
    } else {
      tab.view.webContents.reload();
    }
    this.emitRun(tab.runId);
  }

  /**
   * Which chat's browser the user is in, in the window `from` shows; null once
   * they turn to anything else there.
   */
  setPaneInUse(runId: string | null, from: WebContents): void {
    const left = this.panesInUse.get(from);
    if (runId === null) {
      this.panesInUse.delete(from);
    } else {
      this.panesInUse.set(from, runId);
    }
    if (left !== undefined && left !== runId) {
      for (const tab of this.listTabs(left)) {
        if (tab.focusOnAttach === 'requested') {
          tab.focusOnAttach = null;
        }
      }
    }
  }

  private isPaneInUse(chat: ChatBrowser): boolean {
    const host = chat.poppedOut ? chat.popout : this.options.mainWindow();
    return (
      host !== null &&
      !host.isDestroyed() &&
      this.panesInUse.get(host.webContents) === chat.runId
    );
  }

  /** Whether the user's next click is on the page in front, wherever the keyboard is. */
  private isPicking(chat: ChatBrowser): boolean {
    return (chat.tabs.get(chat.activeTabId ?? '')?.picker ?? null) !== null;
  }

  /**
   * The tab a Reload pressed while `contents` has the keyboard is for: the page
   * itself, or the one on show in the browser the user touched last there.
   */
  tabInUse(contents: WebContents): BrowserTab | null {
    const page = this.byContents.get(contents);
    if (page !== undefined) {
      return page;
    }
    const chat = this.chats.get(this.panesInUse.get(contents) ?? '');
    return chat?.tabs.get(chat.activeTabId ?? '') ?? null;
  }

  navigate(runId: string, tabId: string, input: string): void {
    const tab = this.requireTab(runId, tabId);
    const url = resolveAddress(input);
    if (url !== null) {
      this.noteUserAddress(runId, url);
      tab.openedFrom = null;
      this.loadUrl(tab, url);
    }
  }

  /** Remember a host the user opened in this chat by their own press or typing. */
  noteUserAddress(runId: string, url: string): void {
    if (isWebUrl(url)) {
      this.chatOf(runId).userHosts.add(new URL(url).hostname.toLowerCase());
    }
  }

  userHosts(runId: string): string[] {
    return [...(this.chats.get(runId)?.userHosts ?? [])];
  }

  previewArtifact(
    pages: ArtifactPreviewPages,
    signal: AbortSignal,
  ): Promise<PreviewShot[]> {
    const preview = this.options.previewArtifact;
    return preview === undefined
      ? Promise.reject(new Error('pages cannot be previewed in this launch'))
      : preview(pages, signal);
  }

  picturePlugin(
    page: PluginPictureInput,
    signal: AbortSignal,
  ): Promise<PluginPicture> {
    const picture = this.options.picturePlugin;
    return picture === undefined
      ? Promise.reject(new Error('pages cannot be pictured in this launch'))
      : picture(page, signal);
  }

  history(runId: string, tabId: string, action: BrowserHistoryAction): void {
    const tab = this.requireTab(runId, tabId);
    const contents = tab.view.webContents;
    if (action === 'back') {
      contents.navigationHistory.goBack();
    } else if (action === 'forward') {
      contents.navigationHistory.goForward();
    } else if (action === 'reload') {
      this.reload(tab);
      return;
    } else {
      contents.stop();
    }
    this.emitRun(runId);
  }

  async closeTab(runId: string, tabId: string): Promise<void> {
    const chat = this.chats.get(runId);
    const tab = chat?.tabs.get(tabId);
    if (chat === undefined || tab === undefined) {
      return;
    }
    const order = [...chat.tabs.keys()];
    const index = order.indexOf(tabId);
    chat.tabs.delete(tabId);
    if (chat.activeTabId === tabId) {
      this.showTab(chat, order[index + 1] ?? order[index - 1] ?? null);
    }
    this.disposeTab(chat, tab);
    this.layout(chat);
    this.emitRun(runId);
  }

  /**
   * Rename or recolour a tab. The user's edit always applies and locks that
   * field; an agent's skips a field the user set, which is returned as kept.
   */
  labelTab(
    runId: string,
    tabId: string,
    label: BrowserTabLabel,
    by: 'user' | 'agent',
  ): BrowserTabLabelField[] {
    const tab = this.requireTab(runId, tabId);
    const kept: BrowserTabLabelField[] = [];
    if (label.name !== undefined) {
      if (by === 'agent' && tab.userNamed) {
        kept.push('name');
      } else {
        const name = label.name?.trim() ?? '';
        tab.name = name === '' ? null : name;
        tab.userNamed ||= by === 'user';
      }
    }
    if (label.color !== undefined) {
      if (by === 'agent' && tab.userColored) {
        kept.push('color');
      } else {
        tab.color = label.color;
        tab.userColored ||= by === 'user';
      }
    }
    this.emitRun(runId);
    return kept;
  }

  selectTab(runId: string, tabId: string): void {
    const chat = this.chats.get(runId);
    if (chat === undefined || !chat.tabs.has(tabId)) {
      return;
    }
    this.showTab(chat, tabId);
    this.layout(chat);
    this.emitRun(runId);
  }

  /** Holds the page at a width until it is changed; resolves once the page, if there is one yet, has it. */
  async setPageWidth(
    runId: string,
    tabId: string,
    width: BrowserPageWidth | null,
  ): Promise<void> {
    const tab = this.requireTab(runId, tabId);
    tab.pageWidth = width;
    this.relayout(runId);
    this.emitRun(runId);
    if (!holdsNoPage(tab.view.webContents)) {
      await holdPageViewport(tab, tab.viewport);
      if (tab.attachedTo !== null) {
        await drawFrame(tab);
      }
    }
  }

  async setPicking(runId: string, tabId: string, on: boolean): Promise<void> {
    const tab = this.requireTab(runId, tabId);
    if (!on) {
      await this.stopPicking(tab);
      return;
    }
    if (tab.picker !== null) {
      return;
    }
    if (drivingOp(tab) !== null) {
      throw new Error(
        'An agent is working in this tab. Pick an element once it is done, or press Stop.',
      );
    }
    if (holdsNoPage(tab.view.webContents)) {
      throw new Error('The page has not loaded yet.');
    }
    const picker = new ElementPicker(tab, {
      onPicked: ({ element, data }) => {
        void this.sendPicture({
          runId,
          name: element.name,
          data,
          element,
        }).then(({ refusal, number }) => {
          if (refusal !== null) {
            this.tellProblem(runId, refusal);
          } else if (number !== null) {
            tab.picked = number;
            this.emitRun(runId);
          }
        });
      },
      onProblem: (problem) => this.tellProblem(runId, problem),
    });
    tab.picker = picker;
    tab.picked = 0;
    this.emitRun(runId);
    try {
      await picker.start();
    } catch (error) {
      await this.stopPicking(tab);
      throw error;
    }
  }

  private async stopPicking(tab: BrowserTab): Promise<void> {
    const { picker } = tab;
    if (picker !== null) {
      tab.picker = null;
      this.emitRun(tab.runId);
      await picker.stop();
    }
  }

  /** A picture of the tab's page for the message of the chat it belongs to. */
  async shotToMessage(runId: string, tabId: string): Promise<void> {
    const tab = this.requireTab(runId, tabId);
    if (tab.error !== null) {
      throw new Error(NO_PICTURE);
    }
    const { title, url } = pageOf(tab);
    // A view off every window gives no picture: the menu this was pressed in took it off.
    const aside = tab.attachedTo === null && !tab.parked;
    if (aside) {
      this.park(tab);
    }
    try {
      // Chromium says only that it has no frame of the page to give.
      const image = await tab.view.webContents.capturePage().catch(() => null);
      if (image === null || image.isEmpty()) {
        throw new Error(NO_PICTURE);
      }
      const { refusal } = await this.sendPicture({
        runId,
        name: title || webHostOf(url) || 'page',
        data: image.toPNG().toString('base64'),
        element: null,
      });
      if (refusal !== null) {
        throw new Error(refusal);
      }
    } finally {
      if (aside && tab.op === null) {
        this.unpark(tab);
      }
    }
  }

  /** The message field is the main window's, also for a browser in a window of its own. */
  private sendPicture(
    picture: Omit<BrowserPicture, 'id'>,
  ): Promise<BrowserPictureAnswer> {
    const main = this.options.mainWindow();
    if (main === null || main.isDestroyed()) {
      return Promise.resolve({
        refusal:
          'Open Geniro’s main window first: the chat’s message field is there.',
        number: null,
      });
    }
    const id = randomUUID();
    return new Promise((resolve) => {
      const unanswered = setTimeout(
        () =>
          this.answerPicture(id, {
            refusal: 'The chat’s message did not take the picture. Try again.',
            number: null,
          }),
        PICTURE_ANSWER_MS,
      );
      unanswered.unref();
      this.pictures.set(id, (answer) => {
        clearTimeout(unanswered);
        resolve(answer);
      });
      main.webContents.send(IPC.onBrowserPicture, { ...picture, id });
    });
  }

  /** What the message field did with the picture it was sent under this id. */
  answerPicture(id: string, answer: BrowserPictureAnswer): void {
    const settle = this.pictures.get(id);
    this.pictures.delete(id);
    settle?.(answer);
  }

  private tellProblem(runId: string, problem: string): void {
    this.emitState({
      state: this.state(runId),
      agentOpenedTabId: null,
      dockedBack: false,
      problem,
    });
  }

  find(runId: string, tabId: string, query: BrowserFindQuery | null): void {
    const tab = this.requireTab(runId, tabId);
    const contents = tab.view.webContents;
    if (query === null || query.text === '') {
      tab.find = null;
      contents.stopFindInPage('clearSelection');
    } else {
      const goesOn = query.next && tab.find?.text === query.text;
      if (!goesOn) {
        tab.find = {
          text: query.text,
          answered: false,
          matches: 0,
          active: 0,
        };
      }
      contents.findInPage(query.text, {
        forward: query.forward,
        // Electron's name for "begin a new search".
        findNext: !goesOn,
      });
    }
    this.emitRun(runId);
  }

  /** The tab whose page has the keyboard, for a chord the page left alone. */
  private pageWithKeyboard(): BrowserTab | undefined {
    const focused = webContents.getFocusedWebContents();
    return focused === null ? undefined : this.byContents.get(focused);
  }

  /** ⌘F in a page: the search field is the pane's, so the keyboard goes back to its window. */
  findFromPage(): void {
    const tab = this.pageWithKeyboard();
    const host = tab?.attachedTo;
    if (tab === undefined || host === null || host === undefined) {
      return;
    }
    host.webContents.focus();
    this.emitState({
      state: this.state(tab.runId),
      agentOpenedTabId: null,
      dockedBack: false,
      findRequested: true,
    });
  }

  pickFromPage(): void {
    const tab = this.pageWithKeyboard();
    if (tab !== undefined) {
      this.setPicking(tab.runId, tab.id, tab.picker === null).catch(
        (error: unknown) =>
          this.tellProblem(
            tab.runId,
            error instanceof Error ? error.message : String(error),
          ),
      );
    }
  }

  setBounds(
    runId: string,
    bounds: BrowserBounds | null,
    from: BrowserWindow | null,
  ): void {
    const chat = this.chats.get(runId);
    if (chat === undefined || from === null) {
      return;
    }
    const placed = inWindowPoints(bounds, from);
    if (from === chat.popout) {
      chat.popoutBounds = placed;
    } else if (from === this.options.mainWindow()) {
      chat.bounds = placed;
    } else {
      return;
    }
    this.layout(chat);
  }

  popOut(runId: string, title: string): void {
    const chat = this.chatOf(runId);
    if (chat.popout !== null && !chat.popout.isDestroyed()) {
      raiseWindow(chat.popout);
      return;
    }
    const win = this.options.createPopout(runId, title);
    win.on('close', () => this.dockBack(chat, win));
    win.on('closed', () => this.dockBack(chat, win));
    chat.popout = win;
    chat.popoutBounds = null;
    chat.poppedOut = true;
    this.layout(chat);
    this.emitRun(runId);
  }

  dock(runId: string): void {
    const chat = this.chats.get(runId);
    const win = chat?.popout;
    if (chat === undefined || win === null || win === undefined) {
      return;
    }
    this.dockBack(chat, win);
    if (!win.isDestroyed()) {
      win.close();
    }
  }

  async tabAction(
    runId: string,
    tabId: string,
    action: BrowserTabAction,
  ): Promise<void> {
    const tab = this.requireTab(runId, tabId);
    const contents = tab.view.webContents;
    if (action === 'devtools') {
      contents.openDevTools({ mode: 'detach' });
    } else if (action === 'clearCookies') {
      await tab.session.clearStorageData({ storages: ['cookies'] });
    } else if (action === 'openExternal') {
      const { url } = pageOf(tab);
      if (isWebUrl(url)) {
        await shell.openExternal(url);
      }
    } else {
      await clipboard.writeText(pageOf(tab).url);
    }
  }

  continueInsecure(runId: string, tabId: string): void {
    const tab = this.requireTab(runId, tabId);
    const failed = tab.error?.url ?? tab.view.webContents.getURL();
    const host = hostOf(failed);
    if (host === null || !isWebUrl(failed)) {
      return;
    }
    const remembered = this.insecureHosts.get(tab.session) ?? new Set<string>();
    remembered.add(host);
    this.insecureHosts.set(tab.session, remembered);
    this.loadUrl(tab, failed);
  }

  answerAuth(
    runId: string,
    tabId: string,
    credentials: { username: string; password: string } | null,
  ): void {
    const tab = this.requireTab(runId, tabId);
    const callback = tab.authCallback;
    tab.authCallback = null;
    tab.authRequest = null;
    if (callback !== null) {
      if (credentials === null) {
        callback();
      } else {
        callback(credentials.username, credentials.password);
      }
    }
    this.emitRun(runId);
  }

  async capture(runId: string): Promise<string | null> {
    const chat = this.chats.get(runId);
    const tab =
      chat?.activeTabId === null || chat?.activeTabId === undefined
        ? undefined
        : chat.tabs.get(chat.activeTabId);
    if (tab === undefined || tab.view.webContents.isDestroyed()) {
      return null;
    }
    try {
      const image = await tab.view.webContents.capturePage();
      return image.toDataURL();
    } catch {
      return null;
    }
  }

  async forgetRun(runId: string): Promise<void> {
    const chat = this.chats.get(runId);
    this.chats.delete(runId);
    this.restored.set(runId, Promise.resolve());
    this.saved.delete(runId);
    this.unreadable.delete(runId);
    clearTimeout(this.saves.get(runId));
    this.saves.delete(runId);
    const tabsForgotten = this.write((store) => store.forget(runId));
    if (chat !== undefined) {
      const win = chat.popout;
      chat.popout = null;
      chat.poppedOut = false;
      const tabs = [...chat.tabs.values()];
      chat.tabs.clear();
      for (const tab of tabs) {
        this.disposeTab(chat, tab);
      }
      if (win !== null && !win.isDestroyed()) {
        win.destroy();
      }
    }
    if (chat !== undefined || (this.options.hasJarOnDisk?.(runId) ?? false)) {
      const jar = await this.chatSession(runId);
      await jar.clearStorageData();
    }
    await tabsForgotten;
    this.emitState({
      state: {
        runId,
        tabs: [],
        activeTabId: null,
        poppedOut: false,
        recent: [],
      },
      agentOpenedTabId: null,
      dockedBack: false,
    });
  }

  stopAgent(runId: string, tabId: string): void {
    const tab = this.getTab(runId, tabId);
    if (tab?.op === null || tab?.op === undefined) {
      return;
    }
    tab.op.abort();
    if (tab.op.stopsLoad && !tab.view.webContents.isDestroyed()) {
      tab.view.webContents.stop();
    }
  }

  attachAgentOp(tab: BrowserTab, op: AgentOp): void {
    tab.op = op;
    op.bind(() => {
      if (tab.op === op) {
        tab.op = null;
        this.relayout(tab.runId);
        this.emitRun(tab.runId);
      }
    });
    this.relayout(tab.runId);
    this.emitRun(tab.runId);
  }

  private relayout(runId: string): void {
    const chat = this.chats.get(runId);
    if (chat !== undefined) {
      this.layout(chat);
    }
  }

  shutdown(): void {
    app.removeListener('certificate-error', this.onCertificateError);
    this.saveNow();
    for (const chat of this.chats.values()) {
      const win = chat.popout;
      chat.popout = null;
      chat.poppedOut = false;
      for (const tab of chat.tabs.values()) {
        this.detach(tab);
        this.unpark(tab);
      }
      if (win !== null && !win.isDestroyed()) {
        win.destroy();
      }
    }
  }

  /** What changed in the last moment, and nothing after: the tabs that close with the app stay. */
  private saveNow(): void {
    this.closing = true;
    for (const [runId, timer] of this.saves) {
      clearTimeout(timer);
      const changed = this.unsavedTabs(runId);
      if (changed !== null) {
        try {
          this.options.tabStore?.writeNow(runId, changed);
        } catch {
          this.options.log?.('the browser tabs of a chat could not be kept');
        }
      }
    }
    this.saves.clear();
  }

  private chatOf(runId: string): ChatBrowser {
    let chat = this.chats.get(runId);
    if (chat === undefined) {
      chat = {
        runId,
        tabs: new Map(),
        activeTabId: null,
        poppedOut: false,
        popout: null,
        bounds: null,
        popoutBounds: null,
        recent: [],
        tabPrefix: this.options.tabPrefix ?? `t${randomUUID().slice(0, 8)}-`,
        counter: 0,
        userHosts: new Set(),
      };
      this.chats.set(runId, chat);
    }
    return chat;
  }

  private nextTabId(chat: ChatBrowser): string {
    chat.counter += 1;
    return `${chat.tabPrefix}${chat.counter}`;
  }

  private requireTab(runId: string, tabId: string): BrowserTab {
    const tab = this.getTab(runId, tabId);
    if (tab === undefined) {
      throw new Error(`No tab ${tabId} in this chat`);
    }
    return tab;
  }

  private addRecent(chat: ChatBrowser, url: string): void {
    chat.recent = [url, ...chat.recent.filter((entry) => entry !== url)].slice(
      0,
      RECENT_LIMIT,
    );
  }

  private disposeTab(chat: ChatBrowser, tab: BrowserTab): void {
    if (tab.op !== null && !tab.op.signal.aborted) {
      tab.op.tabClosed = true;
      tab.op.abort();
    }
    this.cancelAuth(tab);
    void tab.picker?.stop();
    tab.picker = null;
    this.detach(tab);
    this.unpark(tab);
    liveContentsOf(tab.view)?.close();
    const shared = [...chat.tabs.values()].some(
      (other) => other.partition === tab.partition,
    );
    if (tab.ownCookiesLabel !== null && !shared) {
      tab.session.clearStorageData().catch(() => undefined);
    }
  }

  private cancelAuth(tab: BrowserTab): void {
    tab.authCallback?.();
    tab.authCallback = null;
    tab.authRequest = null;
  }

  private dockBack(chat: ChatBrowser, win: BrowserWindow): void {
    if (chat.popout !== win) {
      return;
    }
    chat.popout = null;
    chat.popoutBounds = null;
    chat.poppedOut = false;
    for (const tab of chat.tabs.values()) {
      if (tab.attachedTo === win) {
        this.detach(tab);
      }
    }
    this.layout(chat);
    this.emitState({
      state: this.state(chat.runId),
      agentOpenedTabId: null,
      dockedBack: true,
    });
  }

  private detach(tab: BrowserTab): void {
    const host = tab.attachedTo;
    if (host === null) {
      return;
    }
    tab.attachedTo = null;
    if (host.isDestroyed()) {
      return;
    }
    if (
      tab.focusOnAttach === null &&
      liveContentsOf(tab.view)?.isFocused() === true
    ) {
      tab.focusOnAttach = 'kept';
    }
    host.contentView.removeChildView(tab.view);
  }

  /**
   * Gives a tab an operation works in, and nobody sees, a window that is never
   * shown. Off every window Chromium draws a page only until it is first hidden
   * again (a picture taken of it is enough) and then never more, so a click
   * would wait for a frame that does not come.
   */
  private park(tab: BrowserTab): void {
    if (tab.parked) {
      return;
    }
    this.parking ??= new BaseWindow({ show: false, focusable: false });
    this.parking.contentView.addChildView(tab.view);
    tab.parked = true;
  }

  private unpark(tab: BrowserTab): void {
    if (!tab.parked) {
      return;
    }
    tab.parked = false;
    this.parking?.contentView.removeChildView(tab.view);
    const used = [...this.chats.values()].some((chat) =>
      [...chat.tabs.values()].some(({ parked }) => parked),
    );
    if (!used) {
      this.parking?.destroy();
      this.parking = null;
    }
  }

  private attach(tab: BrowserTab, host: BrowserWindow): void {
    this.unpark(tab);
    host.contentView.addChildView(tab.view);
    tab.attachedTo = host;
    const wanted = tab.focusOnAttach;
    tab.focusOnAttach = null;
    if (
      wanted === 'requested' ||
      (wanted === 'kept' && !host.webContents.isFocused())
    ) {
      this.focusIfWindowActive(tab, host);
    }
  }

  /** `webContents.focus()` also activates the window on macOS, so only a window the user is already in. */
  private focusIfWindowActive(tab: BrowserTab, host: BrowserWindow): void {
    if (host.isFocused()) {
      tab.view.webContents.focus();
    }
  }

  focusActiveTab(runId: string): void {
    const chat = this.chats.get(runId);
    const tab =
      chat?.activeTabId === null || chat?.activeTabId === undefined
        ? undefined
        : chat.tabs.get(chat.activeTabId);
    if (tab === undefined) {
      return;
    }
    if (tab.attachedTo === null) {
      tab.focusOnAttach = 'requested';
    } else {
      this.focusIfWindowActive(tab, tab.attachedTo);
    }
  }

  private layout(chat: ChatBrowser): void {
    const host = chat.poppedOut ? chat.popout : this.options.mainWindow();
    const bounds = paneBounds(chat);
    if (host !== null && !host.isDestroyed()) {
      this.watchPainting(host);
    }
    for (const tab of chat.tabs.values()) {
      if (
        host === null ||
        host.isDestroyed() ||
        bounds === null ||
        tab.id !== chat.activeTabId ||
        (tab.op !== null && !paints(host))
      ) {
        this.detach(tab);
        this.keepSized(chat, tab);
        if (tab.op === null) {
          this.unpark(tab);
        } else {
          this.park(tab);
        }
        continue;
      }
      if (tab.attachedTo !== host) {
        this.detach(tab);
        this.attach(tab, host);
      }
      const view = wholeBounds(bounds);
      tab.view.setBounds(bounds.aside === true ? asideOf(view, host) : view);
      tab.view.setVisible(true);
      this.holdWidth(tab);
      this.wake(tab);
    }
  }

  private holdWidth(tab: BrowserTab): void {
    const view = tab.view.getBounds();
    tab.viewport =
      tab.pageWidth === null || view.width === 0 || view.height === 0
        ? null
        : pageViewportOf(tab.pageWidth, view);
    tab.view.setBorderRadius(
      tab.viewport?.phone === true ? PHONE_PAGE_RADIUS : 0,
    );
    holdPageViewport(tab, tab.viewport).catch(() => undefined);
  }

  private watchPainting(win: BrowserWindow): void {
    if (this.watchedWindows.has(win)) {
      return;
    }
    this.watchedWindows.add(win);
    const relayoutDriven = (): void => {
      for (const chat of this.chats.values()) {
        if ([...chat.tabs.values()].some((tab) => tab.op !== null)) {
          this.layout(chat);
        }
      }
    };
    win.on('hide', relayoutDriven);
    win.on('show', relayoutDriven);
    win.on('minimize', relayoutDriven);
    win.on('restore', relayoutDriven);
  }

  /**
   * A view off every window paints only while it has a size: at 0×0 a capture waits forever for a frame.
   * While the pane is measured it takes the pane's size, so its page is laid out for the area it will be shown in.
   */
  private keepSized(chat: ChatBrowser, tab: BrowserTab): void {
    const pane = paneBounds(chat);
    const { width, height } = tab.view.getBounds();
    const held = tab.pageWidth;
    if (
      pane === null &&
      width > 0 &&
      height > 0 &&
      (held === null ? tab.viewport === null : tab.viewport?.width === held)
    ) {
      return;
    }
    const size = this.paneSize(chat);
    if (size !== null) {
      // Out of sight nothing makes the page smaller than the width it is held at.
      tab.view.setBounds({ ...size, width: held ?? size.width });
      this.holdWidth(tab);
    }
  }

  private paneSize(chat: ChatBrowser): BrowserBounds | null {
    const pane = paneBounds(chat);
    if (pane !== null) {
      return wholeBounds({ ...pane, ...pane.room });
    }
    for (const other of chat.tabs.values()) {
      const shown = other.view.getBounds();
      const follows = other.pageWidth === null && other.viewport === null;
      if (follows && shown.width > 0 && shown.height > 0) {
        return shown;
      }
    }
    const win =
      (chat.poppedOut ? chat.popout : null) ?? this.options.mainWindow();
    if (win === null || win.isDestroyed()) {
      return null;
    }
    const { width, height } = win.getContentBounds();
    return { x: 0, y: 0, width, height };
  }

  private tabState(tab: BrowserTab): BrowserTabState {
    const contents = tab.view.webContents;
    const alive = !contents.isDestroyed();
    return {
      id: tab.id,
      ...pageOf(tab),
      loading: tab.loading,
      canGoBack: alive && contents.navigationHistory.canGoBack(),
      canGoForward: alive && contents.navigationHistory.canGoForward(),
      error: tab.error,
      openedBy: tab.openedBy,
      ownCookiesLabel: tab.ownCookiesLabel,
      drivenBy: tab.op?.memberName ?? null,
      authRequest: tab.authRequest,
      name: tab.name,
      color: tab.color,
      pageWidth: tab.pageWidth,
      picked: tab.picker === null ? null : tab.picked,
      find:
        tab.find?.answered !== true
          ? null
          : { matches: tab.find.matches, active: tab.find.active },
    };
  }

  private emitRun(runId: string, agentOpenedTabId: string | null = null): void {
    if (!this.chats.has(runId)) {
      return;
    }
    this.saveSoon(runId);
    this.emitState({
      state: this.state(runId),
      agentOpenedTabId,
      dockedBack: false,
    });
  }

  private emitState(event: BrowserStateEvent): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC.onBrowserState, event);
      }
    }
  }

  /** Electron cancels the unload unless the listener prevents the event, and it decides synchronously. */
  private userLeavesPage(tab: BrowserTab): boolean {
    const options = {
      type: 'question' as const,
      buttons: ['Leave page', 'Stay'],
      defaultId: 0,
      cancelId: 1,
      message: 'Leave this page?',
      detail: 'The page says changes you made may not be saved.',
    };
    const host = tab.attachedTo;
    const choice =
      host === null || host.isDestroyed()
        ? dialog.showMessageBoxSync(options)
        : dialog.showMessageBoxSync(host, options);
    return choice === 0;
  }

  /**
   * The agent operation a tab's navigations answer to: its own, else the one of
   * the tab it was opened from. One that only watches hides neither.
   */
  private operationOf(tab: BrowserTab): AgentOp | null {
    return (
      drivingOp(tab) ??
      (tab.openedFrom === null ? null : this.operationOf(tab.openedFrom))
    );
  }

  /** The agent operation on the tab whose page sent another tab somewhere through its window handle or name. */
  private operationBehind({ initiator }: NavigationEvent): AgentOp | null {
    const contents = initiator ? webContents.fromFrame(initiator) : undefined;
    const tab = contents && this.byContents.get(contents);
    return tab === undefined ? null : this.operationOf(tab);
  }

  private watch(tab: BrowserTab): void {
    const contents = tab.view.webContents;
    const refresh = (): void => this.emitRun(tab.runId);
    installContextMenu(contents, () => {
      const host = tab.attachedTo;
      if (host === null || host.isDestroyed()) {
        return null;
      }
      const { x, y } = tab.view.getBounds();
      return { window: host, x, y };
    });
    contents.on(
      'before-input-event',
      (
        event: { preventDefault(): void },
        input: { type: string; key: string },
      ) => {
        if (
          tab.picker !== null &&
          input.key === 'Escape' &&
          tab.op?.key !== 'Escape'
        ) {
          event.preventDefault();
          void this.stopPicking(tab);
          return;
        }
        const chat = this.chats.get(tab.runId);
        if (
          input.type === 'keyDown' &&
          chat !== undefined &&
          paneBounds(chat)?.aside === true
        ) {
          this.emitState({
            state: this.state(chat.runId),
            agentOpenedTabId: null,
            dockedBack: false,
            keyWhileAside: true,
          });
        }
      },
    );
    contents.on('focus', () => {
      const host = tab.attachedTo;
      if (host !== null && !host.isDestroyed() && drivingOp(tab) === null) {
        this.setPaneInUse(tab.runId, host.webContents);
      }
    });
    contents.on(
      'found-in-page',
      (
        _event: unknown,
        found: { matches: number; activeMatchOrdinal: number },
      ) => {
        if (tab.find !== null) {
          tab.find.answered = true;
          tab.find.matches = found.matches;
          tab.find.active = found.activeMatchOrdinal;
          refresh();
        }
      },
    );
    contents.on('page-title-updated', refresh);
    contents.on('did-navigate-in-page', refresh);
    contents.on(
      'did-navigate',
      (
        _event: unknown,
        url: string,
        httpResponseCode: number,
        httpStatusText: string,
      ) => {
        tab.refs.clear();
        tab.find = null;
        if (isWebUrl(url) && tab.openedBy === null) {
          tab.openedFrom = null;
        }
        const cause = proxyConnectFailure(httpResponseCode, httpStatusText);
        tab.error =
          cause === null
            ? null
            : {
                code: httpResponseCode,
                description: cause,
                url,
                certificate: false,
              };
        refresh();
      },
    );
    contents.on('did-start-navigation', (details) => {
      if (
        tab.authCallback !== null &&
        details.isMainFrame &&
        !details.isSameDocument
      ) {
        this.cancelAuth(tab);
        refresh();
      }
      const op = drivingOp(tab);
      if (op !== null && details.isMainFrame && !details.isSameDocument) {
        // The user's address bar, history and reload have no initiator.
        op.startedLoad = Boolean(details.initiator);
      }
    });
    contents.on('did-start-loading', () => {
      tab.loading = true;
      refresh();
    });
    contents.on('did-stop-loading', () => {
      tab.loading = false;
      if (tab.op !== null) {
        tab.op.startedLoad = false;
      }
      refresh();
    });
    contents.on(
      'did-fail-load',
      (
        _event: unknown,
        code: number,
        description: string,
        url: string,
        isMainFrame: boolean,
      ) => {
        if (!isMainFrame || code === NAVIGATION_ABORTED) {
          return;
        }
        const cause =
          code === TUNNEL_CONNECTION_FAILED
            ? this.options.tunnelFailure?.(url)
            : null;
        tab.error = {
          code,
          description: cause ?? description,
          url,
          certificate: code <= -200 && code >= -299,
        };
        refresh();
      },
    );
    contents.on('render-process-gone', () => {
      tab.error = {
        code: -1,
        description: 'The page crashed',
        url: contents.isDestroyed() ? '' : contents.getURL(),
        certificate: false,
      };
      tab.loading = false;
      refresh();
    });
    const guard = (event: NavigationEvent): void => {
      if (event.isMainFrame === false) {
        return;
      }
      if (!isWebUrl(event.url)) {
        event.preventDefault();
        return;
      }
      const op = this.operationOf(tab) ?? this.operationBehind(event);
      if (op?.permitsNavigation(event.url) === false) {
        event.preventDefault();
      }
    };
    contents.on('will-navigate', guard);
    contents.on('will-redirect', guard);
    contents.on('will-frame-navigate', guard);
    contents.on('will-prevent-unload', (event) => {
      const op = drivingOp(tab);
      if (op === null) {
        if (this.userLeavesPage(tab)) {
          event.preventDefault();
        }
      } else if (op.leavesGuardedPage) {
        event.preventDefault();
      } else {
        op.unloadBlocked = true;
      }
    });
    contents.on('login', (event, _details, authInfo, callback) => {
      event.preventDefault();
      const op = drivingOp(tab);
      if (op !== null) {
        op.authBlocked = true;
        callback();
        return;
      }
      this.cancelAuth(tab);
      tab.authCallback = callback;
      tab.authRequest = { host: authInfo.host, realm: authInfo.realm };
      refresh();
    });
    contents.once('destroyed', () => {
      void this.closeTab(tab.runId, tab.id);
    });
    contents.setWindowOpenHandler((details) => {
      if (
        this.chats.get(tab.runId)?.tabs.get(tab.id) !== tab ||
        (!isBlankUrl(details.url) &&
          (!isWebUrl(details.url) ||
            this.operationOf(tab)?.permitsNavigation(details.url) === false))
      ) {
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        outlivesOpener: true,
        createWindow: (options) =>
          this.openPopup(tab, details, guestContentsOf(options)),
      };
    });
  }
}
