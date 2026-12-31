// @vitest-environment jsdom
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { GeniroApi } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import {
  mountIntoDocument,
  mountRoots,
} from '../__tests__/mount-into-document';
import { BrowserPaneContext } from './browser/browser-pane-context';
import { LocalImageLoaderContext } from './local-image-loader';
import {
  alignClass,
  MARKDOWN_CACHE_WEIGHT,
  MarkdownContent,
} from './markdown-content';
import type * as MarkdownImageBlocksModule from './markdown-image-blocks';
import { markdownImageBlocks } from './markdown-image-blocks';

vi.mock('./markdown-image-blocks', async (importOriginal) => {
  const actual = await importOriginal<typeof MarkdownImageBlocksModule>();
  return {
    ...actual,
    markdownImageBlocks: vi.fn(actual.markdownImageBlocks),
  };
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const render = mountIntoDocument();
const openRoot = mountRoots();

/** A real GFM table, parsed by the real remark-gfm the component uses. */
const ALIGNED_TABLE = [
  '| left | middle | right |',
  '| :--- | :----: | ----: |',
  '| a | b | c |',
].join('\n');

describe('MarkdownContent — prose takes the whole width', () => {
  // A `max-w-[72ch]` cap used to sit on every element below, and it was
  // REPORTED as a gap: the paragraph column ended around 530px inside an
  // 1150px pane, under a full-width composer. Reverting it — on the prose
  // elements or on any ancestor — fails here. jsdom lays nothing out, so the
  // utility IS the observable, and it is also the entire mechanism rather than
  // a proxy for one.
  //
  // `max-w-[` catches the arbitrary-value form the cap took (and any other
  // hand-written width ceiling); `max-w-full` is not a cap and is left alone —
  // the table wrapper carries one deliberately, to keep its own overflow.
  const isCap = (className: string): boolean => className.includes('max-w-[');

  it('caps no kind of PROSE block', () => {
    const el = render(
      <MarkdownContent
        content={[
          'A paragraph.',
          '',
          '# A heading',
          '',
          '- a list item',
          '',
          '> a quote',
        ].join('\n')}
      />,
    );
    // Headings render as `p` here (the component maps h1-h4 to sized
    // paragraphs), so both paragraphs are covered by this sweep.
    for (const selector of ['p', 'ul', 'blockquote']) {
      const nodes = [...el.querySelectorAll(selector)];
      expect(nodes.length).toBeGreaterThan(0);
      for (const node of nodes) {
        expect(isCap(node.className)).toBe(false);
        // …and no ancestor smuggled a cap in from above either.
        for (let up = node.parentElement; up; up = up.parentElement) {
          expect(isCap(up.className)).toBe(false);
        }
      }
    }
  });
});

describe('MarkdownContent links to an IPv6 address', () => {
  it.each([
    ['[Preview](http://[::1]:5173/app?a=1)', 'http://[::1]:5173/app?a=1'],
    ['<http://[::1]:5173>', 'http://[::1]:5173'],
    ['[Preview](https://[2001:db8::1]/)', 'https://[2001:db8::1]/'],
    [
      '[Report](https://example.com/a[1]?q=[::1])',
      'https://example.com/a%5B1%5D?q=%5B::1%5D',
    ],
  ])('keeps the host of %s one a browser opens', (content, href) => {
    const link = render(<MarkdownContent content={content} />).querySelector(
      'a',
    );

    expect(link?.getAttribute('href')).toBe(href);
  });
});

describe('MarkdownContent headings', () => {
  it('marks each heading with its level, so a page can size them', () => {
    const el = render(
      <MarkdownContent content={'# One\n\n## Two\n\n### Three\n\n#### Four'} />,
    );

    expect(
      [...el.querySelectorAll('[data-md-heading]')].map((heading) => [
        heading.getAttribute('data-md-heading'),
        heading.textContent,
      ]),
    ).toEqual([
      ['1', 'One'],
      ['2', 'Two'],
      ['3', 'Three'],
      ['4', 'Four'],
    ]);
  });
});

describe('MarkdownContent code', () => {
  it('routes a fenced block through the app CodeBlock, with its language', () => {
    const el = render(<MarkdownContent content={'```ts\nconst a = 1;\n```'} />);
    const block = el.querySelector('[data-slot="code-block"]');
    expect(block).not.toBeNull();
    expect(block?.getAttribute('data-language')).toBe('typescript');
    // Routing is the point: a fenced block must get the same surface a tool
    // payload gets, copy affordance included.
    expect(el.querySelector('button[aria-label="Copy code"]')).not.toBeNull();
  });

  it('does not nest a <pre> inside a <pre>', () => {
    // CodeBlock renders its own <pre>; leaving the markdown `pre` renderer in
    // place would produce invalid HTML the browser silently reflows.
    const el = render(<MarkdownContent content={'```ts\nconst a = 1;\n```'} />);
    expect(el.querySelectorAll('pre pre')).toHaveLength(0);
  });
});

describe('MarkdownContent — nothing overflows the transcript sideways', () => {
  // The transcript pane could be dragged sideways, clipping the conversation
  // off its own edge. Its scroller now states `overflow-x-hidden`, so anything
  // still overflowing would be CLIPPED rather than reachable — which makes
  // these three the load-bearing half of that fix, not cosmetics.

  it('breaks a long inline-code path instead of running past the pane', () => {
    // Inline code in this transcript is overwhelmingly an absolute path or a
    // branch name: one token, and for a path not one a browser breaks on its
    // own (it breaks AFTER `/`, never before, so a long leading directory
    // still overhangs). `break-words` is not enough — it only breaks a word
    // that cannot fit on a line by itself.
    const el = render(
      <MarkdownContent content="see `/Users/someone/Desktop/Projects/Geniro/geniro-app/apps/daemon/src/v1/agents/services/chat.service.ts` for it" />,
    );
    const code = el.querySelector('code');

    expect(code?.className).toContain('break-all');
  });

  it('keeps a wide table’s overflow inside its own wrapper', () => {
    // The wrapper is a flex ITEM, whose min-width defaults to its content — so
    // without `min-w-0` it grew to the table's full width, `overflow-x-auto`
    // had nothing left to clip, and the overflow was handed to the transcript.
    const el = render(<MarkdownContent content={ALIGNED_TABLE} />);
    const wrapper = el.querySelector('table')?.parentElement;

    expect(wrapper?.className).toContain('min-w-0');
    expect(wrapper?.className).toContain('max-w-full');
  });
});

describe('MarkdownContent tables', () => {
  it('fits a table to the pane, and says so when it cannot', () => {
    const el = render(<MarkdownContent content={ALIGNED_TABLE} />);
    const wrapper = el.querySelector('table')?.parentElement;
    const table = el.querySelector('table');

    // `w-full` so the table FITS and its cells wrap. This assertion is the
    // inverse of the one it replaced, deliberately: that version reasoned that
    // a table which never overflows never scrolls, and optimised for having
    // something to scroll rather than for the reader seeing the table.
    expect(table?.className).toContain('w-full');
    // Cells stop shrinking at a readable floor, so a very wide table reaches
    // the scroll fallback instead of becoming vertical letter stacks.
    expect(el.querySelector('th')?.className).toContain('min-w-24');
    expect(el.querySelector('td')?.className).toContain('min-w-24');
    // And when the fallback IS reached it must be visible. macOS overlay
    // scrollbars take no layout space and are invisible at rest — measured,
    // 229px of a 9-column table hidden with a 0px scrollbar — so a scroll
    // container with no forced track reads as simply cut off.
    expect(wrapper?.className).toContain('overflow-x-auto');
    expect(wrapper?.className).toContain('scroll-x-visible');
  });
});

describe('MarkdownContent — a table whose header row is blank', () => {
  /**
   * The shape an agent actually emits when it wants a bare label/value table:
   * a header row of empty cells above the separator. remark-gfm parses this as
   * a real header, so the `th` fill paints a grey band over nothing.
   */
  const HEADERLESS_TABLE = [
    '|  |  |',
    '| --- | --- |',
    '| Fixed | 19 |',
    '| Refuted | F6 |',
  ].join('\n');

  it('renders no header row at all when every header cell is empty', () => {
    const el = render(<MarkdownContent content={HEADERLESS_TABLE} />);
    // The band the user reported IS the thead. Asserting on the element rather
    // than on its class is what makes this pin the behaviour: restyling `th`
    // and leaving the row in place would still show an empty bordered stripe.
    expect(el.querySelector('thead')).toBeNull();
    expect(el.querySelectorAll('th')).toHaveLength(0);
    // The data survives — this drops a blank header, not the table.
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(el.textContent).toContain('Fixed');
    expect(el.textContent).toContain('Refuted');
  });

  it('KEEPS a header whose cells hold only an image', () => {
    // The suppression drops the whole `thead`, children included — so a
    // text-only test does not merely leave a band on screen, it deletes a
    // header somebody wrote. An image has no text node anywhere beneath it.
    const el = render(
      <MarkdownContent
        content={['| ![chart](a.png) |', '| --- |', '| 1 |'].join('\n')}
      />,
    );
    expect(el.querySelector('thead')).not.toBeNull();
    // The suppression reads the HAST node, where the cell still holds an `img`
    // — so the header survives whether or not the bytes ever arrive. What is
    // rendered in its place is `MarkdownImage`'s business: with no loader in
    // context a local reference stands in for itself rather than becoming a
    // broken box.
    expect(
      el.querySelectorAll('thead [data-slot="markdown-image-loading"]'),
    ).toHaveLength(1);
  });
});

describe('alignClass — the align-PROP fallback', () => {
  it('reads the style react-markdown actually produces today', () => {
    // Probe-verified: react-markdown translates the hast `align` property into
    // `style.textAlign` before the component sees it, so this is the live path
    // and both table tests above go through it.
    expect(alignClass({ textAlign: 'center' }, undefined)).toBe('text-center');
    expect(alignClass({ textAlign: 'right' }, undefined)).toBe('text-right');
    expect(alignClass(undefined, undefined)).toBe('text-left');
  });
});

describe('MarkdownContent — links and the chat browser', () => {
  const link = (el: HTMLElement): HTMLAnchorElement => {
    const anchor = el.querySelector('a');
    if (anchor === null) {
      throw new Error('no link rendered');
    }
    return anchor;
  };
  const click = (anchor: HTMLAnchorElement, init: MouseEventInit): boolean => {
    let notPrevented = true;
    act(() => {
      notPrevented = anchor.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, ...init }),
      );
    });
    return notPrevented;
  };
  const withPane = (
    openUrl: (url: string) => void,
    isOpen: boolean,
  ): HTMLAnchorElement =>
    link(
      render(
        <BrowserPaneContext.Provider
          value={{ openPane: vi.fn(), openUrl, isOpen: () => isOpen }}>
          <MarkdownContent content="[docs](https://example.com/a)" />
        </BrowserPaneContext.Provider>,
      ),
    );

  it('opens a transcript link in the pane while the pane is open; ⌘-click opens the system browser', () => {
    const openUrl = vi.fn();
    const anchor = withPane(openUrl, true);

    expect(click(anchor, { button: 0 })).toBe(false);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://example.com/a');

    expect(click(anchor, { button: 0, metaKey: true })).toBe(true);
    expect(click(anchor, { button: 0, ctrlKey: true })).toBe(true);
    expect(openUrl).toHaveBeenCalledTimes(1);
    expect(anchor.target).toBe('_blank');
  });

  it('leaves a transcript link to the system browser while the pane is closed', () => {
    const openUrl = vi.fn();
    const anchor = withPane(openUrl, false);

    expect(click(anchor, { button: 0 })).toBe(true);
    expect(openUrl).not.toHaveBeenCalled();
  });

  it('leaves a non-web link to the system', () => {
    const openUrl = vi.fn();
    const anchor = link(
      render(
        <BrowserPaneContext.Provider
          value={{ openPane: vi.fn(), openUrl, isOpen: () => true }}>
          <MarkdownContent content="[mail](mailto:a@b.co)" />
        </BrowserPaneContext.Provider>,
      ),
    );
    click(anchor, { button: 0 });
    expect(openUrl).not.toHaveBeenCalled();
  });
});

