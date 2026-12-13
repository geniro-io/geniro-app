// @vitest-environment jsdom
import { act } from 'react';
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
  /** The dock's height on screen. */
  dock: number;
  /** The transcript's height on screen; its own minimum is 40px. */
  transcript: number;
  /** The draft field's height on screen. */
  draft: number;
  /** How far the composer's foot lands past the chat column's. */
  overflow: number;
  /** The height of everything the card holds, scrolled or not. */
  card: number;
}

/** jsdom lays nothing out, so the column's boxes are stated by the spec. */
function layOut(measures: ChatMeasures): void {
  const rect = (height: number, bottom: number): DOMRect =>
    ({ height, bottom }) as DOMRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const slot = this.getAttribute('data-slot');
      if (slot === 'pinned-request') {
        return rect(measures.dock, 0);
      }
      if (slot === 'transcript') {
        return rect(measures.transcript, 0);
      }
      if (slot === 'composer-field') {
        return rect(measures.draft, 0);
      }
      if (slot === 'composer-wrap') {
        return rect(0, 400 + measures.overflow);
      }
      return rect(0, 400);
    },
  );
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    function (this: Element) {
      return this.getAttribute('data-slot') === 'pinned-request-cards'
        ? measures.card
        : 0;
    },
  );
}

function draftRoomIn(measures: ChatMeasures, pinned = true): string {
  layOut(measures);
  act(() => {
    root.render(
      <div>
        <div data-slot="transcript" style={{ minHeight: '40px' }} />
        {pinned ? (
          <PinnedRequests
            requests={[question]}
            renderCard={() => <div>card</div>}
            askerOf={() => null}
          />
        ) : null}
        <div data-slot="composer-wrap">
          <textarea data-slot="composer-field" />
        </div>
      </div>,
    );
  });
  return container
    .querySelector('textarea')!
    .style.getPropertyValue('--draft-room');
}

describe('a long draft under a pinned card', () => {
  afterEach(() => vi.restoreAllMocks());

  const cramped: ChatMeasures = {
    dock: 0,
    transcript: 40,
    draft: 147,
    overflow: 24,
    card: 300,
  };

  it('gives way in a short chat, so the card keeps room for its answer buttons', () => {
    expect(draftRoomIn(cramped)).toBe('-77px');
  });

  it('is left the height it has where the card already has its room', () => {
    expect(
      Number.parseFloat(
        draftRoomIn({ ...cramped, dock: 250, overflow: 0, card: 700 }),
      ),
    ).toBeGreaterThanOrEqual(147);
  });

  it('takes no more from the draft than a short card holds', () => {
    expect(draftRoomIn({ ...cramped, dock: 90, overflow: 0, card: 90 })).toBe(
      '147px',
    );
  });

  it('gets its lines back when the chat grows', () => {
    let resized = (): void => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
      frame();
      return 0;
    });
    const measures = { ...cramped };
    draftRoomIn(measures);

    Object.assign(measures, { dock: 250, overflow: 0, card: 700 });
    act(() => resized());

    expect(
      container
        .querySelector('textarea')!
        .style.getPropertyValue('--draft-room'),
    ).toBe('197px');
    vi.unstubAllGlobals();
  });

  it('is not limited once nothing is pinned', () => {
    draftRoomIn(cramped);

    expect(draftRoomIn(cramped, false)).toBe('');
  });

  it("is capped by the limit through the composer field's own growth rule, never under two lines", () => {
    expect(COMPOSER_TEXTAREA_GROWTH).toContain(
      'max-h-[min(calc(7lh+1.375rem),max(2lh,var(--draft-room,100vh)))]',
    );
  });
});
