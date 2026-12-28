import type { LucideIcon } from 'lucide-react';

import { Row, RowText } from '../components/ui/row';
import { cn } from '../components/ui/utils';

/**
 * A block of one page of the Details: its muted label with the count after it, and a
 * link-like control at the far end.
 */
export function InspectorSection({
  label,
  count,
  action,
  className,
  children,
}: {
  label: string;
  count?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      aria-label={label}
      data-slot="inspector-section"
      className={cn('flex shrink-0 flex-col', className)}>
      <h3 className="m-0 mx-[2px] mb-[6px] flex min-h-[18px] items-center gap-[6px] text-[12px] max-sm:text-[13px] font-medium text-hint">
        {label}
        {count === undefined || count === null ? null : (
          <span className="font-normal tabular-nums">{count}</span>
        )}
        {action === undefined ? null : (
          <span className="ml-auto flex items-center font-normal text-muted-foreground">
            {action}
          </span>
        )}
      </h3>
      {children}
    </section>
  );
}

/** The quiet text button an inspector heading carries at its end. */
export const INSPECTOR_LINK_CLASS =
  'inline-flex h-[18px] items-center gap-1 rounded-sm px-0 text-[12px] max-sm:text-[13px] font-normal whitespace-nowrap text-muted-foreground transition-colors is-hover:text-foreground focus-outline';

/** A row's name that opens what it names. */
export const INSPECTOR_NAME_CLASS =
  'min-w-0 max-w-full truncate rounded-sm text-left text-[12.5px] font-normal transition-colors is-hover:text-foreground focus-outline max-sm:min-h-touch max-sm:w-full max-sm:text-[15px]';

export function InspectorList({
  label,
  children,
}: {
  label?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ul
      aria-label={label}
      className="m-0 flex list-none flex-col p-0 [&>li+li]:border-t [&>li+li]:border-border">
      {children}
    </ul>
  );
}

/** One line of a list: an icon, a text and a trailing figure on one centre line. */
export function InspectorRow({
  icon,
  iconNode,
  trailing,
  title,
  mono = false,
  detail,
  children,
}: {
  icon?: LucideIcon;
  iconNode?: React.ReactNode;
  trailing?: React.ReactNode;
  title?: string;
  mono?: boolean;
  /** A second line under the row, starting under its text. */
  detail?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  const Icon = icon;
  return (
    <li className="min-w-0" title={title}>
      <Row gap={2} className="min-h-[30px] px-[2px] text-[12.5px]">
        {iconNode ??
          (Icon === undefined ? null : (
            <Icon
              aria-hidden="true"
              className="size-[14px] shrink-0 text-hint"
            />
          ))}
        <RowText className={cn('flex-1', mono && 'type-mono')}>
          {children}
        </RowText>
        {trailing === undefined ? null : (
          <span className="flex shrink-0 items-center gap-[6px] pl-2 text-[12px] whitespace-nowrap text-hint tabular-nums">
            {trailing}
          </span>
        )}
      </Row>
      {detail === undefined || detail === null ? null : (
        <div className="max-sm:pointer-events-none max-sm:relative max-sm:-mt-[8px] max-sm:pb-[4px]">
          {detail}
        </div>
      )}
    </li>
  );
}
