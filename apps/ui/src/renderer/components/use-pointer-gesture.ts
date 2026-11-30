import { useEffect, useRef } from 'react';

import { useLatestCallback } from './use-latest-callback';

export interface GesturePoint {
  x: number;
  y: number;
}

export interface GesturePress {
  button: number;
  pointerId: number;
  clientX: number;
  clientY: number;
  currentTarget: Element | null;
}

export interface PointerGesture<T> {
  data: T;
  start: GesturePoint;
}

export interface PointerGestureHandlers<T> {
  /** A move the gesture follows, with the pointer's place now in client pixels. */
  onFollow: (gesture: PointerGesture<T>, pointer: GesturePoint) => void;
  /** `last` is where the pointer was when the gesture ended; null when it never followed a move. */
  onEnd: (gesture: PointerGesture<T>, last: GesturePoint | null) => void;
}

interface Live<T> {
  pointerId: number;
  target: Element | null;
  threshold: number;
  captured: boolean;
  gesture: PointerGesture<T>;
  last: GesturePoint | null;
  detach: () => void;
}

function capture<T>(state: Live<T>): void {
  if (state.captured) {
    return;
  }
  state.captured = true;
  state.target?.setPointerCapture(state.pointerId);
}

function release<T>(state: Live<T>): void {
  if (state.target?.hasPointerCapture(state.pointerId)) {
    state.target.releasePointerCapture(state.pointerId);
  }
}

/** Ends once: on a release, a cancel, a lost capture, a blur, a hidden page or a move with no button held. */
export function usePointerGesture<T>(
  handlers: PointerGestureHandlers<T>,
): (press: GesturePress, data: T, threshold?: number) => boolean {
  const follow = useLatestCallback(handlers.onFollow, []);
  const finish = useLatestCallback(handlers.onEnd, []);
  const live = useRef<Live<T> | null>(null);

  const conclude = useLatestCallback((state: Live<T>): void => {
    if (live.current !== state) {
      return;
    }
    live.current = null;
    state.detach();
    release(state);
    finish(state.gesture, state.last);
  }, []);

  const begin = useLatestCallback(
    (press: GesturePress, data: T, threshold = 0): boolean => {
      if (press.button !== 0) {
        return false;
      }
      const previous = live.current;
      if (previous !== null) {
        if (previous.pointerId !== press.pointerId) {
          return false;
        }
        conclude(previous);
      }
      const state: Live<T> = {
        pointerId: press.pointerId,
        target: press.currentTarget,
        threshold,
        captured: false,
        gesture: { data, start: { x: press.clientX, y: press.clientY } },
        last: null,
        detach: () => undefined,
      };
      const onMove = (event: PointerEvent): void => {
        if (event.pointerId !== state.pointerId) {
          return;
        }
        if (event.buttons === 0) {
          conclude(state);
          return;
        }
        const pointer = { x: event.clientX, y: event.clientY };
        if (state.last === null) {
          const travelled = Math.hypot(
            pointer.x - state.gesture.start.x,
            pointer.y - state.gesture.start.y,
          );
          if (travelled < state.threshold) {
            return;
          }
          capture(state);
        }
        state.last = pointer;
        follow(state.gesture, pointer);
      };
      const onRelease = (event: PointerEvent): void => {
        if (event.pointerId !== state.pointerId) {
          return;
        }
        if (state.last !== null) {
          state.last = { x: event.clientX, y: event.clientY };
        }
        conclude(state);
      };
      const onLost = (event: PointerEvent): void => {
        if (event.pointerId === state.pointerId) {
          conclude(state);
        }
      };
      const onBlur = (): void => {
        conclude(state);
      };
      const onHidden = (): void => {
        if (document.visibilityState === 'hidden') {
          conclude(state);
        }
      };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onRelease, true);
      window.addEventListener('pointercancel', onLost, true);
      window.addEventListener('lostpointercapture', onLost, true);
      window.addEventListener('blur', onBlur);
      document.addEventListener('visibilitychange', onHidden);
      state.detach = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onRelease, true);
        window.removeEventListener('pointercancel', onLost, true);
        window.removeEventListener('lostpointercapture', onLost, true);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('visibilitychange', onHidden);
      };
      live.current = state;
      if (threshold === 0) {
        capture(state);
      }
      return true;
    },
    [],
  );

  useEffect(
    () => () => {
      const state = live.current;
      live.current = null;
      state?.detach();
    },
    [],
  );

  return begin;
}
