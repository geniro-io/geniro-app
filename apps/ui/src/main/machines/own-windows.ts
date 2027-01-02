import { BrowserWindow, type WebContents } from 'electron';

const machineContents = new WeakSet<WebContents>();

export function markMachineContents(contents: WebContents): void {
  machineContents.add(contents);
}

/** Whether these contents show another machine's page, which is told nothing and never asks for the user's certificates. */
export function isMachineContents(contents: WebContents): boolean {
  return machineContents.has(contents);
}

/**
 * The windows whose page is this app's own: the only ones main asks or tells
 * anything. The daemon's handle, with its token, goes to each of them.
 */
export function ownWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter(
    (win) => !win.isDestroyed() && !machineContents.has(win.webContents),
  );
}
