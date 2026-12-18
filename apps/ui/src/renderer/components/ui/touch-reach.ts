/** On a touch screen an invisible box stretches a short control's press target past 44px. */
export const TOUCH_REACH_CLASS =
  'relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-[10px]';

/** On a phone an invisible 40px box stretches a short control's press target, so the control and the line around it keep their size. */
export const PHONE_TOUCH_REACH_CLASS =
  'relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-full max-sm:after:min-w-touch max-sm:after:-translate-1/2';

/** The same box for an icon with press targets a few pixels away on either side (a toggle's label, a button): 40px tall and the icon plus 6px each side wide, so it takes nothing off a neighbour that stands 6px off. */
export const PHONE_TOUCH_REACH_TIGHT_CLASS =
  'relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-[calc(100%+12px)] max-sm:after:-translate-1/2';

/** The same box as wide as the control and no wider: for a control with another press target standing 4px or less off, where the first box's 40px width would take that neighbour's edge. */
export const PHONE_TOUCH_REACH_TALL_CLASS =
  'relative max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-full max-sm:after:-translate-1/2';

/** The first box for a control that is already placed (`absolute`, `fixed`): it needs no `relative`, which would take its placement away. */
export const PHONE_TOUCH_REACH_PLACED_CLASS =
  'max-sm:after:absolute max-sm:after:top-1/2 max-sm:after:left-1/2 max-sm:after:h-touch max-sm:after:w-full max-sm:after:min-w-touch max-sm:after:-translate-1/2';

/** On a phone a press inside a sentence reaches 40px by padding that a negative margin takes back, so the line keeps its height and a press standing after it still lies above it. */
export const PHONE_TEXT_REACH_CLASS =
  'max-sm:-mx-[2px] max-sm:-mt-[14px] max-sm:-mb-[11px] max-sm:px-[2px] max-sm:pt-[14px] max-sm:pb-[11px]';
