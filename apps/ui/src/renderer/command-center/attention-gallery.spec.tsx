// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boardCard } from '../__fixtures__/board-cards';
import {
  approvalRequest,
  questionRequest,
} from '../__fixtures__/open-requests';
import { TranscriptCardFooter } from '../components/transcript-card';
import { ZoomableImage } from '../components/ui/image-viewer';
import { AttentionGallery } from './attention-gallery';
import { type AttentionCard, attentionCountsOf } from './use-attention-cards';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

const QUESTION: AttentionCard = {
  key: 'request:q:q-1',
  at: '2026-11-27T08:00:00.000Z',
  kind: 'question',
  request: questionRequest('q', 'q-1'),
};
const APPROVAL: AttentionCard = {
  key: 'request:a:a-1',
  at: '2026-11-27T09:00:00.000Z',
  kind: 'approval',
  request: approvalRequest('a', 'a-1'),
};
const FAILED: AttentionCard = {
  key: 'failed:t2',
  at: '2026-11-27T09:30:00.000Z',
  kind: 'failed',
  card: boardCard('t2', { status: 'failed' }),
};
const REVIEW: AttentionCard = {
  key: 'review:lesson:l-1',
  at: '2026-11-27T11:00:00.000Z',
  kind: 'review',
  review: 'lesson',
  id: 'l-1',
};
const FINISHED: AttentionCard = {
  key: 'finished:t1',
  at: '2026-11-27T10:00:00.000Z',
  kind: 'finished',
  card: boardCard('t1', { column: 'done' }),
};

function paint(
  cards: readonly AttentionCard[],
  onClose = vi.fn(),
  phone = false,
  open = true,
  render: (card: AttentionCard) => React.ReactNode = (card) => (
    <div data-testid={card.key}>
      <span>{card.kind}</span>
      <button type="button">open {card.key}</button>
      <textarea aria-label={`answer ${card.key}`} />
    </div>
  ),
  extra: Partial<React.ComponentProps<typeof AttentionGallery>> = {},
): HTMLElement {
  container ??= document.createElement('div');
  if (!container.isConnected) {
    document.body.appendChild(container);
  }
  root ??= createRoot(container);
  act(() =>
    root!.render(
      <AttentionGallery
        open={open}
        onClose={onClose}
        cards={cards}
        counts={attentionCountsOf(cards)}
        phone={phone}
        {...extra}
        renderCard={render}
      />,
    ),
  );
  return document.body;
}

const current = (): string | null =>
  document.body
    .querySelector<HTMLElement>(
      '[data-slot="attention-card"][aria-current="true"]',
    )
    ?.getAttribute('data-card-key') ?? null;

const counter = (): string =>
  document.body.querySelector('[data-slot="attention-gallery-position"]')
    ?.textContent ?? '';

const press = (slot: string): void =>
  act(() =>
    document.body
      .querySelector<HTMLButtonElement>(`[data-slot="${slot}"]`)!
      .click(),
  );

const PICTURE_SRC =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function paintPictures(cards: readonly AttentionCard[]): void {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <AttentionGallery
        open
        onClose={vi.fn()}
        cards={cards}
        counts={attentionCountsOf(cards)}
        phone={false}
        renderCard={(card) => (
          <ZoomableImage
            imgSlot="markdown-image"
            src={PICTURE_SRC}
            alt={`picture ${card.key}`}
          />
        )}
      />,
    ),
  );
}

const pictureOf = (cardKey: string): HTMLImageElement =>
  document.body.querySelector<HTMLImageElement>(
    `[data-card-key="${cardKey}"] img[data-slot="markdown-image"]`,
  )!;

const mouse = (
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  clientX: number,
): void =>
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerType: 'mouse',
        pointerId: 1,
        button: 0,
        clientX,
      }),
    );
  });

function dragMouse(from: Element, by: number): void {
  mouse(from, 'pointerdown', 300);
  mouse(from, 'pointermove', 300 + by / 2);
  mouse(from, 'pointermove', 300 + by);
  mouse(from, 'pointerup', 300 + by);
  act(() => {
    (from as HTMLElement).click();
  });
}

