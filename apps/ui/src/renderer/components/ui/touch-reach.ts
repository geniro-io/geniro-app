/** On a touch screen an invisible box stretches a short control's press target past 44px. */
export const TOUCH_REACH_CLASS =
  'relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-[10px]';

/** On a phone an invisible 44px box stretches a short control's press target, so the control and the line around it keep their size. */
export const PHONE_TOUCH_REACH_CLASS =
  'relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-full max-sm:after:min-w-touch max-sm:after:-translate-1/2';

/** On a phone a control filling a row whose neighbours are presses of their own, such as a diff line's +: the box is 44px wide, grows back over the row's start and never leaves the control's height or passes its end. */
export const PHONE_TOUCH_REACH_LINE_CLASS =
  'relative max-sm:after:absolute max-sm:after:inset-y-0 max-sm:after:right-0 max-sm:after:w-touch';

/** From `sm` up an invisible 24px box stretches a 16px control's press target, so the drawn control keeps its size. */
export const DESKTOP_REACH_CLASS =
  'relative sm:after:absolute sm:after:inset-x-0 sm:after:-inset-y-[4px]';

/** The same box for an icon with press targets a few pixels away on either side (a toggle's label, a button): 44px tall and the icon plus 6px each side wide, so it takes nothing off a neighbour that stands 6px off. */
export const PHONE_TOUCH_REACH_TIGHT_CLASS =
  'relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-[calc(100%+12px)] max-sm:after:-translate-1/2';

/** The box standing mostly above the icon, 8px past it below and 6px past its right edge: for one at the foot of a box that scrolls, under words that are no press. */
export const PHONE_TOUCH_REACH_ABOVE_CLASS =
  'relative max-sm:after:absolute max-sm:after:right-[-6px] max-sm:after:bottom-[-8px] max-sm:after:h-touch max-sm:after:w-[calc(100%+12px)] max-sm:after:min-w-touch';

/** The same 44px box standing mostly before the icon: 6px past it, where the next press begins, and the rest over the 24px its row leaves free before it. */
export const PHONE_TOUCH_REACH_BEFORE_CLASS =
  'relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:right-[-6px] max-sm:after:size-touch max-sm:after:-translate-y-1/2';

/** On a touch screen an icon after plain words reaches 44px over those words, and only 6px past itself: for one whose words are no press of their own. */
export const TOUCH_REACH_OVER_WORDS_CLASS =
  'relative pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:right-[-6px] pointer-coarse:after:size-touch pointer-coarse:after:-translate-y-1/2';

/** The same box the other way, for an icon whose words are a press (a switch's label) and that has free room after it. */
export const TOUCH_REACH_PAST_CLASS =
  'relative pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-[-6px] pointer-coarse:after:size-touch pointer-coarse:after:-translate-y-1/2';

/** On a touch screen one option of a segmented control is at least 44px wide and reaches 10px above and below itself, into the padding its scrolling row carries for it. */
export const TOUCH_REACH_SEGMENT_CLASS =
  'relative pointer-coarse:min-w-touch pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-[10px]';

/** The same box as wide as the control and no wider: for a control with another press target standing 4px or less off, where the first box's 44px width would take that neighbour's edge. */
export const PHONE_TOUCH_REACH_TALL_CLASS =
  'relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-full max-sm:after:-translate-1/2';

/** The same box standing on the control's bottom edge and growing up only: for one in the head of a card, with a press of its own right under it. */
export const PHONE_TOUCH_REACH_UP_CLASS =
  'relative max-sm:after:absolute max-sm:after:bottom-0 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-full max-sm:after:-translate-x-1/2';

/** On a touch screen the ✕ 3px inside the top right corner of a small tile presses 44px, 15px of it past the corner, so the centre of a tile of 60px or more is still the tile's own press. Tiles then stand 16px apart (`pointer-coarse:gap-[16px]`). */
export const TOUCH_REACH_CORNER_CLASS =
  'pointer-coarse:after:absolute pointer-coarse:after:-top-[18px] pointer-coarse:after:-right-[18px] pointer-coarse:after:size-touch';

