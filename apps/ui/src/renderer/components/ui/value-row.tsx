import { cva } from 'class-variance-authority';
import { ChevronDown, ChevronRight } from 'lucide-react';
import * as React from 'react';

import { SettingsPanel } from '../settings-panel';
import { MenuAnchorContext } from './menu-anchor';
import { cn } from './utils';

/** The box of a value row: 44px, 52px on a phone, its label at the left and its value at the right. */
export const VALUE_ROW_CLASS =
  'flex min-h-row w-full min-w-0 items-center gap-[12px] px-[14px] py-[9px] text-left text-[13px] font-normal text-foreground max-sm:min-h-[52px] max-sm:py-[10px] max-sm:text-[15px]';

export const VALUE_ROW_PRESS_CLASS =
  'cursor-pointer transition-colors duration-fast ease-standard is-hover:bg-accent focus-outline-inset disabled:cursor-not-allowed disabled:opacity-45';

const valueVariants = cva(
  'ml-auto flex min-w-0 shrink-[3] items-center justify-end gap-[6px] text-right',
  {
    variants: {
      ink: { true: 'text-foreground', false: 'text-muted-foreground' },
    },
    defaultVariants: { ink: false },
  },
);

export interface ValueRowContent {
  label: React.ReactNode;
  /** A 16px glyph before the label. */
  icon?: React.ReactNode;
  value?: React.ReactNode;
  /** The value in the ink rather than the secondary text. */
  ink?: boolean;
  /** Two lines of a longer text under the label, in place of a value. */
  text?: string;
  /** One muted line under the label and the value, for what the value alone does not say. */
  under?: string;
  /** What a press does: opens a page, or a menu in place. */
  opens?: 'page' | 'menu' | 'none';
}

/** A row's value in words. One set here rather than taken from below is bold, after what it replaced struck through. */
export function OwnValue({
  own,
  below,
  oneLine = false,
  children,
}: {
  own: boolean;
  below?: React.ReactNode;
  /** A name that breaks nowhere, such as a machine's: cut at the end of its line on a phone too. */
  oneLine?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        'min-w-0 truncate tabular-nums',
        !oneLine && 'max-sm:line-clamp-2 max-sm:whitespace-normal',
      )}>
      {own && below !== undefined ? (
        <>
          <s className="text-hint">{below}</s>{' '}
        </>
      ) : null}
      {own ? (
        <b className="font-semibold text-foreground">{children}</b>
      ) : (
        children
      )}
    </span>
  );
}

/** What stands inside a value row, for a control that is the row itself. */
export function ValueRowBody({
  under,
  ...content
}: ValueRowContent): React.JSX.Element {
  return under === undefined ? (
    <ValueRowLine {...content} />
  ) : (
    <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
      <span className="flex min-w-0 items-center gap-[12px]">
        <ValueRowLine {...content} />
      </span>
      <span
        className={cn(
          'text-[12px] leading-[18px] break-words text-muted-foreground max-sm:text-[13px]',
          content.icon !== undefined && 'pl-[28px]',
        )}>
        {under}
      </span>
    </span>
  );
}

function ValueRowLine({
  label,
  icon,
  value,
  ink = false,
  text,
  opens,
}: Omit<ValueRowContent, 'under'>): React.JSX.Element {
  const hasText = text !== undefined && text.trim() !== '';
  const Chevron = opens === 'menu' ? ChevronDown : ChevronRight;
  return (
    <>
      {icon === undefined ? null : (
        <span
          aria-hidden="true"
          className="flex shrink-0 text-muted-foreground [&>svg]:size-[16px]">
          {icon}
        </span>
      )}
      <span
        className={cn(
          'flex min-w-0 flex-col gap-[3px]',
          hasText
            ? 'flex-1'
            : value !== undefined && value !== null && 'max-w-[60%] shrink-0',
        )}>
        <span
          data-slot="value-row-label"
          className="truncate max-sm:line-clamp-2 max-sm:whitespace-normal">
          {label}
        </span>
        {hasText ? (
          <span className="line-clamp-2 break-words text-muted-foreground max-sm:text-[13px]">
            {text}
          </span>
        ) : null}
      </span>
      {value === undefined || value === null ? null : (
        <span data-slot="value-row-value" className={valueVariants({ ink })}>
          {typeof value === 'string' ? (
            <span className="min-w-0 truncate tabular-nums max-sm:line-clamp-2 max-sm:whitespace-normal">
              {value}
            </span>
          ) : (
            value
          )}
        </span>
      )}
      {opens === undefined || opens === 'none' ? null : (
        <Chevron
          aria-hidden="true"
          className={cn(
            'size-[14px] shrink-0 text-hint',
            (value === undefined || value === null) && !hasText && 'ml-auto',
          )}
        />
      )}
    </>
  );
}

