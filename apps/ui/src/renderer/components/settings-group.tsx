import type React from 'react';

import { HelpHint } from './help-hint';
import { cn } from './ui/utils';

/**
 * One named group of a settings page: a title row (13/600, at least 28px,
 * with its "?", an optional count in the hint colour and the group's own
 * actions at the right), an optional one-line note, then its rows — a
 * `SettingsPanel`, the tonal block whose rows a hairline separates.
 */
export function SettingsGroup({
  title,
  count,
  description,
  hint,
  actions,
  className,
  children,
}: {
  title: string;
  /** How many the group holds, drawn after the title. */
  count?: number | string | null;
  /** One line: what this group is for. */
  description?: React.ReactNode;
  /** The plain-language explanation behind the "?" after the title. */
  hint?: React.ReactNode;
  /** Buttons that act on the whole group (Re-check, New entry). */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      data-slot="settings-group"
      aria-label={title}
      className={cn('flex min-w-0 flex-col gap-2', className)}>
      <header className="flex min-h-7 min-w-0 items-center gap-2">
        <h2 className="truncate type-group-title">{title}</h2>
        {hint === undefined ? null : (
          <HelpHint subject={title}>{hint}</HelpHint>
        )}
        {count === undefined || count === null ? null : (
          <span className="text-xs text-hint tabular-nums">{count}</span>
        )}
        {actions === undefined || actions === null ? null : (
          <div
            data-slot="settings-group-actions"
            className="ml-auto flex shrink-0 items-center gap-2">
            {actions}
          </div>
        )}
      </header>
      {description === undefined ? null : (
        <p className="-mt-1 type-description text-muted-foreground">
          {description}
        </p>
      )}
      {children}
    </section>
  );
}

/** The column a settings page's groups stand in, 28px apart. */
export function SettingsGroups({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="settings-groups"
      className={cn('@container flex flex-col gap-7', className)}>
      {children}
    </div>
  );
}
