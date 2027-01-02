import type { Session, WebContents } from 'electron';

import {
  type BrowserPageWidth,
  type BrowserTabLabel,
  PHONE_PAGE_WIDTH,
} from '../../shared/contracts';
import { ArtifactPreviewTimeoutError } from '../artifact-preview';
import { readCodeStamp } from '../code-stamp';
import {
  AGENT_STOP_SENTENCE,
  AgentOp,
  navigationNeedsApproval,
} from './browser-agent-op';
import {
  type ArtifactPreviewPages,
  BROWSER_SCREENSHOT_MAX_BASE64,
  type BrowserCookieInput,
  type BrowserOp,
  type BrowserReply,
  type BrowserRequest,
  browserRequestSchema,
  type PluginPicture,
  type PluginPictureInput,
  type PreviewShot,
} from './browser-agent-wire';
import {
  type BrowserTab,
  type BrowserTabLabelField,
  liveContentsOf,
  NAVIGATION_ABORTED,
  type OpenTabOptions,
} from './browser-service';
import {
  type AxNode,
  byteLength,
  capBytes,
  composeSnapshot,
  formatAxTree,
} from './browser-snapshot';
import { proxyConnectFailure } from './egress-proxy';
import type { Point } from './element-picker';
import type { PageDocument, RemoteObject } from './page-documents';
import { holdPageViewport, pageMetricsCommand } from './page-width';
import { attachDebugger, debuggerOf, type TabDebugger } from './tab-debugger';
import { isWebUrl, webHostOf } from './web-address';

const OP_TIMEOUT_MS = 18_000;
const LOAD_WAIT_MS = 15_000;
const RESIZE_SETTLE_MS = 150;
const SETTLE_MS = 150;
const SETTLE_LOAD_WAIT_MS = 5_000;
const CONSOLE_HOSTS_WAIT_MS = 1_000;
const EVALUATE_MAX_BYTES = 20 * 1024;
const FULL_PAGE_MAX_HEIGHT = 10_000;
const DEFAULT_SCROLL = 600;
const WAIT_POLL_MS = 250;
/** How long past the limit the last check, sent at it, may still answer. */
const WAIT_LAST_CHECK_MS = 1_000;
/** What a wait may take past its own limit to word its answer. */
const WAIT_ANSWER_MS = 3_000;
/** How long a load the page began under a wait may hold its answer, inside `WAIT_ANSWER_MS`. */
const WAIT_LOAD_MS = 1_500;
const WAIT_OBJECT_GROUP = 'geniro-wait';
const QUOTE_MAX = 120;
/** How long the commands that put a page back may take: one that a page's dialog stopped answers none. */
const END_COMMANDS_MS = 1_000;
const DIALOGS_NAMED = 3;

export const SCREENSHOT_TOO_LARGE =
  'The screenshot is too large to send — take one without fullPage, or scroll and take several.';

/** What the executor needs from the service; `BrowserService` satisfies it. */
export interface BrowserAgentHost {
  getTab(runId: string, tabId: string): BrowserTab | undefined;
  listTabs(runId: string): BrowserTab[];
  activeTabId(runId: string): string | null;
  /** Brings back the tabs the chat had when Geniro last quit, before anything asks for one. */
  restoreTabs(runId: string): Promise<void>;
  /** Loads a tab brought back that way. */
  wake(tab: BrowserTab): void;
  setPageWidth(
    runId: string,
    tabId: string,
    width: BrowserPageWidth | null,
  ): Promise<void>;
  chatSession(runId: string): Promise<Session>;
  openTab(
    runId: string,
    url: string | null,
    options?: OpenTabOptions,
  ): Promise<string>;
  loadUrl(tab: BrowserTab, url: string): void;
  reload(tab: BrowserTab): void;
  closeTab(runId: string, tabId: string): Promise<void>;
  attachAgentOp(tab: BrowserTab, op: AgentOp): void;
  labelTab(
    runId: string,
    tabId: string,
    label: BrowserTabLabel,
    by: 'agent',
  ): BrowserTabLabelField[];
  /** Hosts the user opened in the chat themselves. */
  userHosts(runId: string): readonly string[];
  /** A page `show_artifact` previews, drawn in the transcript's frame once per theme until `signal` trips. */
  previewArtifact(
    pages: ArtifactPreviewPages,
    signal: AbortSignal,
  ): Promise<PreviewShot[]>;
  /** A plugin's page pictured on its sample, until `signal` trips. */
  picturePlugin(
    page: PluginPictureInput,
    signal: AbortSignal,
  ): Promise<PluginPicture>;
}

class AgentError extends Error {}

class AgentTimeoutError extends AgentError {}

type PageAction = 'click' | 'typing' | 'key press' | 'selection';

const DOMAIN_STEPS: Record<string, string> = {
  Accessibility: 'reading the page',
  DOM: 'locating the element',
  Emulation: 'resizing the page',
  Input: 'sending the input to the page',
  Runtime: 'running a script in the page',
};

const stepOf = (method: string): string =>
  method === 'Page.captureScreenshot'
    ? 'capturing the screenshot'
    : (DOMAIN_STEPS[method.split('.', 1)[0]!] ?? `waiting for ${method}`);

const LOADING_STEP = 'waiting for the page to load';
const LOCATING_STEP = 'finding the page the tab shows';

const pageState = (tab: BrowserTab): string => {
  const contents = tab.view.webContents;
  const loading = contents.isLoading()
    ? '; it was still loading, so its load was stopped'
    : '';
  return `Tab ${tab.id} shows ${contents.getURL() || '(blank)'}${loading}.`;
};

interface Done {
  text: string;
  png?: string;
  viewPng?: string;
  tab?: string;
  shots?: PreviewShot[];
  pictureHeight?: number;
}

/** Each running operation that can be given up, by its request, so the daemon can end it. */
const operations = new Map<string, { abort: () => void }>();

export function cancelBrowserAgentRequest(id: string): void {
  operations.get(id)?.abort();
}

/**
 * Gives a request up when the window that asked for it reloads, closes or
 * crashes, taking with it the socket the answer would travel on. Returns what
 * stops watching.
 */
function cancelWithSender(sender: WebContents, id: string): () => void {
  const abort = (): void => cancelBrowserAgentRequest(id);
  const navigated = (details: {
    isMainFrame: boolean;
    isSameDocument: boolean;
  }): void => {
    if (details.isMainFrame && !details.isSameDocument) {
      abort();
    }
  };
  sender.on('did-start-navigation', navigated);
  sender.on('destroyed', abort);
  sender.on('render-process-gone', abort);
  return () => {
    sender.removeListener('did-start-navigation', navigated);
    sender.removeListener('destroyed', abort);
    sender.removeListener('render-process-gone', abort);
  };
}

interface Ctx {
  host: BrowserAgentHost;
  runId: string;
  tab: BrowserTab;
  op: AgentOp;
  /** `step` names what the operation is doing meanwhile, when the method does not say it. */
  send<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    step?: string,
  ): Promise<T>;
  /** A command sent when the operation ends, however it ends — timed out and stopped included. */
  atEnd(method: string, params?: Record<string, unknown>): void;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function attach(tab: BrowserTab): TabDebugger {
  if (tab.view.webContents.isDevToolsOpened()) {
    throw new AgentError(
      'DevTools is open on this tab — close it and try again',
    );
  }
  try {
    return attachDebugger(tab);
  } catch (error) {
    throw new AgentError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function ensureAttached(tab: BrowserTab): Promise<void> {
  const state = attach(tab);
  if (!state.enabled) {
    await tab.view.webContents.debugger.sendCommand('Runtime.enable');
    state.enabled = true;
  }
}

/** Before a load, which needs no debugger: with DevTools open the page still loads, its dialogs left to the user. */
function hearDialogs(tab: BrowserTab): void {
  try {
    attach(tab);
  } catch {
    return;
  }
}

/** What the agent is told of the dialogs closed under its operation. */
function dialogNotes({ dialogs }: AgentOp): string {
  const named = dialogs
    .slice(0, DIALOGS_NAMED)
    .map(({ type, message }) =>
      message === null
        ? `${type} from a page of a site this chat has not approved`
        : `${type} ${quoted(message)}`,
    )
    .join(', ');
  const more = dialogs.length - DIALOGS_NAMED;
  return dialogs.length === 0
    ? ''
    : `The page opened a dialog, which was dismissed (a confirm answers Cancel): ${named}${more > 0 ? ` and ${more} more` : ''}.`;
}

/** Runs an operation's work and adds to its answer, a refusal included, what the page asked meanwhile. */
async function tellingDialogs(
  op: AgentOp,
  work: () => Promise<Done>,
): Promise<Done> {
  try {
    const done = await work();
    return op.dialogs.length === 0
      ? done
      : { ...done, text: `${done.text}\n${dialogNotes(op)}` };
  } catch (error) {
    if (error instanceof AgentError && op.dialogs.length > 0) {
      error.message = `${error.message}\n${dialogNotes(op)}`;
    }
    throw error;
  }
}

async function guarded<T>(
  op: AgentOp,
  work: () => Promise<T>,
  timeoutDetail: () => string,
  limitMs = OP_TIMEOUT_MS,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const interrupted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(new AgentError(op.stopSentence));
    if (op.signal.aborted) {
      onAbort();
    }
    op.signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      reject(
        new AgentTimeoutError(
          `The browser operation took longer than ${limitMs / 1000} s ${timeoutDetail()}`,
        ),
      );
      op.abort();
    }, limitMs);
  });
  const running = work();
  running.catch(() => undefined);
  try {
    return await Promise.race([running, interrupted]);
  } finally {
    clearTimeout(timer);
    if (onAbort !== undefined) {
      op.signal.removeEventListener('abort', onAbort);
    }
  }
}

