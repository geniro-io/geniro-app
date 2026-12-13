// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type DockCard, PinnedRequests } from './pinned-requests';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const heights = { head: 0, cards: 0 };

class MeasuringResizeObserver {
  constructor(private readonly report: ResizeObserverCallback) {}

  observe(element: Element): void {
    const slot = element.getAttribute('data-slot');
    const height =
      slot === 'pinned-request-head'
        ? heights.head
        : slot === 'pinned-request-card-list'
          ? heights.cards
          : 0;
    this.report(
      [{ contentRect: { width: 390, height } } as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    );
  }

  unobserve(): void {}

  disconnect(): void {}
}

const before = globalThis.ResizeObserver;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  globalThis.ResizeObserver =
    MeasuringResizeObserver as unknown as typeof ResizeObserver;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  globalThis.ResizeObserver = before;
});

const question: DockCard = {
  id: 'pinned-height-question',
  kind: 'request',
  payload: { questions: [{ question: 'Which colour should the header be?' }] },
};

function draw(): HTMLElement {
  act(() => {
    root.render(
      <PinnedRequests
        requests={[question]}
        renderCard={() => <div>card</div>}
        askerOf={() => null}
      />,
    );
  });
  return container.querySelector<HTMLElement>('[data-slot="pinned-request"]')!;
}

const floorOf = (region: HTMLElement): string =>
  region.style.getPropertyValue('--dock-floor');

describe('PinnedRequests height', () => {
  it('is not capped at a share of the chat, so a long card may take all of it', () => {
    heights.head = 32;
    heights.cards = 2000;
    expect(draw().className).not.toMatch(/(^|\s|:)max-h-/);
  });

  it('keeps a floor under a long card, so it can be scrolled in a short chat', () => {
    heights.head = 68;
    heights.cards = 2000;
    const region = draw();

    expect(floorOf(region)).toBe('228px');
    expect(region.className).toContain('min-h-[min(var(--dock-floor),40%)]');
  });

  it('floors a short card at its own height, so it is never stretched', () => {
    heights.head = 32;
    heights.cards = 90;
    expect(floorOf(draw())).toBe('122px');
  });

  it('keeps no floor once folded to its line', () => {
    heights.head = 32;
    heights.cards = 2000;
    const region = draw();

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-slot="pinned-request-toggle"]',
        )!
        .click();
    });

    expect(region.className).not.toContain('--dock-floor');
  });
});
