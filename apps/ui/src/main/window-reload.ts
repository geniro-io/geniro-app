import { BrowserWindow, dialog, type WebContents, webContents } from 'electron';

import type { BrowserService } from './browser/browser-service';
import type { TerminalSessions } from './terminal-sessions';

export interface ReloadTargets {
  browser: () => Pick<BrowserService, 'tabInUse' | 'reload'> | null;
  terminals: Pick<TerminalSessions, 'countOwnedBy'>;
}

const asking = new WeakSet<WebContents>();

/**
 * View → Reload and Force Reload. In the in-app browser they reload its page,
 * as in any browser; elsewhere they reload the window, which ends the shells
 * it shows, so that is asked first.
 */
export async function reloadFocused(
  { browser, terminals }: ReloadTargets,
  ignoreCache: boolean,
): Promise<void> {
  const contents =
    webContents.getFocusedWebContents() ??
    BrowserWindow.getFocusedWindow()?.webContents;
  if (contents === undefined || asking.has(contents)) {
    return;
  }
  const service = browser();
  const tab = service?.tabInUse(contents) ?? null;
  if (service !== null && tab !== null) {
    service.reload(tab, ignoreCache);
    return;
  }
  if (!(await mayEndTerminals(contents, terminals.countOwnedBy(contents.id)))) {
    return;
  }
  if (contents.isDestroyed()) {
    return;
  }
  if (ignoreCache) {
    contents.reloadIgnoringCache();
  } else {
    contents.reload();
  }
}

async function mayEndTerminals(
  contents: WebContents,
  open: number,
): Promise<boolean> {
  if (open === 0) {
    return true;
  }
  const options = {
    type: 'question' as const,
    buttons: ['Reload', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: 'Reload Geniro?',
    detail:
      open === 1
        ? 'The open terminal will be closed and whatever runs in it will stop.'
        : `${open} open terminals will be closed and whatever runs in them will stop.`,
  };
  const window = BrowserWindow.fromWebContents(contents);
  asking.add(contents);
  try {
    const { response } = await (window === null
      ? dialog.showMessageBox(options)
      : dialog.showMessageBox(window, options));
    return response === 0;
  } finally {
    asking.delete(contents);
  }
}