function waitForLoad(tab: BrowserTab, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const contents = tab.view.webContents;
    const done = (): void => {
      clearTimeout(timer);
      contents.removeListener('did-stop-loading', done);
      contents.removeListener('destroyed', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    contents.on('did-stop-loading', done);
    contents.on('destroyed', done);
  });
}

const UNLOAD_BLOCKED =
  'The page did not navigate: its beforeunload handler blocked leaving (an unsaved-changes guard). Dismiss the unsaved state, or pass force: true.';

/**
 * Watches the main frame for a committed new document (or a same-document
 * navigation when `sameDocument` allows it) and for a failed load seen during
 * this call. A plain-http site the egress proxy could not reach commits as the
 * proxy's own 502, so that one counts as a failure.
 */
function watchNavigation(
  tab: BrowserTab,
  sameDocument: boolean,
): {
  committed: () => boolean;
  failure: () => string | null;
  stop: () => void;
} {
  const contents = tab.view.webContents;
  let committed = false;
  let failure: string | null = null;
  const onNavigate = (
    _event: unknown,
    _url: string,
    httpResponseCode: number,
    httpStatusText: string,
  ): void => {
    const proxyFailure = proxyConnectFailure(httpResponseCode, httpStatusText);
    if (proxyFailure === null) {
      committed = true;
    } else {
      failure = proxyFailure;
    }
  };
  const onInPage = (
    _event: unknown,
    _url: string,
    isMainFrame: boolean,
  ): void => {
    if (sameDocument && isMainFrame) {
      committed = true;
    }
  };
  const onFail = (
    _event: unknown,
    code: number,
    description: string,
    _url: string,
    isMainFrame: boolean,
  ): void => {
    if (isMainFrame && code !== NAVIGATION_ABORTED) {
      // The tab's own error, set first, may know the cause Chromium does not say.
      failure = tab.error?.description ?? description;
    }
  };
  contents.on('did-navigate', onNavigate);
  contents.on('did-navigate-in-page', onInPage);
  contents.on('did-fail-load', onFail);
  return {
    committed: () => committed,
    failure: () => failure,
    stop: () => {
      contents.removeListener('did-navigate', onNavigate);
      contents.removeListener('did-navigate-in-page', onInPage);
      contents.removeListener('did-fail-load', onFail);
    },
  };
}

async function navigateTab(
  ctx: Ctx,
  url: string,
  force: boolean,
): Promise<Done> {
  const contents = ctx.tab.view.webContents;
  const before = contents.getURL();
  const reload = before === url;
  ctx.op.leavesGuardedPage = force;
  const commit = watchNavigation(ctx.tab, !reload);
  const deadline = Date.now() + LOAD_WAIT_MS;
  hearDialogs(ctx.tab);
  try {
    const loaded = waitForLoad(ctx.tab, LOAD_WAIT_MS);
    if (reload) {
      ctx.host.reload(ctx.tab);
    } else {
      ctx.host.loadUrl(ctx.tab, url);
    }
    await loaded;
    while (
      !commit.committed() &&
      commit.failure() === null &&
      !ctx.op.unloadBlocked &&
      contents.isLoading() &&
      Date.now() < deadline
    ) {
      await waitForLoad(ctx.tab, deadline - Date.now());
    }
    await loadsEnd(popupsOf(ctx.host, ctx.tab), deadline - Date.now());
  } finally {
    commit.stop();
  }
  checkOp(ctx.op);
  const failure = commit.failure() ?? ctx.tab.error?.description ?? null;
  if (failure !== null) {
    throw new AgentError(`Could not load ${url}: ${failure}`);
  }
  if (!commit.committed()) {
    if (ctx.op.unloadBlocked) {
      throw new AgentError(UNLOAD_BLOCKED);
    }
    if (contents.isLoading()) {
      throw new AgentError(
        `The page did not load in time: tab ${ctx.tab.id} is still loading ${url}.`,
      );
    }
    if (contents.getURL() !== before) {
      throw new AgentError(
        `Could not load ${url}: the tab shows an error page instead.`,
      );
    }
    throw new AgentError(
      `The page did not navigate: tab ${ctx.tab.id} still shows ${before}.`,
    );
  }
  const shown = contents.getURL() || url;
  return {
    text: reload
      ? `Reloaded tab ${ctx.tab.id} at ${shown}`
      : `Navigated tab ${ctx.tab.id} to ${shown}`,
  };
}

function checkOp(op: AgentOp): void {
  if (op.blockedHost !== null) {
    throw new AgentError(navigationNeedsApproval(op.blockedHost));
  }
  if (op.authBlocked) {
    throw new AgentError(
      'The page asks for a username and password; only the user can sign in to it.',
    );
  }
}

const popupsOf = (host: BrowserAgentHost, tab: BrowserTab): BrowserTab[] =>
  host.listTabs(tab.runId).filter((other) => other.openedFrom === tab);

/** An operation waits for the windows its page opened too, so a redirect in one meets its guard. */
async function loadsEnd(tabs: BrowserTab[], ms: number): Promise<void> {
  await Promise.all(
    tabs
      .filter((tab) => tab.view.webContents.isLoading())
      .map((tab) => waitForLoad(tab, Math.min(ms, SETTLE_LOAD_WAIT_MS))),
  );
}

async function settle(ctx: Ctx): Promise<void> {
  ctx.op.step = 'waiting for the page to settle';
  await sleep(SETTLE_MS);
  await loadsEnd(
    [ctx.tab, ...popupsOf(ctx.host, ctx.tab)],
    SETTLE_LOAD_WAIT_MS,
  );
  checkOp(ctx.op);
}

const staleRef = (ref: string): AgentError =>
  new AgentError(`ref ${ref} is gone — take a new snapshot`);

function nodeError(error: unknown, ref: string): AgentError {
  const message = error instanceof Error ? error.message : String(error);
  if (/box model|not visible|layout/i.test(message)) {
    return new AgentError(
      `ref ${ref} is not visible on the page — scroll to it or take a new snapshot`,
    );
  }
  if (
    /find node|no node|node with given|does not belong|not found/i.test(message)
  ) {
    return staleRef(ref);
  }
  return error instanceof AgentError
    ? error
    : new AgentError(`The browser operation failed: ${message}`);
}

function backendIdOf(tab: BrowserTab, ref: string): number {
  const id = tab.refs.get(ref);
  if (id === undefined) {
    throw staleRef(ref);
  }
  return id;
}

async function centreOf(
  ctx: Ctx,
  backendNodeId: number,
  ref: string,
): Promise<Point> {
  try {
    await ctx.send('DOM.scrollIntoViewIfNeeded', { backendNodeId });
    const { model } = await ctx.send<{ model: { content: number[] } }>(
      'DOM.getBoxModel',
      { backendNodeId },
    );
    const quad = model.content;
    return {
      x: (quad[0]! + quad[2]! + quad[4]! + quad[6]!) / 4,
      y: (quad[1]! + quad[3]! + quad[5]! + quad[7]!) / 4,
    };
  } catch (error) {
    throw nodeError(error, ref);
  }
}

const TWO_FRAMES =
  'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))';

/**
 * Chromium takes input sent to a page that has not drawn yet and drops it, and
 * a page off screen draws only while it is told it is in view, in a window of
 * its own (`BrowserService.park`). A page that still does not draw leaves the
 * operation waiting here, with nothing sent.
 */
async function drawn(ctx: Ctx): Promise<void> {
  const step = 'waiting for the page to draw';
  ctx.atEnd('Emulation.setFocusEmulationEnabled', { enabled: false });
  await ctx.send('Emulation.setFocusEmulationEnabled', { enabled: true }, step);
  await ctx.send(
    'Runtime.evaluate',
    { expression: TWO_FRAMES, awaitPromise: true },
    step,
  );
}

