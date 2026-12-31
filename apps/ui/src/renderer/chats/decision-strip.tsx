import { Flag } from 'lucide-react';

import type { StillWorking } from '../command-center/card-view';
import { StillSentence } from '../command-center/still-working';
import { AttentionBar } from '../components/attention-bar';
import { ClampedText } from '../components/clamped-text';
import { ACKNOWLEDGE_TITLE } from '../components/thread-card-actions';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';

/**
 * What a finished thread left for the user to decide, above the composer:
 * the outcome's own words, read where the thread is, and Got it, which sets
 * it aside on every surface as the Inbox card's does. A reply below answers
 * it the same way.
 */
export function DecisionStrip({
  needsYou,
  still = null,
  onDismiss,
}: {
  needsYou: string;
  /** What the thread still does, so the decision can wait. */
  still?: StillWorking | null;
  /** Absent where nothing can set it aside (no board read). */
  onDismiss?: () => void;
}): React.JSX.Element {
  return (
    <div
      role="group"
      aria-label="Needs your decision"
      data-slot="decision-strip"
      className="relative flex flex-col gap-1 rounded-lg bg-card px-3 py-2 text-[12.5px]">
      <AttentionBar inset="card" />
      <div
        className={cn(
          'flex min-h-[24px] gap-2',
          still === null ? 'items-center' : 'items-start',
        )}>
        <span className="flex h-[28px] shrink-0 items-center">
          <Flag aria-hidden="true" className="size-3.5 text-attention" />
        </span>
        {still === null ? (
          <span className="min-w-0 flex-1 truncate font-medium">
            Needs your decision
          </span>
        ) : (
          <span className="min-w-0 flex-1 py-[5px] leading-[18px] font-semibold">
            <StillSentence still={still} />
          </span>
        )}
        {onDismiss === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={ACKNOWLEDGE_TITLE}
            onClick={onDismiss}>
            Got it
          </Button>
        )}
      </div>
      <ClampedText
        text={needsYou}
        lines={3}
        slot="decision-text"
        className="whitespace-pre-wrap text-muted-foreground"
      />
    </div>
  );
}
