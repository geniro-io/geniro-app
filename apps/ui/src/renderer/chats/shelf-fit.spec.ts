import { describe, expect, it } from 'vitest';

import { fitShelf } from './shelf-fit';

describe('fitShelf', () => {
  it('shows every item when the whole row fits, the gap between the groups included', () => {
    expect(
      fitShelf({
        content: [100, 80],
        status: [40, 40],
        available: 300,
        gap: 6,
        more: 60,
      }),
    ).toEqual({
      contentShown: [true, true],
      statusShown: [true, true],
      squeezed: false,
    });
  });

  it('keeps the content chips from the left, then the status counters from the right end', () => {
    // 100 + 80 + 50 + 40 + 40 + 4 gaps = 334, over 300 - 6.
    expect(
      fitShelf({
        content: [100, 80, 50],
        status: [40, 40],
        available: 300,
        gap: 6,
        more: 50,
      }),
    ).toEqual({
      // more 50 + 100 + 80 + 2 gaps = 242; the third chip would need 298.
      contentShown: [true, true, false],
      // The room the third chip could not use still takes the rightmost counter: 288.
      statusShown: [false, true],
      squeezed: false,
    });
  });

  it('shows no content chip after one that had no room, even a narrower one', () => {
    expect(
      fitShelf({
        content: [100, 200, 20],
        status: [],
        available: 300,
        gap: 6,
        more: 50,
      }).contentShown,
    ).toEqual([true, false, false]);
  });

  it('reserves room for the "N more" chip once anything is hidden', () => {
    const fit = fitShelf({
      content: [140, 140],
      status: [100],
      available: 300,
      gap: 6,
      more: 30,
    });
    // 30 + 6 + 140 + 6 + 140 = 322 is over 294; without the 30 the pair would fit at 292.
    expect(fit.contentShown).toEqual([true, false]);
  });

  it('never leaves the row empty: a first chip wider than the row is shown alone and may give way', () => {
    expect(
      fitShelf({
        content: [400, 50],
        status: [40],
        available: 300,
        gap: 6,
        more: 50,
      }),
    ).toEqual({
      contentShown: [true, false],
      statusShown: [false],
      squeezed: true,
    });
  });

  it('shows a kept counter first, whatever the content chips would take, and fills the rest around it', () => {
    // more 50 + kept 40 + gap = 96; then 100 + 80 with their gaps reaches 288,
    // so the third chip and the other counter have no room left.
    expect(
      fitShelf({
        content: [100, 80, 50],
        status: [40, 40],
        statusKept: [false, true],
        available: 300,
        gap: 6,
        more: 50,
      }),
    ).toEqual({
      contentShown: [true, true, false],
      statusShown: [false, true],
      squeezed: false,
    });
    expect(
      fitShelf({
        content: [150, 100, 60],
        status: [60, 40],
        statusKept: [false, true],
        available: 300,
        gap: 6,
        more: 50,
      }).statusShown,
    ).toEqual([false, true]);
  });
});
