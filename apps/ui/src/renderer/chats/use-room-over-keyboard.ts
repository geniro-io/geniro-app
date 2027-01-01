import { type RefObject, useLayoutEffect } from 'react';

import { useNarrowViewport } from '../components/use-narrow-viewport';
import { useTypedUnderKeyboard } from '../components/use-soft-keyboard-open';
import { keepTypedFieldInView } from '../components/use-visible-viewport';
import { holdsItsEnd } from './use-draft-room';

/** Marks a block over the message box that scrolls by itself when a phone's keyboard leaves no room for all of it. */
const GIVES_ROOM = 'data-gives-room';
/** On the chips and panels over the message box, and on the messages, while there is no room for them. */
const NO_ROOM = 'data-no-room';
/**
 * On the pane while it is searched over a phone's keyboard. Never `:focus-within`:
 * a tap takes the focus before its click, which would land where the chips stood.
 */
const SEARCHING = 'data-searching';
/** On a block cut to {@link BLOCK_ROOM}. */
const SCROLLS = 'data-room-scrolls';
const BLOCK_ROOM = '--block-room';
const KEYBOARD_ROOM = '--keyboard-room';

export const GIVES_ROOM_CLASS =
  'data-room-scrolls:max-h-(--block-room) data-room-scrolls:overflow-x-hidden data-room-scrolls:overflow-y-auto data-room-scrolls:overscroll-contain';
/** With no room for them, the panels leave the queue's own chips: it goes out by itself, so Pause is never out of reach. */
export const PANELS_NO_ROOM_CLASS =
  'data-no-room:py-0 data-no-room:[&>:not(:has([data-slot=queue-pause]))]:hidden data-no-room:[&>[data-slot=composer-line]>:not([data-slot=queue-summary],[data-slot=queue-pause])]:hidden';
export const TRANSCRIPT_NO_ROOM_CLASS =
  'data-no-room:min-h-0 data-no-room:py-0';

/** Two queued messages or a row of pictures, and half of the next. */
const BLOCK_KEPT_PX = 110;
/** One of them, and half of the next. */
const BLOCK_LEAST_PX = 66;
/** What the messages keep: a line, or room for a field of theirs that is typed in. */
const MESSAGES_KEPT_PX = 40;
const MESSAGES_TYPED_IN_PX = 144;
const DRAFT_KEPT_LINES = 5;
const DRAFT_SHORT_LINES = 3;
const DRAFT_LEAST_LINES = 2;

export interface RoomWanted {
  /** The height all of it shares. */
  room: number;
  draft: number;
  line: number;
  /** The chips and panels, whole and with the queue's own chips alone. */
  panels: { height: number; least: number };
  /** What the messages keep while they can. */
  messages: number;
  blocks: readonly { height: number; kept: number; least: number }[];
}

export interface RoomShared {
  draft: number;
  panels: boolean;
  messages: boolean;
  blocks: number[];
}

/**
 * Shares the room over a phone's keyboard so that the draft and its buttons
 * always fit. What gives way, in order: the blocks scroll, a long draft gets
 * shorter, the panels leave but for the queue's chips, both go lower, and last
 * the line kept of the messages.
 */
export function shareRoom({
  room,
  draft,
  line,
  panels,
  messages,
  blocks,
}: RoomWanted): RoomShared {
  let over =
    draft +
    panels.height +
    messages +
    blocks.reduce((sum, { height }) => sum + height, 0) -
    room;
  const give = (height: number, kept: number): number => {
    const given = Math.min(Math.max(over, 0), Math.max(height - kept, 0));
    over -= given;
    return height - given;
  };
  const leave = (height: number): boolean => {
    if (over <= 0 || height <= 0) {
      return false;
    }
    over -= height;
    return true;
  };
  let heights = blocks.map(({ height, kept }) => give(height, kept));
  let lines = give(draft, DRAFT_KEPT_LINES * line);
  const panelsLeft = leave(panels.height - panels.least);
  heights = heights.map((height, at) =>
    give(height, blocks[at]?.least ?? height),
  );
  lines = give(lines, DRAFT_SHORT_LINES * line);
  const messagesLeft = leave(messages);
  lines = give(lines, DRAFT_LEAST_LINES * line);
  heights = heights.map((height, at) => {
    const back = Math.min(
      Math.max(-over, 0),
      (blocks[at]?.height ?? height) - height,
    );
    over += back;
    return give(height + back, 0);
  });
  return {
    draft: lines,
    panels: !panelsLeft,
    messages: !messagesLeft,
    blocks: heights,
  };
}

