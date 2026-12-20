import { type RefObject, useLayoutEffect, useState } from 'react';

/** What a model keeps at least, in the em of its own type: «· Son…». Narrower than this it goes whole. */
export const MODEL_LEAST_EM = 3.5;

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
 * Whether the model keeps its least room beside the badge and the readings on
 * one line. A box that wraps or shrinks leaves its slack inside the chip, so the
 * model is either drawn with room to read or not drawn at all.
 */
export function modelHasRoom(figures: ModelRoomFigures): boolean {
  const readings = figures.readings > 0 ? figures.readings + figures.gap : 0;
  const least = Math.min(figures.model, MODEL_LEAST_EM * figures.em);
  const chip =
    figures.chipPadding +
    figures.badge +
    (figures.badge > 0 ? figures.chipGap : 0) +
    least;
  return figures.line - readings >= chip;
}

const pixels = (value: string): number => Number.parseFloat(value) || 0;

const widthOf = (element: Element): number =>
  element.getBoundingClientRect().width;

/** The words' own width, which a truncating or a collapsed box does not change. */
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
    line.clientWidth -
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
    badge: badge ? widthOf(badge) : 0,
    chipGap: pixels(chipStyle.columnGap),
    model: textWidthOf(model),
    em: pixels(getComputedStyle(model).fontSize),
  };
}

/**
 * Whether the model of the call row's chip keeps room to read beside the badge
 * and the readings on a phone's one line (always true off a phone). `words` is
 * what the chip and the readings say, so a change of either measures again.
 */
export function useCallModelRoom(
  cluster: RefObject<HTMLElement | null>,
  words: string,
): boolean {
  const [room, setRoom] = useState(true);
  useLayoutEffect(() => {
    const element = cluster.current;
    if (element === null) {
      return;
    }
    const measure = (): void => {
      const figures = measureModelRoom(element);
      setRoom(figures === null ? true : modelHasRoom(figures));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    const line = element.closest('[data-slot="work-row-header"]');
    if (line) {
      observer.observe(line);
    }
    const readings = element.querySelector(
      '[data-slot="call-header-readings"]',
    );
    if (readings) {
      observer.observe(readings);
    }
    return () => observer.disconnect();
  }, [cluster, words]);
  return room;
}
