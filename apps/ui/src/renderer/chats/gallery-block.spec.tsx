// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';

import { stubReconnects } from '../__tests__/reconnects';
import { stubNearScreen } from '../__tests__/stub-near-screen';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { ReconnectContext } from '../components/use-retried-read';
import { GalleryCard } from './gallery-block';
import type { GallerySpec } from './gallery-payload';
import { LocalImageLoaderContext } from './local-image-loader';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// The full-screen viewer a tile opens carries the zoom layer, which needs one.
stubResizeObserver();

const GALLERY: GallerySpec = {
  title: 'Before and after',
  images: [
    {
      path: '/tmp/a.png',
      caption: 'the old header',
      description: null,
      source: null,
    },
    { path: '/tmp/b.png', caption: null, description: null, source: null },
    { path: '/tmp/c.png', caption: null, description: null, source: null },
  ],
};

let container: HTMLDivElement;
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

/** Renders the card under a loader, and drains the sequential load walk. */
async function render(
  gallery: GallerySpec,
  load: (path: string) => Promise<string> = async (path) =>
    `data:image/png;base64,${path}`,
): Promise<void> {
  await act(async () => {
    root.render(
      <LocalImageLoaderContext.Provider value={load}>
        <GalleryCard gallery={gallery} />
      </LocalImageLoaderContext.Provider>,
    );
  });
  // The walk resolves one picture per microtask turn, so one flush per image
  // plus a margin drains it.
  for (let i = 0; i < gallery.images.length + 2; i += 1) {
    await act(async () => {});
  }
}

const tiles = (): HTMLButtonElement[] => [
  ...container.querySelectorAll<HTMLButtonElement>(
    '[data-slot="gallery-tile"]',
  ),
];

/** The viewer is portalled, so it is looked for on the DOCUMENT. */
const viewer = (): HTMLImageElement | null =>
  document.body.querySelector('[data-slot="image-viewer-image"]');

const control = (label: string): HTMLButtonElement | null =>
  document.body.querySelector(`[aria-label="${label}"]`);

