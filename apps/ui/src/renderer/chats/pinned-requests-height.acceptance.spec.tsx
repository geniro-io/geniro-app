// @vitest-environment jsdom
import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COMPOSER_TEXTAREA_GROWTH } from './composer-card';
import { type DockCard, PinnedRequests } from './pinned-requests';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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

const question: DockCard = {
  id: 'pinned-height-question',
  kind: 'request',
  payload: { questions: [{ question: 'Which colour should the header be?' }] },
};

interface ChatMeasures {
  chat: number;
  draft: number;
  cards: Record<string, number>;
}

const HEADER_PX = 52;
const COMPOSER_REST_PX = 115;
const DOCK_HEADER_PX = 32;

/** jsdom lays nothing out, so the column's boxes are stated by the spec. */
function layOut(measures: ChatMeasures): void {
  const slotOf = (element: Element): string | null =>
    element.getAttribute('data-slot');
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
    function (this: HTMLElement) {
      switch (slotOf(this)) {
        case 'header':
          return HEADER_PX;
        case 'composer-field':
          return measures.draft;
        case 'composer-dock':
          return COMPOSER_REST_PX + measures.draft;
        default:
          return 0;
      }
    },
  );
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
    function (this: Element) {
      return slotOf(this) === 'column' ? measures.chat : 0;
    },
  );
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    function (this: Element) {
      switch (slotOf(this)) {
        case 'pinned-request-panel':
          return DOCK_HEADER_PX;
        case 'pinned-request-cards': {
          const shown = this.querySelector(
            '[data-card]:not([hidden] [data-card])',
          );
          return measures.cards[shown?.getAttribute('data-card') ?? ''] ?? 0;
        }
        default:
          return 0;
      }
    },
  );
}

function Chat({
  requests,
  archived = false,
  onCommit,
  card,
}: {
  requests: DockCard[];
  archived?: boolean;
  onCommit?: () => void;
  card?: React.ReactNode;
}): React.JSX.Element {
  useLayoutEffect(() => {
    onCommit?.();
  });
  return (
    <div data-slot="column">
      <div data-slot="header" />
      <div data-slot="transcript" style={{ minHeight: '40px' }} />
      {requests.length === 0 ? null : (
        <PinnedRequests
          requests={requests}
          renderCard={({ id }) => <div data-card={id}>{card ?? 'card'}</div>}
          askerOf={() => null}
        />
      )}
      <div data-slot="composer-dock">
        {archived ? (
          <div>Archived</div>
        ) : (
          <textarea data-slot="composer-field" />
        )}
      </div>
    </div>
  );
}

function show(
  requests: DockCard[],
  options: {
    archived?: boolean;
    onCommit?: () => void;
    card?: React.ReactNode;
  } = {},
): void {
  act(() => root.render(<Chat requests={requests} {...options} />));
}

const draftRoom = (): string =>
  container.querySelector('textarea')!.style.getPropertyValue('--draft-room');

function press(selector: string): void {
  act(() => container.querySelector<HTMLElement>(selector)!.click());
}

