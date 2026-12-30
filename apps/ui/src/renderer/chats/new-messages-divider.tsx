import { createContext } from 'react';

import { formatDayAndClock } from './relative-time';
import { TranscriptDivider } from './transcript-divider';
import { useMinuteNow } from './use-minute-clock';

export const NEW_MESSAGES_DIVIDER_SLOT = 'new-messages-divider';

export const NEW_MESSAGES_SPACE_SLOT = 'new-messages-space';

export const NEW_MESSAGES_FLAT_SLOT = 'new-messages-flat';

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
  /** `at` is when the first row under the line was written. */
  line: (NewMessagesPlace & { at: string }) | null;
  /** The line came between rows already on screen, so it takes no room of its own. */
  flat: boolean;
  spaces: readonly NewMessagesPlace[];
  /** Rows that are no news though they came since (`quietRowIds`). */
  quiet: ReadonlySet<string>;
}

export const NO_NEW_MESSAGES: NewMessagesMarks = {
  line: null,
  flat: false,
  spaces: [],
  quiet: new Set(),
};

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
 *
 * With no `from` it has no room of its own: it is drawn over the list's gap and
 * gives that gap back, so the rows around it stand where they stood without it.
 */
export function NewMessagesDivider({
  from,
  at = '',
}: {
  from?: number;
  at?: string;
}): React.JSX.Element {
  const time = formatDayAndClock(at, useMinuteNow());
  const label = time === '' ? 'New messages' : `New messages · after ${time}`;
  const line = (
    <TranscriptDivider
      tone="info"
      className={
        from === undefined
          ? 'absolute inset-x-0 -top-[0.3125rem] -translate-y-1/2'
          : FOOTPRINT
      }
      data-slot={NEW_MESSAGES_DIVIDER_SLOT}
      data-new-from={from}
      role="separator"
      aria-label={label}>
      {label}
    </TranscriptDivider>
  );
  return from === undefined ? (
    <div
      data-slot={NEW_MESSAGES_FLAT_SLOT}
      className="pointer-events-none relative -mb-2.5 h-0 shrink-0">
      {line}
    </div>
  ) : (
    line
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
  const space = marks.spaces.find(holds);
  if (marks.line !== null && holds(marks.line)) {
    return (
      <NewMessagesDivider
        from={space?.from ?? (marks.flat ? undefined : marks.line.from)}
        at={marks.line.at}
      />
    );
  }
  return space === undefined ? null : (
    <div
      aria-hidden
      className={FOOTPRINT}
      data-slot={NEW_MESSAGES_SPACE_SLOT}
      data-new-from={space.from}
    />
  );
}
