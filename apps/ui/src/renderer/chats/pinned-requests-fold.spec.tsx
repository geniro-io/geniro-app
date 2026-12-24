// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
