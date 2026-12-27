import { type LucideIcon, X } from 'lucide-react';
import { Fragment, useLayoutEffect, useRef } from 'react';

import { PHONE_TOUCH_REACH_TALL_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';
import { useElementSize } from './use-element-size';

export interface TabStripTab<T extends string> {
  id: T;
  label: string;
  /** A figure drawn after the label (a count, or one like "200+"), or null for none. */
  count?: number | string | null;
  /** Drawn before the tab, beside it rather than inside it (a colour menu's trigger). */
  leading?: React.ReactNode;
  /** Drawn in place of the tab while set (a rename field). */
  editor?: React.ReactNode;
  /** The tab's tooltip. */
  title?: string;
  /** A 14px glyph drawn before the label. */
  icon?: LucideIcon;
  /** A small mark drawn inside the tab before its label (a project's colour dot). */
  dot?: React.ReactNode;
  /** Draws the glyph alone, the label kept for the tooltip and screen readers; needs `icon`. */
  iconOnly?: boolean;
  /** A state glyph drawn inside the tab after its label (a working spinner, a done check). */
  mark?: React.ReactNode;
}

/** The DOM id of a tab's panel, for `aria-controls` / `aria-labelledby`. */
export function tabPanelId(idPrefix: string, tab: string): string {
  return `${idPrefix}-panel-${tab}`;
}

export function tabId(idPrefix: string, tab: string): string {
  return `${idPrefix}-tab-${tab}`;
}

/**
 * A row of tonal page tabs: 28px, padding 0 9, radius 7, 12.5/500 in the
 * secondary text; the selected one takes the chips tone and ink; a count in
 * the hint colour; a hairline under the row. On a phone 32px at 14px, pressed
 * 40px tall through an invisible box the tab row's own padding holds,
 * whatever padding a caller gives the strip. Arrow keys move between tabs
 * and Home/End jump to the ends, selecting as they go; the row scrolls
 * sideways when it is wider than its column. Given `onClose`, every tab draws
 * a × inside its own pill, so the selected tone holds the label and the × as
 * one, and Delete closes the focused tab. A tab's `icon` stands before its label.
 */
export function TabStrip<T extends string>({
  tabs,
  value,
  onSelect,
  label,
  idPrefix,
  className,
  onClose,
  onDoubleClick,
}: {
  tabs: readonly TabStripTab<T>[];
  value: T;
  onSelect: (id: T) => void;
  label: string;
  idPrefix: string;
  className?: string;
  onClose?: (id: T) => void;
  onDoubleClick?: (id: T) => void;
}): React.JSX.Element {
  const refs = useRef(new Map<T, HTMLButtonElement>());
  const boxes = useRef(new Map<T, HTMLElement>());
  const [stripRef, { width }, strip] = useElementSize<HTMLDivElement>();

  useLayoutEffect(() => {
    const active = boxes.current.get(value) ?? refs.current.get(value);
    if (strip === null || active === undefined) {
      return;
    }
    const style = getComputedStyle(strip);
    const left = active.offsetLeft - parseFloat(style.paddingLeft);
    const right =
      active.offsetLeft + active.offsetWidth + parseFloat(style.paddingRight);
    if (left < strip.scrollLeft) {
      strip.scrollLeft = left;
    } else if (right > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = right - strip.clientWidth;
    }
  }, [value, strip, width]);

  const focusTab = (index: number): void => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (tab === undefined) {
      return;
    }
    onSelect(tab.id);
    refs.current.get(tab.id)?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent, index: number): void => {
    const current = tabs[index];
    if (event.key === 'Delete' && onClose && current !== undefined) {
      event.preventDefault();
      onClose(current.id);
      return;
    }
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: tabs.length - 1,
    };
    const to = moves[event.key];
    if (to === undefined) {
      return;
    }
    event.preventDefault();
    focusTab(to);
  };

  return (
    <div
      ref={stripRef}
      data-slot="tab-strip"
      className={cn(
        'relative flex overflow-x-auto border-b border-border pb-[8px] [scrollbar-width:none]',
        className,
      )}>
      <div
        role="tablist"
        aria-label={label}
        className="flex gap-[2px] max-sm:py-[4px]">
        {tabs.map((tab, index) => {
          const selected = tab.id === value;
          const pill = onClose !== undefined;
          const tabButton = tab.editor ?? (
            <button
              ref={(element) => {
                if (element === null) {
                  refs.current.delete(tab.id);
                } else {
                  refs.current.set(tab.id, element);
                }
              }}
              id={tabId(idPrefix, tab.id)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={tabPanelId(idPrefix, tab.id)}
              tabIndex={selected ? 0 : -1}
              title={tab.title ?? (tab.iconOnly ? tab.label : undefined)}
              className={cn(
                'flex h-control shrink-0 cursor-pointer items-center gap-[6px] rounded-control px-[9px] text-[12.5px] font-medium whitespace-nowrap text-muted-foreground transition-colors duration-fast ease-standard focus-outline-inset is-hover:text-foreground max-sm:h-[32px] max-sm:text-[14px]',
                PHONE_TOUCH_REACH_TALL_CLASS,
                tab.iconOnly &&
                  tab.icon !== undefined &&
                  'max-sm:min-w-touch max-sm:justify-center',
                selected && 'text-foreground',
                selected && !pill && 'bg-accent',
                pill && 'h-full pr-[4px] max-sm:h-full',
              )}
              onClick={() => onSelect(tab.id)}
              onDoubleClick={
                onDoubleClick === undefined
                  ? undefined
                  : () => onDoubleClick(tab.id)
              }
              onKeyDown={(event) => onKeyDown(event, index)}>
              {tab.icon === undefined ? null : (
                <tab.icon
                  aria-hidden="true"
                  data-slot="tab-icon"
                  className="size-[14px] shrink-0"
                />
              )}
              {tab.dot}
              <span
                className={cn(
                  'max-w-[240px] truncate',
                  tab.iconOnly && tab.icon !== undefined && 'sr-only',
                )}>
                {tab.label}
              </span>
              {tab.count === undefined || tab.count === null ? null : (
                <span className="font-normal text-hint tabular-nums">
                  {tab.count}
                </span>
              )}
              {tab.mark}
            </button>
          );
          return onClose ||
            tab.leading !== undefined ||
            tab.editor !== undefined ? (
            <div
              key={tab.id}
              ref={(element) => {
                if (element === null) {
                  boxes.current.delete(tab.id);
                } else {
                  boxes.current.set(tab.id, element);
                }
              }}
              role="presentation"
              className="flex shrink-0 items-center gap-[4px]">
              {tab.leading}
              {onClose === undefined || tab.editor !== undefined ? (
                tabButton
              ) : (
                <div
                  data-slot="tab-pill"
                  className={cn(
                    'flex h-control shrink-0 items-center rounded-control transition-colors duration-fast ease-standard max-sm:h-[32px]',
                    selected && 'bg-accent',
                  )}>
                  {tabButton}
                  <button
                    type="button"
                    tabIndex={-1}
                    data-slot="tab-close"
                    aria-label={`Close ${tab.label}`}
                    title="Close tab"
                    onClick={() => onClose(tab.id)}
                    className="mr-[4px] flex size-[20px] shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-fast ease-standard is-hover:bg-foreground/8 is-hover:text-foreground">
                    <X aria-hidden="true" className="size-[14px]" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Fragment key={tab.id}>{tabButton}</Fragment>
          );
        })}
      </div>
    </div>
  );
}
