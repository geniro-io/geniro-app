import {
  Check,
  CircleX,
  Loader2,
  type LucideIcon,
  type LucideProps,
  MessageCircleQuestion,
  Square,
} from 'lucide-react';
import type * as React from 'react';

import { Spinner } from './ui/spinner';
import { cn } from './ui/utils';

export type MarkState =
  'working' | 'needs-you' | 'completed' | 'failed' | 'stopped';

/**
 * The one glyph of each state, with the tone it is drawn in. A state is never
 * colour alone: the glyph and the word go together everywhere a state shows.
 */
export const STATE_GLYPH: Record<
  MarkState,
  { Icon: LucideIcon; tone: string; word: string; spin?: true }
> = {
  working: { Icon: Loader2, tone: 'text-info', word: 'working', spin: true },
  'needs-you': {
    Icon: MessageCircleQuestion,
    tone: 'text-attention',
    word: 'needs you',
  },
  completed: { Icon: Check, tone: 'text-success', word: 'completed' },
  failed: { Icon: CircleX, tone: 'text-destructive', word: 'failed' },
  stopped: { Icon: Square, tone: 'text-hint', word: 'stopped' },
};

/** A state's glyph alone, in its tone. Only `working` turns, as the stepped {@link Spinner}. */
export function StateGlyph({
  state,
  className,
  ...props
}: {
  state: MarkState;
} & LucideProps): React.JSX.Element {
  const { Icon, tone, spin } = STATE_GLYPH[state];
  if (spin === true) {
    return (
      <Spinner pace="frames" className={cn('size-[12px]', tone, className)} />
    );
  }
  return (
    <Icon
      aria-hidden="true"
      className={cn('size-[12px] shrink-0', tone, className)}
      {...props}
    />
  );
}

/** A state as its glyph and its word on one line. */
export function StateMark({
  state,
  label,
  glyphOnly = false,
  className,
}: {
  state: MarkState;
  /** The word to show in place of the state's own. */
  label?: string;
  glyphOnly?: boolean;
  className?: string;
}): React.JSX.Element {
  const { word } = STATE_GLYPH[state];
  return (
    <span
      data-slot="state-mark"
      data-state={state}
      className={cn(
        'inline-flex items-center gap-[5px] whitespace-nowrap text-[12.5px] leading-none',
        className,
      )}>
      <StateGlyph state={state} />
      {glyphOnly ? null : (
        <span
          className={
            state === 'needs-you' ? 'text-attention' : 'text-muted-foreground'
          }>
          {label ?? word}
        </span>
      )}
    </span>
  );
}
