// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { skipOffscreenRows } from './transcript-row';

function rowAt(top: number, height: number): HTMLElement {
  const row = document.createElement('div');
  row.setAttribute('data-transcript-row', '');
  row.dataset.top = String(top);
  row.dataset.height = String(height);
  return row;
}

function scrollerWith(...rows: HTMLElement[]): HTMLElement {
  const scroller = document.createElement('div');
  scroller.dataset.top = '0';
  scroller.dataset.height = '500';
  scroller.append(...rows);
  document.body.append(scroller);
  return scroller;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('skipOffscreenRows', () => {
  function placeByData(): void {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const top = Number((this as HTMLElement).dataset.top ?? 0);
        const height = Number((this as HTMLElement).dataset.height ?? 0);
        return {
          x: 0,
          y: top,
          left: 0,
          top,
          right: 100,
          bottom: top + height,
          width: 100,
          height,
          toJSON: () => ({}),
        };
      },
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        return Math.round(Number(this.dataset.height ?? 0));
      },
    );
  }

  it('holds the rows more than a screen away at their exact, unrounded height, and gives them back on undo', () => {
    placeByData();
    const far = rowAt(-2000, 120.3125);
    const near = rowAt(-300, 80);
    const shown = rowAt(100, 60);
    const below = rowAt(1600, 40);
    const undo = skipOffscreenRows(scrollerWith(far, near, shown, below));

    expect(far.style.getPropertyValue('content-visibility')).toBe('auto');
    expect(far.style.getPropertyValue('contain-intrinsic-size')).toBe(
      'auto 120.3125px',
    );
    expect(far.style.getPropertyValue('flex-shrink')).toBe('0');
    expect(below.style.getPropertyValue('content-visibility')).toBe('auto');
    expect(near.style.getPropertyValue('content-visibility')).toBe('');
    expect(shown.style.getPropertyValue('content-visibility')).toBe('');

    undo();

    expect(far.style.getPropertyValue('content-visibility')).toBe('');
    expect(far.style.getPropertyValue('contain-intrinsic-size')).toBe('');
    expect(far.style.getPropertyValue('flex-shrink')).toBe('');
    expect(below.style.getPropertyValue('content-visibility')).toBe('');
  });

  it('never holds a row that holds other rows', () => {
    placeByData();
    const outer = rowAt(-5000, 9000);
    const inner = rowAt(-5000, 100);
    outer.append(inner);
    skipOffscreenRows(scrollerWith(outer));

    expect(outer.style.getPropertyValue('content-visibility')).toBe('');
    expect(inner.style.getPropertyValue('content-visibility')).toBe('auto');
  });
});
