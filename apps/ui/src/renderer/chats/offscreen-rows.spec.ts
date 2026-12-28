// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { placedBoxOf, skipOffscreenRows } from './offscreen-rows';

const VIEW_PX = 500;

let reportSize: () => void;
let stop: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        reportSize = callback;
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const { top = '0', height = '0' } = (this as HTMLElement).dataset;
      const scroller = this.parentElement?.closest('[data-scroller]');
      const y = Number(top) - (scroller?.scrollTop ?? 0);
      return {
        top: y,
        bottom: y + Number(height),
        height: Number(height),
      } as DOMRect;
    },
  );
});

beforeEach(() => {
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (element) =>
      ({
        height: `${Number((element as HTMLElement).dataset.height ?? 0).toPrecision(6)}px`,
      }) as CSSStyleDeclaration,
  );
});

afterEach(() => {
  stop?.();
  stop = null;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function rowAt(
  top: number,
  height: number,
  ...inside: (Node | string)[]
): HTMLElement {
  const row = document.createElement('div');
  row.setAttribute('data-transcript-row', '');
  row.dataset.top = String(top);
  row.dataset.height = String(height);
  row.append(...inside);
  return row;
}

function blockAt(
  top: number,
  height: number,
  ...rows: HTMLElement[]
): HTMLElement {
  const block = document.createElement('div');
  block.setAttribute('data-transcript-block', '');
  block.dataset.top = String(top);
  block.dataset.height = String(height);
  block.append(...rows);
  return block;
}

function threadOf(...rows: HTMLElement[]): HTMLElement {
  const scroller = document.createElement('div');
  scroller.dataset.scroller = '';
  scroller.dataset.height = String(VIEW_PX);
  Object.defineProperty(scroller, 'clientHeight', { value: VIEW_PX });
  scroller.append(...rows);
  document.body.append(scroller);
  return scroller;
}

const skipped = (row: HTMLElement): boolean =>
  row.style.getPropertyValue('content-visibility') === 'auto';

describe('skipOffscreenRows', () => {
  it('skips a far row at its exact, unrounded height and leaves the rows around the view alone', () => {
    const far = rowAt(9000, 120.3125, 'far');
    const near = rowAt(1200, 80, 'near');
    const shown = rowAt(100, 60, 'shown');
    stop = skipOffscreenRows(threadOf(shown, near, far));
    vi.runAllTimers();

    expect(skipped(far)).toBe(true);
    expect(far.style.height).toBe('120.3125px');
    expect(far.style.flexShrink).toBe('0');
    expect(skipped(near)).toBe(false);
    expect(skipped(shown)).toBe(false);
  });

  it('draws the rows a far jump lands on before the frame is painted, and skips the ones it left', () => {
    const left = rowAt(100, 60, 'left');
    const landed = rowAt(9000, 120, 'landed');
    const scroller = threadOf(left, landed);
    stop = skipOffscreenRows(scroller);
    vi.runAllTimers();

    scroller.scrollTop = 8900;
    scroller.dispatchEvent(new Event('scroll'));

    expect(landed.getAttribute('style') ?? '').toBe('');
    vi.runAllTimers();
    expect(skipped(landed)).toBe(false);
    expect(skipped(left)).toBe(true);
  });

  it('never skips a row that holds other rows or an embedded page', () => {
    const inner = rowAt(9000, 100, 'step');
    const turn = rowAt(9000, 5000, inner);
    const page = rowAt(14000, 400, document.createElement('iframe'));
    stop = skipOffscreenRows(threadOf(turn, page));
    vi.runAllTimers();

    expect(skipped(turn)).toBe(false);
    expect(skipped(page)).toBe(false);
    expect(skipped(inner)).toBe(true);
  });

  it('measures a skipped row again when what it holds changes, so the thread keeps its true length', async () => {
    const text = document.createElement('p');
    const far = rowAt(9000, 200, text);
    stop = skipOffscreenRows(threadOf(far));
    vi.runAllTimers();
    expect(far.style.height).toBe('200px');

    text.textContent = 'collapsed';
    far.dataset.height = '40';
    await Promise.resolve();
    expect(skipped(far)).toBe(false);
    vi.runAllTimers();

    expect(far.style.height).toBe('40px');
  });

  it('skips far rows that arrive after the thread opened', async () => {
    const scroller = threadOf(rowAt(100, 60, 'shown'));
    stop = skipOffscreenRows(scroller);
    vi.runAllTimers();
    const later = rowAt(9000, 70, 'later');
    scroller.append(later);
    await Promise.resolve();
    vi.runAllTimers();

    expect(skipped(later)).toBe(true);
  });

  it('measures every row again at a new width, holding the reader where they are, and not when it is only hidden', () => {
    const release = vi.fn();
    const holdPlace = vi.fn(() => ({ release }));
    const far = rowAt(9000, 200, 'far');
    const scroller = threadOf(far);
    let width = 700;
    vi.spyOn(scroller, 'clientWidth', 'get').mockImplementation(() => width);
    stop = skipOffscreenRows(scroller, holdPlace);
    vi.runAllTimers();

    width = 0;
    scroller.dataset.height = '0';
    reportSize();
    vi.runAllTimers();
    expect(far.style.height).toBe('200px');
    expect(holdPlace).not.toHaveBeenCalled();

    width = 500;
    scroller.dataset.height = String(VIEW_PX);
    far.dataset.height = '260';
    reportSize();
    vi.runAllTimers();

    expect(holdPlace).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(far.style.height).toBe('260px');
  });

  it('measures every row again on the first scroll after the canvas is zoomed, since text wraps anew', () => {
    const release = vi.fn();
    const holdPlace = vi.fn(() => ({ release }));
    const far = rowAt(9000, 200, 'far');
    const scroller = threadOf(far);
    let zoom = 1;
    Object.defineProperty(scroller, 'currentCSSZoom', { get: () => zoom });
    stop = skipOffscreenRows(scroller, holdPlace);
    vi.runAllTimers();
    expect(far.style.height).toBe('200px');

    zoom = 0.5;
    far.dataset.height = '110';
    scroller.dispatchEvent(new Event('scroll'));
    vi.runAllTimers();

    expect(holdPlace).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(far.style.height).toBe('110px');
  });

  it('holds a row at its own height while a pinch scales the card it is in', () => {
    const far = rowAt(9000, 200, 'far');
    far.getBoundingClientRect = () =>
      ({ top: 12600, bottom: 12880, height: 280 }) as DOMRect;
    stop = skipOffscreenRows(threadOf(far));
    vi.runAllTimers();

    expect(far.style.height).toBe('200px');
  });

  it('holds the reader from the first step of a width drag, not only once it rests', () => {
    const release = vi.fn();
    const holdPlace = vi.fn(() => ({ release }));
    const scroller = threadOf(rowAt(9000, 200, 'far'));
    let width = 700;
    vi.spyOn(scroller, 'clientWidth', 'get').mockImplementation(() => width);
    stop = skipOffscreenRows(scroller, holdPlace);
    vi.runAllTimers();

    for (width of [690, 680]) {
      reportSize();
      vi.advanceTimersByTime(20);
    }
    expect(holdPlace).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
    vi.runAllTimers();

    expect(release).toHaveBeenCalledTimes(1);
  });

  it('skips a far block as one, letting go of its rows, and skips row by row in a block that reaches the view', () => {
    const far = rowAt(9000, 100, 'far');
    const block = blockAt(9000, 200, far, rowAt(9100, 100, 'far too'));
    const shown = rowAt(100, 60, 'shown');
    const below = rowAt(5000, 80, 'below');
    const reaching = blockAt(0, 6000, shown, below);
    stop = skipOffscreenRows(threadOf(reaching, block));
    vi.runAllTimers();

    expect(skipped(block)).toBe(true);
    expect(block.style.height).toBe('200px');
    expect(skipped(far)).toBe(false);
    expect(placedBoxOf(far)).toBe(block);
    expect(skipped(reaching)).toBe(false);
    expect(skipped(shown)).toBe(false);
    expect(skipped(below)).toBe(true);
  });

  it('draws the block a jump lands in, keeping its rows that are still far skipped at their heights', () => {
    const landed = rowAt(9000, 100, 'landed');
    const beyond = rowAt(15000, 70, 'beyond');
    const block = blockAt(8000, 8000, landed, beyond);
    const scroller = threadOf(rowAt(100, 60, 'top'), block);
    scroller.scrollTop = 8900;
    stop = skipOffscreenRows(scroller);
    vi.runAllTimers();
    expect(skipped(beyond)).toBe(true);

    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event('scroll'));
    vi.runAllTimers();
    expect(skipped(block)).toBe(true);
    expect(skipped(beyond)).toBe(false);

    scroller.scrollTop = 8900;
    scroller.dispatchEvent(new Event('scroll'));
    expect(skipped(block)).toBe(false);
    expect(skipped(landed)).toBe(false);
    expect(skipped(beyond)).toBe(true);
    expect(beyond.style.height).toBe('70px');
  });

  it('measures a skipped block again when a row inside it changes', async () => {
    const text = document.createElement('p');
    const inner = blockAt(9000, 200, rowAt(9000, 200, text));
    const block = blockAt(9000, 200, rowAt(9000, 200, inner));
    stop = skipOffscreenRows(threadOf(block));
    vi.runAllTimers();
    expect(block.style.height).toBe('200px');

    text.textContent = 'collapsed';
    block.dataset.height = '40';
    await Promise.resolve();
    expect(skipped(block)).toBe(false);
    vi.runAllTimers();

    expect(block.style.height).toBe('40px');
  });

  it('never skips a block that holds an embedded page', () => {
    const page = rowAt(9000, 400, document.createElement('iframe'));
    const beside = rowAt(9400, 100, 'beside');
    const block = blockAt(9000, 500, page, beside);
    stop = skipOffscreenRows(threadOf(block));
    vi.runAllTimers();

    expect(skipped(block)).toBe(false);
    expect(skipped(page)).toBe(false);
    expect(skipped(beside)).toBe(true);
  });

  it('gives every row of a skipped block back when it stops', () => {
    const row = rowAt(9000, 200, 'far');
    const block = blockAt(9000, 200, row);
    const scroller = threadOf(block);
    scroller.scrollTop = 4000;
    const end = skipOffscreenRows(scroller);
    vi.runAllTimers();
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event('scroll'));
    vi.runAllTimers();
    end();

    expect(block.getAttribute('style') ?? '').toBe('');
    expect(row.getAttribute('style') ?? '').toBe('');
  });

  it('gives every row back when it stops', () => {
    const far = rowAt(9000, 200, 'far');
    const end = skipOffscreenRows(threadOf(far));
    vi.runAllTimers();
    end();

    expect(skipped(far)).toBe(false);
  });
});
