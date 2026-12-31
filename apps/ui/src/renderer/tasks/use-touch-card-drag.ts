import { useEffect, useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import { HOLD_MS, SLOP_PX } from '../components/use-long-press';

/** Where a card would land: `before` null puts it last, or anywhere while the order is not by hand. */
export interface DropTarget {
  status: string;
  before: string | null;
}

/** A card in the air, with the box it was lifted from, in the window. */
export interface LiftedCard {
  taskId: string;
  left: number;
  top: number;
  width: number;
}

/** A finger that lands this near the window's edge may be the system's Back. */
const BACK_EDGE_PX = 24;
/** How near the window's side a held card turns the board to the next column. */
const TURN_ZONE_PX = 40;
const FIRST_TURN_MS = 350;
const NEXT_TURN_MS = 750;
/** How near its top or bottom a held card scrolls the column under it. */
const PULL_ZONE_PX = 56;
const PULL_MAX_PX = 12;

/** The marks the gesture reads: a card that can be lifted, and what scrolls the cards of a column. */
export const LIFTS_MARK = 'data-lifts';
export const COLUMN_CARDS_MARK = 'data-column-cards';

/**
 * Carries a card of a phone's board with a finger. The finger first rests on
 * it: one that moves sooner scrolls the board as before, and one that lands at
 * the window's edge is left to the system's Back. While a card is up nothing
 * scrolls by the finger, and only a finger lifted by hand over the board drops it.
 */
export function useTouchCardDrag({
  track,
  ghost,
  targetAt,
  onTurn,
  onDrop,
}: {
  /** The scroller of the columns. */
  track: React.RefObject<HTMLElement | null>;
  /** The drawn copy that follows the finger. */
  ghost: React.RefObject<HTMLElement | null>;
  targetAt: (taskId: string, x: number, y: number) => DropTarget | null;
  onTurn: (by: 1 | -1) => void;
  onDrop: (taskId: string, target: DropTarget) => void;
}): { lifted: LiftedCard | null; over: DropTarget | null } {
  const [lifted, setLifted] = useState<LiftedCard | null>(null);
  const [over, setOver] = useState<DropTarget | null>(null);
  const aimed = useLatestCallback(targetAt, []);
  const turn = useLatestCallback(onTurn, []);
  const drop = useLatestCallback(onDrop, []);

  useEffect(() => {
    const board = track.current;
    if (board === null) {
      return;
    }
    let stop: (() => void) | null = null;

    const hold = (card: HTMLElement, touch: Touch): (() => void) => {
      const taskId = card.dataset.taskId ?? '';
      const start = { x: touch.clientX, y: touch.clientY };
      let at = start;
      let up = false;
      let target: DropTarget | null = null;
      let turning = 0;
      let leftSides = false;
      let turnTimer: ReturnType<typeof setTimeout> | undefined;
      let frame = 0;

      const aim = (): void => {
        const next = aimed(taskId, at.x, at.y);
        if (
          next?.status !== target?.status ||
          next?.before !== target?.before
        ) {
          target = next;
          setOver(next);
        }
      };
      const turnSoon = (by: 1 | -1, ms: number): void => {
        turnTimer = setTimeout(() => {
          turn(by);
          turnSoon(by, NEXT_TURN_MS);
        }, ms);
      };
      const nearSide = (): 0 | 1 | -1 => {
        const { top, bottom } = board.getBoundingClientRect();
        if (at.y < top || at.y > bottom) {
          return 0;
        }
        return at.x < TURN_ZONE_PX
          ? -1
          : at.x > window.innerWidth - TURN_ZONE_PX
            ? 1
            : 0;
      };
      const pull = (): void => {
        const column = document
          .elementsFromPoint(at.x, at.y)
          .map((node) => node.closest(`[${COLUMN_CARDS_MARK}]`))
          .find((node) => node !== null);
        if (column) {
          const { top, bottom } = column.getBoundingClientRect();
          const depth =
            Math.min(0, at.y - top - PULL_ZONE_PX) +
            Math.max(0, at.y - bottom + PULL_ZONE_PX);
          column.scrollTop += Math.max(
            -PULL_MAX_PX,
            Math.min(PULL_MAX_PX, depth / 4),
          );
        }
        frame = requestAnimationFrame(pull);
      };

      const lift = (): void => {
        const box = card.getBoundingClientRect();
        up = true;
        leftSides = nearSide() === 0;
        setLifted({
          taskId,
          left: box.left,
          top: box.top,
          width: box.width,
        });
      };
      const timer = setTimeout(lift, HOLD_MS);

      const onMove = (event: TouchEvent): void => {
        const { clientX: x, clientY: y } = event.touches[0]!;
        at = { x, y };
        if (!up) {
          if (Math.hypot(x - start.x, y - start.y) > SLOP_PX) {
            end();
          }
          return;
        }
        event.preventDefault();
        if (ghost.current !== null) {
          ghost.current.style.translate = `${x - start.x}px ${y - start.y}px`;
        }
        if (frame === 0 && Math.hypot(x - start.x, y - start.y) > SLOP_PX) {
          frame = requestAnimationFrame(pull);
        }
        const side = nearSide();
        leftSides ||= side === 0;
        if (leftSides && side !== turning) {
          clearTimeout(turnTimer);
          turning = side;
          if (side !== 0) {
            turnSoon(side, FIRST_TURN_MS);
          }
        }
        aim();
      };
      const onScroll = (): void => {
        if (up) {
          aim();
        } else {
          end();
        }
      };
      const onRelease = (event: TouchEvent): void => {
        const landing = target;
        const carried = up;
        end();
        if (carried) {
          // No click follows, or the drop would open the task.
          event.preventDefault();
          if (landing !== null) {
            drop(taskId, landing);
          }
        }
      };
      const onMenu = (event: Event): void => event.preventDefault();
      const end = (): void => {
        stop = null;
        clearTimeout(timer);
        clearTimeout(turnTimer);
        cancelAnimationFrame(frame);
        card.removeEventListener('touchmove', onMove);
        card.removeEventListener('touchend', onRelease);
        card.removeEventListener('touchcancel', end);
        card.removeEventListener('contextmenu', onMenu);
        board.removeEventListener('scroll', onScroll, true);
        setLifted(null);
        setOver(null);
      };
      // On the card, not the board: a card the board draws anew elsewhere
      // meanwhile still hears its finger, and nothing above it does.
      card.addEventListener('touchmove', onMove, { passive: false });
      card.addEventListener('touchend', onRelease);
      card.addEventListener('touchcancel', end);
      card.addEventListener('contextmenu', onMenu);
      board.addEventListener('scroll', onScroll, true);
      return end;
    };

    const onStart = (event: TouchEvent): void => {
      stop?.();
      const [touch] = event.touches;
      const card =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(`[${LIFTS_MARK}]`)
          : null;
      if (
        card !== null &&
        touch !== undefined &&
        event.touches.length === 1 &&
        touch.clientX >= BACK_EDGE_PX &&
        touch.clientX <= window.innerWidth - BACK_EDGE_PX
      ) {
        stop = hold(card, touch);
      }
    };
    board.addEventListener('touchstart', onStart, { passive: true });
    return () => {
      stop?.();
      board.removeEventListener('touchstart', onStart);
    };
  }, [track, ghost, aimed, turn, drop]);

  return { lifted, over };
}