/** Has the user's picking of an element, which goes on, stand aside for `work`. */
function besidePicking<T>(
  { tab, op }: Ctx,
  work: (mark: (at: Point) => Point) => Promise<T>,
): Promise<T> {
  return tab.picker === null
    ? work((at) => at)
    : tab.picker.letAgent(op.signal, work);
}

/** Presses a point of the page: a tap where the page is held at a phone's width. */
function pressAt(ctx: Ctx, point: Point): Promise<void> {
  // Input is placed in the view, which a held width draws larger or smaller than the page is.
  const scale = ctx.tab.viewport?.scale ?? 1;
  return besidePicking(ctx, async (mark) => {
    // A picture of a picked element may still hold up the size the page was given as the operation began.
    await holdPageViewport(ctx.tab, ctx.tab.viewport);
    await sendPress(ctx, mark({ x: point.x * scale, y: point.y * scale }));
  });
}

async function sendPress(ctx: Ctx, at: Point): Promise<void> {
  if (ctx.tab.viewport?.phone === true) {
    await ctx.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [at],
    });
    await ctx.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    return;
  }
  const mouse = { ...at, button: 'left', clickCount: 1 };
  await ctx.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
  await ctx.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...mouse,
  });
  await ctx.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    ...mouse,
  });
}

interface KeySpec {
  key: string;
  code: string;
  keyCode: number;
  text?: string;
  modifiers?: number;
  /** Editing commands the page carries out with the key. */
  commands?: string[];
}

const SHIFT_MODIFIER = 8;

/** The modifier keys a chord may hold, as DevTools counts them. */
const MODIFIERS: ReadonlyMap<string, number> = new Map([
  ['Alt', 1],
  ['Option', 1],
  ['Control', 2],
  ['Ctrl', 2],
  ['Meta', 4],
  ['Command', 4],
  ['Cmd', 4],
  ['Shift', SHIFT_MODIFIER],
]);

/** A US keyboard's punctuation keys: the physical key, its Windows virtual key code, what it types bare and with Shift. */
const PUNCTUATION_KEYS: readonly (readonly [string, number, string])[] = [
  ['Backquote', 192, '`~'],
  ['Minus', 189, '-_'],
  ['Equal', 187, '=+'],
  ['BracketLeft', 219, '[{'],
  ['BracketRight', 221, ']}'],
  ['Backslash', 220, '\\|'],
  ['Semicolon', 186, ';:'],
  ['Quote', 222, '\'"'],
  ['Comma', 188, ',<'],
  ['Period', 190, '.>'],
  ['Slash', 191, '/?'],
];

/** What Shift types on the digit keys, in the digits' order from 0. */
const SHIFTED_DIGITS = ')!@#$%^&*(';

const NAMED_KEYS: Record<string, KeySpec> = {
  Enter: { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
  Escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
  Delete: { key: 'Delete', code: 'Delete', keyCode: 46 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  Home: { key: 'Home', code: 'Home', keyCode: 36 },
  End: { key: 'End', code: 'End', keyCode: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', keyCode: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', keyCode: 34 },
  Space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' },
};

/**
 * A typed character as a key press. A character's own code is not its key's
 * ('.' is 46, which is Delete), so one with no key here goes under none.
 */
function characterSpec(key: string): KeySpec {
  const typed = { key, text: key };
  if (/^[a-z]$/i.test(key)) {
    const upper = key.toUpperCase();
    return { ...typed, code: `Key${upper}`, keyCode: upper.charCodeAt(0) };
  }
  if (/^\d$/.test(key)) {
    return { ...typed, code: `Digit${key}`, keyCode: key.charCodeAt(0) };
  }
  const digit = SHIFTED_DIGITS.indexOf(key);
  if (digit >= 0) {
    return {
      ...typed,
      code: `Digit${digit}`,
      keyCode: `${digit}`.charCodeAt(0),
      modifiers: SHIFT_MODIFIER,
    };
  }
  const found = PUNCTUATION_KEYS.find(([, , both]) => both.includes(key));
  if (found === undefined) {
    return { ...typed, code: '', keyCode: 0 };
  }
  const [code, keyCode, both] = found;
  return {
    ...typed,
    code,
    keyCode,
    ...(both.indexOf(key) === 1 ? { modifiers: SHIFT_MODIFIER } : {}),
  };
}

/** What the key types with Shift held, so `Shift+1` is the `!` a keyboard gives. */
function shifted(key: string): string {
  if (/^\d$/.test(key)) {
    return SHIFTED_DIGITS[Number(key)] ?? key;
  }
  const both = PUNCTUATION_KEYS.find(([, , pair]) => pair[0] === key)?.[2];
  return both?.[1] ?? key.toUpperCase();
}

function chordSpec(chord: string): KeySpec {
  const [, held, key] = /^((?:[A-Za-z]+\+)+)(.+)$/.exec(chord) ?? [];
  if (held === undefined || key === undefined) {
    return keySpec(chord);
  }
  const names = held.split('+').slice(0, -1);
  let modifiers = 0;
  for (const name of names) {
    const modifier = MODIFIERS.get(name);
    if (modifier === undefined) {
      throw new AgentError(
        `Unsupported key "${name}" in "${chord}" — hold Control, Shift, Alt or Meta`,
      );
    }
    modifiers |= modifier;
  }
  const withShift = (modifiers & SHIFT_MODIFIER) !== 0;
  const single = [...key].length === 1;
  const { text, ...spec } = keySpec(
    single ? (withShift ? shifted(key) : key.toLowerCase()) : key,
  );
  const typesNothing = (modifiers & ~SHIFT_MODIFIER) !== 0;
  return {
    ...spec,
    modifiers: modifiers | (spec.modifiers ?? 0),
    ...(typesNothing || text === undefined ? {} : { text }),
    // A key sent from here reaches no menu, where macOS keeps Select All.
    ...(spec.code === 'KeyA' && (modifiers === 2 || modifiers === 4)
      ? { commands: ['selectAll'] }
      : {}),
  };
}

function keySpec(key: string): KeySpec {
  const named = NAMED_KEYS[key];
  if (named !== undefined) {
    return named;
  }
  if ([...key].length === 1) {
    return characterSpec(key);
  }
  throw new AgentError(
    `Unsupported key "${key}" — use Enter, Tab, Escape, Backspace, Delete, an arrow, Home, End, PageUp, PageDown, Space or a single character, with Control+, Shift+, Alt+ or Meta+ before it for a chord`,
  );
}

async function pressKey(ctx: Ctx, key: string): Promise<void> {
  const spec = chordSpec(key);
  await drawn(ctx);
  const base = {
    key: spec.key,
    code: spec.code,
    windowsVirtualKeyCode: spec.keyCode,
    nativeVirtualKeyCode: spec.keyCode,
    ...(spec.modifiers === undefined ? {} : { modifiers: spec.modifiers }),
  };
  ctx.op.key = spec.key;
  await ctx.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    ...base,
    ...(spec.text === undefined ? {} : { text: spec.text }),
    ...(spec.commands === undefined ? {} : { commands: spec.commands }),
  });
  await ctx.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  ctx.op.key = null;
}

function cookieDetails(cookie: BrowserCookieInput): Electron.CookiesSetDetails {
  const url =
    cookie.url ??
    (cookie.domain === undefined
      ? undefined
      : `https://${cookie.domain.replace(/^\./, '')}${cookie.path ?? '/'}`);
  if (url === undefined) {
    throw new AgentError(`Cookie ${cookie.name} needs a url or a domain`);
  }
  return {
    url,
    name: cookie.name,
    value: cookie.value,
    ...(cookie.domain === undefined ? {} : { domain: cookie.domain }),
    ...(cookie.path === undefined ? {} : { path: cookie.path }),
    ...(cookie.secure === undefined ? {} : { secure: cookie.secure }),
    ...(cookie.httpOnly === undefined ? {} : { httpOnly: cookie.httpOnly }),
    ...(cookie.sameSite === undefined ? {} : { sameSite: cookie.sameSite }),
    ...(cookie.expires === undefined ? {} : { expirationDate: cookie.expires }),
  };
}

async function putCookies(
  session: Session,
  cookies: readonly BrowserCookieInput[],
): Promise<void> {
  for (const cookie of cookies) {
    const details = cookieDetails(cookie);
    try {
      await session.cookies.set(details);
    } catch {
      throw new AgentError(`The browser refused cookie ${cookie.name}`);
    }
  }
}

function cookieUrl(cookie: Electron.Cookie): string {
  const host = (cookie.domain ?? '').replace(/^\./, '');
  return `${cookie.secure === true ? 'https' : 'http'}://${host}${cookie.path ?? '/'}`;
}

