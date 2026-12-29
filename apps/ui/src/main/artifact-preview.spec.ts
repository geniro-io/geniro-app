import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parsePluginPictureHash } from '../shared/artifact-preview-route';
import {
  ARTIFACT_PREVIEW_DEADLINE_MS,
  type ArtifactPreviewDeps,
  ArtifactPreviewTimeoutError,
  isArtifactPreviewSender,
  PLUGIN_PICTURE_DEADLINE_MS,
  readScan,
  refusingPreviewSenders,
  renderArtifactPreview,
  renderPluginPicture,
} from './artifact-preview';
import type { PluginPictureInput } from './browser/browser-agent-wire';

const ORIGIN = 'http://127.0.0.1:47615';
const address = (id: string, key: string): string =>
  `/v1/artifacts/preview/${id}f8fad5b-d9cb-469f-a165-70867728950e?key=${key.repeat(64)}`;
const PAGES = {
  light: [address('0', 'a'), address('2', 'c')],
  dark: [address('1', 'b'), address('3', 'd')],
};
/** A preview nothing gives up. */
const LIVE = new AbortController().signal;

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

    await expect(renderArtifactPreview(deps, PAGES, LIVE)).rejects.toThrow(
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
        LIVE,
      ),
    ).rejects.toThrow('stop');
    const own = `${ORIGIN}${PAGES.light[0]}`;

    expect(window.navigate('will-frame-navigate', own, false)).toBe(false);
    expect(
      window.navigate(
        'will-frame-navigate',
        'http://127.0.0.1:9/escape',
        false,
      ),
    ).toBe(true);
    expect(
      window.navigate(
        'will-frame-navigate',
        `${ORIGIN}${PAGES.dark[0]}`,
        false,
      ),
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
      renderArtifactPreview(depsFor(windows), PAGES, LIVE),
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

const NOTHING_PENDING = {
  images: 0,
  libraries: [],
  components: [],
  themed: true,
};

const stuck = (): Promise<never> =>
  new Promise<never>(() => {
    /* never settles */
  });

interface PageWindow {
  win: BrowserWindow;
  destroy: ReturnType<typeof vi.fn>;
  /** The address this window is given, which its page frame then has. */
  serve: (url: string) => void;
}

/**
 * A window whose renderer answers each poll for the preview marks
 * (`[height, ground, reported height, height changes]`) with `marks`, and
 * whose page frame answers its scripts in order.
 */
function pageWindow(options: {
  marks: () => Promise<unknown>;
  frame?: unknown[];
  capture?: () => Promise<unknown>;
}): PageWindow {
  const answers = [...(options.frame ?? [])];
  const frame = {
    url: '',
    executeJavaScript: () => Promise.resolve(answers.shift() ?? null),
  };
  const mainFrame = { framesInSubtree: [] as unknown[] };
  mainFrame.framesInSubtree.push(mainFrame, frame);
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
  return {
    win: win as unknown as BrowserWindow,
    destroy: win.destroy,
    serve: (url) => {
      frame.url = url;
    },
  };
}

function depsByTheme(
  windows: Record<'light' | 'dark', PageWindow[]>,
): ArtifactPreviewDeps {
  const opened = { light: 0, dark: 0 };
  return {
    daemonOrigin: () => ORIGIN,
    openWindow: (theme) => {
      const window = windows[theme].shift();
      if (window === undefined) {
        throw new Error(`no window left for ${theme}`);
      }
      window.serve(`${ORIGIN}${PAGES[theme][opened[theme]]}`);
      opened[theme] += 1;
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
  Promise.resolve([null, '13,13,13', null, null]);

describe('renderArtifactPreview of a settled page', () => {
  it.each([
    ['2501', 2400, true],
    ['690', 690, false],
  ])('pictures a page of %s px at %i, cut: %s', async (drawn, shown, cut) => {
    const settled = (): PageWindow =>
      pageWindow({
        marks: () => Promise.resolve([drawn, '13,13,13', drawn, '1']),
        frame: [CLEAN_SCAN],
      });

    const shots = await renderArtifactPreview(
      depsByTheme({ light: [settled()], dark: [settled()] }),
      PAGES,
      LIVE,
    );

    expect(shots.map((shot) => [shot.height, shot.clipped])).toEqual([
      [shown, cut],
      [shown, cut],
    ]);
  });
});

describe('renderArtifactPreview when a page misses its deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Both themes' pictures of a page every window of which answers alike. */
  async function missedTwice(options: Parameters<typeof pageWindow>[0]) {
    const windows = (): PageWindow[] => [
      pageWindow(options),
      pageWindow(options),
    ];
    const result = renderArtifactPreview(
      depsByTheme({ light: windows(), dark: windows() }),
      PAGES,
      LIVE,
    );
    const answered = expect(result).resolves.toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3 * ARTIFACT_PREVIEW_DEADLINE_MS);
    await answered;
    const [light] = await result;
    if (light === undefined) {
      throw new Error('no light picture');
    }
    return light;
  }

  it('draws it once more in a new window and answers that picture', async () => {
    const first = {
      light: pageWindow({ marks: stuck }),
      dark: pageWindow({ marks: stuck }),
    };
    const second = () => pageWindow({ marks: drawnMarks, frame: [CLEAN_SCAN] });
    const result = renderArtifactPreview(
      depsByTheme({
        light: [first.light, second()],
        dark: [first.dark, second()],
      }),
      PAGES,
      LIVE,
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

  it('answers what was drawn, and what was still missing, after the second miss', async () => {
    const light = await missedTwice({
      marks: changingMarks,
      frame: [
        {
          images: 2,
          libraries: [
            'https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.js',
          ],
          components: ['g-chart'],
          themed: true,
        },
        CLEAN_SCAN,
      ],
    });

    expect(light).toMatchObject({
      theme: 'light',
      height: 640,
      unsettled: { scanned: true },
    });
    const waited = light.unsettled?.waitedFor.join('\n');
    expect(waited).toContain('57 changes');
    expect(waited).toContain('chart.umd.js');
    expect(waited).toContain('2 pictures');
    expect(waited).toContain('g-chart');
  });

  it('names no cause when no height arrived and nothing was left loading', async () => {
    const light = await missedTwice({
      marks: noMarks,
      frame: [{ ...NOTHING_PENDING, themed: false }],
    });

    expect(light.unsettled?.waitedFor).toEqual([
      expect.stringContaining('The cause is unknown'),
    ]);
    expect(light.unsettled?.waitedFor.join(' ')).not.toMatch(
      /busy|looping|not what failed/,
    );
  });

  it('names no cause for a frame that does not answer', async () => {
    const light = await missedTwice({ marks: noMarks, frame: [stuck()] });

    const waited = light.unsettled?.waitedFor.join(' ');
    expect(waited).toContain('did not answer in time');
    expect(waited).not.toMatch(/busy|looping|not what failed/);
  });

  it('points at the markup when Geniro’s block is not among the page’s elements', async () => {
    const light = await missedTwice({
      marks: noMarks,
      frame: [{ ...NOTHING_PENDING, wrapped: false, themed: false }],
    });

    expect(light.unsettled?.waitedFor.join(' ')).toContain(
      'unclosed tag or comment',
    );
  });

  it('scores no contrast for a page the theme never reached, whatever height it reported', async () => {
    const light = await missedTwice({
      marks: changingMarks,
      frame: [
        { ...NOTHING_PENDING, themed: false },
        {
          findings: [
            {
              text: 'Default black',
              color: '#000000',
              ground: '#181818',
              ratio: 1.2,
              where: null,
            },
          ],
        },
      ],
    });

    expect(light.unsettled?.scanned).toBe(false);
    expect(light.findings).toEqual([]);
  });

  it('closes both windows at once and opens no second one when it is given up', async () => {
    const first = {
      light: pageWindow({ marks: stuck }),
      dark: pageWindow({ marks: stuck }),
    };
    const deps = depsByTheme({
      light: [first.light, pageWindow({ marks: stuck })],
      dark: [first.dark, pageWindow({ marks: stuck })],
    });
    const openWindow = vi.spyOn(deps, 'openWindow');
    const given = new AbortController();
    const result = renderArtifactPreview(deps, PAGES, given.signal);
    const failed = expect(result).rejects.toThrow();

    await vi.advanceTimersByTimeAsync(5_000);
    given.abort();

    expect(first.light.destroy).toHaveBeenCalled();
    expect(first.dark.destroy).toHaveBeenCalled();
    await failed;
    await vi.advanceTimersByTimeAsync(3 * ARTIFACT_PREVIEW_DEADLINE_MS);
    expect(openWindow).toHaveBeenCalledTimes(2);
  });

  it('names what it observed in its error when even the picture cannot be taken', async () => {
    const windows = (): PageWindow[] => [
      pageWindow({ marks: changingMarks, capture: stuck }),
      pageWindow({ marks: changingMarks, capture: stuck }),
    ];
    const result = renderArtifactPreview(
      depsByTheme({ light: windows(), dark: windows() }),
      PAGES,
      LIVE,
    );
    const failed = expect(result).rejects.toThrow(
      /had not held still.*57 changes/s,
    );

    await vi.advanceTimersByTimeAsync(3 * ARTIFACT_PREVIEW_DEADLINE_MS);
    await failed;
  });
});

describe('renderPluginPicture', () => {
  const PLUGIN_PATH = `/v1/plugin-pages/0f8fad5b-d9cb-469f-a165-70867728950e?key=${'a'.repeat(64)}`;
  const INPUT: PluginPictureInput = {
    src: PLUGIN_PATH,
    width: 366,
    theme: 'dark',
    sample: { rows: ['</script>', '\u2028'] },
  };

  /** A window whose renderer runs main's scripts over `page`, and marks `height` once it has the sample. */
  function pluginWindow(height: string | null) {
    const window = fakeWindow();
    const page = {
      window: Object.assign(new EventTarget(), {
        __geniroPluginSample: undefined,
      }),
      document: {
        documentElement: { dataset: {} as Record<string, string> },
      },
    };
    let handed: unknown;
    page.window.addEventListener('geniro-plugin-sample', () => {
      handed = page.window.__geniroPluginSample;
      if (height !== null) {
        page.document.documentElement.dataset.pluginPictureReady = height;
      }
    });
    const contents = window.contents as unknown as {
      executeJavaScript: (script: string) => Promise<unknown>;
      capturePage: ReturnType<typeof vi.fn>;
    };
    contents.executeJavaScript = async (script) =>
      script.includes('requestAnimationFrame')
        ? true
        : (
            new Function('window', 'document', `return (${script});`) as (
              ...page: unknown[]
            ) => unknown
          )(page.window, page.document);
    contents.capturePage.mockResolvedValue(PICTURE);
    return { window, contents, sample: () => handed };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('pictures the page on its sample, cut at the tallest stretch it shows', async () => {
    const { window, contents, sample } = pluginWindow('5200');
    const loaded: string[] = [];

    const picture = await renderPluginPicture(
      depsFor([window], (_win, hash) => loaded.push(hash)),
      INPUT,
      LIVE,
    );

    expect(picture).toEqual({
      png: Buffer.from('png').toString('base64'),
      height: 4000,
    });
    expect(contents.capturePage).toHaveBeenCalledWith(
      { x: 0, y: 0, width: 366, height: 4000 },
      { stayHidden: true },
    );
    expect(sample()).toEqual(INPUT.sample);
    expect(parsePluginPictureHash(loaded[0] ?? '')).toEqual({
      src: `${ORIGIN}${PLUGIN_PATH}`,
      theme: 'dark',
      width: 366,
    });
    expect(window.destroy).toHaveBeenCalled();
  });

  it('keeps the window on that one page, opens nothing and may call nothing', async () => {
    const { window } = pluginWindow('300');
    await renderPluginPicture(depsFor([window]), INPUT, LIVE);
    const other = PLUGIN_PATH.replace('0f8fad5b', '1f8fad5b');

    expect(isArtifactPreviewSender(window.contents)).toBe(true);
    expect(
      window.navigate('will-frame-navigate', `${ORIGIN}${PLUGIN_PATH}`, false),
    ).toBe(false);
    for (const url of [
      `${ORIGIN}${other}`,
      `${ORIGIN}${PAGES.light[0]}`,
      'https://example.com/',
    ]) {
      expect(window.navigate('will-frame-navigate', url, false), url).toBe(
        true,
      );
      expect(window.navigate('will-redirect', url, false), url).toBe(true);
    }
    expect(window.navigate('will-navigate', 'https://example.com/')).toBe(true);
    expect(window.openWindow('https://example.com/')).toEqual({
      action: 'deny',
    });
  });

  it('gives up, and closes the window, when the page is never drawn', async () => {
    vi.useFakeTimers();
    const { window, contents } = pluginWindow(null);
    const failed = expect(
      renderPluginPicture(depsFor([window]), INPUT, LIVE),
    ).rejects.toBeInstanceOf(ArtifactPreviewTimeoutError);

    await vi.advanceTimersByTimeAsync(PLUGIN_PICTURE_DEADLINE_MS);
    await failed;

    expect(window.destroy).toHaveBeenCalled();
    expect(contents.capturePage).not.toHaveBeenCalled();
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
        LIVE,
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
