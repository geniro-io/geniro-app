// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GeniroApi } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { pngOfSize, stubClientSize } from '../__tests__/png-of-size';
import { stubReconnects } from '../__tests__/reconnects';
import { stubNearScreen } from '../__tests__/stub-near-screen';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { ReconnectContext } from '../components/use-retried-read';
import { ApprovalCard } from './approval-card';
import {
  type KnownImage,
  KnownImageContext,
  type LocalImageLoader,
  LocalImageLoaderContext,
} from './local-image-loader';
import { MarkdownContent } from './markdown-content';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// A markdown image renders through the image viewer, whose zoom layer needs one.
stubResizeObserver();

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** Render markdown with a loader in context and let its promise settle. */
async function render(
  content: string,
  load: LocalImageLoader | null,
): Promise<void> {
  await act(async () => {
    root.render(
      <LocalImageLoaderContext.Provider value={load}>
        <MarkdownContent content={content} />
      </LocalImageLoaderContext.Provider>,
    );
  });
}

const src = (): string | null =>
  container
    .querySelector('[data-slot="markdown-image"]')
    ?.getAttribute('src') ?? null;
const unavailable = (): string | null =>
  container.querySelector('[data-slot="markdown-image-unavailable"]')
    ?.textContent ?? null;

describe('an image an agent referenced from its own markdown', () => {
  it('renders an ABSOLUTE local path, which never used to appear at all', async () => {
    // The reported defect — "i dont see images". Two independent walls: the
    // renderer's CSP is `img-src 'self' data:`, so a `file:` source is refused
    // outright, and there is no other way for a plain `<img>` to reach a local
    // file. Measured in the author's own history, the references really written
    // were `/tmp/shots/02-transcript.png` and bare names like `a.png`.
    const load = vi.fn(async () => 'data:image/png;base64,AAA');

    await render('![shot](/tmp/shots/02-transcript.png)', load);

    expect(load).toHaveBeenCalledWith('/tmp/shots/02-transcript.png');
    expect(src()).toBe('data:image/png;base64,AAA');
  });

  it('asks for a RELATIVE reference exactly as written, for the daemon to resolve', async () => {
    // `a.png` resolves against the app's own origin in a browser, which has
    // nothing to do with the folder the agent was working in. Only the daemon
    // knows the run's cwd, so the reference must travel unchanged — a renderer
    // that "helpfully" absolutized it would have to guess that base.
    const load = vi.fn(async () => 'data:image/png;base64,BBB');

    await render('![chart](a.png)', load);

    expect(load).toHaveBeenCalledWith('a.png');
    expect(src()).toBe('data:image/png;base64,BBB');
  });

  it('asks for a percent-encoded path by the name the file really has', async () => {
    // The pipeline hands `src` over percent-encoded, and the daemon reads the
    // path it is given literally — `%20` names no file.
    const load = vi.fn(async () => 'data:image/png;base64,PCT');

    await render(
      '![shot](/Users/me/Library/Application%20Support/x.png)',
      load,
    );

    expect(load).toHaveBeenCalledWith(
      '/Users/me/Library/Application Support/x.png',
    );
  });

  it('does NOT fetch a remote image, and says so', async () => {
    // Local-first: this app makes no outbound requests, and an agent-authored
    // `![](https://…)` is exactly the beacon `img-src 'self' data:` exists to
    // stop. The point is that it is REFUSED OUT LOUD — silently dropping it
    // leaves the same "i don't see images" with no explanation.
    const load = vi.fn(async () => 'data:image/png;base64,CCC');

    await render('![tracker](https://example.com/pixel.png)', load);

    expect(load).not.toHaveBeenCalled();
    expect(src()).toBeNull();
    expect(unavailable()).toContain('remote images are not loaded');
    // …naming the reference, so the user can see what was skipped.
    expect(unavailable()).toContain('https://example.com/pixel.png');
  });

  it('shows the path when the daemon cannot read it', async () => {
    // "could not read /tmp/shots/x.png" is a fact the user can act on. A
    // broken-image box is the bug being reported a second time.
    const load = vi.fn(async () => {
      throw new Error('no file at /tmp/shots/gone.png');
    });

    await render('![gone](/tmp/shots/gone.png)', load);

    expect(src()).toBeNull();
    expect(unavailable()).toContain('/tmp/shots/gone.png');
  });

  it('opens to full size when pressed, from a frame capped at 24rem in the flow', async () => {
    // REPORTED as "all images should be clickable". In the transcript an image
    // is capped so it cannot take over the thread, which is exactly why there
    // has to be a way to see the rest of it.
    const load = vi.fn(async () => 'data:image/png;base64,AAA');

    await render('![shot](/tmp/shots/02-transcript.png)', load);

    const img = container.querySelector('[data-slot="markdown-image"]')!;
    expect(img.closest('[data-slot="picture-frame"]')?.className).toContain(
      'max-h-96',
    );
    const opener = img.closest('[data-slot="zoomable-image"]');
    expect(opener).not.toBeNull();

    act(() => {
      opener!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const full = document.body.querySelector(
      '[data-slot="image-viewer-image"]',
    );
    expect(full?.getAttribute('src')).toBe('data:image/png;base64,AAA');
  });
});

describe('a markdown image naming a file that is not a picture', () => {
  let showInFinder: ReturnType<typeof vi.fn<GeniroApi['showInFinder']>>;
  let preload: GeniroApi;

  beforeEach(() => {
    preload = window.geniro;
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      get: () => ({ isActive: true }),
    });
    showInFinder = vi.fn<GeniroApi['showInFinder']>(() =>
      Promise.resolve({ shown: 'revealed' }),
    );
    window.geniro = createPreloadStub({ showInFinder });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'userActivation');
    window.geniro = preload;
  });

  const link = (): HTMLAnchorElement | null => container.querySelector('a');

  async function press(anchor: HTMLAnchorElement): Promise<void> {
    await act(async () => {
      anchor.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
      );
      await Promise.resolve();
    });
  }

  it('links an absolute path to the file, shown in Finder, instead of reporting it unreadable', async () => {
    const load = vi.fn(async () => 'data:image/png;base64,AAA');

    await render('![spec](/tmp/plan-pages/dynamic-workflows.html)', load);

    expect(load).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('could not read');
    expect(unavailable()).toBeNull();
    expect(link()?.textContent).toBe('spec');
    expect(link()?.title).toBe('Show in Finder');

    await press(link()!);

    expect(showInFinder.mock.calls).toEqual([
      ['/tmp/plan-pages/dynamic-workflows.html'],
    ]);
  });
});

