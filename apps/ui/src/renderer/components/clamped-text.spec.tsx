// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClampedText } from './clamped-text';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function cutText(cut: boolean): void {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(
    cut ? 200 : 40,
  );
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('ClampedText', () => {
  it('opens the whole text elsewhere when given onOpen, never unfolding it in place', () => {
    cutText(true);
    const onOpen = vi.fn();
    act(() => {
      root.render(
        <ClampedText text="long" lines={4} slot="body" onOpen={onOpen} />,
      );
    });

    const toggle = container.querySelector('button')!;
    expect(toggle.textContent).toBe('Open full text');
    act(() => toggle.click());

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-slot="body"]')!.className).toContain(
      'line-clamp-4',
    );
  });

  it('unfolds in place without onOpen', () => {
    cutText(true);
    act(() => {
      root.render(<ClampedText text="long" lines={2} slot="body" />);
    });

    act(() => container.querySelector('button')!.click());

    expect(
      container.querySelector('[data-slot="body"]')!.className,
    ).not.toContain('line-clamp');
    expect(container.querySelector('button')!.textContent).toBe('Show less');
  });

  it('draws the lead inside the clamped paragraph, folding and unfolding with the text', () => {
    cutText(true);
    act(() => {
      root.render(
        <ClampedText
          text="long reason"
          lines={3}
          slot="body"
          lead={<b>Why · </b>}
        />,
      );
    });

    const body = container.querySelector('[data-slot="body"]')!;
    expect(body.textContent).toBe('Why · long reason');
    expect(body.className).toContain('line-clamp-3');
    act(() => container.querySelector('button')!.click());
    expect(
      container.querySelector('[data-slot="body"]')!.className,
    ).not.toContain('line-clamp');
  });

  it('offers nothing when the text is not cut', () => {
    cutText(false);
    act(() => {
      root.render(
        <ClampedText text="short" lines={4} slot="body" onOpen={vi.fn()} />,
      );
    });

    expect(container.querySelector('button')).toBeNull();
  });
});

describe('ClampedText on a box its line clamp cuts', () => {
  it('offers Show more by measuring the whole text, with the clamp lifted for the reading', () => {
    // A clamped box reports its clamped height as scroll height: the whole text
    // shows only with the clamp lifted (display block), and the clamp goes back after.
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return this.style.display === 'block' ? 200 : 40;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    act(() => {
      root.render(<ClampedText text={'x'.repeat(400)} lines={3} slot="body" />);
    });

    const body = container.querySelector('[data-slot="body"]') as HTMLElement;
    expect(container.querySelector('button')?.textContent).toBe('Show more');
    expect(body.style.display).toBe('');
    expect(body.className).toContain('line-clamp-3');
  });
});

describe('ClampedText measured beside others', () => {
  type Delivery = (entries: { target: Element }[]) => void;
  const observers: { deliver: Delivery; targets: Set<Element> }[] = [];
  let savedObserver: unknown;

  beforeEach(() => {
    savedObserver = (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    class RecordingResizeObserver {
      private readonly entry: { deliver: Delivery; targets: Set<Element> };
      constructor(callback: Delivery) {
        this.entry = { deliver: callback, targets: new Set() };
        observers.push(this.entry);
      }
      observe(target: Element): void {
        this.entry.targets.add(target);
      }
      unobserve(target: Element): void {
        this.entry.targets.delete(target);
      }
      disconnect(): void {
        this.entry.targets.clear();
      }
    }
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver =
      RecordingResizeObserver;
  });

  afterEach(() => {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = savedObserver;
  });

  function bodies(): HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>('[data-slot^="body-"]')];
  }

  it('lifts every clamp before reading any whole height, so a page of them costs one layout', async () => {
    const liftedAtRead: number[] = [];
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        liftedAtRead.push(
          bodies().filter((body) => body.style.display === 'block').length,
        );
        return this.style.display === 'block' ? 200 : 40;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);

    await act(async () => {
      root.render(
        <>
          <ClampedText text="one" lines={2} slot="body-1" />
          <ClampedText text="two" lines={2} slot="body-2" />
          <ClampedText text="three" lines={2} slot="body-3" />
        </>,
      );
    });

    expect(liftedAtRead).toEqual([3, 3, 3]);
    expect(bodies().map((body) => body.style.display)).toEqual(['', '', '']);
    expect(
      [...container.querySelectorAll('button')].map((b) => b.textContent),
    ).toEqual(['Show more', 'Show more', 'Show more']);
  });

  it('measures again when the observer reports a resize', async () => {
    let whole = 40;
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(
      () => whole,
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
    await act(async () => {
      root.render(<ClampedText text="grows" lines={2} slot="body-1" />);
    });
    expect(container.querySelector('button')).toBeNull();

    whole = 200;
    const [body] = bodies();
    await act(async () => {
      for (const observer of observers) {
        if (body !== undefined && observer.targets.has(body)) {
          observer.deliver([{ target: body }]);
        }
      }
    });

    expect(container.querySelector('button')?.textContent).toBe('Show more');
  });
});
