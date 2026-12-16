// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  TranscriptCard,
  TranscriptCardFooter,
} from '../components/transcript-card';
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

const chevronState = (): string | null | undefined =>
  container
    .querySelector('[data-slot="pinned-request-chevron"]')
    ?.getAttribute('data-state');

describe('PinnedRequests fold chevron', () => {
  it('points UP while the dock is open and DOWN once it is folded', () => {
    act(() => {
      root.render(
        <PinnedRequests
          requests={[question]}
          renderCard={() => <div>card</div>}
          askerOf={() => null}
        />,
      );
    });

    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(chevronState()).toBe('open');

    act(() => {
      toggle().click();
    });

    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(chevronState()).toBe('closed');
  });
});

describe('PinnedRequests with an analysis card beside a question', () => {
  const recommendations = {
    id: 'pinned-recommendations',
    kind: 'recommendations' as const,
    count: 3,
  };

  it('counts both cards and tabs each', () => {
    act(() => {
      root.render(
        <PinnedRequests
          requests={[question, recommendations]}
          renderCard={(card) => <div>{card.id}</div>}
          askerOf={() => null}
        />,
      );
    });

    expect(toggle().textContent).toContain('Waiting on you · 2 requests');
    expect(
      [...container.querySelectorAll('[role="tab"]')].map(
        (tab) => tab.textContent,
      ),
    ).toEqual(['Which colour should the header be?', 'Recommendations · 3']);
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
      [...container.querySelectorAll<HTMLElement>('[role="tabpanel"]')].find(
        (panel) => !panel.hidden,
      )?.textContent;

    draw([recommendations, lessons]);
    expect(shown()).toBe('pinned-lessons');

    draw([recommendations, lessons, later]);
    expect(shown()).toBe('pinned-later-question');
  });
});

describe('PinnedRequests with a card that has its own buttons', () => {
  it('sticks that footer to the panel’s foot, past the space the dock keeps under its cards', () => {
    act(() => {
      root.render(
        <PinnedRequests
          requests={[question]}
          renderCard={() => (
            <TranscriptCard>
              <TranscriptCardFooter>
                <button type="button">Apply</button>
              </TranscriptCardFooter>
            </TranscriptCard>
          )}
          askerOf={() => null}
        />,
      );
    });
    const cards = container.querySelector(
      '[data-slot="pinned-request-cards"]',
    )!;
    const footer = container.querySelector(
      '[data-slot="transcript-card-footer"]',
    )!;

    expect(cards.contains(footer)).toBe(true);
    expect(cards.className).toMatch(/\[--dock-foot:\d+px\]/);
    expect(cards.className.split(' ')).toContain('pb-(--dock-foot)');
    expect(footer.className.split(' ')).toContain('-bottom-(--dock-foot,0px)');
  });
});

describe('PinnedRequests never scrolls sideways', () => {
  it('clips the x axis of its card scroller and breaks long words', () => {
    act(() => {
      root.render(
        <PinnedRequests
          requests={[question]}
          renderCard={() => <div>card</div>}
          askerOf={() => null}
        />,
      );
    });

    const classes = container
      .querySelector('[data-slot="pinned-request-cards"]')!
      .className.split(' ');
    expect(classes).toContain('overflow-x-hidden');
    expect(classes).toContain('overflow-y-auto');
    expect(classes).toContain('break-words');
  });
});
