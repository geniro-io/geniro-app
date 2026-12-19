import { createContext } from 'react';

import { TranscriptDivider } from './transcript-divider';

export const NEW_MESSAGES_DIVIDER_SLOT = 'new-messages-divider';

/** The gap a transcript row that holds the line puts between it and the row's own block, the same as the gap between rows. */
export const NEW_MESSAGES_ROW_CLASS = 'gap-2.5';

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
 * The line over the first row the reader has not seen since they last had this
 * thread open. It carries its own space above and below, so it never touches
 * the blocks around it, and the row that holds it spaces it from its first
 * block by the transcript's own gap.
 */
export function NewMessagesDivider(): React.JSX.Element {
  return (
    <TranscriptDivider
      tone="info"
      className="py-[8px]"
      data-slot={NEW_MESSAGES_DIVIDER_SLOT}
      role="separator"
      aria-label="New messages">
      New messages
    </TranscriptDivider>
  );
}
