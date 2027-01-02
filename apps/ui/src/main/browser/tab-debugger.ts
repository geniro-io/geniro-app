import type { BrowserTab } from './browser-service';
import { PageDocuments } from './page-documents';
import { webHostOf } from './web-address';

export interface TabDebugger {
  bound: boolean;
  enabled: boolean;
  hearsDialogs: boolean;
  documents: PageDocuments;
}

const debuggers = new WeakMap<BrowserTab, TabDebugger>();

export function debuggerOf(tab: BrowserTab): TabDebugger {
  let state = debuggers.get(tab);
  if (state === undefined) {
    state = {
      bound: false,
      enabled: false,
      hearsDialogs: false,
      documents: new PageDocuments((method, params) =>
        tab.view.webContents.debugger.sendCommand(method, params),
      ),
    };
    debuggers.set(tab, state);
  }
  return state;
}

/**
 * Closes a dialog the page opened while an agent drives the tab: until it is
 * answered the page runs nothing, so neither the operation nor Stop could end.
 * One that opens at any other time, or under an operation that only watches,
 * is the user's, and leaving a page has its own guard (`will-prevent-unload`).
 */
function closeDialog(tab: BrowserTab, params: Record<string, unknown>): void {
  const { op } = tab;
  const type = String(params.type);
  if (op === null || op.observes || type === 'beforeunload') {
    return;
  }
  // The text is the page's own: an agent may read it only where it may read the page.
  const message = op.approves(webHostOf(String(params.url ?? '')))
    ? String(params.message ?? '')
    : null;
  op.dialogs.push({ type, message });
  const contents = tab.view.webContents;
  contents.debugger
    .sendCommand('Page.handleJavaScriptDialog', { accept: false })
    .then(() => {
      // Electron leaves its own box for the answered dialog open until told; only it listens to this event.
      setImmediate(() => contents.emit('-cancel-dialogs'));
    })
    .catch(() => undefined);
}

/**
 * Attaches the tab's one debugger, shared by an agent's operations, the page's
 * width and the element picker. Throws when Chromium refuses it.
 */
export function attachDebugger(tab: BrowserTab): TabDebugger {
  const contents = tab.view.webContents;
  const state = debuggerOf(tab);
  const dbg = contents.debugger;
  if (!state.bound) {
    state.bound = true;
    dbg.on('message', (_event, method, params: Record<string, unknown>) => {
      state.documents.hear(method, params);
      if (method === 'Page.javascriptDialogOpening') {
        closeDialog(tab, params);
      }
    });
    dbg.on('detach', () => {
      state.enabled = false;
      state.hearsDialogs = false;
      state.documents.forget();
    });
  }
  if (!dbg.isAttached()) {
    state.enabled = false;
    state.hearsDialogs = false;
    state.documents.forget();
    try {
      dbg.attach('1.3');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/already attached/i.test(message)) {
        throw new Error(`Could not attach to the tab: ${message}`, {
          cause: error,
        });
      }
    }
  }
  if (!state.hearsDialogs) {
    state.hearsDialogs = true;
    // Not awaited: it takes effect at once, and a page not loaded yet answers late.
    dbg.sendCommand('Page.enable').catch(() => {
      state.hearsDialogs = false;
    });
  }
  return state;
}
