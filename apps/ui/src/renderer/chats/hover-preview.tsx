import * as React from 'react';

import { cn } from '../components/ui/utils';

/** The agent or team whose details stand beside a "who works" list: held outside React state, so a hover redraws those details alone. */
export interface HoverPreview {
  read: () => string | null;
  /** The pointer or the focus is on `target`, or (null) has left `left`. */
  hover: (target: string | null, left: string) => void;
  clear: () => void;
  subscribe: (listener: () => void) => () => void;
}

function createHoverPreview(): HoverPreview {
  let shown: string | null = null;
  const listeners = new Set<() => void>();
  const set = (next: string | null): void => {
    if (next === shown) {
      return;
    }
    shown = next;
    for (const listener of listeners) {
      listener();
    }
  };
  return {
    read: () => shown,
    hover: (target, left) => set(target ?? (shown === left ? null : shown)),
    clear: () => set(null),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** One per picker, forgotten when its menu closes. */
export function useHoverPreview(open: boolean): HoverPreview {
  const [preview] = React.useState(createHoverPreview);
  React.useEffect(() => {
    if (!open) {
      preview.clear();
    }
  }, [open, preview]);
  return preview;
}

/** The pane's own rows, or over them the details of the row under the pointer when that is not the chosen one. */
export function FollowedDetails({
  preview,
  chosen,
  detailsOf,
  children,
}: {
  preview: HoverPreview;
  chosen: string | null;
  detailsOf: (target: string) => React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const [shown, setShown] = React.useState(preview.read);
  React.useEffect(() => {
    const follow = (): void =>
      React.startTransition(() => setShown(preview.read()));
    follow();
    return preview.subscribe(follow);
  }, [preview]);
  const details = shown === null || shown === chosen ? null : detailsOf(shown);
  return (
    <>
      {children === null ? null : (
        <div
          inert={details !== null}
          className={cn(
            'flex min-h-0 w-full flex-1 flex-col',
            details !== null && 'invisible',
          )}>
          {children}
        </div>
      )}
      {details === null ? null : (
        <div
          data-slot="composer-panel-details"
          className="absolute inset-0 overflow-y-auto p-[4px]">
          {details}
        </div>
      )}
    </>
  );
}