const domainMatches = (cookieDomain: string, wanted: string): boolean => {
  const cookieHost = cookieDomain.replace(/^\./, '').toLowerCase();
  const wantedHost = wanted.replace(/^\./, '').toLowerCase();
  return cookieHost === wantedHost || cookieHost.endsWith(`.${wantedHost}`);
};

function describeCookie(cookie: Electron.Cookie): string {
  const expiry =
    cookie.expirationDate === undefined
      ? 'session'
      : new Date(cookie.expirationDate * 1000).toISOString();
  const flags = [
    cookie.secure ? 'secure' : null,
    cookie.httpOnly ? 'httpOnly' : null,
    `sameSite=${cookie.sameSite}`,
  ].filter((flag) => flag !== null);
  return `- ${cookie.name} · ${cookie.domain ?? ''} · ${cookie.path ?? '/'} · expires ${expiry} · ${flags.join(' ')} · value length ${cookie.value.length}`;
}

function parseWebUrl(url: string): string {
  if (!isWebUrl(url)) {
    throw new AgentError(`"${url}" is not an http or https address`);
  }
  return new URL(url).href;
}

const PAGE_WIDTHS: Record<
  Extract<BrowserOp, { kind: 'width' }>['width'],
  BrowserPageWidth | null
> = { phone: PHONE_PAGE_WIDTH, desktop: 1280, pane: null };

function widthReply({ id, pageWidth }: BrowserTab): string {
  if (pageWidth === null) {
    return `Tab ${id} follows the width of the browser pane again.`;
  }
  const touch = pageWidth === PHONE_PAGE_WIDTH ? ' as a phone with touch' : '';
  return `Tab ${id} is held at ${pageWidth} px wide${touch} until you or the user change it.`;
}

const TITLE_MAX = 200;

const shortTitle = (title: string): string =>
  title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);

function describeTab(tab: BrowserTab, reader: AgentOp): string {
  const { url, title, host } = shownPage(tab);
  const label = [
    tab.name === null ? null : `"${tab.name}"`,
    tab.color === null ? null : `[${tab.color}]`,
  ].filter((part) => part !== null);
  const page =
    host === null || reader.approves(host)
      ? `${title || '(untitled)'} — ${url || '(blank)'}`
      : `on ${host}, so its title and address are left out. ${navigationNeedsApproval(host)}`;
  return `${tab.id}${label.length === 0 ? '' : ` ${label.join(' ')}`} — ${page}`;
}

function labelReply(
  tabId: string,
  label: BrowserTabLabel,
  kept: readonly BrowserTabLabelField[],
): string {
  const set = [
    label.name === undefined || kept.includes('name')
      ? null
      : `named "${label.name}"`,
    label.color === undefined || kept.includes('color')
      ? null
      : `coloured ${label.color}`,
  ].filter((part) => part !== null);
  const userKept = [
    kept.includes('name') ? 'name' : null,
    kept.includes('color') ? 'colour' : null,
  ].filter((part) => part !== null);
  return [
    set.length === 0 ? null : `Tab ${tabId} ${set.join(' and ')}.`,
    userKept.length === 0
      ? null
      : `The user set this tab's ${userKept.join(' and ')} themselves, so it was kept.`,
  ]
    .filter((part) => part !== null)
    .join(' ');
}

async function openOp(
  host: BrowserAgentHost,
  req: BrowserRequest,
  op: Extract<BrowserOp, { kind: 'open' }>,
): Promise<Done> {
  const url = parseWebUrl(op.url);
  const agentOp = new AgentOp({
    memberName: req.memberName,
    allowedHosts: req.allowedHosts,
    vettedHosts: [new URL(url).hostname, ...host.userHosts(req.runId)],
  });
  let kept: BrowserTab | undefined;
  const timeoutDetail = (): string => {
    kept = host.listTabs(req.runId).find((tab) => tab.op === agentOp);
    return kept === undefined
      ? `while ${agentOp.step}. No tab was opened yet.`
      : `while ${agentOp.step}. Tab ${kept.id} was opened: use it with browser_snapshot or browser_navigate instead of opening another. ${pageState(kept)}`;
  };
  agentOp.step = 'opening the tab';
  try {
    return await tellingDialogs(agentOp, () =>
      guarded(
        agentOp,
        async () => {
          const id = await host.openTab(req.runId, null, {
            openedBy: req.memberName,
            agentOp,
            ...(op.name === undefined ? {} : { name: op.name }),
            ...(op.color === undefined ? {} : { color: op.color }),
            ...(op.ownCookies === undefined
              ? {}
              : {
                  ownCookiesLabel: op.ownCookies.label,
                  beforeLoad: (session: Session) =>
                    putCookies(session, op.ownCookies?.cookies ?? []),
                }),
          });
          const tab = host.getTab(req.runId, id);
          if (tab === undefined) {
            throw new AgentError('The tab was closed before it loaded');
          }
          const giveUpIfAborted = async (): Promise<void> => {
            if (!agentOp.signal.aborted) {
              return;
            }
            if (kept === undefined) {
              await host.closeTab(req.runId, id);
            }
            throw new AgentError(agentOp.stopSentence);
          };
          await giveUpIfAborted();
          const deadline = Date.now() + LOAD_WAIT_MS;
          const loaded = waitForLoad(tab, LOAD_WAIT_MS);
          agentOp.step = LOADING_STEP;
          hearDialogs(tab);
          host.loadUrl(tab, url);
          await loaded;
          await loadsEnd(popupsOf(host, tab), deadline - Date.now());
          await giveUpIfAborted();
          checkOp(agentOp);
          const contents = tab.view.webContents;
          const title = shortTitle(contents.getTitle());
          if (tab.error !== null) {
            return {
              text: `Opened ${url} as tab ${id}, but it did not load: ${tab.error.description}`,
              tab: id,
            };
          }
          return {
            text: `Opened ${contents.getURL() || url} as tab ${id}${title === '' ? '' : ` — ${title}`}`,
            tab: id,
          };
        },
        timeoutDetail,
      ),
    );
  } finally {
    if (kept !== undefined) {
      liveContentsOf(kept.view)?.stop();
    }
    agentOp.end();
  }
}

async function tabOp(
  host: BrowserAgentHost,
  req: BrowserRequest,
  tabId: string,
  vettedHosts: string[],
  work: (ctx: Ctx) => Promise<Done>,
  {
    readsCurrentPage = true,
    action,
    observes = false,
    waits = false,
    limitMs,
  }: {
    readsCurrentPage?: boolean;
    action?: PageAction;
    observes?: boolean;
    waits?: boolean;
    limitMs?: number;
  } = {},
): Promise<Done> {
  const tab = host.getTab(req.runId, tabId);
  if (tab === undefined) {
    throw new AgentError(`No tab ${tabId} in this chat — call browser_tabs`);
  }
  if (tab.op !== null) {
    throw new AgentError(
      `Tab ${tab.id} is busy with another browser call — try again in a moment`,
    );
  }
  const op = new AgentOp({
    memberName: req.memberName,
    allowedHosts: req.allowedHosts,
    vettedHosts: [...vettedHosts, ...host.userHosts(req.runId)],
    observes,
    waits,
  });
  const { host: shown } = shownPage(tab);
  if (readsCurrentPage && shown !== null && !op.approves(shown)) {
    throw new AgentError(navigationNeedsApproval(shown));
  }
  host.attachAgentOp(tab, op);
  if (waits) {
    operations.set(req.id, op);
  }
  let attached: Promise<void> | null = null;
  const endCommands: { method: string; params?: Record<string, unknown> }[] =
    [];
  const effect = (): string[] =>
    action === undefined
      ? []
      : [
          op.sent
            ? `The ${action} was sent to the page and may have taken effect: check it with browser_snapshot before you repeat it.`
            : 'Nothing was sent to the page, so repeating is safe.',
        ];
  /** A load begun before the operation can still bring a host nobody approved. A wait judges each document itself. */
  const refuseUnread = (): void => {
    const unread = waits ? null : unreadableHost(ctx);
    if (unread !== null) {
      throw new AgentError([onUnreadHost(tab, unread), ...effect()].join(' '));
    }
  };
  const ctx: Ctx = {
    host,
    runId: req.runId,
    tab,
    op,
    send: async <T>(
      method: string,
      params?: Record<string, unknown>,
      step?: string,
    ) => {
      op.step = 'attaching to the tab';
      attached ??= ensureAttached(tab);
      await attached;
      if (op.signal.aborted) {
        throw new AgentError(op.stopSentence);
      }
      refuseUnread();
      op.step = step ?? stepOf(method);
      op.sent ||= method.startsWith('Input.');
      try {
        return (await tab.view.webContents.debugger.sendCommand(
          method,
          params,
        )) as T;
      } finally {
        refuseUnread();
      }
    },
    atEnd: (method, params) => {
      endCommands.push(params === undefined ? { method } : { method, params });
    },
  };
  const timeoutDetail = (): string => {
    const unread = unreadableHost(ctx);
    return [
      `while ${op.step}.`,
      ...effect(),
      unread === null ? pageState(tab) : onUnreadHost(tab, unread),
    ].join(' ');
  };
  try {
    const done = await tellingDialogs(op, () =>
      guarded(
        op,
        async () => {
          if (tab.asleep !== null && readsCurrentPage) {
            op.step = LOADING_STEP;
            const loaded = waitForLoad(tab, LOAD_WAIT_MS);
            hearDialogs(tab);
            host.wake(tab);
            await loaded;
            checkOp(op);
          }
          return work(ctx);
        },
        timeoutDetail,
        limitMs,
      ),
    );
    return { ...done, tab: done.tab ?? tab.id };
  } finally {
    operations.delete(req.id);
    const contents = liveContentsOf(tab.view);
    if (contents !== null && endCommands.length > 0) {
      const ended = Promise.allSettled(
        endCommands
          .splice(0)
          .map(({ method, params }) =>
            contents.debugger.sendCommand(method, params),
          ),
      );
      await Promise.race([ended, sleep(END_COMMANDS_MS)]);
    }
    if (op.stopsLoad && op.signal.aborted) {
      liveContentsOf(tab.view)?.stop();
    }
    op.end();
  }
}

