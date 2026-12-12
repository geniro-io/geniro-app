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
