import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  focused: null as unknown,
  showMessageBox: vi.fn(),
}));

vi.mock('electron', () => ({
  BrowserWindow: {
    getFocusedWindow: () => null,
    fromWebContents: () => ({ id: 1 }),
  },
  dialog: { showMessageBox: h.showMessageBox },
  webContents: { getFocusedWebContents: () => h.focused },
}));

import type { BrowserTab } from './browser/browser-service';
import { reloadFocused } from './window-reload';

const contentsOf = () => ({
  id: 7,
  isDestroyed: () => false,
  reload: vi.fn(),
  reloadIgnoringCache: vi.fn(),
});

const targets = (tab: BrowserTab | null, terminals: number) => {
  const browser = { tabInUse: vi.fn(() => tab), reload: vi.fn() };
  return {
    browser,
    targets: {
      browser: () => browser,
      terminals: { countOwnedBy: (id: number) => (id === 7 ? terminals : 0) },
    },
  };
};

describe('reloadFocused', () => {
  let contents: ReturnType<typeof contentsOf>;

  beforeEach(() => {
    contents = contentsOf();
    h.focused = contents;
    h.showMessageBox.mockReset();
  });

  it.each([false, true])(
    'reloads the browser page the user is in, never the window with its terminals (ignoring the cache: %s)',
    async (ignoreCache) => {
      const tab = { id: 't1' } as BrowserTab;
      const { browser, targets: given } = targets(tab, 2);

      await reloadFocused(given, ignoreCache);

      expect(browser.reload).toHaveBeenCalledWith(tab, ignoreCache);
      expect(contents.reload).not.toHaveBeenCalled();
      expect(contents.reloadIgnoringCache).not.toHaveBeenCalled();
      expect(h.showMessageBox).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['Cancel keeps the window and its terminals', 1, 0],
    ['Reload reloads it', 0, 1],
  ])(
    'asks before a reload that ends open terminals: %s',
    async (_case, response, reloads) => {
      h.showMessageBox.mockResolvedValue({ response });

      await reloadFocused(targets(null, 1).targets, false);

      expect(h.showMessageBox).toHaveBeenCalledOnce();
      expect(contents.reload).toHaveBeenCalledTimes(reloads);
    },
  );

  it('asks once however often the keys are pressed', async () => {
    let answer = (_: { response: number }): void => {};
    h.showMessageBox.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const given = targets(null, 1).targets;

    const first = reloadFocused(given, false);
    await reloadFocused(given, false);
    answer({ response: 0 });
    await first;

    expect(h.showMessageBox).toHaveBeenCalledOnce();
    expect(contents.reload).toHaveBeenCalledOnce();
  });

  it('reloads a window without terminals at once', async () => {
    await reloadFocused(targets(null, 0).targets, true);

    expect(h.showMessageBox).not.toHaveBeenCalled();
    expect(contents.reloadIgnoringCache).toHaveBeenCalledOnce();
  });
});
