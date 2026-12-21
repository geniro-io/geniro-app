// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubFocusVisible } from '../__tests__/stub-focus-visible';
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

function hoverOut(slot: string): void {
  act(() => {
    wrapper(slot).dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    vi.advanceTimersByTime(5_000);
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

  it('keeps a hover that began before the pin from opening over it', () => {
    act(() => {
      wrapper('second').dispatchEvent(
        new MouseEvent('mouseover', { bubbles: true }),
      );
      vi.advanceTimersByTime(100);
    });
    act(() => {
      trigger('first').click();
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(openPanels()).toEqual(['First panel']);
  });

  it('lets the hover open once the pinned panel is closed by a press on its trigger', () => {
    act(() => {
      trigger('first').click();
    });
    act(() => {
      trigger('first').click();
    });
    expect(openPanels()).toEqual([]);

    hoverIn('second');

    expect(openPanels()).toEqual(['Second panel']);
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

  it('still opens a panel on a hover over its own pinned trigger, and closes it after the pointer leaves an unpinned one', () => {
    hoverIn('first');
    hoverOut('first');
    expect(openPanels()).toEqual([]);

    hoverIn('second');
    expect(openPanels()).toEqual(['Second panel']);
  });

  it('keeps a keyboard focus elsewhere from opening a panel over it', () => {
    const focusVisible = stubFocusVisible();
    try {
      act(() => {
        trigger('first').click();
      });
      act(() => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
        trigger('second').focus();
      });

      expect(openPanels()).toEqual(['First panel']);
    } finally {
      focusVisible.restore();
    }
  });
});
