// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pngOfSize, stubClientSize } from '../__tests__/png-of-size';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { toolRowItem as item } from '../__tests__/tool-row-fixtures';
import { BrowserPaneContext } from './browser/browser-pane-context';
import { BrowserScreenshotCard } from './browser-screenshot-card';
import { LocalImageLoaderContext } from './local-image-loader';
import type { ToolPair } from './transcript-groups';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

stubResizeObserver();

function pair(result?: { text: string; isError?: boolean }): ToolPair {
  return {
    call: item('tool_call', {
      id: 'c1',
      name: 'mcp__geniro-abc12345__browser_screenshot',
      input: { tab: 't2' },
    }),
    result:
      result === undefined
        ? null
        : item('tool_result', {
            id: 'c1',
            result: [{ type: 'text', text: result.text }],
            isError: result.isError ?? false,
          }),
  };
}

const SAVED =
  'Screenshot taken.\nSaved screenshot: /data/attachments/r1/shot.png';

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

async function draw(
  source: ToolPair,
  options: {
    load?: (path: string) => Promise<string>;
    pane?: { openPane: (tab: string | null) => void } | null;
  } = {},
): Promise<void> {
  await act(async () => {
    root.render(
      <LocalImageLoaderContext.Provider value={options.load ?? null}>
        <BrowserPaneContext.Provider
          value={
            options.pane === null || options.pane === undefined
              ? null
              : {
                  openPane: options.pane.openPane,
                  openUrl: vi.fn(),
                  isOpen: () => false,
                }
          }>
          <BrowserScreenshotCard pair={source} />
        </BrowserPaneContext.Provider>
      </LocalImageLoaderContext.Provider>,
    );
  });
  await act(async () => {});
}

describe('a browser screenshot card', () => {
  it('draws the saved screenshot through the local image loader', async () => {
    const asked: string[] = [];
    await draw(pair({ text: SAVED }), {
      load: async (path) => {
        asked.push(path);
        return 'data:image/png;base64,AAAA';
      },
    });
    expect(asked).toEqual(['/data/attachments/r1/shot.png']);
    const image = container.querySelector<HTMLImageElement>(
      '[data-slot="browser-screenshot-image"]',
    );
    expect(image?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
    expect(
      container.querySelector(
        '[data-slot="browser-screenshot-card"] button[aria-expanded]',
      )?.textContent,
    ).toBe('Screenshot');
  });

  it('releases the picture when the card folds', async () => {
    await draw(pair({ text: SAVED }), {
      load: async () => 'data:image/png;base64,AAAA',
    });
    const fold = container.querySelector<HTMLButtonElement>(
      'button[aria-expanded]',
    )!;
    await act(async () => fold.click());
    expect(
      container.querySelector('[data-slot="browser-screenshot-image"]'),
    ).toBeNull();
  });

  it('offers Open on its tab, and nothing without a pane', async () => {
    const openPane = vi.fn();
    await draw(pair({ text: SAVED }), {
      load: async () => 'data:image/png;base64,AAAA',
      pane: { openPane },
    });
    const show = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Open',
    );
    act(() => show!.click());
    expect(openPane).toHaveBeenCalledWith('t2');

    await draw(pair({ text: SAVED }), {
      load: async () => 'data:image/png;base64,AAAA',
    });
    expect(container.textContent).not.toContain('Open');
  });

  it('shows the reason a screenshot failed and loads nothing', async () => {
    const load = vi.fn();
    await draw(
      pair({ text: 'The browser did not answer within 20 s.', isError: true }),
      { load },
    );
    expect(container.textContent).toContain(
      'Screenshot failed: The browser did not answer within 20 s.',
    );
    expect(load).not.toHaveBeenCalled();
  });
});

describe('a browser screenshot that could not be read', () => {
  it('reads it again by Retry, in the same box', async () => {
    let down = true;
    await draw(pair({ text: SAVED }), {
      load: async () => {
        if (down) {
          throw new Error('offline');
        }
        return 'data:image/png;base64,AAAA';
      },
    });
    const unread = container.querySelector<HTMLButtonElement>(
      '[data-slot="unread-picture"]',
    )!;
    const box = container.querySelector('[data-slot="picture-frame"]')!;
    const look = box.className;
    expect(box.contains(unread)).toBe(true);

    down = false;
    await act(async () => unread.click());
    expect(
      box.querySelector('[data-slot="browser-screenshot-image"]'),
    ).not.toBeNull();
    expect(container.querySelector('[data-slot="picture-frame"]')).toBe(box);
    expect(box.className).toBe(look);
  });

  it('gives up the box for a shot much lower than it, and for no other', async () => {
    const undo = stubClientSize(304, 228);
    try {
      const framed = async (url: string): Promise<boolean> => {
        await act(async () => root.render(null));
        await draw(pair({ text: SAVED }), { load: async () => url });
        const image = container.querySelector(
          '[data-slot="browser-screenshot-image"]',
        )!;
        expect(image.getAttribute('src')).toBe(url);
        return image.closest('[data-slot="picture-frame"]') !== null;
      };
      expect(await framed(pngOfSize(1200, 90))).toBe(false);
      expect(await framed(pngOfSize(48, 48))).toBe(false);
      expect(await framed(pngOfSize(1280, 800))).toBe(true);
    } finally {
      undo();
    }
  });
});
