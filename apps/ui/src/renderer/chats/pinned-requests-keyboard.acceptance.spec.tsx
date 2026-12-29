// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  TranscriptCard,
  TranscriptCardFooter,
} from '../components/transcript-card';
import { keepTypedFieldInView } from '../components/use-visible-viewport';
import { ApprovalCard } from './approval-card';
import { type DockCard, PinnedRequests } from './pinned-requests';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const SCROLLER_TOP = 196;
const FOOTER_PX = 51;
/** The air a field keeps above the pinned buttons. */
const FIELD_GAP_PX = 8;

const question: DockCard = {
  id: 'keyboard-question',
  kind: 'request',
  payload: { questions: [{ question: 'Which colour should the header be?' }] },
};

/** jsdom lays nothing out, so the card's boxes are stated by the spec. */
const box = {
  room: 460,
  fieldAt: 360,
  fieldPx: 34,
  zoom: 1,
};

let container: HTMLDivElement;
let root: Root;
let observers: {
  targets: Set<Element>;
  callback: ResizeObserverCallback;
}[];
let restoreZoom: (() => void) | null = null;

const slotOf = (element: Element): string | null =>
  element.getAttribute('data-slot');

const scroller = (): HTMLElement =>
  container.querySelector<HTMLElement>('[data-slot="pinned-request-cards"]')!;

const field = (): HTMLTextAreaElement =>
  container.querySelector<HTMLTextAreaElement>('textarea')!;

function rect(top: number, height: number): DOMRect {
  return {
    top,
    height,
    bottom: top + height,
    left: 0,
    right: 0,
    width: 0,
    x: 0,
    y: top,
    toJSON: () => null,
  };
}

function layOut(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element): DOMRect {
      const zoom = box.zoom;
      if (slotOf(this) === 'pinned-request-cards') {
        return rect(SCROLLER_TOP, box.room * zoom);
      }
      if (slotOf(this) === 'transcript-card-footer') {
        return rect(
          SCROLLER_TOP + (box.room - FOOTER_PX) * zoom,
          FOOTER_PX * zoom,
        );
      }
      if (this instanceof HTMLTextAreaElement) {
        return rect(
          SCROLLER_TOP + (box.fieldAt - scroller().scrollTop) * zoom,
          box.fieldPx * zoom,
        );
      }
      return rect(0, 0);
    },
  );
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
    function (this: Element) {
      return slotOf(this) === 'pinned-request-cards' ? box.room : 0;
    },
  );
}

function show(): void {
  act(() =>
    root.render(
      <PinnedRequests
        requests={[question]}
        renderCard={() => (
          <TranscriptCard needsYou>
            <div>
              <button type="button">Option eight</button>
              <textarea aria-label="Answer the question" />
            </div>
            <TranscriptCardFooter>
              <button type="button">Send answer</button>
            </TranscriptCardFooter>
          </TranscriptCard>
        )}
        askerOf={() => null}
      />,
    ),
  );
  let scrollTop = 0;
  Object.defineProperty(scroller(), 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = value;
    },
  });
}