describe('MarkdownContent — an image sits on a line of its own', () => {
  const PIXEL = '![a](data:image/png;base64,iVBORw0KGgo=)';
  const boxOf = (el: HTMLElement): Element => {
    const box = el.querySelector('[data-slot="zoomable-image"]');
    expect(box).not.toBeNull();
    return box!;
  };

  it('takes the whitespace off the text on either side of an image mid-sentence', () => {
    const el = render(
      <MarkdownContent
        content={`Подписано «Максимум». ${PIXEL} Next sentence.`}
      />,
    );
    const box = boxOf(el);
    expect(box.previousSibling?.textContent).toBe('Подписано «Максимум».');
    expect(box.nextSibling?.textContent).toBe('Next sentence.');
  });

  it('keeps an image inside a tight list item, with its neighbours trimmed', () => {
    const el = render(
      <MarkdownContent content={`1. **Bold** text ${PIXEL} more`} />,
    );
    const box = boxOf(el);
    expect(box.closest('li')).not.toBeNull();
    expect(box.previousSibling?.textContent).toBe(' text');
    expect(box.nextSibling?.textContent).toBe('more');
  });
});

describe('MarkdownContent — a link to a local path shows it in Finder', () => {
  async function pressLinkIn(content: string): Promise<{
    link: HTMLAnchorElement | null;
    calls: string[][];
  }> {
    const preload = window.geniro;
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      get: () => ({ isActive: true }),
    });
    const showInFinder = vi.fn<GeniroApi['showInFinder']>(() =>
      Promise.resolve({ shown: 'revealed' }),
    );
    window.geniro = createPreloadStub({ showInFinder });
    try {
      const link = render(<MarkdownContent content={content} />).querySelector(
        'a',
      );
      if (link !== null) {
        await act(async () => {
          link.dispatchEvent(
            new MouseEvent('click', {
              bubbles: true,
              cancelable: true,
              button: 0,
            }),
          );
          await Promise.resolve();
        });
      }
      return { link, calls: showInFinder.mock.calls };
    } finally {
      Reflect.deleteProperty(navigator, 'userActivation');
      window.geniro = preload;
    }
  }

  it.each([
    '/Users/me/Library/Application Support/Geniro/notes.md',
    '/Users/me/Мои файлы/видео демо.mp4',
    '/Users/me/Library/Application Support/Geniro/plan pages',
    '/Users/me/Документы/страница.html',
  ])('makes a clickable link of %s and shows that exact path', async (path) => {
    const { link, calls } = await pressLinkIn(`see [it](${path}) here`);

    expect(link?.textContent).toBe('it');
    expect(link?.title).toBe('Show in Finder');
    expect(calls).toEqual([[path]]);
  });
});

