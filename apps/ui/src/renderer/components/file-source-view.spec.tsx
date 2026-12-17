// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BLOCKS_PER_STEP, FileSourceView } from './file-source-view';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

/** Runs each step's timer in its own act, as the browser would run them one task after another. */
function settle(): void {
  for (let step = 0; step < 20 && vi.getTimerCount() > 0; step += 1) {
    act(() => {
      vi.runOnlyPendingTimers();
    });
  }
}

function drawnLines(): number {
  return container.querySelectorAll('[data-slot="file-source-line"]').length;
}

describe('FileSourceView — a long file', () => {
  it('draws the first step at once and the rest in later steps, keeping their room', () => {
    const text = Array.from(
      { length: 5000 },
      (_, index) => `line ${index}`,
    ).join('\n');
    act(() => {
      root.render(<FileSourceView text={text} language={null} />);
    });

    const first = BLOCKS_PER_STEP * 200;
    expect(drawnLines()).toBe(first);
    expect(
      container.querySelector<HTMLElement>('[data-slot="file-source-to-come"]')
        ?.style.height,
    ).toBe(`${(5000 - first) * 20}px`);

    settle();

    expect(drawnLines()).toBe(5000);
    expect(
      container.querySelector('[data-slot="file-source-to-come"]'),
    ).toBeNull();
  });

  it('starts over from the first step when the text changes', () => {
    const long = Array.from({ length: 5000 }, () => 'a').join('\n');
    act(() => {
      root.render(<FileSourceView text={long} language={null} />);
    });
    settle();
    act(() => {
      root.render(<FileSourceView text={`${long}\nb`} language={null} />);
    });

    expect(drawnLines()).toBe(BLOCKS_PER_STEP * 200);
  });
});
