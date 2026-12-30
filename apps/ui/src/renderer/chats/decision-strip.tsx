import { Flag } from 'lucide-react';

import type { StillWorking } from '../command-center/card-view';
import { DECIDE_LATER } from '../command-center/still-working';

import { AttentionBar } from '../components/attention-bar';
import { ClampedText } from '../components/clamped-text';
import { Button } from '../components/ui/button';

/**
 * What a finished thread left for the user to decide, above the composer:
 * the outcome's own words, read where the thread is, and Dismiss, which sets
 * it aside on every surface as the Inbox's Dismiss does. A reply below answers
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
      <div className="flex min-h-[24px] items-center gap-2">
        <Flag aria-hidden="true" className="size-3.5 shrink-0 text-attention" />
        {still === null ? (
          <span className="min-w-0 flex-1 truncate font-medium">
            Needs your decision
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 font-semibold whitespace-pre">
            <span className="min-w-0 truncate">{still.words}</span>
            <span className="shrink-0">{DECIDE_LATER}</span>
          </span>
        )}
        {onDismiss === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title="Set it aside here, in the Chats list and in Needs you"
            onClick={onDismiss}>
            Hide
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