async function snapshot(
  ctx: Ctx,
  options: { interactive: boolean; text: boolean },
): Promise<Done> {
  const { nodes } = await ctx.send<{ nodes: AxNode[] }>(
    'Accessibility.getFullAXTree',
  );
  ctx.tab.refs.clear();
  let counter = 0;
  const tree = formatAxTree(
    nodes,
    (backendId) => {
      counter += 1;
      const ref = `e${counter}`;
      ctx.tab.refs.set(ref, backendId);
      return ref;
    },
    { interactiveOnly: options.interactive },
  );
  let pageText: string | null = null;
  if (options.text) {
    const evaluated = await ctx.send<{ result?: RemoteObject }>(
      'Runtime.evaluate',
      {
        expression: 'document.body ? document.body.innerText : ""',
        returnByValue: true,
      },
    );
    pageText =
      typeof evaluated.result?.value === 'string' ? evaluated.result.value : '';
  }
  const { url, title } = shownPage(ctx.tab);
  return {
    text: composeSnapshot({
      url,
      title,
      tree,
      pageText,
    }),
  };
}

async function evaluate(ctx: Ctx, expression: string): Promise<Done> {
  const document = await shownDocument(ctx);
  const response = await ctx
    .send<{
      exceptionDetails?: { text?: string; exception?: RemoteObject };
      result?: RemoteObject & { type?: string };
    }>('Runtime.evaluate', {
      expression,
      ...(document === null ? {} : { uniqueContextId: document.uniqueId }),
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    })
    .catch((error: unknown) => {
      throw error instanceof Error && /uniqueContextId/.test(error.message)
        ? new AgentError(
            'The page changed before the expression ran, so nothing was run — call it again',
          )
        : error;
    });
  if (response.exceptionDetails !== undefined) {
    const details = response.exceptionDetails;
    throw new AgentError(
      `The expression threw: ${details.exception?.description ?? details.text ?? 'unknown error'}`,
    );
  }
  const result = response.result ?? {};
  const rendered =
    result.type === 'undefined'
      ? 'undefined'
      : result.value !== undefined
        ? (JSON.stringify(result.value) ?? 'undefined')
        : (result.description ?? String(result.type));
  await settle(ctx);
  if (byteLength(rendered) > EVALUATE_MAX_BYTES) {
    return {
      text: `${capBytes(rendered, EVALUATE_MAX_BYTES)}\n… result cut at 20 KB`,
    };
  }
  return { text: rendered };
}

type WaitOp = Extract<BrowserOp, { kind: 'waitFor' }>;

const comparable = (text: string): string =>
  text.replace(/\s+/g, ' ').trim().toLowerCase();

const quoted = (text: string): string =>
  `"${text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX)}…` : text}"`;

const TEXT_IS_AS_WANTED = 'met';

/** Answers which of a wait's two texts is not yet as wanted, or that both are. */
function textProbe({ text, gone }: WaitOp): string {
  const literal = (value: string | undefined): string =>
    JSON.stringify(value === undefined ? null : comparable(value));
  return `((wanted, unwanted) => {
    const body = document.body;
    if (!body || document.readyState === 'loading') { return 'loading'; }
    const shown = body.innerText.replace(/\\s+/g, ' ').toLowerCase();
    if (wanted !== null && !shown.includes(wanted)) { return 'absent'; }
    return unwanted !== null && shown.includes(unwanted) ? 'present' : ${JSON.stringify(TEXT_IS_AS_WANTED)};
  })(${literal(text)}, ${literal(gone)})`;
}

interface Evaluated {
  result?: RemoteObject & {
    type?: string;
    subtype?: string;
    unserializableValue?: string;
  };
  exceptionDetails?: { text?: string; exception?: RemoteObject };
}

const thrown = (details: NonNullable<Evaluated['exceptionDetails']>): string =>
  details.exception?.description ?? details.text ?? 'unknown error';

function truthy(result: NonNullable<Evaluated['result']>): boolean {
  if (result.unserializableValue !== undefined) {
    return !['NaN', '-0', '0n'].includes(result.unserializableValue);
  }
  if (result.type === 'object') {
    return result.subtype !== 'null';
  }
  return result.type === 'function' || result.type === 'symbol'
    ? true
    : Boolean(result.value);
}

/**
 * What the document still lacks for the wait's condition, or null when it
 * holds. Every command names the document, so none runs in the one after it.
 */
async function lackingIn(
  ctx: Ctx,
  document: PageDocument,
  wait: WaitOp,
): Promise<string | null> {
  if (wait.text !== undefined || wait.gone !== undefined) {
    const { result, exceptionDetails } = await ctx.send<Evaluated>(
      'Runtime.evaluate',
      {
        expression: textProbe(wait),
        uniqueContextId: document.uniqueId,
        returnByValue: true,
      },
    );
    if (exceptionDetails !== undefined) {
      return `reading the page's text threw ${quoted(thrown(exceptionDetails))}`;
    }
    switch (result?.value) {
      case TEXT_IS_AS_WANTED:
        break;
      case 'loading':
        return 'the page was still loading';
      case 'absent':
        return `the text ${quoted(wait.text ?? '')} was not on the page`;
      case 'present':
        return `the text ${quoted(wait.gone ?? '')} was still on the page`;
      default:
        return "the page's text could not be read";
    }
  }
  if (wait.expression === undefined) {
    return null;
  }
  const { result, exceptionDetails } = await ctx.send<Evaluated>(
    'Runtime.evaluate',
    {
      expression: wait.expression,
      uniqueContextId: document.uniqueId,
      awaitPromise: true,
      objectGroup: WAIT_OBJECT_GROUP,
    },
  );
  if (exceptionDetails !== undefined) {
    return `the expression threw ${quoted(thrown(exceptionDetails))}`;
  }
  return result !== undefined && truthy(result)
    ? null
    : 'the expression was not truthy';
}

/**
 * The page a tab shows, never one still on its way. A blank window belongs to
 * the page that opened it, which may have written into it.
 */
function shownPage(tab: BrowserTab): {
  url: string;
  title: string;
  host: string | null;
} {
  const contents = tab.view.webContents;
  if (tab.asleep !== null) {
    return { ...tab.asleep, host: webHostOf(tab.asleep.url) };
  }
  try {
    const { url: shown, origin } = contents.mainFrame;
    // A page that failed to load goes by the address it was asked for.
    const url = isWebUrl(shown) ? shown : (tab.error?.url ?? shown);
    return {
      url,
      title: contents.getTitle(),
      host: webHostOf(url) ?? webHostOf(origin),
    };
  } catch {
    // With the page gone the address may already be the next one's, the title not.
    const url = contents.getURL();
    return { url, title: '', host: webHostOf(url) };
  }
}

const mayRead = (ctx: Ctx, host: string | null): boolean =>
  ctx.op.approves(host) ||
  (host !== null && ctx.host.userHosts(ctx.runId).includes(host));

/** The tab's host when the chat may not read it, else null. */
function unreadableHost(ctx: Ctx): string | null {
  const { host } = shownPage(ctx.tab);
  return host === null || mayRead(ctx, host) ? null : host;
}

/** The document the tab shows, or null while it has none that runs scripts. */
async function shownDocument(ctx: Ctx): Promise<PageDocument | null> {
  const { frameTree } = await ctx.send<{
    frameTree: { frame: { id: string } };
  }>('Page.getFrameTree', undefined, LOCATING_STEP);
  return debuggerOf(ctx.tab).documents.inFrame(frameTree.frame.id);
}

