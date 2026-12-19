import { describe, expect, it } from 'vitest';

import {
  PHONE_TEXT_REACH_CLASS,
  PHONE_TOUCH_REACH_CLASS,
  PHONE_TOUCH_REACH_LIST_CLASS,
  PHONE_TOUCH_REACH_ROW_CLASS,
  PHONE_TOUCH_REACH_TALL_CLASS,
  PHONE_TOUCH_REACH_TIGHT_CLASS,
  PHONE_TOUCH_ROW_CLASS,
  PHONE_TOUCH_TILE_CLASS,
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

  it('lays the tight box 40px tall and only 6px wider than the icon either side, below sm', () => {
    const classes = PHONE_TOUCH_REACH_TIGHT_CLASS.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining([
        'relative',
        'max-sm:after:absolute',
        'max-sm:after:h-touch',
        'max-sm:after:w-[calc(100%+12px)]',
        'max-sm:after:-translate-1/2',
      ]),
    );
    expect(classes).not.toContain('max-sm:after:min-w-touch');
    for (const name of classes.filter((c) => c !== 'relative')) {
      expect(name.startsWith('max-sm:after:'), name).toBe(true);
    }
  });

  it('lays the tall box 40px tall and exactly as wide as the control, below sm', () => {
    const classes = PHONE_TOUCH_REACH_TALL_CLASS.split(' ');
    expect(classes).toEqual(
      expect.arrayContaining([
        'relative',
        'max-sm:after:absolute',
        'max-sm:after:h-touch',
        'max-sm:after:w-full',
        'max-sm:after:-translate-1/2',
      ]),
    );
    expect(classes).not.toContain('max-sm:after:min-w-touch');
    for (const name of classes.filter((c) => c !== 'relative')) {
      expect(name.startsWith('max-sm:after:'), name).toBe(true);
    }
  });

  it('grows a tile, a row, a scrolling row and a scrolling list only below sm, the tile drawing its focus ring inside it', () => {
    expect(PHONE_TOUCH_TILE_CLASS.split(' ')).toEqual([
      'max-sm:size-touch',
      'max-sm:focus-visible:outline-offset-[-2px]',
    ]);
    expect(PHONE_TOUCH_ROW_CLASS).toBe('max-sm:min-h-touch');
    expect(PHONE_TOUCH_REACH_ROW_CLASS.split(' ')).toEqual([
      'max-sm:-my-[6px]',
      'max-sm:py-[6px]',
    ]);
    expect(PHONE_TOUCH_REACH_LIST_CLASS.split(' ')).toEqual([
      'max-sm:-m-[12px]',
      'max-sm:p-[12px]',
    ]);
  });

  it('changes nothing at sm and above: every class of the text helper is below sm', () => {
    for (const name of PHONE_TEXT_REACH_CLASS.split(' ')) {
      expect(name.startsWith('max-sm:'), name).toBe(true);
    }
  });

  it('keeps the touch-screen helper on pointer-coarse, never on a width', () => {
    expect(TOUCH_REACH_CLASS).toContain('pointer-coarse:after:absolute');
    expect(TOUCH_REACH_CLASS).not.toContain('max-sm:');
  });
});
