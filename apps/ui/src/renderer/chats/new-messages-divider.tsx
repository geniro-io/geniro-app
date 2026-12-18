import { createContext } from 'react';

import { Row, RowText } from '../components/ui/row';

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
    <Row
      data-slot={NEW_MESSAGES_DIVIDER_SLOT}
      role="separator"
      aria-label="New messages"
      gap={2}
      className="my-[6px] w-full">
      <span aria-hidden="true" className="h-px flex-1 bg-info/60" />
      <RowText className="type-meta font-medium text-info">
        New messages
      </RowText>
      <span aria-hidden="true" className="h-px flex-1 bg-info/60" />
    </Row>
  );
}
