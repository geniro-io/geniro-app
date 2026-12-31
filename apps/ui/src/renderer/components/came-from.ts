import { createContext, useContext, useEffect, useRef } from 'react';

import type { AppView } from './nav-rail';

/** The screen a link was pressed on. */
export interface WayBack {
  label: string;
  /** The page it was pressed on, as the path names it. */
  page: string;
  /** The view it was pressed on. */
  fromView: AppView;
  /** The item that view showed. */
  fromId?: string | null;
  /** The project of the card it showed. */
  fromProjectId?: string;
  go: () => void;
}

/** One jump by a link: the item it opened, and the screen it was pressed on. */
export interface CameFrom extends WayBack {
  view: AppView;
  /** Null where the link does not know the item's id: whichever opens first is it. */
  id: string | null;
  /** The user went on by themselves: Back leads one level up again. */
  forget: () => void;
}

export const CameFromContext = createContext<CameFrom | null>(null);

/**
 * Where the open item's back arrow leads when a link on another screen opened
 * it; null when it was opened here, and the arrow leads one level up.
 */
export function useWayBack(view: AppView, id: string | null): WayBack | null {
  return useWayBackOf(useContext(CameFromContext), view, id);
}

/** {@link useWayBack} for the shell itself, which stands above the context. */
export function useWayBackOf(
  from: CameFrom | null,
  view: AppView,
  id: string | null,
): WayBack | null {
  const arrived = useRef<{ from: CameFrom; id: string } | null>(null);
  const matches =
    from !== null &&
    from.view === view &&
    id !== null &&
    (arrived.current?.from === from
      ? arrived.current.id === id
      : from.id === null || from.id === id);
  useEffect(() => {
    if (from === null) {
      return;
    }
    if (matches && id !== null) {
      arrived.current = { from, id };
    } else if (arrived.current?.from === from) {
      from.forget();
    }
  }, [from, matches, id]);
  return matches ? from : null;
}
