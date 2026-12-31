import type React from 'react';

import { HelpHint } from './help-hint';
import { cn } from './ui/utils';

/**
 * One named group of a settings page: a title row (13/600, at least 28px, an
 * optional count in the hint colour and the group's own actions at the right,
 * or under the title when they do not fit beside it), an optional one-line
 * note, then its rows — a `SettingsPanel`, the tonal block whose rows a
 * hairline separates. Its explanation is a "?" after the title (`help`) that
 * a press, a tap or keyboard focus opens: a title tooltip alone is out of
 * reach on a phone and from the keyboard.
 */
export function SettingsGroup({
  title,
  settingId,
  titleDot,
  count,
  about,
  description,
  note,
  help,
  actions,
  className,
  children,
}: {
  title: string;
  /** The catalog ids search across settings scrolls to this group for, space-separated. */
  settingId?: string;
  /** A project's dot before the title, which then gives way in a short row. */
  titleDot?: React.ReactNode;
  /** How many the group holds, drawn after the title. */
  count?: React.ReactNode;
  /** A few words after the count, where the row is wide; a phone leaves them out. */
  about?: string;
  /** One line: what this group is for. */
  description?: React.ReactNode;
  /** A line of text on the title row, after the title, in the hint colour. */
  note?: React.ReactNode;
  /** The plain-language explanation behind a "?" after the title. */
  help?: React.ReactNode;
  /** Buttons that act on the whole group (Re-check, New entry). */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section
      data-slot="settings-group"
      data-setting-id={settingId}
      aria-label={title}
      className={cn(
        'group/settings-group flex min-w-0 flex-col gap-[8px] max-sm:[&_[data-slot=button][data-size=sm]]:text-[13px]',
        className,
      )}>
      <header className="flex min-h-[28px] min-w-0 flex-wrap items-center gap-[8px] rounded-control transition-colors duration-base ease-standard group-data-[highlight=true]/settings-group:bg-info-soft max-sm:gap-y-[11px]">
        {titleDot === undefined ? (
          <h2 className="max-w-full shrink-0 truncate type-group-title">
            {title}
          </h2>
        ) : (
          <span className="flex max-w-full min-w-0 items-center gap-[7px]">
            {titleDot}
            <h2 title={title} className="min-w-0 truncate type-group-title">
              {title}
            </h2>
          </span>
        )}
        {help === undefined || help === null ? null : (
          <HelpHint subject={title} slot="settings-group-help" reach="words">
            {help}
          </HelpHint>
        )}
        {note === undefined || note === null ? null : (
          <span className="min-w-0 truncate text-[12px]/[16px] text-hint">
            {note}
          </span>
        )}
        {count === undefined || count === null ? null : (
          <span className="text-[12px]/[16px] text-hint tabular-nums max-sm:text-[13px]">
            {count}
          </span>
        )}
        {about === undefined ? null : (
          <span
            title={about}
            className="min-w-0 flex-1 basis-0 truncate text-[12px]/[16px] text-hint max-sm:hidden">
            {about}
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
        <p className="-mt-[4px] type-description text-muted-foreground max-sm:text-[13px]">
          {description}
        </p>
      )}
      {children}
    </section>
  );
}

/** While search or a link shows one setting, only its group holds the scroll place: rows that arrive above it then move nothing it shows. */
const SHOWN_GROUP_STAYS =
  '[&:has([data-highlight=true])>:not(:has([data-highlight=true])):not([data-highlight=true])]:[overflow-anchor:none]';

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
      className={cn(
        '@container flex flex-col gap-[28px]',
        SHOWN_GROUP_STAYS,
        className,
      )}>
      {children}
    </div>
  );
}
