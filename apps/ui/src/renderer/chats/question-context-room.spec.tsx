// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubThreadContextReader } from '../__fixtures__/thread-context-reader';
import { stubResizeObserver } from '../__tests__/stub-resize-observer';
import { QuestionContextMessages } from './question-context-messages';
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

/** jsdom lays nothing out: the scroller, the question's place and its buttons are stated. */
function layOut({
  scroller,
  question = 20,
}: {
  scroller: number;
  question?: number;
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
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const box = (top: number, height: number): DOMRect =>
        ({ top, height, bottom: top + height }) as DOMRect;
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

async function draw(scroller: string | null): Promise<HTMLElement> {
  const body = (
    <ThreadContextReaderContext.Provider
      value={stubThreadContextReader(() => Promise.resolve([]))}>
      <QuestionContextMessages threadRunId="thread-1" threadRequestId="r" />
      <div>
        <div data-slot="question-card-question">Which cache?</div>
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

  it('is put away whole in a card with less than a page card to spare', async () => {
    // 120px are spoken for, so 30 would be a sliver of the block.
    layOut({ scroller: 150 });

    const region = await draw('pinned-request-cards');

    expect(region.dataset.away).toBe('');
    expect(region.style.maxHeight).toBe('');
    expect(region.className).toContain('data-[away]:hidden');
  });

  it('holds a question of several lines whole, up to three of them', async () => {
    layOut({ scroller: 400, question: 90 });

    const region = await draw('pinned-request-cards');

    // 50 above the block's end, three 20px lines of a 90px question, 50px of buttons.
    expect(region.style.maxHeight).toBe('240px');
  });

  it('is not capped in the transcript, where nothing holds the question on screen', async () => {
    layOut({ scroller: 400 });

    const region = await draw(null);

    expect(region.style.maxHeight).toBe('');
  });
});
