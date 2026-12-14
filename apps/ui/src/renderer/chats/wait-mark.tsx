import { Flag } from 'lucide-react';

import { cn } from '../components/ui/utils';
import { RunStatusIcon, type RunStatusKind } from './run-status';
import type { WaitState } from './waiting';

/**
 * Each wait drawn with the status vocabulary's own glyph, so a mark on a card
 * or in the title bar reads as the badge on the thread it leads to. `working`
 * is `held`'s hourglass rather than the spinner: a mark that says "nothing is
 * owed" must not move.
 */
export const WAIT_META: Record<
  WaitState,
  { status: RunStatusKind; label: string }
> = {
  asking: { status: 'needs-input', label: 'waiting on you' },
  deciding: { status: 'needs-input', label: 'needs your decision' },
  failed: { status: 'failed', label: 'turn failed' },
  unseen: { status: 'completed', label: 'new reply' },
  working: { status: 'held', label: 'working' },
};

/** A finish that asks the user to decide something: the Inbox's own flag, never a question glyph, since nothing in the thread waits on an answer. */
export function DecisionGlyph({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <Flag
      aria-hidden="true"
      data-status="deciding"
      className={cn('size-3 shrink-0 text-attention', className)}
    />
  );
}

/** The unread mark: a thread that has reported since it was last opened. */
export function UnseenDot({
  className,
  title = 'Not opened since it last reported',
}: {
  className?: string;
  title?: string;
}): React.JSX.Element {
  return (
    <span
      data-slot="unseen-dot"
      title={title}
      aria-label="not seen yet"
      role="img"
      className={cn('size-[6px] shrink-0 rounded-full bg-attention', className)}
    />
  );
}

export function WaitMark({
  state,
  className,
}: {
  state: WaitState;
  className?: string;
}): React.JSX.Element {
  const { status, label } = WAIT_META[state];
  return (
    <span
      data-slot="wait-mark"
      data-wait-state={state}
      title={label}
      className={cn('flex shrink-0 items-center', className)}>
      {state === 'deciding' ? (
        <DecisionGlyph />
      ) : (
        <RunStatusIcon status={status} />
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}
