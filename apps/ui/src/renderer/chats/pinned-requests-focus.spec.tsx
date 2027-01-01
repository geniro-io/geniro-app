// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { watchHardwareKeyboard } from '../components/hardware-keyboard';
import { type DockCard, PinnedRequests } from './pinned-requests';
import { PRESS_ON_ITS_WAY_MS } from './use-unasked-card';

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

const card = (id: string): DockCard => ({
  id,
  kind: 'request',
  payload: { questions: [{ question: `Question ${id}` }] },
});

function draw(cards: DockCard[]): void {
  act(() => {
    root.render(
      <div>
        {cards.length > 0 ? (
          <PinnedRequests
            requests={cards}
            renderCard={(request) => (
              <button type="button">Submit {request.id}</button>
            )}
            askerOf={() => null}
          />
        ) : null}
        <textarea data-slot="composer-field" />
      </div>,
    );
  });
}

const submitOf = (id: string): HTMLButtonElement =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent === `Submit ${id}`,
  )!;

describe('PinnedRequests keeps the keyboard’s place', () => {
  it('moves focus to the card shown next when the answered one leaves', () => {
    draw([card('a'), card('b')]);
    act(() => {
      container
        .querySelector<HTMLElement>('button[aria-label="Previous request"]')!
        .click();
    });
    submitOf('a').focus();
    act(() => submitOf('a').click());

    draw([card('b')]);

    expect(document.activeElement).toBe(submitOf('b'));
  });

  it('answers nothing on the card shown next when the one before closed by itself', () => {
    vi.useFakeTimers();
    try {
      const pressed = vi.fn();
      container.addEventListener('click', pressed);
      draw([card('b'), card('a')]);
      submitOf('a').focus();

      draw([card('b')]);

      expect(document.activeElement).toBe(
        container.querySelector('[data-dock-card="b"]'),
      );
      act(() => submitOf('b').click());
      expect(pressed).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(PRESS_ON_ITS_WAY_MS));
      act(() => submitOf('b').click());
      expect(pressed).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('moves focus to the composer when the last card leaves with the dock', async () => {
    draw([card('a')]);
    submitOf('a').focus();

    draw([]);
    await act(async () => {
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(
      container.querySelector('[data-slot="composer-field"]'),
    );
  });

  it('raises no keyboard on a touch screen when the last card leaves', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    try {
      draw([card('a')]);
      submitOf('a').focus();

      draw([]);
      await act(async () => {
        await Promise.resolve();
      });

      expect(document.activeElement).not.toBe(
        container.querySelector('[data-slot="composer-field"]'),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('moves focus to the composer on a touch screen whose hardware keyboard answered', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    const stop = watchHardwareKeyboard();
    try {
      draw([card('a')]);
      submitOf('a').focus();
      submitOf('a').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );

      draw([]);
      await act(async () => {
        await Promise.resolve();
      });

      expect(document.activeElement).toBe(
        container.querySelector('[data-slot="composer-field"]'),
      );
    } finally {
      stop();
      vi.unstubAllGlobals();
    }
  });
});

describe('PinnedRequests brings a card asked for elsewhere on screen', () => {
  it('shows that card, focuses it and reports it shown', () => {
    const onRevealed = vi.fn();
    const render = (reveal: string | null): void => {
      act(() => {
        root.render(
          <PinnedRequests
            requests={[card('a'), card('b')]}
            renderCard={(request) => (
              <button type="button">Submit {request.id}</button>
            )}
            askerOf={() => null}
            reveal={reveal}
            onRevealed={onRevealed}
          />,
        );
      });
    };
    const shown = (): string | undefined =>
      container.querySelector<HTMLElement>('[data-dock-card]:not([hidden])')
        ?.dataset.dockCard;
    render(null);
    expect(shown()).toBe('b');

    render('a');

    expect(shown()).toBe('a');
    expect(document.activeElement).toBe(
      container.querySelector('[data-dock-card="a"]'),
    );
    expect(onRevealed).toHaveBeenCalled();
  });
});
