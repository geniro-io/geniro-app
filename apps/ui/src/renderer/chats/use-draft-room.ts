import { type RefObject, useLayoutEffect, useRef } from 'react';

import { capRegion, dockedQuestionRoom } from './question-context-room';
import { FIELD_ROOM } from './use-keep-field-in-view';

// The least room for the header rows, a line of the question and its answer
// buttons; a question standing lower in its card takes more, as measured.
const PINNED_CARD_ROOM_PX = 200;

const DRAFT_ROOM = '--draft-room';
const END_SLACK_PX = 4;
/** What stands between the two parts of the dock (`pinned-requests.tsx`). */
const PARTS_GAP_PX = 8;

interface ChatColumn {
  column: HTMLElement;
  transcript: HTMLElement;
  composer: HTMLElement;
  /** The rows over the docked card: its chips and what asks for something now. */
  lines: HTMLElement | null;
  panel: HTMLElement;
  cards: HTMLElement;
}

const draftIn = (composer: HTMLElement): HTMLTextAreaElement | null =>
  composer.querySelector<HTMLTextAreaElement>('[data-slot="composer-field"]');

function chatColumnOf(dock: HTMLElement | null): ChatColumn | null {
  const column = dock?.parentElement;
  const transcript = column?.querySelector<HTMLElement>(
    ':scope > [data-slot="transcript"]',
  );
  const composer = column?.querySelector<HTMLElement>(
    ':scope > [data-slot="composer-dock"]',
  );
  const lines =
    column?.querySelector<HTMLElement>(
      ':scope > [data-slot="composer-lines"]',
    ) ?? null;
  const panel = dock?.querySelector<HTMLElement>(
    '[data-slot="pinned-request-panel"]',
  );
  const cards = panel?.querySelector<HTMLElement>(
    ':scope > [data-slot="pinned-request-cards"]',
  );
  return column && transcript && composer && panel && cards
    ? { column, transcript, composer, lines, panel, cards }
    : null;
}

// The end of what is being typed, where the caret is, which a card taking the draft's room must not cover.
export const holdsItsEnd = (draft: HTMLTextAreaElement): boolean =>
  draft.scrollHeight - draft.scrollTop - draft.clientHeight < END_SLACK_PX &&
  (draft.scrollTop > 0 ||
    (document.activeElement === draft &&
      draft.selectionEnd === draft.value.length));

// Judged by a squeezed answer, the room given changes the squeeze and the two fields trade heights forever.
function atOwnHeight<T>(cards: HTMLElement, measure: () => T): T {
  const squeezed = [...cards.querySelectorAll('textarea')]
    .map((field) => ({
      field,
      room: field.style.getPropertyValue(FIELD_ROOM),
      typed: field.scrollTop,
    }))
    .filter(({ room }) => room !== '');
  squeezed.forEach(({ field }) => field.style.removeProperty(FIELD_ROOM));
  const measured = measure();
  squeezed.forEach(({ field, room, typed }) => {
    field.style.setProperty(FIELD_ROOM, room);
    field.scrollTop = typed;
  });
  return measured;
}

// Layout sizes, never rects: a chat on the command center's graph is drawn scaled.
function fitDraft(dock: HTMLElement | null, answering: boolean): void {
  const chat = chatColumnOf(dock);
  const draft = chat === null ? null : draftIn(chat.composer);
  if (chat === null || draft === null) {
    return;
  }
  const { column, transcript, composer, lines, panel, cards } = chat;
  composer.hidden = answering;
  if (lines !== null) {
    lines.hidden = answering;
  }
  const others = [...column.children].reduce(
    (total, child) =>
      child instanceof HTMLElement && child !== transcript && child !== dock
        ? total + child.offsetHeight
        : total,
    0,
  );
  const beside = [
    ...(dock?.querySelectorAll<HTMLElement>(
      ':scope > [data-slot="pinned-request-aside"]',
    ) ?? []),
  ].reduce((total, line) => total + line.offsetHeight + PARTS_GAP_PX, 0);
  const { uncut, kept, region } = atOwnHeight(cards, () => {
    const asked = dockedQuestionRoom(cards);
    return {
      uncut: panel.scrollHeight + cards.scrollHeight - cards.clientHeight,
      kept: Math.max(
        PINNED_CARD_ROOM_PX,
        asked === null
          ? 0
          : panel.offsetHeight - cards.offsetHeight + asked.height,
      ),
      region: asked?.region,
    };
  });
  const free =
    column.clientHeight -
    (Number.parseFloat(getComputedStyle(transcript).minHeight) || 0) -
    (others + beside - draft.offsetHeight);
  const endHeld = holdsItsEnd(draft);
  draft.style.setProperty(DRAFT_ROOM, `${free - Math.min(kept, uncut)}px`);
  if (endHeld) {
    draft.scrollTop = draft.scrollHeight;
  }
  if (region) {
    capRegion(region);
  }
}

export function useDraftRoom(
  dockRef: RefObject<HTMLElement | null>,
  shown: string,
  /** Typed in a docked card under a phone's keyboard, which leaves no room for the message box. */
  answering: boolean,
): void {
  const answeringNow = useRef(answering);
  useLayoutEffect(() => {
    answeringNow.current = answering;
    fitDraft(dockRef.current, answering);
  }, [dockRef, shown, answering]);

  // Made once, before the card's observers, so the message box steps aside before the card fits its answer.
  useLayoutEffect(() => {
    const dock = dockRef.current;
    const chat = chatColumnOf(dock);
    if (dock === null || chat === null) {
      return;
    }
    const { column, transcript, composer, lines, cards } = chat;
    let frame = 0;
    const fit = (): void => fitDraft(dock, answeringNow.current);
    const refit = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver((entries) => {
            // Only the outermost box may resize the others inside its own callback without a loop error.
            if (entries.some((entry) => entry.target === column)) {
              cancelAnimationFrame(frame);
              fit();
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
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      composer.hidden = false;
      if (lines !== null) {
        lines.hidden = false;
      }
      draftIn(composer)?.style.removeProperty(DRAFT_ROOM);
    };
  }, [dockRef]);
}