function press(el: HTMLElement): void {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

describe('a gallery an agent handed over', () => {
  it('draws one tile per image, resolved through the shared loader', async () => {
    const asked: string[] = [];
    await render(GALLERY, async (path) => {
      asked.push(path);
      return `data:image/png;base64,${path}`;
    });

    expect(tiles()).toHaveLength(3);
    // Through the SAME loader a markdown image uses, over the same daemon
    // route — not a second fetch path of this card's own.
    expect(asked).toEqual(['/tmp/a.png', '/tmp/b.png', '/tmp/c.png']);
    expect(
      container.querySelector<HTMLImageElement>('[data-slot="gallery-image"]')
        ?.src,
    ).toContain('/tmp/a.png');
  });

  it('opens the shared full-screen viewer when a tile is pressed', async () => {
    await render(GALLERY);

    expect(viewer()).toBeNull();
    press(tiles()[0]!);

    // The app's ONE image surface — same `data-slot` the single-image viewer
    // uses — rather than a lightbox of the gallery's own.
    expect(viewer()).not.toBeNull();
    expect(viewer()?.getAttribute('src')).toContain('/tmp/a.png');
  });

  it('refuses a REMOTE path itself, without asking the loader', async () => {
    // The renderer's own first door. The daemon has a second one, so deleting
    // this still fails the tile — just with a generic message instead of the
    // reason, and only after an outbound-shaped request was composed.
    const asked: string[] = [];
    await render(
      {
        title: null,
        images: [
          {
            path: '/tmp/a.png',
            caption: null,
            description: null,
            source: null,
          },
          {
            path: 'https://example.com/pixel.png',
            caption: null,
            description: null,
            source: null,
          },
        ],
      },
      async (path) => {
        asked.push(path);
        return `data:image/png;base64,${path}`;
      },
    );

    expect(asked).toEqual(['/tmp/a.png']);
    expect(container.textContent).toContain('remote images are not loaded');
    expect(tiles()[1]!.disabled).toBe(true);
  });

  it('shows a picture that Could not be read as one dead tile, not a dead card', async () => {
    // The defensive branch, entered deliberately: a path that has moved costs
    // its own tile and nothing else, because the agent produced the rest and
    // refusing to draw them would hide the work over one file.
    await render(GALLERY, async (path) => {
      if (path === '/tmp/b.png') {
        throw new Error('ENOENT');
      }
      return `data:image/png;base64,${path}`;
    });

    expect(container.textContent).toContain('Could not be read');
    // The other two still drew.
    expect(
      container.querySelectorAll('[data-slot="gallery-image"]'),
    ).toHaveLength(2);
    // And the dead one cannot be opened onto nothing.
    expect(tiles()[1]!.getAttribute('aria-label')).toBe(
      '/tmp/b.png could not be read. Retry',
    );
    press(tiles()[1]!);
    expect(viewer()).toBeNull();
  });

  it('releases the pictures it holds once the card is folded away', async () => {
    // Every resolved picture is a `data:` URL held in memory, and a thread can
    // hold several galleries in an unvirtualized transcript — so a folded card
    // must not go on holding 24 of them. Reopening reads them again, which is
    // the deliberate trade: bounded memory over a second round trip.
    let reads = 0;
    await render(GALLERY, async (path) => {
      reads += 1;
      return `data:image/png;base64,${path}`;
    });
    expect(reads).toBe(3);
    expect(
      container.querySelectorAll('[data-slot="gallery-image"]'),
    ).toHaveLength(3);

    const disclosure =
      container.querySelector<HTMLButtonElement>('[aria-expanded]')!;
    press(disclosure);
    press(disclosure);
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {});
    }

    // Read again — which is only observable because the map was actually let go.
    expect(reads).toBe(6);
    expect(
      container.querySelectorAll('[data-slot="gallery-image"]'),
    ).toHaveLength(3);
  });

  it('steps OVER a picture that Could not be read instead of vanishing', async () => {
    // The viewer only renders while it holds a drawable image, so navigation
    // that lands on an unreadable one would drop the dialog out from under the
    // reader mid-step — a modal that disappears with nothing said. A dead tile
    // is skipped, exactly as the grid refuses to open one.
    await render(GALLERY, async (path) => {
      if (path === '/tmp/b.png') {
        throw new Error('ENOENT');
      }
      return `data:image/png;base64,${path}`;
    });

    press(tiles()[0]!);
    expect(viewer()).not.toBeNull();

    press(control('Next image')!);

    expect(viewer()).not.toBeNull();
    expect(viewer()?.getAttribute('src')).toContain('/tmp/c.png');
  });

  it('loads ONE picture at a time, not the whole set at once', async () => {
    // The sequential walk is what bounds how many 20MB `data:` URLs are in
    // flight together. Asserting the finished order proves nothing — a
    // `Promise.all(paths.map(load))` produces the identical order — so this
    // holds each load open and checks nothing else was asked for meanwhile.
    const asked: string[] = [];
    const release: ((url: string) => void)[] = [];
    await act(async () => {
      root.render(
        <LocalImageLoaderContext.Provider
          value={async (path) => {
            asked.push(path);
            return new Promise<string>((resolve) => {
              release.push(resolve);
            });
          }}>
          <GalleryCard gallery={GALLERY} />
        </LocalImageLoaderContext.Provider>,
      );
    });

    expect(asked).toEqual(['/tmp/a.png']);

    await act(async () => release[0]!('data:image/png;base64,a'));
    expect(asked).toEqual(['/tmp/a.png', '/tmp/b.png']);

    await act(async () => release[1]!('data:image/png;base64,b'));
    expect(asked).toEqual(['/tmp/a.png', '/tmp/b.png', '/tmp/c.png']);
  });

  it('abandons the walk when the card is folded away mid-load', async () => {
    // The `live` flag. Without it a collapsed card goes on reading files
    // nobody is looking at — and on a set of 24 that is 24 daemon round trips
    // spent after the reader closed it.
    const asked: string[] = [];
    const release: ((url: string) => void)[] = [];
    await act(async () => {
      root.render(
        <LocalImageLoaderContext.Provider
          value={async (path) => {
            asked.push(path);
            return new Promise<string>((resolve) => {
              release.push(resolve);
            });
          }}>
          <GalleryCard gallery={GALLERY} />
        </LocalImageLoaderContext.Provider>,
      );
    });
    expect(asked).toEqual(['/tmp/a.png']);

    press(container.querySelector<HTMLButtonElement>('[aria-expanded]')!);
    await act(async () => release[0]!('data:image/png;base64,a'));
    for (let i = 0; i < 4; i += 1) {
      await act(async () => {});
    }

    // The first load settled, and the walk did NOT go on to the second.
    expect(asked).toEqual(['/tmp/a.png']);
  });
});