/** As the browser does: only an element something observes reports its new size. */
function resize(target: Element): void {
  act(() => {
    for (const { targets, callback } of observers) {
      if (targets.has(target)) {
        callback(
          [{ target } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
      }
    }
  });
}

function focus(element: HTMLElement): void {
  act(() => element.focus());
}

/** Where a field's foot lands: above the pinned buttons, with its air. */
const freeBottom = (): number =>
  SCROLLER_TOP + (box.room - FOOTER_PX - FIELD_GAP_PX) * box.zoom;

beforeEach(() => {
  Object.assign(box, { room: 460, fieldAt: 360, fieldPx: 34, zoom: 1 });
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
  vi.useFakeTimers();
  layOut();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  restoreZoom?.();
  restoreZoom = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** The keyboard opens: the card keeps what is above and loses the rest. */
function keyboardUp(): void {
  box.room = 114;
  resize(scroller());
  act(() => {
    vi.runAllTimers();
  });
}

describe('a pinned question with the on-screen keyboard up', () => {
  it('brings the field being typed in above the card’s buttons', () => {
    show();
    focus(field());
    expect(scroller().scrollTop).toBe(0);

    keyboardUp();

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
    expect(field().getBoundingClientRect().top).toBeGreaterThanOrEqual(
      SCROLLER_TOP,
    );
  });

  it('keeps the end of the field in view as it grows with what is typed', () => {
    box.room = 114;
    box.fieldAt = 20;
    show();
    focus(field());
    expect(scroller().scrollTop).toBe(0);

    box.fieldPx = 60;
    resize(field());
    act(() => {
      vi.runAllTimers();
    });

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
  });

  it('moves the card once for a line typed, before that frame is painted', () => {
    box.room = 114;
    box.fieldAt = 20;
    show();
    focus(field());
    vi.stubGlobal('requestAnimationFrame', () => 0);

    box.fieldPx = 60;
    resize(field());

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
  });

  it('leaves the card where it is while a button in it holds the focus', () => {
    show();
    const option = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Option eight',
    )!;
    focus(option);

    keyboardUp();

    expect(scroller().scrollTop).toBe(0);
  });

  const press = (type: 'mousedown' | 'mouseup'): void => {
    act(() => {
      document.dispatchEvent(new MouseEvent(type, { bubbles: true }));
      vi.runAllTimers();
    });
  };

  it('brings a field the card shrank over up once the held button is released', () => {
    show();
    focus(field());

    press('mousedown');
    // A drag shrinks the card a step at a time, and the first step covers the field.
    box.room = 300;
    resize(scroller());
    keyboardUp();
    expect(scroller().scrollTop).toBe(0);

    press('mouseup');

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
  });

  it('shows a half-covered field once the press that focused it is released', () => {
    box.fieldAt = 390;
    show();

    press('mousedown');
    focus(field());
    expect(scroller().scrollTop).toBe(0);

    press('mouseup');

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
  });

  function pointer(kind: 'coarse' | 'fine'): void {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === `(pointer: ${kind})`,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }

  const scrollPadding = (): string =>
    scroller().style.getPropertyValue('scroll-padding-bottom');

  it('counts the pinned buttons out of what a touch browser scrolls the caret into', () => {
    pointer('coarse');
    show();
    expect(scrollPadding()).toBe('');

    field().style.paddingBottom = '5px';
    field().style.borderBottomWidth = '1px';
    focus(field());
    expect(scrollPadding()).toBe(`${FOOTER_PX + FIELD_GAP_PX + 5 + 1}px`);

    act(() => field().blur());
    expect(scrollPadding()).toBe('');
  });

  it('leaves the card’s scrolling alone with a mouse', () => {
    pointer('fine');
    show();
    focus(field());

    expect(scrollPadding()).toBe('');
  });

  it('is not put back under the buttons by the phone page around the card', () => {
    pointer('coarse');
    container.setAttribute('data-visible-viewport', '');
    box.room = 130;
    show();
    scroller().style.overflowY = 'auto';
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(500);
    focus(field());
    scroller().scrollTop = 0;

    keepTypedFieldInView();

    expect(field().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      freeBottom(),
    );
    expect(field().getBoundingClientRect().top).toBeGreaterThanOrEqual(
      SCROLLER_TOP,
    );
  });
});

describe('an answer typed under a phone’s keyboard', () => {
  const TABS_AT = 40;
  const GAP_PX = 4;
  const asked = ['Colour', 'Size'].map((header) => ({
    header,
    question: `Which ${header.toLowerCase()} should the header be?`,
  }));

  function openUnderKeyboard(): void {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)' || query === '(max-width: 639px)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    act(() =>
      root.render(
        <PinnedRequests
          requests={[question]}
          renderCard={() => (
            <ApprovalCard
              toolName="AskUserQuestion"
              input={{ questions: asked }}
              questions={asked}
              verdict={null}
              onRespond={() => Promise.resolve()}
            />
          )}
          askerOf={() => null}
        />,
      ),
    );
    let scrollTop = 0;
    Object.defineProperty(scroller(), 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    const boxes = vi.mocked(Element.prototype.getBoundingClientRect);
    const rest = boxes.getMockImplementation()!;
    boxes.mockImplementation(function (this: Element) {
      return this.getAttribute('role') === 'tab'
        ? rect(SCROLLER_TOP + TABS_AT - scroller().scrollTop, 24)
        : rest.call(this);
    });
    box.room = 300;
    focus(field());
  }

  const fieldRoom = (): string =>
    field().style.getPropertyValue('--field-room');

  it('shows the question from its tabs and stands the field on the buttons', () => {
    openUnderKeyboard();

    expect(scroller().scrollTop).toBe(TABS_AT - GAP_PX);
    expect(scroller().style.getPropertyValue('--card-buttons')).toBe(
      `${FOOTER_PX}px`,
    );
    expect(
      field().closest('[data-answering] [data-slot="answer-field"]'),
    ).not.toBeNull();
  });

  it('moves nothing as the answer grows, up to half the room above the buttons', () => {
    openUnderKeyboard();
    field().style.lineHeight = '24px';

    act(() => {
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    box.fieldPx = 82;
    resize(field());

    expect(scroller().scrollTop).toBe(TABS_AT - GAP_PX);
    expect(fieldRoom()).toBe('120px');
  });

  it('leaves the question where a finger put it when the keyboard changes its height', () => {
    openUnderKeyboard();
    act(() => {
      scroller().dispatchEvent(new Event('touchmove', { bubbles: true }));
    });
    scroller().scrollTop = 90;

    box.room = 260;
    resize(scroller());

    expect(scroller().scrollTop).toBe(90);
  });

  it('brings the answer back above the buttons once the keyboard is away', () => {
    openUnderKeyboard();
    box.room = 311;
    box.fieldAt = 280;
    box.fieldPx = 82;

    act(() => {
      field().blur();
    });
    act(() => {
      vi.runAllTimers();
    });

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
  });
});

describe('an answer on its way', () => {
  it('keeps the field above the buttons’ place while it is sent', () => {
    box.room = 200;
    box.fieldAt = 40;
    const asked = [{ question: 'Which colour should the header be?' }];
    act(() =>
      root.render(
        <PinnedRequests
          requests={[question]}
          renderCard={() => (
            <ApprovalCard
              toolName="AskUserQuestion"
              input={{ questions: asked }}
              questions={asked}
              verdict={null}
              onRespond={() => new Promise<void>(() => {})}
            />
          )}
          askerOf={() => null}
        />,
      ),
    );
    let scrollTop = 0;
    Object.defineProperty(scroller(), 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        'value',
      )!.set!.call(field(), 'Green');
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Send answer')!
        .click();
    });
    expect(container.textContent).toContain('Sending…');

    box.fieldAt = 180;
    resize(scroller());

    expect(field().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      freeBottom(),
    );
  });
});
