// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type LineBox, lineBoxOf, placeShift } from './new-messages-place';

const box = (top: number, height = 34): LineBox => ({ top, height });

describe('placeShift', () => {
  it('moves nothing when no line stood and none does', () => {
    expect(placeShift(1000, null, null)).toBe(0);
  });

  it('pays back the height of a line that appears above the view, and its top edge counts as above', () => {
    expect(placeShift(1000, null, box(500))).toBe(34);
    expect(placeShift(1000, null, box(1000))).toBe(34);
  });

  it('moves nothing for a line that appears below the top of the view', () => {
    expect(placeShift(1000, null, box(1001))).toBe(0);
    expect(placeShift(1000, null, box(4000))).toBe(0);
  });

  it('takes back the height of a line that goes from above the view', () => {
    expect(placeShift(1000, box(500), null)).toBe(-34);
    expect(placeShift(1000, box(4000), null)).toBe(0);
  });

  it('moves nothing for a line that goes down and stays above the view, or stays below it', () => {
    expect(placeShift(1000, box(500), box(600))).toBe(0);
    expect(placeShift(1000, box(2000), box(3000))).toBe(0);
  });

  it('takes back the height of a line that goes from above the view to below it', () => {
    expect(placeShift(1000, box(500), box(3000))).toBe(-34);
  });

  it('judges the new line against the reader’s place once the old line is gone', () => {
    expect(placeShift(1000, box(900), box(960))).toBe(0);
    expect(placeShift(1000, box(900), box(980))).toBe(-34);
    expect(placeShift(1000, box(1500), box(990, 40))).toBe(40);
  });
});

describe('lineBoxOf', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('reads the line in the content’s own pixels, whatever the scroll position', () => {
    const scroller = document.createElement('div');
    const line = document.createElement('div');
    line.setAttribute('data-slot', 'new-messages-divider');
    scroller.append(line);
    document.body.append(scroller);
    Object.defineProperty(scroller, 'scrollTop', { value: 700 });
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({
      top: 100,
    } as DOMRect);
    vi.spyOn(line, 'getBoundingClientRect').mockReturnValue({
      top: 160,
      height: 34,
    } as DOMRect);

    expect(lineBoxOf(scroller)).toEqual({ top: 760, height: 34 });
  });

  it('answers null when the transcript draws no line', () => {
    expect(lineBoxOf(document.createElement('div'))).toBeNull();
  });
});
