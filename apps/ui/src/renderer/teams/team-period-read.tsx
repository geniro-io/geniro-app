import { TriangleAlert } from 'lucide-react';

import { clockOf } from '../clock';
import { Button } from '../components/ui/button';
import { Row } from '../components/ui/row';
import { cn } from '../components/ui/utils';
import { STATS_PERIODS, type StatsPeriodId } from '../stats/use-stats';
import type { LiveDaemonRead } from '../use-live-daemon-read';
import type { TeamReading } from './use-team-stats';

/** Null is the team's whole history. */
export function periodLabel(period: StatsPeriodId | null): string {
  return STATS_PERIODS.find((entry) => entry.id === (period ?? 'all'))!.label;
}

/** The figures of the last period while the next one is read: they stay in place, fainter. */
export function PeriodFigures({
  read,
  period,
  className,
  children,
}: {
  read: LiveDaemonRead<TeamReading<unknown>>;
  period: StatsPeriodId;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const waiting =
    read.data !== null && read.data.period !== period && read.error === null;
  return (
    <div
      data-slot="team-stats"
      aria-busy={waiting || read.data === null || undefined}
      className={cn(
        'flex flex-col gap-[18px] transition-opacity duration-fast ease-standard max-sm:gap-[12px]',
        waiting && 'opacity-50',
        className,
      )}>
      {children}
    </div>
  );
}

/** A re-read or another period that failed over figures still on screen: what they are, and Retry. */
export function PeriodReadTrouble({
  read,
  period,
  what,
}: {
  read: LiveDaemonRead<TeamReading<unknown>>;
  /** Null is the team's whole history. */
  period: StatsPeriodId | null;
  /** What could not be refreshed, as the page calls it. */
  what: 'results' | 'improvements';
}): React.JSX.Element | null {
  const { data, error, reload } = read;
  if (data === null || error === null) {
    return null;
  }
  const readAt = clockOf(new Date(data.readAt));
  return (
    <Row gap={3} role="alert" data-slot="results-trouble">
      <TriangleAlert
        aria-hidden="true"
        className="size-[14px] shrink-0 text-destructive"
      />
      <span className="min-w-0 type-meta max-sm:text-[13px]">
        {data.period === period
          ? `Could not refresh the ${what}. These are from ${readAt}.`
          : `Could not read ${periodLabel(period)}. These figures are for ${periodLabel(data.period)}, read at ${readAt}.`}
      </span>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="shrink-0"
        onClick={reload}>
        Retry
      </Button>
    </Row>
  );
}
