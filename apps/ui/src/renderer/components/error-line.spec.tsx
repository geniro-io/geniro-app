// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ErrorLine } from './error-line';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const FULL =
  "Can't be moved: Figma allows only its approved apps. It keeps working in your CLIs.";

/** A ResizeObserver that the test fires by hand: each instance is kept for the test to reach. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observed: Element[] = [];
  disconnect = vi.fn();

  constructor(readonly report: () => void) {
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.push(target);
    this.report();
  }

  unobserve(): void {}
}

let container: HTMLDivElement;
let root: Root;

function cutText(cut: boolean): void {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(
    cut ? 400 : 120,
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(120);
}

function renderLine(text: string): void {
  act(() => {
    root.render(<ErrorLine text={text} slot="error-line" />);
  });
}

const details = (): HTMLButtonElement | null =>
  container.querySelector<HTMLButtonElement>(
    '[data-slot="error-line-details"] button',
  );

beforeEach(() => {
  FakeResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ErrorLine', () => {
  it('reads as one red line with its warning sign, and offers no Details while the text fits', () => {
    cutText(false);
    renderLine(FULL);

    const line = container.querySelector<HTMLElement>('[role="alert"]');
    expect(line?.dataset.slot).toBe('error-line');
    expect(line?.textContent).toBe(FULL);
    expect(line?.querySelector('svg.lucide-triangle-alert')).not.toBeNull();
    expect(details()).toBeNull();
  });

  it('draws Details beside the text while it is cut, named with the whole message', () => {
    cutText(true);
    renderLine(FULL);

    expect(details()?.textContent).toBe('Details');
    expect(details()?.getAttribute('aria-label')).toBe('Details: ' + FULL);
  });

  it('wraps below sm instead of cutting when asked to, and cuts on every width otherwise', () => {
    act(() => {
      root.render(<ErrorLine text={FULL} wrapOnPhone />);
    });
    const span = container.querySelector<HTMLElement>('[role="alert"] span');
    expect(span?.className).toContain('max-sm:whitespace-normal');

    renderLine(FULL);
    expect(
      container.querySelector<HTMLElement>('[role="alert"] span')?.className,
    ).not.toContain('max-sm:whitespace-normal');
  });

  it('treats the text as not cut where the browser has no ResizeObserver', () => {
    vi.unstubAllGlobals();
    cutText(true);
    renderLine(FULL);

    expect(details()).toBeNull();
  });

  it('measures again when its box changes, and offers Details once the text is cut', () => {
    cutText(false);
    renderLine(FULL);
    expect(details()).toBeNull();

    cutText(true);
    act(() => FakeResizeObserver.instances[0]?.report());

    expect(details()).not.toBeNull();
    expect(FakeResizeObserver.instances[0]?.observed[0]).toBe(
      container.querySelector('[role="alert"] > span'),
    );
  });

  it('shows the whole message when Details is focused from the keyboard, and pins it on a press', () => {
    cutText(true);
    renderLine(FULL);
    const trigger = details()!;
    const panelText = () =>
      container.querySelector('[data-slot="error-line-details"] p')
        ?.textContent;
    expect(panelText()).toBeUndefined();

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
      );
      trigger.focus();
    });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panelText()).toBe(FULL);

    act(() => trigger.blur());
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    act(() => trigger.click());
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panelText()).toBe(FULL);
  });
});