const numberOf = (value: string): number => Number.parseFloat(value) || 0;

/** A box's height with nothing of it cut off. */
const wholeHeight = (box: HTMLElement): number =>
  box.scrollHeight + box.offsetHeight - box.clientHeight;

interface Column {
  pane: HTMLElement;
  transcript: HTMLElement;
  dock: HTMLElement;
  panels: HTMLElement | null;
  draft: HTMLTextAreaElement;
  blocks: HTMLElement[];
}

function columnOf(pane: HTMLElement): Column | null {
  const part = (slot: string): HTMLElement | null =>
    pane.querySelector<HTMLElement>(`:scope > [data-slot="${slot}"]`);
  const transcript = part('transcript');
  const dock = part('composer-dock');
  const draft = dock?.querySelector<HTMLTextAreaElement>(
    '[data-slot="composer-field"]',
  );
  return transcript && dock && draft
    ? {
        pane,
        transcript,
        dock,
        panels: part('composer-lines'),
        draft,
        blocks: [...dock.querySelectorAll<HTMLElement>(`[${GIVES_ROOM}]`)],
      }
    : null;
}

function keptOf(block: HTMLElement): { kept: number; least: number } {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !block.contains(field)) {
    return { kept: BLOCK_KEPT_PX, least: BLOCK_LEAST_PX };
  }
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(field);
  const whole =
    field.offsetHeight +
    numberOf(scrollMarginTop) +
    numberOf(scrollMarginBottom);
  return { kept: whole, least: whole };
}

function panelsRoom(panels: HTMLElement): { height: number; least: number } {
  panels.removeAttribute(NO_ROOM);
  const height = panels.offsetHeight;
  panels.setAttribute(NO_ROOM, '');
  return { height, least: panels.offsetHeight };
}

function fit(column: Column): void {
  const { pane, transcript, dock, panels, draft, blocks } = column;
  if (
    pane.clientHeight === 0 ||
    pane.querySelector('[data-slot="pinned-request-panel"][data-open]') !== null
  ) {
    giveBack(column);
    return;
  }
  // Measuring the panels hides them for a moment, and a taller transcript loses its scroll.
  const stood = transcript.scrollTop;
  const style = getComputedStyle(draft);
  const line = numberOf(style.lineHeight) || 24;
  const typed = document.activeElement;
  const canLeave = panels !== null && !panels.contains(typed);
  const others = [...pane.children].reduce(
    (total, child) =>
      child instanceof HTMLElement &&
      child !== transcript &&
      !(canLeave && child === panels)
        ? total + child.offsetHeight
        : total,
    0,
  );
  const typedInMessages = transcript.contains(typed);
  const shares = blocks.reduce((total, block) => total + block.offsetHeight, 0);
  const most =
    7 * line +
    1.375 * numberOf(getComputedStyle(document.documentElement).fontSize);
  const wanted: RoomWanted = {
    room:
      pane.clientHeight -
      (typedInMessages ? MESSAGES_TYPED_IN_PX : 0) -
      (others - draft.offsetHeight - shares),
    draft: Math.min(wholeHeight(draft), most),
    line,
    panels: canLeave ? panelsRoom(panels) : { height: 0, least: 0 },
    messages: typedInMessages ? 0 : MESSAGES_KEPT_PX,
    blocks: blocks.map((block) => ({
      height: wholeHeight(block),
      ...keptOf(block),
    })),
  };
  const shared = shareRoom(wanted);
  const endHeld = holdsItsEnd(draft);
  dock.style.setProperty(
    KEYBOARD_ROOM,
    `${shareRoom({ ...wanted, draft: most }).draft}px`,
  );
  blocks.forEach((block, at) => {
    const before = block.style.getPropertyValue(BLOCK_ROOM);
    const given = shared.blocks[at] ?? 0;
    if (given < (wanted.blocks[at]?.height ?? 0)) {
      block.style.setProperty(BLOCK_ROOM, `${given}px`);
      block.setAttribute(SCROLLS, '');
    } else {
      uncap(block);
    }
    if (
      block.contains(typed) &&
      block.style.getPropertyValue(BLOCK_ROOM) !== before
    ) {
      keepTypedFieldInView();
    }
  });
  panels?.toggleAttribute(NO_ROOM, !shared.panels);
  transcript.toggleAttribute(NO_ROOM, !shared.messages);
  if (transcript.scrollTop !== stood) {
    transcript.scrollTop = stood;
  }
  if (endHeld) {
    draft.scrollTop = draft.scrollHeight;
  }
}

