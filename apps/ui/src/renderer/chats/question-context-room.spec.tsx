// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import type { QuestionAttachmentSet } from './question-attachments-payload';
import {
  QuestionContextFold,
  QuestionContextMessages,
  QuestionContextToggle,
  useQuestionContext,
} from './question-context-messages';
import { capRegion } from './question-context-room';
import { ThreadContextReaderContext } from './thread-question-context';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

stubResizeObserver();

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const slotOf = (element: Element): string | null =>
  element.getAttribute('data-slot');

const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });

const PAGE: QuestionAttachmentSet = {
  attachments: [
    { kind: 'artifact', artifactId: 'plan', title: 'Plan', version: 1 },
  ],
};

/** The block at its smallest in each of its layouts. */
interface Least {
  column: number;
  row: number;
  pages: number;
}

/** jsdom lays nothing out: the scroller, the question's place, its buttons and the block at its smallest are stated. */
function layOut({
  scroller,
  question = 20,
  least = { column: 0, row: 0, pages: 0 },
}: {
  scroller: number;
  question?: number;
  least?: Least;
}): void {
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
    function (this: Element) {
      return slotOf(this) === 'pinned-request-cards' ? scroller : 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
    function (this: HTMLElement) {
      return slotOf(this) === 'question-context-region' ? 200 : 0;
    },
  );
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    function (this: Element) {
      if (slotOf(this) !== 'question-context-region') {
        return 0;
      }
      const { dataset } = this as HTMLElement;
      if (dataset.pagesOnly !== undefined) {
        return least.pages;
      }
      return dataset.tight === undefined ? least.column : least.row;
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const box = (top: number, height: number): DOMRect =>
        ({ top, height, bottom: top + height }) as DOMRect;
      const bottom = this.getAttribute('data-bottom');
      if (bottom !== null) {
        return box(Number(bottom) - 20, 20);
      }
      switch (slotOf(this)) {
        case 'question-card-question':
          return box(250, question);
        case 'transcript-card-footer':
          return box(0, 50);
        default:
          return box(0, 0);
      }
    },
  );
}

/** The block of a card whose head holds the toggle, its messages folded. */
function HeadToggled(): React.JSX.Element | null {
  const context = useQuestionContext({
    threadRunId: 'thread-1',
    threadRequestId: 'r',
    folded: true,
  });
  return context === null ? null : (
    <>
      <QuestionContextToggle context={context} />
      <QuestionContextFold context={context} attachments={PAGE} />
    </>
  );
}

/** The ends of a question's options and of its own-answer field, down the page. */
interface Answers {
  options?: number[];
  field?: number;
}

async function draw(
  scroller: string | null,
  { options = [], field }: Answers = {},
  card?: React.ReactNode,
  block: React.ReactNode = (
    <QuestionContextMessages
      threadRunId="thread-1"
      threadRequestId="r"
      attachments={PAGE}
    />
  ),
): Promise<HTMLElement> {
  const asked = card ?? (
    <div data-slot="question-card-panel">
      <div data-slot="question-card-question">Which cache?</div>
      {options.length > 0 ? (
        <div data-slot="option-list">
          {options.map((end) => (
            <button key={end} type="button" data-bottom={end}>
              Option
            </button>
          ))}
        </div>
      ) : null}
      {field === undefined ? null : <input data-bottom={field} />}
    </div>
  );
  const body = (
    <ThreadContextReaderContext.Provider
      value={stubThreadContextReader(() => Promise.resolve([]))}>
      {block}
      <div>
        {asked}
        <div data-slot="transcript-card-footer" />
      </div>
    </ThreadContextReaderContext.Provider>
  );
  await act(async () => {
    root.render(
      scroller === null ? body : <div data-slot={scroller}>{body}</div>,
    );
    await Promise.resolve();
  });
  return container.querySelector<HTMLElement>(
    '[data-slot="question-context-region"]',
  )!;
}

