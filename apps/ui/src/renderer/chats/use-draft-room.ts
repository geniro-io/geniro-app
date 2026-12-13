import { type RefObject, useEffect } from 'react';

/** What a pinned card keeps in a short chat: its header rows, a line of the question and its answer buttons. */
const PINNED_CARD_ROOM_PX = 200;

const DRAFT_ROOM = '--draft-room';

const heightOf = (element: Element): number =>
  element.getBoundingClientRect().height;

/**
 * Tells the composer's field how tall its draft may be while a card is pinned,
 * so that in a short chat the draft gives way and the card keeps its room.
 */
export function useDraftRoom(dockRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const dock = dockRef.current;
    const column = dock?.parentElement;
    const transcript = column?.querySelector<HTMLElement>(
      ':scope > [data-slot="transcript"]',
    );
    const composer = [...(column?.children ?? [])].find(
      (child) => child.querySelector('[data-slot="composer-field"]') !== null,
    );
    if (!dock || !column || !transcript || !composer) {
      return;
    }
    let draft: HTMLElement | null = null;
    const measure = (): void => {
      draft = composer.querySelector<HTMLElement>(
        '[data-slot="composer-field"]',
      );
      if (draft === null) {
        return;
      }
      const content = [...(dock.firstElementChild?.children ?? [])].reduce(
        (total, part) => total + part.scrollHeight,
        0,
      );
      const keeps = Math.min(PINNED_CARD_ROOM_PX, content);
      const overflow = Math.max(
        0,
        composer.getBoundingClientRect().bottom -
          column.getBoundingClientRect().bottom,
      );
      const spare =
        heightOf(transcript) -
        (Number.parseFloat(getComputedStyle(transcript).minHeight) || 0) +
        heightOf(dock) -
        keeps -
        overflow;
      draft.style.setProperty(
        DRAFT_ROOM,
        `${Math.floor(heightOf(draft) + spare)}px`,
      );
    };
    measure();
    let frame = 0;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
          });
    for (const element of [column, transcript, dock, composer]) {
      observer?.observe(element);
    }
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      draft?.style.removeProperty(DRAFT_ROOM);
    };
  }, [dockRef]);
}
