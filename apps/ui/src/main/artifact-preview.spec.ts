import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ARTIFACT_PREVIEW_DEADLINE_MS,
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

const PICTURE = {
  getSize: () => ({ width: 600, height: 400 }),
  toPNG: () => Buffer.from('png'),
};

const CLEAN_SCAN = {
  findings: [],
  more: 0,
  unscored: { count: 0, examples: [] },
};

const NOTHING_PENDING = { images: 0, libraries: [], components: [] };

const stuck = (): Promise<never> =>
  new Promise<never>(() => {
    /* never settles */
  });

interface PageWindow {
  win: BrowserWindow;
  destroy: ReturnType<typeof vi.fn>;
}

/**
 * A window whose renderer answers each poll for the preview marks
 * (`[height, ground, reported height, height changes]`) with `marks`, and
 * whose page frame answers its scripts in order.
 */
function pageWindow(
  theme: 'light' | 'dark',
  options: {
    marks: () => Promise<unknown>;
    frame?: unknown[] | null;
    capture?: () => Promise<unknown>;
  },
): PageWindow {
  const answers = options.frame === null ? null : [...(options.frame ?? [])];
  const mainFrame = { framesInSubtree: [] as unknown[] };
  mainFrame.framesInSubtree.push(mainFrame);
  if (answers !== null) {
    mainFrame.framesInSubtree.push({
      url: `${ORIGIN}${PAGES[theme]}`,
      executeJavaScript: () => Promise.resolve(answers.shift() ?? null),
    });
  }
  const contents = {
    on: () => contents,
    getURL: () => 'file:///app/renderer/index.html',
    setWindowOpenHandler: () => undefined,
    executeJavaScript: (script: string) =>
      script.includes('requestAnimationFrame')
        ? Promise.resolve(true)
        : options.marks(),
    capturePage: options.capture ?? (() => Promise.resolve(PICTURE)),
    mainFrame,
  };
  const win = {
    webContents: contents,
    setContentSize: vi.fn(),
    isDestroyed: () => false,
    destroy: vi.fn(),
  };
  return { win: win as unknown as BrowserWindow, destroy: win.destroy };
}

function depsByTheme(
  windows: Record<'light' | 'dark', PageWindow[]>,
): ArtifactPreviewDeps {
  return {
    daemonOrigin: () => ORIGIN,
    openWindow: (theme) => {
      const window = windows[theme].shift();
      if (window === undefined) {
        throw new Error(`no window left for ${theme}`);
      }
      return window.win;
    },
    load: () => undefined,
  };
}

const drawnMarks = (): Promise<unknown> =>
  Promise.resolve(['420', '13,13,13', '420', '1']);
const changingMarks = (): Promise<unknown> =>
  Promise.resolve([null, '13,13,13', '640', '57']);
const noMarks = (): Promise<unknown> =>
  Promise.resolve([null, null, null, null]);

