import { useState } from 'react';

import type { ServerView } from './mcp-account-views';

/** A connection as the list draws it, and as it stands now, which its switch follows. */
export type HeldView = ServerView & { now: ServerView };

interface Held {
  views: readonly ServerView[];
  /** Rows pressed since: their owner waits for what comes of it. */
  pressed: ReadonlySet<string>;
}

/** What of a row moves the ones under it: the group it is in, and how many lines it takes. */
const shapeOf = ({ bucket, lines }: ServerView): string =>
  `${bucket}:${lines.length}`;

/**
 * Keeps a list of several accounts' connections still under a mouse, which
 * their answers reach one by one: until it leaves, a row stays in its group and
 * as tall as it was, and no other comes in between.
 */
export function useHeldViews(
  views: readonly ServerView[],
  enabled: boolean,
): {
  drawn: readonly HeldView[];
  /** Something has come that waits for the mouse to leave. */
  late: boolean;
  /** Draws everything as it is now, for a press on the list that asks for it. */
  release: () => void;
  list: Pick<
    React.ComponentProps<'div'>,
    'onPointerEnter' | 'onPointerLeave' | 'onClickCapture'
  >;
} {
  const [over, setOver] = useState(false);
  const [held, setHeld] = useState<Held | null>(null);
  if (enabled && over && held === null && views.length > 0) {
    setHeld({ views, pressed: new Set() });
  }
  const release = (): void => {
    setOver(false);
    setHeld(null);
  };
  const live = new Map(views.map((view) => [view.name, view]));
  const drawn =
    held === null
      ? views.map((view) => ({ ...view, now: view }))
      : held.views.flatMap((was) => {
          const now = live.get(was.name);
          if (held.pressed.has(was.name)) {
            return now === undefined ? [] : [{ ...now, now }];
          }
          return now !== undefined && shapeOf(now) === shapeOf(was)
            ? [{ ...now, now }]
            : [{ ...was, now: now ?? was }];
        });
  const shapes = new Map(drawn.map((view) => [view.name, shapeOf(view)]));
  return {
    drawn,
    late: views.some((view) => shapes.get(view.name) !== shapeOf(view)),
    release,
    list: {
      onPointerEnter: (event) => {
        if (event.pointerType === 'mouse') {
          setOver(true);
        }
      },
      onPointerLeave: release,
      onClickCapture: (event) => {
        const row =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>('[data-mcp-server]')
            : null;
        const name = row?.dataset.mcpServer;
        if (name !== undefined) {
          setHeld(
            (was) =>
              was && { ...was, pressed: new Set([...was.pressed, name]) },
          );
        }
      },
    },
  };
}
