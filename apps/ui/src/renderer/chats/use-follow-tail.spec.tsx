// @vitest-environment jsdom
import { act, useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { useFollowTail } from './use-follow-tail';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const openRoot = mountRoots();
let grew: () => void = () => {};

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        grew = callback;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function Box(): React.JSX.Element {
  const scroller = useRef<HTMLDivElement | null>(null);
  const following = useRef(true);
  useFollowTail(scroller, following);
  return <div data-testid="box" ref={scroller} />;
}

/** A box 100px high over content of a height the test sets, scrolled as a browser scrolls it. */
function openBox(): { box: HTMLElement; growTo: (height: number) => void } {
  const { root } = openRoot();
  act(() => root.render(<Box />));
  const box = document.querySelector<HTMLElement>('[data-testid="box"]')!;
  let height = 100;
  let top = 0;
  Object.defineProperties(box, {
    clientHeight: { get: () => 100 },
    scrollHeight: { get: () => height },
    scrollTop: {
      get: () => top,
      set: (next: number) => {
        top = Math.max(0, Math.min(next, height - 100));
      },
    },
    scrollTo: {
      value: (to: ScrollToOptions) => {
        box.scrollTop = to.top ?? 0;
        box.dispatchEvent(new Event('scroll'));
      },
    },
  });
  return {
    box,
    growTo: (next) => {
      height = next;
      grew();
    },
  };
}

const scrollTo = (box: HTMLElement, top: number): void => {
  box.scrollTop = top;
  box.dispatchEvent(new Event('scroll'));
};

it('stays on the newest row until the reader scrolls up, and again from the end', () => {
  const { box, growTo } = openBox();
  growTo(400);
  expect(box.scrollTop).toBe(300);

  scrollTo(box, 120);
  growTo(500);
  expect(box.scrollTop).toBe(120);

  scrollTo(box, 400);
  growTo(700);
  expect(box.scrollTop).toBe(600);
});

it('moves nothing under a finger', () => {
  const { box, growTo } = openBox();
  growTo(400);
  box.dispatchEvent(new Event('touchstart'));
  growTo(500);
  expect(box.scrollTop).toBe(300);
});