const viewerOpen = (): boolean =>
  document.body.querySelector('[data-slot="image-viewer-image"]') !== null;

const key = (target: Element, name: string): void =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true }),
    );
  });

describe('AttentionGallery', () => {
  it('moves one card per press of → and ←, and the counter follows', () => {
    paint([QUESTION, APPROVAL, FINISHED]);

    expect(current()).toBe(QUESTION.key);
    expect(counter()).toBe('1 of 3');
    press('attention-gallery-next');
    expect(current()).toBe(APPROVAL.key);
    expect(counter()).toBe('2 of 3');
    press('attention-gallery-prev');
    expect(current()).toBe(QUESTION.key);
  });

  it('moves one card per arrow key, and not while typing an answer', () => {
    paint([QUESTION, APPROVAL]);
    const gallery = document.body.querySelector(
      '[data-slot="attention-gallery"]',
    )!;

    key(gallery, 'ArrowRight');
    expect(current()).toBe(APPROVAL.key);
    const field = document.body.querySelector<HTMLTextAreaElement>(
      `textarea[aria-label="answer ${APPROVAL.key}"]`,
    )!;
    key(field, 'ArrowLeft');
    expect(current()).toBe(APPROVAL.key);
  });

  it('keeps the card in view when a card arrives ahead of it', () => {
    paint([QUESTION, FINISHED]);
    press('attention-gallery-next');
    expect(current()).toBe(FINISHED.key);

    paint([QUESTION, APPROVAL, FINISHED]);

    expect(current()).toBe(FINISHED.key);
    expect(counter()).toBe('3 of 3');
  });

  it('opens on the first card, whatever arrived while it was closed', () => {
    paint([FINISHED], vi.fn(), false, false);
    paint([QUESTION, APPROVAL, FAILED, FINISHED], vi.fn(), false, false);

    paint([QUESTION, APPROVAL, FAILED, FINISHED]);

    expect(current()).toBe(QUESTION.key);
    expect(counter()).toBe('1 of 4');
  });

  it('opens again on the first card after it was closed on a later one', () => {
    paint([QUESTION, APPROVAL, FINISHED]);
    press('attention-gallery-next');
    press('attention-gallery-next');
    expect(counter()).toBe('3 of 3');

    paint([QUESTION, APPROVAL, FINISHED], vi.fn(), false, false);
    paint([QUESTION, APPROVAL, FINISHED]);

    expect(current()).toBe(QUESTION.key);
    expect(counter()).toBe('1 of 3');
  });

  it('puts the card that followed a done one in its place, not one that arrived there', () => {
    paint([QUESTION, APPROVAL, FINISHED]);
    press('attention-gallery-next');

    paint([QUESTION, FAILED, FINISHED]);

    expect(current()).toBe(FINISHED.key);
    expect(counter()).toBe('3 of 3');
  });

  it('keeps the arrow keys working once a press of → or ← reaches the end', () => {
    paint([QUESTION, APPROVAL]);
    const gallery = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-gallery"]',
    )!;
    const next = document.body.querySelector<HTMLButtonElement>(
      '[data-slot="attention-gallery-next"]',
    )!;
    act(() => next.focus());

    press('attention-gallery-next');

    expect(next.disabled).toBe(true);
    expect(document.activeElement).toBe(gallery);
    key(document.activeElement!, 'ArrowLeft');
    expect(current()).toBe(QUESTION.key);
  });

  it('keeps focus in the gallery when the card holding it moves out of view', () => {
    paint([QUESTION, APPROVAL, FINISHED]);
    const gallery = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-gallery"]',
    )!;
    const open = [...document.body.querySelectorAll('button')].find(
      (button) => button.textContent === `open ${QUESTION.key}`,
    )!;
    act(() => open.focus());

    key(open, 'ArrowRight');

    expect(current()).toBe(APPROVAL.key);
    expect(document.activeElement).toBe(gallery);
  });

  it('puts the next card in the place of one whose thing is done', () => {
    paint([QUESTION, APPROVAL, FINISHED]);
    press('attention-gallery-next');

    paint([QUESTION, FINISHED]);

    expect(current()).toBe(FINISHED.key);
  });

  it('lets only the card in view take focus, and brings a neighbour into view on a press', () => {
    paint([QUESTION, APPROVAL]);
    const bodies = [
      ...document.body.querySelectorAll<HTMLElement>(
        '[data-slot="attention-card-body"]',
      ),
    ];

    expect(bodies.map((body) => body.hasAttribute('inert'))).toEqual([
      false,
      true,
    ]);
    const peek = document.body.querySelectorAll<HTMLElement>(
      '[data-slot="attention-card-peek"]',
    );
    expect(peek).toHaveLength(1);

    act(() => peek[0]!.click());

    expect(current()).toBe(APPROVAL.key);
  });

  it('never blocks a sideways finger swipe on the track or a card', () => {
    paint([QUESTION, APPROVAL]);
    const swiped = [
      document.body.querySelector('[data-slot="attention-gallery-track"]')!,
      ...document.body.querySelectorAll('[data-slot="attention-card"]'),
    ];

    for (const element of swiped) {
      expect(element.className).not.toMatch(/touch-(pan-y|none)/);
      expect((element as HTMLElement).style.touchAction).toBe('');
    }
  });

  it('moves one card per mouse drag that starts on a picture, both ways, without opening it', () => {
    paintPictures([QUESTION, APPROVAL, FINISHED]);

    dragMouse(pictureOf(QUESTION.key), -120);
    expect(current()).toBe(APPROVAL.key);
    expect(viewerOpen()).toBe(false);

    dragMouse(pictureOf(APPROVAL.key), 120);
    expect(current()).toBe(QUESTION.key);
    expect(viewerOpen()).toBe(false);
  });

  it('moves one card per mouse drag that starts on a card, but not on its button', () => {
    paint([QUESTION, APPROVAL]);
    const text = document.body.querySelector(
      `[data-testid="${QUESTION.key}"] span`,
    )!;
    const button = [...document.body.querySelectorAll('button')].find(
      (element) => element.textContent === `open ${APPROVAL.key}`,
    )!;

    dragMouse(text, -120);
    expect(current()).toBe(APPROVAL.key);
    dragMouse(button, 120);
    expect(current()).toBe(APPROVAL.key);
  });

  it('keeps a picture from being dragged out of the gallery as an image', () => {
    paintPictures([QUESTION, APPROVAL]);
    const dragstart = new Event('dragstart', {
      bubbles: true,
      cancelable: true,
    });

    act(() => {
      pictureOf(QUESTION.key).dispatchEvent(dragstart);
    });

    expect(dragstart.defaultPrevented).toBe(true);
  });

  it('still opens a picture on a plain click', () => {
    paintPictures([QUESTION, APPROVAL]);

    dragMouse(pictureOf(QUESTION.key), 0);

    expect(current()).toBe(QUESTION.key);
    expect(viewerOpen()).toBe(true);
  });

  it('holds one history entry on a phone, so one Back closes it', async () => {
    const before = window.history.length;

    paint([QUESTION], vi.fn(), true);
    await act(async () => {
      await Promise.resolve();
    });

    expect(window.history.length - before).toBe(1);
  });

  it('names the inbox it loads, and never says all caught up, before its sources answered', () => {
    paint([], vi.fn(), false, true, undefined, { loaded: false });

    expect(
      document.body.querySelector('[data-slot="loading-state"]')?.textContent,
    ).toContain('Loading your inbox…');
    expect(document.body.textContent).not.toContain('All caught up');
  });

  it('shows a failed first read with Retry instead of all caught up', () => {
    const onRetry = vi.fn();
    paint([], vi.fn(), false, true, undefined, {
      loaded: false,
      error: 'daemon down',
      onRetry,
    });

    expect(
      document.body.querySelector('[data-slot="load-failed"]')?.textContent,
    ).toContain('daemon down');
    expect(document.body.textContent).not.toContain('All caught up');
    act(() =>
      document.body
        .querySelector<HTMLButtonElement>('[data-slot="load-failed"] button')!
        .click(),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says all caught up when nothing waits', () => {
    paint([]);

    expect(
      document.body.querySelector('[data-slot="attention-gallery-empty"]')
        ?.textContent,
    ).toContain('All caught up');
    expect(
      document.body.querySelector('[data-slot="attention-gallery-track"]'),
    ).toBeNull();
  });

  it('heads the gallery with the split by kind, each count with its icon, a failed card counted under a red tag of its own', () => {
    paint([QUESTION, APPROVAL, FAILED, FINISHED, REVIEW]);
    const tags = [
      ...document.body.querySelectorAll<HTMLElement>(
        '[data-slot="attention-gallery-split"] [data-slot="tag"]',
      ),
    ];

    expect(tags.map((tag) => [tag.dataset.group, tag.textContent])).toEqual([
      ['questions', '1 question'],
      ['approvals', '1 approval'],
      ['failed', '1 failed'],
      ['finished', '1 finished'],
      ['reviews', '1 review'],
    ]);
    for (const tag of tags) {
      expect(tag.querySelector('svg')).not.toBeNull();
    }
    const failed = tags.find((tag) => tag.dataset.group === 'failed')!;
    expect(failed.className).toContain('bg-destructive-soft');
    expect(failed.querySelector('span')!.className).toContain(
      'text-destructive',
    );
    const reviews = tags.find((tag) => tag.dataset.group === 'reviews')!;
    expect(reviews.querySelector('svg')!.getAttribute('class')).toContain(
      'lucide-inbox',
    );
  });

  it('counts a finish that needs a decision under its own flag tag, ahead of failed and finished', () => {
    const decision: AttentionCard = {
      key: 'finished:t3',
      at: '2026-11-27T10:30:00.000Z',
      kind: 'decision',
      card: boardCard('t3', { column: 'done' }),
    };
    paint([QUESTION, decision, FAILED, FINISHED]);
    const tags = [
      ...document.body.querySelectorAll<HTMLElement>(
        '[data-slot="attention-gallery-split"] [data-slot="tag"]',
      ),
    ];

    expect(tags.map((tag) => [tag.dataset.group, tag.textContent])).toEqual([
      ['questions', '1 question'],
      ['decisions', '1 needs decision'],
      ['failed', '1 failed'],
      ['finished', '1 finished'],
    ]);
    const flag = tags.find((tag) => tag.dataset.group === 'decisions')!;
    expect(flag.className).toContain('bg-attention-soft');
    expect(flag.querySelector('svg')!.getAttribute('class')).toContain(
      'lucide-flag',
    );
  });

  it('gives the phone pager arrows a 44px press and keeps the bottom clear of the home indicator', () => {
    paint([QUESTION, APPROVAL], vi.fn(), true);

    for (const side of ['prev', 'next']) {
      expect(
        document.body.querySelector(
          `[data-slot="attention-gallery-step-${side}"]`,
        )!.className,
      ).toContain('size-[44px]');
    }
    expect(
      document.body.querySelector('[data-slot="attention-gallery"]')!.className,
    ).toContain('env(safe-area-inset-bottom)');
  });
});

