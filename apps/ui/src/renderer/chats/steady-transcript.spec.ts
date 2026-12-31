import { describe, expect, it } from 'vitest';

import { shiftUnderReader } from './steady-transcript';

const row = (inside: unknown = null): Element =>
  ({ contains: (node: unknown) => node === inside }) as unknown as Element;
const button = {} as Element;
const A = row();
const B = row(button);
const C = row();
const block = (height: number, tops: [Element, number][]) => ({
  height,
  rows: tops.map(([at, top]) => ({ row: at, top })),
});
const three = block(300, [
  [A, 0],
  [B, 100],
  [C, 200],
]);
const firstGrew = block(337, [
  [A, 0],
  [B, 137],
  [C, 237],
]);
const secondGrew = block(337, [
  [A, 0],
  [B, 100],
  [C, 237],
]);

describe('shiftUnderReader', () => {
  it.each([
    ['a block wholly above the view', 400, 37],
    ['a row above the first one in sight', 90, 37],
    ['a block that begins in sight', -10, 0],
  ])('answers for %s that grew by 37px', (_, viewTop, shift) => {
    expect(shiftUnderReader(three, firstGrew, viewTop)).toBe(shift);
  });

  it('leaves the reader where they are when a row below the first one in sight grew', () => {
    expect(shiftUnderReader(three, secondGrew, 90)).toBe(0);
  });

  it('keeps the row just pressed where it stood, though it began above the view', () => {
    expect(shiftUnderReader(three, secondGrew, 110)).toBe(37);
    expect(shiftUnderReader(three, secondGrew, 110, button)).toBe(0);
  });

  it('answers with the whole block once it was drawn above the reader', () => {
    expect(shiftUnderReader(block(0, []), three, 50)).toBe(300);
  });
});
