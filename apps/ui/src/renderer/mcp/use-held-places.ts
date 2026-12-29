import { useState } from 'react';

interface Held {
  view: string;
  /** Rows pressed in this view: they stay put until it changes or the mouse leaves the list. */
  pressed: ReadonlyMap<string, boolean>;
  /** Every row, while a mouse is over the list. */
  hovered: ReadonlyMap<string, boolean> | null;
}

/**
 * Keeps a list's rows where the user reads and presses them: a state that
 * lands meanwhile moves neither the row under a mouse nor one that was pressed.
 * `places` says which rows now stand on top, by the id in their
 * `data-server-id`; another `view` (a filter, a search) is drawn afresh.
 */
export function useHeldPlaces(
  places: ReadonlyMap<string, boolean>,
  view: string,
): {
  onTop: (id: string) => boolean;
  list: Pick<
    React.ComponentProps<'div'>,
    'onPointerEnter' | 'onPointerLeave' | 'onClickCapture'
  >;
} {
  const [stored, setHeld] = useState<Held>({
    view,
    pressed: new Map(),
    hovered: null,
  });
  let held = stored;
  if (stored.view !== view) {
    held = {
      view,
      pressed: new Map(),
      hovered: stored.hovered === null ? null : places,
    };
    setHeld(held);
  }
  const onTop = (id: string): boolean =>
    held.pressed.get(id) ?? held.hovered?.get(id) ?? places.get(id) ?? false;
  return {
    onTop,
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
        const row =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-server-id]')
            : null;
        const id = row?.dataset.serverId;
        if (id !== undefined) {
          setHeld((was) => ({
            ...was,
            pressed: new Map(was.pressed).set(id, onTop(id)),
          }));
        }
      },
    },
  };
}