describe('AttentionGallery across a width change', () => {
  const CARDS = [QUESTION, APPROVAL, FAILED, REVIEW, FINISHED];

  afterEach(() => {
    vi.useRealTimers();
  });

  /** The geometry jsdom does not lay out: the track's width and each slide's place and width. */
  function layOut(
    slide: number,
    stride: number,
    viewport: number,
  ): HTMLElement {
    const track = document.querySelector<HTMLElement>(
      '[data-slot="attention-gallery-track"]',
    )!;
    Object.defineProperty(track, 'clientWidth', {
      configurable: true,
      get: () => viewport,
    });
    Object.defineProperty(track, 'scrollLeft', {
      configurable: true,
      writable: true,
      value: track.scrollLeft,
    });
    track.querySelectorAll<HTMLElement>('[data-card-key]').forEach((el, at) => {
      Object.defineProperty(el, 'offsetLeft', {
        configurable: true,
        get: () => at * stride,
      });
      Object.defineProperty(el, 'clientWidth', {
        configurable: true,
        get: () => slide,
      });
    });
    return track;
  }

  /** The browser's own scroll: it snaps to a neighbour and reports the scroll. */
  function snapped(track: HTMLElement, left: number): void {
    act(() => {
      track.scrollLeft = left;
      track.dispatchEvent(new Event('scroll'));
    });
  }

  function settle(track: HTMLElement): void {
    act(() => {
      track.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(120);
    });
  }

  function windowWidth(width: number): void {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: width,
    });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
  }

  it('keeps the card in view when the layout turns into the phone one, though the browser first snaps to a neighbour', () => {
    vi.useFakeTimers();
    paint(CARDS, vi.fn(), false);
    let track = layOut(300, 320, 400);
    press('attention-gallery-next');
    press('attention-gallery-next');
    press('attention-gallery-next');
    expect(current()).toBe(REVIEW.key);
    expect(track.scrollLeft).toBe(910);

    track = layOut(360, 380, 380);
    snapped(track, 750);
    paint(CARDS, vi.fn(), true);
    expect(track.scrollLeft).toBe(1130);
    settle(track);
    expect(current()).toBe(REVIEW.key);
    expect(counter()).toBe('4 of 5');
  });

  it('keeps the card in view when the window changes width, both ways, though the browser first snaps to a neighbour', () => {
    vi.useFakeTimers();
    paint(CARDS, vi.fn(), false);
    let track = layOut(300, 320, 400);
    press('attention-gallery-next');
    press('attention-gallery-next');
    press('attention-gallery-next');
    expect(track.scrollLeft).toBe(910);

    track = layOut(360, 380, 380);
    snapped(track, 750);
    windowWidth(380);
    expect(track.scrollLeft).toBe(1130);
    settle(track);
    expect(current()).toBe(REVIEW.key);
    expect(counter()).toBe('4 of 5');

    track = layOut(300, 320, 400);
    snapped(track, 1230);
    windowWidth(400);
    expect(track.scrollLeft).toBe(910);
    settle(track);
    expect(current()).toBe(REVIEW.key);
    expect(counter()).toBe('4 of 5');
  });
});

