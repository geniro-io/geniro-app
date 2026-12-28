import { cva, type VariantProps } from 'class-variance-authority';
import type React from 'react';

import { AttentionBar } from './attention-bar';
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
} & React.ComponentProps<'ul'>): React.JSX.Element {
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
 * 15px label and a 13px description.
 */
const settingsPanelRow = cva(
  'flex min-h-row px-[14px] py-[10px] transition-colors duration-base ease-standard first:rounded-t-card last:rounded-b-card data-[highlight=true]:bg-info-soft max-sm:min-h-[52px]',
  {
    variants: {
      /**
       * `inline` is the ordinary setting — a name on the left, the thing that
       * changes it on the right, on a phone as on a desktop: a description
       * wraps beside the control. `choice` is a segmented control: beside its
       * label on a desktop, under it on a phone. `fit` is a control as wide as
       * its value: on a phone it stands on its label's line while both fit
       * whole, and on a line of its own under the words when they do not. `block` is for content that IS
       * the width — a textarea, a run of swatches — where the label sits above
       * it and nothing is right-aligned. `cards` is a choice drawn as cards: at
       * the right while the panel is wide, across it under the words once the
       * panel is narrow, whatever the window.
       */
      layout: {
        inline: 'items-center gap-[16px]',
        choice:
          'items-center gap-[16px] max-sm:flex-col max-sm:items-stretch max-sm:gap-[8px]',
        fit: 'items-center gap-[16px] max-sm:flex-wrap max-sm:content-center max-sm:items-start max-sm:gap-x-[4px] max-sm:gap-y-[8px]',
        block: 'flex-col justify-center gap-[8px]',
        cards:
          'items-center gap-[16px] @max-[520px]:flex-col @max-[520px]:items-stretch @max-[520px]:gap-[8px] @max-[520px]:pb-[14px]',
      },
    },
    defaultVariants: { layout: 'inline' },
  },
);

const settingsPanelHeading = cva('flex min-w-min flex-col gap-[2px]', {
  variants: {
    layout: {
      inline: 'flex-1',
      choice: 'flex-1 max-sm:flex-none',
      fit: 'flex-1 max-sm:flex-auto max-sm:[&>*:not(:first-child)]:w-0 max-sm:[&>*:not(:first-child)]:min-w-full',
      block: '',
      cards: 'flex-1 @max-[520px]:flex-none',
    },
  },
  defaultVariants: { layout: 'inline' },
});

const settingsPanelControl = cva(
  [
    'flex min-w-0 items-center gap-[8px] max-sm:[&_[data-slot=button][data-size=default]]:h-touch max-sm:[&_[data-slot=button][data-size=sm]]:h-touch max-sm:[&_[data-slot=input]]:h-touch max-sm:[&_[data-slot=button]]:text-[13px]',
    'max-sm:[&_[role=combobox]]:relative max-sm:[&_[role=combobox]]:after:absolute max-sm:[&_[role=combobox]]:after:top-1/2 max-sm:[&_[role=combobox]]:after:left-0 max-sm:[&_[role=combobox]]:after:h-touch max-sm:[&_[role=combobox]]:after:w-full max-sm:[&_[role=combobox]]:after:-translate-y-1/2',
  ],
  {
    variants: {
      layout: {
        inline: 'min-w-0 justify-end',
        choice: 'shrink-0 justify-end max-sm:justify-start',
        fit: 'justify-end',
        block: 'w-full flex-col items-stretch',
        cards: 'shrink-0 justify-end @max-[520px]:w-full',
      },
    },
    defaultVariants: { layout: 'inline' },
  },
);

/** The one line under a row's label. */
const ROW_LINE_CLASS =
  'max-w-[470px] text-[12.5px] leading-[1.45] wrap-anywhere max-sm:text-[13px]';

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
  hintReach,
  hintPicture,
  error,
  layout,
  settingId,
  action,
  attention = false,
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
  /** `past`: on a touch screen the "?" presses a full 44px, in room kept free after it. */
  hintReach?: 'past';
  /** A drawing above the words behind the "?", for the eye only. */
  hintPicture?: React.ReactNode;
  /** What is wrong with the value, in the description's place while it stands. */
  error?: React.ReactNode;
  /**
   * The row's control is an action — a button that does something, not a
   * setting. It draws no "?": the button carries the hint as its `title`.
   */
  action?: boolean;
  /** The setting waits on the user: the bar at its left edge, its description in the attention colour. */
  attention?: boolean;
  children: React.ReactNode;
} & VariantProps<typeof settingsPanelRow>): React.JSX.Element {
  return (
    <div
      data-slot="settings-panel-row"
      data-setting-id={settingId}
      className={cn(settingsPanelRow({ layout }), attention && 'relative')}>
      {attention ? <AttentionBar /> : null}
      {label === undefined ? null : (
        <div className={cn(settingsPanelHeading({ layout }))}>
          <span
            className={cn(
              'flex items-center gap-[6px]',
              hintReach === 'past' && 'pointer-coarse:pr-[20px]',
            )}>
            <Label
              htmlFor={htmlFor}
              className={cn(
                'text-[13px] leading-[1.4] font-medium max-sm:text-[15px]',
                htmlFor !== undefined && 'cursor-pointer',
              )}>
              {label}
            </Label>
            {hint === undefined || action ? null : (
              <HelpHint
                subject={label}
                slot="settings-panel-hint"
                reach={
                  hintReach ?? (htmlFor === undefined ? 'words' : 'tight')
                }>
                {hintPicture === undefined ? null : (
                  <div className="mb-[2px]">{hintPicture}</div>
                )}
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
          {error === undefined ? null : (
            <span
              data-slot="settings-panel-error"
              aria-live="polite"
              className={cn(ROW_LINE_CLASS, 'text-destructive empty:hidden')}>
              {error}
            </span>
          )}
          {description === undefined || (error ?? null) !== null ? null : (
            <span
              className={cn(
                ROW_LINE_CLASS,
                attention ? 'text-attention' : 'text-muted-foreground',
              )}>
              {description}
            </span>
          )}
        </div>
      )}
      <div className={cn(settingsPanelControl({ layout }))}>{children}</div>
    </div>
  );
}
