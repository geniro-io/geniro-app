import { Gauge } from 'lucide-react';

import {
  TranscriptCard,
  TranscriptCardHeader,
} from '../components/transcript-card';
import { cn } from '../components/ui/utils';
import type { MetricSpec, MetricsSpec, Sentiment } from './metrics-payload';

/**
 * A scorecard an agent handed over: a few headline figures with their changes.
 *
 * Not behind a disclosure, unlike the chart card beside it: a scorecard is a
 * couple of lines of large text and exists to be read at a glance.
 *
 * The figures sit three to a line split by hairlines, the mock's `.mt`: the
 * hairline is the group's own ground showing through a 1px gap, so the tiles
 * share one edge and nothing floats in a box of its own; a short last line
 * widens its tiles rather than leave the ground bare. A delta carries its sentiment as
 * the text colour, never as a pill: good is success, bad is destructive, neutral
 * is hint.
 *
 * Everything on the wire is already formatted (see `metrics-payload.ts`); this
 * file lays out and colours, and computes nothing.
 */

const DELTA_CLASS: Record<Sentiment, string> = {
  good: 'text-success',
  bad: 'text-destructive',
  neutral: 'text-hint',
};

function Figure({ metric }: { metric: MetricSpec }): React.JSX.Element {
  return (
    <div
      data-slot="metric"
      data-sentiment={metric.sentiment}
      className="flex min-w-0 grow basis-[calc((100%-2px)/3)] flex-col bg-card px-[12px] py-[10px]">
      <span className="text-[12px] break-words text-muted-foreground">
        {metric.label}
      </span>
      <span
        data-slot="metric-value"
        className="mt-[2px] min-w-0 text-[20px] leading-tight font-semibold tracking-[-0.01em] break-words tabular-nums">
        {metric.value}
      </span>
      {metric.delta === null ? null : (
        <span
          data-slot="metric-delta"
          className={cn(
            'mt-[1px] min-w-0 text-[12px] break-words tabular-nums',
            DELTA_CLASS[metric.sentiment],
          )}>
          {metric.delta}
        </span>
      )}
      {metric.note === null ? null : (
        <span
          data-slot="metric-note"
          className="mt-[2px] text-[12px] leading-snug break-words text-hint">
          {metric.note}
        </span>
      )}
    </div>
  );
}

export function MetricsCard({
  metrics,
}: {
  metrics: MetricsSpec;
}): React.JSX.Element {
  const count = metrics.metrics.length;
  return (
    <TranscriptCard data-slot="metrics-card" className="w-full min-w-0">
      <TranscriptCardHeader
        icon={<Gauge aria-hidden="true" />}
        title={metrics.title ?? 'Figures'}
        meta={`${count} ${count === 1 ? 'figure' : 'figures'}`}
      />
      <div className="flex flex-wrap gap-px border-t border-border bg-border">
        {metrics.metrics.map((metric, index) => (
          <Figure key={index} metric={metric} />
        ))}
      </div>
    </TranscriptCard>
  );
}
