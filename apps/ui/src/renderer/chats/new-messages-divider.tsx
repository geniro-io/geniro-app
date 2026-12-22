import { createContext } from 'react';

import { TranscriptDivider } from './transcript-divider';

export const NEW_MESSAGES_DIVIDER_SLOT = 'new-messages-divider';

export const NEW_MESSAGES_SPACE_SLOT = 'new-messages-space';

/** Over the entry `key` names or, when that block began before `from`, between its own rows. */
export interface NewMessagesPlace {
  key: string;
  inside: boolean;
  from: number;
}

/**
 * Where the line stands, and the places a line in view was taken from: they
 * keep its room, since closing it would move the rows on one side of it.
 */
export interface NewMessagesMarks {
  line: NewMessagesPlace | null;
  spaces: readonly NewMessagesPlace[];
}

export const NO_NEW_MESSAGES: NewMessagesMarks = { line: null, spaces: [] };

export const NewMessagesContext =
  createContext<NewMessagesMarks>(NO_NEW_MESSAGES);

const FOOTPRINT = 'h-[calc(44px-0.625rem)] shrink-0';

/**
 * The line over the first row that came while the reader was away from the
 * thread. It stands in the transcript's list as an element of its own, so it
 * takes the list's gap on both sides and never touches the blocks around it.
 * It is 44px less one gap high, so the line and the gap it brings add up to
 * 44px: a whole number of device pixels, which the scroll can pay back to the
 * pixel when the line appears or goes above the view. The list is a flex column
 * whose items give way by default, so the line must not.
 */
export function NewMessagesDivider({
  from,
}: {
  from: number;
}): React.JSX.Element {
  return (
    <TranscriptDivider
      tone="info"
      className={FOOTPRINT}
      data-slot={NEW_MESSAGES_DIVIDER_SLOT}
      data-new-from={from}
      role="separator"
      aria-label="New messages">
      New messages
    </TranscriptDivider>
  );
}

/** What `marks` draw in front of `holds`' rows: the line, else the room one left. */
export function NewMessagesMark({
  marks,
  holds,
}: {
  marks: NewMessagesMarks;
  holds: (place: NewMessagesPlace) => boolean;
}): React.JSX.Element | null {
  if (marks.line !== null && holds(marks.line)) {
    return <NewMessagesDivider from={marks.line.from} />;
  }
  const space = marks.spaces.find(holds);
  return space === undefined ? null : (
    <div
      aria-hidden
      className={FOOTPRINT}
      data-slot={NEW_MESSAGES_SPACE_SLOT}
      data-new-from={space.from}
    />
  );
}