function uncap(block: HTMLElement): void {
  block.style.removeProperty(BLOCK_ROOM);
  block.removeAttribute(SCROLLS);
}

function giveBack({ transcript, dock, panels, blocks }: Column): void {
  dock.style.removeProperty(KEYBOARD_ROOM);
  transcript.removeAttribute(NO_ROOM);
  panels?.removeAttribute(NO_ROOM);
  blocks.forEach(uncap);
}

/**
 * Keeps a chat's message box whole on a phone, over its keyboard above all,
 * whatever is swiped: what stands over it gives way and scrolls by itself. A
 * docked card that stands open shares the room itself (`use-draft-room.ts`), and
 * a search lets the message box go under the keyboard, all but the queue's chips.
 */
export function useRoomOverKeyboard(
  paneRef: RefObject<HTMLElement | null>,
): void {
  const phone = useNarrowViewport();
  const typing = useTypedUnderKeyboard((field): 'search' | 'answer' | null => {
    if (paneRef.current?.contains(field) !== true) {
      return null;
    }
    if (field.closest('[data-slot="pinned-request-cards"]') !== null) {
      return 'answer';
    }
    return field.closest('[data-slot="thread-find-bar"]') === null
      ? null
      : 'search';
  });
  const active = phone ? (typing ?? 'message') : null;

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (active !== 'search' || pane === null) {
      return;
    }
    const panels = pane.querySelector(':scope > [data-slot="composer-lines"]');
    pane.setAttribute(SEARCHING, '');
    panels?.setAttribute(NO_ROOM, '');
    return () => {
      pane.removeAttribute(SEARCHING);
      panels?.removeAttribute(NO_ROOM);
    };
  }, [active, paneRef]);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (
      active !== 'message' ||
      pane === null ||
      typeof ResizeObserver === 'undefined'
    ) {
      return;
    }
    let column: Column | null = null;
    let frame = 0;
    const refit = (): void => {
      if (column !== null) {
        fit(column);
      }
    };
    const sizes = new ResizeObserver((entries) => {
      cancelAnimationFrame(frame);
      // A row that changes may change the draft over it, a loop error inside this callback.
      if (
        entries.some(
          ({ target }) => target === pane || target === column?.draft,
        )
      ) {
        refit();
      } else {
        frame = requestAnimationFrame(refit);
      }
    });
    // A letter typed rewrites the text inside its field; the field's own size tells of a new line.
    const parts = new MutationObserver((changes) => {
      if (
        changes.some(({ target }) => !(target instanceof HTMLTextAreaElement))
      ) {
        read();
      }
    });
    const read = (): void => {
      const next = columnOf(pane);
      if (column !== null && next === null) {
        giveBack(column);
      }
      column = next;
      sizes.disconnect();
      parts.disconnect();
      if (column === null) {
        return;
      }
      sizes.observe(pane);
      // Its height tells of a card, an alert or a bar that came or left.
      sizes.observe(column.transcript);
      sizes.observe(column.draft);
      for (const box of [
        ...column.blocks,
        ...(column.panels ? [column.panels] : []),
      ]) {
        for (const child of box.children) {
          sizes.observe(child);
        }
      }
      for (const box of [column.dock, column.panels]) {
        if (box !== null) {
          parts.observe(box, { childList: true, subtree: true });
        }
      }
      fit(column);
    };
    read();
    pane.addEventListener('focusin', read);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      parts.disconnect();
      pane.removeEventListener('focusin', read);
      if (column !== null) {
        giveBack(column);
      }
    };
  }, [active, paneRef]);
}
