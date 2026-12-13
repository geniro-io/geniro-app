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

function classesOfRegion(): string[] {
  act(() => {
    root.render(
      <PinnedRequests
        requests={[question]}
        renderCard={() => <div>card</div>}
        askerOf={() => null}
      />,
    );
  });
  return container
    .querySelector<HTMLElement>('[data-slot="pinned-request"]')!
    .className.split(' ');
}

describe('PinnedRequests height', () => {
  it('is not capped at a share of the chat, so a long card may take all of it', () => {
    expect(
      classesOfRegion().filter((name) => /(^|:)max-h-/.test(name)),
    ).toEqual([]);
  });

  it('shrinks to what the chat has left, so the composer under it stays on screen', () => {
    expect(classesOfRegion()).toEqual(
      expect.arrayContaining(['min-h-0', 'shrink']),
    );
  });

  it('is sized by its cards, so a short card is not stretched', () => {
    expect(
      classesOfRegion().filter((name) =>
        /(^|:)(grow|flex-1|h-|min-h-\[|basis-)/.test(name),
      ),
    ).toEqual([]);
  });
});

interface ChatMeasures {
  dock: number;
  transcript: number;
  draft: number;
  overflow: number;
  cards: Record<string, number>;
}

const HEADER_PX = 32;

const tall: DockCard = { ...question, id: 'pinned-height-tall' };

/** jsdom lays nothing out, so the column's boxes are stated by the spec. */
function layOut(measures: ChatMeasures): void {
  const rect = (height: number, bottom: number): DOMRect =>
    ({ height, bottom }) as DOMRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      switch (this.getAttribute('data-slot')) {
        case 'pinned-request':
          return rect(measures.dock, 0);
        case 'transcript':
          return rect(measures.transcript, 0);
        case 'composer-field':
          return rect(measures.draft, 0);
        case 'composer-dock':
          return rect(0, 400 + measures.overflow);
        default:
          return rect(0, 400);
      }
    },
  );
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    function (this: Element) {
      switch (this.getAttribute('data-slot')) {
        case 'pinned-request-panel':
          return HEADER_PX;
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
}: {
  requests: DockCard[];
  archived?: boolean;
  onCommit?: () => void;
}): React.JSX.Element {
  useLayoutEffect(() => {
    onCommit?.();
  });
  return (
    <div data-slot="column">
      <div data-slot="transcript" style={{ minHeight: '40px' }} />
      {requests.length === 0 ? null : (
        <PinnedRequests
          requests={requests}
          renderCard={({ id }) => <div data-card={id}>card</div>}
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
  options: { archived?: boolean; onCommit?: () => void } = {},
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

  /** As the browser does: only an element something observes reports its new size. */
  function resize(slot: string): void {
    const target = container.querySelector(`[data-slot="${slot}"]`)!;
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

  const cramped = (): ChatMeasures => ({
    dock: 0,
    transcript: 40,
    draft: 147,
    overflow: 24,
    cards: { [question.id]: 300 },
  });

  it('gives way in a short chat, so the card keeps room for its answer buttons', () => {
    layOut(cramped());
    show([question]);

    expect(draftRoom()).toBe('-77px');
  });

  it('has given way before the card is first painted', () => {
    layOut(cramped());
    const committed: string[] = [];
    show([question], { onCommit: () => committed.push(draftRoom()) });

    expect(committed[0]).toBe('-77px');
  });

  it('is left the height it has where the card already has its room', () => {
    layOut({
      ...cramped(),
      dock: 250,
      overflow: 0,
      cards: { [question.id]: 700 },
    });
    show([question]);

    expect(draftRoom()).toBe('197px');
  });

  it('takes no more from the draft than a short card and its header need', () => {
    layOut({
      ...cramped(),
      dock: HEADER_PX + 90,
      overflow: 0,
      cards: { [question.id]: 90 },
    });
    show([question]);

    expect(draftRoom()).toBe('147px');
  });

  it('gives way again when the folded card is opened', () => {
    layOut({ ...cramped(), dock: HEADER_PX, overflow: 0 });
    show([question]);
    press('[data-slot="pinned-request-toggle"]');
    expect(draftRoom()).toBe('147px');

    press('[data-slot="pinned-request-toggle"]');

    expect(draftRoom()).toBe('-21px');
  });

  it('gives way when a taller card is picked on its tab', () => {
    layOut({
      ...cramped(),
      dock: HEADER_PX + 60,
      overflow: 0,
      cards: { [question.id]: 60, [tall.id]: 300 },
    });
    show([tall, question]);
    expect(draftRoom()).toBe('147px');

    press('[role="tab"][aria-selected="false"]');

    expect(draftRoom()).toBe('39px');
  });

  it('gives way when the card on screen grows', () => {
    const measures = {
      ...cramped(),
      dock: HEADER_PX + 60,
      overflow: 0,
      cards: { [question.id]: 60 },
    };
    layOut(measures);
    show([question]);
    expect(draftRoom()).toBe('147px');

    measures.cards[question.id] = 300;
    resize('pinned-request-content');

    expect(draftRoom()).toBe('39px');
  });

  it('gets its lines back when the chat grows', () => {
    const measures = cramped();
    layOut(measures);
    show([question]);

    Object.assign(measures, { dock: 250, overflow: 0 });
    resize('column');

    expect(draftRoom()).toBe('197px');
  });

  it('gives way once an archived chat with a pinned card is unarchived', () => {
    layOut(cramped());
    show([question], { archived: true });
    show([question]);

    resize('composer-dock');

    expect(draftRoom()).toBe('-77px');
  });

  it('is not limited once nothing is pinned', () => {
    layOut(cramped());
    show([question]);
    show([]);

    expect(draftRoom()).toBe('');
  });

  it("is capped by the limit through the composer field's own growth rule, never under two lines", () => {
    expect(COMPOSER_TEXTAREA_GROWTH).toContain(
      'max-h-[min(calc(7lh+1.375rem),max(2lh,var(--draft-room,100vh)))]',
    );
  });
});
