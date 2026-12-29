import { useEffect, useMemo, useRef } from 'react';

import { useLatestCallback } from './use-latest-callback';

/** How long a hover-opened panel outlives the pointer leaving the control that opened it. */
export const POINTER_GRACE_MS = 300;

const BLEED = 5;

export interface Point {
  x: number;
  y: number;
}

export type PointerExit = Pick<MouseEvent, 'clientX' | 'clientY' | 'target'>;

export interface PointerGrace {
  /**
   * The pointer just left the control that opened `panel`. The panel stays
   * while the pointer heads for it, for at most {@link POINTER_GRACE_MS};
   * `onLapse` runs when it strays from that path or stops short. Leaving the
   * panel itself waits out the time alone.
   */
  start: (
    exit: PointerExit,
    panel: Element | null,
    onLapse: () => void,
  ) => void;
  /**
   * The pointer is off a panel that opened under it, so no leave told of it:
   * `onLapse` runs once the time alone is out, counted from the first call.
   */
  away: (onLapse: () => void) => void;
  /** Whether a pointer at `point` is still on its way to the panel. */
  covers: (point: Point) => boolean;
  /** Ends the grace without lapsing: the pointer is back, or the panel is gone. */
  stop: () => void;
}

interface ActiveGrace {
  area: Point[] | null;
  timer: ReturnType<typeof setTimeout>;
  listener: ((event: MouseEvent) => void) | null;
}

function distanceTo(box: DOMRect, point: Point): number {
  return Math.hypot(
    Math.max(box.left - point.x, 0, point.x - box.right),
    Math.max(box.top - point.y, 0, point.y - box.bottom),
  );
}

export const pointOf = (
  event: Pick<MouseEvent, 'clientX' | 'clientY'>,
): Point => ({
  x: event.clientX,
  y: event.clientY,
});

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;

/** Where the mouse last moved or pressed; a wheel forgets it. */
let restingAt: Point | null = null;

if (typeof document !== 'undefined') {
  const rest = (event: MouseEvent): void => {
    restingAt = pointOf(event);
  };
  document.addEventListener('mousemove', rest, true);
  document.addEventListener('mousedown', rest, true);
  document.addEventListener(
    'wheel',
    () => {
      restingAt = null;
    },
    { capture: true, passive: true },
  );
}

/** A boundary event here came from the layout moving, not from the mouse. */
const mouseIsResting = (point: Point): boolean =>
  restingAt !== null && samePoint(restingAt, point);

function within(box: DOMRect, point: Point): boolean {
  return (
    point.x >= box.left &&
    point.x <= box.right &&
    point.y >= box.top &&
    point.y <= box.bottom
  );
}

