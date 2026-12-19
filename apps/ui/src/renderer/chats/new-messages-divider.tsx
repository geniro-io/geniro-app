import { createContext } from 'react';

import { TranscriptDivider } from './transcript-divider';

export const NEW_MESSAGES_DIVIDER_SLOT = 'new-messages-divider';

/**
 * The block the first new row is inside, when that block began before it — a
 * turn the reader left half read — and where "new" starts, so the block draws
 * the line between its own rows.
 */
export interface NewMessagesInside {
  blockKey: string;
  newFrom: number;
}

export const NewMessagesContext = createContext<NewMessagesInside | null>(null);

/**
 * The line over the first row that came while the reader was away from the
 * thread. It stands in the transcript's list as an element of its own, so it
 * takes the list's gap on both sides and never touches the blocks around it.
 * It is 44px less one gap high, so the line and the gap it brings add up to
 * 44px: a whole number of device pixels, which the scroll can pay back to the
 * pixel when the line appears or goes above the view. The list is a flex column
 * whose items give way by default, so the line must not.
 */
export function NewMessagesDivider(): React.JSX.Element {
  return (
    <TranscriptDivider
      tone="info"
      className="h-[calc(44px-0.625rem)] shrink-0"
      data-slot={NEW_MESSAGES_DIVIDER_SLOT}
      role="separator"
      aria-label="New messages">
      New messages
    </TranscriptDivider>
  );
}