describe('a chat image takes a line of its own', () => {
  // jsdom computes no layout, so the classes that decide whether a box sits in
  // the text line or on its own line are the fact pinned here.
  const classTokens = (selector: string): string[] =>
    (container.querySelector(selector)?.getAttribute('class') ?? '').split(
      /\s+/,
    );

  it('draws a loaded image as a block box, never an inline one', async () => {
    const load = vi.fn(async () => 'data:image/png;base64,AAA');

    await render('![shot](/tmp/shots/02-transcript.png)', load);

    const box = classTokens('[data-slot="zoomable-image"]');
    expect(box).toContain('block');
    expect(box).not.toContain('inline-block');
    expect(box).not.toContain('align-middle');
  });

  it('keeps a file link a block box, off the text the image sat between', async () => {
    await render(
      'Plan page attached:\n![spec](/tmp/plan-pages/page.html)\nScreenshot:',
      vi.fn(async () => 'data:image/png;base64,AAA'),
    );

    const box = classTokens('[data-slot="markdown-image-file"]');
    expect(box).toContain('block');
    expect(box).not.toContain('inline-block');
    expect(
      container.querySelector('[data-slot="markdown-image-file"] a')
        ?.textContent,
    ).toBe('spec');
  });
});

describe('a block drawn again with another text', () => {
  const urlOf = (path: string): string => `data:image/png;base64,${path}`;
  const sources = (): (string | null)[] =>
    [...container.querySelectorAll('[data-slot="markdown-image"]')].map(
      (image) => image.getAttribute('src'),
    );

  /** Reads every picture and, as a thread does, remembers the ones it read. */
  function threadPictures(): (element: React.ReactElement) => Promise<void> {
    const read = new Set<string>();
    const load = async (path: string): Promise<string> => {
      read.add(path);
      return urlOf(path);
    };
    const known = (path: string) =>
      read.has(path) ? { url: urlOf(path), refusal: null, size: null } : null;
    return async (element) => {
      await act(async () => {
        root.render(
          <LocalImageLoaderContext.Provider value={load}>
            <KnownImageContext.Provider value={known}>
              {element}
            </KnownImageContext.Provider>
          </LocalImageLoaderContext.Provider>,
        );
      });
    };
  }

  it('never leaves the old picture up while the new one is read, or after it could not be', async () => {
    let refuse: (reason: Error) => void = () => undefined;
    const load: LocalImageLoader = (path) =>
      path === '/tmp/a.png'
        ? Promise.resolve(urlOf(path))
        : new Promise((_resolve, reject) => {
            refuse = reject;
          });
    await render('![a](/tmp/a.png)', load);
    await render('![b](/tmp/b.png)', load);
    expect(sources()).toEqual([]);

    await act(async () => refuse(new Error('gone')));
    expect(unavailable()).toContain('/tmp/b.png');

    await render('![a](/tmp/a.png)', load);
    expect(sources()).toEqual([urlOf('/tmp/a.png')]);
  });

  it('gives each tab of a question card the pictures of its own question and options', async () => {
    const show = threadPictures();
    const questions = ['a', 'b'].map((name) => ({
      question: `Which one? ![${name}](/tmp/${name}.png)`,
      header: name,
      options: [
        {
          label: `Option ${name}`,
          description: null,
          preview: `![${name}](/tmp/${name}-option.png)`,
        },
      ],
      multiSelect: false,
    }));
    await show(
      <ApprovalCard
        toolName="ask_user_question"
        input={null}
        questions={questions}
        runId="run-1"
        requestId="request-1"
        verdict={null}
        onRespond={vi.fn()}
      />,
    );
    const openTab = (index: number): Promise<void> =>
      act(async () => {
        container
          .querySelectorAll<HTMLButtonElement>('[role="tab"]')
          [index]!.click();
      });
    const picturesOf = (name: string): string[] => [
      urlOf(`/tmp/${name}.png`),
      urlOf(`/tmp/${name}-option.png`),
    ];

    expect(sources()).toEqual(picturesOf('a'));
    await openTab(1);
    expect(sources()).toEqual(picturesOf('b'));
    await openTab(0);
    expect(sources()).toEqual(picturesOf('a'));
    await openTab(1);
    expect(sources()).toEqual(picturesOf('b'));
  });
});

