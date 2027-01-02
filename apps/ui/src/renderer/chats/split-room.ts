import { INSPECTOR_COLUMN_PX } from './screen/chats-shared';

/** The least width of a half. */
export const HALF_MIN_PX = 440;

/** What a lone chat keeps when the browser stands beside it. */
export const LONE_CHAT_MIN_PX = 280;

/** The narrowest the docked browser gets. */
export const BROWSER_MIN_PX = 320;

export interface SplitRoomInput {
  /** The Chats page, all its columns together; 0 until it is measured. */
  width: number;
  listWidth: number;
  /** The user put the list away. */
  listHiddenByUser: boolean;
  /** The user brought the list back since the pair was opened: it stays. */
  listPinned: boolean;
  details: boolean;
  /** The width the user gave the browser, or null while it is closed. */
  browser: number | null;
  /** The share of the left half. */
  share: number;
}

export interface SplitRoom {
  listShown: boolean;
  /** Both halves are on screen; otherwise the active one alone. */
  both: boolean;
  /** Two side columns leave no room for two halves: the older one is to close. */
  closeOlderColumn: boolean;
  /** The room of the halves and the browser together, null while unmeasured. */
  area: number | null;
  /** What of {@link area} the halves keep from the browser. */
  reserve: number;
  /** The width of the left half while both show, null while unmeasured. */
  left: number | null;
  right: number | null;
}

/** The left half's width in `room`, neither half under its least. */
export function leftHalfOf(room: number, share: number): number {
  return Math.min(
    room - HALF_MIN_PX,
    Math.max(HALF_MIN_PX, Math.round(room * share)),
  );
}

/**
 * Who gives way while two chats are open: the list, then the browser down to
 * its least, then the older of two side columns, then the inactive half. A list
 * folded for room stays folded while a half is hidden.
 */
export function splitRoomOf({
  width,
  listWidth,
  listHiddenByUser,
  listPinned,
  details,
  browser,
  share,
}: SplitRoomInput): SplitRoom {
  const halves = 2 * HALF_MIN_PX;
  if (width === 0) {
    return {
      listShown: !listHiddenByUser,
      both: true,
      closeOlderColumn: false,
      area: null,
      reserve: halves,
      left: null,
      right: null,
    };
  }
  const columns = details ? INSPECTOR_COLUMN_PX : 0;
  const listShown =
    !listHiddenByUser &&
    (listPinned || width - listWidth - columns - (browser ?? 0) >= halves);
  const area = width - columns - (listShown ? listWidth : 0);
  const both = area - (browser === null ? 0 : BROWSER_MIN_PX) >= halves;
  const browserTakes =
    browser === null
      ? 0
      : Math.min(browser, Math.max(BROWSER_MIN_PX, area - halves));
  const left = both ? leftHalfOf(area - browserTakes, share) : null;
  return {
    listShown,
    both,
    closeOlderColumn: !both && details && browser !== null,
    area,
    reserve: both ? halves : LONE_CHAT_MIN_PX,
    left,
    right: left === null ? null : area - browserTakes - left,
  };
}
