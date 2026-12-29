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
  /**
   * `rail`: the icon in a round dot on a vertical line joining the rows of a
   * list, the time at the right — a thread's timeline. `row` (default): the
   * time, a bare icon and a hairline between rows.
   */
  variant?: 'row' | 'rail';
}

const ROW_CLASS = 'gap-3 px-2 py-2 [&+&]:shadow-[inset_0_1px_0_var(--border)]';

const railDotVariants = cva(
  'relative z-[1] flex size-[24px] shrink-0 max-sm:mt-[10px] items-center justify-center rounded-full border border-border bg-card',
  {
    variants: {
      tone: {
        primary: 'text-primary',
        success: 'text-success',
        warning: 'text-warning',
        destructive: 'text-destructive',
        accent: 'text-accent-foreground',
        muted: 'text-muted-foreground',
      } satisfies Record<TimelineTone, string>,
    },
    defaultVariants: { tone: 'muted' },
  },
);

function RailRow({
  icon,
  tone,
  sentence,
  at,
  badge,
  detail,
  meta,
  actions,
  live,
  onActivate,
  activateLabel,
  data,
}: Omit<TimelineEventRowProps, 'variant'>): React.JSX.Element {
  const Icon = icon;
  const text = (
    <>
      <span className="flex min-w-0 items-baseline gap-[6px] text-[12.5px] leading-[18px] text-foreground max-sm:text-[15px] max-sm:leading-[20px]">
        {sentence}
        {badge}
        {live ? (
          <span
            aria-hidden="true"
            data-slot="timeline-live-dot"
            className="size-1.5 shrink-0 self-center rounded-pill bg-info motion-safe:animate-pulse"
          />
        ) : null}
        <time
          dateTime={at}
          title={new Date(at).toLocaleString()}
          className="ml-auto shrink-0 pl-[6px] text-[12px] text-hint tabular-nums max-sm:text-[13px]">
          {formatClockTime(at)}
        </time>
      </span>
      {meta === undefined || meta === null ? null : (
        <span
          data-slot="timeline-event-meta"
          className="block min-w-0 truncate text-[12px] leading-[17px] text-hint max-sm:text-[13px]">
          {meta}
        </span>
      )}
      {detail === undefined || detail === null ? null : (
        <span className="mt-[1px] line-clamp-2 text-[12.5px] leading-[17px] break-words text-muted-foreground max-sm:text-[14px] max-sm:leading-[19px]">
          {detail}
        </span>
      )}
    </>
  );
  const textClass =
    'flex w-full min-w-0 flex-col rounded-md px-[6px] py-[3px] max-sm:py-[12px]';
  return (
    <li
      {...data}
      className="relative flex min-w-0 gap-[6px] pb-[8px] before:absolute before:top-[24px] before:bottom-0 before:left-[11.5px] before:w-px before:bg-border last:pb-0 last:before:hidden max-sm:pb-0 max-sm:before:top-[34px] max-sm:before:-bottom-[10px]">
      <span aria-hidden="true" className={railDotVariants({ tone })}>
        <Icon className="size-[13px]" />
      </span>
      <div className="min-w-0 flex-1">
        {onActivate === undefined ? (
          <div className={textClass}>{text}</div>
        ) : (
          <button
            type="button"
            aria-label={activateLabel}
            onClick={onActivate}
            className={cn(
              textClass,
              'cursor-pointer text-left font-normal transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent',
            )}>
            {text}
          </button>
        )}
        {actions === undefined || actions === null ? null : (
          <div className="px-[6px]">{actions}</div>
        )}
      </div>
    </li>
  );
}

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
  variant = 'row',
  ...body
}: TimelineEventRowProps): React.JSX.Element {
  if (variant === 'rail') {
    return (
      <RailRow
        {...body}
        onActivate={onActivate}
        activateLabel={activateLabel}
        data={data}
      />
    );
  }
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