describe('a picture that could not be read the first time', () => {
  it('keeps its box while it waits, and comes back by Retry or with the connection', async () => {
    const reconnects = stubReconnects();
    let down = true;
    const load = vi.fn(async () => {
      if (down) {
        throw new Error('offline');
      }
      return 'data:image/png;base64,AAAA';
    });
    const draw = async (content: string): Promise<void> => {
      await act(async () => {
        root.render(
          <ReconnectContext.Provider value={reconnects}>
            <LocalImageLoaderContext.Provider value={load}>
              <MarkdownContent content={content} />
            </LocalImageLoaderContext.Provider>
          </ReconnectContext.Provider>,
        );
      });
    };
    const retry = (): HTMLButtonElement =>
      container.querySelector(
        '[data-slot="markdown-image-unavailable"] button',
      )!;

    await draw('![](/tmp/a.png)');
    expect(retry().textContent).toContain('Retry');
    await act(async () => retry().click());
    expect(load).toHaveBeenCalledTimes(2);
    expect(retry()).not.toBeNull();
    down = false;
    await act(async () => retry().click());
    expect(src()).toBe('data:image/png;base64,AAAA');

    down = true;
    await draw('![](/tmp/b.png)');
    expect(unavailable()).toContain('/tmp/b.png');
    down = false;
    await act(async () => reconnects.back());
    expect(src()).toBe('data:image/png;base64,AAAA');

    load.mockClear();
    await act(async () => reconnects.back());
    expect(load).not.toHaveBeenCalled();
  });
});

