import { type RefObject, useLayoutEffect } from 'react';

import { useNarrowViewport } from '../components/use-narrow-viewport';
import { useTypedUnderKeyboard } from '../components/use-soft-keyboard-open';
import { keepTypedFieldInView } from '../components/use-visible-viewport';
import { holdsItsEnd } from './use-draft-room';

/** Marks a block over the message box that scrolls by itself when a phone's keyboard leaves no room for all of it. */
const GIVES_ROOM = 'data-gives-room';
/** On the chips and panels over the message box while they have no room at all. */
const NO_ROOM = 'data-no-room';
/** On a block cut to {@link BLOCK_ROOM}. */
const SCROLLS = 'data-room-scrolls';
const BLOCK_ROOM = '--block-room';
const KEYBOARD_ROOM = '--keyboard-room';

export const GIVES_ROOM_CLASS =
  'data-room-scrolls:max-h-(--block-room) data-room-scrolls:overflow-x-hidden data-room-scrolls:overflow-y-auto data-room-scrolls:overscroll-contain';
export const NO_ROOM_CLASS =
  'data-no-room:pointer-events-none data-no-room:invisible data-no-room:absolute data-no-room:inset-x-0 data-no-room:top-0';

/** What a block keeps in sight: two queued messages or a row of pictures, and half of the next. */
const BLOCK_KEPT_PX = 110;
/** What a conversation keeps while a field in it is typed in. */
const CONVERSATION_KEPT_PX = 144;
const DRAFT_KEPT_LINES = 5;
const DRAFT_LEAST_LINES = 2;

export interface RoomWanted {
  /** The height all of it shares. */
  room: number;
  draft: number;
  line: number;
  panels: number;
  blocks: readonly { height: number; kept: number }[];
}

export interface RoomShared {
  draft: number;
  panels: boolean;
  blocks: number[];
}

/**
 * Shares the room over a phone's keyboard so that the draft and its buttons
 * always fit: the blocks scroll first, then a long draft goes down to five
 * lines, then the panels leave, then the draft goes down to two lines.
 */
export function shareRoom({
  room,
  draft,
  line,
  panels,
  blocks,
}: RoomWanted): RoomShared {
  let over =
    draft + panels + blocks.reduce((sum, { height }) => sum + height, 0) - room;
  const give = (height: number, kept: number): number => {
    const given = Math.min(Math.max(over, 0), Math.max(height - kept, 0));
    over -= given;
    return height - given;
  };
  const shared: RoomShared = {
    draft,
    panels: true,
    blocks: blocks.map(({ height, kept }) => give(height, kept)),
  };
  shared.draft = give(shared.draft, DRAFT_KEPT_LINES * line);
  if (over > 0 && panels > 0) {
    shared.panels = false;
    over -= panels;
  }
  shared.draft = give(shared.draft, DRAFT_LEAST_LINES * line);
  shared.blocks = shared.blocks.map((height, at) => {
    const back = Math.min(
      Math.max(-over, 0),
      (blocks[at]?.height ?? height) - height,
    );
    over += back;
    return give(height + back, 0);
  });
  return shared;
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

function keptOf(block: HTMLElement): number {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !block.contains(field)) {
    return BLOCK_KEPT_PX;
  }
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(field);
  return (
    field.offsetHeight +
    numberOf(scrollMarginTop) +
    numberOf(scrollMarginBottom)
  );
}

function fit(column: Column): void {
  const { pane, transcript, dock, panels, draft, blocks } = column;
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
  const kept = transcript.contains(typed)
    ? CONVERSATION_KEPT_PX
    : numberOf(getComputedStyle(transcript).minHeight);
  const shares = blocks.reduce((total, block) => total + block.offsetHeight, 0);
  const most =
    7 * line +
    1.375 * numberOf(getComputedStyle(document.documentElement).fontSize);
  const wanted: RoomWanted = {
    room: pane.clientHeight - kept - (others - draft.offsetHeight - shares),
    draft: Math.min(wholeHeight(draft), most),
    line,
    panels: canLeave ? panels.offsetHeight : 0,
    blocks: blocks.map((block) => ({
      height: wholeHeight(block),
      kept: keptOf(block),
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
  if (endHeld) {
    draft.scrollTop = draft.scrollHeight;
  }
}

function uncap(block: HTMLElement): void {
  block.style.removeProperty(BLOCK_ROOM);
  block.removeAttribute(SCROLLS);
}

function giveBack({ dock, panels, blocks }: Column): void {
  dock.style.removeProperty(KEYBOARD_ROOM);
  panels?.removeAttribute(NO_ROOM);
  blocks.forEach(uncap);
}

/**
 * Keeps a chat's message box whole over a phone's keyboard, whatever is swiped:
 * what stands over it gives way and scrolls by itself. An answer typed in a
 * docked card has the room to itself (`use-draft-room.ts`), and a search lets the
 * message box go under the keyboard.
 */
export function useRoomOverKeyboard(
  paneRef: RefObject<HTMLElement | null>,
): void {
  const phone = useNarrowViewport();
  const typing = useTypedUnderKeyboard(
    (field) =>
      (paneRef.current?.contains(field) === true &&
        field.closest(
          '[data-slot="thread-find-bar"], [data-slot="pinned-request-cards"]',
        ) === null) ||
      null,
  );
  const active = phone && typing === true;

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!active || pane === null || typeof ResizeObserver === 'undefined') {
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
    const parts = new MutationObserver(() => read());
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
