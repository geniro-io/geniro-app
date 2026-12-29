import { useEffect, useRef, useState } from 'react';

import { useLatestCallback } from './use-latest-callback';

/** A press that moves less than this is still a press. */
const DRAG_STARTS_AT_PX = 4;

/** The click a browser sends as a drag ends over the item it began on. */
function swallow(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}

/** Whether an item stands before the pointer, in reading order: on a line above it, or left of it on its own line. */
function isBefore(
  box: DOMRect,
  x: number,
  y: number,
  inRows: boolean,
): boolean {
  if (inRows) {
    return box.top + box.height / 2 < y;
  }
  return box.bottom < y || (box.top <= y && box.left + box.width / 2 < x);
}

/**
 * Dragging the items of a list into another order with a pointer. Each item
 * carries `data-drag-id`; `onMove` runs as the item passes another, with the
 * place it now takes. Without a pointer the order is changed another way, so a
 * list that takes this also offers Move up and Move down.
 */
export function useDragOrder({
  list,
  inRows = false,
  onMove,
}: {
  list: React.RefObject<HTMLElement | null>;
  /** One item to a line, so only the height counts. */
  inRows?: boolean;
  onMove: (id: string, to: number) => void;
}): {
  draggingId: string | null;
  start: (id: string, event: React.PointerEvent) => void;
} {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const end = useRef<(() => void) | null>(null);
  const move = useLatestCallback(onMove, []);
  useEffect(() => () => end.current?.(), []);
  const start = (id: string, event: React.PointerEvent): void => {
    if (event.button !== 0) {
      return;
    }
    end.current?.();
    const from = { x: event.clientX, y: event.clientY };
    let dragged = false;
    let at: number | null = null;
    const follow = (moved: PointerEvent): void => {
      if (!dragged) {
        if (
          Math.hypot(moved.clientX - from.x, moved.clientY - from.y) <
          DRAG_STARTS_AT_PX
        ) {
          return;
        }
        dragged = true;
        document.body.style.userSelect = 'none';
        setDraggingId(id);
      }
      const to = [
        ...(list.current?.querySelectorAll<HTMLElement>('[data-drag-id]') ??
          []),
      ].filter(
        (item) =>
          item.dataset.dragId !== id &&
          isBefore(
            item.getBoundingClientRect(),
            moved.clientX,
            moved.clientY,
            inRows,
          ),
      ).length;
      if (to !== at) {
        at = to;
        move(id, to);
      }
    };
    const stop = (): void => {
      setDraggingId(null);
      if (dragged) {
        document.body.style.userSelect = '';
        window.addEventListener('click', swallow, { capture: true });
        setTimeout(() => {
          window.removeEventListener('click', swallow, { capture: true });
        }, 0);
      }
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      end.current = null;
    };
    window.addEventListener('pointermove', follow);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    end.current = stop;
  };
  return { draggingId, start };
}
