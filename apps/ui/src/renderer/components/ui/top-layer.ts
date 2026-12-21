/**
 * Undoes the browser's own popover box (centred, padded, `fit-content` high)
 * on a panel its own inline box places. WebKit sizes a `fit-content` flex
 * column whose list is `flex-1 min-h-0` to nothing, so the height is `auto`.
 */
export const TOP_LAYER_PANEL = 'inset-auto m-0 h-auto p-0 text-inherit';

/**
 * Shows a `popover="manual"` element in the browser's top layer, above every
 * stacking context on the page, unless it is there already. Where the platform
 * has no top layer it leaves the element where it stands.
 */
export function showInTopLayer(element: HTMLElement): void {
  if (
    typeof element.showPopover === 'function' &&
    !element.matches(':popover-open')
  ) {
    element.showPopover();
  }
}

/** {@link showInTopLayer}, moved over whatever entered the top layer after it. */
export function raiseInTopLayer(element: HTMLElement): void {
  if (typeof element.showPopover !== 'function') {
    return;
  }
  if (element.matches(':popover-open')) {
    element.hidePopover();
  }
  element.showPopover();
}
