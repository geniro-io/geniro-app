import * as React from 'react';

import { cn } from './ui/utils';

/** While a capped page column holds an empty state it spans its content area, so the state stands in that area's middle. */
export const HOLDS_EMPTY_STATE_CLASS =
  'has-data-[slot=empty-state]:max-w-none has-data-[slot=empty-state]:px-[24px]';

/**
 * The one message for "nothing here", once a read has answered or where nothing
 * is read (a loader before the first answer is `load-state.tsx`). A bare message
 * is a one-line note in its pane. With an icon, a heading or an action it is the
 * sheet's centred block: the icon, the heading, the text under it and the action.
 */
export function EmptyState({
  className,
  children,
  icon,
  heading,
  actions,
  ...props
}: React.ComponentProps<'div'> & {
  /** A glyph drawn above the message. */
  icon?: React.ReactNode;
  /** The heading, 14/600, above the message. */
  heading?: React.ReactNode;
  /** What to do about it: one action, under the message. */
  actions?: React.ReactNode;
}): React.JSX.Element {
  if (icon === undefined && heading === undefined && actions === undefined) {
    return (
      <div
        className={cn(
          'flex h-full items-center justify-center p-[24px] text-center text-sm text-muted-foreground',
          className,
        )}
        {...props}>
        {children}
      </div>
    );
  }
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center gap-[6px] px-[20px] py-[34px] text-center',
        className,
      )}
      {...props}>
      {icon === undefined ? null : (
        <span className="flex text-hint [&_svg]:size-[20px]">{icon}</span>
      )}
      {heading === undefined ? null : (
        <p className="type-page-header text-foreground">{heading}</p>
      )}
      {children === undefined ? null : (
        <p className="type-body max-w-[380px] text-muted-foreground">
          {children}
        </p>
      )}
      {actions === undefined ? null : (
        <div className="flex flex-wrap items-center justify-center gap-[8px]">
          {actions}
        </div>
      )}
    </div>
  );
}
