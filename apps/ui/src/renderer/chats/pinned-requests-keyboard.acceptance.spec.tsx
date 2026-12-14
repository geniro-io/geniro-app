// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubCssZoom } from '../__tests__/stub-css-zoom';
import {
  TranscriptCard,
  TranscriptCardFooter,
} from '../components/transcript-card';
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
  fieldAt: 370,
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
  Object.assign(box, { room: 460, fieldAt: 370, fieldPx: 34, zoom: 1 });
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

  it('leaves a field in view where it is', () => {
    box.fieldAt = 10;
    show();
    focus(field());

    keyboardUp();

    expect(scroller().scrollTop).toBe(0);
  });

  it('does not pull back a reader who scrolled away from the field', () => {
    show();
    focus(field());
    scroller().scrollTop = 420;

    keyboardUp();

    expect(scroller().scrollTop).toBe(420);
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

  it('leaves a field scrolled away from where it is after a held button is released', () => {
    show();
    focus(field());
    scroller().scrollTop = 420;

    press('mousedown');
    keyboardUp();
    press('mouseup');

    expect(scroller().scrollTop).toBe(420);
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

  it('brings a field flush against the buttons up by its air', () => {
    box.fieldAt = 114 - FOOTER_PX - box.fieldPx;
    show();
    focus(field());

    keyboardUp();

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
    expect(scroller().scrollTop).toBe(FIELD_GAP_PX);
  });

  it('keeps the air above the buttons for a field taller than what is left, at its caret', () => {
    box.fieldPx = 80;
    box.fieldAt = 20;
    show();
    focus(field());
    field().value = 'a long answer';
    field().setSelectionRange(13, 13);

    keyboardUp();

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
  });

  it('measures a card drawn zoomed on the graph in its own pixels', () => {
    box.zoom = 0.5;
    restoreZoom = stubCssZoom(0.5);
    show();
    focus(field());

    keyboardUp();

    expect(field().getBoundingClientRect().bottom).toBe(freeBottom());
  });
});
