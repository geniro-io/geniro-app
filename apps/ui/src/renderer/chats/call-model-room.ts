import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

/** What a model keeps at least, in the em of its own type: «· Son…». Narrower than this it goes whole. */
export const MODEL_LEAST_EM = 3.5;

/**
 * Where a phone call row's model stands: `beside` the readings on one line (cut
 * with an ellipsis down to a few letters), `badge` when only the CLI and pool
 * number fit beside them (the model goes whole), `above` when even those do
 * not, and the chip takes a line of its own with its model.
 */
export type CallModelRoom = 'beside' | 'badge' | 'above';

/** The widths a phone call row's model room is judged by, all in CSS px. */
export interface ModelRoomFigures {
  /** The line the figures stand on, inside the row's padding. */
  line: number;
  /** The readings' width: 0 when the row draws none. */
  readings: number;
  /** The gap between the chip and the readings. */
  gap: number;
  /** The chip's own horizontal padding. */
  chipPadding: number;
  /** The CLI and pool number: 0 when the chip names the model alone. */
  badge: number;
  /** The gap inside the chip, between the badge and the model. */
  chipGap: number;
  /** The words of the model, drawn whole. */
  model: number;
  /** The em the chip's type is drawn in. */
  em: number;
}

/**
 * Where the model stands on a line of `line` px. A box that wraps or shrinks
 * leaves its slack inside the chip, so the model is either drawn with room to
 * read or not drawn at all; and it is taken off only to keep the chip beside the
 * readings, never when the chip goes to a line of its own anyway.
 */
export function modelRoomOf(figures: ModelRoomFigures): CallModelRoom {
  const free =
    figures.line - (figures.readings > 0 ? figures.readings + figures.gap : 0);
  const least = Math.min(figures.model, MODEL_LEAST_EM * figures.em);
  if (figures.badge === 0) {
    return free >= figures.chipPadding + least ? 'beside' : 'above';
  }
  const badgeChip = figures.chipPadding + figures.badge;
  if (free >= badgeChip + figures.chipGap + least) {
    return 'beside';
  }
  return free >= badgeChip ? 'badge' : 'above';
}

const pixels = (value: string): number => Number.parseFloat(value) || 0;

const widthOf = (element: Element): number =>
  element.getBoundingClientRect().width;

/** The words' own width, which a truncating, shrinking or collapsed box does not change. */
function textWidthOf(element: Element): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().width;
}

/** Null while the row is not laid out as a phone draws it: figures in a flex line of their own. */
export function measureModelRoom(
  cluster: HTMLElement,
): ModelRoomFigures | null {
  const line = cluster.closest('[data-slot="work-row-header"]');
  const chip = cluster.querySelector('[data-slot="work-chip"]');
  const model = chip?.querySelector('[data-slot="call-model"]');
  if (
    !line ||
    !chip ||
    !model ||
    getComputedStyle(cluster).display !== 'flex'
  ) {
    return null;
  }
  const lineStyle = getComputedStyle(line);
  const lineWidth =
    widthOf(line) -
    pixels(lineStyle.borderLeftWidth) -
    pixels(lineStyle.borderRightWidth) -
    pixels(lineStyle.paddingLeft) -
    pixels(lineStyle.paddingRight);
  if (lineWidth <= 0) {
    return null;
  }
  const chipStyle = getComputedStyle(chip);
  const badge = chip.querySelector('[data-slot="call-badge"]');
  const readings = cluster.querySelector('[data-slot="call-header-readings"]');
  return {
    line: lineWidth,
    readings: readings ? widthOf(readings) : 0,
    gap: pixels(getComputedStyle(cluster).columnGap),
    chipPadding: pixels(chipStyle.paddingLeft) + pixels(chipStyle.paddingRight),
    badge: badge ? textWidthOf(badge) : 0,
    chipGap: pixels(chipStyle.columnGap),
    model: textWidthOf(model),
    em: pixels(getComputedStyle(model).fontSize),
  };
}

const roomOf = (cluster: HTMLElement): CallModelRoom => {
  const figures = measureModelRoom(cluster);
  return figures === null ? 'beside' : modelRoomOf(figures);
};

/**
 * Where the model of the call row's chip stands on a phone's one line (always
 * `beside` off a phone). `words` is what the chip and the readings say, so a
 * change of either measures again.
 *
 * The readings grow with the clock, whose text is written outside React: a
 * change of that text is judged in the microtask after it, before the frame, so
 * the row is never drawn with the old decision. A change of the line's width
 * (the screen turning) is judged at the start of the next frame. Neither is
 * judged inside a `ResizeObserver` callback: a row that grows there resizes
 * boxes other observers watch higher up the page, and the browser reports
 * "ResizeObserver loop completed with undelivered notifications" as an
 * uncaught error, which the debug log would keep.
 */
export function useCallModelRoom(
  cluster: RefObject<HTMLElement | null>,
  words: string,
): CallModelRoom {
  const [room, setRoom] = useState<CallModelRoom>('beside');
  const drawn = useRef(room);
  drawn.current = room;
  useLayoutEffect(() => {
    const element = cluster.current;
    if (element === null) {
      return;
    }
    const judge = (): void => {
      const next = roomOf(element);
      if (next !== drawn.current) {
        flushSync(() => setRoom(next));
      }
    };
    setRoom(roomOf(element));
    const readings = element.querySelector(
      '[data-slot="call-header-readings"]',
    );
    const mutations = new MutationObserver(judge);
    if (readings) {
      mutations.observe(readings, {
        characterData: true,
        childList: true,
        subtree: true,
      });
    }
    let frame = 0;
    const lineBreak = element
      .closest('[data-slot="work-row-header"]')
      ?.querySelector(':scope > [data-slot="phone-line-break"]');
    const sizes =
      typeof ResizeObserver === 'undefined' || !lineBreak
        ? null
        : new ResizeObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(judge);
          });
    if (lineBreak) {
      sizes?.observe(lineBreak);
    }
    return () => {
      mutations.disconnect();
      sizes?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [cluster, words]);
  return room;
}