describe('AttentionGallery as one large card', () => {
  it("gives every slide the card's width in a column that leaves a neighbour the same thin sliver at each side, dimmed", () => {
    paint([QUESTION, APPROVAL, FINISHED]);
    const slides = [
      ...document.body.querySelectorAll<HTMLElement>(
        '[data-slot="attention-card"]',
      ),
    ];
    expect(slides).toHaveLength(3);
    for (const slide of slides) {
      expect(slide.className).toContain('w-[var(--slide)]');
      expect(slide.className).not.toContain('w-full');
    }
    expect(slides[1]!.className).toContain('opacity-40');
    const column = document.body.querySelector(
      '[data-slot="attention-gallery-column"]',
    )!.className;
    expect(column).toContain('max-w-[872px]');
    expect(column).toContain('[--slide:calc(100cqw-152px)]');
  });

  it('centres each card on its slide at its own height, with no stretch to fill it', () => {
    paint([QUESTION, APPROVAL]);
    const slide = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-card"]',
    )!;
    const body = slide.querySelector<HTMLElement>(
      '[data-slot="attention-card-body"]',
    )!;

    expect(slide.className).toContain('justify-center');
    expect(body.className).toContain('max-h-full');
    expect(body.className).not.toMatch(/min-h-full|flex-1|mt-auto/);
  });

  it('puts the card under the header on a phone, with the position right under the card', () => {
    paint([QUESTION, APPROVAL], vi.fn(), true);
    const slide = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-card"]',
    )!;
    const column = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-gallery-column"]',
    )!;

    expect(slide.className).toContain('justify-start');
    expect(slide.className).not.toContain('justify-center');
    expect(column.className).toContain('flex-initial');
    expect(column.className.split(' ')).not.toContain('flex-1');
  });

  it('draws the position under the track and the arrows at its sides', () => {
    paint([QUESTION, APPROVAL]);
    const column = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-gallery-column"]',
    )!;
    const track = column.querySelector('[data-slot="attention-gallery-track"]');
    const pager = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-gallery-pager"]',
    );
    expect(track).not.toBeNull();
    expect(pager).not.toBeNull();
    expect(column.contains(pager)).toBe(false);
    expect(
      column.compareDocumentPosition(pager!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      column.querySelector('[data-slot="attention-gallery-prev"]'),
    ).not.toBeNull();
    expect(
      column.querySelector('[data-slot="attention-gallery-next"]'),
    ).not.toBeNull();
    expect(
      pager!.querySelector('[data-slot="attention-gallery-position"]')
        ?.textContent,
    ).toBe('1 of 2');
  });

  it('scrolls a long card inside its slide and keeps its actions on the slide', () => {
    paint([QUESTION, APPROVAL]);
    const body = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-card-body"]',
    );
    const classes = body!.className.split(/\s+/);
    expect(classes).toContain('overflow-y-auto');
    expect(classes).toContain('[&>*]:shrink-0');
    expect(classes).toContain('[&_[data-slot=transcript-card-footer]]:sticky');
    expect(classes).toContain(
      '[&_[data-slot=transcript-card-footer]]:bottom-0',
    );
  });

  it('keeps the line being typed above a slide’s pinned buttons', async () => {
    const slideTop = 100;
    const room = 300;
    const footer = 40;
    let fieldHeight = 30;
    let scrollTop = 0;
    let observed: ResizeObserverCallback[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe(): void {
          observed.push(this.callback);
        }
        unobserve(): void {}
        disconnect(): void {
          observed = observed.filter((each) => each !== this.callback);
        }
      },
    );
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
      frame();
      return 0;
    });
    const rect = (top: number, height: number): DOMRect =>
      ({ top, height, bottom: top + height }) as DOMRect;
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
      function (this: Element) {
        return this.getAttribute('data-slot') === 'attention-card-body'
          ? room
          : 0;
      },
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element): DOMRect {
        const slot = this.getAttribute('data-slot');
        if (slot === 'attention-card-body') {
          return rect(slideTop, room);
        }
        if (slot === 'transcript-card-footer') {
          return rect(slideTop + room - footer, footer);
        }
        if (this instanceof HTMLTextAreaElement) {
          return rect(slideTop + 200 - scrollTop, fieldHeight);
        }
        return rect(0, 0);
      },
    );
    paint([QUESTION], vi.fn(), false, true, () => (
      <div>
        <textarea />
        <TranscriptCardFooter />
      </div>
    ));
    const body = document.body.querySelector<HTMLElement>(
      '[data-slot="attention-card-body"]',
    )!;
    Object.defineProperty(body, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    // The gallery takes the focus itself as it opens.
    await act(async () => {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 10);
      });
    });
    act(() => body.querySelector('textarea')!.focus());
    expect(scrollTop).toBe(0);

    fieldHeight = 120;
    act(() =>
      observed.forEach((callback) => callback([], {} as ResizeObserver)),
    );

    // The field's foot lands above the buttons, with the 8px the dock keeps.
    expect(slideTop + 200 - scrollTop + fieldHeight).toBe(
      slideTop + room - footer - 8,
    );
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('hands every card the gallery footer layout', () => {
    paint([QUESTION, APPROVAL], vi.fn(), false, true, (card) => (
      <TranscriptCardFooter data-testid={card.key} />
    ));
    expect(
      document.body
        .querySelector('[data-testid="request:q:q-1"]')
        ?.getAttribute('data-layout'),
    ).toBe('gallery');
  });

  it('starts with focus on the gallery itself, not on a control of its card', async () => {
    paint([QUESTION, APPROVAL]);
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
    expect(document.activeElement?.getAttribute('data-slot')).toBe(
      'attention-gallery',
    );
  });
});