/** The document the tab shows, when the chat may read it, else why it cannot be read now. */
async function readableDocument(ctx: Ctx): Promise<PageDocument | string> {
  const unread = unreadableHost(ctx);
  if (unread !== null) {
    return `the tab was on ${unread}`;
  }
  const document = await shownDocument(ctx);
  if (document === null) {
    return 'the page was still loading';
  }
  if (mayRead(ctx, document.host)) {
    return document;
  }
  return document.host === null
    ? 'the tab showed no web page'
    : `the tab was on ${document.host}`;
}

const onUnreadHost = (tab: BrowserTab, host: string): string =>
  `Tab ${tab.id} is on ${host}. ${navigationNeedsApproval(host)}.`;

function waitedOn(ctx: Ctx): string {
  const unread = unreadableHost(ctx);
  if (unread !== null) {
    return onUnreadHost(ctx.tab, unread);
  }
  const { url, title, host } = shownPage(ctx.tab);
  const failed =
    ctx.tab.error === null
      ? ''
      : ` The page did not load: ${ctx.tab.error.description}.`;
  const shown = mayRead(ctx, host)
    ? `shows ${url || '(blank)'} — ${shortTitle(title) || '(untitled)'}`
    : 'shows no page of a known site, so its address and title are left out';
  return `Tab ${ctx.tab.id} ${shown}.${failed}`;
}

async function refuseUnparsable(
  ctx: Ctx,
  document: PageDocument,
  expression: string,
): Promise<void> {
  const { exceptionDetails } = await ctx.send<Evaluated>(
    'Runtime.compileScript',
    {
      expression,
      sourceURL: '',
      persistScript: false,
      executionContextId: document.contextId,
    },
  );
  if (exceptionDetails !== undefined) {
    throw new AgentError(
      `The expression does not parse: ${thrown(exceptionDetails)}`,
    );
  }
}

/** A load a wait's expression began still answers to the wait, so a redirect in it meets the guard. */
async function ownLoadsEnd(ctx: Ctx): Promise<void> {
  await sleep(SETTLE_MS);
  await loadsEnd(
    [...(ctx.op.startedLoad ? [ctx.tab] : []), ...popupsOf(ctx.host, ctx.tab)],
    WAIT_LOAD_MS,
  );
  checkOp(ctx.op);
}

/**
 * Asks the page again and again from here, so a page's own timers, which a
 * hidden tab slows, play no part in how soon the condition is seen.
 */
async function waitFor(ctx: Ctx, wait: WaitOp): Promise<Done> {
  const started = Date.now();
  const deadline = started + wait.timeoutMs;
  const answer = async (lacking: string | null): Promise<Done> => {
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    const outcome =
      lacking === null
        ? `Met after ${seconds} s.`
        : `Not met after ${seconds} s: ${lacking}.`;
    if (!ctx.op.observes) {
      await ownLoadsEnd(ctx);
    }
    return { text: `${outcome} ${waitedOn(ctx)}` };
  };
  let parses = wait.expression === undefined;
  const check = async (): Promise<string | null> => {
    const document = await readableDocument(ctx);
    if (typeof document === 'string') {
      return document;
    }
    if (!parses && wait.expression !== undefined) {
      await refuseUnparsable(ctx, document, wait.expression);
      parses = true;
    }
    return lackingIn(ctx, document, wait);
  };
  let expiry: NodeJS.Timeout | undefined;
  const expired = new Promise<undefined>((resolve) => {
    expiry = setTimeout(
      resolve,
      wait.timeoutMs + WAIT_LAST_CHECK_MS,
      undefined,
    );
  });
  const contents = ctx.tab.view.webContents;
  let lacking = 'the page did not answer';
  try {
    for (;;) {
      const checked = check().catch((error: unknown) => {
        if (
          error instanceof AgentError ||
          contents.isDestroyed() ||
          !contents.debugger.isAttached()
        ) {
          throw error;
        }
        // A page that is navigating answers no question; ask the next one.
        return `the last check failed: ${error instanceof Error ? error.message : String(error)}`;
      });
      checked.catch(() => undefined);
      const found = await Promise.race([checked, expired]);
      if (!ctx.op.observes) {
        checkOp(ctx.op);
      }
      if (found === null) {
        return await answer(null);
      }
      lacking = found ?? lacking;
      const left = deadline - Date.now();
      if (found === undefined || left <= 0) {
        return await answer(lacking);
      }
      await sleep(Math.min(WAIT_POLL_MS, left));
      if (ctx.op.signal.aborted) {
        throw new AgentError(ctx.op.stopSentence);
      }
    }
  } finally {
    clearTimeout(expiry);
    if (wait.expression !== undefined && !contents.isDestroyed()) {
      void contents.debugger
        .sendCommand('Runtime.releaseObjectGroup', {
          objectGroup: WAIT_OBJECT_GROUP,
        })
        .catch(() => undefined);
    }
  }
}

async function readConsole(ctx: Ctx): Promise<Done> {
  await ctx.send('Runtime.enable');
  const { documents } = debuggerOf(ctx.tab);
  await Promise.race([documents.hostsAsked(), sleep(CONSOLE_HOSTS_WAIT_MS)]);
  const { shown, withheld } = documents.consoleLines((host) =>
    mayRead(ctx, host),
  );
  const lines =
    shown.length === 0 && withheld === 0
      ? ['No console messages since the browser attached to this tab.']
      : shown;
  return {
    text: [
      ...lines,
      ...(withheld === 0
        ? []
        : [
            `Not shown: ${withheld} message(s) from pages or frames of hosts this chat has not approved.`,
          ]),
    ].join('\n'),
  };
}

interface ScreenshotOptions {
  fullPage: boolean;
  view: boolean;
  width?: number;
  height?: number;
}

interface LayoutMetrics {
  cssContentSize?: { width: number; height: number };
  contentSize: { width: number; height: number };
  cssVisualViewport?: {
    pageX: number;
    pageY: number;
    clientWidth: number;
    clientHeight: number;
  };
}

async function screenshot(ctx: Ctx, options: ScreenshotOptions): Promise<Done> {
  const page = await pageSize(ctx);
  if (page.width === 0 || page.height === 0) {
    throw new AgentError(
      `Tab ${ctx.tab.id} is hidden (viewport ${page.width}×${page.height}), so it cannot be captured — open the address in a new tab with browser_open`,
    );
  }
  const resized = options.width !== undefined || options.height !== undefined;
  if (resized) {
    await resizeViewport(ctx, page, options.width, options.height);
  }
  const area =
    options.fullPage || options.view || resized
      ? captureArea(
          await ctx.send<LayoutMetrics>('Page.getLayoutMetrics'),
          options.fullPage,
        )
      : null;
  const full = await capture(ctx, area, 1, options.fullPage);
  let viewPng: string | undefined;
  if (options.view && area !== null) {
    const ratio = await devicePixelRatio(ctx);
    viewPng =
      ratio > 1 ? await capture(ctx, area, 1 / ratio, options.fullPage) : full;
  }
  if (
    full.length + (viewPng === full ? 0 : (viewPng?.length ?? 0)) >
    BROWSER_SCREENSHOT_MAX_BASE64
  ) {
    throw new AgentError(SCREENSHOT_TOO_LARGE);
  }
  const size =
    area === null
      ? ''
      : ` (${Math.round(area.width)}×${Math.round(area.height)} CSS px)`;
  return {
    text: `Screenshot of tab ${ctx.tab.id}${size} — ${shownPage(ctx.tab).url}`,
    png: full,
    ...(viewPng === undefined ? {} : { viewPng }),
  };
}

function captureArea(
  metrics: LayoutMetrics,
  fullPage: boolean,
): { x: number; y: number; width: number; height: number } {
  if (fullPage) {
    const size = metrics.cssContentSize ?? metrics.contentSize;
    return {
      x: 0,
      y: 0,
      width: size.width,
      height: Math.min(size.height, FULL_PAGE_MAX_HEIGHT),
    };
  }
  const viewport = metrics.cssVisualViewport;
  if (viewport === undefined) {
    const size = metrics.cssContentSize ?? metrics.contentSize;
    return { x: 0, y: 0, width: size.width, height: size.height };
  }
  return {
    x: viewport.pageX,
    y: viewport.pageY,
    width: viewport.clientWidth,
    height: viewport.clientHeight,
  };
}

