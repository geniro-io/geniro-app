import type { BrowserWindow } from 'electron';

/**
 * A stand booted for agents sets this so its window never reaches the screen:
 * a window that is never shown still paints, reads `visible` and answers CDP,
 * while showing or focusing one is what takes the user's focus.
 */
export const HEADLESS_ENV = 'GENIRO_UI_HEADLESS';

export type PresentedWindow = Pick<
  BrowserWindow,
  'isDestroyed' | 'isMinimized' | 'restore' | 'show' | 'focus'
>;

let headless = false;

export function readHeadless(
  env: Record<string, string | undefined>,
  isPackaged: boolean,
): boolean {
  return !isPackaged && env[HEADLESS_ENV] === '1';
}

export function setHeadless(value: boolean): void {
  headless = value;
}

export function showWindow(win: PresentedWindow): void {
  if (!headless && !win.isDestroyed()) {
    win.show();
  }
}

export function raiseWindow(win: PresentedWindow): void {
  if (headless || win.isDestroyed()) {
    return;
  }
  // On macOS `show`/`focus` raise a minimized window without un-minimizing it.
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
}
