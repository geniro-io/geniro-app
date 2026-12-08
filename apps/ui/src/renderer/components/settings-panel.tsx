import { cva, type VariantProps } from 'class-variance-authority';
import type React from 'react';

import { HelpHint } from './help-hint';
import { Label } from './ui/label';
import { cn } from './ui/utils';

/*
 * The enclosure itself, spelled once. `SettingsPanel` and `SettingsList` are
 * the same surface with different SEMANTICS — a run of settings is a group of
 * controls, a run of saved configurations is a list — and a second copy of
 * these classes is how the two would come to disagree about a radius.
 *
 * `@container`: a row's own content may fold at the panel's width (a container
 * query), not the viewport's.
 *
 * No `overflow-hidden` here, deliberately: a `SettingsPanel` row may hold a
 * `Select`, whose panel is absolutely placed, and clipping it to the rounded
 * corners would cut the menu off at the row below. A list whose rows carry a
 * hover fill passes it at the call site instead.
 */
const ENCLOSURE = '@container divide-y divide-border rounded-card bg-card';

/**
 * A settings SECTION's rows, enclosed and separated.
 *
 * The shape it replaces was a flat stack: a heading, a `flex` row holding the
 * control, then a muted `<p>` under the whole row at full width. Nothing tied a
 * description to the control it describes, and nothing marked where one setting
 * ended and the next began — so a section of three switches read as six loose
 * elements, and the eye had to re-derive the pairing on every line. Enclosing
 * them says which lines belong together, and the divider says how many settings
 * there are, both without a word of new text.
 *
 * NOT `SettingRow` next door, which is a different component for a different
 * layout: there the LABEL column is fixed and narrow (7rem) and the control
 * takes the rest, which is right for a dense inspector of pickers. Here the
 * label column is the wide one and the control is a fixed thing at the end,
 * which is what a page of switches and swatches needs. The two are inverses of
 * each other and neither can be expressed as a variant of the other without a
 * prop that flips which side grows.
 */
export function SettingsPanel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div data-slot="settings-panel" className={cn(ENCLOSURE, className)}>
      {children}
    </div>
  );
}

/**
 * The same enclosure over a real `<ul>`, for a panel whose rows are ITEMS
 * rather than settings — the saved run configurations, the fast actions.
 *
 * A `<div>` would render identically and say the wrong thing: those rows are a
 * list the user adds to and deletes from, and a screen reader is entitled to be
 * told how many there are. It carries no list markers or padding of its own
 * (`list-none`, `m-0 p-0`), so a row lays itself out exactly as a panel row
 * does.
 */
export function SettingsList({
  children,
  className,
  ...rest
}: {
  children: React.ReactNode;
  className?: string;
} & React.HTMLAttributes<HTMLUListElement>): React.JSX.Element {
  return (
    <ul
      data-slot="settings-list"
      className={cn(ENCLOSURE, 'm-0 list-none p-0', className)}
      {...rest}>
      {children}
    </ul>
  );
}

/**
 * The sheet's setting row: at least 44px, padding 10/14, gap 16; the label
 * 13/500 with its "?", the description 12.5 in the secondary text up to
 * 470px, the controls at the right 8 apart. On a phone at least 52px with a
 * 15px label.
 */
const settingsPanelRow = cva(
  'flex min-h-row px-[14px] py-[10px] transition-colors duration-base ease-standard first:rounded-t-card last:rounded-b-card data-[highlight=true]:bg-info-soft max-sm:min-h-[52px]',
  {
    variants: {
      /**
       * `inline` is the ordinary setting — a name on the left, the thing that
       * changes it on the right, on a phone as on a desktop: a description
       * wraps beside the control. `choice` is a segmented control: beside its
       * label on a desktop, under it on a phone. `block` is for content that IS
       * the width — a textarea, a run of swatches — where the label sits above
       * it and nothing is right-aligned.
       */
      layout: {
        inline: 'items-center gap-[16px]',
        choice:
          'items-center gap-[16px] max-sm:flex-col max-sm:items-stretch max-sm:gap-[8px]',
        block: 'flex-col gap-[8px]',
      },
    },
    defaultVariants: { layout: 'inline' },
  },
);

const settingsPanelHeading = cva('flex min-w-min flex-col gap-[2px]', {
  variants: {
    layout: { inline: 'flex-1', choice: 'flex-1 max-sm:flex-none', block: '' },
  },
  defaultVariants: { layout: 'inline' },
});

const settingsPanelControl = cva(
  'flex min-w-0 items-center gap-[8px] max-sm:[&_[data-slot=button][data-size=default]]:h-touch max-sm:[&_[data-slot=button][data-size=sm]]:h-touch',
  {
    variants: {
      layout: {
        inline: 'min-w-0 justify-end',
        choice: 'shrink-0 justify-end max-sm:justify-start',
        block: 'w-full flex-col items-stretch',
      },
    },
    defaultVariants: { layout: 'inline' },
  },
);

/**
 * One setting inside a {@link SettingsPanel}.
 *
 * `label` is optional so a panel can carry a row that is not a setting — the
 * actions under a section, a status line — without a heading invented to give
 * it one. `htmlFor` points the label at the control, which is what makes the
 * words clickable for a switch; it is omitted where the control is not a single
 * labelable element (a run of buttons, a swatch group with its own group name).
 */
export function SettingsPanelRow({
  label,
  htmlFor,
  description,
  hint,
  error,
  layout,
  settingId,
  action,
  children,
}: {
  label?: string;
  /** The catalog id search across settings scrolls to and highlights. */
  settingId?: string;
  htmlFor?: string;
  /** One line: what changing this does, never what it is. */
  description?: React.ReactNode;
  /** A longer explanation behind a "?" after the label, shown on hover or keyboard focus. */
  hint?: React.ReactNode;
  /**
   * The row's error line, 12px crimson under the description. Passing the
   * prop at all (null while fine) reserves the line, so an error never moves
   * the rows below.
   */
  error?: React.ReactNode;
  /**
   * The row's control is an action — a button that does something, not a
   * setting. It draws no "?": the button carries the hint as its `title`.
   */
  action?: boolean;
  children: React.ReactNode;
} & VariantProps<typeof settingsPanelRow>): React.JSX.Element {
  return (
    <div
      data-slot="settings-panel-row"
      data-setting-id={settingId}
      className={cn(settingsPanelRow({ layout }))}>
      {label === undefined ? null : (
        <div className={cn(settingsPanelHeading({ layout }))}>
          <span className="flex items-center gap-[6px]">
            <Label
              htmlFor={htmlFor}
              className={cn(
                'text-[13px] leading-[1.4] font-medium max-sm:text-[15px]',
                htmlFor !== undefined && 'cursor-pointer',
              )}>
              {label}
            </Label>
            {hint === undefined || action ? null : (
              <HelpHint subject={label} slot="settings-panel-hint">
                {typeof hint === 'string' ? (
                  hint
                    .split('\n\n')
                    .map((paragraph) => <p key={paragraph}>{paragraph}</p>)
                ) : (
                  <p>{hint}</p>
                )}
              </HelpHint>
            )}
          </span>
          {description === undefined ? null : (
            <span className="max-w-[470px] text-[12.5px] leading-[1.45] text-muted-foreground">
              {description}
            </span>
          )}
          {error === undefined ? null : (
            <span
              data-slot="settings-panel-error"
              aria-live="polite"
              className="min-h-[17px] text-[12px] leading-[17px] text-destructive">
              {error}
            </span>
          )}
        </div>
      )}
      <div className={cn(settingsPanelControl({ layout }))}>{children}</div>
    </div>
  );
}