async function capture(
  ctx: Ctx,
  area: { x: number; y: number; width: number; height: number } | null,
  scale: number,
  fullPage: boolean,
): Promise<string> {
  const params =
    area === null || (!fullPage && scale === 1)
      ? { format: 'png' }
      : {
          format: 'png',
          captureBeyondViewport: fullPage,
          clip: { ...area, scale },
        };
  const { data } = await ctx.send<{ data: string }>(
    'Page.captureScreenshot',
    params,
  );
  if (data.length > BROWSER_SCREENSHOT_MAX_BASE64) {
    throw new AgentError(SCREENSHOT_TOO_LARGE);
  }
  return data;
}

async function devicePixelRatio(ctx: Ctx): Promise<number> {
  const answer = await ctx.send<{ result?: RemoteObject }>('Runtime.evaluate', {
    expression: 'devicePixelRatio',
    returnByValue: true,
  });
  const ratio = answer.result?.value;
  return typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0
    ? ratio
    : 1;
}

interface PageSize {
  width: number | undefined;
  height: number | undefined;
}

async function pageSize(ctx: Ctx): Promise<PageSize> {
  const current = await ctx.send<{ result?: RemoteObject }>(
    'Runtime.evaluate',
    {
      expression: '[innerWidth, innerHeight]',
      returnByValue: true,
    },
  );
  const [width, height] = Array.isArray(current.result?.value)
    ? (current.result.value as unknown[])
    : [];
  return {
    width: typeof width === 'number' ? width : undefined,
    height: typeof height === 'number' ? height : undefined,
  };
}

async function resizeViewport(
  ctx: Ctx,
  page: PageSize,
  width: number | undefined,
  height: number | undefined,
): Promise<void> {
  const { method, params } = pageMetricsCommand(ctx.tab.viewport);
  ctx.atEnd(method, params);
  await ctx.send('Emulation.setDeviceMetricsOverride', {
    width: width ?? page.width ?? 1280,
    height: height ?? page.height ?? 800,
    deviceScaleFactor: 0,
    mobile: false,
  });
  await sleep(RESIZE_SETTLE_MS);
}

async function selectOption(
  ctx: Ctx,
  ref: string,
  values: string[],
): Promise<Done> {
  const backendNodeId = backendIdOf(ctx.tab, ref);
  try {
    const { object } = await ctx.send<{ object: { objectId?: string } }>(
      'DOM.resolveNode',
      { backendNodeId },
    );
    ctx.op.sent = true;
    const response = await ctx.send<{ result?: RemoteObject }>(
      'Runtime.callFunctionOn',
      {
        objectId: object.objectId,
        functionDeclaration: `function (values) {
        if (this.tagName !== 'SELECT') { return null; }
        const wanted = new Set(values);
        for (const option of this.options) {
          option.selected = wanted.has(option.value) || wanted.has(option.label) || wanted.has(option.text.trim());
        }
        this.dispatchEvent(new Event('input', { bubbles: true }));
        this.dispatchEvent(new Event('change', { bubbles: true }));
        return Array.from(this.selectedOptions, (option) => option.text.trim());
      }`,
        arguments: [{ value: values }],
        returnByValue: true,
      },
    );
    const selected = response.result?.value;
    if (!Array.isArray(selected)) {
      throw new AgentError(`ref ${ref} is not a select element`);
    }
    await settle(ctx);
    return {
      text:
        selected.length === 0
          ? 'No option matched; nothing is selected'
          : `Selected: ${selected.map(String).join(', ')}`,
    };
  } catch (error) {
    throw nodeError(error, ref);
  }
}

async function typeInto(
  ctx: Ctx,
  ref: string,
  text: string,
  submit: boolean,
): Promise<Done> {
  const backendNodeId = backendIdOf(ctx.tab, ref);
  try {
    await ctx.send('DOM.focus', { backendNodeId });
  } catch (error) {
    throw nodeError(error, ref);
  }
  try {
    const { object } = await ctx.send<{ object: { objectId?: string } }>(
      'DOM.resolveNode',
      { backendNodeId },
    );
    await ctx.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration:
        'function () { if (typeof this.select === "function") { this.select(); } }',
    });
  } catch {
    // typing still works without selecting the old text
  }
  await ctx.send('Input.insertText', { text });
  if (submit) {
    await pressKey(ctx, 'Enter');
    await settle(ctx);
  }
  return { text: `Typed ${text.length} character(s) into ${ref}` };
}

/** Scrolls the element, or the nearest thing around it that scrolls: a snapshot names a list's rows more often than the list. */
async function scrollElement(ctx: Ctx, ref: string, dy: number): Promise<Done> {
  const backendNodeId = backendIdOf(ctx.tab, ref);
  let moved: unknown;
  try {
    const { object } = await ctx.send<{ object: { objectId?: string } }>(
      'DOM.resolveNode',
      { backendNodeId },
    );
    const answer = await ctx.send<{ result?: RemoteObject }>(
      'Runtime.callFunctionOn',
      {
        objectId: object.objectId,
        functionDeclaration: `function (dy) {
          const page = document.scrollingElement;
          let box = this.nodeType === Node.ELEMENT_NODE ? this : this.parentElement;
          while (box && box !== page && !(box.scrollHeight > box.clientHeight && /auto|scroll|overlay/.test(getComputedStyle(box).overflowY))) {
            box = box.parentElement;
          }
          box ??= page;
          if (!box) { return null; }
          const before = box.scrollTop;
          box.scrollBy({ top: dy, behavior: 'instant' });
          return { by: box.scrollTop - before, page: box === page };
        }`,
        arguments: [{ value: dy }],
        returnByValue: true,
      },
    );
    moved = answer.result?.value;
  } catch (error) {
    throw nodeError(error, ref);
  }
  await settle(ctx);
  if (typeof moved !== 'object' || moved === null || !('by' in moved)) {
    throw new AgentError(`Nothing around ${ref} scrolls`);
  }
  const what =
    'page' in moved && moved.page === true
      ? `the page, since nothing around ${ref} scrolls by itself,`
      : ref;
  return {
    text: `Scrolled ${what} by ${String(moved.by)} px (asked for ${dy})`,
  };
}

async function scroll(
  ctx: Ctx,
  ref: string | undefined,
  dy: number | undefined,
): Promise<Done> {
  if (ref !== undefined && dy !== undefined) {
    return scrollElement(ctx, ref, dy);
  }
  if (ref !== undefined) {
    await centreOf(ctx, backendIdOf(ctx.tab, ref), ref);
    await settle(ctx);
    return { text: `Scrolled ${ref} into view` };
  }
  const amount = dy ?? DEFAULT_SCROLL;
  const moved = await ctx.send<{ result?: { value?: unknown } }>(
    'Runtime.evaluate',
    {
      expression: `(() => { const before = scrollY; scrollBy({ top: ${amount}, behavior: 'instant' }); return scrollY - before; })()`,
      returnByValue: true,
    },
  );
  await settle(ctx);
  const by = moved.result?.value;
  return {
    text:
      typeof by === 'number'
        ? `Scrolled by ${by} px (asked for ${amount})`
        : `Scrolled by ${amount} px`,
  };
}

async function cookieSession(
  host: BrowserAgentHost,
  req: BrowserRequest,
  tabId: string | undefined,
): Promise<Session> {
  if (tabId === undefined) {
    return host.chatSession(req.runId);
  }
  const tab = host.getTab(req.runId, tabId);
  if (tab === undefined) {
    throw new AgentError(`No tab ${tabId} in this chat — call browser_tabs`);
  }
  return tab.session;
}

/** Draws in a hidden window until the request is cancelled. */
async function drawHidden<T>(
  id: string,
  draw: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const given = new AbortController();
  operations.set(id, given);
  try {
    return await draw(given.signal);
  } catch (error) {
    if (error instanceof ArtifactPreviewTimeoutError) {
      throw new AgentTimeoutError(error.message);
    }
    throw error;
  } finally {
    operations.delete(id);
  }
}