describe('renderArtifactPreview when a page misses its deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('draws it once more in a new window and answers that picture', async () => {
    const first = {
      light: pageWindow('light', { marks: stuck }),
      dark: pageWindow('dark', { marks: stuck }),
    };
    const result = renderArtifactPreview(
      depsByTheme({
        light: [
          first.light,
          pageWindow('light', { marks: drawnMarks, frame: [CLEAN_SCAN] }),
        ],
        dark: [
          first.dark,
          pageWindow('dark', { marks: drawnMarks, frame: [CLEAN_SCAN] }),
        ],
      }),
      PAGES,
    );
    const answered = expect(result).resolves.toMatchObject([
      { theme: 'light', height: 420 },
      { theme: 'dark', height: 420 },
    ]);

    await vi.advanceTimersByTimeAsync(ARTIFACT_PREVIEW_DEADLINE_MS);
    await answered;

    expect((await result).map((shot) => shot.unsettled)).toEqual([
      undefined,
      undefined,
    ]);
    expect(first.light.destroy).toHaveBeenCalled();
    expect(first.dark.destroy).toHaveBeenCalled();
  });

  it('answers what was drawn, and what it waited for, after the second miss', async () => {
    const frame = [
      {
        images: 2,
        libraries: [
          'https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.js',
        ],
        components: ['g-chart'],
      },
      CLEAN_SCAN,
    ];
    const windows = (theme: 'light' | 'dark'): PageWindow[] => [
      pageWindow(theme, { marks: changingMarks, frame }),
      pageWindow(theme, { marks: changingMarks, frame }),
    ];
    const result = renderArtifactPreview(
      depsByTheme({ light: windows('light'), dark: windows('dark') }),
      PAGES,
    );
    const answered = expect(result).resolves.toHaveLength(2);

    await vi.advanceTimersByTimeAsync(3 * ARTIFACT_PREVIEW_DEADLINE_MS);
    await answered;

    const [light] = await result;
    expect(light).toMatchObject({
      theme: 'light',
      height: 640,
      unsettled: { scanned: true },
    });
    const waited = light?.unsettled?.waitedFor.join('\n');
    expect(waited).toContain('57');
    expect(waited).toContain('chart.umd.js');
    expect(waited).toContain('2 pictures');
    expect(waited).toContain('g-chart');
  });

  it('says the page is not at fault when it never reported a height and nothing was loading', async () => {
    const windows = (theme: 'light' | 'dark'): PageWindow[] => [
      pageWindow(theme, { marks: noMarks, frame: [NOTHING_PENDING] }),
      pageWindow(theme, { marks: noMarks, frame: [NOTHING_PENDING] }),
    ];
    const result = renderArtifactPreview(
      depsByTheme({ light: windows('light'), dark: windows('dark') }),
      PAGES,
    );
    const answered = expect(result).resolves.toHaveLength(2);

    await vi.advanceTimersByTimeAsync(3 * ARTIFACT_PREVIEW_DEADLINE_MS);
    await answered;

    const [light] = await result;
    expect(light?.unsettled?.waitedFor).toEqual([
      expect.stringContaining('not what failed'),
    ]);
  });

  it('blames the markup, and scores no contrast, when it swallowed the height script', async () => {
    const unthemed = (): Promise<unknown> =>
      Promise.resolve([null, '13,13,13', null, null]);
    const frame = [{ ...NOTHING_PENDING, wrapped: false }, CLEAN_SCAN];
    const windows = (theme: 'light' | 'dark'): PageWindow[] => [
      pageWindow(theme, { marks: unthemed, frame }),
      pageWindow(theme, { marks: unthemed, frame }),
    ];
    const result = renderArtifactPreview(
      depsByTheme({ light: windows('light'), dark: windows('dark') }),
      PAGES,
    );
    const answered = expect(result).resolves.toHaveLength(2);

    await vi.advanceTimersByTimeAsync(3 * ARTIFACT_PREVIEW_DEADLINE_MS);
    await answered;

    const [light] = await result;
    expect(light?.unsettled?.scanned).toBe(false);
    const waited = light?.unsettled?.waitedFor.join('\n');
    expect(waited).toContain('unclosed tag or comment');
    expect(waited).not.toContain('not what failed');
  });

  it('names the waiting in its error when even the picture cannot be taken', async () => {
    const windows = (theme: 'light' | 'dark'): PageWindow[] => [
      pageWindow(theme, { marks: changingMarks, capture: stuck }),
      pageWindow(theme, { marks: changingMarks, capture: stuck }),
    ];
    const result = renderArtifactPreview(
      depsByTheme({ light: windows('light'), dark: windows('dark') }),
      PAGES,
    );
    const failed = expect(result).rejects.toThrow(/still changing.*57/s);

    await vi.advanceTimersByTimeAsync(3 * ARTIFACT_PREVIEW_DEADLINE_MS);
    await failed;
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
