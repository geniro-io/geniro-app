import { MessageCircleQuestion } from 'lucide-react';

import { primaryKeys } from '../../shared/shortcuts';
import { type InboxStore, needsYouOf } from '../command-center/inbox-store';
import { attentionSplitText } from '../command-center/use-attention-cards';
import {
  ATTENTION_CHIP_CLASS,
  ATTENTION_CHIP_ICON_CLASS,
} from '../components/attention-chip';
import { useLiveValue } from '../components/live-value';
import { Kbd } from '../components/ui/kbd';
import { PHONE_TOUCH_REACH_TIGHT_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';

/** The chord the status line names; `useNextWaitingShortcut` is its listener. */
export const NEXT_WAITING_KEYS = primaryKeys('next-waiting');

/**
 * The title bar's "N need you ⇧⌘J": how many things stand until the user deals
 * with them, the Inbox's own number. A press goes to the most urgent thread
 * among them. Nothing at all while nothing waits or the number is not known.
 * `compact` is the phone chat header's: the glyph and the figure, with no
 * chord a phone cannot press.
 */
export function WaitingStatus({
  store,
  onJump,
  compact = false,
}: {
  store: InboxStore;
  onJump: () => void;
  compact?: boolean;
}): React.JSX.Element | null {
  const view = useLiveValue(store.view);
  const count = needsYouOf(view);
  if (count === null || count === 0) {
    return null;
  }
  const words = `${count} ${count === 1 ? 'needs' : 'need'} you`;
  const split = attentionSplitText(view.counts);
  const act = compact
    ? 'Open the most urgent'
    : `Open the most urgent (${NEXT_WAITING_KEYS} goes round them)`;
  return (
    <button
      type="button"
      data-slot="waiting-status"
      onClick={onJump}
      aria-label={`${words}: ${split}. ${act}`}
      title={`${split}. ${act}`}
      className={cn(
        'app-no-drag flex shrink-0 items-center rounded-lg',
        compact
          ? cn(
              'h-[20px] gap-[4px] px-[6px] text-[13px]',
              PHONE_TOUCH_REACH_TIGHT_CLASS,
            )
          : 'h-[24px] gap-[6px] px-[8px]',
        ATTENTION_CHIP_CLASS,
      )}>
      <MessageCircleQuestion
        aria-hidden="true"
        className={cn('size-[14px] shrink-0', ATTENTION_CHIP_ICON_CLASS)}
      />
      <span data-slot="waiting-total" className="tabular-nums">
        {compact ? count : words}
      </span>
      {compact ? null : <Kbd aria-hidden="true">{NEXT_WAITING_KEYS}</Kbd>}
    </button>
  );
}
