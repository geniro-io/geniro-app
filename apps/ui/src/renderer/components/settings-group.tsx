import type React from 'react';

import { HelpHint } from './help-hint';
import { cn } from './ui/utils';

/**
 * One named group of a settings page: a title row (13/600, at least 28px, an
 * optional count in the hint colour and the group's own actions at the right,
 * or under the title when they do not fit beside it), an optional one-line
 * note, then its rows — a `SettingsPanel`, the tonal block whose rows a
 * hairline separates. Its explanation is the title's tooltip (`hint`), or a
 * "?" after the title (`help`) that a press, a tap or keyboard focus opens.
 */
export function SettingsGroup({
  title,
  count,
  description,
  note,
  hint,
  help,
  actions,
  className,
  children,
}: {
  title: string;
  /** How many the group holds, drawn after the title. */
  count?: React.ReactNode;
  /** One line: what this group is for. */
  description?: React.ReactNode;
  /** A line of text on the title row, after the title, in the hint colour. */
  note?: React.ReactNode;
  /** The plain-language explanation, shown as the title's tooltip. */
  hint?: string;
  /** The explanation behind a "?" after the title. */
  help?: React.ReactNode;
  /** Buttons that act on the whole group (Re-check, New entry). */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      data-slot="settings-group"
      aria-label={title}
      className={cn('flex min-w-0 flex-col gap-[8px]', className)}>
      <header className="flex min-h-[28px] min-w-0 flex-wrap items-center gap-[8px]">
        <h2
          className="max-w-full shrink-0 truncate type-group-title"
          title={hint}>
          {title}
        </h2>
        {help === undefined || help === null ? null : (
          <HelpHint subject={title} slot="settings-group-help">
            {help}
          </HelpHint>
        )}
        {note === undefined || note === null ? null : (
          <span className="min-w-0 truncate text-[12px]/[16px] text-hint">
            {note}
          </span>
        )}
        {count === undefined || count === null ? null : (
          <span className="text-[12px]/[16px] text-hint tabular-nums">
            {count}
          </span>
        )}
        {actions === undefined || actions === null ? null : (
          <div
            data-slot="settings-group-actions"
            className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-[8px]">
            {actions}
          </div>
        )}
      </header>
      {description === undefined ? null : (
        <p className="-mt-[4px] type-description text-muted-foreground">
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
      className={cn('@container flex flex-col gap-[28px]', className)}>
      {children}
    </div>
  );
}
