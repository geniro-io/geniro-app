import { randomUUID } from 'node:crypto';

import type { BrowserWindow } from 'electron';
import {
  app,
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
  type BrowserHistoryAction,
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
import { ownWindows } from '../machines/own-windows';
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
import { type EgressProxy, proxyConnectFailure } from './egress-proxy';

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
  };
}

/** A hidden or minimized window paints none of its views, so an agent cannot capture a page in it. */
const paints = (win: BrowserWindow): boolean =>
  win.isVisible() && !win.isMinimized();

export interface BrowserTab {
  readonly id: string;
  readonly runId: string;
  readonly view: WebContentsView;
  readonly session: Session;
  readonly partition: string;
  readonly proxy: ChatProxy;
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
  /** An agent's input told the page it is in view while the tab was off every window, and nothing has taken that back. */
  toldInView: boolean;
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

/** A chat's way out. */
export type ChatProxy = Pick<
  EgressProxy,
  'port' | 'tunnelFailure' | 'leadsElsewhere'
>;

export interface BrowserServiceOptions {
  proxyOf: (runId: string) => Promise<ChatProxy>;
  /** Resolves once the launch sweep of orphaned jars is done; no session is made before. */
  ready: Promise<void>;
  mainWindow: () => BrowserWindow | null;
  /** Makes the window a chat's browser moves into, loaded with that chat's browser pane. */
  createPopout: (runId: string, title: string) => BrowserWindow;
  log?: (message: string) => void;
  /** Whether a chat's jar folder is on disk from an earlier launch. */
  hasJarOnDisk?: (runId: string) => boolean;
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

/** What `window.open()` and `window.open('')` open before the page sends the window somewhere. */
function isBlankUrl(url: string): boolean {
  return url === '' || /^about:blank(?:[?#]|$)/.test(url);
}

export function isWebUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** The host of an http or https address or origin, else null. */
export function webHostOf(url: string): string | null {
  return isWebUrl(url) ? new URL(url).hostname.toLowerCase() : null;
}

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
    const proxy = await this.options.proxyOf(runId);
    const chatSession = electronSession.fromPartition(chatPartition(runId));
    await configureBrowserSession(
      chatSession,
      proxy.port,
      this.options.onDownload,
    );
    return chatSession;
  }

  async openTab(
    runId: string,
    url: string | null,
    options: OpenTabOptions = {},
  ): Promise<string> {
    const chat = this.chatOf(runId);
    const id = this.nextTabId(chat);
    await this.options.ready;
    const proxy = await this.options.proxyOf(runId);
    const ownCookiesLabel = options.ownCookiesLabel ?? null;
    const partition =
      options.ownCookiesLabel === undefined
        ? chatPartition(runId)
        : ownCookiePartition(randomUUID());
    const tabSession = electronSession.fromPartition(partition);
    await configureBrowserSession(
      tabSession,
      proxy.port,
      this.options.onDownload,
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
        proxy,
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
      | 'proxy'
      | 'ownCookiesLabel'
      | 'openedBy'
      | 'name'
      | 'color'
    > & { agentOp?: AgentOp; openedFrom?: BrowserTab },
  ): BrowserTab {
    view.setBackgroundColor('#ffffff');
    const tab: BrowserTab = {
      id,
      runId: chat.runId,
      view,
      session: init.session,
      partition: init.partition,
      proxy: init.proxy,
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
      toldInView: false,
      focusOnAttach: null,
      name: init.name,
      color: init.color,
      userNamed: false,
      userColored: false,
    };
    chat.tabs.set(id, tab);
    if (
      chat.activeTabId === null ||
      init.openedBy === null ||
      !this.isPaneInUse(chat)
    ) {
      chat.activeTabId = id;
    }
    this.byContents.set(view.webContents, tab);
    this.watch(tab);
    if (init.agentOp !== undefined) {
      this.attachAgentOp(tab, init.agentOp);
    }
    this.layout(chat);
    this.emitRun(chat.runId, init.openedBy !== null ? id : null);
    return tab;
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
        proxy: opener.proxy,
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
      chat.activeTabId = order[index + 1] ?? order[index - 1] ?? null;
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
    chat.activeTabId = tabId;
    this.layout(chat);
    this.emitRun(runId);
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
      const url = contents.getURL();
      if (isWebUrl(url) && !tab.proxy.leadsElsewhere(url)) {
        await shell.openExternal(url);
      }
    } else {
      await clipboard.writeText(contents.getURL());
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
    for (const chat of this.chats.values()) {
      const win = chat.popout;
      chat.popout = null;
      chat.poppedOut = false;
      for (const tab of chat.tabs.values()) {
        this.detach(tab);
      }
      if (win !== null && !win.isDestroyed()) {
        win.destroy();
      }
    }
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
    this.detach(tab);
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

  private attach(tab: BrowserTab, host: BrowserWindow): void {
    host.contentView.addChildView(tab.view);
    tab.attachedTo = host;
    if (tab.toldInView && paints(host)) {
      tab.toldInView = false;
      const { debugger: agent } = tab.view.webContents;
      if (agent.isAttached()) {
        agent
          .sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false })
          .catch(() => undefined);
      }
    }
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
        continue;
      }
      if (tab.attachedTo !== host) {
        this.detach(tab);
        this.attach(tab, host);
      }
      const view = wholeBounds(bounds);
      tab.view.setBounds(bounds.aside === true ? asideOf(view, host) : view);
      tab.view.setVisible(true);
    }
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
    if (pane === null && width > 0 && height > 0) {
      return;
    }
    const size = this.paneSize(chat);
    if (size !== null) {
      tab.view.setBounds(size);
    }
  }

  private paneSize(chat: ChatBrowser): BrowserBounds | null {
    const pane = paneBounds(chat);
    if (pane !== null) {
      return wholeBounds(pane);
    }
    for (const other of chat.tabs.values()) {
      const shown = other.view.getBounds();
      if (shown.width > 0 && shown.height > 0) {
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
    const url = alive ? contents.getURL() : '';
    return {
      id: tab.id,
      url,
      title: alive ? contents.getTitle() : '',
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
      leadsElsewhere: tab.proxy.leadsElsewhere(url),
    };
  }

  private emitRun(runId: string, agentOpenedTabId: string | null = null): void {
    if (!this.chats.has(runId)) {
      return;
    }
    this.emitState({
      state: this.state(runId),
      agentOpenedTabId,
      dockedBack: false,
    });
  }

  private emitState(event: BrowserStateEvent): void {
    for (const win of ownWindows()) {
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
      (_event: unknown, input: { type: string }) => {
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
            ? tab.proxy.tunnelFailure(url)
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
