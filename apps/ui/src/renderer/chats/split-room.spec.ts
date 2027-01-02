import { describe, expect, it } from 'vitest';

import { leftHalfOf, splitRoomOf, type SplitRoomInput } from './split-room';

const MENU = 208;
const RAIL = 64;

const roomIn = (
  window: number,
  menu: number,
  over: Partial<SplitRoomInput> = {},
) =>
  splitRoomOf({
    width: window - menu,
    listWidth: 280,
    listHiddenByUser: false,
    listPinned: false,
    details: false,
    browser: null,
    share: 0.5,
    ...over,
  });

describe('splitRoomOf — who gives way while two chats are open', () => {
  it.each([
    ['1728 with Details', 1728, MENU, { details: true }, true, 456],
    ['1440', 1440, MENU, {}, true, 476],
    ['1440 with Details', 1440, MENU, { details: true }, false, 452],
    ['1440, the rail, browser 440', 1440, RAIL, { browser: 440 }, false, 468],
    ['1440, the rail, browser 320', 1440, RAIL, { browser: 320 }, false, 528],
    ['1440, browser kept at 440', 1440, MENU, { browser: 440 }, false, 440],
    ['1280', 1280, MENU, {}, false, 536],
    ['960', 960, RAIL, {}, false, 448],
  ])(
    '%s: two halves of the same width',
    (_, window, menu, over, list, half) => {
      expect(roomIn(window, menu, over)).toMatchObject({
        listShown: list,
        both: true,
        left: half,
        right: half,
        reserve: 880,
      });
    },
  );

  it('hides the inactive half at 1280 with Details, and keeps the folded list folded', () => {
    expect(roomIn(1280, MENU, { details: true })).toMatchObject({
      listShown: false,
      both: false,
      left: null,
      closeOlderColumn: false,
      reserve: 280,
    });
  });

  it('closes the older of two side columns before it hides a half', () => {
    expect(
      roomIn(1440, MENU, { details: true, browser: 440 }).closeOlderColumn,
    ).toBe(true);
    expect(roomIn(1920, RAIL, { details: true, browser: 440 })).toMatchObject({
      closeOlderColumn: false,
      both: true,
    });
  });

  it('keeps a list the user brought back and hides a half instead', () => {
    expect(roomIn(1280, MENU, { listPinned: true })).toMatchObject({
      listShown: true,
      both: false,
    });
  });

  it('counts the list at the width the user gave it', () => {
    expect(roomIn(1440, MENU, { listWidth: 360 }).listShown).toBe(false);
  });
});

describe('leftHalfOf', () => {
  it('leaves neither half under 440 px', () => {
    expect(leftHalfOf(1000, 0.9)).toBe(560);
    expect(leftHalfOf(1000, 0.1)).toBe(440);
    expect(leftHalfOf(1000, 0.52)).toBe(520);
  });
});
