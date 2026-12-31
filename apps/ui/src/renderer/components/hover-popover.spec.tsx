// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HoverPopover } from './hover-popover';
import { POPOVER_PANEL_SELECTOR } from './ui/popover';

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
  act(() => {
    root.render(
      <>
        <HoverPopover
          slot="first"
          trigger="One"
          label="One"
          panelLabel="First panel">
          <p>First reading</p>
        </HoverPopover>
        <HoverPopover
          slot="second"
          trigger="Two"
          label="Two"
          panelLabel="Second panel">
          <p>Second reading</p>
        </HoverPopover>
      </>,
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const wrapper = (slot: string): HTMLElement =>
  container.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
const trigger = (slot: string): HTMLButtonElement =>
  wrapper(slot).querySelector('button')!;
const openPanels = (): string[] =>
  [...document.querySelectorAll(POPOVER_PANEL_SELECTOR)].map((panel) =>
    panel.getAttribute('aria-label')!,
  );

function hoverIn(slot: string): void {
  act(() => {
    wrapper(slot).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(300);
  });
}

describe('HoverPopover — a panel pinned by a press', () => {
  it('opens a hover panel when nothing is pinned', () => {
    hoverIn('first');

    expect(openPanels()).toEqual(['First panel']);
  });

  it('keeps a hover elsewhere from opening a panel over it', () => {
    act(() => {
      trigger('first').click();
    });
    expect(openPanels()).toEqual(['First panel']);

    hoverIn('second');

    expect(openPanels()).toEqual(['First panel']);
  });

  it('lets the hover open once a press outside has closed the pinned panel', () => {
    act(() => {
      trigger('first').click();
    });
    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(openPanels()).toEqual([]);

    hoverIn('second');

    expect(openPanels()).toEqual(['Second panel']);
  });
});

describe('HoverPopover — the rows of one list', () => {
  const row = (slot: string): React.JSX.Element => (
    <HoverPopover
      slot={slot}
      list="rows"
      trigger={slot}
      label={slot}
      panelLabel={`${slot} panel`}>
      <button type="button">In {slot}</button>
    </HoverPopover>
  );
  const enter = (slot: string, ms: number): void =>
    act(() => {
      wrapper(slot).dispatchEvent(
        new MouseEvent('mouseover', {
          bubbles: true,
          clientX: 5,
          clientY: 500,
        }),
      );
      vi.advanceTimersByTime(ms);
    });
  const leave = (slot: string): void =>
    act(() => {
      wrapper(slot).dispatchEvent(
        new MouseEvent('mouseout', {
          bubbles: true,
          relatedTarget: document.body,
        }),
      );
    });
  beforeEach(() =>
    act(() =>
      root.render(
        <>
          {row('a')}
          {row('b')}
          {row('c')}
        </>,
      ),
    ),
  );

  it('opens nothing on a sweep over them, and follows the pointer with no wait once one is open', () => {
    for (const slot of ['a', 'b', 'c']) {
      enter(slot, 60);
      leave(slot);
    }
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(openPanels()).toEqual([]);

    enter('a', 300);
    expect(openPanels()).toEqual(['a panel']);

    leave('a');
    enter('b', 0);

    expect(openPanels()).toEqual(['b panel']);
  });
});