describe('a long draft under a pinned card', () => {
  let observers: {
    targets: Set<Element>;
    callback: ResizeObserverCallback;
  }[];

  beforeEach(() => {
    observers = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly entry: (typeof observers)[number];
        constructor(callback: ResizeObserverCallback) {
          this.entry = { targets: new Set(), callback };
          observers.push(this.entry);
        }
        observe(element: Element): void {
          this.entry.targets.add(element);
        }
        unobserve(element: Element): void {
          this.entry.targets.delete(element);
        }
        disconnect(): void {
          this.entry.targets.clear();
        }
      },
    );
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
      frame();
      return 0;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const cramped = (): ChatMeasures => ({
    chat: 450,
    draft: 147,
    cards: { [question.id]: 300 },
  });

  it('gives way in a short chat, so the card keeps room for its answer buttons', () => {
    layOut(cramped());
    show([question]);

    expect(draftRoom()).toBe('43px');
  });

  /** The draft's box: as tall as its text until the card leaves it less room. */
  function measureDraft(text: number, tallest: number): HTMLTextAreaElement {
    const draft = container.querySelector('textarea')!;
    Object.defineProperties(draft, {
      scrollHeight: { configurable: true, get: () => text },
      clientHeight: {
        configurable: true,
        get: () =>
          Math.min(text, tallest, Number.parseFloat(draftRoom()) || Infinity),
      },
    });
    return draft;
  }

  it.each([
    ['taller than its box', 294, 168, 126],
    ['shown whole', 147, 168, 0],
  ])(
    'keeps the line being typed in view when a card takes the room of a draft %s',
    (_, text, tallest, scrolled) => {
      layOut(cramped());
      show([]);
      const draft = measureDraft(text, tallest);
      draft.value = 'a long draft';
      draft.focus();
      draft.scrollTop = scrolled;

      show([question]);

      expect(draftRoom()).toBe('43px');
      expect(draft.scrollTop).toBe(text);
    },
  );

  it('leaves a draft being read from its start where it is', () => {
    layOut(cramped());
    show([]);
    const draft = measureDraft(294, 168);
    draft.focus();
    draft.scrollTop = 20;

    show([question]);

    expect(draft.scrollTop).toBe(20);
  });

  /** A question standing `questionTop` down the cards, under a block of `region` px. */
  function layOutAsked({
    measures,
    region,
    questionTop,
  }: {
    measures: ChatMeasures;
    region: number;
    questionTop: number;
  }): void {
    layOut(measures);
    const rect = (top: number, height: number): DOMRect =>
      ({ top, height, bottom: top + height }) as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        switch (this.getAttribute('data-slot')) {
          case 'question-card-question':
            return rect(questionTop, 20);
          case 'transcript-card-footer':
            return rect(0, 56);
          default:
            return rect(0, 0);
        }
      },
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        switch (this.getAttribute('data-slot')) {
          case 'header':
            return HEADER_PX;
          case 'composer-field':
            return measures.draft;
          case 'composer-dock':
            return COMPOSER_REST_PX + measures.draft;
          case 'question-context-region':
            return region;
          case 'pinned-request-panel':
            return DOCK_HEADER_PX;
          default:
            return 0;
        }
      },
    );
    const shown = vi.spyOn(Element.prototype, 'scrollHeight', 'get');
    const before = shown.getMockImplementation()!;
    shown.mockImplementation(function (this: Element) {
      return this.getAttribute('data-slot') === 'question-context-region'
        ? region
        : before.call(this);
    });
  }

  const askedCard = (
    <>
      <div data-slot="question-context-region" />
      <div>
        <div data-slot="question-card-question">Which colour?</div>
        <div data-slot="transcript-card-footer" />
      </div>
    </>
  );

  it('keeps only a glance of a long block, leaving the draft its lines', () => {
    layOutAsked({
      measures: { ...cramped(), chat: 700, cards: { [question.id]: 900 } },
      region: 590,
      questionTop: 620,
    });
    show([question], { card: askedCard });

    // 32 + (620 - 590 + 20 + 56) + 160 of the 590px block.
    expect(draftRoom()).toBe('195px');
  });

  it('gives way again when the folded card is opened', () => {
    layOut(cramped());
    show([question]);
    press('[data-slot="pinned-request-fold"]');
    expect(draftRoom()).toBe('211px');

    press('[data-slot="pinned-request-toggle"]');

    expect(draftRoom()).toBe('43px');
  });

  it('gives the draft the same room however far the card squeezes its answer', () => {
    layOut({ ...cramped(), chat: 700, cards: { [question.id]: 900 } });
    const boxes: Record<string, [number, number]> = {
      'question-card-question': [100, 20],
      'transcript-card-footer': [0, 56],
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const squeezed =
          this instanceof HTMLElement &&
          this.style.getPropertyValue('--field-room') !== '';
        const [top, height] =
          this instanceof HTMLTextAreaElement && this.dataset.slot === undefined
            ? [200, squeezed ? 58 : 130]
            : this.matches('[data-slot="option-list"] > button')
              ? [240, 30]
              : (boxes[this.getAttribute('data-slot') ?? ''] ?? [0, 0]);
        return { top, height, bottom: top + height } as DOMRect;
      },
    );
    show([question], {
      card: (
        <div>
          <div data-slot="question-card-panel">
            <div data-slot="question-card-question">Which colour?</div>
            <div data-slot="option-list">
              <button type="button">Blue</button>
              <button type="button">Green</button>
            </div>
            <textarea aria-label="Answer" />
          </div>
          <div data-slot="transcript-card-footer" />
        </div>
      ),
    });
    const answer = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Answer"]',
    )!;
    const message = (): string =>
      container
        .querySelector<HTMLElement>('[data-slot="composer-field"]')!
        .style.getPropertyValue('--draft-room');
    const own = message();

    answer.style.setProperty('--field-room', '58px');
    press('[data-slot="pinned-request-fold"]');
    press('[data-slot="pinned-request-toggle"]');

    expect(message()).toBe(own);
    expect(answer.style.getPropertyValue('--field-room')).toBe('58px');
  });

  it("is capped by the limit through the composer field's own growth rule, never under two lines", () => {
    expect(COMPOSER_TEXTAREA_GROWTH).toContain(
      'max-h-[min(calc(7lh+1.375rem),max(2lh,min(var(--draft-room,100vh),var(--keyboard-room,100vh))))]',
    );
  });
});

