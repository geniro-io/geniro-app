import { type RefObject, useLayoutEffect } from 'react';

import { useNarrowViewport } from '../components/use-narrow-viewport';
import {
  takesTyping,
  useSoftKeyboardOpen,
} from '../components/use-soft-keyboard-open';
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

const answeringIn = (cards: HTMLElement): boolean =>
  cards.contains(document.activeElement) && takesTyping(document.activeElement);

// Layout sizes, never rects: a chat on the command center's graph is drawn scaled.
function fitDraft(dock: HTMLElement | null, phoneKeyboard: boolean): void {
  const chat = chatColumnOf(dock);
  const draft = chat === null ? null : draftIn(chat.composer);
  if (chat === null || draft === null) {
    return;
  }
  const { column, transcript, composer, panel, cards } = chat;
  composer.hidden = false;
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
  const free =
    column.clientHeight -
    (Number.parseFloat(getComputedStyle(transcript).minHeight) || 0) -
    (others - draft.offsetHeight);
  draft.style.setProperty(DRAFT_ROOM, `${free - Math.min(kept, uncut)}px`);
  // A window cut by the keyboard has no room for both the answer and the message box.
  composer.hidden =
    phoneKeyboard &&
    answeringIn(cards) &&
    free - draft.offsetHeight < Math.min(PINNED_CARD_ROOM_PX, uncut);
  if (asked?.region) {
    capRegion(asked.region);
  }
}

export function useDraftRoom(
  dockRef: RefObject<HTMLElement | null>,
  shown: string,
): void {
  const keyboard = useSoftKeyboardOpen();
  const phone = useNarrowViewport();
  const phoneKeyboard = keyboard && phone;
  useLayoutEffect(
    () => fitDraft(dockRef.current, phoneKeyboard),
    [dockRef, shown, phoneKeyboard],
  );

  useLayoutEffect(() => {
    const dock = dockRef.current;
    const chat = chatColumnOf(dock);
    if (dock === null || chat === null) {
      return;
    }
    const { column, transcript, composer, cards } = chat;
    let frame = 0;
    const refit = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fitDraft(dock, phoneKeyboard));
    };
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            // Only the outermost box may resize the others inside its own callback without a loop error.
            if (entries.some((entry) => entry.target === column)) {
              cancelAnimationFrame(frame);
              fitDraft(dock, phoneKeyboard);
            } else {
              refit();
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
    // From the message box to the card the keyboard stays up and nothing resizes.
    if (phoneKeyboard) {
      cards.addEventListener('focusin', refit);
    }
    return () => {
      cards.removeEventListener('focusin', refit);
      observer?.disconnect();
      cancelAnimationFrame(frame);
      composer.hidden = false;
      draftIn(composer)?.style.removeProperty(DRAFT_ROOM);
    };
  }, [dockRef, phoneKeyboard]);
}
