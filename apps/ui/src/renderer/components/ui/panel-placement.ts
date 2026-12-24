import { takesTyping } from '../use-soft-keyboard-open';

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
  const bar = document.querySelector(
    '[data-slot="bottom-tab-bar"]:not([data-held])',
  );
  const rect = bar?.getBoundingClientRect();
  return rect !== undefined && rect.height > 0
    ? Math.min(window.innerHeight, rect.top)
    : window.innerHeight;
}

export interface TypingWindow {
  top: number;
  bottom: number;
  /** What turns a `getBoundingClientRect` offset into a fixed one. */
  shift: number;
}

/**
 * What the on-screen keyboard leaves of the window while a field is typed in,
 * in the offsets `position: fixed` takes; null when nothing is typed in. iOS
 * pans the page under a full window, and there a rect counts from the top of
 * what is seen while a fixed box still counts from the window's own. A panel is
 * placed in them by its `top`: iOS moves what a fixed `bottom` counts from some
 * frames after it reports a window the keyboard has cut.
 */
export function typingWindow(): TypingWindow | null {
  const viewport = window.visualViewport;
  if (!viewport || !takesTyping(document.activeElement)) {
    return null;
  }
  return {
    top: viewport.offsetTop,
    bottom: viewport.offsetTop + viewport.height,
    shift: window.scrollY + viewport.offsetTop - viewport.pageTop,
  };
}

function placeOf(element: HTMLElement | null | undefined): string {
  if (!element) {
    return '';
  }
  const rect = element.getBoundingClientRect();
  return `${rect.left} ${rect.top} ${rect.width} ${rect.height}`;
}

/** The transitions moving the boxes around `element`; a looping animation is none, since it never lands. */
function glidesAround(element: HTMLElement | null | undefined): Animation[] {
  const glides: Animation[] = [];
  for (let box = element; box; box = box.parentElement) {
    for (const animation of box.getAnimations?.() ?? []) {
      if (
        'transitionProperty' in animation &&
        animation.transitionProperty === 'transform'
      ) {
        glides.push(animation);
      }
    }
  }
  return glides;
}

/**
 * Runs `measure` when a panel's trigger may have moved: the window resized,
 * something outside the panel scrolled, a box around the trigger changed size
 * and moved it (as a column that mounts after a resize does), or the panel the
 * trigger stands in was moved. A box that glides to its new place is measured
 * once it lands. Answers the stop.
 */
export function followTrigger(
  panel: () => HTMLElement | null,
  measure: () => void,
  trigger: () => HTMLElement | null | undefined,
): () => void {
  let placed = placeOf(trigger());
  const follow = (): void => {
    measure();
    placed = placeOf(trigger());
  };
  const onScroll = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Node && panel()?.contains(target))) {
      follow();
    }
  };
  window.addEventListener('resize', follow);
  document.addEventListener('scroll', onScroll, true);
  let stopped = false;
  const followIfMoved = (): void => {
    if (stopped || placeOf(trigger()) === placed) {
      return;
    }
    const glides = glidesAround(trigger());
    if (glides.length === 0) {
      follow();
    } else {
      void Promise.allSettled(glides.map((glide) => glide.finished)).then(
        followIfMoved,
      );
    }
  };
  const boxes =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(followIfMoved)
      : null;
  // A floating panel moves by its inline style, which changes no box's size.
  const restyled = new MutationObserver(followIfMoved);
  for (let box = trigger(); box; box = box.parentElement) {
    boxes?.observe(box);
    restyled.observe(box, { attributes: true, attributeFilter: ['style'] });
  }
  return () => {
    stopped = true;
    window.removeEventListener('resize', follow);
    document.removeEventListener('scroll', onScroll, true);
    boxes?.disconnect();
    restyled.disconnect();
  };
}
