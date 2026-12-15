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

/** What the unread mark says the thread reported: a reply, or a turn that failed. */
export type UnseenKind = 'unseen' | 'failed';

const UNSEEN_DOT: Record<
  UnseenKind,
  { title: string; label: string; tone: string }
> = {
  unseen: {
    title: 'Not opened since it last reported',
    label: 'not seen yet',
    tone: 'bg-attention',
  },
  failed: {
    title: 'Turn failed, not opened since',
    label: 'turn failed, not seen yet',
    tone: 'bg-destructive',
  },
};

/** The unread mark: a thread that has reported since it was last opened. */
export function UnseenDot({
  className,
  kind = 'unseen',
  title,
}: {
  className?: string;
  kind?: UnseenKind;
  title?: string;
}): React.JSX.Element {
  const meta = UNSEEN_DOT[kind];
  return (
    <span
      data-slot="unseen-dot"
      data-unseen-kind={kind}
      title={title ?? meta.title}
      aria-label={meta.label}
      role="img"
      className={cn('size-[6px] shrink-0 rounded-full', meta.tone, className)}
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