/** On a phone a cluster of 28px icon presses stands 44px apart: the gap grows to 16px and each press's invisible box is at least 44px wide, so neighbouring boxes meet and neither takes the other's press. A press that is not a direct button of the cluster wears `PHONE_TOUCH_REACH_CLASS` itself. */
export const PHONE_TOUCH_CLUSTER_CLASS =
  'max-sm:gap-[16px] max-sm:[&>button]:after:min-w-touch';

/** The cluster as a wrapper that is not there from `sm` up (`display: contents`), for presses that stand in a row of someone else's gap on a desktop. */
export const PHONE_TOUCH_CLUSTER_WRAP_CLASS = `sm:contents max-sm:flex max-sm:items-center ${PHONE_TOUCH_CLUSTER_CLASS}`;

/** On a phone a header or toolbar action is a 44px tile: the glyph keeps its size and the tile grows round it, and its focus ring is drawn inside it, since a tile fills the header's height and a ring outside it is cut by the page. */
export const PHONE_TOUCH_TILE_CLASS =
  'max-sm:size-touch max-sm:focus-visible:outline-offset-[-2px]';

/** A header's row of actions: on a phone each icon button in it is a 44px tile and each worded one 44px tall and at least 44px wide, every one with its focus ring inside it. */
export const PHONE_TOUCH_BAR_CLASS =
  'max-sm:[&_[data-slot=button][data-size=icon]]:size-touch max-sm:[&_[data-slot=button][data-size=default]]:h-touch max-sm:[&_[data-slot=button][data-size=default]]:min-w-touch max-sm:[&_[data-slot=button][data-size=sm]]:h-touch max-sm:[&_[data-slot=button][data-size=sm]]:min-w-touch max-sm:[&_[data-slot=button]:focus-visible]:outline-offset-[-2px]';

/** On a stacked phone header's second line, 19px tall, a button (the save state's Retry) is 24px and takes no height, so it stays clear of the hairline under the line; its 44px press stands on its bottom edge and grows up over the title, since nothing is left below. The line and the wrappers in it clip sideways only. */
export const PHONE_TOUCH_SUBLINE_CLASS =
  'max-sm:[&_[data-slot=button]]:-my-[2.5px] max-sm:[&_[data-slot=button]]:h-[24px] max-sm:[&_[data-slot=button]]:px-[8px] max-sm:[&_[data-slot=button]]:text-[12px] max-sm:[&_[data-slot=button]]:after:top-auto max-sm:[&_[data-slot=button]]:after:bottom-0 max-sm:[&_[data-slot=button]]:after:translate-y-0';

/** On a phone a full-width row (a list's section header, its fold) is at least 44px tall, its content centred as before. */
export const PHONE_TOUCH_ROW_CLASS = 'max-sm:min-h-touch';

/** A row that scrolls sideways clips whatever stands past its box, so on a phone it pads 8px above and below, which a negative margin takes back: a 28px chip's 44px press box then fits inside it. */
export const PHONE_TOUCH_REACH_ROW_CLASS = 'max-sm:-my-[8px] max-sm:py-[8px]';

/** A list that scrolls clips its presses' boxes on every side, so on a phone it pads 14px round them, which a negative margin takes back. */
export const PHONE_TOUCH_REACH_LIST_CLASS = 'max-sm:-m-[14px] max-sm:p-[14px]';

/** From `sm` up the same press reaches 26px, 3px into the lines above and below, and the line keeps its height. */
export const DESKTOP_TEXT_REACH_CLASS = 'sm:-my-[3px] sm:py-[3px]';

/** On a phone a press inside a sentence reaches 44px by padding that a negative margin takes back, so the line keeps its height and a press standing after it still lies above it. */
export const PHONE_TEXT_REACH_CLASS =
  'max-sm:-mx-[2px] max-sm:-mt-[16px] max-sm:-mb-[13px] max-sm:px-[2px] max-sm:pt-[16px] max-sm:pb-[13px]';
