import { MessageCircleQuestion } from 'lucide-react';

import { primaryKeys } from '../../shared/shortcuts';
import {
  ATTENTION_CHIP_CLASS,
  ATTENTION_CHIP_ICON_CLASS,
} from '../components/attention-chip';
import { Kbd } from '../components/ui/kbd';
import { PHONE_TOUCH_REACH_TIGHT_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import {
  OWED_STATES,
  type OwedState,
  waitCounts,
  type WaitReading,
} from './waiting';

/** The chord the status line names; `useNextWaitingShortcut` is its listener. */
export const NEXT_WAITING_KEYS = primaryKeys('next-waiting');

/** Words that read after a count of any size: `2 unread`, `1 asking`. */
const COUNT_WORDS: Record<OwedState, string> = {
  asking: 'asking',
  deciding: 'to decide',
  failed: 'failed',
  unseen: 'unread',
};

/**
 * The title bar's "N threads waiting ⇧⌘J": how many threads wait on the user,
 * and the chord that goes to the longest one. A waiting thread never moves
 * itself to the front — this line says it is there, and a press (or the chord)
 * goes to it. Nothing at all while nothing waits. `compact` is the phone chat
 * header's: the glyph and the figure, with no chord a phone cannot press.
 */
export function WaitingStatus({
  readings,
  onJump,
  compact = false,
}: {
  /** Every thread's wait, ranked (`waitReadings`). */
  readings: readonly WaitReading[];
  onJump: () => void;
  compact?: boolean;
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
  const waiting = total === 1 ? '1 thread waiting' : `${total} threads waiting`;
  return (
    <button
      type="button"
      data-slot="waiting-status"
      onClick={onJump}
      aria-label={
        compact
          ? `${spoken} — open the one that has waited longest`
          : `${spoken} — open the one that has waited longest (${NEXT_WAITING_KEYS})`
      }
      title={
        compact
          ? `${spoken}. Open the thread that has waited longest`
          : `${spoken}. Open the thread that has waited longest (${NEXT_WAITING_KEYS})`
      }
      className={cn(
        'app-no-drag flex shrink-0 items-center rounded-lg',
        compact
          ? cn('h-[28px] gap-[4px] px-[7px]', PHONE_TOUCH_REACH_TIGHT_CLASS)
          : 'h-[24px] gap-[6px] px-[8px]',
        ATTENTION_CHIP_CLASS,
      )}>
      <MessageCircleQuestion
        aria-hidden="true"
        className={cn('size-[14px] shrink-0', ATTENTION_CHIP_ICON_CLASS)}
      />
      <span data-slot="waiting-total" className="tabular-nums">
        {compact ? total : waiting}
      </span>
      {compact ? null : <Kbd aria-hidden="true">{NEXT_WAITING_KEYS}</Kbd>}
    </button>
  );
}