describe('MarkdownContent — a row opened again', () => {
  const parses = (): number => vi.mocked(markdownImageBlocks).mock.calls.length;

  function row(): {
    show: (content: React.ReactNode) => HTMLElement;
    close: () => void;
  } {
    const { root, container } = openRoot();
    const draw = (node: React.ReactNode): void => {
      act(() => {
        root.render(node);
      });
    };
    return {
      show: (node) => {
        draw(node);
        return container;
      },
      close: () => draw(null),
    };
  }

  it('is not parsed again, and looks the same', () => {
    const view = row();
    const text = '**Kept** row with a [link](https://geniro.io) and `code`.';
    const first = view.show(<MarkdownContent content={text} />).innerHTML;
    view.close();
    const before = parses();

    const second = view.show(<MarkdownContent content={text} />).innerHTML;

    expect(parses()).toBe(before);
    expect(second).toBe(first);
  });

  it('keeps the text a row closed on, never the ones it passed through', () => {
    const view = row();
    view.show(<MarkdownContent content="typed: a" />);
    view.show(<MarkdownContent content="typed: ab" />);
    expect(
      view.show(<MarkdownContent content="typed: abc" />).textContent,
    ).toBe('typed: abc');
    view.close();
    const before = parses();

    expect(
      view.show(<MarkdownContent content="typed: abc" />).textContent,
    ).toBe('typed: abc');
    expect(parses()).toBe(before);
    view.close();

    expect(view.show(<MarkdownContent content="typed: a" />).textContent).toBe(
      'typed: a',
    );
    expect(parses()).toBe(before + 1);
  });

  it('keeps a bare picture path drawn as text apart from one drawn as a picture', () => {
    const view = row();
    const text = 'Look: /tmp/kept/shot.png';
    const picture = '[data-slot^="markdown-image-"]';
    expect(
      view.show(<MarkdownContent content={text} />).querySelector(picture),
    ).toBeNull();
    view.close();

    const drawn = view.show(<MarkdownContent content={text} barePictures />);

    expect(drawn.querySelector(picture)).not.toBeNull();
  });

  it('never hands a plain row what a caller with its own pictures drew, or the reverse', () => {
    const view = row();
    const source = 'file:///Applications/Geniro.app/asset.png';
    const text = `![kept](${source})`;
    const trusted = new Set([source]);
    expect(
      view
        .show(<MarkdownContent content={text} trusted={trusted} />)
        .innerHTML.includes(source),
    ).toBe(true);
    view.close();

    expect(
      view.show(<MarkdownContent content={text} />).innerHTML,
    ).not.toContain(source);
    view.close();

    const image = vi.fn(() => <span>own picture</span>);
    expect(
      view.show(<MarkdownContent content={text} image={image} />).textContent,
    ).toBe('own picture');
  });

  it('forgets the oldest rows once the kept weight passes its cap', () => {
    const view = row();
    view.show(<MarkdownContent content="the oldest kept row" />);
    view.close();
    view.show(
      <MarkdownContent content={'x'.repeat(MARKDOWN_CACHE_WEIGHT - 50)} />,
    );
    view.close();
    const before = parses();

    view.show(<MarkdownContent content="the oldest kept row" />);

    expect(parses()).toBe(before + 1);
  });

  it('weighs a row by the elements it keeps, not by its text alone', () => {
    const view = row();
    const sparseTable = [
      `|${' h |'.repeat(40)}`,
      `|${' - |'.repeat(40)}`,
      '| 1 |',
      ...Array.from({ length: 19 }, () => '| |'),
    ].join('\n');
    view.show(<MarkdownContent content="a row beside a wide table" />);
    view.close();
    view.show(
      <MarkdownContent content={'x'.repeat(MARKDOWN_CACHE_WEIGHT - 10_000)} />,
    );
    view.close();
    expect(
      view
        .show(<MarkdownContent content={sparseTable} />)
        .querySelectorAll('td'),
    ).toHaveLength(800);
    view.close();
    const before = parses();

    view.show(<MarkdownContent content="a row beside a wide table" />);

    expect(parses()).toBe(before + 1);
  });
});

