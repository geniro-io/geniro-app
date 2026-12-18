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

/** The line over the first row the reader has not seen since they last had this thread open. */
export function NewMessagesDivider(): React.JSX.Element {
  return (
    <TranscriptDivider
      tone="info"
      data-slot={NEW_MESSAGES_DIVIDER_SLOT}
      role="separator"
      aria-label="New messages">
      New messages
    </TranscriptDivider>
  );
}