describe('the message box while an answer is typed on a phone', () => {
  let observers: ((entries: ResizeObserverEntry[]) => void)[];

  beforeEach(() => {
    observers = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: (entries: ResizeObserverEntry[]) => void) {
          observers.push(callback);
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
      frame();
      return 0;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function device(kind: 'phone' | 'tablet' | 'desktop'): void {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('pointer: coarse')
        ? kind !== 'desktop'
        : query.includes('max-width') && kind === 'phone',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }

  const cramped = (): ChatMeasures => ({
    chat: 394,
    draft: 24,
    cards: { [question.id]: 460 },
  });
  const answerField = (): HTMLElement =>
    container.querySelector<HTMLElement>('[aria-label="Answer"]')!;
  const messageField = (): HTMLElement =>
    container.querySelector<HTMLElement>('[data-slot="composer-field"]')!;
  const messageBoxShown = (): boolean =>
    !container.querySelector<HTMLElement>('[data-slot="composer-dock"]')!
      .hidden;
  const focus = (element: HTMLElement): void => act(() => element.focus());

  function resizeWindow(measures: ChatMeasures, chat: number): void {
    measures.chat = chat;
    const target = container.querySelector('[data-slot="column"]')!;
    act(() =>
      observers.forEach((callback) =>
        callback([{ target } as unknown as ResizeObserverEntry]),
      ),
    );
  }

  function open(
    kind: 'phone' | 'tablet' | 'desktop',
    chat = 394,
    card: React.ReactNode = <textarea aria-label="Answer" />,
  ): ChatMeasures {
    device(kind);
    const measures = { ...cramped(), chat };
    layOut(measures);
    show([question], { card });
    return measures;
  }

  function keyboard(): { cut: (height: number) => void } {
    const viewport = Object.assign(new EventTarget(), {
      height: 729,
      scale: 1,
    });
    vi.stubGlobal('visualViewport', viewport);
    return {
      cut: (height) =>
        act(() => {
          viewport.height = height;
          viewport.dispatchEvent(new Event('resize'));
        }),
    };
  }

  it('gives its room to the card once the keyboard cuts the window, and returns after', () => {
    const { cut } = keyboard();
    const measures = open('phone', 729);
    focus(answerField());
    expect(messageBoxShown()).toBe(true);

    cut(394);
    resizeWindow(measures, 394);
    expect(messageBoxShown()).toBe(false);

    act(() => answerField().blur());
    expect(messageBoxShown()).toBe(true);
  });

  it('steps aside before the card fits a long answer, in the one pass the cut window gets', () => {
    // A browser tells resize observers in the order made, and paints before a frame asked for inside them.
    const made: { run: () => void }[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly targets = new Set<Element>();
        constructor(callback: (entries: ResizeObserverEntry[]) => void) {
          made.push({
            run: () => {
              if (this.targets.size > 0) {
                callback(
                  [...this.targets].map(
                    (target) => ({ target }) as unknown as ResizeObserverEntry,
                  ),
                );
              }
            },
          });
        }
        observe(element: Element): void {
          this.targets.add(element);
        }
        unobserve(element: Element): void {
          this.targets.delete(element);
        }
        disconnect(): void {
          this.targets.clear();
        }
      },
    );
    const measures = open(
      'phone',
      729,
      <div>
        <div data-slot="question-card">
          <div data-slot="question-card-question">Which colour?</div>
          <textarea aria-label="Answer" />
        </div>
        <div data-slot="transcript-card-footer" />
      </div>,
    );
    const heights = vi.spyOn(Element.prototype, 'clientHeight', 'get');
    const column = heights.getMockImplementation()!;
    heights.mockImplementation(function (this: Element) {
      if (this.getAttribute('data-slot') !== 'pinned-request-cards') {
        return column.call(this);
      }
      if (measures.chat === 729) {
        return 500;
      }
      return messageBoxShown() ? 120 : 300;
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const boxes: Record<string, [number, number]> = {
          'question-card': [0, 380],
          'question-card-question': [40, 20],
          'transcript-card-footer': [0, 56],
        };
        const [top, height] =
          this instanceof HTMLTextAreaElement && this.dataset.slot === undefined
            ? [200, this.style.getPropertyValue('--field-room') ? 80 : 130]
            : (boxes[this.getAttribute('data-slot') ?? ''] ?? [0, 0]);
        return { top, height, bottom: top + height } as DOMRect;
      },
    );
    focus(answerField());
    vi.stubGlobal('requestAnimationFrame', () => 0);

    measures.chat = 394;
    act(() => made.forEach(({ run }) => run()));

    expect(messageBoxShown()).toBe(false);
    expect(answerField().style.getPropertyValue('--field-room')).toBe('80px');
  });

  it('gives its room when typing moves from it to the card', () => {
    open('phone');
    focus(messageField());
    expect(messageBoxShown()).toBe(true);

    focus(answerField());
    expect(messageBoxShown()).toBe(false);
  });

  it('steps aside however much room the keyboard leaves', () => {
    open('phone', 729);
    focus(answerField());

    expect(messageBoxShown()).toBe(false);
  });

  it.each(['desktop', 'tablet'] as const)(
    'stays in a short window on a %s',
    (kind) => {
      open(kind);
      focus(answerField());

      expect(messageBoxShown()).toBe(true);
    },
  );

  it('comes back when the answered card leaves', () => {
    open('phone');
    focus(answerField());
    expect(messageBoxShown()).toBe(false);

    show([]);

    expect(messageBoxShown()).toBe(true);
  });
});
