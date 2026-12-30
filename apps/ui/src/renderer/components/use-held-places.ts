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
 * `places` says where each row belongs now, by the id in its
 * `data-server-id`; another `view` (a filter, a search) is drawn afresh.
 */
export function useHeldPlaces<Place>(
  places: ReadonlyMap<string, Place>,
  view: string,
): {
  placeOf: (id: string) => Place | undefined;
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
  const placeOf = (id: string): Place | undefined =>
    held.switched.get(id) ??
    held.pressed.get(id) ??
    held.hovered?.get(id) ??
    places.get(id);
  return {
    placeOf,
    list: {
      onPointerEnter: (event) => {
        if (event.pointerType === 'mouse') {
          setHeld((was) => ({ ...was, hovered: places }));
        }
      },
      onPointerLeave: (event) => {
        // A finger leaves the list with every tap, so it lets nothing go.
        if (event.pointerType === 'mouse') {
          setHeld((was) => ({ ...was, hovered: null, pressed: new Map() }));
        }
      },
      onClickCapture: (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const id = target?.closest<HTMLElement>('[data-server-id]')?.dataset
          .serverId;
        const place = id === undefined ? undefined : placeOf(id);
        if (id === undefined || place === undefined) {
          return;
        }
        const kind =
          target?.closest('[role="switch"]') === null ? 'pressed' : 'switched';
        setHeld((was) => ({
          ...was,
          [kind]: new Map(was[kind]).set(id, place),
        }));
      },
    },
  };
}
