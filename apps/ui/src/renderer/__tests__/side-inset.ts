/** How many 12px side insets stand between a node and its block's edge. */
export function sideInsetsOf(node: Element): number {
  let count = 0;
  for (
    let element: Element | null = node;
    element !== null && element.getAttribute('data-role') !== 'block-shell';
    element = element.parentElement
  ) {
    if (element.classList.contains('px-[12px]')) {
      count += 1;
    }
  }
  return count;
}