/**
 * One setting of a page or a panel as a row that states its value: the whole
 * row is the press that opens it.
 */
export function ValueRow({
  label,
  icon,
  value,
  ink,
  text,
  under,
  opens = 'page',
  className,
  ...props
}: ValueRowContent &
  Omit<React.ComponentProps<'button'>, 'value'>): React.JSX.Element {
  return (
    <button
      type="button"
      data-slot="value-row"
      className={cn(VALUE_ROW_CLASS, VALUE_ROW_PRESS_CLASS, className)}
      {...props}>
      <ValueRowBody
        label={label}
        icon={icon}
        value={value}
        ink={ink}
        text={text}
        under={under}
        opens={opens}
      />
    </button>
  );
}

/** A value row that only states a fact: nothing to press. */
export function ValueRowFact({
  label,
  value,
}: Pick<ValueRowContent, 'label' | 'value'>): React.JSX.Element {
  return (
    <div data-slot="value-row" className={VALUE_ROW_CLASS}>
      <ValueRowBody label={label} value={value} />
    </div>
  );
}

/** A value row that holds a control of its own (a switch) instead of opening anything. */
export function ValueRowControl({
  label,
  icon,
  children,
  htmlFor,
  hint,
  className,
}: Pick<ValueRowContent, 'label' | 'icon'> & {
  children: React.ReactNode;
  htmlFor?: string;
  /** A `HelpHint` after the label. */
  hint?: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div data-slot="value-row" className={cn(VALUE_ROW_CLASS, className)}>
      <ValueRowBody
        icon={icon}
        label={
          htmlFor === undefined ? (
            label
          ) : (
            <label htmlFor={htmlFor} className="cursor-pointer [font:inherit]">
              {label}
            </label>
          )
        }
      />
      {hint}
      <span className="ml-auto flex shrink-0 items-center">{children}</span>
    </div>
  );
}

/** A value row typed in place: its label and "?" over a field as wide as the row, whose empty error line is the row's own foot. */
export function ValueRowField({
  label,
  htmlFor,
  hint,
  children,
}: Pick<ValueRowContent, 'label'> & {
  htmlFor: string;
  /** A `HelpHint` after the label. */
  hint?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-slot="value-row"
      className={cn(
        VALUE_ROW_CLASS,
        'flex-col items-stretch gap-[8px] pb-[5px] max-sm:gap-[12px] max-sm:pb-[6px] max-sm:[&_[data-slot=input]]:h-touch',
      )}>
      <div className="flex min-w-0 items-center gap-[12px]">
        <ValueRowBody
          label={
            <label htmlFor={htmlFor} className="cursor-pointer [font:inherit]">
              {label}
            </label>
          }
        />
        {hint}
      </div>
      <div className="flex min-w-0 flex-col gap-[3px]">{children}</div>
    </div>
  );
}

/** The block value rows stand in: one card, a hairline between rows, menus inside it free of its rounded corners; `title` names it from above. */
export function ValueRows({
  title,
  children,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  const rows = (
    <MenuAnchorContext.Provider value="viewport">
      <SettingsPanel
        className={cn('overflow-hidden shadow-panel-sm', className)}>
        {children}
      </SettingsPanel>
    </MenuAnchorContext.Provider>
  );
  return title === undefined ? (
    rows
  ) : (
    <section aria-label={title} className="flex min-w-0 flex-col gap-[6px]">
      <h3 className="m-0 px-[2px] text-[12px] leading-[16px] font-normal text-muted-foreground max-sm:text-[13px] max-sm:leading-[18px]">
        {title}
      </h3>
      {rows}
    </section>
  );
}