describe('the box a picture stands in', () => {
  const PNG_300_BY_200 =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASwAAADICAYAAAAAAAAAAAAAAAAAAAA=';
  const frame = (): HTMLElement | null =>
    container.querySelector('[data-slot="picture-frame"]');

  it('is one and the same while it loads, once it could not be read, through Retry and with the picture in it', async () => {
    const answers: { ok: (url: string) => void; no: () => void }[] = [];
    const load: LocalImageLoader = () =>
      new Promise((resolve, reject) => {
        answers.push({ ok: resolve, no: () => reject(new Error('offline')) });
      });
    await render('Before ![shot](/tmp/a.png) after', load);
    const box = frame()!;
    const look = box.className;
    const same = (): void => {
      expect(frame()).toBe(box);
      expect(box.className).toBe(look);
      // Whatever it holds is laid over it, so it cannot give the box a size.
      expect(
        [...box.children].map((part) => part.classList.contains('absolute')),
      ).toEqual([true]);
    };
    expect(look).toContain('aspect-[4/3]');
    expect(box.textContent).toBe('Loading shot…');
    same();

    await act(async () => answers[0]!.no());
    expect(unavailable()).toContain('/tmp/a.png');
    same();

    await act(async () => box.querySelector('button')!.click());
    expect(box.querySelector('[aria-busy="true"]')).not.toBeNull();
    same();

    await act(async () => answers[1]!.ok(PNG_300_BY_200));
    expect(src()).toBe(PNG_300_BY_200);
    same();
  });

  it('is the picture’s own when its size was known before the thread was drawn, and the frame again when it was not', async () => {
    const load = vi.fn(async () => PNG_300_BY_200);
    const draw = async (size: KnownImage['size']): Promise<void> => {
      await act(async () => root.render(null));
      await act(async () => {
        root.render(
          <LocalImageLoaderContext.Provider value={load}>
            <KnownImageContext.Provider
              value={() => ({ url: PNG_300_BY_200, refusal: null, size })}>
              <MarkdownContent content="![shot](/tmp/a.png)" />
            </KnownImageContext.Provider>
          </LocalImageLoaderContext.Provider>,
        );
      });
    };
    await draw({ width: 300, height: 200 });
    expect(frame()).toBeNull();
    expect(
      container
        .querySelector('[data-slot="markdown-image"]')
        ?.getAttribute('height'),
    ).toBe('200');
    await draw(null);
    expect(
      frame()?.querySelector('[data-slot="markdown-image"]'),
    ).not.toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('stays a frame for a low picture read above the text on screen, which leaving it would move', async () => {
    const undo = stubClientSize(358, 268);
    const above = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: -400 } as DOMRect);
    await render('![shot](/tmp/a.png)', async () => pngOfSize(1200, 90));
    undo();
    above.mockRestore();

    expect(src()).toBe(pngOfSize(1200, 90));
    expect(frame()).not.toBeNull();
  });

  describe('once the picture is read', () => {
    let undo: () => void = () => undefined;
    beforeEach(() => {
      undo = stubClientSize(358, 268);
    });
    afterEach(() => undo());

    it.each([
      ['a small icon', 48, 48, false],
      ['a thin strip', 1200, 90, false],
      ['a picture just under half the frame', 358, 133, false],
      ['a picture half as tall as the frame', 358, 134, true],
      ['a desktop screenshot', 1440, 900, true],
      ['a phone screenshot', 390, 844, true],
    ])('%s (%i×%i) keeps the frame: %s', async (_name, width, height, kept) => {
      let down = true;
      await render('![shot](/tmp/a.png)', async () => {
        if (down) {
          throw new Error('offline');
        }
        return pngOfSize(width, height);
      });
      const box = frame()!;
      expect(box).not.toBeNull();
      down = false;
      await act(async () => box.querySelector('button')!.click());

      expect(src()).toBe(pngOfSize(width, height));
      expect(frame()).toBe(kept ? box : null);
      if (!kept) {
        const image = container.querySelector('[data-slot="markdown-image"]')!;
        expect(image.getAttribute('height')).toBe(String(height));
      }
    });
  });

  it('of a known low picture has room for its Retry from the first frame, and keeps it once the picture is there', async () => {
    const boxOf = async (
      size: NonNullable<KnownImage['size']>,
    ): Promise<{ failed: string; read: string; retry: HTMLElement }> => {
      await act(async () => root.render(null));
      let down = true;
      const box = (): HTMLElement =>
        container
          .querySelector('[data-slot="markdown-image"]')!
          .parentElement!.closest('[data-slot^="picture-"]')!;
      await act(async () => {
        root.render(
          <LocalImageLoaderContext.Provider
            value={async () => {
              if (down) {
                throw new Error('offline');
              }
              return pngOfSize(size.width, size.height);
            }}>
            <KnownImageContext.Provider
              value={() => ({ url: null, refusal: null, size })}>
              <MarkdownContent content="![shot](/tmp/a.png)" />
            </KnownImageContext.Provider>
          </LocalImageLoaderContext.Provider>,
        );
      });
      const failed = box().className;
      const retry = container.querySelector<HTMLElement>(
        '[data-slot="unread-picture"]',
      )!;
      down = false;
      await act(async () => retry.click());
      expect(src()).toBe(pngOfSize(size.width, size.height));
      return { failed, read: box().className, retry };
    };

    const low = await boxOf({ width: 1200, height: 20 });
    expect(low.failed).toContain('min-h-[24px]');
    expect(low.read).toBe(low.failed);
    expect(low.retry.textContent).toContain('Retry');
    const usual = await boxOf({ width: 600, height: 400 });
    expect(usual.failed).not.toContain('min-h');
    expect(usual.read).toBe(usual.failed);
  });

  it('is one line for a file the daemon had already refused', async () => {
    const load = vi.fn(async () => PNG_300_BY_200);
    await act(async () => {
      root.render(
        <LocalImageLoaderContext.Provider value={load}>
          <KnownImageContext.Provider
            value={() => ({
              url: null,
              refusal: 'file not found',
              size: null,
            })}>
            <MarkdownContent content="![shot](/tmp/gone.png)" />
          </KnownImageContext.Provider>
        </LocalImageLoaderContext.Provider>,
      );
    });
    expect(frame()).toBeNull();
    expect(unavailable()).toBe('shot — file not found (/tmp/gone.png)');
    expect(load).not.toHaveBeenCalled();
  });
});

