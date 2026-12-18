/**
 * A panel's natural box, measured with its height cap lifted. Lifting it lets an
 * inner scroller grow to its content, which drops the scroll offset, so every
 * offset is put back.
 */
export function uncappedRect(panel: HTMLElement): DOMRect {
  const scrolled = [panel, ...panel.querySelectorAll<HTMLElement>('*')]
    .filter((el) => el.scrollHeight > el.clientHeight)
    .map((el) => [el, el.scrollTop] as const);
  const cap = panel.style.maxHeight;
  panel.style.maxHeight = '';
  const rect = panel.getBoundingClientRect();
  panel.style.maxHeight = cap;
  for (const [el, top] of scrolled) {
    el.scrollTop = top;
  }
  return rect;
}

/**
 * The lowest line a floating panel may reach: the window's bottom edge, or the
 * top of the phone's tab bar while it stands, so a tall menu ends above the bar
 * the way a dialog and a sheet do.
 */
export function panelFloor(): number {
  const bar = document.querySelector('[data-slot="bottom-tab-bar"]');
  const rect = bar?.getBoundingClientRect();
  return rect !== undefined && rect.height > 0
    ? Math.min(window.innerHeight, rect.top)
    : window.innerHeight;
}

/**
 * Runs `measure` when a panel's trigger may have moved: the window resized, or
 * something outside the panel scrolled. Answers the stop.
 */
export function followTrigger(
  panel: () => HTMLElement | null,
  measure: () => void,
): () => void {
  const onScroll = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Node && panel()?.contains(target))) {
      measure();
    }
  };
  window.addEventListener('resize', measure);
  document.addEventListener('scroll', onScroll, true);
  return () => {
    window.removeEventListener('resize', measure);
    document.removeEventListener('scroll', onScroll, true);
  };
}
