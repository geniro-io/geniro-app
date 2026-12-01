import { cva } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';

import { formatClockTime } from '../chats/relative-time';
import { NavListItem } from './nav-list-item';
import { cn } from './ui/utils';

export type TimelineTone =
  'primary' | 'success' | 'warning' | 'destructive' | 'accent' | 'muted';

const timelineToneVariants = cva(
  'mt-[2px] flex size-[14px] shrink-0 items-center justify-center',
  {
    variants: {
      tone: {
        primary: 'text-primary',
        success: 'text-success',
        warning: 'text-warning',
        destructive: 'text-destructive',
        accent: 'text-accent-foreground',
        muted: 'text-hint',
      } satisfies Record<TimelineTone, string>,
    },
    defaultVariants: { tone: 'muted' },
  },
);

export interface TimelineEventRowProps {
  icon: LucideIcon;
  /** The icon's colour; left out, it is the hint colour. */
  tone?: TimelineTone;
  sentence: React.ReactNode;
  at: string;
  badge?: React.ReactNode;
  detail?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  live?: boolean;
  onActivate?: () => void;
  activateLabel?: string;
  data?: Record<`data-${string}`, string>;
}

const ROW_CLASS = 'gap-3 px-2 py-2 [&+&]:shadow-[inset_0_1px_0_var(--border)]';

function RowBody({
  icon,
  tone,
  sentence,
  at,
  badge,
  detail,
  meta,
  actions,
  live,
}: Omit<
  TimelineEventRowProps,
  'onActivate' | 'activateLabel' | 'data'
>): React.JSX.Element {
  const Icon = icon;
  return (
    <>
      <time
        dateTime={at}
        title={new Date(at).toLocaleString()}
        className="w-[40px] shrink-0 text-[12px] leading-[18px] tabular-nums text-hint">
        {formatClockTime(at)}
      </time>
      <span aria-hidden="true" className={timelineToneVariants({ tone })}>
        <Icon className="size-[14px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-baseline gap-1.5 text-[13px] leading-[18px] text-foreground">
          {sentence}
          {badge}
          {live ? (
            <span
              aria-hidden="true"
              data-slot="timeline-live-dot"
              className="size-1.5 shrink-0 rounded-pill bg-info motion-safe:animate-pulse"
            />
          ) : null}
        </p>
        {meta === undefined || meta === null ? null : (
          <p
            data-slot="timeline-event-meta"
            className="flex min-w-0 items-baseline gap-1.5 text-[12px] leading-[17px] text-muted-foreground">
            {meta}
          </p>
        )}
        {detail === undefined || detail === null ? null : (
          <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-[17px] break-words text-muted-foreground">
            {detail}
          </p>
        )}
      </div>
      {actions === undefined || actions === null ? null : (
        <div className="flex shrink-0 items-center self-center">{actions}</div>
      )}
    </>
  );
}

export function TimelineEventRow({
  onActivate,
  activateLabel,
  data,
  ...body
}: TimelineEventRowProps): React.JSX.Element {
  if (onActivate === undefined) {
    return (
      <li {...data} className={cn('relative flex items-start', ROW_CLASS)}>
        <RowBody {...body} />
      </li>
    );
  }
  return (
    <NavListItem
      active={false}
      activateLabel={activateLabel}
      onActivate={onActivate}
      className={cn('flex-row items-start', ROW_CLASS)}
      contentClassName="flex-1 flex-row items-start gap-3"
      data={data}>
      <RowBody {...body} />
    </NavListItem>
  );
}
