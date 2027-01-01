/**
 * A control of a working-agents or working-threads panel under the pointer:
 * the menu's row tint, since `muted` is one shade off this popover surface in
 * the dark theme.
 */
export const CONTROL_HOVER =
  'transition-colors duration-150 ease-out hover:bg-accent motion-reduce:transition-none';

/** A press that lands on a control of its own inside an openable row. */
export function pressedOwnControl(event: React.MouseEvent): boolean {
  const control =
    event.target instanceof Element ? event.target.closest('button, a') : null;
  return control !== null && control !== event.currentTarget;
}
