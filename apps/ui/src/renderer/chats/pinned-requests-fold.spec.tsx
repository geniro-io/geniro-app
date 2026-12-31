// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubPhoneViewport } from '../__tests__/phone-viewport';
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

const question = {
  id: 'pinned-chevron-question',
  kind: 'request' as const,
  payload: { questions: [{ question: 'Which colour should the header be?' }] },
};

const toggle = (): HTMLButtonElement =>
  container.querySelector<HTMLButtonElement>(
    '[data-slot="pinned-request-toggle"]',
  )!;

describe('PinnedRequests with an analysis card beside a question', () => {
  const recommendations = {
    id: 'pinned-recommendations',
    kind: 'recommendations' as const,
    count: 3,
  };

  it('counts both cards and names each on the step to it', () => {
    act(() => {
      root.render(
        <PinnedRequests
          requests={[question, recommendations]}
          renderCard={(card) => <div>{card.id}</div>}
          askerOf={() => null}
        />,
      );
    });
    const step = (label: string): HTMLButtonElement =>
      container.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      )!;

    expect(toggle().textContent).toContain('Waiting on you · 2 requests');
    expect(step('Previous request').title).toBe(
      'Previous request: Agent asks: Which colour should the header be?',
    );
    act(() => step('Previous request').click());
    expect(step('Next request').title).toBe(
      'Next request: Recommendations waiting on you',
    );
  });

  it('shows a question that arrives while a card asking nothing is on screen', () => {
    const lessons = {
      id: 'pinned-lessons',
      kind: 'lessons' as const,
      count: 1,
    };
    const later = { ...question, id: 'pinned-later-question' };
    const draw = (cards: DockCard[]) =>
      act(() => {
        root.render(
          <PinnedRequests
            requests={cards}
            renderCard={(card) => <div>{card.id}</div>}
            askerOf={() => null}
          />,
        );
      });
    const shown = () =>
      container.querySelector<HTMLElement>('[data-dock-card]:not([hidden])')
        ?.textContent;

    draw([recommendations, lessons]);
    expect(shown()).toBe('pinned-lessons');

    draw([recommendations, lessons, later]);
    expect(shown()).toBe('pinned-later-question');
  });

  describe('beside an answer that was not sent', () => {
    const refused = { ...question, id: 'pinned-refused', notSent: true };
    const newer = { ...question, id: 'pinned-newer' };
    const older = { ...question, id: 'pinned-older' };
    const draw = (cards: DockCard[]) =>
      act(() => {
        root.render(
          <PinnedRequests
            requests={cards}
            renderCard={(card) => <div>{card.id}</div>}
            askerOf={() => null}
          />,
        );
      });
    const shown = () =>
      container.querySelector<HTMLElement>('[data-dock-card]:not([hidden])')
        ?.textContent;

    it('shows the question that arrives after it', () => {
      draw([refused]);
      expect(shown()).toBe('pinned-refused');
      draw([refused, newer]);
      expect(shown()).toBe('pinned-newer');
    });

    it('opens on the open question even when the refused one is newer', () => {
      draw([older, refused]);
      expect(shown()).toBe('pinned-older');
    });

    it('keeps the card on screen when the answer pressed on it is refused', () => {
      draw([older, newer]);
      expect(shown()).toBe('pinned-newer');
      draw([older, { ...newer, notSent: true }]);
      expect(shown()).toBe('pinned-newer');
    });
  });
});

