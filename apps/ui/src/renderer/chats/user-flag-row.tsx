import { Flag } from 'lucide-react';
import { createContext, useContext } from 'react';

import {
  TranscriptCard,
  TranscriptCardBody,
  TranscriptCardHeader,
} from '../components/transcript-card';
import type { UserFlagPayload } from './user-flag-payload';

/**
 * The flag still standing on the open run (`RunDto.flag`), or null while none
 * stands: the user's next message or a Dismiss lowers it. `pinned` while its
 * words stand above the composer (`DecisionStrip`).
 */
export interface StandingFlag {
  seq: number;
  pinned: boolean;
}

export const StandingFlagContext = createContext<StandingFlag | null>(null);

/**
 * A flag an agent raised for the user (`notify_user`): a card where it was
 * raised, with what the user must decide, check or do. While it stands it
 * carries the attention bar, as the thread's status does everywhere else, and
 * leaves its words to the strip above the composer while that shows them;
 * once lowered it shows them again as a record of what was asked.
 */
export function UserFlagRow({
  seq,
  flag,
  author,
  time,
}: {
  seq: number;
  flag: UserFlagPayload;
  /** The raising member's name, or null in a chat with no team. */
  author: string | null;
  time?: string;
}): React.JSX.Element {
  const standingFlag = useContext(StandingFlagContext);
  const standing = standingFlag?.seq === seq;
  const pinned = standing && standingFlag.pinned;
  return (
    <TranscriptCard
      needsYou={standing}
      data-slot="user-flag"
      data-standing={standing ? '' : undefined}>
      <TranscriptCardHeader
        icon={
          <Flag
            aria-hidden="true"
            className={standing ? 'text-attention' : undefined}
          />
        }
        title={standing ? 'Needs you' : 'Flag raised'}
        meta={author}
        aside={time === undefined || time === '' ? null : <time>{time}</time>}
      />
      {pinned ? null : (
        <TranscriptCardBody>
          <p
            data-slot="user-flag-message"
            className="text-[13px] leading-relaxed break-words whitespace-pre-wrap text-foreground">
            {flag.message}
          </p>
        </TranscriptCardBody>
      )}
    </TranscriptCard>
  );
}
