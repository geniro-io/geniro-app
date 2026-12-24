import { describe, expect, it } from 'vitest';

import { eventLoopSlicer, mapInSlices } from './event-loop-slices';

/** Whether a turn of the event loop passed while `step` ran. */
async function gaveATurn(step: () => Promise<void>): Promise<boolean> {
  let turned = false;
  setImmediate(() => {
    turned = true;
  });
  await step();
  return turned;
}

describe('eventLoopSlicer', () => {
  it('keeps the loop while the chain is inside its slice', async () => {
    let clock = 0;
    const slice = eventLoopSlicer(50, () => clock);
    clock = 49;

    expect(await gaveATurn(slice)).toBe(false);
  });

  it('gives a turn once the chain has held the loop for a slice, then counts the next slice from there', async () => {
    let clock = 0;
    const slice = eventLoopSlicer(50, () => clock);
    clock = 50;

    expect(await gaveATurn(slice)).toBe(true);

    clock = 99;
    expect(await gaveATurn(slice)).toBe(false);
    clock = 100;
    expect(await gaveATurn(slice)).toBe(true);
  });
});

describe('a yield', () => {
  it('lasts long enough for a request that takes several turns to be answered', async () => {
    let clock = 0;
    const slice = eventLoopSlicer(50, () => clock);
    clock = 50;
    let answered = false;
    setImmediate(() => {
      setImmediate(() => {
        setImmediate(() => {
          answered = true;
        });
      });
    });

    await slice();

    expect(answered).toBe(true);
  });
});

describe('mapInSlices', () => {
  it('maps every item in order, giving the loop turns while it does', async () => {
    let mapped: number[] = [];
    const turned = await gaveATurn(async () => {
      mapped = await mapInSlices([1, 2, 3], (n) => n * 2, 0);
    });

    expect(mapped).toEqual([2, 4, 6]);
    expect(turned).toBe(true);
  });
});
