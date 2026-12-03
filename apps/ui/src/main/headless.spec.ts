import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  type PresentedWindow,
  raiseWindow,
  readHeadless,
  setHeadless,
  showWindow,
} from './headless';

function fakeWindow(
  overrides: Partial<PresentedWindow> = {},
): PresentedWindow & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    isDestroyed: () => false,
    isMinimized: () => false,
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
    ...overrides,
  };
}

afterEach(() => setHeadless(false));

describe('readHeadless', () => {
  it('is on only for GENIRO_UI_HEADLESS=1 in an unpackaged app', () => {
    expect(readHeadless({ GENIRO_UI_HEADLESS: '1' }, false)).toBe(true);
    expect(readHeadless({ GENIRO_UI_HEADLESS: '0' }, false)).toBe(false);
    expect(readHeadless({}, false)).toBe(false);
  });

  it('is never on in a packaged app', () => {
    expect(readHeadless({ GENIRO_UI_HEADLESS: '1' }, true)).toBe(false);
  });
});

describe('showWindow and raiseWindow', () => {
  it('show, and raise un-minimizing first, while headed', () => {
    const shown = fakeWindow();
    showWindow(shown);
    expect(shown.calls).toEqual(['show']);

    const raised = fakeWindow({ isMinimized: () => true });
    raiseWindow(raised);
    expect(raised.calls).toEqual(['restore', 'show', 'focus']);
  });

  it('leave the window untouched while headless', () => {
    setHeadless(true);
    const win = fakeWindow({ isMinimized: () => true });

    showWindow(win);
    raiseWindow(win);

    expect(win.calls).toEqual([]);
  });

  it('leave a destroyed window alone', () => {
    const win = fakeWindow({ isDestroyed: () => true });

    showWindow(win);
    raiseWindow(win);

    expect(win.calls).toEqual([]);
  });
});

describe('the main process', () => {
  it('shows, restores and focuses windows only through this module', () => {
    const root = __dirname;
    const offenders = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter(
        (path) =>
          path.endsWith('.ts') &&
          !path.endsWith('.spec.ts') &&
          !path.includes('__tests__') &&
          path !== 'headless.ts',
      )
      .flatMap((path) =>
        readFileSync(join(root, path), 'utf8')
          .split('\n')
          .filter(
            (line) =>
              /(?<!\bthis)\.(show|showInactive|focus|restore|moveTop)\(/.test(
                line,
              ) &&
              !(
                path.endsWith('notifier.ts') && line.includes('banner.show(')
              ) &&
              !(
                path.endsWith('browser-service.ts') &&
                line.includes('webContents.focus(')
              ),
          )
          .map((line) => `${path}: ${line.trim()}`),
      );

    expect(offenders).toEqual([]);
  });
});