describe('MarkdownContent of a text written outside this Mac', () => {
  const withLoader = (
    load: (path: string) => Promise<string>,
    text: React.JSX.Element,
  ): React.JSX.Element => (
    <LocalImageLoaderContext.Provider value={load}>
      {text}
    </LocalImageLoaderContext.Provider>
  );

  it('loads no picture and offers no local file or app address, and keeps https links', () => {
    const load = vi.fn(() => Promise.withResolvers<string>().promise);
    const picture = '![shot](/tmp/shots/a.png)';
    render(withLoader(load, <MarkdownContent content={picture} />));
    expect(load).toHaveBeenCalledOnce();
    load.mockClear();

    const el = render(
      withLoader(
        load,
        <MarkdownContent
          foreign
          content={[
            picture,
            '![inline](data:image/png;base64,AAAA)',
            '![photo](https://example.com/a.png)',
            '[![badge](https://example.com/b.png)](https://example.com/build)',
            '[open](open:/tmp/notes.md) [show](reveal:/tmp/notes.md)',
            '[path](/tmp/notes.md) [app](#/settings) [plain](http://example.com)',
            '[docs](https://example.com/docs)',
          ].join('\n\n')}
        />,
      ),
    );

    expect(load).not.toHaveBeenCalled();
    expect(el.querySelector('img')).toBeNull();
    expect(
      [...el.querySelectorAll('a')].map((link) => link.getAttribute('href')),
    ).toEqual([
      'https://example.com/a.png',
      'https://example.com/build',
      'https://example.com/docs',
    ]);
    for (const words of ['shot', 'open', 'show', 'path', 'app', 'plain']) {
      expect(el.textContent).toContain(words);
    }
  });
});