describe('the transcript over a docked question', () => {
  it('stays at its end while the block is measured at its smallest', async () => {
    layOut({ scroller: 400 });
    const region = await draw('pinned-request-cards');
    const dock = document.createElement('div');
    dock.dataset.slot = 'pinned-request';
    const transcript = document.createElement('div');
    transcript.dataset.slot = 'transcript';
    let top = 0;
    Object.defineProperty(transcript, 'scrollTop', {
      get: () => {
        const most = region.style.maxHeight === '0px' ? 1067 : 1095;
        top = Math.min(top, most);
        return top;
      },
      set: (value: number) => {
        top = value;
      },
    });
    const least = vi.spyOn(Element.prototype, 'scrollHeight', 'get');
    least.mockImplementation(() => {
      void transcript.scrollTop;
      return 0;
    });
    const cards = region.closest('[data-slot="pinned-request-cards"]')!;
    cards.replaceWith(transcript, dock);
    dock.append(cards);
    transcript.scrollTop = 1095;

    capRegion(region);

    expect(least).toHaveBeenCalled();
    expect(transcript.scrollTop).toBe(1095);

    dock.replaceWith(cards);
    transcript.remove();
  });
});

describe('the block above a question in a card that scrolls', () => {
  // 250px down the scroller stands the question, 200 of them the block itself:
  // 50 + a 20px line + 50px of buttons are what the block must leave.
  it.each(['pinned-request-cards', 'attention-card-body', 'answer-popover'])(
    'is capped to what the question and its buttons leave in %s',
    async (scroller) => {
      layOut({ scroller: 400 });
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
        function (this: Element) {
          return slotOf(this) === scroller ? 400 : 0;
        },
      );

      const region = await draw(scroller);

      expect(region.style.maxHeight).toBe('280px');
      expect(region.className).toContain('overflow-y-auto');
    },
  );

  // The question ends 270px down the scroller; 50px of buttons follow it.
  it('leaves every option and the field in view while they are short', async () => {
    layOut({ scroller: 500 });

    const region = await draw('pinned-request-cards', {
      options: [316, 362],
      field: 408,
    });

    // 50 above the block's end, the question, 138px of answers and the buttons.
    expect(region.style.maxHeight).toBe('242px');
  });

  it('gives way for the whole of a field being typed in, however tall', async () => {
    layOut({ scroller: 500 });
    const region = await draw('pinned-request-cards', {
      options: [316, 362],
      field: 500,
    });
    // Too tall to be among the short answers, so only two options are kept.
    expect(region.style.maxHeight).toBe('288px');

    const field = container.querySelector('input')!;
    await act(async () => {
      field.focus();
      await nextFrame();
    });

    // 500 less the field's end under the question and the buttons.
    expect(region.style.maxHeight).toBe('150px');

    // Leaving the field gives the block its room back, but not under a press.
    const scroller = container.querySelector<HTMLElement>(
      '[data-slot="pinned-request-cards"]',
    )!;
    await act(async () => {
      scroller.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      field.blur();
      await nextFrame();
    });
    expect(region.style.maxHeight).toBe('150px');

    await act(async () => {
      scroller.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
      await nextFrame();
    });
    expect(region.style.maxHeight).toBe('288px');
  });

  describe('as the on-screen keyboard rises', () => {
    let resized: (target: Element) => void;

    beforeEach(() => {
      const callbacks: ResizeObserverCallback[] = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: ResizeObserverCallback) {
            callbacks.push(callback);
          }
          observe(): void {}
          unobserve(): void {}
          disconnect(): void {}
        },
      );
      resized = (target) =>
        callbacks.forEach((callback) =>
          callback(
            [{ target } as unknown as ResizeObserverEntry],
            {} as ResizeObserver,
          ),
        );
      window.matchMedia = vi.fn(
        (query: string) =>
          ({
            matches: query === '(pointer: coarse)',
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          }) as unknown as MediaQueryList,
      );
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      Reflect.deleteProperty(window, 'matchMedia');
    });

    const TALL_FIELD = { options: [316, 362], field: 500 };

    it('gives way once, in the frame the box is resized, not at the focus too', async () => {
      layOut({ scroller: 500 });
      const region = await draw('pinned-request-cards', TALL_FIELD);
      expect(region.style.maxHeight).toBe('288px');

      await act(async () => {
        container.querySelector('input')!.focus();
        await nextFrame();
      });
      expect(region.style.maxHeight).toBe('288px');

      layOut({ scroller: 450 });
      resized(region.parentElement!);
      expect(region.style.maxHeight).toBe('100px');
    });

    it('gives way after a while when no keyboard came', async () => {
      layOut({ scroller: 500 });
      const region = await draw('pinned-request-cards', TALL_FIELD);
      vi.useFakeTimers();

      container.querySelector('input')!.focus();
      vi.advanceTimersByTime(1100);

      expect(region.style.maxHeight).toBe('150px');
    });

    it('gives way at once when the focus comes from another field, the keyboard already up', async () => {
      layOut({ scroller: 500 });
      const region = await draw('pinned-request-cards', TALL_FIELD);
      const other = container.appendChild(document.createElement('textarea'));
      other.focus();

      await act(async () => {
        container.querySelector('input')!.focus();
        await nextFrame();
      });

      expect(region.style.maxHeight).toBe('150px');
    });
  });

  // With two options and a field the block gets the scroller less 258px, and
  // 46px more once the field gives way.
  const ANSWERS = { options: [316, 362], field: 408 };
  const LEAST = { column: 134, row: 94, pages: 46 };

  it('keeps its column when giving up the field is enough for it', async () => {
    // 42px with the field kept, 88px without it.
    layOut({ scroller: 300, least: { column: 80, row: 60, pages: 46 } });

    const region = await draw('pinned-request-cards', ANSWERS);

    expect(region.dataset.tight).toBeUndefined();
    expect(region.style.maxHeight).toBe('88px');
  });

  it('stands as its pages alone when its messages have no room to show', async () => {
    layOut({ scroller: 300, least: LEAST });

    const region = await draw('pinned-request-cards', ANSWERS);

    expect(region.dataset.pagesOnly).toBe('');
    expect(region.dataset.away).toBeUndefined();
    expect(region.style.maxHeight).toBe('88px');
    expect(
      region.querySelector('[data-slot="thread-question-context"]')!.className,
    ).toContain('group-data-[pages-only]/region:hidden');
  });

  it.each([
    ['the Needs you card', undefined],
    ['the manager’s card', <HeadToggled key="head" />],
  ])(
    'keeps its pages whole on %s where not even they fit, and lets the card scroll',
    async (_where, block) => {
      layOut({ scroller: 240, least: LEAST });

      const region = await draw(
        'pinned-request-cards',
        ANSWERS,
        undefined,
        block,
      );

      expect(region.dataset.away).toBeUndefined();
      expect(region.style.maxHeight).toBe('46px');
      expect(region.textContent).toContain('Plan');
    },
  );

  it('is put away whole when it has no page and its messages have no room, never cut to a sliver', async () => {
    layOut({ scroller: 240, least: LEAST });

    const region = await draw(
      'pinned-request-cards',
      ANSWERS,
      undefined,
      <QuestionContextMessages
        threadRunId="thread-1"
        threadRequestId="r"
        attachments={{ attachments: [] }}
      />,
    );

    expect(region.dataset.away).toBe('');
    expect(region.style.maxHeight).toBe('');
    expect(region.className).toContain('data-[away]:hidden');
  });

  it('keeps the messages the reader opened from the head readable where they have no room, and lets the card scroll', async () => {
    layOut({ scroller: 240, least: LEAST });
    const region = await draw(
      'pinned-request-cards',
      ANSWERS,
      undefined,
      <HeadToggled />,
    );
    expect(region.style.maxHeight).toBe('46px');

    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="thread-question-show-context"]',
        )!
        .click();
      await Promise.resolve();
    });

    expect(region.dataset.away).toBeUndefined();
    expect(region.style.maxHeight).toBe('160px');
  });

  it('leaves the card scrolled where it was, though measuring shortens it', async () => {
    layOut({ scroller: 300, least: { column: 80, row: 60, pages: 46 } });
    const region = await draw('pinned-request-cards', ANSWERS);
    const card = region.closest<HTMLElement>(
      '[data-slot="pinned-request-cards"]',
    )!;
    let scrolled = 67;
    Object.defineProperty(card, 'scrollTop', {
      configurable: true,
      get: () => scrolled,
      set: (value: number) => {
        scrolled = value;
      },
    });
    const heights = vi.spyOn(Element.prototype, 'scrollHeight', 'get');
    const laidOut = heights.getMockImplementation()!;
    heights.mockImplementation(function (this: Element) {
      // As a browser does with less to scroll, and never undoes.
      if ((this as HTMLElement).style.maxHeight === '0px') {
        scrolled = Math.min(scrolled, 5);
      }
      return laidOut.call(this);
    });

    act(() => capRegion(region));

    expect(scrolled).toBe(67);
  });

  it('is not capped in the transcript, where nothing holds the question on screen', async () => {
    layOut({ scroller: 400 });

    const region = await draw(null);

    expect(region.style.maxHeight).toBe('');
  });
});