describe('a gallery longer than the screen', () => {
  it('reads only the tiles near the screen, and the next picture once the viewer stands beside it', async () => {
    const screen = stubNearScreen();
    onTestFinished(() => void vi.unstubAllGlobals());
    const asked: string[] = [];
    await render(GALLERY, async (path) => {
      asked.push(path);
      return `data:image/png;base64,${path}`;
    });
    expect(asked).toEqual([]);

    await screen.bring(container.querySelector('li')!);
    expect(asked).toEqual(['/tmp/a.png']);

    await act(async () => tiles()[0]!.click());
    expect(asked).toEqual(['/tmp/a.png', '/tmp/b.png']);
    await act(async () => control('Next image')!.click());
    expect(viewer()?.getAttribute('src')).toContain('/tmp/b.png');
    expect(asked).toEqual(['/tmp/a.png', '/tmp/b.png', '/tmp/c.png']);
  });
});

describe('a gallery whose pictures could not be read', () => {
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i += 1) {
      await act(async () => {});
    }
  };

  it('reads only the failed ones again, by Retry and once the daemon is back', async () => {
    const reconnects = stubReconnects();
    let down = new Set(['/tmp/a.png', '/tmp/b.png']);
    const asked: string[] = [];
    const load = async (path: string): Promise<string> => {
      asked.push(path);
      if (down.has(path)) {
        throw new Error('offline');
      }
      return `data:image/png;base64,${path}`;
    };
    await act(async () => {
      root.render(
        <ReconnectContext.Provider value={reconnects}>
          <LocalImageLoaderContext.Provider value={load}>
            <GalleryCard gallery={GALLERY} />
          </LocalImageLoaderContext.Provider>
        </ReconnectContext.Provider>,
      );
    });
    await settle();
    expect(
      container.querySelectorAll('[data-slot="gallery-failure"]'),
    ).toHaveLength(2);

    asked.length = 0;
    down = new Set(['/tmp/b.png']);
    press(tiles()[0]!);
    await settle();
    expect(asked).toEqual(['/tmp/a.png', '/tmp/b.png']);
    expect(
      container.querySelectorAll('[data-slot="gallery-failure"]'),
    ).toHaveLength(1);

    asked.length = 0;
    down = new Set();
    act(() => reconnects.back());
    await settle();
    expect(asked).toEqual(['/tmp/b.png']);
    expect(
      container.querySelectorAll('[data-slot="gallery-image"]'),
    ).toHaveLength(3);
  });

  it('says so inside the tile and leaves the words under it alone', async () => {
    const gallery: GallerySpec = {
      title: null,
      images: [
        {
          path: '/tmp/a.png',
          caption: 'Header',
          description: 'Before the change',
          source: null,
        },
      ],
    };
    await render(gallery, () => Promise.reject(new Error('offline')));

    expect(
      tiles()[0]!.querySelector('[data-slot="gallery-failure"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-slot="gallery-description"]')?.textContent,
    ).toBe('Before the change');
  });
});
