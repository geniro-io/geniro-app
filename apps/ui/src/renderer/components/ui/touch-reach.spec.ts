import { describe, expect, it } from 'vitest';

import {
  PHONE_TOUCH_REACH_ABOVE_CLASS,
  PHONE_TOUCH_REACH_CLASS,
  TOUCH_REACH_CLASS,
} from './touch-reach';

describe('the phone press-target helpers', () => {
  it('lays a 40px invisible box under the control, centred, and only below sm', () => {
    const classes = PHONE_TOUCH_REACH_CLASS.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining([
        'relative',
        'max-sm:after:absolute',
        'max-sm:after:top-1/2',
        'max-sm:after:left-1/2',
        'max-sm:after:-translate-1/2',
        'max-sm:after:h-touch',
        'max-sm:after:min-w-touch',
      ]),
    );
    for (const name of classes.filter((c) => c !== 'relative')) {
      expect(name.startsWith('max-sm:after:'), name).toBe(true);
    }
  });

  it('gives a small mark at the foot of a scrolling box a whole target, grown leftwards', () => {
    const classes = PHONE_TOUCH_REACH_ABOVE_CLASS.split(' ');

    expect(classes).toEqual(
      expect.arrayContaining([
        'max-sm:after:right-[-6px]',
        'max-sm:after:h-touch',
        'max-sm:after:min-w-touch',
      ]),
    );
    expect(classes.filter((name) => /left-|translate/.test(name))).toEqual([]);
  });

  it('keeps the touch-screen helper on pointer-coarse, never on a width', () => {
    expect(TOUCH_REACH_CLASS).toContain('pointer-coarse:after:absolute');
    expect(TOUCH_REACH_CLASS).not.toContain('max-sm:');
  });
});
