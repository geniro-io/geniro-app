// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DockMessageButton } from './dock-message';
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
              renderCard={(card) => (
                <>
                  <textarea aria-label={card.id} />
                  <DockMessageButton />
                </>
              )}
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

  it('folds on Write a message instead, focuses the message box and keeps the typed answer for later', () => {
    draw([question]);
    answer(question.id).value = 'half an answer';

    press('[data-slot="dock-write-message"]');

    expect(cardsBox().hidden).toBe(true);
    expect(toggle().hidden).toBe(false);
    expect(document.activeElement).toBe(field());

    act(() => toggle().click());
    expect(cardsBox().hidden).toBe(false);
    expect(answer(question.id).value).toBe('half an answer');
  });

  it('shows the chat’s ring beside that link, as the message box and its own ring are hidden', () => {
    act(() => {
      root.render(
        <PinnedRequests
          requests={[question]}
          renderCard={() => <DockMessageButton />}
          askerOf={() => null}
          meter={<span data-slot="context-meter" />}
        />,
      );
    });

    const link = container.querySelector('[data-slot="dock-write-message"]')!;
    const ring = container.querySelector('[data-slot="context-meter"]')!;
    expect(link.parentElement?.contains(ring)).toBe(true);
    // While an answer is typed the link goes and the ring stays.
    const goesWhileTyping = '[class*="in-data-answering:hidden"]';
    expect(link.closest(goesWhileTyping)).not.toBeNull();
    expect(ring.closest(goesWhileTyping)).toBeNull();
  });

  it('arrives folded while a message is being typed, leaving the focus in it', () => {
    draw([]);
    field().value = 'wait, first';
    field().focus();

    draw([question]);

    expect(cardsBox().hidden).toBe(true);
    expect(toggle().hidden).toBe(false);
    expect(document.activeElement).toBe(field());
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

  it('takes the message box’s place for a question or an approval, not for lessons', () => {
    const takes = (): boolean =>
      container
        .querySelector('[data-slot="pinned-request"]')!
        .hasAttribute('data-takes-field');

    draw([{ id: 'pinned-takes-lessons', kind: 'lessons', count: 1 }]);
    expect(takes()).toBe(false);

    draw([
      {
        id: 'pinned-takes-approval',
        kind: 'request',
        payload: { toolName: 'Bash' },
      },
    ]);
    expect(takes()).toBe(true);
  });
});
