/**
 * Whether a class sets the element's text in capitals — its own, or the nearest
 * one above it, the way `text-transform` is inherited. jsdom computes none of
 * the stylesheet, so the classes are the only thing to read.
 */
export function inCapitals(element: Element): boolean {
  const setter = element.closest('.uppercase, .normal-case');
  return setter?.classList.contains('uppercase') ?? false;
}
