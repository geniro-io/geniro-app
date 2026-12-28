import { useMemo } from 'react';

import { useSecondClock } from '../components/use-second-tick';
import { formatDuration as formatAgentTime } from '../stats/stats-format';
import {
  estimatedCostPart,
  formatExactUsd,
  markEstimate,
} from './agent-activity';
import {
  clockMs,
  formatDuration,
  type OpenTurn,
  openTurnWorkedMs,
  type Span,
} from './turn-duration';

export interface MetricsReading {
  worked: string | null;
  spend: string | null;
  /** The breakdown, one labelled figure a line; null with nothing measured. */
  lines: readonly string[] | null;
}

/** What the readout is computed from; the time is the clock's. */
export type MetricsInputs = Omit<Parameters<typeof metricsReadingOf>[0], 'now'>;

/**
 * The readout as of the clock's last second, ticking while a turn or a call is open: the
 * part that draws it redraws when what it shows changes, the panel round it never.
 */
export function useMetricsReading(inputs: MetricsInputs): MetricsReading {
  const shown = useSecondClock(
    inputs.openTurns.length > 0 ||
      (inputs.activeSpans !== null &&
        inputs.workingSince !== null &&
        inputs.workingUntil === null),
    (now) => JSON.stringify(metricsReadingOf({ ...inputs, now })),
  );
  return useMemo(() => JSON.parse(shown) as MetricsReading, [shown]);
}

/**
 * What this thread has WORKED and what it has SPENT, as its Details say it.
 *
 * The whole worked figure MOVES while a turn is in flight, rather than the
 * running turn being stated separately: "how much work is in here" is one
 * number. A null spend never renders `$0.00`: a CLI that reports no cost has
 * not made the thread free, it has not been measured, and a zero there would be
 * the app inventing a number the CLI refused to give. An unpriced thread draws
 * no figure; the breakdown says why.
 */
function metricsReadingOf({
  settledMs,
  activeSpans,
  pausedSpans,
  workingSince,
  workingUntil,
  turnCount,
  openTurns,
  costUsd,
  estimatedCostUsd,
  costedTurns,
  now,
}: {
  settledMs: number;
  activeSpans: readonly Span[] | null;
  pausedSpans: readonly Span[];
  workingSince: number | null;
  workingUntil: number | null;
  turnCount: number;
  openTurns: readonly OpenTurn[];
  costUsd: number | null;
  estimatedCostUsd: number | null;
  costedTurns: number | null;
  now: number;
}): MetricsReading {
  const summedMs = settledMs + openTurnWorkedMs(openTurns, now);
  // `null` alone falls back — NOT an empty list: a team's first pass has no
  // settled span yet while its Manager and Engineer both run, which is exactly
  // the moment the sum ran at 2 s/s.
  const totalMs =
    activeSpans !== null
      ? clockMs(
          activeSpans,
          openTurns,
          workingUntil ?? now,
          pausedSpans,
          workingSince,
        )
      : summedMs;
  const clock = activeSpans !== null;
  // The running turns count toward the tally because their time counts toward
  // the total — a sum over fifteen turns labelled "14 turns" is the kind of
  // small lie a reader has no way to catch.
  const turns = turnCount + openTurns.length;
  const worked = totalMs > 0 ? formatDuration(totalMs) : null;
  // A thread the daemon HAS summed, whose turns carried no price between them.
  const unpriced = costUsd === null && costedTurns === 0 && turnCount > 0;
  const spend =
    costUsd === null
      ? null
      : markEstimate(formatExactUsd(costUsd), estimatedCostUsd);
  return {
    worked,
    spend,
    lines:
      worked === null && spend === null
        ? null
        : metricsLines(
            worked,
            turns,
            spend,
            unpriced,
            estimatedCostPart(costUsd, estimatedCostUsd),
            clock ? formatAgentTime(summedMs) : null,
          ),
  };
}

/** The breakdown: one labelled line per figure, no prose. */
function metricsLines(
  worked: string | null,
  turns: number,
  spend: string | null,
  unpriced: boolean,
  estimated: 'all' | number | null,
  /** A team's agents' time added up; null for a 1:1 chat, whose worked time is that sum already. */
  agentTime: string | null = null,
): string[] {
  const turnsWord = `${turns} ${turns === 1 ? 'turn' : 'turns'}`;
  const lines: string[] = [];
  if (worked !== null) {
    lines.push(
      agentTime === null
        ? `Worked ${worked} · ${turnsWord}`
        : `Worked ${worked} (wall clock)`,
    );
  }
  if (agentTime !== null) {
    lines.push(`Agent time ${agentTime} · ${turnsWord}`);
  }
  if (unpriced) {
    lines.push('Cost not reported');
  } else if (spend !== null) {
    lines.push(`Cost ${spend}`);
    if (estimated === 'all') {
      lines.push('All of it estimated from tokens');
    } else if (estimated !== null) {
      lines.push(`Of it estimated ≈${formatExactUsd(estimated)}`);
    }
  }
  return lines;
}
