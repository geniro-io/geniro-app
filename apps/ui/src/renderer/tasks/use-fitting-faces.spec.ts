import { describe, expect, it } from 'vitest';

import { facesThatFit } from './use-fitting-faces';

const FACE = 20;
const STEP = 14.375;
/** The width a stack of this many circles takes, the +N among them. */
const stack = (circles: number): number => FACE + (circles - 1) * STEP;

describe('how many faces a card footer shows', () => {
  it('stops at three however much room there is', () => {
    expect(facesThatFit(500, FACE, STEP, 5)).toBe(3);
  });

  it('counts the +N circle beside the faces it shows', () => {
    expect(facesThatFit(stack(4), FACE, STEP, 5)).toBe(3);
    expect(facesThatFit(stack(4) - 0.5, FACE, STEP, 5)).toBe(2);
    expect(facesThatFit(stack(3) - 0.5, FACE, STEP, 5)).toBe(1);
  });

  it('takes no +N circle when every member is shown', () => {
    expect(facesThatFit(stack(3), FACE, STEP, 3)).toBe(3);
    expect(facesThatFit(stack(2), FACE, STEP, 2)).toBe(2);
  });

  it('keeps both faces of a pair that does not fit, since a +1 takes the same room', () => {
    expect(facesThatFit(0, FACE, STEP, 2)).toBe(2);
  });

  it('keeps one face when nothing fits', () => {
    expect(facesThatFit(0, FACE, STEP, 5)).toBe(1);
  });
});
