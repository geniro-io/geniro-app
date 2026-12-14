import { type RefObject, useLayoutEffect } from 'react';

import { capRegion, dockedQuestionRoom } from './question-context-room';

// The least room for the header rows, a line of the question and its answer
// buttons; a question standing lower in its card takes more, as measured.
const PINNED_CARD_ROOM_PX = 200;

const DRAFT_ROOM = '--draft-room';

interface ChatColumn {
  column: HTMLElement;
  transcript: HTMLElement;
  composer: HTMLElement;
  panel: HTMLElement;
  cards: HTMLElement;
}

const draftIn = (composer: HTMLElement): HTMLElement | null =>
  composer.querySelector<HTMLElement>('[data-slot="composer-field"]');

function chatColumnOf(dock: HTMLElement | null): ChatColumn | null {
  const column = dock?.parentElement;
  const transcript = column?.querySelector<HTMLElement>(
    ':scope > [data-slot="transcript"]',
  );
  const composer = column?.querySelector<HTMLElement>(
    ':scope > [data-slot="composer-dock"]',
  );
  const panel = dock?.querySelector<HTMLElement>(
    '[data-slot="pinned-request-panel"]',
  );
  const cards = panel?.querySelector<HTMLElement>(
    ':scope > [data-slot="pinned-request-cards"]',
  );
  return column && transcript && composer && panel && cards
    ? { column, transcript, composer, panel, cards }
    : null;
}

// Layout sizes, never rects: a chat on the command center's graph is drawn scaled.
function fitDraft(dock: HTMLElement | null): void {
  const chat = chatColumnOf(dock);
  const draft = chat === null ? null : draftIn(chat.composer);
  if (chat === null || draft === null) {
    return;
  }
  const { column, transcript, panel, cards } = chat;
  const uncut = panel.scrollHeight + cards.scrollHeight - cards.clientHeight;
  const others = [...column.children].reduce(
    (total, child) =>
      child instanceof HTMLElement && child !== transcript && child !== dock
        ? total + child.offsetHeight
        : total,
    0,
  );
  const asked = dockedQuestionRoom(cards);
  const kept = Math.max(
    PINNED_CARD_ROOM_PX,
    asked === null ? 0 : panel.offsetHeight - cards.offsetHeight + asked.height,
  );
  const room =
    column.clientHeight -
    (Number.parseFloat(getComputedStyle(transcript).minHeight) || 0) -
    Math.min(kept, uncut) -
    (others - draft.offsetHeight);
  draft.style.setProperty(DRAFT_ROOM, `${room}px`);
  if (asked?.region) {
    capRegion(asked.region);
  }
}

export function useDraftRoom(
  dockRef: RefObject<HTMLElement | null>,
  shown: string,
): void {
  useLayoutEffect(() => fitDraft(dockRef.current), [dockRef, shown]);

  useLayoutEffect(() => {
    const dock = dockRef.current;
    const chat = chatColumnOf(dock);
    if (dock === null || chat === null) {
      return;
    }
    const { column, transcript, composer, cards } = chat;
    let frame = 0;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            cancelAnimationFrame(frame);
            // Only the outermost box may resize the others inside its own callback without a loop error.
            if (entries.some((entry) => entry.target === column)) {
              fitDraft(dock);
            } else {
              frame = requestAnimationFrame(() => fitDraft(dock));
            }
          });
    for (const element of [
      column,
      transcript,
      dock,
      composer,
      ...cards.children,
    ]) {
      observer?.observe(element);
    }
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      draftIn(composer)?.style.removeProperty(DRAFT_ROOM);
    };
  }, [dockRef]);
}
