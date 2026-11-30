import { MessageCircleQuestion } from 'lucide-react';

import { TITLE_BAR_CONTROL } from '../components/title-bar';
import { Kbd } from '../components/ui/kbd';
import { cn } from '../components/ui/utils';
import {
  OWED_STATES,
  type OwedState,
  waitCounts,
  type WaitReading,
} from './waiting';

/** The chord the status line names; `useNextWaitingShortcut` is its listener. */
export const NEXT_WAITING_KEYS = '⌘J';

/** Words that read after a count of any size: `2 unread`, `1 asking`. */
const COUNT_WORDS: Record<OwedState, string> = {
  asking: 'asking',
  failed: 'failed',
  unseen: 'unread',
};

/**
 * The title bar's "N need you ⌘J": how many threads wait on the user, and the
 * chord that goes to the longest one. A waiting thread never moves itself to
 * the front — this line says it is there, and a press (or the chord) goes to
 * it. Nothing at all while nothing waits.
 */
export function WaitingStatus({
  readings,
  onJump,
}: {
  /** Every thread's wait, ranked (`waitReadings`). */
  readings: readonly WaitReading[];
  onJump: () => void;
}): React.JSX.Element | null {
  const counts = waitCounts(readings);
  const parts = OWED_STATES.filter((state) => counts[state] > 0);
  if (parts.length === 0) {
    return null;
  }
  const total = parts.reduce((sum, state) => sum + counts[state], 0);
  const spoken = parts
    .map((state) => `${counts[state]} ${COUNT_WORDS[state]}`)
    .join(', ');
  return (
    <button
      type="button"
      data-slot="waiting-status"
      onClick={onJump}
      aria-label={`${spoken} — open the one that has waited longest (${NEXT_WAITING_KEYS})`}
      title={`${spoken}. Open the thread that has waited longest (${NEXT_WAITING_KEYS})`}
      className={cn(
        TITLE_BAR_CONTROL,
        'flex h-[24px] items-center gap-[6px] px-[4px] text-[12px] font-medium whitespace-nowrap text-attention hover:text-attention',
      )}>
      <MessageCircleQuestion
        aria-hidden="true"
        className="size-[14px] shrink-0"
      />
      <span data-slot="waiting-total" className="tabular-nums">
        {total} need you
      </span>
      <Kbd aria-hidden="true">{NEXT_WAITING_KEYS}</Kbd>
    </button>
  );
}