async function execute(
  host: BrowserAgentHost,
  req: BrowserRequest,
  op: BrowserOp,
): Promise<Done> {
  switch (op.kind) {
    case 'artifactPreview':
      return {
        text: '',
        shots: await drawHidden(req.id, (signal) =>
          host.previewArtifact(op.pages, signal),
        ),
      };
    case 'pluginPicture': {
      const { kind: _kind, ...page } = op;
      const { png, height } = await drawHidden(req.id, (signal) =>
        host.picturePlugin(page, signal),
      );
      return { text: '', png, pictureHeight: height };
    }
    // Not a tab's: the daemon runs no git, and this is its one line to main.
    case 'codeStamp':
      return {
        text: JSON.stringify(await readCodeStamp(op.folder, op.touchedSince)),
      };
    case 'open':
      return openOp(host, req, op);
    case 'navigate': {
      const url = parseWebUrl(op.url);
      return tabOp(
        host,
        req,
        op.tab,
        [new URL(url).hostname],
        (ctx) => navigateTab(ctx, url, op.force === true),
        { readsCurrentPage: false },
      );
    }
    case 'snapshot':
      return tabOp(host, req, op.tab, [], (ctx) =>
        snapshot(ctx, { interactive: op.interactive, text: op.text }),
      );
    case 'click':
      return tabOp(
        host,
        req,
        op.tab,
        [],
        async (ctx) => {
          const backendNodeId = backendIdOf(ctx.tab, op.ref);
          await drawn(ctx);
          await pressAt(ctx, await centreOf(ctx, backendNodeId, op.ref));
          await settle(ctx);
          return { text: `Clicked ${op.ref}` };
        },
        { action: 'click' },
      );
    case 'type':
      return tabOp(
        host,
        req,
        op.tab,
        [],
        (ctx) => typeInto(ctx, op.ref, op.text, op.submit),
        { action: 'typing' },
      );
    case 'press':
      return tabOp(
        host,
        req,
        op.tab,
        [],
        async (ctx) => {
          await pressKey(ctx, op.key);
          await settle(ctx);
          return { text: `Pressed ${op.key}` };
        },
        { action: 'key press' },
      );
    case 'select':
      return tabOp(
        host,
        req,
        op.tab,
        [],
        (ctx) => selectOption(ctx, op.ref, op.values),
        { action: 'selection' },
      );
    case 'scroll':
      return tabOp(host, req, op.tab, [], (ctx) => scroll(ctx, op.ref, op.dy));
    case 'screenshot':
      return tabOp(host, req, op.tab, [], (ctx) =>
        besidePicking(ctx, () =>
          screenshot(ctx, {
            fullPage: op.fullPage,
            view: op.view,
            ...(op.width === undefined ? {} : { width: op.width }),
            ...(op.height === undefined ? {} : { height: op.height }),
          }),
        ),
      );
    case 'console':
      return tabOp(host, req, op.tab, [], readConsole);
    case 'evaluate':
      return tabOp(host, req, op.tab, [], (ctx) =>
        evaluate(ctx, op.expression),
      );
    case 'waitFor':
      return tabOp(host, req, op.tab, [], (ctx) => waitFor(ctx, op), {
        observes: op.expression === undefined,
        waits: true,
        limitMs: op.timeoutMs + WAIT_ANSWER_MS,
      });
    case 'tabs': {
      const tabs = host.listTabs(req.runId);
      if (tabs.length === 0) {
        return { text: 'No tabs are open in this chat.' };
      }
      const active = host.activeTabId(req.runId);
      const reader = new AgentOp({
        memberName: req.memberName,
        allowedHosts: req.allowedHosts,
        vettedHosts: host.userHosts(req.runId),
      });
      return {
        text: tabs
          .map((tab) => {
            const notes = [
              tab.id === active ? 'active' : null,
              tab.openedBy === null ? null : `opened by ${tab.openedBy}`,
              tab.ownCookiesLabel === null
                ? null
                : `own cookies: ${tab.ownCookiesLabel}`,
              tab.pageWidth === null ? null : `${tab.pageWidth} px wide`,
            ].filter((note) => note !== null);
            return `${describeTab(tab, reader)}${notes.length === 0 ? '' : ` (${notes.join(', ')})`}`;
          })
          .join('\n'),
      };
    }
    case 'width':
      return tabOp(
        host,
        req,
        op.tab,
        [],
        async (ctx) => {
          ctx.op.step = 'resizing the page';
          await besidePicking(ctx, async () => {
            await host.setPageWidth(
              req.runId,
              ctx.tab.id,
              PAGE_WIDTHS[op.width],
            );
            await sleep(RESIZE_SETTLE_MS);
          });
          return { text: widthReply(ctx.tab) };
        },
        { readsCurrentPage: false },
      );
    case 'label': {
      if (host.getTab(req.runId, op.tab) === undefined) {
        throw new AgentError(
          `No tab ${op.tab} in this chat — call browser_tabs`,
        );
      }
      if (op.name === undefined && op.color === undefined) {
        throw new AgentError('Give a name, a color or both');
      }
      const label: BrowserTabLabel = {
        ...(op.name === undefined ? {} : { name: op.name }),
        ...(op.color === undefined ? {} : { color: op.color }),
      };
      const kept = host.labelTab(req.runId, op.tab, label, 'agent');
      return { text: labelReply(op.tab, label, kept), tab: op.tab };
    }
    case 'close': {
      const tab = host.getTab(req.runId, op.tab);
      if (tab === undefined) {
        throw new AgentError(
          `No tab ${op.tab} in this chat — call browser_tabs`,
        );
      }
      // The tab beside it would take the user's next click.
      if (tab.picker !== null) {
        throw new AgentError(
          `The user is selecting an element in tab ${op.tab}, so it was left open — close it later`,
        );
      }
      await host.closeTab(req.runId, op.tab);
      return { text: `Closed tab ${op.tab}` };
    }
    case 'setCookies': {
      const session = await cookieSession(host, req, op.tab);
      await putCookies(session, op.cookies);
      return {
        text: `Set ${op.cookies.length} cookie(s)`,
        ...(op.tab === undefined ? {} : { tab: op.tab }),
      };
    }
    case 'getCookies': {
      const session = await cookieSession(host, req, op.tab);
      const cookies = await session.cookies.get(
        op.url === undefined ? {} : { url: op.url },
      );
      return {
        text:
          cookies.length === 0
            ? 'No cookies.'
            : cookies.map(describeCookie).join('\n'),
        ...(op.tab === undefined ? {} : { tab: op.tab }),
      };
    }
    case 'clearCookies': {
      const session = await cookieSession(host, req, op.tab);
      if (op.domain === undefined) {
        const all = await session.cookies.get({});
        await session.clearStorageData({ storages: ['cookies'] });
        return { text: `Cleared ${all.length} cookie(s)` };
      }
      const wanted = op.domain;
      const matching = (await session.cookies.get({})).filter((cookie) =>
        domainMatches(cookie.domain ?? '', wanted),
      );
      for (const cookie of matching) {
        await session.cookies.remove(cookieUrl(cookie), cookie.name);
      }
      return { text: `Cleared ${matching.length} cookie(s) for ${wanted}` };
    }
  }
}

function requestIdOf(raw: unknown): string {
  if (typeof raw === 'object' && raw !== null && 'id' in raw) {
    const id = raw.id;
    return typeof id === 'string' ? id : '';
  }
  return '';
}

/** The operations given up with the window that relayed them. */
const ENDS_WITH_SENDER: ReadonlySet<BrowserOp['kind']> = new Set([
  'waitFor',
  'artifactPreview',
  'pluginPicture',
]);

/** What draws in a window of its own or reads a folder: the chat's tabs are none of its business. */
const WORKS_WITHOUT_TABS: ReadonlySet<BrowserOp['kind']> = new Set([
  'artifactPreview',
  'pluginPicture',
  'codeStamp',
]);

/** An operation given up meanwhile never starts. */
async function bringTabsBack(
  host: BrowserAgentHost,
  { id, runId }: BrowserRequest,
): Promise<void> {
  let givenUp = false;
  operations.set(id, {
    abort: () => {
      givenUp = true;
    },
  });
  try {
    await host.restoreTabs(runId);
  } finally {
    operations.delete(id);
  }
  if (givenUp) {
    throw new AgentError(AGENT_STOP_SENTENCE);
  }
}

/** Runs one operation the daemon relayed and answers the reply it sends back to `sender`. */
export async function runBrowserAgentRequest(
  host: BrowserAgentHost,
  raw: unknown,
  sender?: WebContents,
): Promise<BrowserReply> {
  const parsed = browserRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      id: requestIdOf(raw),
      ok: false,
      error: parsed.error.issues
        .map(
          (issue) => `${issue.path.join('.') || 'request'}: ${issue.message}`,
        )
        .join('; '),
    };
  }
  const request = parsed.data;
  const unwatch =
    sender !== undefined && ENDS_WITH_SENDER.has(request.op.kind)
      ? cancelWithSender(sender, request.id)
      : null;
  try {
    if (!WORKS_WITHOUT_TABS.has(request.op.kind)) {
      await bringTabsBack(host, request);
    }
    const done = await execute(host, request, request.op);
    return { id: request.id, ok: true, ...done };
  } catch (error) {
    if (error instanceof AgentTimeoutError) {
      return {
        id: request.id,
        ok: false,
        error: error.message,
        failure: 'timeout',
      };
    }
    if (error instanceof AgentError) {
      return { id: request.id, ok: false, error: error.message };
    }
    return {
      id: request.id,
      ok: false,
      error: `The browser operation failed: ${error instanceof Error ? error.message : String(error)}`,
      failure: 'internal',
    };
  } finally {
    unwatch?.();
  }
}
