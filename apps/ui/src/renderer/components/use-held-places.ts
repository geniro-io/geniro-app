import { useState } from 'react';

interface Held<Place> {
  view: string;
  /** Rows pressed in this view: they stay put until it changes or the mouse leaves the list. */
  pressed: ReadonlyMap<string, Place>;
  /** Rows switched in this view: they stay put until it changes. */
  switched: ReadonlyMap<string, Place>;
  /** Every row, while a mouse is over the list. */
  hovered: ReadonlyMap<string, Place> | null;
}

/**
 * Keeps a list's rows where the user reads and presses them: a state that
 * lands meanwhile moves neither the row under a mouse nor one that was pressed.
 * `hold` is for a row the user switched, on it or away from it.
 * `places` says where each row belongs now, by the id in its
 * `data-server-id`; another `view` (a filter, a search) is drawn afresh.
 */
export function useHeldPlaces<Place>(
  places: ReadonlyMap<string, Place>,
  view: string,
  /** A pressed row stays put after the mouse has left, too. */
  keepsPressed = false,
): {
  placeOf: (id: string) => Place | undefined;
  /** Came while a mouse is over the list, so it waits for the mouse to leave. */
  isLate: (id: string) => boolean;
  hold: (id: string) => void;
  list: Pick<
    React.ComponentProps<'div'>,
    'onPointerEnter' | 'onPointerLeave' | 'onClickCapture'
  >;
} {
  const [stored, setHeld] = useState<Held<Place>>({
    view,
    pressed: new Map(),
    switched: new Map(),
    hovered: null,
  });
  let held = stored;
  if (stored.view !== view) {
    held = {
      view,
      pressed: new Map(),
      switched: new Map(),
      hovered: stored.hovered === null ? null : places,
    };
    setHeld(held);
  }
  // A list still empty under the mouse has nothing to keep in place yet.
  if (held.hovered?.size === 0 && places.size > 0) {
    held = { ...held, hovered: places };
    setHeld(held);
  }
  const placeOf = (id: string): Place | undefined =>
    held.switched.get(id) ??
    held.pressed.get(id) ??
    held.hovered?.get(id) ??
    places.get(id);
  const keep = (kind: 'pressed' | 'switched', id: string): void => {
    const place = placeOf(id);
    if (place !== undefined) {
      setHeld((was) => ({ ...was, [kind]: new Map(was[kind]).set(id, place) }));
    }
  };
  return {
    placeOf,
    isLate: (id) => held.hovered !== null && !held.hovered.has(id),
    hold: (id) => keep('switched', id),
    list: {
      onPointerEnter: (event) => {
        if (event.pointerType === 'mouse') {
          setHeld((was) => ({ ...was, hovered: places }));
        }
      },
      onPointerLeave: (event) => {
        // A finger leaves the list with every tap, so it lets nothing go.
        if (event.pointerType === 'mouse') {
          setHeld((was) => ({
            ...was,
            hovered: null,
            pressed: keepsPressed ? was.pressed : new Map(),
          }));
        }
      },
      onClickCapture: (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const id =
          target?.closest<HTMLElement>('[data-server-id]')?.dataset.serverId;
        if (id !== undefined) {
          keep('pressed', id);
        }
      },
    },
  };
}
