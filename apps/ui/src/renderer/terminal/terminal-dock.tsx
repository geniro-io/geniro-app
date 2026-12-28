import { type ReactNode, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

/** `Node.moveBefore`: moves a node without taking it out of the document, so what is in it keeps its scroll and focus. */
type Movable = HTMLElement & {
  moveBefore?: (node: Node, child: Node | null) => void;
};

/**
 * Draws the terminal in `place` and carries it over whole when that changes
 * (from under the chat to another view), so no shell ends and no screen is
 * drawn anew.
 */
export function TerminalDock({
  place,
  children,
}: {
  place: HTMLElement | null;
  children: ReactNode;
}): React.JSX.Element {
  const [host] = useState(() => document.createElement('div'));
  useLayoutEffect(() => {
    if (place === null || host.parentElement === place) {
      return;
    }
    const target: Movable = place;
    // `moveBefore` throws unless both stand in the document.
    if (
      host.isConnected &&
      target.isConnected &&
      target.moveBefore !== undefined
    ) {
      target.moveBefore(host, null);
    } else {
      target.append(host);
    }
  }, [place, host]);
  return createPortal(children, host);
}