describe('PinnedRequests sharing the column with the message box', () => {
  const second = { ...question, id: 'pinned-second-question' };

  const draw = (cards: DockCard[]): void => {
    act(() => {
      root.render(
        <div>
          {cards.length > 0 ? (
            <PinnedRequests
              requests={cards}
              renderCard={(card) => <textarea aria-label={card.id} />}
              askerOf={() => null}
            />
          ) : null}
          <textarea data-slot="composer-field" />
        </div>,
      );
    });
  };
  const field = (): HTMLTextAreaElement =>
    container.querySelector<HTMLTextAreaElement>(
      '[data-slot="composer-field"]',
    )!;
  const answer = (id: string): HTMLTextAreaElement =>
    container.querySelector<HTMLTextAreaElement>(`[aria-label="${id}"]`)!;
  const cardsBox = (): HTMLElement =>
    container.querySelector<HTMLElement>('[data-slot="pinned-request-cards"]')!;
  const press = (selector: string): void => {
    act(() => container.querySelector<HTMLElement>(selector)!.click());
  };

  it.each(['', 'wait, first'])(
    'arrives open and leaves the focus in the message box, which holds "%s"',
    (typed) => {
      draw([]);
      field().value = typed;
      field().focus();

      draw([question]);

      expect(cardsBox().hidden).toBe(false);
      expect(toggle().hidden).toBe(true);
      expect(document.activeElement).toBe(field());
      expect(field().value).toBe(typed);
    },
  );

  it('keeps a half-typed answer while it is folded to its line', () => {
    draw([question]);
    answer(question.id).value = 'half an answer';

    press('[data-slot="pinned-request-fold"]');
    expect(cardsBox().hidden).toBe(true);
    act(() => toggle().click());

    expect(cardsBox().hidden).toBe(false);
    expect(answer(question.id).value).toBe('half an answer');
  });

  it('keeps a half-typed answer across a step to another card and back', () => {
    draw([question, second]);
    answer(second.id).value = 'half an answer';

    press('button[aria-label="Previous request"]');
    expect(
      answer(second.id).closest<HTMLElement>('[data-dock-card]')!.hidden,
    ).toBe(true);
    press('button[aria-label="Next request"]');

    expect(answer(second.id).value).toBe('half an answer');
  });

  it('is marked open for a question or an approval, not for lessons or once folded', () => {
    const open = (): boolean =>
      container
        .querySelector('[data-slot="pinned-request"]')!
        .hasAttribute('data-request-open');

    draw([{ id: 'pinned-open-lessons', kind: 'lessons', count: 1 }]);
    expect(open()).toBe(false);

    draw([
      {
        id: 'pinned-open-approval',
        kind: 'request',
        payload: { toolName: 'Bash' },
      },
    ]);
    expect(open()).toBe(true);

    press('[data-slot="pinned-request-fold"]');
    expect(open()).toBe(false);
  });
});

describe('pulling a waiting card down', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const cardsBox = (): HTMLElement =>
    container.querySelector<HTMLElement>('[data-slot="pinned-request-cards"]')!;

  const draw = (scrolled: number): void => {
    act(() => {
      root.render(
        <PinnedRequests
          requests={[question]}
          renderCard={() => <p>Which colour?</p>}
          askerOf={() => null}
        />,
      );
    });
    const box = cardsBox();
    box.style.overflowY = 'auto';
    Object.defineProperties(box, {
      scrollHeight: { configurable: true, value: 1_000 },
      clientHeight: { configurable: true, value: 500 },
    });
    box.scrollTop = scrolled;
  };

  const pull = (to: { x: number; y: number }): void => {
    const touch = (type: string, x: number, y: number): void => {
      const event = new Event(type, { bubbles: true });
      const points = [{ clientX: x, clientY: y }];
      Object.defineProperties(event, {
        touches: { value: type === 'touchend' ? [] : points },
        changedTouches: { value: points },
      });
      container.querySelector('p')!.dispatchEvent(event);
    };
    act(() => {
      touch('touchstart', 100, 100);
      touch('touchend', 100 + to.x, 100 + to.y);
    });
  };

  it('folds a card at its top on a phone, so the conversation can be read, and its line brings it back', () => {
    stubPhoneViewport();
    draw(0);

    pull({ x: 10, y: 120 });
    expect(cardsBox().hidden).toBe(true);

    act(() => toggle().click());
    expect(cardsBox().hidden).toBe(false);
  });

  it.each([
    ['a card scrolled away from its top', 200, { x: 0, y: 120 }],
    ['a pull up', 0, { x: 0, y: -120 }],
    ['a drag sideways', 0, { x: 200, y: 120 }],
  ])('leaves the card open for %s', (_, scrolled, to) => {
    stubPhoneViewport();
    draw(scrolled);

    pull(to);
    expect(cardsBox().hidden).toBe(false);
  });
});
