// @vitest-environment jsdom
import { act, useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import { useLandingClear } from './use-landing-clear';
import type { JumpMark } from './use-transcript-jump';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const MARK: JumpMark = { seq: 3, cardId: null, key: 'entry:3' };
const openRoot = mountRoots();
let resized: () => void = () => undefined;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(onResize: () => void) {
        resized = onResize;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function place(el: Element, top: number, height: number): void {
  el.getBoundingClientRect = () => new DOMRect(0, top, 300, height);
}

function mount(scrollHeight = 900) {
  let covered = false;
  function Probe({ mark }: { mark: JumpMark | null }): React.JSX.Element {
    const endRef = useRef<HTMLDivElement | null>(null);
    const floatsRef = useRef<HTMLDivElement | null>(null);
    covered = useLandingClear({ threadId: 'r1', mark, endRef, floatsRef });
    return (
      <>
        <div data-testid="scroller">
          <div data-jump-key="entry:3">found words</div>
          <div ref={endRef} />
        </div>
        <div ref={floatsRef}>
          <div data-slot="tail-pill" />
        </div>
      </>
    );
  }
  const { root, container } = openRoot();
  const draw = (mark: JumpMark | null): void =>
    act(() => root.render(<Probe mark={mark} />));
  draw(null);
  const scroller = container.querySelector('[data-testid="scroller"]')!;
  const row = container.querySelector('[data-jump-key]')!;
  const pill = container.querySelector('[data-slot="tail-pill"]')!;
  Object.defineProperty(scroller, 'scrollHeight', { value: scrollHeight });
  Object.defineProperty(scroller, 'clientHeight', { value: 78 });
  return {
    draw,
    row,
    pill,
    covered: () => covered,
    scroll: () => act(() => void scroller.dispatchEvent(new Event('scroll'))),
    resize: () => act(() => resized()),
  };
}

it('takes the Latest pill off the words a search landed on, until the reader scrolls on', () => {
  const { draw, row, pill, covered, scroll } = mount();
  place(row, 105, 44);
  place(pill, 117, 40);

  draw(MARK);
  expect(covered()).toBe(true);
  draw(null);
  expect(covered()).toBe(true);

  place(row, 60, 44);
  scroll();
  expect(covered()).toBe(false);
  place(row, 105, 44);
  scroll();
  expect(covered()).toBe(false);
});

it('follows the room a docked card leaves, whichever comes first', () => {
  const { draw, row, pill, covered, resize } = mount();
  place(row, 105, 44);
  place(pill, 500, 40);
  draw(MARK);
  expect(covered()).toBe(false);

  place(pill, 117, 40);
  resize();
  expect(covered()).toBe(true);

  place(pill, 500, 40);
  resize();
  expect(covered()).toBe(false);
});

it('leaves the pill over a long message read past its start, and in a transcript that cannot scroll', () => {
  const long = mount();
  place(long.row, 105, 2_000);
  place(long.pill, 500, 40);
  long.draw(MARK);
  expect(long.covered()).toBe(false);

  const still = mount(78);
  place(still.row, 105, 44);
  place(still.pill, 117, 40);
  still.draw(MARK);
  expect(still.covered()).toBe(false);
});
