import { cva } from 'class-variance-authority';

import { threadStatusPhrase } from '../chats/run-status';
import type { ThreadAttention } from '../components/thread-labels';
import { cn } from '../components/ui/utils';

export type LegendState =
  'blocked' | 'question' | 'working' | 'monitoring' | 'quiet';

export const LEGEND_STATES: readonly LegendState[] = [
  'blocked',
  'question',
  'working',
  'monitoring',
  'quiet',
];

/** Shown only while a thread stands in it, so the header keeps its four marks otherwise. */
const SHOWN_WHEN_ANY: ReadonlySet<LegendState> = new Set(['monitoring']);

const LEGEND_TEXT: Record<LegendState, string> = {
  blocked: 'Blocked',
  question: 'Needs you',
  working: 'Working',
  monitoring: threadStatusPhrase({ status: 'monitoring' }),
  quiet: 'Quiet',
};

export const legendDotVariants = cva('size-[6px] shrink-0 rounded-full', {
  variants: {
    state: {
      blocked: 'bg-destructive',
      question: 'bg-attention',
      working: 'bg-info',
      monitoring: 'bg-info/45',
      quiet: 'bg-hint',
    },
  },
});

/** The legend's group of a thread's band: a gone-still and a finished thread are quiet. */
export function legendStateOf(attention: ThreadAttention): LegendState {
  return attention === 'inactive' || attention === 'done' ? 'quiet' : attention;
}

export function legendCounts(
  attentions: readonly ThreadAttention[],
): Record<LegendState, number> {
  const counts: Record<LegendState, number> = {
    blocked: 0,
    question: 0,
    working: 0,
    monitoring: 0,
    quiet: 0,
  };
  for (const attention of attentions) {
    counts[legendStateOf(attention)] += 1;
  }
  return counts;
}

/**
 * How many threads stand in each state, as the header reads them: a dot, the
 * word and the figure. `words`: always, only from the `lg` width up, or never.
 */
export function StateLegend({
  attentions,
  words = 'shown',
  className,
}: {
  attentions: readonly ThreadAttention[];
  words?: 'shown' | 'wide' | 'hidden';
  className?: string;
}): React.JSX.Element {
  const counts = legendCounts(attentions);
  return (
    <ul
      aria-label="Threads by state"
      data-slot="graph-legend"
      className={cn(
        'flex min-w-0 shrink-0 items-center text-[12px] text-muted-foreground',
        words === 'hidden' ? 'gap-[10px]' : 'gap-[14px] max-lg:gap-[10px]',
        className,
      )}>
      {LEGEND_STATES.filter(
        (state) => !SHOWN_WHEN_ANY.has(state) || counts[state] > 0,
      ).map((state) => (
        <li
          key={state}
          data-slot="graph-legend-item"
          data-state={state}
          aria-label={`${LEGEND_TEXT[state]} ${counts[state]}`}
          title={LEGEND_TEXT[state]}
          className="flex items-center gap-[6px] whitespace-nowrap">
          <span aria-hidden="true" className={legendDotVariants({ state })} />
          {words === 'hidden' ? null : (
            <span
              aria-hidden="true"
              className={cn(words === 'wide' && 'max-lg:hidden')}>
              {LEGEND_TEXT[state]}
            </span>
          )}
          <span
            aria-hidden="true"
            className="font-semibold text-foreground tabular-nums">
            {counts[state]}
          </span>
        </li>
      ))}
    </ul>
  );
}