const cross = (o: Point, a: Point, b: Point): number =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (input: Point[]): Point[] => {
    const chain: Point[] = [];
    for (const point of input) {
      while (chain.length >= 2) {
        const last = chain.at(-1) ?? point;
        const before = chain.at(-2) ?? point;
        if (cross(before, last, point) > 0) {
          break;
        }
        chain.pop();
      }
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

function pathToward(exit: Point, box: DOMRect): Point[] {
  const nearest = {
    x: Math.min(Math.max(exit.x, box.left), box.right),
    y: Math.min(Math.max(exit.y, box.top), box.bottom),
  };
  const dx = exit.x - nearest.x;
  const dy = exit.y - nearest.y;
  const length = Math.hypot(dx, dy) || 1;
  return hull([
    { x: exit.x + (dx / length) * BLEED, y: exit.y + (dy / length) * BLEED },
    { x: box.left, y: box.top },
    { x: box.right, y: box.top },
    { x: box.right, y: box.bottom },
    { x: box.left, y: box.bottom },
  ]);
}

function isInside(point: Point, area: Point[]): boolean {
  let inside = false;
  for (const [index, a] of area.entries()) {
    const b = area.at(index - 1) ?? a;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * The one rule for a panel opened by hovering: it survives the pointer
 * travelling from its control to it, across gaps and over other rows on the
 * way, and only that. With `whileApproaching` the way takes as long as it keeps
 * closing on the panel, and lapses once it stops doing so for that long.
 */
export function usePointerGrace(whileApproaching = false): PointerGrace {
  const active = useRef<ActiveGrace | null>(null);

  const stop = useLatestCallback((): void => {
    const current = active.current;
    if (current === null) {
      return;
    }
    active.current = null;
    clearTimeout(current.timer);
    if (current.listener !== null) {
      document.removeEventListener('mousemove', current.listener, true);
    }
  }, []);

  const start = useLatestCallback(
    (exit: PointerExit, panel: Element | null, onLapse: () => void): void => {
      stop();
      if (panel === null) {
        onLapse();
        return;
      }
      const box = panel.getBoundingClientRect();
      const leftPanel =
        exit.target instanceof Node && panel.contains(exit.target);
      const area = leftPanel ? null : pathToward(pointOf(exit), box);
      const lapse = (): void => {
        stop();
        onLapse();
      };
      let closest = distanceTo(box, pointOf(exit));
      const listener = (event: MouseEvent): void => {
        const point = pointOf(event);
        if (within(box, point)) {
          stop();
        } else if (area !== null && !isInside(point, area)) {
          lapse();
        } else if (
          whileApproaching &&
          area !== null &&
          active.current !== null &&
          distanceTo(box, point) < closest
        ) {
          closest = distanceTo(box, point);
          clearTimeout(active.current.timer);
          active.current.timer = setTimeout(lapse, POINTER_GRACE_MS);
        }
      };
      document.addEventListener('mousemove', listener, true);
      active.current = {
        area,
        listener,
        timer: setTimeout(lapse, POINTER_GRACE_MS),
      };
    },
    [stop, whileApproaching],
  );

  const away = useLatestCallback(
    (onLapse: () => void): void => {
      active.current ??= {
        area: null,
        listener: null,
        timer: setTimeout(() => {
          stop();
          onLapse();
        }, POINTER_GRACE_MS),
      };
    },
    [stop],
  );

  const covers = useLatestCallback((point: Point): boolean => {
    const area = active.current?.area;
    return area !== undefined && area !== null && isInside(point, area);
  }, []);

  useEffect(() => stop, [stop]);

  return useMemo(
    () => ({ start, away, covers, stop }),
    [start, away, covers, stop],
  );
}

export interface RowHoverGrace {
  /** The pointer entered row `key`: `activate` runs now, or once the open row's grace lapses if the pointer is still on its way to that panel. */
  enterRow: (
    point: Point,
    row: Element,
    key: string,
    openKey: string | null,
    activate: () => void,
  ) => void;
  /** The pointer left row `key`: only the open row starts the grace, with its panel. */
  leaveRow: (
    exit: PointerExit,
    row: Element,
    key: string,
    openKey: string | null,
    panel: Element | null,
    onLapse: () => void,
  ) => void;
  stop: () => void;
}

/** What a list's rows did under a resting mouse, settled once it moves. */
interface Held {
  from: Point;
  enter: { row: Element; key: string; run: () => void } | null;
  leave: { row: Element; panel: Element | null; run: () => void } | null;
}

/**
 * The hover rule of a list whose rows open a second level beside them: a row
 * entered on the way to the open level waits until that way is left, and only
 * the open row's own leave starts the grace. A window resize or a column
 * opening can carry rows out from under a mouse that has not moved; the open
 * level then stays until the mouse does.
 */
export function useRowHoverGrace(whileApproaching = false): RowHoverGrace {
  const grace = usePointerGrace(whileApproaching);
  const parked = useRef<{ key: string; activate: () => void } | null>(null);
  const held = useRef<Held | null>(null);

  const settle = useLatestCallback((event: MouseEvent): void => {
    const current = held.current;
    if (current === null || samePoint(current.from, pointOf(event))) {
      return;
    }
    const over = event.target as Node;
    release();
    if (current.enter?.row.contains(over)) {
      current.enter.run();
    } else if (
      current.leave !== null &&
      !current.leave.row.contains(over) &&
      current.leave.panel?.contains(over) !== true
    ) {
      current.leave.run();
    }
  }, []);

  const release = useLatestCallback((): void => {
    held.current = null;
    document.removeEventListener('mousemove', settle, true);
  }, [settle]);

  const hold = useLatestCallback(
    (from: Point, part: Partial<Held>): void => {
      if (held.current === null) {
        held.current = { from, enter: null, leave: null };
        document.addEventListener('mousemove', settle, true);
      }
      Object.assign(held.current, part);
    },
    [settle],
  );

  const enterRow = useLatestCallback(
    (
      point: Point,
      row: Element,
      key: string,
      openKey: string | null,
      activate: () => void,
    ): void => {
      if (openKey !== null && key !== openKey && mouseIsResting(point)) {
        hold(point, { enter: { row, key, run: activate } });
        return;
      }
      release();
      if (key !== openKey && grace.covers(point)) {
        parked.current = { key, activate };
        return;
      }
      parked.current = null;
      grace.stop();
      activate();
    },
    [grace, hold, release],
  );

  const leaveRow = useLatestCallback(
    (
      exit: PointerExit,
      row: Element,
      key: string,
      openKey: string | null,
      panel: Element | null,
      onLapse: () => void,
    ): void => {
      if (key !== openKey) {
        if (parked.current?.key === key) {
          parked.current = null;
        }
        if (held.current?.enter?.key === key) {
          held.current.enter = null;
        }
        return;
      }
      const start = (): void => {
        parked.current = null;
        grace.start(exit, panel, () => {
          const next = parked.current;
          parked.current = null;
          if (next === null) {
            onLapse();
          } else {
            next.activate();
          }
        });
      };
      if (mouseIsResting(pointOf(exit))) {
        hold(pointOf(exit), { leave: { row, panel, run: start } });
        return;
      }
      release();
      start();
    },
    [grace, hold, release],
  );

  const stop = useLatestCallback((): void => {
    release();
    grace.stop();
  }, [grace, release]);

  useEffect(() => release, [release]);

  return useMemo(
    () => ({ enterRow, leaveRow, stop }),
    [enterRow, leaveRow, stop],
  );
}
