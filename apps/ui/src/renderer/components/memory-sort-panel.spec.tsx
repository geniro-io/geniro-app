// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { isBusyButton } from '../__tests__/busy-button';
import { mountRoots } from '../__tests__/mount-into-document';
import { type MemorySort, MemorySortPanel } from './memory-sort-panel';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

const openRoot = mountRoots();

const SORT: MemorySort = {
  verdicts: new Map(),
  running: false,
  done: 0,
  total: 0,
  error: null,
  start: () => undefined,
  cancel: () => undefined,
};

function render(
  props: Partial<React.ComponentProps<typeof MemorySortPanel>>,
): HTMLDivElement {
  ({ root, container } = openRoot());
  act(() => {
    root!.render(
      <MemorySortPanel
        slot="memory-cleanup-sort"
        sort={SORT}
        description="An agent reads the entries."
        settings={null}
        startLabel="Ask AI about 3 entries"
        startDisabled={false}
        sorted={false}
        onStart={() => undefined}
        {...props}
      />,
    );
  });
  return container;
}

describe('MemorySortPanel', () => {
  it('spins on its start button, keeping its label, while every entry is read for the press', () => {
    const onStart = vi.fn();
    const el = render({ startBusy: true, onStart });
    const start = el.querySelector<HTMLButtonElement>('button')!;

    expect(isBusyButton(start)).toBe(true);
    expect(start.textContent).toBe('Ask AI about 3 entries');
    act(() => start.click());
    expect(onStart).not.toHaveBeenCalled();
  });

  it('starts on a press at rest', () => {
    const onStart = vi.fn();
    const el = render({ onStart });

    act(() => el.querySelector<HTMLButtonElement>('button')!.click());

    expect(onStart).toHaveBeenCalledTimes(1);
  });
});