describe('a picture far from the screen', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is not read until its place comes near, and keeps that place throughout', async () => {
    const screen = stubNearScreen();
    const load = vi.fn(async (_path: string) => pngOfSize(600, 1200));
    const known = (path: string): KnownImage | null =>
      path === '/tmp/known.png'
        ? { url: null, refusal: null, size: { width: 600, height: 1200 } }
        : null;
    await act(async () => {
      root.render(
        <LocalImageLoaderContext.Provider value={load}>
          <KnownImageContext.Provider value={known}>
            <MarkdownContent
              content={'![known](/tmp/known.png)\n\n![new](/tmp/new.png)'}
            />
          </KnownImageContext.Provider>
        </LocalImageLoaderContext.Provider>,
      );
    });
    const place = container.querySelector('[data-slot="picture-place"]')!;
    const blank = place.querySelector('img')!;

    expect(load).not.toHaveBeenCalled();
    expect(place.textContent).toBe('Loading known…');

    await screen.bring(place);
    expect(load.mock.calls).toEqual([['/tmp/known.png']]);
    const drawn = container.querySelector('img')!;
    expect(drawn.src).toBe(pngOfSize(600, 1200));
    for (const attribute of ['width', 'height', 'class']) {
      expect(drawn.getAttribute(attribute)).toBe(blank.getAttribute(attribute));
    }

    await screen.bring(container);
    expect(load.mock.calls).toEqual([['/tmp/known.png'], ['/tmp/new.png']]);
  });
});
