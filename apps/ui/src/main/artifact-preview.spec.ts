import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';
import { describe, expect, it, vi } from 'vitest';

import {
  type ArtifactPreviewDeps,
  isArtifactPreviewSender,
  readScan,
  refusingPreviewSenders,
  renderArtifactPreview,
} from './artifact-preview';

const ORIGIN = 'http://127.0.0.1:47615';
const PAGES = {
  light: `/v1/artifacts/preview/0f8fad5b-d9cb-469f-a165-70867728950e?key=${'a'.repeat(64)}`,
  dark: `/v1/artifacts/preview/1f8fad5b-d9cb-469f-a165-70867728950e?key=${'b'.repeat(64)}`,
};

interface Navigation {
  isMainFrame?: boolean;
  url: string;
  prevented: boolean;
  preventDefault: () => void;
}

/** A hidden window double: the listeners and handlers its guards install, and what its page answers. */
function fakeWindow(answers: unknown[] = []) {
  const listeners = new Map<string, ((...args: unknown[]) => void)[]>();
  let openHandler: ((details: { url: string }) => { action: string }) | null =
    null;
  const mainFrame = { framesInSubtree: [] as unknown[] };
  mainFrame.framesInSubtree.push(mainFrame);
  const contents = {
    on: (name: string, listener: (...args: unknown[]) => void) => {
      listeners.set(name, [...(listeners.get(name) ?? []), listener]);
      return contents;
    },
    getURL: () => 'file:///app/renderer/index.html',
    setWindowOpenHandler: (handler: typeof openHandler) => {
      openHandler = handler;
    },
    executeJavaScript: vi.fn(() => Promise.resolve(answers.shift() ?? null)),
    capturePage: vi.fn(),
    mainFrame,
  };
  const win = {
    webContents: contents,
    setContentSize: vi.fn(),
    isDestroyed: () => false,
    destroy: vi.fn(),
  };
  const navigate = (
    event: string,
    url: string,
    isMainFrame?: boolean,
  ): boolean => {
    const navigation: Navigation = {
      isMainFrame,
      url,
      prevented: false,
      preventDefault: () => {
        navigation.prevented = true;
      },
    };
    for (const listener of listeners.get(event) ?? []) {
      if (event === 'will-frame-navigate' || isMainFrame === false) {
        listener(navigation);
      } else {
        listener(navigation, url);
      }
    }
    return navigation.prevented;
  };
  return {
    win: win as unknown as BrowserWindow,
    contents: contents as unknown as WebContents,
    destroy: win.destroy,
    listeners,
    navigate,
    openWindow: (url: string) => openHandler?.({ url }),
  };
}

function depsFor(
  windows: ReturnType<typeof fakeWindow>[],
  load: ArtifactPreviewDeps['load'] = () => undefined,
): ArtifactPreviewDeps {
  let next = 0;
  return {
    daemonOrigin: () => ORIGIN,
    openWindow: () => {
      const window = windows[next];
      next += 1;
      if (window === undefined) {
        throw new Error('no window left');
      }
      return window.win;
    },
    load,
  };
}

describe('renderArtifactPreview', () => {
  it('locks each window down before the renderer loads in it', async () => {
    const windows = [fakeWindow(), fakeWindow()];
    const atLoad: string[][] = [];
    const deps = depsFor(windows, (win) => {
      const window = windows.find((each) => each.win === win);
      atLoad.push([...(window?.listeners.keys() ?? [])].sort());
      throw new Error('stop after the load');
    });

    await expect(renderArtifactPreview(deps, PAGES)).rejects.toThrow(
      'stop after the load',
    );

    expect(atLoad).toEqual([
      ['will-frame-navigate', 'will-navigate', 'will-redirect'],
      ['will-frame-navigate', 'will-navigate', 'will-redirect'],
    ]);
    for (const window of windows) {
      expect(isArtifactPreviewSender(window.contents)).toBe(true);
      expect(window.destroy).toHaveBeenCalled();
    }
  });

  it('keeps the page frame on the one page it was given and opens nothing outside', async () => {
    const window = fakeWindow();
    await expect(
      renderArtifactPreview(
        depsFor([window, fakeWindow()], () => {
          throw new Error('stop');
        }),
        PAGES,
      ),
    ).rejects.toThrow('stop');
    const own = `${ORIGIN}${PAGES.light}`;

    expect(window.navigate('will-frame-navigate', own, false)).toBe(false);
    expect(
      window.navigate(
        'will-frame-navigate',
        'http://127.0.0.1:9/escape',
        false,
      ),
    ).toBe(true);
    expect(
      window.navigate('will-frame-navigate', `${ORIGIN}${PAGES.dark}`, false),
    ).toBe(true);
    expect(
      window.navigate('will-redirect', 'https://example.com/landing', false),
    ).toBe(true);
    expect(window.navigate('will-navigate', 'https://example.com/')).toBe(true);
    expect(window.navigate('will-redirect', 'https://example.com/')).toBe(true);
    expect(window.openWindow('https://example.com/')).toEqual({
      action: 'deny',
    });
  });

  it('fails rather than answer a clean scan when the page frame is missing', async () => {
    const drawn = ['420', '13,13,13'];
    const windows = [fakeWindow([drawn, true]), fakeWindow([drawn, true])];

    await expect(
      renderArtifactPreview(depsFor(windows), PAGES),
    ).rejects.toThrow("the page's frame is not in the preview window");
    for (const window of windows) {
      expect(window.destroy).toHaveBeenCalled();
    }
  });
});

describe('refusingPreviewSenders', () => {
  it('refuses every call a preview window makes and passes the others through', async () => {
    const preview = fakeWindow();
    await expect(
      renderArtifactPreview(
        depsFor([preview, fakeWindow()], () => {
          throw new Error('stop');
        }),
        PAGES,
      ),
    ).rejects.toThrow('stop');
    const handler = vi.fn((_event: IpcMainInvokeEvent, path: string) => path);
    const guarded = refusingPreviewSenders(handler);
    const from = (sender: WebContents): IpcMainInvokeEvent =>
      ({ sender }) as unknown as IpcMainInvokeEvent;

    expect(() => guarded(from(preview.contents), '/tmp/a')).toThrow(
      'a page preview window may not call the app',
    );
    expect(guarded(from(fakeWindow().contents), '/tmp/a')).toBe('/tmp/a');
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('readScan', () => {
  it('keeps only well-formed findings and counts the rest the page reported', () => {
    expect(
      readScan({
        findings: [
          {
            text: 'Totals',
            color: '#ededed',
            ground: '#ffffff',
            ratio: 1.17,
            where: null,
          },
          { text: 'bad', ratio: 'low' },
        ],
        more: 2,
        unscored: {
          count: 3,
          examples: [
            { text: 'Launch day', why: 'over a picture or another box' },
            { text: 'odd', why: 7 },
          ],
        },
      }),
    ).toEqual({
      findings: [
        {
          text: 'Totals',
          color: '#ededed',
          ground: '#ffffff',
          ratio: 1.17,
          where: null,
        },
      ],
      more: 2,
      unscored: {
        count: 3,
        examples: [
          { text: 'Launch day', why: 'over a picture or another box' },
        ],
      },
    });
  });

  it('reads a scan that left out its unscored texts as having none', () => {
    expect(readScan({ findings: [], more: 0 }).unscored).toEqual({
      count: 0,
      examples: [],
    });
  });
});
