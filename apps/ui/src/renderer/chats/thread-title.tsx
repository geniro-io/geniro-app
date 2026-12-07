import { createContext, useContext } from 'react';

import type { ThreadIdentity } from '../components/thread-head';

/**
 * Opens another thread by its run id, as the sidebar opens one — or null where
 * a thread cannot be opened (a hosted view), so a thread's title is plain text.
 */
export const ThreadOpenContext = createContext<
  ((runId: string) => void) | null
>(null);

/**
 * Opens a board card on its board, as the title bar opens one — or null where
 * no board can be opened, so a card's key is plain text.
 */
export const TaskOpenContext = createContext<
  ((projectId: string, taskId: string) => void) | null
>(null);

/**
 * The threads the view can name the way the canvas does, by run id. Empty
 * where the view knows none, and a thread drawn there stays neutral.
 */
export const ThreadIdentityContext = createContext<
  ReadonlyMap<string, ThreadIdentity>
>(new Map());

/**
 * Where a card can take a thread in a view that shows threads in place (the
 * command center): the shared chat window over the page, a window of its own,
 * and its own page in Chats. A null window means the view has none (a phone),
 * where Open chat falls back to {@link ThreadOpenContext}. Absent in a view
 * whose open already goes to the thread's page.
 */
export interface ThreadDestinations {
  openChat: ((runId: string) => void) | null;
  popOut: ((runId: string) => void) | null;
  goToPage: (runId: string) => void;
}

export const ThreadDestinationsContext =
  createContext<ThreadDestinations | null>(null);

/** The presses a card offers for a thread, each null where this view has no such way. */
export interface ThreadCardOpeners {
  onOpen: (() => void) | null;
  onPopOut: (() => void) | null;
  onGoTo: (() => void) | null;
}

const NO_OPENERS: ThreadCardOpeners = {
  onOpen: null,
  onPopOut: null,
  onGoTo: null,
};

export function hasOpeners(openers: ThreadCardOpeners): boolean {
  return (
    openers.onOpen !== null ||
    openers.onPopOut !== null ||
    openers.onGoTo !== null
  );
}

/**
 * Open chat, Go to thread and New popup (the card's ⋯ menu) for `runId`, as
 * this view offers them. Where the open itself goes to the thread's page, it
 * is offered once, as Go to thread.
 */
export function useThreadCardOpeners(runId: string | null): ThreadCardOpeners {
  const open = useContext(ThreadOpenContext);
  const destinations = useContext(ThreadDestinationsContext);
  if (runId === null) {
    return NO_OPENERS;
  }
  if (destinations === null) {
    return open === null
      ? NO_OPENERS
      : { onOpen: null, onPopOut: null, onGoTo: () => open(runId) };
  }
  const { openChat, popOut, goToPage } = destinations;
  const openIn = openChat ?? open;
  return {
    onOpen: openIn === null ? null : () => openIn(runId),
    onPopOut: popOut === null ? null : () => popOut(runId),
    onGoTo: () => goToPage(runId),
  };
}

export function useThreadIdentity(runId: string): ThreadIdentity | null {
  return useContext(ThreadIdentityContext).get(runId) ?? null;
}

const PLAIN_CLASS = 'min-w-0 break-words font-medium';
const LINK_CLASS =
  'min-w-0 cursor-pointer break-words text-left font-medium underline decoration-dotted underline-offset-2 hover:text-primary';

/** A thread's title, a press away from that thread where the view can open one. */
export function ThreadTitle({
  runId,
  title,
}: {
  runId: string;
  title: string;
}): React.JSX.Element {
  const open = useContext(ThreadOpenContext);
  if (open === null) {
    return <span className={PLAIN_CLASS}>{title}</span>;
  }
  return (
    <button
      type="button"
      data-slot="thread-title"
      title="Open this thread"
      className={LINK_CLASS}
      onClick={() => open(runId)}>
      {title}
    </button>
  );
}
